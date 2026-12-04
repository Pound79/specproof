import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

// `v*` の tag はどのコミットにも付けられる（merge されていない branch、手元だけのコミット）。
// Release ワークフローは tag の指すコミットをそのまま公開するので、main に載ったコミットだけを通す。
// ワークフローの step の中身を取り出し、本物の git リポジトリで実行して確かめる。
const workflow = parse(readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8"));
const buildSteps = workflow.jobs.build.steps;
const STEP = "Verify the tagged commit is on main";
const stepIndex = buildSteps.findIndex((step) => step.name === STEP);

const repo = () => {
  const root = mkdtempSync(join(tmpdir(), "specproof-release-workflow-"));
  const git = (...args) => {
    const r = spawnSync(
      "git",
      ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false", "-c", "user.name=fixture", "-c", "user.email=fixture@example.com", ...args],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const commit = (name) => {
    writeFileSync(join(root, `${name}.txt`), `${name}\n`);
    git("add", `${name}.txt`);
    git("commit", "-q", "-m", name);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  return { root, git, commit };
};

const runStep = (root, sha) =>
  spawnSync("bash", ["-e", "-o", "pipefail", "-c", buildSteps[stepIndex].run], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GITHUB_SHA: sha, GITHUB_REF_NAME: "v9.9.9" },
  });

test("main に載ったコミットの検査は、依存を入れる前・履歴をすべて取った checkout の後で行う", () => {
  assert.ok(stepIndex >= 0, `build ジョブに "${STEP}" が無い`);
  const checkout = buildSteps.findIndex((step) => step.uses?.startsWith("actions/checkout@"));
  const install = buildSteps.findIndex((step) => step.run?.startsWith("npm ci"));
  assert.ok(checkout >= 0 && install >= 0);
  assert.ok(checkout < stepIndex && stepIndex < install);
  // 既定の fetch-depth: 1 では origin/main の ref も履歴も無く、祖先かどうかを判定できない。
  assert.equal(buildSteps[checkout].with?.["fetch-depth"], 0);
  for (const job of ["publish", "release"]) assert.ok(workflow.jobs[job].needs);
});

test("tag のコミットが origin/main の先端か、その祖先なら通す", () => {
  const { root, git, commit } = repo();
  const first = commit("first");
  const second = commit("second");
  git("update-ref", "refs/remotes/origin/main", second);
  assert.equal(runStep(root, second).status, 0);
  assert.equal(runStep(root, first).status, 0);
});

test("origin/main に無いコミットの tag では、公開の前に止まる", () => {
  const { root, git, commit } = repo();
  const merged = commit("merged");
  git("update-ref", "refs/remotes/origin/main", merged);
  git("checkout", "-q", "-b", "unmerged");
  const unmerged = commit("unmerged");
  const r = runStep(root, unmerged);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /::error::.*is not on origin\/main/);
});

test("origin/main を取得できていないときは、載っているものとして通さない", () => {
  const { root, commit } = repo();
  const only = commit("only");
  const r = runStep(root, only);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /::error::/);
});
