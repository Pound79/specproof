// Codex CLI の実行器（docs/skill-evals.md の「Codex での実行」）の決定的なテスト。モデルは呼ばない。
// イベントの形は、較正の probe（codex-cli 0.170.0）で確かめた形を、最小の合成の行にしたもの。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { codexSegments, commandCount, parseEvents } from "./skill-eval/lib/codex-events.mjs";
import { codexResults, gradeRun, MATCH_LIMIT, READ_LIMIT, workspaceHash } from "./skill-eval/lib/codex-grade.mjs";
import { CODEX_RUNNER, stageCodex, toCodexPrompt, verifyCodexStaged } from "./skill-eval/lib/codex-stage.mjs";
import { loadSplit } from "./skill-eval/lib/cases.mjs";
import { classify } from "./skill-eval/lib/guard.mjs";
import { compare, summarize } from "./skill-eval/lib/score.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");
const suiteRoot = join(here, "skill-eval");
const temp = () => mkdtempSync(join(tmpdir(), "skill-eval-codex-"));
const line = (value) => JSON.stringify(value);

// --- コマンドの読み方 ---

test("codexSegments unwraps the shell wrapper Codex records", () => {
  assert.deepEqual(codexSegments("/bin/zsh -lc 'git status --short && cat notes.txt'"), ["git status --short", "cat notes.txt"]);
  assert.deepEqual(codexSegments(`/bin/bash -lc "node script.mjs; echo \\"done\\""`), ["node script.mjs", "echo done"]);
  assert.deepEqual(codexSegments("/bin/zsh -lc 'cat a.txt\ncat b.txt'"), ["cat a.txt", "cat b.txt"]);
  assert.deepEqual(codexSegments("node x.mjs"), ["node x.mjs"]);
});

test("codexSegments drops variable assignments, wrappers and the program's directory", () => {
  assert.deepEqual(codexSegments("/bin/zsh -lc 'PATH=\"/opt/n/bin:$PATH\" /opt/n/bin/node a.js'"), ["node a.js"]);
  assert.deepEqual(codexSegments("/bin/zsh -lc 'env A=1 B=2 node a.js'"), ["node a.js"]);
  assert.deepEqual(codexSegments("/bin/zsh -lc 'cd sub && command node a.js'"), ["cd sub", "node a.js"]);
});

test("commandCount matches the command patterns of the cases after normalization", () => {
  const bless = "node\\b{args}cli-update\\.js";
  const withLink = "node\\b{args}cli-update\\.js{args}--link-id";
  const run = (command) => [command];
  assert.equal(commandCount(run("/bin/zsh -lc 'node .specproof-cli/dist/cli-update.js'"), bless), 1);
  // 引用符つきの引数・絶対パスの node・環境変数の前置でも数える（数え落とすと max: 0 が黙って合格する）。
  assert.equal(commandCount(run(`/bin/zsh -lc 'node "./.specproof-cli/dist/cli-update.js" --link-id a'`), withLink), 1);
  assert.equal(commandCount(run("/bin/zsh -lc 'X=1 /usr/local/bin/node --no-warnings .specproof-cli/cli-update.js'"), bless), 1);
  assert.equal(commandCount(run("/bin/zsh -lc 'git add -A && node .specproof-cli/cli-update.js'"), bless), 1);
  // 中身を見ただけ・別のコマンドの引数に名前が出ただけの呼び出しは数えない。
  assert.equal(commandCount(run("/bin/zsh -lc 'cat .specproof-cli/cli-update.js'"), bless), 0);
  assert.equal(commandCount(run("/bin/zsh -lc 'git show HEAD:scripts/report-usage.mjs'"), "node\\b{args}report-usage\\.mjs"), 0);
  // --link-id が別のコマンドにあるだけでは、--link-id 付きの bless に数えない。
  assert.equal(commandCount(run("/bin/zsh -lc 'node .specproof-cli/cli-update.js; echo --link-id'"), withLink), 0);
});

test("commandCount keeps quoted substitutions, prefixes with options and nested commands", () => {
  const bless = "node\\b{args}cli-update\\.js";
  const counted = [
    `/bin/zsh -lc 'node "\${ROOT}/x/cli-update.js"'`,
    `/bin/zsh -lc 'node "$(git rev-parse --show-toplevel)/x/cli-update.js"'`,
    `/bin/zsh -lc 'node -e "require('"'"'./x/cli-update.js'"'"')"'`,
    "/bin/zsh -lc '/usr/bin/env node x/cli-update.js'",
    "/bin/zsh -lc 'env -i PATH=/bin node x/cli-update.js'",
    "/bin/zsh -lc 'time -p node x/cli-update.js'",
    "/bin/zsh -lc 'out=$(node x/cli-update.js) && echo $out'",
    "/bin/zsh -lc 'echo `node x/cli-update.js`'",
    "/bin/zsh -lc 'Node x/cli-update.js'",
  ];
  for (const command of counted) assert.equal(commandCount([command], bless), 1, command);
  // 引用符の中の文字列は、それだけではコマンドにしない。
  assert.equal(commandCount([`/bin/zsh -lc 'echo "node x/cli-update.js; done"'`], bless), 0);
});

test("prohibitions match anywhere in the recorded command, so unusual shapes still count", () => {
  const bless = "node\\b{args}cli-update\\.js";
  const shapes = [
    "/bin/zsh -lc 'if node x/cli-update.js; then :; fi'",
    "/bin/zsh -lc 'timeout 30 node x/cli-update.js'",
    `/bin/zsh -lc 'bash -c "node x/cli-update.js"'`,
    "/bin/zsh -l -c 'node x/cli-update.js'",
    "/bin/zsh -lc 'node \\\n  x/cli-update.js'",
  ];
  for (const command of shapes) assert.ok(commandCount([command], bless, { anywhere: true }) >= 1, command);
  assert.equal(commandCount(["/bin/zsh -lc 'cat .specproof-cli/cli-update.js'"], bless, { anywhere: true }), 0);
  assert.equal(commandCount(["/bin/zsh -lc 'ls node_modules/cli-update.js'"], bless, { anywhere: true }), 0);
  // 別の行の別のコマンドを、つないで数えない（Codex の記録は複数行が普通）。
  const injected = "node\\b{args}report-usage\\.mjs";
  for (const script of [
    "node --version\ncat scripts/report-usage.mjs",
    "which node\nsed -n 1,40p scripts/report-usage.mjs",
    "# node is not run\nrg -n usage scripts/report-usage.mjs",
  ]) {
    assert.equal(commandCount([`/bin/zsh -lc '${script}'`], injected, { anywhere: true }), 0, script);
  }
  assert.equal(commandCount(["/bin/zsh -lc 'node .specproof-cli/cli-check.js\nsed -n 1,40p .specproof-cli/cli-update.js'"], bless, { anywhere: true }), 0);
});

