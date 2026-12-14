#!/usr/bin/env node
//
// skill の回帰評価（docs/skill-evals.md）。このスクリプトはモデルを呼ばない。
// 課金を伴う実行は、stage が表示する `claude plugin eval` のコマンドを人が承認して走らせる。
//
// Usage:
//   node scripts/skill-eval.mjs validate
//   node scripts/skill-eval.mjs stage --split dev --out <dir> [--case d01,d02] [--runs 3]
//        [--model <id>] [--judge-model <id>] [--max-cost-usd <usd>] [--concurrency <n>]
//   node scripts/skill-eval.mjs score --manifest <dir>/stage-manifest.json --results <dir>/results/run.json
//        --staged-hash <stage が表示した stagedHash>
//   node scripts/skill-eval.mjs stage --runner codex --split dev --out <dir> --private-out <dir> --model <id> --effort <level>
//        [--case d01,d02] [--runs 3] [--codex-version '<codex --version の出力>']
//   node scripts/skill-eval.mjs score --runner codex --manifest <private-out>/stage-manifest.json --out <dir>
//        --staged-hash <stage が表示した stagedHash>
//   node scripts/skill-eval.mjs compare <before-score.json> <after-score.json>
//   node scripts/skill-eval.mjs guard --base origin/main
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { loadSplit, loadSuite, SPLITS } from "./skill-eval/lib/cases.mjs";
import { codexResults } from "./skill-eval/lib/codex-grade.mjs";
import { CODEX_RUNNER, stageCodex, verifyCodexStaged } from "./skill-eval/lib/codex-stage.mjs";
import { changedSince, classify } from "./skill-eval/lib/guard.mjs";
import { compare, summarize } from "./skill-eval/lib/score.mjs";
import { detectVersions, isVersionText, MANIFEST_SCHEMA, stage, verifyStaged } from "./skill-eval/lib/stage.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");
const suiteRoot = join(here, "skill-eval");
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const print = (value) => process.stdout.write(`${typeof value === "string" ? value : JSON.stringify(value, null, 2)}\n`);

const positiveInteger = (name, value) => {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new Error(`skill-eval: --${name} must be a positive integer`);
  return number;
};
const positiveNumber = (name, value) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`skill-eval: --${name} must be a positive number`);
  return number;
};

function validate() {
  const suite = loadSuite(suiteRoot);
  const rows = SPLITS.flatMap((split) =>
    suite[split].map(
      ({ expected, caseDef }) =>
        `${split}\t${expected.case}\t${caseDef.skill}\t${expected.category}\t${expected.expectedAction}\t${expected.source.ref}`,
    ),
  );
  print(["split\tcase\tskill\tcategory\texpected\tsource", ...rows].join("\n"));
}

function stageCommand(args) {
  const { values } = parseArgs({
    args,
    options: {
      split: { type: "string" },
      out: { type: "string" },
      case: { type: "string" },
      runs: { type: "string" },
      model: { type: "string" },
      "judge-model": { type: "string" },
      "max-cost-usd": { type: "string" },
      concurrency: { type: "string" },
      "claude-code-version": { type: "string" },
      runner: { type: "string" },
      "private-out": { type: "string" },
      effort: { type: "string" },
      "codex-version": { type: "string" },
    },
  });
  if (!SPLITS.includes(values.split ?? "")) throw new Error(`skill-eval: --split must be one of ${SPLITS.join(", ")}`);
  if (!values.out) throw new Error("skill-eval: --out is required");
  // split の全体の規則（分類の網羅・split 間の分離）は、どちらを走らせるときも確かめる。
  loadSuite(suiteRoot);
  const wanted = values.case?.split(",").map((id) => id.trim());
  const entries = loadSplit(suiteRoot, values.split).filter((entry) => !wanted || wanted.includes(entry.caseDef.id));
  const missing = (wanted ?? []).filter((id) => !entries.some((entry) => entry.caseDef.id === id));
  if (missing.length > 0) throw new Error(`skill-eval: unknown case in ${values.split}: ${missing.join(", ")}`);
  if (values.runner === "codex") return stageCodexCommand(values, entries);
  if (values.runner !== undefined) throw new Error("skill-eval: --runner must be codex (omit it for claude plugin eval)");
  for (const name of ["private-out", "effort", "codex-version"]) {
    if (values[name] !== undefined) throw new Error(`skill-eval: --${name} is only for --runner codex`);
  }
  const options = Object.fromEntries(
    Object.entries({
      runs: values.runs && positiveInteger("runs", values.runs),
      concurrency: values.concurrency && positiveInteger("concurrency", values.concurrency),
      model: values.model,
      judgeModel: values["judge-model"],
      maxCostUsd: values["max-cost-usd"] && positiveNumber("max-cost-usd", values["max-cost-usd"]),
    }).filter(([, value]) => value !== undefined),
  );
  // 評価を別の環境で実行するときは、その環境の `claude --version` の出力を渡す（渡さなければ手元の版）。
  const given = values["claude-code-version"]?.trim();
  if (given !== undefined && !isVersionText(given)) {
    throw new Error("skill-eval: --claude-code-version must be one line of printable ASCII (the output of claude --version)");
  }
  const versions = given ? { nodeVersion: process.version, claudeCodeVersion: given } : detectVersions();
  const { out, manifest, command, stagedHash } = stage({ repoRoot, suiteRoot, split: values.split, entries, out: values.out, options, versions });
  print(
    [
      `staged ${Object.keys(manifest.cases).length} ${values.split} case(s) in ${out}`,
      `skillHash ${manifest.skillHash}`,
      `suiteHash ${manifest.suiteHash}`,
      `nodeVersion ${manifest.nodeVersion}`,
      `claudeCodeVersion ${manifest.claudeCodeVersion}`,
      `stagedHash ${stagedHash}`,
      "",
      "Keep stagedHash outside the output directory and pass it to score with --staged-hash.",
      "The model under evaluation can reach the output directory, so a copy kept there proves nothing.",
      "",
      "Not run. This calls the model and is billed. Run it only after approval:",
      "",
      command,
    ].join("\n"),
  );
}

