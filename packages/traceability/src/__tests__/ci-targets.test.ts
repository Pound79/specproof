import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  compareCiTargets,
  formatCiSummary,
  formatCiTargets,
  readCiTargets,
} from "../ci-targets.js";
import { parseFeatureScenarios } from "../feature-scan.js";
import { buildStats } from "../stats.js";

const cli = fileURLToPath(new URL("../../dist/cli-stats.js", import.meta.url));
let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "stats-ci-targets-"));
  mkdirSync(path.join(root, "features"));
  writeFileSync(path.join(root, "specproof.config.yaml"), "layout:\n  featuresDir: features\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const feature = (filename: string, text: string) =>
  writeFileSync(path.join(root, "features", filename), text);
const plan = (features: string[], partitions: Record<string, { tags: Record<string, number> }>) =>
  writeFileSync(
    path.join(root, "targets.json"),
    JSON.stringify({ schemaVersion: 1, features, partitions }),
  );
const run = (...args: string[]) =>
  spawnSync(process.execPath, [cli, "--root", root, "--ci-targets", "targets.json", ...args], {
    encoding: "utf8",
  });

test("追加した二行の例を未登録の場所とタグとともに知らせる", () => {
  feature("sample.feature", "Feature: Sample\n @present\n Scenario: Documented\n  Given a value\n");
  feature(
    "new.feature",
    "Feature: New\n @new\n Scenario Outline: Added\n  Given <value>\n  Examples:\n   | value |\n   | x |\n   | y |\n",
  );
  plan(["sample.feature"], { web: { tags: { "@present": 1 } } });
  const result = run("--json", "--strict");
  expect(result.status).toBe(1);
  const report = JSON.parse(result.stdout).ciTargets;
  expect(report.registeredCases).toBe(1);
  expect(report.unregisteredCases).toBe(2);
  expect(report.unlistedFeatures).toEqual(["features/new.feature"]);
  expect(report.unregistered).toEqual([
    { feature: "features/new.feature", line: 3, tags: ["@new"], cases: 2 },
  ]);
});

test("Examplesごとのタグで行数を数え、対象外の条件を含めない", () => {
  feature(
    "a.feature",
    `Feature: Samples
  Rule: Examples
    Scenario Outline: choose
      Given <x>
      @web
      Examples: web
        | x |
        | 1 |
        | 2 |
      @device
      Examples: mobile
        | x |
        | 3 |
    @human
    Scenario: manual
      Given a value
    @draft
    Scenario: draft
      Given a value
    @out-of-scope
    Scenario: out of scope
      Given a value
`,
  );
  plan(["a.feature"], { web: { tags: { "@web": 2 } }, device: { tags: { "@device": 1 } } });
  const result = run("--strict", "--json");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).ciTargets).toMatchObject({
    matches: true,
    totalCases: 3,
    registeredCases: 3,
  });
});

test("存在しない機能、タグ、件数違い、二重登録を同じ出力で特定する", () => {
  feature(
    "a.feature",
    "@shared\nFeature: Registered\n @double\n Scenario: both tags match\n  Given a value\n",
  );
  plan(["a.feature", "gone.feature"], {
    web: { tags: { "@shared": 2, "@double": 1, "@gone": 1 } },
    mobile: { tags: { "@shared": 1 } },
  });
  const result = run("--json");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).ciTargets).toMatchObject({
    matches: false,
    totalCases: 1,
    registeredCases: 0,
    unregisteredCases: 0,
    missingFeatures: ["gone.feature"],
    overlaps: [{ feature: "features/a.feature", cases: 1 }],
    duplicateAssignments: [{ tag: "@shared", partitions: ["web", "mobile"] }],
    countMismatches: [
      { tag: "@shared", expected: 2, actual: 1 },
      { tag: "@gone", expected: 1, actual: 0 },
    ],
  });
  expect(run("--strict").status).toBe(1);
});

test("実装待ちのタグは登録差に含み、登録済みでも従来のstrictが失敗する", () => {
  feature(
    "a.feature",
    "Feature: Pending\n @red-contract @new\n Scenario: waiting\n  Given a value\n",
  );
  plan(["a.feature"], { group: { tags: {} } });
  expect(JSON.parse(run("--json").stdout).ciTargets.unregisteredCases).toBe(1);
  plan(["a.feature"], { group: { tags: { "@new": 1 } } });
  const result = run("--strict", "--json");
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).ciTargets.matches).toBe(true);
});

test("対象宣言がなく従来の引数だけなら出力に差分欄を加えない", () => {
  const result = spawnSync(process.execPath, [cli, "--root", root, "--json"], { encoding: "utf8" });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).not.toHaveProperty("ciTargets");
});