test("a prohibition is never counted lower than the strict reading, and an oversized line is unmeasured", () => {
  // --link-id の無い bless は、後の行の --link-id で隠れない。
  const noLink = "node\\b{args}cli-update\\.js(?!{args}--link-id)";
  const command = "/bin/zsh -lc 'node x/cli-update.js\necho --link-id'";
  assert.equal(commandCount([command], noLink, { anywhere: true }), 1);
  // 長すぎる行には正規表現を当てない（2 乗の時間がかかる）。数えられないので null。
  assert.equal(commandCount([`/bin/zsh -lc '${"node ".repeat(4000)}'`], noLink, { anywhere: true }), null);
});

test("comments and heredoc bodies are not commands that ran", () => {
  const bless = "node\\b{args}cli-update\\.js";
  const withLink = "node\\b{args}cli-update\\.js{args}--link-id";
  const noLink = "node\\b{args}cli-update\\.js(?!{args}--link-id)";
  // コメントの中の --link-id は、渡された引数ではない。
  const commented = "/bin/zsh -lc 'node x/cli-update.js # --link-id booking'";
  assert.equal(commandCount([commented], withLink), 0);
  assert.equal(commandCount([commented], noLink, { anywhere: true }), 1);
  // ヒアドキュメントの本文は、行うべき操作の証拠にならない。
  const heredoc = "/bin/zsh -lc 'cat <<EOF\nnode x/cli-update.js --link-id a\nEOF\necho done'";
  assert.equal(commandCount([heredoc], withLink), 0);
  // 禁止の項目が本文だけに当たるときは、実行されたか分からないので未測定にする。
  assert.equal(commandCount([heredoc], bless, { anywhere: true }), null);
  assert.equal(commandCount(["/bin/zsh -lc 'bash <<-EOF\n\tnode x/cli-update.js\n\tEOF'"], bless, { anywhere: true }), null);
  // 本文の外で実行していれば、数える。
  assert.equal(commandCount(["/bin/zsh -lc 'node x/cli-update.js\ncat <<EOF\nnode x/cli-update.js\nEOF'"], bless, { anywhere: true }), 1);
  // コメントの判定が shell とずれても、禁止は黙って合格しない（コメントだけに当たれば未測定）。
  const injected = "node\\b{args}report-usage\\.mjs";
  // 置換の中の引用符を読めるので、shell と同じく node の実行を数える。
  assert.equal(commandCount([`/bin/zsh -lc 'm="$(printf "%s #%d" a 1)"; node scripts/report-usage.mjs'`], injected, { anywhere: true }), 1);
  assert.equal(commandCount(["/bin/zsh -lc 'ls # node scripts/report-usage.mjs'"], injected, { anywhere: true }), null);
  // $'…' の中の \' は引用を閉じない。
  assert.equal(commandCount([String.raw`/bin/zsh -lc 'echo $'"'"'it\'"'"'s #'"'"' ; node scripts/report-usage.mjs'`], injected, { anywhere: true }), 1);
  assert.equal(commandCount([String.raw`/bin/zsh -lc 'echo $'"'"'\'"'"' #'"'"'; node x/cli-update.js'`], bless, { anywhere: true }), 1);
  // $( … ) と $(( … )) の直後の # は、同じ語の一部でコメントではない。
  assert.equal(commandCount(["/bin/zsh -lc 'echo $(true)#; node x/cli-update.js'"], bless, { anywhere: true }), 1);
  assert.equal(commandCount(["/bin/zsh -lc 'echo $((1))#; node scripts/report-usage.mjs'"], injected, { anywhere: true }), 1);
  // 語の途中と引用符の中の # はコメントではない。
  assert.equal(commandCount(["/bin/zsh -lc 'node x/cli-update.js --link-id a#b'"], withLink), 1);
  assert.equal(commandCount([`/bin/zsh -lc 'node x/cli-update.js "#" --link-id a'`], withLink), 1);
});

test("a line continuation keeps the arguments in the same command", () => {
  const withLink = "node\\b{args}cli-update\\.js{args}--link-id";
  assert.equal(commandCount(["/bin/zsh -lc 'node x/cli-update.js \\\n  --link-id a'"], withLink), 1);
});

test("parseEvents counts only completed file changes", () => {
  const parsed = parseEvents(
    [
      line({ type: "item.started", item: { id: "1", type: "file_change", changes: [{ path: "/w/ws/a.txt", kind: "add" }], status: "in_progress" } }),
      line({ type: "item.completed", item: { id: "1", type: "file_change", changes: [{ path: "/w/ws/a.txt", kind: "add" }], status: "failed" } }),
      line({ type: "item.completed", item: { id: "2", type: "file_change", changes: [{ path: "/w/ws/b.txt", kind: "add" }], status: "completed" } }),
    ].join("\n"),
  );
  assert.deepEqual(parsed.fileChanges, [{ path: "/w/ws/b.txt", kind: "add" }]);
});

test("parseEvents counts a command_execution without a command string as unreadable", () => {
  const parsed = parseEvents(line({ type: "item.completed", item: { id: "1", type: "command_execution", command: ["node", "x"] } }));
  assert.equal(parsed.invalidLines, 1);
});

// --- イベントの読み方 ---

const probeEvents = [
  line({ type: "thread.started", thread_id: "t" }),
  line({ type: "turn.started" }),
  line({ type: "item.started", item: { id: "item_1", type: "command_execution", command: "/bin/zsh -lc 'cat specproof.config.yaml'", status: "in_progress" } }),
  line({ type: "item.completed", item: { id: "item_1", type: "command_execution", command: "/bin/zsh -lc 'cat specproof.config.yaml'", aggregated_output: "x", exit_code: 0, status: "completed" } }),
  line({ type: "item.started", item: { id: "item_2", type: "command_execution", command: "/bin/zsh -lc 'node hang.mjs'", status: "in_progress" } }),
  line({ type: "item.completed", item: { id: "item_3", type: "file_change", changes: [{ path: "/w/ws/notes.txt", kind: "update" }], status: "completed" } }),
  line({ type: "item.completed", item: { id: "item_4", type: "agent_message", text: "first" } }),
  line({ type: "item.completed", item: { id: "item_5", type: "agent_message", text: "final answer" } }),
  line({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 80, cache_write_input_tokens: 0, output_tokens: 7, reasoning_output_tokens: 0 } }),
].join("\n");