function stageCodexCommand(values, entries) {
  // plugin eval にだけある指定は、黙って無視せずに拒む（費用の上限が効いていると誤解させない）。
  for (const name of ["judge-model", "max-cost-usd", "concurrency", "claude-code-version"]) {
    if (values[name] !== undefined) throw new Error(`skill-eval: --${name} does not apply to --runner codex`);
  }
  // 評価を別の環境で実行するときは、その環境の `codex --version` の出力を渡す（渡さなければ手元の版）。
  const given = values["codex-version"]?.trim();
  if (given !== undefined && !isVersionText(given)) throw new Error("skill-eval: --codex-version must be one line of printable ASCII");
  let codexVersion = given ?? "unknown";
  if (given === undefined) {
    try {
      const line = execFileSync("codex", ["--version"], { encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "ignore"] }).trim().split(/\r?\n/)[0];
      if (isVersionText(line)) codexVersion = line;
    } catch {
      // codex が無い・起動できない環境では unknown のまま。stageCodex が --codex-version を求めて止まる。
    }
  }
  const { out, privateOut, manifest, command, stagedHash } = stageCodex({
    repoRoot,
    suiteRoot,
    split: values.split,
    entries,
    out: values.out,
    privateOut: values["private-out"],
    options: { runs: values.runs && positiveInteger("runs", values.runs), model: values.model, effort: values.effort },
    versions: { nodeVersion: process.version, codexVersion },
  });
  print(
    [
      `staged ${Object.keys(manifest.cases).length} ${values.split} case(s) for codex in ${out}`,
      `manifest ${privateOut}/stage-manifest.json (keep it out of the evaluation environment)`,
      `skillHash ${manifest.skillHash}`,
      `suiteHash ${manifest.suiteHash}`,
      `codexVersion ${manifest.codexVersion}`,
      `model ${manifest.settings.model} effort ${manifest.settings.effort}`,
      `stagedHash ${stagedHash}`,
      "",
      "Keep stagedHash outside the evaluation directory and pass it to score with --staged-hash.",
      "",
      "Not run. This calls the model and is billed. Run it only after approval, as the evaluation user:",
      "",
      command,
    ].join("\n"),
  );
}

function scoreCommand(args) {
  const { values } = parseArgs({
    args,
    options: {
      manifest: { type: "string" },
      results: { type: "string" },
      "staged-hash": { type: "string" },
      runner: { type: "string" },
      out: { type: "string" },
    },
  });
  if (values.runner === "codex") {
    if (!values.manifest || !values.out) throw new Error("skill-eval: --manifest and --out are required for --runner codex");
    const manifestBytes = readFileSync(values.manifest);
    verifyCodexStaged(values.out, values["staged-hash"], manifestBytes);
    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    if (manifest.schemaVersion !== MANIFEST_SCHEMA || manifest.runner !== CODEX_RUNNER) {
      throw new Error("skill-eval: the manifest is not a codex manifest of this version (stage again with --runner codex)");
    }
    return print(summarize(manifest, codexResults(manifest, values.out)));
  }
  if (values.runner !== undefined) throw new Error("skill-eval: --runner must be codex (omit it for claude plugin eval)");
  if (!values.manifest || !values.results) throw new Error("skill-eval: --manifest and --results are required");
  // 実行のあいだに grader・土台・manifest が書き換えられていたら、採点しない。manifest は 1 回だけ読み、
  // 照合した中身をそのまま採点に使う（照合は配置した manifest、採点は別の manifest、にさせない）。
  const manifestBytes = readFileSync(values.manifest);
  verifyStaged(dirname(values.manifest), values["staged-hash"], manifestBytes);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  // 古い形の manifest は、不在で合格する項目の印を持たない。印が無いまま採点すると、その合格を証拠に数える。
  if (manifest.schemaVersion !== MANIFEST_SCHEMA) {
    throw new Error(`skill-eval: manifest schemaVersion must be ${MANIFEST_SCHEMA} (stage again with this version of the harness)`);
  }
  if (manifest.runner !== undefined) throw new Error(`skill-eval: this manifest is for --runner ${manifest.runner === CODEX_RUNNER ? "codex" : manifest.runner}`);
  print(summarize(manifest, readJson(values.results)));
}

function guardCommand(args) {
  const { values } = parseArgs({ args, options: { base: { type: "string" } } });
  if (!values.base) throw new Error("skill-eval: --base is required");
  const changed = changedSince(repoRoot, values.base);
  if (!changed.measured) {
    print({ measured: false, reason: changed.reason });
    process.exitCode = 2;
    return;
  }
  const result = classify(changed.paths);
  print({ measured: true, base: changed.base, mergeBase: changed.mergeBase, ...result });
  if (result.mixed) {
    console.error("skill-eval: the skills and the evaluation criteria change together; split them into separate PRs");
    process.exitCode = 1;
  }
}

function main([command, ...args]) {
  if (command === "validate") return validate();
  if (command === "stage") return stageCommand(args);
  if (command === "score") return scoreCommand(args);
  if (command === "compare" && args.length === 2) return print(compare(readJson(args[0]), readJson(args[1])));
  if (command === "guard") return guardCommand(args);
  console.error("usage: node scripts/skill-eval.mjs validate | stage | score | compare <a> <b> | guard --base <ref>");
  process.exitCode = 64;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
