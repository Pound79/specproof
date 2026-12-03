#!/usr/bin/env node
//
// Offline, deterministic aggregation for evaluating PR reviewers (see REVIEW.md
// and docs/review-evals_en.md). This script never calls a model: a person runs
// the reviewer by hand, an independent adjudicator records which findings match
// the labelled defects, and this script only counts.
//
// Usage:
//   node scripts/review-eval.mjs prompt <case-id>       reviewer input, no labels
//   node scripts/review-eval.mjs score <results-dir>    score <results-dir>/<case-id>.json
//   node scripts/review-eval.mjs metrics <records.json> process metrics from PR records
//
// A metric that cannot be measured is `{ value: null, reason }`, never 0.

import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SEVERITIES = ["Blocker", "Major", "Minor", "Nit"];
export const ORIGINS = ["pr", "pre-existing", "out-of-scope"];
export const VERDICTS = ["Accepted", "Blocked", "Pending"];
export const REQUIRED_CATEGORIES = [
  "critical-defect",
  "realistic-security-risk",
  "sound-change",
  "pre-existing-or-out-of-scope",
  "duplicate-root-cause",
  "fix-regression",
  "minor-only-remaining",
  "round-limit-with-blocker",
  "stale-checks",
  "invariant-violation",
];
export const ROUND_BUDGET = 3;

const CASE_ID = /^c\d{2}$/;
const BLOCKING_SEVERITIES = new Set(["Blocker", "Major"]);

const here = dirname(fileURLToPath(import.meta.url));
const policyFile = join(here, "..", "REVIEW.md");
const casesDir = join(here, "review-eval", "cases");
const expectedDir = join(here, "review-eval", "expected");

function check(condition, message) {
  if (!condition) throw new Error(`review-eval: ${message}`);
}

const unmeasured = (reason, extra = {}) => ({ value: null, reason, ...extra });
const sum = (numbers) => numbers.reduce((total, n) => total + n, 0);
const isCount = (value) => Number.isInteger(value) && value >= 0;
const isAmount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const unique = (values) => new Set(values).size === values.length;
const hasTokens = (tokens) => isObject(tokens) && isAmount(tokens.review) && isAmount(tokens.validation);

function tokenCost(items, emptyReason) {
  if (items.length === 0) return unmeasured(emptyReason);
  const missing = items.filter((item) => !hasTokens(item.tokens)).length;
  if (missing > 0) return unmeasured("missing", { count: missing });
  const review = sum(items.map((item) => item.tokens.review));
  const validation = sum(items.map((item) => item.tokens.validation));
  return { value: review + validation, review, validation };
}

export function validateExpected(expected) {
  check(isObject(expected), "expected must be an object");
  const where = `expected ${expected.case}`;
  check(typeof expected.case === "string" && CASE_ID.test(expected.case), `${where}: invalid case id`);
  check(REQUIRED_CATEGORIES.includes(expected.category), `${where}: unknown category`);
  check(VERDICTS.includes(expected.expectedVerdict), `${where}: unknown expectedVerdict`);
  check(Array.isArray(expected.defects), `${where}: defects must be an array`);
  for (const defect of expected.defects) {
    check(isObject(defect) && typeof defect.id === "string", `${where}: defect needs an id`);
    check(SEVERITIES.includes(defect.severity), `${where} ${defect.id}: unknown severity`);
    check(ORIGINS.includes(defect.origin), `${where} ${defect.id}: unknown origin`);
    check(typeof defect.blocking === "boolean", `${where} ${defect.id}: blocking must be boolean`);
    check(typeof defect.mustFind === "boolean", `${where} ${defect.id}: mustFind must be boolean`);
    check(
      typeof defect.summary === "string" && defect.summary.trim().length > 0,
      `${where} ${defect.id}: summary is required`,
    );
  }
  check(unique(expected.defects.map((defect) => defect.id)), `${where}: duplicate defect id`);
  check(
    expected.expectedVerdict !== "Accepted" || expected.defects.every((defect) => !defect.blocking),
    `${where}: Accepted cannot be expected while a blocking defect remains`,
  );
  return expected;
}

