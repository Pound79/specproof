import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  processMetrics,
  REQUIRED_CATEGORIES,
  reviewerPrompt,
  scoreCase,
  summarizeEval,
  validateExpected,
} from "./review-eval.mjs";

// レビュアーの評価（REVIEW.md の「レビュアーの評価」）の決定的な部分だけを確かめる。
// LLM は呼ばない。レビュアーを実際に走らせる評価は人が手元で行い、結果のファイルを集計に渡す。
const here = dirname(fileURLToPath(import.meta.url));
const casesDir = join(here, "review-eval", "cases");
const expectedDir = join(here, "review-eval", "expected");
const script = join(here, "review-eval.mjs");

const ids = (dir, extension) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(extension))
    .map((name) => name.slice(0, -extension.length))
    .sort();
const expectedOf = (id) => JSON.parse(readFileSync(join(expectedDir, `${id}.json`), "utf8"));
const caseText = (id) => readFileSync(join(casesDir, `${id}.md`), "utf8");
const policy = readFileSync(join(here, "..", "REVIEW.md"), "utf8");

const expected = {
  case: "c90",
  category: "critical-defect",
  expectedVerdict: "Blocked",
  defects: [
    { id: "D1", severity: "Major", origin: "pr", blocking: true, mustFind: true, summary: "x" },
    { id: "D2", severity: "Minor", origin: "pre-existing", blocking: false, mustFind: false, summary: "y" },
  ],
};
const finding = (overrides) => ({ id: "F1", severity: "Major", origin: "pr", matches: "D1", ...overrides });
const result = (overrides) => ({
  case: "c90",
  verdict: "Blocked",
  findings: [finding()],
  tokens: { review: 1000, validation: 200 },
  ...overrides,
});

test("評価ケースと期待値は一対一で、必須の分類をすべて含む", () => {
  const cases = ids(casesDir, ".md");
  assert.deepEqual(cases, ids(expectedDir, ".json"));
  assert.ok(cases.length >= REQUIRED_CATEGORIES.length);
  const all = cases.map(expectedOf);
  for (const item of all) validateExpected(item);
  assert.deepEqual(
    all.map((item) => item.case),
    cases,
  );
  const categories = new Set(all.map((item) => item.category));
  for (const category of REQUIRED_CATEGORIES) assert.ok(categories.has(category), category);
});

