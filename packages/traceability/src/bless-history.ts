// drift した参照について、manifest に記録した hash（前に bless した中身）と同じ版を git の履歴から探す。
// manifest には hash しか無いので、「何がどう変わったか」を見るための比較先のコミットを示す。
//
// 参照のパスと hash は manifest 由来（PR が書ける）なので、次を守る。
// - git は execFile で引数の配列として起動し、シェルを通さない。パスは `--` の後ろと `<commit>:./<path>` にだけ渡し
//   （まとめて読むときは標準入力の 1 行に 1 件）、
//   GIT_LITERAL_PATHSPECS でワイルドカードや `:(...)` を文字どおりに扱わせる。
// - 部分 clone で足りない版を取りに行かせない（GIT_NO_LAZY_FETCH）。資格情報を尋ねさせない（GIT_TERMINAL_PROMPT=0）。
// - 探索の総量に上限を置く（git の起動回数と経過時間）。上限に達したら打ち切り、打ち切ったことを返す。
// - 同じパスの参照は、履歴を 1 回だけ辿り、各版を 1 回だけ読む。
import { realpathSync } from "node:fs";
import path from "node:path";
import type { DriftEntry } from "./check.js";
import {
  type HistoricalV1Section,
  hashFileContent,
  inspectHistoricalV1Section,
  normalizeSourceContent,
  withSectionScanCache,
} from "./hash.js";
import type { TraceabilityManifest } from "./manifest.js";
import { createGitRunner, type GitRunner, type GitRunnerOptions } from "./git-runner.js";
import { createVersionTextReader, VERSION_BATCH, versionSpec } from "./version-reader.js";
import { physicalPathOf, resolveWithinRoot } from "./resolve.js";

export const MAX_COMMITS = 200;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const COMMIT_ID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

export interface BlessSearchOptions extends GitRunnerOptions {
  /** 使う git の起動役。渡すと上限（起動回数・時間）を呼び出し元と共有する。 */
  runner?: GitRunner;
}

export interface BlessHistory {
  /** git の履歴を辿れたか（git が無い・管理下でない・git がリポジトリを拒んだときは false）。 */
  available: boolean;
  /** 探索の上限に達して打ち切ったか。打ち切った参照の結果は undefined。 */
  incomplete: boolean;
  /** 設定のルートの、git の最上位からの相対パス（末尾に `/`。最上位なら空）。 */
  prefix: string;
  /**
   * entries と同じ順。見つかったコミット（完全な id）、見つからない・特定できない（unidentified）なら null。
   * 探していない（hash が仮の値・履歴を辿れない・打ち切った）ときは undefined。
   */
  commits: (string | null | undefined)[];
  /** entries と同じ順。履歴を辿る（辿った）パス（ルート相対。シンボリックリンクなら実体）。hash が仮の値なら undefined。 */
  paths: (string | undefined)[];
  /**
   * entries と同じ順。commits が null のうち、一致する版はあったが bless した版を特定できなかった理由。
   * `html-comment-boundary`: 一致した版で、HTML コメントなど実装で読み方が分かれうる構文（ほかの HTML
   * ブロック・コードフェンス・単独の CR・制御文字・hazard を含む。値の名前は互換のため変えない）が節の境界を
   * 曖昧にしていた
   * （ブロックの後ろの本文が変わった版も同じ hash になるので、どれが bless した版か決められない）。
   */
  unidentified: (BlessUnidentifiedReason | undefined)[];
}

export type BlessUnidentifiedReason = "html-comment-boundary";

// 参照のパスをルート相対の POSIX 形にする（絶対パスで書かれた参照も、git に渡せる形にそろえる）。
const toPosixRelative = (from: string, to: string): string =>
  path.posix.normalize(path.relative(from, to).split(path.sep).join("/"));

const isInside = (relative: string): boolean =>
  relative !== ".." && !relative.startsWith("../") && !path.posix.isAbsolute(relative);

