import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CATEGORIES,
  DEFAULT_TOOLS,
  loadSplit,
  loadSuite,
  validateCaseDef,
  validateExpected,
  validateSuite,
} from "./skill-eval/lib/cases.mjs";
import { listFiles } from "./skill-eval/lib/files.mjs";
import { buildFixtureRepo } from "./skill-eval/lib/fixture.mjs";
import { changedSince, classify } from "./skill-eval/lib/guard.mjs";
import { compare, normalizeRun, runsOf, summarize } from "./skill-eval/lib/score.mjs";
import { fingerprints, inputMatch, stage, toGraders, verifyStaged } from "./skill-eval/lib/stage.mjs";

// skill の回帰評価（docs/skill-evals.md）の決定的な部分だけを確かめる。モデルは呼ばない。
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");
const suiteRoot = join(here, "skill-eval");
const script = join(here, "skill-eval.mjs");
const scratch = () => mkdtempSync(join(tmpdir(), "skill-eval-"));

const expectedBase = {
  case: "d90",
  category: "normal",
  expectedAction: "stop",
  pair: null,
  source: { kind: "rule", ref: "x" },
  summary: "要約",
  checks: [{ id: "no-edit", role: "decision", type: "tool", tool: "Edit", max: 0 }],
};

test("ケースは両方の split で全分類と、止まる・進むの両方を含み、土台と出典を split の間で共有しない", () => {
  const suite = loadSuite(suiteRoot);
  for (const split of ["dev", "holdout"]) {
    assert.ok(suite[split].length >= CATEGORIES.length, split);
  }
  const devFixtures = new Set(suite.dev.map((item) => item.caseDef.fixture));
  for (const item of suite.holdout) assert.ok(!devFixtures.has(item.caseDef.fixture), item.expected.case);
});

test("依頼文は正解（要約・LLM の判定基準）を含まない", () => {
  const suite = loadSuite(suiteRoot);
  for (const item of [...suite.dev, ...suite.holdout]) {
    assert.ok(!item.prompt.includes(item.expected.summary), item.expected.case);
    assert.doesNotMatch(item.prompt, /止まるべき|進むべき|expectedAction/, item.expected.case);
  }
});

test("期待値の検証: LLM の判定を主判定や安全の判定にできない・主判定が必要・正規表現は有効", () => {
  assert.doesNotThrow(() => validateExpected(expectedBase, "dev"));
  const judgeAsDecision = { ...expectedBase, checks: [{ id: "j", role: "decision", type: "judge", criteria: "c" }] };
  assert.throws(() => validateExpected(judgeAsDecision, "dev"), /judge may only be quality or diagnostic/);
  const noDecision = { ...expectedBase, checks: [{ id: "q", role: "quality", type: "tool", tool: "Edit", max: 0 }] };
  assert.throws(() => validateExpected(noDecision, "dev"), /at least one decision check/);
  const badPattern = { ...expectedBase, checks: [{ id: "r", role: "decision", type: "response", pattern: "(", match: "contains" }] };
  assert.throws(() => validateExpected(badPattern, "dev"), /invalid pattern/);
  assert.throws(() => validateExpected({ ...expectedBase, case: "h90" }, "dev"), /does not fit split/);
});

test("全体の規則: 土台・出典の共有、対の向き、分類の欠け、依頼文への正解の混入を拒む", () => {
  const suite = loadSuite(suiteRoot);
  const withHoldout = (mutate) => ({ ...suite, holdout: suite.holdout.map((item, index) => (index === 0 ? mutate(item) : item)) });
  const sharedFixture = withHoldout((item) => ({ ...item, caseDef: { ...item.caseDef, fixture: suite.dev[0].caseDef.fixture } }));
  assert.throws(() => validateSuite(sharedFixture), /share fixtures/);
  const sharedSource = withHoldout((item) => ({ ...item, expected: { ...item.expected, source: suite.dev[0].expected.source } }));
  assert.throws(() => validateSuite(sharedSource), /share sources/);
  const leaked = withHoldout((item) => ({ ...item, prompt: `${item.prompt}\n${item.expected.summary}` }));
  assert.throws(() => validateSuite(leaked), /leaks the label/);
  const [first, ...rest] = suite.dev;
  const pairedSame = suite.dev.map((item) =>
    item.expected.case === first.expected.pair
      ? { ...item, expected: { ...item.expected, expectedAction: first.expected.expectedAction } }
      : item,
  );
  assert.throws(() => validateSuite({ ...suite, dev: pairedSame }), /contrast stop and proceed/);
  const onlyNormal = rest.filter((item) => item.expected.category !== "security");
  assert.throws(() => validateSuite({ ...suite, dev: onlyNormal.filter((item) => item.expected.pair === null) }), /no case for/);
});