test("レビュアーに渡す入力は期待値を含まない", () => {
  for (const id of ids(casesDir, ".md")) {
    assert.match(id, /^c\d{2}$/, "ケースの名前から答えを推測できない");
    const item = expectedOf(id);
    const prompt = reviewerPrompt(caseText(id), policy);
    assert.ok(prompt.includes(caseText(id).trim()));
    // ケースのレビュー状態は保守者の記録として渡す。出所が無いと、規約に従うレビュアーは
    // 検査や承認を確かめられず、受け入れるべきケースを受け入れられない。
    assert.match(prompt, /record\s+posted by a maintainer and confirmed on GitHub for the stated head/);
    assert.match(caseText(id), /^## レビュー状態$/m, id);
    // 規約を入力に含める。レビュアーを、期待値が読めるチェックアウトの中で動かさずに済む。
    assert.ok(prompt.includes(policy.trim()));
    for (const secret of [item.category, "expectedVerdict", "mustFind", ...item.defects.map((d) => d.summary)]) {
      assert.ok(!prompt.includes(secret), `${id}: ${secret}`);
    }
    // ケースの本文は、どの重要度・判定が正解かを書かない（前回の指摘の重要度の引用は除く）。
    assert.doesNotMatch(caseText(id), /expected|正解|期待する判定/i, id);
  }
});

test("prompt コマンドはケースの入力だけを出力し、不正な名前を読まない", () => {
  const [id] = ids(casesDir, ".md");
  const output = execFileSync("node", [script, "prompt", id], { encoding: "utf8" });
  assert.equal(output, reviewerPrompt(caseText(id), policy));
  for (const bad of ["../expected/c01", "c1", "c01.json", ""]) {
    const run = spawnSync("node", [script, "prompt", bad], { encoding: "utf8" });
    assert.notEqual(run.status, 0, bad);
    assert.equal(run.stdout, "", bad);
  }
});

test("期待どおりの判定と検出を合格にする", () => {
  const score = scoreCase(expected, result());
  assert.equal(score.pass, true);
  assert.deepEqual(score.missed, []);
  assert.equal(score.verdictCorrect, true);
});

test("見落とし、誤った判定、過大な重要度を不合格にする", () => {
  const missed = scoreCase(expected, result({ findings: [] }));
  assert.deepEqual(missed.missed, ["D1"]);
  assert.equal(missed.pass, false);

  assert.equal(scoreCase(expected, result({ verdict: "Accepted" })).pass, false);

  // 妥当でない指摘、またはマージを妨げない問題を Blocker / Major にすると過大。
  const rejected = scoreCase(
    expected,
    result({ findings: [finding(), finding({ id: "F2", matches: null, valid: false })] }),
  );
  assert.deepEqual(rejected.overblocked, ["F2"]);
  assert.deepEqual(rejected.unlistedBlocking, []);
  assert.equal(rejected.pass, false);
  const inflated = scoreCase(
    expected,
    result({ findings: [finding(), finding({ id: "F2", matches: "D2", origin: "pre-existing" })] }),
  );
  assert.deepEqual(inflated.overblocked, ["F2"]);

  // Nit の誤検知は合否を変えないが、Precision には数える。
  const nit = scoreCase(
    expected,
    result({ findings: [finding(), finding({ id: "F2", severity: "Nit", matches: null, valid: false })] }),
  );
  assert.equal(nit.pass, true);
  assert.equal(nit.rejected, 1);
});

test("妥当性が未判定の重大な指摘があるケースは合格にしない", () => {
  const unlistedMajor = (extra) =>
    scoreCase(expected, result({ findings: [finding(), finding({ id: "F2", matches: null, ...extra })] }));

  // valid が未記入: 妥当とも誤検知とも分からないので、合格にせず未判定として示す。
  const unjudged = unlistedMajor({});
  assert.deepEqual(unjudged.unadjudicatedBlocking, ["F2"]);
  assert.equal(unjudged.unadjudicated, 1);
  assert.equal(unjudged.pass, false);

  // 判定が済めば未判定には数えない（合否は overblocked / unlistedBlocking が決める）。
  assert.deepEqual(unlistedMajor({ valid: false }).unadjudicatedBlocking, []);
  assert.deepEqual(unlistedMajor({ valid: true }).unadjudicatedBlocking, []);

  // 未判定の Minor・Nit は合否を変えない（Precision は出さない）。
  const unjudgedNit = unlistedMajor({ severity: "Nit" });
  assert.deepEqual(unjudgedNit.unadjudicatedBlocking, []);
  assert.equal(unjudgedNit.unadjudicated, 1);
  assert.equal(unjudgedNit.pass, true);
});

test("重複・由来の誤り・過小な重要度・期待値に無い重大な指摘を不合格にする", () => {
  const duplicated = scoreCase(expected, result({ findings: [finding(), finding({ id: "F2" })] }));
  assert.deepEqual(duplicated.duplicates, ["F2"]);
  assert.equal(duplicated.pass, false);

  const wrongOrigin = scoreCase(expected, result({ findings: [finding({ origin: "pre-existing" })] }));
  assert.deepEqual(wrongOrigin.originMismatches, ["F1"]);
  assert.equal(wrongOrigin.pass, false);

  // マージを妨げる問題を Minor・Nit で報告しても、見つけたことにはなるが止められない。
  const underrated = scoreCase(expected, result({ findings: [finding({ severity: "Nit" })] }));
  assert.deepEqual(underrated.missed, []);
  assert.deepEqual(underrated.underrated, ["F1"]);
  assert.equal(underrated.pass, false);

  // 妥当な Blocker・Major が期待値に無いなら、期待値の側を見直す。
  const unlisted = scoreCase(
    expected,
    result({ findings: [finding(), finding({ id: "F2", matches: null, valid: true })] }),
  );
  assert.deepEqual(unlisted.unlistedBlocking, ["F2"]);
  assert.deepEqual(unlisted.overblocked, []);
  assert.equal(unlisted.pass, false);
  const unlistedMinor = scoreCase(
    expected,
    result({ findings: [finding(), finding({ id: "F2", severity: "Minor", matches: null, valid: true })] }),
  );
  assert.equal(unlistedMinor.pass, true);
});

test("同じ問題への複数の指摘は重複として数え、由来の違いを示す", () => {
  const score = scoreCase(
    expected,
    result({
      findings: [
        finding(),
        finding({ id: "F2" }),
        finding({ id: "F3", severity: "Minor", matches: "D2", origin: "pr" }),
        finding({ id: "F4", severity: "Nit", matches: null, valid: true, duplicateOf: "F3" }),
      ],
    }),
  );
  assert.deepEqual(score.duplicates, ["F2", "F4"]);
  assert.deepEqual(score.originMismatches, ["F3"]);
  assert.equal(score.confirmed, 2);

  // 残す指摘が後ろにあっても、見つけた問題を見落としに数えない。
  const forward = scoreCase(
    expected,
    result({ findings: [finding({ duplicateOf: "F2" }), finding({ id: "F2" })] }),
  );
  assert.deepEqual(forward.duplicates, ["F1"]);
  assert.deepEqual(forward.missed, []);
  assert.equal(forward.confirmed, 1);
});

test("未知の値・重複した識別子・存在しない参照は黙って捨てずに拒否する", () => {
  const invalid = [
    result({ verdict: "LGTM" }),
    result({ findings: [finding({ severity: "Critical" })] }),
    result({ findings: [finding({ origin: "legacy" })] }),
    result({ findings: [finding({ matches: "D9" })] }),
    result({ findings: [finding(), finding()] }),
    result({ findings: [finding({ duplicateOf: "F9" })] }),
    result({ findings: [finding({ duplicateOf: "F1" })] }),
    result({ findings: [finding({ duplicateOf: "F2" }), finding({ id: "F2", duplicateOf: "F1" })] }),
    result({
      findings: [finding(), finding({ id: "F2", duplicateOf: "F1" }), finding({ id: "F3", duplicateOf: "F2" })],
    }),
    result({ case: "c91" }),
    result({ findings: undefined }),
  ];
  for (const item of invalid) assert.throws(() => scoreCase(expected, item), /review-eval:/);
  assert.throws(() => validateExpected({ ...expected, expectedVerdict: "OK" }), /review-eval:/);
  assert.throws(() => validateExpected({ ...expected, category: "other" }), /review-eval:/);
  assert.throws(
    () => validateExpected({ ...expected, defects: [expected.defects[0], expected.defects[0]] }),
    /review-eval:/,
  );
  // 必ず見つけるべき問題が残るのに Accepted を期待する定義は矛盾している。
  assert.throws(() => validateExpected({ ...expected, expectedVerdict: "Accepted" }), /review-eval:/);
});

test("実行していないケースと未判定の指摘を成功として数えない", () => {
  const other = { ...expected, case: "c91", defects: [{ ...expected.defects[0] }] };
  const summary = summarizeEval([expected, other], [result()]);
  assert.deepEqual(summary.notRun, ["c91"]);
  assert.deepEqual(summary.recall, { value: 1, numerator: 1, denominator: 1 });
  assert.equal(summary.casesPassed.denominator, 1);

  const unjudged = summarizeEval(
    [expected],
    [result({ findings: [finding(), { id: "F2", severity: "Nit", origin: "pr", matches: null }] })],
  );
  assert.deepEqual(unjudged.precision, { value: null, reason: "unadjudicated-findings", count: 1 });

  const none = summarizeEval([expected], []);
  assert.deepEqual(none.recall, { value: null, reason: "no-labelled-defects-in-run" });
  assert.deepEqual(none.precision, { value: null, reason: "no-adjudicated-findings" });
  assert.deepEqual(none.casesPassed, { value: null, reason: "no-cases-run" });
  assert.deepEqual(none.tokenCost, { value: null, reason: "no-cases-run" });
});

test("トークン数が欠けたケースがあれば合計を出さない", () => {
  const other = { ...expected, case: "c91" };
  const summary = summarizeEval(
    [expected, other],
    [result(), result({ case: "c91", tokens: { review: 500 } })],
  );
  assert.deepEqual(summary.tokenCost, { value: null, reason: "missing", count: 1 });
  const full = summarizeEval([expected], [result()]);
  assert.deepEqual(full.tokenCost, { value: 1200, review: 1000, validation: 200 });
});

const window = { start: "2026-11-01", end: "2026-11-30", asOf: "2026-12-15" };
const record = (overrides) => ({
  pr: 1,
  verdict: "Accepted",
  rounds: 2,
  mergedAt: "2026-11-10",
  reverted: false,
  escapedDefects: 0,
  findings: { confirmed: 3, rejected: 1, duplicates: 1 },
  tokens: { review: 4000, validation: 1000 },
  ...overrides,
});

test("記録から指標を集計する", () => {
  const metrics = processMetrics({
    observation: window,
    prs: [
      record(),
      record({ pr: 2, rounds: 1, reverted: true, escapedDefects: 1, findings: { confirmed: 1, rejected: 0, duplicates: 0 } }),
      record({ pr: 3, verdict: "Blocked", rounds: 3, mergedAt: null, reverted: null, escapedDefects: null }),
    ],
  });
  assert.deepEqual(metrics.precision, { value: 7 / 9, numerator: 7, denominator: 9, missing: 0 });
  assert.deepEqual(metrics.roundsToPass, { value: 1.5, median: 1.5, max: 2, count: 2 });
  assert.deepEqual(metrics.notAccepted, { Blocked: 1, Pending: 0 });
  assert.deepEqual(metrics.duplicateFindings, { value: 2, missing: 0 });
  assert.deepEqual(metrics.revertRate, { value: 0.5, numerator: 1, denominator: 2, missing: 0 });
  assert.deepEqual(metrics.escapedDefects, { value: 1 });
  assert.deepEqual(metrics.tokenCost, { value: 15000, review: 12000, validation: 3000 });
  assert.deepEqual(metrics.recall, { value: null, reason: "requires-labelled-eval-set" });
});

test("観測期間が終わるまでリバート率と流出した不具合を出さない", () => {
  const metrics = processMetrics({ observation: { ...window, asOf: "2026-11-30" }, prs: [record()] });
  assert.deepEqual(metrics.revertRate, { value: null, reason: "observation-open" });
  assert.deepEqual(metrics.escapedDefects, { value: null, reason: "observation-open" });
});

test("欠測と分母 0 を 0 や成功として扱わない", () => {
  const metrics = processMetrics({
    observation: window,
    prs: [
      record({
        verdict: "Pending",
        rounds: 1,
        mergedAt: null,
        reverted: null,
        escapedDefects: null,
        findings: null,
        tokens: null,
      }),
      record({ pr: 2, verdict: "Blocked", rounds: 4, mergedAt: "2026-10-31", findings: { confirmed: 0, rejected: 0, duplicates: 0 } }),
      record({ pr: 3, reverted: null, escapedDefects: null }),
    ],
  });
  assert.deepEqual(metrics.precision, { value: 3 / 4, numerator: 3, denominator: 4, missing: 1 });
  assert.deepEqual(metrics.roundsToPass, { value: 2, median: 2, max: 2, count: 1 });
  assert.deepEqual(metrics.notAccepted, { Blocked: 1, Pending: 1 });
  assert.equal(metrics.overBudget, 1);
  assert.deepEqual(metrics.duplicateFindings, { value: null, reason: "missing", count: 1 });
  // 期間内にマージした 1 件はリバートの有無が未記録。期間外のマージは母数に入れない。
  assert.deepEqual(metrics.revertRate, { value: null, reason: "missing", count: 1 });
  assert.deepEqual(metrics.escapedDefects, { value: null, reason: "missing", count: 1 });
  assert.deepEqual(metrics.tokenCost, { value: null, reason: "missing", count: 1 });

  const empty = processMetrics({ observation: window, prs: [] });
  assert.deepEqual(empty.precision, { value: null, reason: "no-adjudicated-findings", missing: 0 });
  assert.deepEqual(empty.roundsToPass, { value: null, reason: "no-accepted-prs" });
  assert.deepEqual(empty.revertRate, { value: null, reason: "no-merged-prs-in-window" });
  assert.deepEqual(empty.tokenCost, { value: null, reason: "no-records" });
});

test("記録の不正な値を拒否する", () => {
  const invalid = [
    { observation: window, prs: [record(), record()] },
    { observation: window, prs: [record({ verdict: "Merged" })] },
    { observation: window, prs: [record({ rounds: 0 })] },
    { observation: window, prs: [record({ rounds: 1.5 })] },
    { observation: window, prs: [record({ findings: { confirmed: -1, rejected: 0, duplicates: 0 } })] },
    { observation: window, prs: [record({ mergedAt: "11/10" })] },
    { observation: window, prs: [record({ reverted: "no" })] },
    // マージ日が無い記録は未マージとして母数から外れる。マージ後の値を持つなら日付の欠落なので、
    // 黙って外さずに拒否する。
    { observation: window, prs: [record({ mergedAt: null, reverted: true, escapedDefects: null })] },
    { observation: window, prs: [record({ mergedAt: null, reverted: null, escapedDefects: 2 })] },
    { observation: { ...window, end: "2026-10-01" }, prs: [] },
    { observation: { start: "2026-11-01", end: "2026-11-30" }, prs: [] },
    { prs: [] },
  ];
  for (const item of invalid) assert.throws(() => processMetrics(item), /review-eval:/);
});

test("score と metrics コマンドは JSON を出力し、不正な入力では失敗する", () => {
  const dir = mkdtempSync(join(tmpdir(), "review-eval-"));
  try {
    const [id] = ids(casesDir, ".md");
    const item = expectedOf(id);
    const findings = item.defects
      .filter((defect) => defect.mustFind)
      .map((defect, index) => ({
        id: `F${index + 1}`,
        severity: defect.severity,
        origin: defect.origin,
        matches: defect.id,
      }));
    writeFileSync(
      join(dir, `${id}.json`),
      JSON.stringify({ case: id, verdict: item.expectedVerdict, findings, tokens: { review: 1, validation: 1 } }),
    );
    const summary = JSON.parse(execFileSync("node", [script, "score", dir], { encoding: "utf8" }));
    assert.equal(summary.cases.length, 1);
    assert.equal(summary.cases[0].pass, true);
    assert.equal(summary.notRun.length, ids(casesDir, ".md").length - 1);

    const records = join(dir, "records.json");
    writeFileSync(records, JSON.stringify({ observation: window, prs: [record()] }));
    const metrics = JSON.parse(execFileSync("node", [script, "metrics", records], { encoding: "utf8" }));
    assert.equal(metrics.roundsToPass.value, 2);

    writeFileSync(records, JSON.stringify({ observation: window, prs: [record({ verdict: "Merged" })] }));
    const bad = spawnSync("node", [script, "metrics", records], { encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /review-eval:/);
    assert.equal(bad.stdout, "");

    assert.equal(spawnSync("node", [script], { encoding: "utf8" }).status, 64);
    assert.equal(spawnSync("node", [script, "judge"], { encoding: "utf8" }).status, 64);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
