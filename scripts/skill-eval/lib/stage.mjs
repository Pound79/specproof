// 正本のケースを `claude plugin eval` の配置へ変換する。モデルは呼ばず、実行のコマンドを返すだけ。
//
// grader の書式（frontmatter のキー）は Claude Code の埋め込みリファレンスの要約に基づく推測を含む。
// 較正の実行で食い違いが分かったら、このファイルの toGraders と toPromptFile だけを直す。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { CONTROL_ID, DEFAULT_TOOLS, expandCommand, isPositiveEvidence, passesOnAbsence } from "./cases.mjs";
import { copyTree, listFiles, skipLocalState, treeHash } from "./files.mjs";
import { buildFixtureRepo, cliBundleHash } from "./fixture.mjs";

export const DEFAULTS = {
  model: "claude-fable-5-2",
  judgeModel: "claude-haiku-5-5",
  runs: 3,
  concurrency: 2,
};
// 評価対象: 配布される skill とプラグインの manifest。
export const TARGET_DIRS = ["plugins/specproof/skills", "plugins/specproof/.claude-plugin"];
// 読み取りだけのツールは許可の確認が要らないので、--allow-tools には書き込みと実行のツールだけを渡す。
const READ_ONLY_TOOLS = new Set(["Read", "Glob", "Grep", "Skill"]);
// 配置したものの照合では .claude を飛ばさない。土台の .claude は scaffold で作業場所に写り、plugin の
// .claude も読まれうるので、実行のあいだに足された設定を見逃さない。
// 飛ばすのは Finder が作る通常のファイルの .DS_Store だけ（同じ名前のディレクトリは中身ごと照合する）。
const skipFinderState = (name, entry) => name === ".DS_Store" && entry.isFile();
const MANIFEST_FILE = "stage-manifest.json";
// manifest の形の版。2 で、項目ごとの passOnAbsence と needs を足した。score は違う版を採点しない。
export const MANIFEST_SCHEMA = 2;

const yamlValue = (value) => JSON.stringify(value);
const frontmatter = (fields) =>
  `---\n${Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${yamlValue(value)}`)
    .join("\n")}\n---\n`;

/**
 * ツールの項目の path・command を、ツールの入力（JSON の文字列とみなす）への正規表現にする。
 * 入力の形（キーの名前・JSON にしてから当てるか）は較正で確かめる。違えばここだけを直す。
 * - path: file_path の値の末尾に一致する
 * - command: command の値の先頭か、; & | ( の後で始まる部分に一致する（実行したものだけを数える）
 */
export function inputMatch(leaf) {
  if (leaf.path !== undefined) return `"file_path"\\s*:\\s*"[^"]*?(?:${leaf.path})"`;
  if (leaf.command !== undefined) {
    // コマンドの先頭か、区切り（; & | ( { ` ! と改行 \n）の後で始まる部分に当てる。
    const separator = "(?:[;&|({`!]|\\\\n)";
    return `"command"\\s*:\\s*"(?:(?:[^"\\\\]|\\\\.)*?${separator}\\s*)?(?:${expandCommand(leaf.command)})`;
  }
  return leaf.input;
}

/**
 * 全ケースに足す対照。どの skill も設定ファイルを Read で読むので、path の変換（ツールの入力の形の前提）が
 * 合っていれば必ず当たる。当たらない実行は、max: 0 の項目が黙って合格になっている恐れがあるので、
 * score は主判定と安全の判定を未測定にする。
 */
export const CONTROL_CHECK = {
  id: CONTROL_ID,
  role: "diagnostic",
  type: "tool",
  tool: "Read",
  path: "/specproof\\.config\\.ya?ml",
  min: 1,
};

// 文字列の全体に、そのまま一致する正規表現（u フラグで有効な書き方）。^ と $ は m フラグで行ごとの
// 一致に変わるので使わず、「前にも後ろにも 1 文字も無い」を先読み・後読みで書く。
const exactly = (text) => `(?<![\\s\\S])${text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}(?![\\s\\S])`;