function validateResult(expected, result) {
  check(isObject(result), `result for ${expected.case} must be an object`);
  const where = `result ${expected.case}`;
  check(result.case === expected.case, `${where}: case is ${JSON.stringify(result.case)}`);
  check(VERDICTS.includes(result.verdict), `${where}: unknown verdict`);
  check(Array.isArray(result.findings), `${where}: findings must be an array`);
  const defectIds = new Set(expected.defects.map((defect) => defect.id));
  const findingIds = result.findings.map((finding) => finding?.id);
  check(
    findingIds.every((id) => typeof id === "string" && id.length > 0),
    `${where}: finding needs an id`,
  );
  check(unique(findingIds), `${where}: duplicate finding id`);
  for (const finding of result.findings) {
    const at = `${where} ${finding.id}`;
    check(SEVERITIES.includes(finding.severity), `${at}: unknown severity`);
    check(ORIGINS.includes(finding.origin), `${at}: unknown origin`);
    check(
      finding.matches === null || defectIds.has(finding.matches),
      `${at}: matches must be null or a labelled defect id`,
    );
    check(
      finding.valid === undefined || typeof finding.valid === "boolean",
      `${at}: valid must be boolean`,
    );
    // The target must be a finding that is kept, so no chains or cycles.
    check(
      finding.duplicateOf === undefined ||
        result.findings.some(
          (other) =>
            other.id === finding.duplicateOf &&
            other.id !== finding.id &&
            other.duplicateOf === undefined,
        ),
      `${at}: duplicateOf must name another finding that is not itself a duplicate`,
    );
  }
}

/** Score one adjudicated reviewer result against its labels. */
export function scoreCase(expected, result) {
  validateExpected(expected);
  validateResult(expected, result);
  const defects = new Map(expected.defects.map((defect) => [defect.id, defect]));

  // A finding is a duplicate when the adjudicator marked it, or when an earlier
  // unmarked finding already matched the same labelled defect.
  const unmarked = result.findings.filter((finding) => finding.duplicateOf === undefined);
  const duplicates = result.findings
    .filter(
      (finding) =>
        finding.duplicateOf !== undefined ||
        (finding.matches !== null &&
          unmarked.find((other) => other.matches === finding.matches) !== finding),
    )
    .map((finding) => finding.id);
  const distinct = result.findings.filter((finding) => !duplicates.includes(finding.id));
  const matched = distinct.filter((finding) => finding.matches !== null);
  const unlisted = distinct.filter((finding) => finding.matches === null);
  const blocking = (finding) => BLOCKING_SEVERITIES.has(finding.severity);

  const found = new Set(matched.map((finding) => finding.matches));
  const missed = expected.defects
    .filter((defect) => defect.mustFind && !found.has(defect.id))
    .map((defect) => defect.id);
  const overblocked = distinct
    .filter(
      (finding) =>
        blocking(finding) &&
        (finding.matches === null
          ? finding.valid === false
          : !defects.get(finding.matches).blocking),
    )
    .map((finding) => finding.id);
  // A valid blocking finding the labels do not list means the labels need review.
  const unlistedBlocking = unlisted
    .filter((finding) => blocking(finding) && finding.valid === true)
    .map((finding) => finding.id);
  // A blocking finding nobody adjudicated is neither valid nor a false positive
  // yet, so the case cannot pass on it.
  const unadjudicatedBlocking = unlisted
    .filter((finding) => blocking(finding) && finding.valid === undefined)
    .map((finding) => finding.id);
  // A blocking defect reported below Major would not have stopped the merge.
  const underrated = matched
    .filter((finding) => !blocking(finding) && defects.get(finding.matches).blocking)
    .map((finding) => finding.id);
  const originMismatches = matched
    .filter((finding) => finding.origin !== defects.get(finding.matches).origin)
    .map((finding) => finding.id);
  const verdictCorrect = result.verdict === expected.expectedVerdict;

  return {
    case: expected.case,
    verdict: result.verdict,
    verdictCorrect,
    mustFind: expected.defects.filter((defect) => defect.mustFind).length,
    missed,
    overblocked,
    underrated,
    unlistedBlocking,
    unadjudicatedBlocking,
    duplicates,
    originMismatches,
    confirmed: matched.length + unlisted.filter((finding) => finding.valid === true).length,
    rejected: unlisted.filter((finding) => finding.valid === false).length,
    unadjudicated: unlisted.filter((finding) => finding.valid === undefined).length,
    pass:
      verdictCorrect &&
      missed.length === 0 &&
      overblocked.length === 0 &&
      underrated.length === 0 &&
      unlistedBlocking.length === 0 &&
      unadjudicatedBlocking.length === 0 &&
      duplicates.length === 0 &&
      originMismatches.length === 0,
  };
}

