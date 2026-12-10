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

test("Dependency Review は全 base の PR の編集時にも差分を検査する", () => {
  const dependency = workflow("dependency-review");
  assert.deepEqual(dependency.on, { pull_request: { types: prEvents } });
  assert.deepEqual(dependency.permissions, { contents: "read" });
  assert.ok(dependency.jobs["dependency-review"]);
  assert.ok(!Object.hasOwn(dependency.jobs["dependency-review"], "if"));
});