test("不正な入力・二重キー・曖昧なファイル名は構造化成功として出力しない", () => {
  feature("a.feature", "Feature: A\n @x\n Scenario: X\n  Given a value\n");
  for (const data of [
    '{"schemaVersion":1,"features":[],"partitions":{},"partitions":{}}',
    '{"schemaVersion":1,"features":["../a.feature"],"partitions":{}}',
    '{"schemaVersion":1,"features":[],"partitions":{"test":{"tags":{"@x":0}}}}',
    '{"private":"PRIVATE_INPUT_SENTINEL",',
  ]) {
    writeFileSync(path.join(root, "targets.json"), data);
    const result = run("--json");
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).not.toContain("PRIVATE_INPUT_SENTINEL");
  }
  mkdirSync(path.join(root, "features", "sub"));
  feature("sub/a.feature", "Feature: Another\n Scenario: X\n  Given something\n");
  plan(["a.feature"], {});
  expect(run("--json").status).toBe(2);
});

test("実行対象ファイルはリポジトリ外のリンクを辿らない", () => {
  const outside = mkdtempSync(path.join(os.tmpdir(), "unrelated-target-"));
  try {
    writeFileSync(
      path.join(outside, "targets.json"),
      '{"schemaVersion":1,"features":[],"partitions":{}}',
    );
    symlinkSync(path.join(outside, "targets.json"), path.join(root, "targets.json"));
    expect(run("--json").status).toBe(2);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test("PRのサマリーでは宣言と仕様由来の記号を自動リンクやHTMLとして表示しない", () => {
  feature("a.feature", "Feature: Example\n @tag</pre><img>\n Scenario: X\n  Given a value\n");
  plan(["a.feature"], { web: { tags: {} } });
  const result = run("--github-summary");
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("0/1 cases uniquely assigned");
  expect(result.stdout).toContain("@tag&lt;/pre&gt;&lt;img&gt;");
  expect(result.stdout).not.toContain("<img>");
  expect(run("--github-summary", "--json").status).toBe(2);
});

test("Examples内で状態タグが異なる仕様を未登録0件と誤報しない", () => {
  feature(
    "a.feature",
    "Feature: Example\n @sample\n Scenario Outline: X\n  Given <x>\n  Examples:\n   | x |\n   | 1 |\n  @human\n  Examples:\n   | x |\n   | 2 |\n",
  );
  plan(["a.feature"], { web: { tags: { "@sample": 2 } } });
  const result = run("--json");
  expect(result.status).toBe(2);
  expect(result.stdout).toBe("");
});

test("Dart runnerのExamplesに従って登録行と未登録行を分ける", () => {
  writeFileSync(
    path.join(root, "specproof.config.yaml"),
    "adapter: flutter\nlayout:\n  featuresDir: features\n",
  );
  feature(
    "a.feature",
    "Feature: Example\n Scenario Outline: X\n  Given <x>\n  @mobile\n  Examples:\n   | x |\n   | 1 |\n  @other\n  Examples:\n   | x |\n   | 2 |\n",
  );
  plan(["a.feature"], { app: { tags: { "@mobile": 1 } } });
  const result = run("--json");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).ciTargets).toMatchObject({
    registeredCases: 1,
    unregisteredCases: 1,
    unregistered: [{ tags: ["@other"], cases: 1 }],
  });
});

test("探索元の欠落を0/0の一致と報告しない", () => {
  writeFileSync(path.join(root, "specproof.config.yaml"), "layout:\n  featuresDir: absent\n");
  writeFileSync(path.join(root, "traceability.yaml"), "version: 1\nlinks: []\n");
  plan([], {});
  const result = run("--json");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).ciTargets).toMatchObject({
    matches: false,
    missingInputs: ["absent"],
  });
});

test("同じfeatureが別名で先に見つかっても宣言した名前で一度だけ数える", () => {
  feature("sample.feature", "Feature: A\n @one\n Scenario: X\n  Given a value\n");
  symlinkSync("sample.feature", path.join(root, "features", "alias.feature"));
  for (const name of ["sample.feature", "alias.feature"]) {
    plan([name], { group: { tags: { "@one": 1 } } });
    const result = run("--strict", "--json");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).ciTargets).toMatchObject({ matches: true, totalCases: 1 });
  }
});

