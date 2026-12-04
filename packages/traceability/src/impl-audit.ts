import { readdir } from "node:fs/promises";
import path from "node:path";
import { compileGlob, globBaseDir, type GlobMatcher } from "./glob.js";
import { resolveWithinRoot } from "./resolve.js";
import type { DriftWarning } from "./check.js";
import type { TraceabilityManifest } from "./manifest.js";
import { printable } from "./display-text.js";

// Directory names never worth descending into for implGlobs matching — always
// excluded, at any depth, regardless of what implGlobs says.
const EXCLUDED_DIR_NAMES = new Set(["node_modules", ".git", "dist", "build"]);

// Every file under `absDir`, as paths relative to `absDir` (POSIX-separated),
// skipping EXCLUDED_DIR_NAMES at any depth so a huge node_modules tree is
// never even read.
const walkFiles = async (absDir: string): Promise<string[]> => {
  let dirents;
  try {
    dirents = await readdir(absDir, { withFileTypes: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return [];
    }
    throw error;
  }
  const files: string[] = [];
  for (const dirent of dirents) {
    if (dirent.isDirectory()) {
      if (EXCLUDED_DIR_NAMES.has(dirent.name)) {
        continue;
      }
      const nested = await walkFiles(path.join(absDir, dirent.name));
      files.push(...nested.map((rel) => `${dirent.name}/${rel}`));
    } else if (dirent.isFile()) {
      files.push(dirent.name);
    }
  }
  return files;
};

// implGlobs は PR で変更できる。照合はファイル数 × パターンの大きさに比例するので、
// 実用の範囲を超える量は照合する前に止める。
const MAX_IMPL_GLOBS = 256;
const MAX_IMPL_GLOB_LENGTH = 1024;

// 照合はリポジトリ相対の POSIX パス（`src/a.ts`）と、セグメントごとに比べる。空のセグメント
// （`//`・先頭や末尾の `/`）、`.`・`..`、バックスラッシュ、前後の空白を含むパターンはどのパスにも
// 一致せず、監査や除外が黙って無効になる。先頭の `./` だけは照合の前に除く（glob.ts）。
const unmatchableReason = (pattern: string): string | undefined => {
  if (pattern !== pattern.trim()) return "has leading or trailing whitespace";
  if (pattern.includes("\\")) return "uses a backslash (separate directories with /)";
  const segments = pattern.replace(/^(?:\.\/)+/, "").split("/");
  if (segments.includes("")) {
    return "is empty, or has an empty path segment (a leading or trailing /, or //)";
  }
  if (segments.includes(".") || segments.includes("..")) return "has a . or .. path segment";
  return undefined;
};

export const assertGlobLimits = (patterns: string[], key = "layout.implGlobs"): void => {
  if (patterns.length > MAX_IMPL_GLOBS) {
    throw new Error(`${key}: at most ${MAX_IMPL_GLOBS} distinct patterns are allowed`);
  }
  const tooLong = patterns.find((pattern) => pattern.length > MAX_IMPL_GLOB_LENGTH);
  if (tooLong !== undefined) {
    throw new Error(
      `${key}: a pattern must be at most ${MAX_IMPL_GLOB_LENGTH} characters (got ${tooLong.length})`,
    );
  }
  for (const pattern of patterns) {
    const reason = unmatchableReason(pattern);
    if (reason !== undefined) {
      throw new Error(
        `${key}: pattern ${printable(JSON.stringify(pattern))} ${reason}. ` +
          "Write a normalized repository-relative path such as src/**/*.ts",
      );
    }
  }
};

// Every repo file matching any of `implGlobs`, as repo-relative POSIX paths,
// deduped and sorted. Each pattern's walk is rooted at its longest literal
// prefix (globBaseDir) so `src/**/*.ts` only walks `src/`, not the whole repo.
export const findImplCandidates = async (
  repoRoot: string,
  implGlobs: string[],
): Promise<string[]> => {
  const patterns = [...new Set(implGlobs)];
  assertGlobLimits(patterns);
  // 同じ base のパターンは 1 回の走査で照合する。
  const byBaseDir = new Map<string, GlobMatcher[]>();
  for (const pattern of patterns) {
    const baseDir = globBaseDir(pattern);
    byBaseDir.set(baseDir, [...(byBaseDir.get(baseDir) ?? []), compileGlob(pattern)]);
  }
  const matched = new Set<string>();
  for (const [baseDir, matchers] of byBaseDir) {
    const relFiles = await walkFiles(resolveWithinRoot(repoRoot, baseDir));
    for (const relFile of relFiles) {
      const repoRelPath = baseDir === "." ? relFile : path.posix.join(baseDir, relFile);
      if (matchers.some((matcher) => matcher.test(repoRelPath))) {
        matched.add(repoRelPath);
      }
    }
  }
  return [...matched].sort();
};

const unregisteredImplWarning = (relPath: string): DriftWarning => ({
  kind: "unregistered-impl",
  path: relPath,
  message: `implementation file is not registered in the traceability manifest: ${relPath}`,
});

// A-3: files matching `implGlobs` that no link's impl[] registers. Returns []
// when implGlobs is unset/empty — a repo that hasn't opted in gets no warnings
// at all, not even a "nothing configured" notice.
export const auditUnregisteredImpl = async (
  manifest: TraceabilityManifest,
  repoRoot: string,
  implGlobs: string[] | undefined,
): Promise<DriftWarning[]> => {
  if (implGlobs === undefined || implGlobs.length === 0) {
    return [];
  }
  const registered = new Set(
    manifest.links.flatMap((link) => link.impl.map((ref) => path.posix.normalize(ref.path))),
  );
  const candidates = await findImplCandidates(repoRoot, implGlobs);
  return candidates.filter((relPath) => !registered.has(relPath)).map(unregisteredImplWarning);
};
