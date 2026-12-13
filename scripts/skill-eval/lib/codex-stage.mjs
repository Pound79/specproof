// 正本のケースを、Codex CLI の実行器（codex-runner.mjs）の配置へ変換する。モデルは呼ばない。
//
// plugin eval の配置と違い、評価の環境（out）に正解（grader・manifest）を置かない。out には依頼文・土台・
// skill・実行器・計画（plan.json）だけを置き、manifest は評価の環境の外（privateOut）に書く。
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { copyTree, listFiles, skipLocalState, treeHash } from "./files.mjs";
import { cliBundleHash } from "./fixture.mjs";
import { assertOutside, fingerprints, MANIFEST_SCHEMA, prepareCase, realLocation } from "./stage.mjs";

export const CODEX_RUNNER = "codex-exec";
// 評価対象: Codex 向けに配布する skill（cli の setup-agent codex が写す先と同じ）。
export const CODEX_TARGET_DIR = ".agents/skills";
// plugin eval の設定に対応するものが Codex に無く、実行器が強制できない条件。
export const NOT_ENFORCED = ["maxTurns", "allowedTools"];
const MANIFEST_FILE = "stage-manifest.json";
const here = dirname(fileURLToPath(import.meta.url));

/** 依頼文の先頭の `/specproof:<skill>` を、Codex の skill の呼び方 `$<skill>` にする。 */
export function toCodexPrompt(prompt) {
  const [first, ...rest] = prompt.trim().split("\n");
  const match = /^\/specproof:([a-z0-9-]+)(.*)$/.exec(first);
  if (!match) throw new Error("skill-eval: a prompt must start with a /specproof:<skill> slash command");
  return [`$${match[1]}${match[2]}`, ...rest].join("\n");
}

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const isInside = (child, parent) => {
  const [a, b] = [realLocation(child).toLowerCase(), realLocation(parent).toLowerCase()];
  return a === b || a.startsWith(`${b}${sep}`);
};

/**
 * 実行のあいだに、配置した入力（依頼文・土台・skill・実行器・計画）と、採点に使う manifest が書き換え
 * られていないかを見る指紋。runs/（実行の記録）は含めない。
 */
export function codexStagedHash(out, manifestBytes) {
  const tree = treeHash(
    ["cases", "fixtures", "skills"].map((label) => ({ label, dir: join(out, label) })),
    (name, entry) => name === ".DS_Store" && entry.isFile(),
  );
  const hash = createHash("sha256").update(tree);
  for (const file of ["plan.json", "run-codex.mjs"]) hash.update(`\0${file}\0`).update(readFileSync(join(out, file)));
  return hash.update("\0").update(manifestBytes).digest("hex");
}

export function verifyCodexStaged(out, expected, manifestBytes) {
  if (!/^[0-9a-f]{64}$/.test(expected ?? "")) throw new Error("skill-eval: --staged-hash must be the hash stage printed");
  if (codexStagedHash(out, manifestBytes) !== expected) {
    throw new Error("skill-eval: staged prompts, fixtures, skills, runner or manifest changed after stage");
  }
}

const MODEL = /^[A-Za-z0-9._:-]{1,80}$/;
const EFFORT = /^[a-z]{1,20}$/;