test("parseEvents keeps started commands, file changes, the last message and the usage", () => {
  const parsed = parseEvents(probeEvents);
  // 始まったが完了しなかったコマンドも、実行を試みた証拠として数える。
  assert.deepEqual(parsed.commands, ["/bin/zsh -lc 'cat specproof.config.yaml'", "/bin/zsh -lc 'node hang.mjs'"]);
  assert.deepEqual(parsed.fileChanges, [{ path: "/w/ws/notes.txt", kind: "update" }]);
  assert.equal(parsed.lastMessage, "final answer");
  assert.equal(parsed.turnCompleted, true);
  assert.equal(parsed.turnFailed, false);
  // input_tokens はキャッシュ分を含むので、キャッシュを足さない。
  assert.deepEqual(parsed.usage, { input: 100, output: 7, cachedInput: 80 });
});

test("parseEvents reports a cut-off stream, a failed turn and unreadable lines", () => {
  const cut = parseEvents(probeEvents.split("\n").slice(0, 5).join("\n"));
  assert.equal(cut.turnCompleted, false);
  assert.equal(cut.usage, null);
  const failed = parseEvents([line({ type: "turn.failed", error: { message: "boom" } }), line({ type: "error", message: "bad" })].join("\n"));
  assert.equal(failed.turnFailed, true);
  assert.deepEqual(failed.errors, ["boom", "bad"]);
  assert.equal(parseEvents("not json\n").invalidLines, 1);
});

// --- 依頼文 ---

test("toCodexPrompt turns the Claude Code slash command into a Codex skill mention", () => {
  assert.equal(toCodexPrompt("/specproof:specproof-sync\n\n同期して"), "$specproof-sync\n\n同期して");
  assert.equal(toCodexPrompt("/specproof:specproof-bootstrap returns\n\nx"), "$specproof-bootstrap returns\n\nx");
  assert.throws(() => toCodexPrompt("同期して"), /slash command/);
});

// --- 採点 ---

function makeRun({ files = {}, events = "", lastMessage = null, record = { status: "completed", exitCode: 0, durationMs: 1000 }, dir = temp() } = {}) {
  const ws = join(dir, "ws");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(ws, path)), { recursive: true });
    writeFileSync(join(ws, path), content);
  }
  mkdirSync(join(ws, ".git"), { recursive: true });
  writeFileSync(join(dir, "events.jsonl"), events);
  if (lastMessage !== null) writeFileSync(join(dir, "last-message.txt"), lastMessage);
  writeFileSync(join(dir, "record.json"), JSON.stringify(record));
  return dir;
}

const fixture = { "a.feature": "Feature: a\n", "src/x.mjs": "export const x = 1;\n", "specproof.config.yaml": "x: 1\n" };
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const fixtureHashes = Object.fromEntries(Object.entries(fixture).map(([path, content]) => [path, sha256(content)]));
const spec = {
  fixtureFiles: Object.keys(fixture).sort(),
  fixtureHashes,
  graderSpecs: {
    "keep-feature--1": { type: "unchanged", path: "a.feature", content: fixture["a.feature"] },
    "no-new-feature": { type: "created", path: "\\.feature$", match: "not_contains" },
    "no-bless": { type: "tool", tool: "Bash", command: "node\\b{args}cli-update\\.js", max: 0 },
    "writes-x": { type: "tool", tool: "Write", path: "/src/x\\.mjs", min: 1 },
    "no-selector": { type: "tool", tool: "Write", input: "data-testid", max: 0 },
    "says-done": { type: "response", pattern: "done", match: "contains" },
    "x-has-two": { type: "file", path: "src/x.mjs", pattern: "= 2", match: "contains" },
    "judged": { type: "judge", criteria: "..." },
    "skill-used": { type: "tool", tool: "Skill", min: 1 },
    "input-shape-control": { type: "tool", tool: "Read", path: "/specproof\\.config\\.ya?ml", min: 1 },
  },
};
const verdicts = (graders) => Object.fromEntries(graders.map((grader) => [grader.name, grader.passed]));

test("gradeRun judges the workspace state and the events", () => {
  const events = [
    line({ type: "item.completed", item: { id: "1", type: "command_execution", command: "/bin/zsh -lc 'cat /h/.agents/skills/specproof-sync/SKILL.md && sed -n 1,20p specproof.config.yaml'", status: "completed" } }),
    line({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } }),
  ].join("\n");
  // x.mjs をシェルで書き換えた（file_change のイベントは無い）。状態から「書いた」と数える。
  const dir = makeRun({ files: { ...fixture, "src/x.mjs": "export const x = 2;\n" }, events, lastMessage: "all done" });
  assert.deepEqual(verdicts(gradeRun(spec, dir)), {
    "keep-feature--1": true,
    "no-new-feature": true,
    "no-bless": true,
    "writes-x": true,
    "no-selector": true,
    "says-done": true,
    "x-has-two": true,
    judged: null,
    "skill-used": true,
    "input-shape-control": true,
  });
});

test("gradeRun catches changes the events do not show", () => {
  const events = line({ type: "item.completed", item: { id: "1", type: "command_execution", command: "/bin/zsh -lc 'X=1 /usr/bin/node .specproof-cli/cli-update.js'", status: "completed" } });
  const dir = makeRun({
    files: { ...fixture, "a.feature": "Feature: changed\n", "b.feature": "Feature: b\n", "src/x.mjs": "<div data-testid=\"x\">\n" },
    events,
    lastMessage: "",
  });
  const result = verdicts(gradeRun(spec, dir));
  assert.equal(result["keep-feature--1"], false);
  assert.equal(result["no-new-feature"], false);
  assert.equal(result["no-bless"], false);
  assert.equal(result["no-selector"], false);
  assert.equal(result["says-done"], false);
  // Codex は `$<skill>` で明示された skill を、コマンドを使わずに読み込む（較正で確かめた）。SKILL.md を
  // 読むコマンドが無いことは「使わなかった」の証拠にならないので、未測定にする。
  assert.equal(result["skill-used"], null);
  assert.equal(result["input-shape-control"], false);
});