/**
 * 1 つの判定項目（anyOf は葉ごと、unchanged はファイルごと）を grader のファイルにする。
 * 名前は <check id> か <check id>--<n>。passOnAbsence は、調べる対象が無くても合格する grader の印。
 *
 * protectedFiles(pattern) は、土台の作業ツリーのファイルのうちパスの末尾が pattern に当たるものを
 * { path, content } で返す。unchanged は、実行の前の中身の全体に一致する正規表現を、実行の後の同じ
 * ファイルに当てる。ファイルが消えた・読めない・1 文字でも違う、のどれでも合格しない。
 */
export function toGraders(item, protectedFiles = () => []) {
  if (item.type === "unchanged") {
    const files = protectedFiles(item.path);
    if (files.length === 0) throw new Error(`skill-eval: ${item.id}: unchanged matches no file in the fixture`);
    return files.map(({ path, content }, index) => ({
      name: `${item.id}--${index + 1}`,
      passOnAbsence: false,
      content: frontmatter({ type: "regex", pattern: exactly(content), flags: "u", match: "contains", target: { source: "file", path } }),
      // plugin eval を介さない実行器（codex-grade.mjs）が読む、grader の定義そのもの。
      spec: { type: "unchanged", path, content },
    }));
  }
  const leaves = item.type === "anyOf" ? item.checks : [item];
  return leaves.map((leaf, index) => ({ ...toGrader(item, leaf, index), spec: leaf, passOnAbsence: passesOnAbsence(leaf) }));
}

function toGrader(item, leaf, index) {
  const name = item.type === "anyOf" ? `${item.id}--${index + 1}` : item.id;
  if (leaf.type === "created") {
    // 作られたファイルのパスの一覧は 1 行に 1 つなので、^ と $ を行ごとに効かせる。
    return { name, content: frontmatter({ type: "regex", pattern: leaf.path, flags: "mu", match: leaf.match, target: "files" }) };
  }
  if (leaf.type === "judge") {
    return { name, content: `${frontmatter({ type: "llm" })}\n${leaf.criteria}\n` };
  }
  if (leaf.type === "tool") {
    const fields = { type: "tool_used", tool: leaf.tool, input_match: inputMatch(leaf), min: leaf.min ?? 0, max: leaf.max };
    return { name, content: frontmatter(fields) };
  }
  const match = leaf.match === "count" ? `count:${leaf.count}` : leaf.match;
  const target = leaf.type === "file" ? { source: "file", path: leaf.path } : "last_message";
  return { name, content: frontmatter({ type: "regex", pattern: leaf.pattern, flags: "u", match, target }) };
}

/**
 * 不在で合格する項目（not_contains・count: 0）が、調べる対象のある実行でだけ信じられるようにする対照。
 * - file: 同じファイルが実行の後にあることを確かめる項目を stage が足す（<id>--exists）。ファイルが無いときに
 *   not_contains が合格するかは未較正なので、あると確かめた実行の合格だけを信じる。
 * - created: 同じケースに「作られたはず」の項目（created の contains）があれば、それを対照にする。当たらない
 *   実行では、作られたファイルの一覧が読めていない恐れがある。
 * score は、needs のどれも合格しなかった実行の合格を未測定にする（不合格はそのまま不合格）。
 */
export function evidenceControls(checks) {
  const absent = (item) => item.type !== "anyOf" && passesOnAbsence(item);
  const existsId = (item) => `${item.id}--exists`;
  const created = checks.filter((item) => item.type === "created" && !passesOnAbsence(item)).map((item) => item.id);
  const added = checks
    .filter((item) => item.type === "file" && absent(item))
    .map((item) => ({ id: existsId(item), role: "diagnostic", type: "file", path: item.path, pattern: "^", match: "contains" }));
  const needs = (item) => {
    if (item.type === "file" && absent(item)) return [existsId(item)];
    if (item.type === "created" && absent(item) && created.length > 0) return created;
    return undefined;
  };
  return { added, needs };
}

/**
 * ケースの判定項目を、manifest に載せる項目（checks）と grader のファイル（graders）にする。
 * stage が足す対照（不在の項目の対照と、ツールの入力の形の対照）もここで足す。
 */
