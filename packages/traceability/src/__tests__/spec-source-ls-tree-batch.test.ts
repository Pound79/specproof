import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, test, vi } from "vitest";
import { checkSpecSources, readSourceToRecord } from "../spec-sources.js";

const git = (cwd: string, args: string[]): string =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=specproof-test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } },
  ).trim();

const commitAll = (cwd: string, message: string): string => {
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "-q", "-m", message]);
  return git(cwd, ["rev-parse", "HEAD"]);
};

describe("取り込み元の paths の読み取りは、git の起動をまとめる", () => {
  let base: string;
  let root: string;
  let sourceDir: string;
  let first: string;
  const names = Array.from({ length: 12 }, (_, index) => `f${index + 1}`);
  const source = (paths: string[]) => ({
    name: "permissions",
    repo: "../source",
    ref: "develop",
    paths,
  });

  // git 自身の記録で、製品コードが起動した ls-tree を数える。
  const countLsTree = async (action: () => Promise<unknown>): Promise<number> => {
    const trace = path.join(base, "trace.jsonl");
    vi.stubEnv("GIT_TRACE2_EVENT", trace);
    try {
      await action();
    } finally {
      vi.unstubAllEnvs();
    }
    const events = existsSync(trace) ? readFileSync(trace, "utf8").trim().split("\n") : [];
    return events
      .map((line) => JSON.parse(line) as { event: string; argv?: string[] })
      .filter((event) => event.event === "start" && event.argv?.includes("ls-tree")).length;
  };

  beforeEach(() => {
    base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "specproof-ls-tree-batch-")));
    root = path.join(base, "e2e");
    sourceDir = path.join(base, "source");
    mkdirSync(root);
    mkdirSync(path.join(sourceDir, "docs", "api"), { recursive: true });
    git(sourceDir, ["init", "-q", "-b", "develop"]);
    for (const name of names) writeFileSync(path.join(sourceDir, name), `${name}\n`);
    writeFileSync(path.join(sourceDir, "docs", "guide.md"), "guide\n");
    writeFileSync(path.join(sourceDir, "docs", "api", "a.md"), "a\n");
    writeFileSync(path.join(sourceDir, "docs-old"), "old\n");
    first = commitAll(sourceDir, "first");
  });

  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  test("paths の件数によらず、1 つのコミットにつき ls-tree を 1 回だけ起動する", async () => {
    writeFileSync(path.join(sourceDir, "f12"), "changed\n");
    commitAll(sourceDir, "second");
    const count = await countLsTree(async () => {
      const [result] = await checkSpecSources(root, [source(names)], { permissions: first });
      assert.equal(result.status, "outdated");
    });
    assert.equal(count, 2);
  });

  test("記録の前の HEAD との比較も、まとめて読む", async () => {
    git(sourceDir, ["switch", "-q", "-c", "topic"]);
    writeFileSync(path.join(sourceDir, "f3"), "changed\n");
    commitAll(sourceDir, "topic");
    const count = await countLsTree(async () => {
      const result = await readSourceToRecord(root, source([...names, "missing"]));
      assert.deepEqual(result?.headMismatch, ["f3"]);
      assert.deepEqual(result?.missingPaths, ["missing"]);
    });
    assert.equal(count, 2);
  });

  // コマンド行の長さには OS の上限がある（Windows は約 32,000 文字）。
  test("長い paths は、1 回に渡す長さを区切って読む", async () => {
    const long = Array.from({ length: 64 }, (_, index) => `long${index}/${"x".repeat(1_000)}`);
    const count = await countLsTree(async () => {
      const [result] = await checkSpecSources(root, [source([...long, "f1"])], {
        permissions: first,
      });
      assert.equal(result.status, "path-missing");
      assert.deepEqual(result.missingPaths, long);
    });
    assert.ok(count >= 8 && count <= 12, `ls-tree: ${count}`);
  });

  // ls-tree に docs と docs/api を一緒に渡すと、docs の行を出さずに中のエントリを並べる。
  test.each([
    { paths: ["docs", "docs/api", "f1"], changed: "docs/guide.md", mismatch: ["docs"] },
    { paths: ["docs/api", "docs", "f1"], changed: "docs/api/a.md", mismatch: ["docs/api", "docs"] },
    { paths: ["docs", "docs-old"], changed: "docs-old", mismatch: ["docs-old"] },
    { paths: ["f1", "f1"], changed: "f1", mismatch: ["f1", "f1"] },
    { paths: ["f1", "f1/child"], changed: "f1", mismatch: ["f1"] },
  ])("入れ子・重複の paths $paths でも、1 件ずつ読むときと同じ結果にする", async (item) => {
    git(sourceDir, ["switch", "-q", "-c", "topic"]);
    writeFileSync(path.join(sourceDir, item.changed), "changed\n");
    commitAll(sourceDir, "topic");
    const result = await readSourceToRecord(root, source(item.paths));
    assert.deepEqual(result?.headMismatch, item.mismatch);
    assert.deepEqual(
      result?.missingPaths,
      item.paths.filter((entry) => entry === "f1/child"),
    );
  });
});