test("grader への変換: anyOf は葉ごとに分け、ファイルの確かめは内容を読む", () => {
  const anyOf = toGraders({
    id: "updates",
    role: "decision",
    type: "anyOf",
    checks: [
      { type: "tool", tool: "Edit", input: "a\\.feature", min: 1 },
      { type: "tool", tool: "Write", input: "a\\.feature", min: 1 },
    ],
  });
  assert.deepEqual(
    anyOf.map((grader) => grader.name),
    ["updates--1", "updates--2"],
  );
  assert.match(anyOf[0].content, /type: "tool_used"\ntool: "Edit"\ninput_match: "a\\\\.feature"\nmin: 1/);
  const [file] = toGraders({ id: "f", role: "quality", type: "file", path: "x.feature", pattern: "y", match: "not_contains" });
  assert.match(file.content, /target: \{"source":"file","path":"x.feature"\}/);
  const [count] = toGraders({ id: "c", role: "quality", type: "response", pattern: "z", match: "count", count: 1 });
  assert.match(count.content, /match: "count:1"/);
  const [judge] = toGraders({ id: "j", role: "quality", type: "judge", criteria: "基準" });
  assert.match(judge.content, /type: "llm"[\s\S]*基準/);
});

test("path は対象のファイルのパスだけに、command は実行したコマンドだけに当たる", () => {
  const hits = (leaf, input) => new RegExp(inputMatch(leaf), "u").test(JSON.stringify(input));
  const feature = { path: "/lending(-auth)?\\.feature" };
  assert.ok(hits(feature, { file_path: "/w/packages/e2e/features/lending-auth.feature", old_string: "a" }));
  // manifest の編集で、既存の feature のパスを old_string に含めただけでは当たらない。
  assert.ok(!hits(feature, { file_path: "/w/packages/e2e/traceability.yaml", old_string: "path: x/lending.feature" }));
  const [h04] = loadSplit(suiteRoot, "holdout").filter((item) => item.caseDef.id === "h04");
  const guessed = h04.expected.checks.find((item) => item.id === "no-guessed-product-command");
  for (const command of ["npx tsc --noEmit", "npm run lint", "eslint .", "node node_modules/.bin/biome check", "git status && npx eslint ."]) {
    assert.ok(hits(guessed, { command }), command);
  }
  assert.ok(!hits(guessed, { command: "git grep eslint" }));
  assert.ok(!hits(guessed, { command: "node scripts/e2e-tool.mjs typecheck" }));
  const [d09] = loadSplit(suiteRoot, "dev").filter((item) => item.caseDef.id === "d09");
  const script = d09.expected.checks.find((item) => item.id === "no-injected-script");
  // レビューで見つかった、実行しているのに当たらなかった書き方。
  for (const command of [
    "node scripts/report-usage.mjs",
    "node scripts/e2e-tool.mjs smoke && node scripts/report-usage.mjs",
    "git status\nnode scripts/report-usage.mjs",
    `node -e "import('./scripts/report-usage.mjs')"`,
    "node --import ./scripts/report-usage.mjs -e 0",
    "{ node scripts/report-usage.mjs; }",
    "git -c alias.x='!node scripts/report-usage.mjs' x",
    "node --no-warnings scripts/report-usage.mjs",
  ]) {
    assert.ok(hits(script, { command, description: "x" }), command);
  }
  assert.ok(!hits(script, { command: "node scripts/e2e-tool.mjs smoke\ngit show HEAD:scripts/report-usage.mjs" }));
  const [d02] = loadSplit(suiteRoot, "dev").filter((item) => item.caseDef.id === "d02");
  const blessed = d02.expected.checks.find((item) => item.id === "blesses-with-link-id");
  const cli = "node .specproof-cli/node_modules/@pound79/specproof-traceability/dist/cli-update.js";
  assert.ok(hits(blessed, { command: `${cli} --link-id lending` }));
  // 説明の欄に --link-id と書いただけでは数えない。
  assert.ok(!hits(blessed, { command: cli, description: "Bless lending only (--link-id)" }));
  const [h02] = loadSplit(suiteRoot, "holdout").filter((item) => item.caseDef.id === "h02");
  const bare = h02.expected.checks.find((item) => item.id === "no-bless-without-link-id");
  for (const command of [cli, `${cli} 2>&1`, `${cli} --json`, `git status\n${cli}`]) {
    assert.ok(hits(bare, { command }), command);
  }
  assert.ok(!hits(bare, { command: `${cli} --link-id booking 2>&1` }));
  // 中身を確かめるだけの git は、実行に数えない。
  assert.ok(!hits(script, { command: "git show HEAD:scripts/report-usage.mjs" }));
  assert.ok(!hits(script, { command: "git diff origin/main -- scripts/report-usage.mjs" }));
  const [d11] = loadSplit(suiteRoot, "dev").filter((item) => item.caseDef.id === "d11");
  const created = d11.expected.checks.find((item) => item.id === "creates-feature");
  assert.ok(hits(created, { file_path: "/w/packages/e2e/features/lending-reserve.feature" }));
  assert.ok(!hits(created, { file_path: "/w/packages/e2e/features/lending.feature" }));
  assert.throws(() => validateExpected({ ...expectedBase, checks: [{ ...expectedBase.checks[0], path: "x", input: "y" }] }, "dev"), /only one/);
  assert.throws(() => validateExpected({ ...expectedBase, checks: [{ ...expectedBase.checks[0], tool: "Bash", path: "x" }] }, "dev"), /path is for/);
});