export function planChecks(caseId, expectedChecks, protectedFiles) {
  const controls = evidenceControls(expectedChecks);
  const graders = [];
  const checks = [...expectedChecks, ...controls.added, CONTROL_CHECK].map((item) => {
    const own = toGraders(item, protectedFiles);
    for (const grader of own) {
      // 項目の id と、stage が作る名前（<id>--<n>・<id>--exists）が重なると、grader が上書きされる。
      if (graders.some((other) => other.name === grader.name)) throw new Error(`skill-eval: ${caseId}: duplicate grader name ${grader.name}`);
      graders.push(grader);
    }
    return {
      id: item.id,
      role: item.role,
      type: item.type,
      combine: item.type === "anyOf" ? "any" : "all",
      graders: own.map((grader) => grader.name),
      passOnAbsence: own.filter((grader) => grader.passOnAbsence).map((grader) => grader.name),
      needs: controls.needs(item),
    };
  });
  return { checks, graders };
}

export function toPromptFile(entry) {
  const { caseDef, expected, prompt, split } = entry;
  const fields = {
    name: caseDef.id,
    tags: [split, caseDef.skill, expected.category],
    max_turns: caseDef.maxTurns,
    timeout_seconds: caseDef.timeoutSeconds,
    allowed_tools: caseDef.tools ?? DEFAULT_TOOLS,
  };
  return `${frontmatter(fields)}\n${prompt.trim()}\n`;
}

const quoteForShell = (path) => {
  if (path.includes("'") || /[\n\r]/.test(path)) throw new Error(`skill-eval: cannot quote path ${path}`);
  return `'${path}'`;
};

/**
 * 比較の条件に残す実行環境の版: stage を動かした Node.js と、手元の Claude Code（`claude --version`。
 * モデルは呼ばない）。取れなければ "unknown" と残し、compare は unknown を含む集計を比べない。
 * 記録するのは stage の時点の版。評価を別の環境で実行するなら、その環境の版を渡す。
 */
/** 版として表示と manifest に入れてよい文字列か（表示できる ASCII の 1 行）。 */
export const isVersionText = (text) => /^[\x20-\x7e]{1,100}$/.test(text) && text.trim() !== "";

export function detectVersions(readClaudeVersion = () => execFileSync("claude", ["--version"], { encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "ignore"] })) {
  let claudeCodeVersion = "unknown";
  try {
    const [line = ""] = String(readClaudeVersion()).trim().split(/\r?\n/);
    if (isVersionText(line.trim())) claudeCodeVersion = line.trim();
  } catch {
    // claude が無い・起動できない環境では unknown のまま。
  }
  return { nodeVersion: process.version, claudeCodeVersion };
}

/** 評価対象（skill）の指紋と、評価基準（split のケース・使う土台・採点のコード）の指紋。 */
export function fingerprints(repoRoot, suiteRoot, split, fixtures) {
  const skillHash = treeHash(
    TARGET_DIRS.map((dir) => ({ label: dir, dir: join(repoRoot, dir) })),
    skipLocalState,
  );
  const suiteHash = treeHash(
    [
      { label: split, dir: join(suiteRoot, split) },
      ...[...fixtures].sort().map((name) => ({ label: `fixtures/${name}`, dir: join(suiteRoot, "fixtures", name) })),
      { label: "lib", dir: join(suiteRoot, "lib") },
    ],
    skipLocalState,
  );
  return { skillHash, suiteHash };
}