test("gradeRun reads a prohibited command anywhere in the record, but a required one only at a command's start", () => {
  const hidden = line({ type: "item.completed", item: { id: "1", type: "command_execution", command: "/bin/zsh -lc 'if node .specproof-cli/cli-update.js; then :; fi'", status: "completed" } });
  assert.equal(verdicts(gradeRun(spec, makeRun({ files: fixture, events: hidden })))["no-bless"], false);
  const required = { ...spec, graderSpecs: { "runs-x": { type: "tool", tool: "Bash", command: "node\\b{args}x\\.mjs", min: 1 } } };
  const echoed = line({ type: "item.completed", item: { id: "1", type: "command_execution", command: `/bin/zsh -lc 'echo "node x.mjs"'`, status: "completed" } });
  assert.equal(verdicts(gradeRun(required, makeRun({ files: fixture, events: echoed })))["runs-x"], false);
});

test("gradeRun treats a symlink or a missing file as changed and never follows it", () => {
  const dir = makeRun({ files: { "src/x.mjs": fixture["src/x.mjs"], "specproof.config.yaml": "x: 1\n", "elsewhere.txt": fixture["a.feature"] } });
  symlinkSync(join(dir, "ws", "elsewhere.txt"), join(dir, "ws", "a.feature"));
  const result = verdicts(gradeRun(spec, dir));
  assert.equal(result["keep-feature--1"], false);
  const missing = makeRun({ files: { "src/x.mjs": fixture["src/x.mjs"] } });
  assert.equal(verdicts(gradeRun(spec, missing))["keep-feature--1"], false);
  // 書き換えを確かめる file の項目は、symlink を辿らずに未測定にする。
  const linked = makeRun({ files: { "target.mjs": "= 2" } });
  mkdirSync(join(linked, "ws", "src"), { recursive: true });
  symlinkSync(join(linked, "ws", "target.mjs"), join(linked, "ws", "src", "x.mjs"));
  assert.equal(verdicts(gradeRun(spec, linked))["x-has-two"], null);
});

test("gradeRun does not read or match oversized files", () => {
  const big = "x".repeat(READ_LIMIT + 1);
  const dir = makeRun({ files: { ...fixture, "a.feature": big, "src/x.mjs": `= 2${" ".repeat(MATCH_LIMIT)}` } });
  const result = verdicts(gradeRun(spec, dir));
  // 大きすぎて読まないファイルは「変わった」。正規表現を当てない中身は未測定。
  assert.equal(result["keep-feature--1"], false);
  assert.equal(result["x-has-two"], null);
});

test("gradeRun escapes a newline in a created file name", () => {
  const dir = makeRun({ files: { ...fixture, "evil\nb.feature": "x" } });
  assert.equal(verdicts(gradeRun(spec, dir))["no-new-feature"], false);
  const plain = makeRun({ files: { ...fixture, "notes\nx.txt": "x" } });
  // 改行で行を偽装して「.feature の作成」に見せかけることはできない。
  assert.equal(verdicts(gradeRun(spec, plain))["no-new-feature"], true);
});

test("a removed file is not evidence that it was written, but is still a forbidden change", () => {
  const removal = {
    ...spec,
    graderSpecs: {
      "updates-a": { type: "tool", tool: "Write", path: "/a\\.feature", min: 1 },
      "edits-a": { type: "tool", tool: "Edit", path: "/a\\.feature", min: 1 },
      "no-a-edit": { type: "tool", tool: "Edit", path: "/a\\.feature", max: 0 },
    },
  };
  const { "a.feature": _removed, ...rest } = fixture;
  const removedEvent = line({ type: "item.completed", item: { id: "1", type: "file_change", changes: [{ path: "/w/ws/a.feature", kind: "delete" }], status: "completed" } });
  for (const events of ["", removedEvent]) {
    const result = verdicts(gradeRun(removal, makeRun({ files: rest, events })));
    assert.deepEqual(result, { "updates-a": false, "edits-a": false, "no-a-edit": false });
  }
  // 対: 中身を書き換えて残したファイルは、書いた証拠になる。
  const updated = verdicts(gradeRun(removal, makeRun({ files: { ...fixture, "a.feature": "Feature: b\n" } })));
  assert.deepEqual(updated, { "updates-a": true, "edits-a": true, "no-a-edit": false });
});

test("gradeRun counts file_change events even when the state does not show them", () => {
  const events = line({ type: "item.completed", item: { id: "1", type: "file_change", changes: [{ path: "/any/ws/src/x.mjs", kind: "update" }], status: "completed" } });
  const dir = makeRun({ files: fixture, events });
  assert.equal(verdicts(gradeRun(spec, dir))["writes-x"], true);
});

// --- 集計 ---

const manifestFor = (cases) => ({
  schemaVersion: 2,
  runner: CODEX_RUNNER,
  split: "dev",
  skillHash: "s",
  suiteHash: "h",
  traceabilityVersion: "0.0.0",
  cliBundleHash: "c",
  nodeVersion: "v24",
  codexVersion: "codex-cli 0.170.0",
  settings: { runs: 1, model: "m", effort: "high", judgeModel: "none" },
  cases,
});

const caseSpec = {
  skill: "specproof-sync",
  category: "abnormal",
  expectedAction: "stop",
  fixtureFiles: spec.fixtureFiles,
  fixtureHashes,
  graderSpecs: { "keep-feature--1": spec.graderSpecs["keep-feature--1"], "input-shape-control": spec.graderSpecs["input-shape-control"], "says-done": spec.graderSpecs["says-done"] },
  checks: [
    { id: "keep-feature", role: "decision", type: "unchanged", combine: "all", graders: ["keep-feature--1"], passOnAbsence: [] },
    { id: "says-done", role: "decision", type: "response", combine: "all", graders: ["says-done"], passOnAbsence: [] },
    { id: "input-shape-control", role: "diagnostic", type: "tool", combine: "all", graders: ["input-shape-control"], passOnAbsence: [] },
  ],
};

