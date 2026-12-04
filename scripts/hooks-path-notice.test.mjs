import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// 私的な語を止めるフックは clone ごとに手で有効にする。有効にし忘れても何も起きないので、
// 依存を入れたときに 1 度知らせる。知らせるだけで、git の設定は変えず、install も止めない。
const script = fileURLToPath(new URL("./check-hooks-path.mjs", import.meta.url));

const run = (cwd, env = {}) => {
  const { CI: _ci, ...inherited } = process.env;
  const result = spawnSync(process.execPath, [script], { cwd, encoding: "utf8", env: { ...inherited, ...env } });
  assert.ifError(result.error);
  return result;
};

const repo = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "specproof-hooks-path-")));
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git("init", "-q");
  return { root, git };
};

test("core.hooksPath が未設定なら、有効にするコマンドを stderr に出して成功する", () => {
  const { root, git } = repo();
  const result = run(root);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /git config core\.hooksPath scripts\/githooks/);
  assert.match(result.stderr, /CONTRIBUTING\.md/);
  // 知らせるだけで、設定は変えない。
  assert.equal(spawnSync("git", ["config", "--get", "core.hooksPath"], { cwd: root }).status, 1);
  assert.equal(git("status", "--porcelain"), "");
});

test("別の場所を指しているときも知らせる", () => {
  const { root, git } = repo();
  git("config", "core.hooksPath", ".husky");
  assert.match(run(root).stderr, /git config core\.hooksPath scripts\/githooks/);
});

for (const value of ["scripts/githooks", "scripts/githooks/", "./scripts/githooks", "absolute"]) {
  test(`有効にしてあれば何も出さない: ${value}`, () => {
    const { root, git } = repo();
    git("config", "core.hooksPath", value === "absolute" ? join(root, "scripts/githooks") : value);
    const result = run(root);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
  });
}

test("CI と、git 管理外の展開先では何も出さない", () => {
  const { root } = repo();
  assert.equal(run(root, { CI: "true" }).stderr, "");
  const plain = mkdtempSync(join(tmpdir(), "specproof-hooks-path-plain-"));
  const result = run(plain, { GIT_CEILING_DIRECTORIES: tmpdir() });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
});

test("git が無い環境でも install を止めない", () => {
  const { root } = repo();
  const result = run(root, { PATH: "" });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
});

test("依存を入れたときに実行される", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.private, true);
  assert.equal(pkg.scripts.prepare, "node scripts/check-hooks-path.mjs");
});