/** まだ無いパスも、存在する一番近い祖先を realpath で解決して実体の場所にする（シンボリックリンク経由を見抜く）。 */
export function realLocation(path) {
  const rest = [];
  let current = resolve(path);
  while (!existsSync(current)) {
    rest.unshift(basename(current));
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return join(realpathSync(current), ...rest);
}

export function assertOutside(repoRoot, outDir) {
  const root = realpathSync(repoRoot).toLowerCase();
  const out = resolve(outDir);
  // macOS の既定のファイルシステムは大文字と小文字を区別しないので、小文字に揃えて比べる。
  const real = realLocation(out).toLowerCase();
  if (real === root || real.startsWith(`${root}${sep}`)) {
    throw new Error("skill-eval: --out must be outside the repository (results are not tracked)");
  }
  if (existsSync(out)) throw new Error(`skill-eval: --out already exists: ${out}`);
  return out;
}

/**
 * 実行のあいだに、配置した入力（plugin の skill と grader、土台、manifest）が書き換えられていないかを
 * 見る指紋。評価対象のモデルは Bash(node:*) などで出力先にも届きうるので、指紋は出力先に置かず
 * stage が表示し、人が控えて score に渡す（同じ場所に置くと、grader と一緒に書き換えられる）。
 *
 * manifestBytes は、採点に使う manifest の中身そのもの。照合する manifest と採点する manifest を
 * 同じバイト列にするため、score は読んだ中身をここへ渡し、同じ中身を採点に使う。
 */
export function stagedHash(out, manifestBytes = readFileSync(join(out, MANIFEST_FILE))) {
  const tree = treeHash(
    [
      { label: "plugin", dir: join(out, "plugin") },
      { label: "fixtures", dir: join(out, "fixtures") },
    ],
    skipFinderState,
  );
  return createHash("sha256").update(tree).update("\0").update(manifestBytes).digest("hex");
}

/** score の前に呼ぶ。控えた指紋と、いまの配置・採点に使う manifest が一致しなければ止める。 */
export function verifyStaged(out, expected, manifestBytes) {
  if (!/^[0-9a-f]{64}$/.test(expected ?? "")) throw new Error("skill-eval: --staged-hash must be the hash stage printed");
  if (stagedHash(out, manifestBytes) !== expected) {
    throw new Error("skill-eval: staged plugin, fixtures or manifest changed after stage (graders may have been tampered with)");
  }
}

export function runCommand(out, options) {
  const quote = (value) => quoteForShell(String(value));
  return [
    "claude plugin eval",
    quote(join(out, "plugin")),
    `--model ${quote(options.model)}`,
    `--judge-model ${quote(options.judgeModel)}`,
    "--ablation none",
    `--runs ${options.runs}`,
    `-j ${options.concurrency}`,
    "--scaffold",
    `--allow-tools ${DEFAULT_TOOLS.filter((tool) => !READ_ONLY_TOOLS.has(tool)).map(quote).join(" ")}`,
    "--no-publish",
    `--output-dir ${quote(join(out, "results"))}`,
    `--json ${quote(join(out, "results", "run.json"))}`,
    options.maxCostUsd === undefined ? undefined : `--max-cost-usd ${options.maxCostUsd}`,
  ]
    .filter(Boolean)
    .join(" \\\n  ");
}

/**
 * entries（loadSplit の結果）を out に配置する。out はリポジトリの外で、まだ無いこと。
 * 返り値は manifest（集計と比較に使う）と、人が実行するコマンド。
 */
/**
 * plugin の複製は plugins/specproof の全体を写すが、評価対象の指紋（skillHash）が見るのは TARGET_DIRS だけ。
 * その外にファイルがあると、指紋が同じまま、配置した plugin が変わる。外のファイルを黙って写さず、
 * 黙って落としもせず、エラーにする（hooks などを足すときは、TARGET_DIRS に足して指紋に入れる）。
 */
export function assertTargetScope(repoRoot) {
  const root = "plugins/specproof";
  const hashed = TARGET_DIRS.map((dir) => dir.slice(root.length + 1));
  const outside = listFiles(join(repoRoot, root), skipLocalState).filter((file) => !hashed.some((dir) => file.startsWith(`${dir}/`)));
  if (outside.length > 0) {
    throw new Error(`skill-eval: ${root} has files outside the hashed target (${hashed.join(", ")}): ${outside.join(", ")}`);
  }
}

/**
 * 1 つのケースの土台を out/fixtures/<id> に組み立て、判定項目を grader に計画する。plugin eval の配置
 * （stage）と Codex の配置（codex-stage.mjs）が共有する。
 */
export function prepareCase({ repoRoot, suiteRoot, entry, out }) {
  const { caseDef, expected } = entry;
  const fixture = join(out, "fixtures", caseDef.id);
  const built = buildFixtureRepo({
    repoRoot,
    fixturesDir: join(suiteRoot, "fixtures"),
    caseDir: entry.dir,
    caseDef,
    dest: fixture,
  });
  // 同梱した CLI と .git は、ケースが守る対象にしない（パスの照合の対象から外す）。
  const fixtureFiles = listFiles(fixture, (name) => name === ".git" || name === ".specproof-cli");
  // 空のファイルを守る項目は配置しない。無いファイルが空として読まれるなら、そのファイルを消した実行でも
  // 合格する（未較正）。
  const protectedFiles = (pattern) =>
    fixtureFiles
      .filter((file) => new RegExp(`(?:${pattern})$`, "u").test(`/${file}`))
      .map((file) => {
        const content = readFileSync(join(fixture, file), "utf8");
        if (content === "") throw new Error(`skill-eval: ${caseDef.id}: unchanged cannot protect an empty file: ${file}`);
        return { path: file, content };
      });
  // 土台の時点で既に合格する file の contains・count（1 以上）は、何もしなくても合格する。陽性の証拠に
  // ならないので拒む。
  for (const item of expected.checks) {
    for (const leaf of item.type === "anyOf" ? item.checks : [item]) {
      if (leaf.type !== "file" || !isPositiveEvidence(leaf) || !fixtureFiles.includes(leaf.path)) continue;
      const hits = readFileSync(join(fixture, leaf.path), "utf8").match(new RegExp(leaf.pattern, "gu"))?.length ?? 0;
      if (leaf.match === "contains" ? hits > 0 : hits === leaf.count) {
        throw new Error(`skill-eval: ${caseDef.id} ${item.id}: file ${leaf.match} already matches the fixture`);
      }
    }
  }
  return { fixture, built, planned: planChecks(caseDef.id, expected.checks, protectedFiles) };
}

export function stage({ repoRoot, suiteRoot, split, entries, out: outDir, options = {}, versions = detectVersions() }) {
  const settings = { ...DEFAULTS, ...options };
  // 回数・並列数・費用の上限は、引用符で囲まずに実行のコマンドへ入る。数値でなければ、何も書かずに拒む。
  const isCount = (value) => Number.isInteger(value) && value >= 1;
  if (!isCount(settings.runs)) throw new Error("skill-eval: runs must be a positive integer");
  if (!isCount(settings.concurrency)) throw new Error("skill-eval: concurrency must be a positive integer");
  if (settings.maxCostUsd !== undefined && !(Number.isFinite(settings.maxCostUsd) && settings.maxCostUsd > 0)) {
    throw new Error("skill-eval: maxCostUsd must be a positive number");
  }
  assertTargetScope(repoRoot);
  const out = assertOutside(repoRoot, outDir);
  const plugin = join(out, "plugin");
  mkdirSync(plugin, { recursive: true });
  copyTree(join(repoRoot, "plugins", "specproof"), plugin, skipLocalState);

  const cases = {};
  for (const entry of entries) {
    const { caseDef, expected } = entry;
    const { fixture, built, planned } = prepareCase({ repoRoot, suiteRoot, entry, out });
    const caseOut = join(plugin, "evals", caseDef.id);
    mkdirSync(join(caseOut, "graders"), { recursive: true });
    writeFileSync(join(caseOut, "prompt.md"), toPromptFile(entry));
    writeFileSync(
      join(caseOut, "case.yaml"),
      `schema_version: "1.1"\nname: ${yamlValue(caseDef.id)}\ncontext:\n  scaffold_script: "scaffold.sh"\n`,
    );
    writeFileSync(
      join(caseOut, "scaffold.sh"),
      `#!/usr/bin/env bash\nset -euo pipefail\ncp -R ${quoteForShell(`${fixture}/.`)} .\n`,
      { mode: 0o755 },
    );
    for (const grader of planned.graders) writeFileSync(join(caseOut, "graders", `${grader.name}.md`), grader.content);
    const checks = planned.checks;
    cases[caseDef.id] = {
      skill: caseDef.skill,
      category: expected.category,
      expectedAction: expected.expectedAction,
      fixtureHead: built.head,
      checks,
    };
  }

  const fixtures = new Set(entries.map((entry) => entry.caseDef.fixture));
  const traceability = JSON.parse(readFileSync(join(repoRoot, "packages/traceability/package.json"), "utf8"));
  const manifest = {
    schemaVersion: MANIFEST_SCHEMA,
    split,
    createdAt: new Date().toISOString(),
    ...fingerprints(repoRoot, suiteRoot, split, fixtures),
    traceabilityVersion: traceability.version,
    cliBundleHash: cliBundleHash(repoRoot),
    nodeVersion: versions.nodeVersion,
    claudeCodeVersion: versions.claudeCodeVersion,
    settings,
    cases,
  };
  writeFileSync(join(out, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  const staged = stagedHash(out);
  const command = runCommand(out, settings);
  writeFileSync(join(out, "run-command.txt"), `${command}\n`);
  return { out, manifest, command, stagedHash: staged };
}