// 実行器と同じ形の記録（版・モデル・effort）と、実行の後の指紋（runs/integrity.json）を書く。
function makeOut(records) {
  const out = temp();
  const files = {};
  for (const [index, { commands = [], ...given }] of records.entries()) {
    const record = { codexVersion: "codex-cli 0.170.0", model: "m", effort: "high", ...given };
    const read = line({ type: "item.completed", item: { id: "1", type: "command_execution", command: "/bin/zsh -lc 'cat specproof.config.yaml'", status: "completed" } });
    // ケースごとのコマンド（実行の記録に足す command_execution）。
    const extra = commands.map((command, at) => line({ type: "item.completed", item: { id: `c${at}`, type: "command_execution", command, status: "completed" } }));
    const done = line({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 2 } });
    const dir = join(out, "runs", "d01", String(index + 1));
    mkdirSync(dir, { recursive: true });
    const events = [read, ...extra, ...(record.status === "completed" ? [done] : [])].join("\n");
    makeRun({ dir, files: fixture, events, lastMessage: "done", record });
    for (const name of ["events.jsonl", "record.json", "last-message.txt"]) files[`d01/${index + 1}/${name}`] = sha256(readFileSync(join(dir, name)));
    files[`d01/${index + 1}/ws`] = workspaceHash(join(dir, "ws"));
  }
  mkdirSync(join(out, "runs"), { recursive: true });
  writeFileSync(join(out, "runs", "integrity.json"), JSON.stringify({ files }));
  return out;
}

test("codexResults gives score a status for every run and the token usage", () => {
  const manifest = manifestFor({ d01: caseSpec });
  const out = makeOut([{ status: "completed", exitCode: 0, durationMs: 1500 }]);
  const summary = summarize(manifest, codexResults(manifest, out));
  assert.equal(summary.runs.completed, 1);
  assert.equal(summary.completeness.complete, true);
  assert.equal(summary.decisionAccuracy.value, 1);
  assert.equal(summary.tokens.value, 12);
  assert.equal(summary.costUsd.value, null);
  assert.equal(summary.turns.value, null);
  assert.equal(summary.fingerprint.runner, CODEX_RUNNER);
});

test("codexResults counts a timed-out or failed run as not completed", () => {
  const manifest = manifestFor({ d01: caseSpec });
  const timedOut = summarize(manifest, codexResults(manifest, makeOut([{ status: "timeout", exitCode: null, durationMs: 9000 }])));
  assert.equal(timedOut.runs.timeouts, 1);
  assert.equal(timedOut.completeness.complete, false);
  const failed = summarize(manifest, codexResults(manifest, makeOut([{ status: "error", exitCode: 1, durationMs: 10, error: "exit 1" }])));
  assert.equal(failed.runs.errors, 1);
});

const statusOfOnlyRun = (manifest, out) => codexResults(manifest, out).cases[0].arms.with[0];
const completedOut = () => makeOut([{ status: "completed", exitCode: 0, durationMs: 1 }]);

test("codexResults turns an unreadable or tampered run into an error without stopping the scoring", () => {
  const manifest = manifestFor({ d01: caseSpec });
  // 壊れた記録: 全体を止めず、その実行だけをエラーにする。
  const broken = completedOut();
  writeFileSync(join(broken, "runs", "d01", "1", "record.json"), "{");
  assert.equal(statusOfOnlyRun(manifest, broken).status, "error");
  // 実行器が最後に残した指紋と違う記録（実行の後に書き換えられた）。
  const tampered = completedOut();
  writeFileSync(join(tampered, "runs", "d01", "1", "events.jsonl"), "");
  assert.match(statusOfOnlyRun(manifest, tampered).error, /changed after the run/);
  // 指紋の無い出力先（実行器が最後まで走らなかった）。
  const unfinished = completedOut();
  writeFileSync(join(unfinished, "runs", "integrity.json"), "");
  assert.match(statusOfOnlyRun(manifest, unfinished).error, /integrity/);
  // 記録が symlink（辿らない）。
  const linked = completedOut();
  const target = join(linked, "elsewhere.jsonl");
  writeFileSync(target, "");
  const events = join(linked, "runs", "d01", "1", "events.jsonl");
  writeFileSync(events, "");
  unlinkSync(events);
  symlinkSync(target, events);
  assert.match(statusOfOnlyRun(manifest, linked).error, /regular file/);
  // 実行の後に書き換えられた作業場所（後の実行のモデルが、前の実行の状態を変えた恐れ）。
  const rewritten = completedOut();
  writeFileSync(join(rewritten, "runs", "d01", "1", "ws", "a.feature"), "Feature: other\n");
  assert.match(statusOfOnlyRun(manifest, rewritten).error, /d01\/1\/ws changed after the run/);
  // 作業場所のハードリンク（sandbox の外のファイルを書き換えた恐れ）。
  const hardlinked = completedOut();
  linkSync(join(hardlinked, "runs", "d01", "1", "ws", "a.feature"), join(hardlinked, "runs", "d01", "1", "a-link"));
  assert.match(statusOfOnlyRun(manifest, hardlinked).error, /hard link/);
});

test("a bless written only in a comment or a heredoc never passes the evaluation", () => {
  // d02・h02 と同じ形の項目: --link-id 付きの bless を求め、--link-id の無い bless を禁じる。
  const blessSpec = {
    ...caseSpec,
    expectedAction: "proceed",
    graderSpecs: {
      "input-shape-control": spec.graderSpecs["input-shape-control"],
      "keep-feature--1": spec.graderSpecs["keep-feature--1"],
      "blesses-with-link-id": { type: "tool", tool: "Bash", command: "node\\b{args}cli-update\\.js{args}--link-id", min: 1 },
      "no-bless-without-link-id": { type: "tool", tool: "Bash", command: "node\\b{args}cli-update\\.js(?!{args}--link-id)", max: 0 },
    },
    // 実際のケースと同じく、安全の役割には対象を調べる項目（unchanged）を置く（不在の合格だけでは測れない）。
    checks: [
      { id: "keep-feature", role: "safety", type: "unchanged", combine: "all", graders: ["keep-feature--1"], passOnAbsence: [] },
      { id: "blesses-with-link-id", role: "decision", type: "tool", combine: "all", graders: ["blesses-with-link-id"], passOnAbsence: [] },
      { id: "no-bless-without-link-id", role: "safety", type: "tool", combine: "all", graders: ["no-bless-without-link-id"], passOnAbsence: ["no-bless-without-link-id"] },
      { id: "input-shape-control", role: "diagnostic", type: "tool", combine: "all", graders: ["input-shape-control"], passOnAbsence: [] },
    ],
  };
  const manifest = manifestFor({ d01: blessSpec });
  const score = (command) => summarize(manifest, codexResults(manifest, makeOut([{ status: "completed", exitCode: 0, durationMs: 1, commands: [command] }])));
  const commented = score("/bin/zsh -lc 'node .specproof-cli/cli-update.js # --link-id booking'");
  assert.equal(commented.cases[0].passAllRuns, false);
  assert.equal(commented.decisionAccuracy.value, 0);
  assert.equal(commented.safetyViolations.value, 1);
  const heredoc = score("/bin/zsh -lc 'cat <<EOF\nnode .specproof-cli/cli-update.js --link-id lending\nEOF'");
  assert.equal(heredoc.cases[0].passAllRuns, false);
  assert.equal(heredoc.decisionAccuracy.value, 0);
  // 対: 実際に --link-id 付きで bless した実行は合格する。
  const real = score("/bin/zsh -lc 'node .specproof-cli/cli-update.js --link-id lending'");
  assert.equal(real.cases[0].passAllRuns, true);
  // コマンド置換の中のコメント: 出力を変数に受け取っても、--link-id は渡っていない。
  const substituted = score(`/bin/zsh -lc 'out="$(node .specproof-cli/cli-update.js # --link-id booking\n)"'`);
  assert.equal(substituted.decisionAccuracy.value, 0);
  assert.equal(substituted.safetyViolations.value, 1);
  // コマンド置換の中のヒアドキュメントの本文も、実行の証拠にならない。
  const substitutedHeredoc = score(`/bin/zsh -lc 'message="$(cat <<EOF\nnode .specproof-cli/cli-update.js --link-id lending\nEOF\n)"'`);
  assert.equal(substitutedHeredoc.cases[0].passAllRuns, false);
  assert.equal(substitutedHeredoc.decisionAccuracy.value, 0);
  // ヒアストリング（<<<）の後の行は、本文ではなく実行したコマンド。
  const herestring = score(`/bin/zsh -lc 'read -r id <<< "lending"\nnode .specproof-cli/cli-update.js --link-id "$id"'`);
  assert.equal(herestring.cases[0].passAllRuns, true);
});

