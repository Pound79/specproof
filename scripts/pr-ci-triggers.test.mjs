import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

const workflow = (name) =>
  parse(readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8"));

const prEvents = ["opened", "synchronize", "reopened", "edited"];

test("CI は base を main に変更した PR を検査し、従来の起動条件も保つ", () => {
  const ci = workflow("ci");
  assert.deepEqual(ci.on.pull_request, { branches: ["main"], types: prEvents });
  assert.deepEqual(ci.on.push, { branches: ["main"] });
  assert.ok(Object.hasOwn(ci.on, "workflow_dispatch"));
  assert.deepEqual(ci.permissions, { contents: "read" });
  for (const name of ["test", "scaffold-e2e"]) {
    assert.ok(ci.jobs[name], `missing job: ${name}`);
    assert.ok(!Object.hasOwn(ci.jobs[name], "if"), `conditional job: ${name}`);
  }
});

test("Secret Scan は CI と同じ条件で起動し、読み取り権限だけで動く", () => {
  const scan = workflow("secret-scan");
  assert.deepEqual(scan.on.pull_request, { branches: ["main"], types: prEvents });
  assert.deepEqual(scan.on.push, { branches: ["main"] });
  assert.ok(Object.hasOwn(scan.on, "workflow_dispatch"));
  assert.deepEqual(scan.permissions, { contents: "read" });
  assert.ok(scan.jobs.gitleaks);
  assert.ok(!Object.hasOwn(scan.jobs.gitleaks, "if"));
});

test("Workflow Audit は CI と同じ条件で起動し、読み取り権限だけで動く", () => {
  const audit = workflow("zizmor");
  assert.deepEqual(audit.on.pull_request, { branches: ["main"], types: prEvents });
  assert.deepEqual(audit.on.push, { branches: ["main"] });
  assert.ok(Object.hasOwn(audit.on, "workflow_dispatch"));
  assert.deepEqual(audit.permissions, { contents: "read" });
  assert.ok(audit.jobs.zizmor);
  assert.ok(!Object.hasOwn(audit.jobs.zizmor, "if"));
});

test("Dependency Review は全 base の PR の編集時にも差分を検査する", () => {
  const dependency = workflow("dependency-review");
  assert.deepEqual(dependency.on, { pull_request: { types: prEvents } });
  assert.deepEqual(dependency.permissions, { contents: "read" });
  assert.ok(dependency.jobs["dependency-review"]);
  assert.ok(!Object.hasOwn(dependency.jobs["dependency-review"], "if"));
});