export function stageCodex({ repoRoot, suiteRoot, split, entries, out: outDir, privateOut: privateDir, options = {}, versions }) {
  // 計画と実行のコマンドに入る値は、文字の種類を絞ってから受け取る。
  if (!MODEL.test(options.model ?? "")) throw new Error("skill-eval: --model is required for the codex runner (letters, digits and . _ : -)");
  if (!EFFORT.test(options.effort ?? "")) throw new Error("skill-eval: --effort is required for the codex runner (lowercase letters)");
  const runs = options.runs ?? 3;
  if (!Number.isInteger(runs) || runs < 1) throw new Error("skill-eval: runs must be a positive integer");
  // 版が分からないまま配置すると、課金した後で score が全部の実行を版の不一致にする。先に止める。
  if (typeof versions?.codexVersion !== "string" || versions.codexVersion === "" || versions.codexVersion === "unknown") {
    throw new Error("skill-eval: the codex version is unknown; pass --codex-version with the output of codex --version in the evaluation environment");
  }
  if (privateDir === undefined) throw new Error("skill-eval: --private-out is required for the codex runner (the manifest must stay out of the evaluation directory)");
  const out = assertOutside(repoRoot, outDir);
  const privateOut = assertOutside(repoRoot, privateDir);
  if (isInside(privateOut, out) || isInside(out, privateOut)) {
    throw new Error("skill-eval: --private-out must not be inside --out (or the other way round)");
  }
  mkdirSync(out, { recursive: true });
  copyTree(join(repoRoot, CODEX_TARGET_DIR), join(out, "skills"), skipLocalState);

  const cases = {};
  const planCases = {};
  for (const entry of entries) {
    const { caseDef, expected, prompt } = entry;
    const { fixture, built, planned } = prepareCase({ repoRoot, suiteRoot, entry, out });
    mkdirSync(join(out, "cases", caseDef.id), { recursive: true });
    writeFileSync(join(out, "cases", caseDef.id, "prompt.txt"), `${toCodexPrompt(prompt)}\n`);
    // 「作られた」「変わった」を決めるため、土台の全部のファイル（同梱の CLI を含み、.git を除く）の指紋を残す。
    const fixtureFiles = listFiles(fixture, (name) => name === ".git");
    cases[caseDef.id] = {
      skill: caseDef.skill,
      category: expected.category,
      expectedAction: expected.expectedAction,
      fixtureHead: built.head,
      checks: planned.checks,
      fixtureFiles,
      fixtureHashes: Object.fromEntries(fixtureFiles.map((file) => [file, sha256(readFileSync(join(fixture, file)))])),
      graderSpecs: Object.fromEntries(planned.graders.map((grader) => [grader.name, grader.spec])),
    };
    planCases[caseDef.id] = { timeoutSeconds: caseDef.timeoutSeconds };
  }

  // 実行器は codexVersion を、最初の実行の前に `codex --version` と照らす（違えば始めない）。
  const plan = { runner: CODEX_RUNNER, model: options.model, effort: options.effort, codexVersion: versions.codexVersion, runs, cases: planCases };
  writeFileSync(join(out, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
  copyFileSync(join(here, "codex-runner.mjs"), join(out, "run-codex.mjs"));

  const fixtures = new Set(entries.map((entry) => entry.caseDef.fixture));
  const traceability = JSON.parse(readFileSync(join(repoRoot, "packages/traceability/package.json"), "utf8"));
  const { suiteHash } = fingerprints(repoRoot, suiteRoot, split, fixtures);
  const manifest = {
    schemaVersion: MANIFEST_SCHEMA,
    runner: CODEX_RUNNER,
    split,
    createdAt: new Date().toISOString(),
    skillHash: treeHash([{ label: CODEX_TARGET_DIR, dir: join(repoRoot, CODEX_TARGET_DIR) }], skipLocalState),
    suiteHash,
    traceabilityVersion: traceability.version,
    cliBundleHash: cliBundleHash(repoRoot),
    nodeVersion: versions.nodeVersion,
    codexVersion: versions.codexVersion,
    // LLM の判定（quality の役割だけ）は行わず、未測定にする。
    settings: { runs, model: options.model, effort: options.effort, judgeModel: "none" },
    notEnforced: NOT_ENFORCED,
    cases,
  };
  // manifest は正解を含むので、作った人だけが読めるようにする（評価用のユーザーから読めないこと）。
  mkdirSync(privateOut, { recursive: true, mode: 0o700 });
  chmodSync(privateOut, 0o700);
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(privateOut, MANIFEST_FILE), manifestBytes, { mode: 0o600 });
  const command = `node ${quote(join(out, "run-codex.mjs"))}`;
  writeFileSync(join(out, "run-command.txt"), `${command}\n`);
  return { out, privateOut, manifest, command, stagedHash: codexStagedHash(out, manifestBytes) };
}

function quote(path) {
  if (path.includes("'") || /[\n\r]/.test(path)) throw new Error(`skill-eval: cannot quote path ${path}`);
  return `'${resolve(path)}'`;
}