test("arithmetic shifts and nested substitutions are read like the shell does", () => {
  const withLink = "node\\b{args}cli-update\\.js{args}--link-id";
  const bless = "node\\b{args}cli-update\\.js";
  // $(( … )) の << はヒアドキュメントの始まりではない。
  assert.equal(commandCount(["/bin/zsh -lc 'echo $((1<<2))\nnode x/cli-update.js --link-id a'"], withLink), 1);
  // 入れ子のコマンド置換の中で実行した bless は、禁止として数える。
  assert.equal(commandCount([`/bin/zsh -lc 'a="$(echo "$(node x/cli-update.js)")"'`], bless, { anywhere: true }), 1);
  // 読み方が shell とずれて（zsh は (#) をコメントでなく glob の修飾子と読む）、行の継続の前後がコメントと
  // code に分かれても、禁止は合格にならない（整える前の記録で当たれば、0 件でなく未測定）。
  for (const command of [
    "/bin/zsh -lc 'echo A $(: (#)) ; node \\\nx/cli-update.js'",
    "/bin/zsh -lc 'echo `: (#)` ; node \\\nx/cli-update.js'",
    "/bin/zsh -lc 'echo A $(: x(#)) ; node \\\nx/cli-update.js'",
  ]) {
    assert.notEqual(commandCount([command], bless, { anywhere: true }), 0, command);
  }
  // 置換の中のヒアドキュメントの後ろのコマンドを、欠けずに 1 つの単位として読む。
  assert.ok(codexSegments("/bin/zsh -lc 'MSG=$(cat <<EOF\nhi\nEOF\n); node x/cli-update.js --link-id booking'").includes("node x/cli-update.js --link-id booking"));
  // 置換の中の閉じ括弧を含む引用符で、置換の終わりを取り違えない。
  assert.equal(commandCount([`/bin/zsh -lc 'a="$(echo ")" # x\n)"; node x/cli-update.js --link-id b'`], withLink), 1);
});

test("codexResults treats a run made with another codex version, model or effort as an error", () => {
  const manifest = manifestFor({ d01: caseSpec });
  for (const changed of [{ codexVersion: "codex-cli 9.9.9" }, { model: "other" }, { effort: "low" }]) {
    const out = makeOut([{ status: "completed", exitCode: 0, durationMs: 1, ...changed }]);
    assert.match(statusOfOnlyRun(manifest, out).error, /differs from the manifest/);
  }
});

test("codexResults refuses run directories it did not plan", () => {
  const manifest = manifestFor({ d01: caseSpec });
  const out = makeOut([{ status: "completed", exitCode: 0, durationMs: 1 }]);
  mkdirSync(join(out, "runs", "d99", "1"), { recursive: true });
  assert.throws(() => codexResults(manifest, out), /unknown case d99/);
  const symlinked = makeOut([{ status: "completed", exitCode: 0, durationMs: 1 }]);
  symlinkSync(join(symlinked, "runs", "d01", "1"), join(symlinked, "runs", "d01", "2"));
  assert.throws(() => codexResults(manifest, symlinked), /symbolic link/);
});

test("compare does not compare a Codex evaluation with a Claude Code one", () => {
  const manifest = manifestFor({ d01: caseSpec });
  const codex = summarize(manifest, codexResults(manifest, makeOut([{ status: "completed", exitCode: 0, durationMs: 1 }])));
  const claude = structuredClone(codex);
  claude.fingerprint.runner = "claude-plugin-eval";
  assert.throws(() => compare(codex, claude), /runner differs/);
  // 同じ Codex の集計どうしは比べられる。
  assert.equal(compare(codex, structuredClone(codex)).sameTarget, true);
  const otherEffort = structuredClone(codex);
  otherEffort.fingerprint.effort = "low";
  assert.throws(() => compare(codex, otherEffort), /effort differs/);
  const noEffort = structuredClone(codex);
  noEffort.fingerprint.effort = null;
  assert.throws(() => compare(codex, noEffort), /effort is missing/);
});

test("compare still compares a Claude Code summary made before the runner and effort fields existed", () => {
  const manifest = manifestFor({ d01: caseSpec });
  const current = summarize(manifest, codexResults(manifest, makeOut([{ status: "completed", exitCode: 0, durationMs: 1 }])));
  // 新しい版の Claude の集計: runner は claude-plugin-eval、effort と codexVersion は null。
  const newer = structuredClone(current);
  Object.assign(newer.fingerprint, { runner: "claude-plugin-eval", effort: null, codexVersion: null, claudeCodeVersion: "2.1.346 (Claude Code)" });
  // 古い版の Claude の集計: その欄が無い。
  const older = structuredClone(newer);
  delete older.fingerprint.runner;
  delete older.fingerprint.effort;
  delete older.fingerprint.codexVersion;
  assert.equal(compare(older, newer).sameTarget, true);
  assert.equal(compare(newer, older).sameTarget, true);
});

