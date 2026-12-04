import assert from "node:assert/strict";
import { test } from "vitest";
import { parseCliArgs } from "../cli-args.js";

for (const args of [["--stric"], ["--strict=true"], ["unexpected"], ["--json", "false"]]) {
  test(`未知の traceability 引数を拒否する: ${args.join(" ")}`, () => {
    assert.throws(() => parseCliArgs(args), /Unknown option or argument/);
  });
}
for (const option of [
  "--manifest",
  "--root",
  "--pages-dir",
  "--candidate-suffix",
  "--link-id",
  "--spec-ref",
]) {
  test(`${option} の値の欠落を拒否する`, () => {
    for (const tail of [[], ["--strict"], ["-h"], [""]]) {
      assert.throws(() => parseCliArgs([option, ...tail]), /requires a value/);
    }
  });
}
// 後ろの値を黙って採ると、どちらが使われたかが出力から分からない（specproof init と同じ扱い）。
for (const option of [
  "--manifest",
  "--root",
  "--pages-dir",
  "--candidate-suffix",
  "--ci-targets",
]) {
  test(`${option} の重複を拒否する`, () => {
    assert.throws(
      () => parseCliArgs([option, "a", "--json", option, "b"]),
      new RegExp(`${option} is given more than once`),
    );
    assert.throws(() => parseCliArgs([option, "a", option, "a"]), /is given more than once/);
  });
}
test("重ねて指定できるオプションと真偽値フラグの重複は受け付ける", () => {
  const parsed = parseCliArgs([
    ...["--link-id", "a", "--link-id", "b", "--spec-ref", "x#y", "--spec-ref", "x#z"],
    ...["--json", "--json"],
  ]);
  assert.deepEqual(parsed.linkIds, ["a", "b"]);
  assert.deepEqual(parsed.specRefs, ["x#y", "x#z"]);
});
for (const [command, option] of [
  ["check", "--dry-run"],
  ["check", "--spec-ref"],
  ["update", "--strict"],
  ["list", "--strict"],
  ["stats", "--github-annotations"],
] as const) {
  test(`${command} で未対応の ${option} を拒否する`, () => {
    assert.throws(() => parseCliArgs([option], command), /Unknown option or argument/);
  });
}
test("strict と値付きオプションを正しく保持する", () => {
  const result = parseCliArgs(["--strict", "--manifest", "m.yaml", "--root", "."], "check");
  assert.ok(result.flags.has("--strict"));
  assert.equal(result.manifest, "m.yaml");
  assert.equal(result.root, ".");
});