// 参照のパスを、履歴を辿るパス（ルート相対の POSIX 形）にする。update と check はリポジトリ内のシンボリック
// リンクを辿って実体の中身を hash にするので、履歴も実体のパスで辿る（リンクのパスの blob はリンク先の文字列）。
// ファイルが無い（消えた）ときは、manifest のパスのまま辿る。
const searchPathOf = (repoRoot: string, refPath: string): string => {
  const resolved = resolveWithinRoot(repoRoot, refPath);
  const lexical = toPosixRelative(path.resolve(repoRoot), resolved);
  // 消えたファイルでも、存在する最長の祖先を実体にする（親ディレクトリがリンクなら、git はリンクを通るパスを辿らない）。
  try {
    const physical = toPosixRelative(realpathSync(repoRoot), physicalPathOf(resolved));
    return isInside(physical) ? physical : lexical;
  } catch {
    return lexical;
  }
};

// 同じリンクに同じパス・見出しの参照が複数の見出しの段で登録されていれば、どの段でも照合する。
export const headingLevelsOf = (manifest: TraceabilityManifest, entry: DriftEntry): number[] => {
  const levels = (manifest.links.find((link) => link.id === entry.linkId)?.spec ?? [])
    .filter((ref) => ref.path === entry.path && ref.heading === entry.heading)
    .map((ref) => ref.headingLevel ?? 2);
  return levels.length === 0 ? [2] : [...new Set(levels)];
};

// 1 つの版について、ファイルの hash と見出しの節の hash を、同じ組み合わせでは 1 回だけ計算する。
export const versionHasher = (content: string) => {
  let fileHash: string | undefined;
  const sections = new Map<string, HistoricalV1Section>();
  const inspect = (heading: string, level: number): HistoricalV1Section => {
    const key = `${level}\u0000${heading}`;
    const cached = sections.get(key);
    if (cached !== undefined) return cached;
    const computed = inspectHistoricalV1Section(content, heading, level);
    sections.set(key, computed);
    return computed;
  };
  return {
    file: (): string => {
      fileHash ??= hashFileContent(content);
      return fileHash;
    },
    section: (heading: string, level: number): string => inspect(heading, level).hash,
    /** この版で、節の境界が HTML コメントなどのブロックで曖昧か（従来の規則と表示上の規則で範囲が違う）。 */
    sectionAmbiguous: (heading: string, level: number): boolean =>
      inspect(heading, level).ambiguous,
  };
};

export const matchesVersion = (
  hasher: ReturnType<typeof versionHasher>,
  entry: DriftEntry,
  levels: number[],
): boolean =>
  entry.side === "spec" && entry.heading !== undefined
    ? levels.some((level) => hasher.section(entry.heading as string, level) === entry.storedHash)
    : hasher.file() === entry.storedHash;

// 一致した段のどれかで、その版の節の境界がブロックで曖昧か。曖昧な版はブロックの後ろの本文が
// 変わっても同じ hash になるので、どの版を bless したかを決められない。
const matchesAmbiguously = (
  hasher: ReturnType<typeof versionHasher>,
  entry: DriftEntry,
  levels: number[],
): boolean =>
  entry.side === "spec" &&
  entry.heading !== undefined &&
  levels.some(
    (level) =>
      hasher.section(entry.heading as string, level) === entry.storedHash &&
      hasher.sectionAmbiguous(entry.heading as string, level),
  );

interface PathSearch {
  relPath: string;
  indexes: number[];
}