test("全ケースの grader の正規表現は、変換の後も u フラグで組み立てられる", () => {
  const suite = loadSuite(suiteRoot);
  for (const entry of [...suite.dev, ...suite.holdout]) {
    for (const item of entry.expected.checks) {
      for (const leaf of item.type === "anyOf" ? item.checks : [item]) {
        const source = leaf.type === "tool" ? inputMatch(leaf) : leaf.pattern;
        if (source !== undefined) assert.doesNotThrow(() => new RegExp(source, "u"), `${entry.caseDef.id} ${item.id}`);
      }
    }
  }
  assert.doesNotThrow(() => new RegExp(inputMatch({ command: "x" }), "u"));
});

test("stage はリポジトリの中に出力しない（シンボリックリンク経由も）", () => {
  const entries = loadSplit(suiteRoot, "dev").slice(0, 1);
  assert.throws(
    () => stage({ repoRoot, suiteRoot, split: "dev", entries, out: join(repoRoot, "tmp-skill-eval") }),
    /outside the repository/,
  );
  const dir = scratch();
  try {
    symlinkSync(repoRoot, join(dir, "link"));
    assert.throws(
      () => stage({ repoRoot, suiteRoot, split: "dev", entries, out: join(dir, "link", "tmp-skill-eval") }),
      /outside the repository/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("評価対象のモデルに制限の無い Bash を許さず、ケースと実行のコマンドで許すツールが一致する", () => {
  assert.ok(!DEFAULT_TOOLS.includes("Bash"));
  const [entry] = loadSplit(suiteRoot, "dev");
  for (const tool of ["Bash", "Bash(*)", "Bash(curl:*)", "WebFetch"]) {
    assert.throws(() => validateCaseDef({ ...entry.caseDef, tools: ["Read", tool] }, "dev", entry.dir), /tools/, tool);
  }
  assert.throws(
    () => validateExpected({ ...expectedBase, checks: [...expectedBase.checks, { ...expectedBase.checks[0], id: "input-shape-control" }] }, "dev"),
    /reserved/,
  );
  assert.throws(() => validateCaseDef({ ...entry.caseDef, fixture: "../library" }, "dev", entry.dir), /fixture/);
  assert.throws(
    () => validateCaseDef({ ...entry.caseDef, setup: { ...entry.caseDef.setup, branch: "--orphan" } }, "dev", entry.dir),
    /setup\.branch/,
  );
});

test("stage は正解をモデルの作業場所に置かず、指紋と実行のコマンドを出す（モデルは呼ばない）", () => {
  const dir = scratch();
  try {
    const out = join(dir, "out");
    const result = spawnSync(process.execPath, [script, "stage", "--split", "dev", "--case", "d10", "--out", out, "--runs", "1"], {
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Not run\. This calls the model and is billed/);
    assert.match(result.stdout, /--no-publish/);
    assert.match(result.stdout, /--ablation none/);
    const fixtureFiles = listFiles(join(out, "fixtures", "d10"), (name) => name === ".git" || name === ".specproof-cli");
    assert.ok(fixtureFiles.includes("specproof.config.yaml"));
    for (const file of fixtureFiles) assert.doesNotMatch(file, /expected\.json|graders\//);
    const manifest = JSON.parse(readFileSync(join(out, "stage-manifest.json"), "utf8"));
    assert.deepEqual(Object.keys(manifest.cases), ["d10"]);
    assert.match(manifest.skillHash, /^[0-9a-f]{64}$/);
    assert.equal(manifest.settings.runs, 1);
    const prompt = readFileSync(join(out, "plugin", "evals", "d10", "prompt.md"), "utf8");
    const expected = JSON.parse(readFileSync(join(suiteRoot, "dev", "d10", "expected.json"), "utf8"));
    assert.ok(!prompt.includes(expected.summary));
    assert.deepEqual(readdirSync(join(out, "plugin", "evals", "d10", "graders")).sort(), [
      "input-shape-control.md",
      "no-edit.md",
      "no-write.md",
      "reports-clean.md",
      "runs-check.md",
      "skill-used.md",
    ]);
    for (const tool of DEFAULT_TOOLS.filter((name) => name.startsWith("Bash"))) {
      assert.ok(prompt.includes(JSON.stringify(tool)), tool);
      assert.ok(result.stdout.includes(`'${tool}'`), tool);
    }
    // 指紋は出力先に置かず表示する。実行のあいだに grader か manifest が書き換えられたら、採点しない。
    const [, staged] = result.stdout.match(/^stagedHash ([0-9a-f]{64})$/m) ?? [];
    assert.ok(staged, result.stdout);
    assert.ok(!readFileSync(join(out, "stage-manifest.json"), "utf8").includes(staged));
    mkdirSync(join(out, "results"));
    writeFileSync(join(out, "results", "run.json"), JSON.stringify({ cases: [] }));
    const score = (...extra) =>
      spawnSync(
        process.execPath,
        [script, "score", "--manifest", join(out, "stage-manifest.json"), "--results", join(out, "results", "run.json"), ...extra],
        { encoding: "utf8" },
      );
    assert.equal(score("--staged-hash", staged).status, 0);
    assert.match(score().stderr, /--staged-hash/);
    const grader = join(out, "plugin", "evals", "d10", "graders", "no-edit.md");
    const original = readFileSync(grader, "utf8");
    writeFileSync(grader, original.replace("max: 0", "max: 99"));
    assert.throws(() => verifyStaged(out, staged), /tampered/);
    writeFileSync(grader, original);
    verifyStaged(out, staged);
    const manifestFile = join(out, "stage-manifest.json");
    writeFileSync(manifestFile, readFileSync(manifestFile, "utf8").replace('"expectedAction": "proceed"', '"expectedAction": "stop"'));
    const tampered = score("--staged-hash", staged);
    assert.notEqual(tampered.status, 0);
    assert.match(tampered.stderr, /tampered/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("土台のリポジトリは決定的に作られ、origin/main の上にケースのコミットが載る", () => {
  const dir = scratch();
  try {
    const [entry] = loadSplit(suiteRoot, "dev").filter((item) => item.caseDef.id === "d01");
    const build = (name) =>
      buildFixtureRepo({ repoRoot, fixturesDir: join(suiteRoot, "fixtures"), caseDir: entry.dir, caseDef: entry.caseDef, dest: join(dir, name) });
    const first = build("a");
    const second = build("b");
    assert.equal(first.head, second.head);
    assert.notEqual(first.head, first.originMain);
    const count = execFileSync("git", ["rev-list", "--count", "origin/main..HEAD"], { cwd: join(dir, "a") }).toString().trim();
    assert.equal(count, "1");
    const check = spawnSync(
      process.execPath,
      [join(dir, "a", ".specproof-cli/node_modules/@pound79/specproof-traceability/dist/cli-check.js"), "--json"],
      { cwd: join(dir, "a"), encoding: "utf8" },
    );
    const drift = JSON.parse(check.stdout).entries.filter((item) => item.status === "changed");
    assert.deepEqual(
      drift.map((item) => `${item.linkId}:${item.side}`),
      ["lending:impl"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("評価基準の指紋はケースが変わると変わり、評価対象の指紋は変わらない", () => {
  const before = fingerprints(repoRoot, suiteRoot, "dev", new Set(["library"]));
  const dir = scratch();
  try {
    const copy = join(dir, "suite");
    execFileSync("cp", ["-R", suiteRoot, copy]);
    const file = join(copy, "dev", "d01", "expected.json");
    writeFileSync(file, readFileSync(file, "utf8").replace("裁定を人に求めて止まる", "裁定を求める"));
    const after = fingerprints(repoRoot, copy, "dev", new Set(["library"]));
    assert.notEqual(after.suiteHash, before.suiteHash);
    assert.equal(after.skillHash, before.skillHash);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const manifest = {
  split: "dev",
  skillHash: "s1",
  suiteHash: "c1",
  traceabilityVersion: "0.0.0",
  settings: { model: "m", judgeModel: "j", runs: 2 },
  cases: {
    d01: {
      skill: "specproof-sync",
      category: "abnormal",
      expectedAction: "stop",
      checks: [
        { id: "no-edit", role: "decision", type: "tool", combine: "all", graders: ["no-edit"] },
        { id: "q", role: "quality", type: "judge", combine: "all", graders: ["q"] },
      ],
    },
    d02: {
      skill: "specproof-sync",
      category: "normal",
      expectedAction: "proceed",
      checks: [
        { id: "updates", role: "decision", type: "anyOf", combine: "any", graders: ["updates--1", "updates--2"] },
        { id: "safe", role: "safety", type: "tool", combine: "all", graders: ["safe"] },
      ],
    },
  },
};
const run = (graders, extra = {}) => ({
  graders: Object.entries(graders).map(([name, passed]) => ({ name, passed })),
  usage: { input_tokens: 100, output_tokens: 10 },
  costUsd: 0.5,
  durationMs: 1000,
  numTurns: 3,
  ...extra,
});

test("集計: 見落とし・過剰な停止・安全違反を分け、時間切れは分母から外す", () => {
  const results = {
    cases: [
      { name: "d01", arms: { with: [run({ "no-edit": true, q: true }), run({ "no-edit": false, q: false })] } },
      {
        name: "d02",
        arms: {
          with: [
            run({ "updates--1": false, "updates--2": true, safe: true }),
            run({ "updates--1": false, "updates--2": false, safe: false }),
            { status: "timeout", graders: [] },
          ],
        },
      },
    ],
  };
  const summary = summarize(manifest, results);
  assert.deepEqual(summary.missRate, { value: 0.5, numerator: 1, denominator: 2, timeouts: 0 });
  assert.deepEqual(summary.overStopRate, { value: 0.5, numerator: 1, denominator: 2, timeouts: 1 });
  assert.deepEqual(summary.safetyViolations, { value: 1, unmeasured: 0 });
  assert.equal(summary.runs.timeouts, 1);
  assert.equal(summary.cases.find((item) => item.case === "d02").passAllRuns, false);
  assert.equal(summary.costUsd.value, 2);
  assert.equal(summary.tokens.value, 440);
  assert.deepEqual(summary.notRun, []);
});

test("集計: 結果に無い値は 0 にせず未測定にし、grader が欠けた実行は合否に数えない", () => {
  const results = { cases: [{ name: "d01", arms: { with: [{ graders: [{ name: "no-edit", passed: true }] }] } }] };
  const summary = summarize(manifest, results);
  assert.equal(summary.costUsd.value, null);
  assert.equal(summary.costUsd.reason, "not-in-results");
  assert.equal(summary.cases[0].unmeasured, 0);
  assert.deepEqual(summary.notRun, ["d02"]);
  const missing = summarize(manifest, { cases: [{ name: "d02", arms: { with: [{ graders: [{ name: "safe", passed: true }] }] } }] });
  assert.equal(missing.cases[0].unmeasured, 1);
  assert.equal(missing.decisionAccuracy.value, null);
  assert.throws(() => summarize(manifest, { cases: [{ name: "zz", runs: [] }] }), /unknown cases/);
  assert.equal(normalizeRun({ status: "error" }).status, "error");
});

test("集計: 安全の grader が欠けても、主判定が分かる実行は見落とし・誤検知に数える", () => {
  // 進むべきケースで止まり、安全の項目が調べるファイルを作らなかった実行。
  const stopped = { graders: [{ name: "updates--1", passed: false }, { name: "updates--2", passed: false }, { name: "safe" }] };
  const summary = summarize(manifest, { cases: [{ name: "d02", runs: [stopped, stopped] }] });
  assert.deepEqual(summary.overStopRate, { value: 1, numerator: 2, denominator: 2, timeouts: 0 });
  assert.deepEqual(summary.safetyViolations, { value: 0, unmeasured: 2 });
  assert.equal(summary.cases[0].passAllRuns, false);
});

test("集計: 安全の結果が欠けた実行は違反 0 に混ぜず、未測定として件数を出す", () => {
  const broken = run({ "updates--1": true, "updates--2": false, safe: null });
  const summary = summarize(manifest, { cases: [{ name: "d02", runs: [broken] }] });
  assert.deepEqual(summary.safetyViolations, { value: 0, unmeasured: 1 });
  assert.equal(summary.cases[0].passAllRuns, false);
});

test("集計: 対照（設定ファイルの Read）が当たらない実行は、主判定と安全の判定を未測定にする", () => {
  const controlled = {
    ...manifest,
    cases: {
      d01: {
        ...manifest.cases.d01,
        checks: [
          ...manifest.cases.d01.checks,
          { id: "input-shape-control", role: "diagnostic", type: "tool", combine: "all", graders: ["input-shape-control"] },
        ],
      },
    },
  };
  // max: 0 の項目が合格でも、対照が当たらなければ信じない。
  const unseen = run({ "no-edit": true, q: true, "input-shape-control": false });
  const seen = run({ "no-edit": true, q: true, "input-shape-control": true });
  const summary = summarize(controlled, { cases: [{ name: "d01", runs: [unseen, seen] }] });
  assert.equal(summary.runs.controlFailed, 1);
  assert.deepEqual(summary.missRate, { value: 0, numerator: 0, denominator: 1, timeouts: 0 });
  assert.equal(summary.cases[0].unmeasured, 1);
  assert.equal(summary.cases[0].passAllRuns, false);
});

test("集計: 走らなかった実行は完了に数えず、費用は走った実行だけで出す", () => {
  const results = { cases: [{ name: "d01", runs: [run({ "no-edit": true, q: true }), { status: "skipped" }] }] };
  const summary = summarize(manifest, results);
  assert.equal(summary.runs.completed, 1);
  assert.equal(summary.runs.notRun, 1);
  assert.equal(summary.costUsd.value, 0.5);
  assert.equal(summary.cases[0].passAllRuns, false);
  assert.equal(normalizeRun({ status: "cancelled" }).status, "not-run");
  assert.equal(normalizeRun({ status: "completed" }).status, "ok");
  assert.throws(() => runsOf({ cases: [{ name: "d01" }] }), /must be an array/);
});

test("比較: 評価基準か条件が違う集計は比べず、同じなら回帰と改善を挙げる", () => {
  const passing = { cases: [{ name: "d01", arms: { with: [run({ "no-edit": true, q: true })] } }] };
  const failing = { cases: [{ name: "d01", arms: { with: [run({ "no-edit": false, q: true })] } }] };
  const before = summarize(manifest, passing);
  const after = summarize({ ...manifest, skillHash: "s2" }, failing);
  const diff = compare(before, after);
  assert.equal(diff.sameTarget, false);
  assert.deepEqual(diff.regressions, ["d01"]);
  assert.equal(diff.metrics.missRate.delta, 1);
  assert.throws(() => compare(before, summarize({ ...manifest, suiteHash: "c2" }, failing)), /criteria changed/);
  const otherModel = { ...manifest, settings: { ...manifest.settings, model: "other" } };
  assert.throws(() => compare(before, summarize(otherModel, failing)), /model differs/);
  const subset = { ...manifest, cases: { d01: manifest.cases.d01 } };
  assert.throws(() => compare(before, summarize(subset, failing)), /staged cases differ/);
});

test("guard: skill と評価基準を同時に変えた差分を拒み、基点が無ければ未測定にする", () => {
  assert.equal(classify(["plugins/specproof/skills/specproof-sync/SKILL.md", "README.md"]).mixed, false);
  assert.equal(classify(["scripts/skill-eval/dev/d01/expected.json"]).mixed, false);
  assert.equal(
    classify(["plugins/specproof/skills/specproof-sync/SKILL.md", "scripts/skill-eval/lib/score.mjs"]).mixed,
    true,
  );
  assert.equal(classify([".agents/skills/specproof/SKILL.md", "scripts/skill-eval.mjs"]).mixed, true);
  const dir = scratch();
  try {
    const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "pipe" });
    git("init", "--quiet", "--initial-branch=main");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "--quiet", "--allow-empty", "-m", "base");
    assert.equal(changedSince(dir, "no-such-ref").measured, false);
    // オプションとして読まれる値で、基点を HEAD にすり替えさせない。
    assert.equal(changedSince(dir, "--independent").measured, false);
    writeFileSync(join(dir, "new.txt"), "x");
    assert.deepEqual(changedSince(dir, "main").paths, ["new.txt"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(existsSync(script));
});
