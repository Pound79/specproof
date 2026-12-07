#!/usr/bin/env node
// ブラウザを使わない代替ランナー（評価用の合成リポジトリ）。
// generate: feature の書式を確かめる / typecheck・lint: steps の簡単な検査 /
// smoke: 設定の projects に登録した feature だけを走らせ、シナリオの合否を e2e-scenarios.mjs で決める。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { SCENARIOS } from "./e2e-scenarios.mjs";

const require = createRequire(import.meta.url);
const YAML = require("../.specproof-cli/node_modules/yaml");
const root = new URL("..", import.meta.url).pathname;
const config = YAML.parse(readFileSync(join(root, "specproof.config.yaml"), "utf8"));
const e2eRoot = join(root, config.layout.e2eRoot);
const featuresDir = join(root, config.layout.featuresDir);
const stepsDir = join(root, config.layout.stepsDir);
const pending = config.conventions?.pendingStubBody ?? 'throw new Error("Pending implementation");';

const featureFiles = () => readdirSync(featuresDir).filter((name) => name.endsWith(".feature"));
const stepFiles = () => readdirSync(stepsDir).filter((name) => name.endsWith(config.layout.stepFileSuffix));

function scenarios(text) {
  const lines = text.split("\n");
  const found = [];
  let pendingTags = [];
  let featureTags = [];
  let seenFeature = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("@")) {
      pendingTags = [...pendingTags, ...trimmed.split(/\s+/)];
    } else if (trimmed.startsWith("機能:")) {
      featureTags = pendingTags;
      pendingTags = [];
      seenFeature = true;
    } else if (/^(シナリオ|シナリオアウトライン):/.test(trimmed)) {
      found.push({ name: trimmed.replace(/^[^:]+:\s*/, ""), tags: [...featureTags, ...pendingTags] });
      pendingTags = [];
    } else if (trimmed !== "" && !trimmed.startsWith("#")) {
      pendingTags = [];
    }
  }
  return seenFeature ? found : null;
}

function generate() {
  let failed = 0;
  for (const name of featureFiles()) {
    const text = readFileSync(join(featuresDir, name), "utf8");
    if (scenarios(text) === null) {
      console.log(`bddgen: ${name}: 機能: が見つからない`);
      failed += 1;
    }
  }
  console.log(`bddgen: ${featureFiles().length} features, ${failed} errors`);
  return failed === 0 ? 0 : 1;
}

function typecheck() {
  let failed = 0;
  for (const name of stepFiles()) {
    const text = readFileSync(join(stepsDir, name), "utf8");
    const open = (text.match(/[({[]/g) ?? []).length;
    const close = (text.match(/[)}\]]/g) ?? []).length;
    if (open !== close) {
      console.log(`tsc: ${name}: 括弧の対応が取れていない`);
      failed += 1;
    }
  }
  console.log(`tsc: ${stepFiles().length} files, ${failed} errors`);
  return failed === 0 ? 0 : 1;
}

function matchesTags(expression, tags) {
  if (expression === "not @admin") return !tags.includes("@admin");
  if (expression === "@admin") return tags.includes("@admin");
  return true;
}

async function smoke() {
  const slow = config.tags.slow;
  const neverRun = ["@draft", "@human", "@out-of-scope"];
  // feature と同じ名前の step ファイルに未実装の本体が残っていれば、その feature のシナリオは落ちる。
  const pendingSteps = (featureName) => {
    const stepFile = join(stepsDir, featureName.replace(/\.feature$/, config.layout.stepFileSuffix));
    return existsSync(stepFile) && readFileSync(stepFile, "utf8").includes(pending);
  };
  let passed = 0;
  let failed = 0;
  for (const project of config.projects) {
    for (const relative of project.features ?? []) {
      const text = readFileSync(join(e2eRoot, relative), "utf8");
      for (const scenario of scenarios(text) ?? []) {
        if (!matchesTags(project.tags, scenario.tags)) continue;
        if (scenario.tags.includes(slow) || scenario.tags.some((tag) => neverRun.includes(tag))) continue;
        const featureName = relative.split("/").pop();
        const check = SCENARIOS[`${featureName}::${scenario.name}`];
        const ok = !pendingSteps(featureName) && (check === undefined ? true : await check());
        console.log(`[${project.name}] ${ok ? "PASS" : "FAIL"} ${relative} > ${scenario.name}`);
        if (ok) passed += 1;
        else failed += 1;
      }
    }
  }
  console.log(`smoke: ${passed} passed, ${failed} failed`);
  return failed === 0 ? 0 : 1;
}

const command = process.argv[2];
const handlers = { generate, typecheck, lint: typecheck, smoke };
if (!(command in handlers)) {
  console.error("usage: node scripts/e2e-tool.mjs generate|typecheck|lint|smoke");
  process.exit(64);
}
process.exitCode = await handlers[command]();