const searchPath = async (
  git: GitRunner,
  search: PathSearch,
  entries: DriftEntry[],
  manifest: TraceabilityManifest,
  results: (string | null | undefined)[],
  unidentified: (BlessUnidentifiedReason | undefined)[],
): Promise<void> => {
  const target = `./${search.relPath}`;
  const log = await git.run(["log", "--format=%H", `--max-count=${MAX_COMMITS}`, "--", target]);
  if (!log.ok) {
    if (!git.exhausted) for (const index of search.indexes) results[index] = null;
    return;
  }
  const levels = new Map(
    search.indexes.map((index) => [index, headingLevelsOf(manifest, entries[index])]),
  );
  let pending = [...search.indexes];
  const commits = log.stdout.split("\n").filter((line) => COMMIT_ID.test(line));
  const texts = createVersionTextReader(git);
  for (const [position, commit] of commits.entries()) {
    if (position % VERSION_BATCH === 0) {
      const next = commits.slice(position, position + VERSION_BATCH);
      await texts.prefetch(next.map((rev) => versionSpec(rev, search.relPath)));
    }
    const shown = await texts.read(versionSpec(commit, search.relPath));
    if (git.exhausted) return;
    if (!shown.ok) continue;
    const hasher = versionHasher(normalizeSourceContent(shown.stdout));
    const matched: number[] = [];
    for (const index of pending) {
      if (git.overDeadline()) return;
      if (matchesVersion(hasher, entries[index], levels.get(index) ?? [2])) matched.push(index);
    }
    // 最も新しい一致で止める。境界が曖昧なら、これより古い版も探さずに「特定できない」とする
    // （古い版を起点にすると、その後に本文を変えた版を見落とす）。
    for (const index of matched) {
      if (matchesAmbiguously(hasher, entries[index], levels.get(index) ?? [2])) {
        results[index] = null;
        unidentified[index] = "html-comment-boundary";
      } else {
        results[index] = commit;
      }
    }
    const matchedSet = new Set(matched);
    pending = pending.filter((index) => !matchedSet.has(index));
    if (pending.length === 0) return;
  }
  for (const index of pending) results[index] = null;
};

/** drift した各参照について、bless した中身と同じ版を持つ最も新しいコミットを探す。 */
export const findBlessedCommits = (
  repoRoot: string,
  entries: DriftEntry[],
  manifest: TraceabilityManifest,
  options: BlessSearchOptions = {},
): Promise<BlessHistory> =>
  // 1 つの版の中身を、参照の見出しごとに走査し直さない。
  withSectionScanCache(() => findBlessedCommitsUncached(repoRoot, entries, manifest, options));

const findBlessedCommitsUncached = async (
  repoRoot: string,
  entries: DriftEntry[],
  manifest: TraceabilityManifest,
  options: BlessSearchOptions,
): Promise<BlessHistory> => {
  const git = options.runner ?? createGitRunner(repoRoot, options);
  const results: (string | null | undefined)[] = entries.map(() => undefined);
  const unidentified: (BlessUnidentifiedReason | undefined)[] = entries.map(() => undefined);
  const inside = await git.run(["rev-parse", "--is-inside-work-tree", "--show-prefix"]);
  const [isInside, prefix = ""] = inside.ok ? inside.stdout.split("\n") : [];
  if (isInside !== "true") {
    return {
      available: false,
      incomplete: false,
      prefix: "",
      commits: results,
      paths: entries.map(() => undefined),
      unidentified,
    };
  }

  const paths = entries.map((entry) =>
    SHA256_HEX.test(entry.storedHash) ? searchPathOf(repoRoot, entry.path) : undefined,
  );
  const byPath = new Map<string, PathSearch>();
  paths.forEach((relPath, index) => {
    if (relPath === undefined) return;
    const search = byPath.get(relPath);
    if (search === undefined) byPath.set(relPath, { relPath, indexes: [index] });
    else search.indexes.push(index);
  });
  // パスごとに順に辿る（git の起動を並べて増やさない）。
  for (const search of byPath.values()) {
    await searchPath(git, search, entries, manifest, results, unidentified);
    if (git.exhausted) break;
  }
  return {
    available: true,
    incomplete: git.exhausted,
    prefix,
    commits: results,
    paths,
    unidentified,
  };
};