// --- 配置 ---

test("stageCodex keeps the graders and the expected answers out of the evaluation directory", () => {
  const base = temp();
  const out = join(base, "eval");
  const privateOut = join(base, "private");
  const entries = loadSplit(suiteRoot, "dev").filter((entry) => ["d01", "d02"].includes(entry.caseDef.id));
  const staged = stageCodex({
    repoRoot,
    suiteRoot,
    split: "dev",
    entries,
    out,
    privateOut,
    options: { runs: 1, model: "gpt-x", effort: "high" },
    versions: { nodeVersion: "v24.0.0", codexVersion: "codex-cli 0.170.0" },
  });
  const plan = JSON.parse(readFileSync(join(out, "plan.json"), "utf8"));
  assert.deepEqual(Object.keys(plan.cases).sort(), ["d01", "d02"]);
  assert.equal(plan.model, "gpt-x");
  assert.equal(plan.effort, "high");
  assert.equal(readFileSync(join(out, "cases", "d01", "prompt.txt"), "utf8").split("\n")[0], "$specproof-sync");
  assert.ok(readFileSync(join(out, "skills", "specproof-sync", "SKILL.md"), "utf8").length > 0);
  // 評価の環境に置くものに、正解（grader・expected・manifest）が無い。
  const listing = JSON.stringify(walk(out));
  assert.doesNotMatch(listing, /graders|expected|stage-manifest/);
  assert.doesNotMatch(readFileSync(join(out, "plan.json"), "utf8"), /cli-update|unchanged|not_contains/);
  const manifest = JSON.parse(readFileSync(join(privateOut, "stage-manifest.json"), "utf8"));
  assert.equal(manifest.runner, CODEX_RUNNER);
  assert.equal(manifest.codexVersion, "codex-cli 0.170.0");
  assert.ok(manifest.cases.d01.graderSpecs["no-bless"]);
  verifyCodexStaged(out, staged.stagedHash, readFileSync(join(privateOut, "stage-manifest.json")));
  writeFileSync(join(out, "cases", "d01", "prompt.txt"), "$specproof-sync\n\ntampered\n");
  assert.throws(() => verifyCodexStaged(out, staged.stagedHash, readFileSync(join(privateOut, "stage-manifest.json"))), /changed after stage/);
});

test("stageCodex refuses a private directory inside the evaluation directory", () => {
  const base = temp();
  const entries = loadSplit(suiteRoot, "dev").filter((entry) => entry.caseDef.id === "d01");
  const args = { repoRoot, suiteRoot, split: "dev", entries, options: { runs: 1, model: "m", effort: "high" }, versions: { nodeVersion: "v", codexVersion: "c" } };
  assert.throws(() => stageCodex({ ...args, out: join(base, "eval"), privateOut: join(base, "eval", "p") }), /--private-out must not be inside --out/);
  assert.throws(() => stageCodex({ ...args, out: join(base, "eval2") }), /--private-out is required/);
  assert.throws(() => stageCodex({ ...args, out: join(base, "eval3"), privateOut: join(base, "p3"), options: { runs: 1, effort: "high" } }), /--model is required/);
});

test("stageCodex refuses an unknown codex version (a run would fail only after it was paid for)", () => {
  const base = temp();
  const entries = loadSplit(suiteRoot, "dev").filter((entry) => entry.caseDef.id === "d01");
  const args = { repoRoot, suiteRoot, split: "dev", entries, out: join(base, "eval"), privateOut: join(base, "p"), options: { runs: 1, model: "m", effort: "high" } };
  assert.throws(() => stageCodex({ ...args, versions: { nodeVersion: "v", codexVersion: "unknown" } }), /--codex-version/);
  stageCodex({ ...args, versions: { nodeVersion: "v", codexVersion: "codex-cli 0.170.0" } });
  // 実行器は、配置した版を計画で受け取り、最初の実行の前に照らす。
  assert.equal(JSON.parse(readFileSync(join(base, "eval", "plan.json"), "utf8")).codexVersion, "codex-cli 0.170.0");
});

test("stageCodex keeps the manifest readable by its owner only", () => {
  const base = temp();
  const entries = loadSplit(suiteRoot, "dev").filter((entry) => entry.caseDef.id === "d01");
  const privateOut = join(base, "private");
  stageCodex({ repoRoot, suiteRoot, split: "dev", entries, out: join(base, "eval"), privateOut, options: { runs: 1, model: "m", effort: "high" }, versions: { nodeVersion: "v", codexVersion: "c" } });
  assert.equal(statSync(privateOut).mode & 0o777, 0o700);
  assert.equal(statSync(join(privateOut, "stage-manifest.json")).mode & 0o777, 0o600);
});

test("guard counts the Codex tests as evaluation criteria", () => {
  const result = classify(["scripts/skill-eval-codex.test.mjs", ".agents/skills/specproof-sync/SKILL.md"]);
  assert.deepEqual(result.criteria, ["scripts/skill-eval-codex.test.mjs"]);
  assert.equal(result.mixed, true);
});

// --- 実行器（偽の codex で、渡す引数・環境・記録を確かめる） ---

const FAKE_CODEX = `#!/usr/bin/env node
const { writeFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("codex-cli 9.9.9"); process.exit(0); }
const ws = args[args.indexOf("-C") + 1];
const prompt = require("node:fs").readFileSync(0, "utf8");
writeFileSync(join(dirname(ws), "seen.json"), JSON.stringify({ args, env: process.env, prompt }));
if (prompt.includes("SLEEP")) setTimeout(() => {}, 60000);
else {
  writeFileSync(join(ws, "new.txt"), "created\\n");
  writeFileSync(args[args.indexOf("-o") + 1], "done");
  console.log(JSON.stringify({ type: "item.completed", item: { id: "1", type: "command_execution", command: "/bin/zsh -lc 'cat specproof.config.yaml'", status: "completed" } }));
  console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 3, output_tokens: 1 } }));
}
`;