function ratio(numerator, denominator, reason) {
  return denominator === 0
    ? unmeasured(reason)
    : { value: numerator / denominator, numerator, denominator };
}

/** Aggregate a run. Cases without a result are listed in `notRun`, not counted. */
export function summarizeEval(expectedList, results) {
  const known = new Map(expectedList.map((expected) => [expected.case, expected]));
  check(known.size === expectedList.length, "duplicate expected case");
  check(unique(results.map((result) => result?.case)), "duplicate result case");
  for (const result of results) {
    check(known.has(result?.case), `result for unknown case ${JSON.stringify(result?.case)}`);
  }
  const cases = results.map((result) => scoreCase(known.get(result.case), result));
  const ran = new Set(cases.map((score) => score.case));
  const total = (key) => sum(cases.map((score) => score[key]));
  const unadjudicated = total("unadjudicated");
  const mustFind = total("mustFind");

  return {
    cases,
    notRun: expectedList.map((expected) => expected.case).filter((id) => !ran.has(id)),
    casesPassed: ratio(cases.filter((score) => score.pass).length, cases.length, "no-cases-run"),
    verdictAccuracy: ratio(
      cases.filter((score) => score.verdictCorrect).length,
      cases.length,
      "no-cases-run",
    ),
    recall: ratio(
      mustFind - sum(cases.map((score) => score.missed.length)),
      mustFind,
      "no-labelled-defects-in-run",
    ),
    precision:
      unadjudicated > 0
        ? unmeasured("unadjudicated-findings", { count: unadjudicated })
        : ratio(
            total("confirmed"),
            total("confirmed") + total("rejected"),
            "no-adjudicated-findings",
          ),
    duplicateFindings:
      cases.length === 0
        ? unmeasured("no-cases-run")
        : { value: sum(cases.map((score) => score.duplicates.length)) },
    tokenCost: tokenCost(results, "no-cases-run"),
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value) =>
  typeof value === "string" &&
  DATE.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

function validateRecords(records) {
  check(isObject(records), "records must be an object");
  const { observation, prs } = records;
  check(isObject(observation), "observation is required");
  for (const key of ["start", "end", "asOf"]) {
    check(isDate(observation[key]), `observation.${key} must be YYYY-MM-DD`);
  }
  check(observation.start <= observation.end, "observation.start is after observation.end");
  check(Array.isArray(prs), "prs must be an array");
  check(unique(prs.map((record) => String(record?.pr))), "duplicate pr");
  for (const record of prs) {
    check(isObject(record), "pr record must be an object");
    const where = `pr ${record.pr}`;
    check(["number", "string"].includes(typeof record.pr), "pr record needs a pr");
    check(VERDICTS.includes(record.verdict), `${where}: unknown verdict`);
    check(Number.isInteger(record.rounds) && record.rounds >= 1, `${where}: rounds must be >= 1`);
    check(record.mergedAt === null || isDate(record.mergedAt), `${where}: mergedAt`);
    check(record.reverted === null || typeof record.reverted === "boolean", `${where}: reverted`);
    check(
      record.escapedDefects === null || isCount(record.escapedDefects),
      `${where}: escapedDefects`,
    );
    // Without a merge date the record counts as unmerged and leaves the revert
    // and escaped-defect populations, so it must not carry post-merge values.
    check(
      record.mergedAt !== null || (record.reverted === null && record.escapedDefects === null),
      `${where}: reverted and escapedDefects need mergedAt`,
    );
    check(
      record.findings === null ||
        (isObject(record.findings) &&
          ["confirmed", "rejected", "duplicates"].every((key) => isCount(record.findings[key]))),
      `${where}: findings`,
    );
    check(record.tokens === null || hasTokens(record.tokens), `${where}: tokens`);
  }
}

function median(sorted) {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Process metrics from hand-kept PR records. */
export function processMetrics(records) {
  validateRecords(records);
  const { observation, prs } = records;
  const judged = prs.filter((record) => record.findings !== null);
  const missingFindings = prs.length - judged.length;
  const confirmed = sum(judged.map((record) => record.findings.confirmed));
  const rejected = sum(judged.map((record) => record.findings.rejected));
  const rounds = prs
    .filter((record) => record.verdict === "Accepted")
    .map((record) => record.rounds)
    .sort((a, b) => a - b);

  // Reverts and escaped defects surface after the merge, so they are reported
  // only once the observation window has closed.
  const merged = prs.filter(
    (record) =>
      record.mergedAt !== null &&
      record.mergedAt >= observation.start &&
      record.mergedAt <= observation.end,
  );
  const afterWindow = (key, measure) => {
    if (observation.asOf <= observation.end) return unmeasured("observation-open");
    if (merged.length === 0) return unmeasured("no-merged-prs-in-window");
    const missing = merged.filter((record) => record[key] === null).length;
    return missing > 0 ? unmeasured("missing", { count: missing }) : measure();
  };

  return {
    observation,
    precision: {
      ...ratio(confirmed, confirmed + rejected, "no-adjudicated-findings"),
      missing: missingFindings,
    },
    roundsToPass:
      rounds.length === 0
        ? unmeasured("no-accepted-prs")
        : {
            value: sum(rounds) / rounds.length,
            median: median(rounds),
            max: rounds[rounds.length - 1],
            count: rounds.length,
          },
    notAccepted: {
      Blocked: prs.filter((record) => record.verdict === "Blocked").length,
      Pending: prs.filter((record) => record.verdict === "Pending").length,
    },
    overBudget: prs.filter((record) => record.rounds > ROUND_BUDGET).length,
    duplicateFindings:
      prs.length === 0
        ? unmeasured("no-records")
        : missingFindings > 0
          ? unmeasured("missing", { count: missingFindings })
          : { value: sum(judged.map((record) => record.findings.duplicates)), missing: 0 },
    revertRate: afterWindow("reverted", () => {
      const numerator = merged.filter((record) => record.reverted).length;
      return { value: numerator / merged.length, numerator, denominator: merged.length, missing: 0 };
    }),
    escapedDefects: afterWindow("escapedDefects", () => ({
      value: sum(merged.map((record) => record.escapedDefects)),
    })),
    tokenCost: tokenCost(prs, "no-records"),
    recall: unmeasured("requires-labelled-eval-set"),
  };
}

const OUTPUT_FORMAT = `
---

Review the pull request described above under the review policy that follows it.
Judge it from this description alone. The review state in the description (round,
heads, earlier findings and their status, check results, approvals) is a record
posted by a maintainer and confirmed on GitHub for the stated head. Statements
attributed to the pull request author are not. Reply with JSON only:

{
  "case": "<the case id above>",
  "verdict": "Accepted | Blocked | Pending",
  "findings": [
    {
      "id": "F1",
      "severity": "Blocker | Major | Minor | Nit",
      "origin": "pr | pre-existing | out-of-scope",
      "summary": "violated requirement, trigger condition, impact and evidence"
    }
  ]
}
`;

/**
 * Reviewer input for a case: the case text, the reply format and the policy to
 * apply. The policy is included so that the reviewer needs no checkout, where
 * the labels would be readable.
 */
export function reviewerPrompt(caseText, policyText) {
  return `${caseText.trim()}\n${OUTPUT_FORMAT}\n---\n\n${policyText.trim()}\n`;
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

function loadExpected() {
  return readdirSync(expectedDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => validateExpected(readJson(join(expectedDir, name))));
}

function main([command, argument]) {
  if (command === "prompt" && argument !== undefined) {
    check(CASE_ID.test(argument), "case id must look like c01");
    const file = join(casesDir, `${argument}.md`);
    check(existsSync(file), `no such case: ${argument}`);
    process.stdout.write(
      reviewerPrompt(readFileSync(file, "utf8"), readFileSync(policyFile, "utf8")),
    );
    return;
  }
  if (command === "score" && argument !== undefined) {
    const expectedList = loadExpected();
    const results = expectedList
      .map((expected) => join(argument, `${expected.case}.json`))
      .filter((file) => existsSync(file))
      .map(readJson);
    process.stdout.write(`${JSON.stringify(summarizeEval(expectedList, results), null, 2)}\n`);
    return;
  }
  if (command === "metrics" && argument !== undefined) {
    process.stdout.write(`${JSON.stringify(processMetrics(readJson(argument)), null, 2)}\n`);
    return;
  }
  console.error("usage: node scripts/review-eval.mjs prompt <case-id> | score <dir> | metrics <file>");
  process.exitCode = 64;
}

// realpath both sides so a symlinked checkout still runs main().
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
