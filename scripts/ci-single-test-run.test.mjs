import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

// `npm test` と `npm run test:coverage` はどちらも全ワークスペースの vitest を実行する。両方を CI で流すと
// 同じテストを 2 回実行するので、カバレッジ付きの vitest とスクリプト試験を 1 回ずつ流す。
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const { scripts, workspaces } = JSON.parse(read("package.json"));
const steps = parse(read(".github/workflows/ci.yml")).jobs.test.steps;
const commands = steps.flatMap((step) => (step.run ?? "").split("\n").map((line) => line.trim()).filter(Boolean));

test("CI は vitest とスクリプト試験を 1 回ずつ実行する", () => {
  const testCommands = commands.filter((command) => /^npm (run )?test\b|\bvitest\b|\bnode --test\b/.test(command));
  assert.deepEqual(testCommands, ["npm run test:coverage", "npm run test:scripts"]);
});

test("npm test は CI と同じスクリプト試験を含む", () => {
  assert.match(scripts["test:scripts"] ?? "", /^node --test /);
  assert.equal(scripts.test, "npm run test --workspaces --if-present && npm run test:scripts");
});

test("テストの前にビルドし、テストの step は条件や失敗の無視で飛ばさない", () => {
  const indexOf = (run) => steps.findIndex((step) => step.run === run);
  for (const run of ["npm run test:coverage", "npm run test:scripts"]) {
    const step = steps[indexOf(run)];
    assert.ok(step, run);
    assert.ok(indexOf("npm run build") >= 0 && indexOf("npm run build") < indexOf(run), run);
    assert.ok(!Object.hasOwn(step, "if") && !Object.hasOwn(step, "continue-on-error"), run);
  }
});

// `--if-present` は test:coverage の無いワークスペースを黙って飛ばすので、CI から試験が抜けても失敗しない。
test("test のあるワークスペースは、同じ試験をカバレッジ付きで流す test:coverage を持つ", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const manifests = workspaces.flatMap((pattern) => globSync(`${pattern}/package.json`, { cwd: root }));
  assert.ok(manifests.length >= 2, manifests.join(", "));
  for (const file of manifests) {
    const workspace = JSON.parse(read(file)).scripts ?? {};
    if (workspace.test === undefined) continue;
    assert.equal(workspace["test:coverage"], `${workspace.test} --coverage`, file);
  }
});