test("宣言した名前が別の実体を指すリンクと重なれば一致と判定しない", () => {
  feature("a.feature", "Feature: A\n @one\n Scenario: X\n  Given a value\n");
  feature("b.feature", "Feature: B\n @two\n Scenario: Y\n  Given a value\n");
  mkdirSync(path.join(root, "features", "sub"));
  symlinkSync(path.join("..", "b.feature"), path.join(root, "features", "sub", "a.feature"));
  plan(["a.feature", "b.feature"], { web: { tags: { "@one": 1, "@two": 1 } } });
  const result = run("--strict", "--json");
  expect(result.status).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("CI target feature basename is ambiguous");
});

test("ディレクトリのリンク先にある同名の別実体も曖昧と判定する", () => {
  feature("a.feature", "Feature: A\n @one\n Scenario: X\n  Given a value\n");
  mkdirSync(path.join(root, "other"));
  writeFileSync(
    path.join(root, "other", "a.feature"),
    "Feature: O\n @one\n Scenario: Y\n  Given a value\n",
  );
  symlinkSync(path.join("..", "other"), path.join(root, "features", "linked"));
  plan(["a.feature"], { web: { tags: { "@one": 1 } } });
  const result = run("--strict", "--json");
  expect(result.status).toBe(2);
  expect(result.stderr).toContain("CI target feature basename is ambiguous");
});

test("同じ名前のリンクが同じ実体を指すだけなら一度だけ数えて一致とする", () => {
  feature("a.feature", "Feature: A\n @one\n Scenario: X\n  Given a value\n");
  mkdirSync(path.join(root, "features", "sub"));
  symlinkSync(path.join("..", "a.feature"), path.join(root, "features", "sub", "a.feature"));
  plan(["a.feature"], { web: { tags: { "@one": 1 } } });
  const result = run("--strict", "--json");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).ciTargets).toMatchObject({ matches: true, totalCases: 1 });
});

test("PRのサマリーに登録の一致とは別に静的doneの判定と理由を示す", () => {
  feature(
    "a.feature",
    "Feature: Pending\n @red-contract @new\n Scenario: waiting\n  Given a value\n",
  );
  plan(["a.feature"], { group: { tags: { "@new": 1 } } });
  const failing = run("--github-summary", "--strict");
  expect(failing.status).toBe(1);
  expect(failing.stdout).toContain("Registration check: PASS\nStatic done check: FAIL\n");
  expect(failing.stdout).toContain("@red-contract remaining: 1");
  feature("a.feature", "Feature: Ready\n @new\n Scenario: ready\n  Given a value\n");
  const passing = run("--github-summary", "--strict");
  expect(passing.status).toBe(0);
  expect(passing.stdout).toContain("Registration check: PASS\nStatic done check: PASS\n");
});

test("同じ宣言で再集計しても各例は一度だけ数え、差分の理由をすべて表示する", async () => {
  const domain = "features/a.feature";
  const scenarios = parseFeatureScenarios(
    domain,
    `Feature: Assignments
 @ready
 Scenario: once
  Given a value
 @both
 Scenario: overlap
  Given a value
 @unknown
 Scenario: missing
  Given a value
 @human
 Scenario: manual
  Given a value
`,
    { collectCaseGroups: true },
  );
  plan(["a.feature", "gone.feature"], {
    web: { tags: { "@ready": 2, "@both": 1 } },
    mobile: { tags: { "@both": 1 } },
  });
  const declaration = await readCiTargets(root, "targets.json");
  const compare = () => compareCiTargets([{ domain, scenarios }], declaration, ["absent"]);
  const first = compare();
  expect(formatCiTargets(first).split("\n")).toEqual([
    "CI target registration (static): 1/3 cases uniquely assigned; 1 unregistered.",
    "  Unregistered: features/a.feature:9 @unknown (1 cases)",
    "  Overlap: features/a.feature:6 @both (1 cases)",
    "  Missing specification input: absent",
    "  Missing declared feature: gone.feature",
    "  Count mismatch: web @ready declared 2, found 1",
    "  Duplicate selector: @both in web, mobile",
  ]);
  expect(compare()).toEqual(first);
});

test("長いPRサマリーを表示範囲に収めても完全な差分は集計結果に残す", async () => {
  plan([], {});
  const declaration = await readCiTargets(root, "targets.json");
  const missing = ["<".repeat(600), ...Array.from({ length: 160 }, (_, i) => `input-${i}`)];
  const report = compareCiTargets([], declaration, missing);
  expect(report.missingInputs).toEqual(missing);
  const summary = formatCiSummary(report, buildStats([]));
  expect(summary).toContain("<pre>Registration check: FAIL\nStatic done check: PASS\n");
  expect(summary).toContain("&lt;…\n");
  expect(summary).toContain("input-147\nMore entries in --json.</pre>");
  expect(summary).not.toContain("input-148");
});