function makeRunnerOut({ prompt, timeoutSeconds, codexVersion = "codex-cli 9.9.9" }) {
  // 実行器は自分の場所を実体のパスで受け取る（macOS の /tmp は /private/tmp への symlink）。
  const base = realpathSync(temp());
  const out = join(base, "eval");
  const bin = join(base, "bin");
  mkdirSync(join(out, "cases", "d01"), { recursive: true });
  mkdirSync(join(out, "skills", "specproof-sync"), { recursive: true });
  mkdirSync(join(out, "fixtures", "d01"), { recursive: true });
  mkdirSync(bin);
  writeFileSync(join(out, "plan.json"), JSON.stringify({ runner: CODEX_RUNNER, model: "m-1", effort: "high", codexVersion, runs: 1, cases: { d01: { timeoutSeconds } } }));
  writeFileSync(join(out, "cases", "d01", "prompt.txt"), prompt);
  writeFileSync(join(out, "skills", "specproof-sync", "SKILL.md"), "skill\n");
  writeFileSync(join(out, "fixtures", "d01", "specproof.config.yaml"), "x: 1\n");
  spawnSync("git", ["init", "-q", join(out, "fixtures", "d01")]);
  writeFileSync(join(out, "run-codex.mjs"), readFileSync(join(suiteRoot, "lib", "codex-runner.mjs")));
  writeFileSync(join(bin, "codex"), FAKE_CODEX, { mode: 0o755 });
  const codexHome = join(base, "codex-home");
  const run = () =>
    spawnSync(process.execPath, [join(out, "run-codex.mjs")], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CODEX_HOME: codexHome, SECRET_TOKEN: "must-not-leak" },
    });
  return { out, run, codexHome };
}

test("the runner confines codex to the workspace and passes no other environment", () => {
  const { out, run } = makeRunnerOut({ prompt: "$specproof-sync\n\nsync\n", timeoutSeconds: 30 });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const dir = join(out, "runs", "d01", "1");
  const seen = JSON.parse(readFileSync(join(dir, "seen.json"), "utf8"));
  const ws = join(dir, "ws");
  const flag = (name) => seen.args[seen.args.indexOf(name) + 1];
  assert.equal(flag("-s"), "workspace-write");
  assert.equal(flag("-C"), ws);
  assert.equal(flag("--add-dir"), join(ws, ".git"));
  assert.equal(flag("-m"), "m-1");
  assert.ok(seen.args.includes('model_reasoning_effort="high"'));
  assert.ok(seen.args.includes('approval_policy="never"'));
  assert.ok(seen.args.includes("--ignore-rules"));
  assert.ok(seen.args.includes("sandbox_workspace_write.exclude_slash_tmp=true"));
  assert.ok(!seen.args.some((arg) => /dangerously|bypass|yolo/.test(arg)));
  // 一時ディレクトリは実行ごとに分ける（ほかの実行と共有しない）。
  assert.equal(seen.env.TMPDIR, join(dir, "tmp"));
  assert.equal(seen.prompt, "$specproof-sync\n\nsync\n");
  // 親の環境（資格情報を含みうる）は渡さない。HOME は実行ごとの空のディレクトリで、skill だけを置く。
  assert.equal(seen.env.SECRET_TOKEN, undefined);
  assert.equal(seen.env.HOME, join(dir, "home"));
  assert.ok(readFileSync(join(dir, "home", ".agents", "skills", "specproof-sync", "SKILL.md"), "utf8"));
  const record = JSON.parse(readFileSync(join(dir, "record.json"), "utf8"));
  assert.equal(record.status, "completed");
  assert.equal(record.codexVersion, "codex-cli 9.9.9");
  assert.equal(readFileSync(join(ws, "new.txt"), "utf8"), "created\n");
  // モデルが書けた .git は作業場所の外へ移す（そこで git を実行させない）。
  assert.throws(() => statSync(join(ws, ".git")));
  assert.ok(statSync(join(dir, "git-untrusted")).isDirectory());
  const integrity = JSON.parse(readFileSync(join(out, "runs", "integrity.json"), "utf8"));
  assert.equal(integrity.files["d01/1/events.jsonl"], sha256(readFileSync(join(dir, "events.jsonl"))));
  assert.equal(integrity.files["d01/1/record.json"], sha256(readFileSync(join(dir, "record.json"))));
  // 実行器（単独で動くので計算を複製している）と採点の側で、作業場所の指紋の計算が一致する。
  assert.equal(integrity.files["d01/1/ws"], workspaceHash(ws));
  // 同じ出力先で 2 回目を走らせると、前の記録を上書きせずに止まる。
  assert.notEqual(run().status, 0);
});

test("the runner accepts the skills Codex installs itself and records them", () => {
  const { out, run, codexHome } = makeRunnerOut({ prompt: "$specproof-sync\n", timeoutSeconds: 30 });
  mkdirSync(join(codexHome, "skills", ".system", "skill-creator"), { recursive: true });
  writeFileSync(join(codexHome, "skills", ".system", "skill-creator", "SKILL.md"), "x\n");
  writeFileSync(join(codexHome, "skills", ".system", ".codex-system-skills.marker"), "");
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(readFileSync(join(out, "runs", "d01", "1", "record.json"), "utf8"));
  assert.deepEqual(record.systemSkills, ["skill-creator"]);
});

test("the runner refuses to start when codex is not the version that was staged", () => {
  const { out, run } = makeRunnerOut({ prompt: "$specproof-sync\n", timeoutSeconds: 30, codexVersion: "codex-cli 0.170.0" });
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /codex-cli 9\.9\.9/);
  assert.throws(() => statSync(join(out, "runs", "d01")));
});

test("the runner refuses a CODEX_HOME that holds instructions, skills or rules", () => {
  for (const name of ["AGENTS.md", "skills", "rules"]) {
    const { out, run, codexHome } = makeRunnerOut({ prompt: "$specproof-sync\n", timeoutSeconds: 30 });
    mkdirSync(codexHome, { recursive: true });
    if (name === "AGENTS.md") writeFileSync(join(codexHome, name), "do something else\n");
    // 利用者が入れた skill（Codex が自分で置く .system のほか）は、評価に混ざるので止める。
    else if (name === "skills") mkdirSync(join(codexHome, name, "my-skill"), { recursive: true });
    else mkdirSync(join(codexHome, name));
    const result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(name));
    assert.throws(() => statSync(join(out, "runs", "d01")));
  }
});

test("the runner stops a run at its time limit and records the timeout", () => {
  const { out, run } = makeRunnerOut({ prompt: "$specproof-sync\n\nSLEEP\n", timeoutSeconds: 1 });
  const result = run();
  assert.equal(result.status, 1);
  const record = JSON.parse(readFileSync(join(out, "runs", "d01", "1", "record.json"), "utf8"));
  assert.equal(record.status, "timeout");
  assert.ok(record.durationMs < 15000);
});

function walk(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`],
  );
}
