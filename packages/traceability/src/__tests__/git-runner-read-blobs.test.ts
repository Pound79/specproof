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
import { groupChangesSinceBless } from "../bless-changes.js";
import { findBlessedCommits } from "../bless-history.js";
import { checkDrift } from "../check.js";
import { createGitRunner } from "../git-runner.js";
import { loadManifest } from "../manifest.js";
import { updateManifestHashes } from "../update.js";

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

let base: string;
let root: string;

beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "specproof-read-blobs-")));
  root = path.join(base, "repo");
  mkdirSync(path.join(root, "src"), { recursive: true });
  git(root, ["init", "-q", "-b", "main"]);
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe("readBlobs は、版の中身を 1 回の git の起動で先読みする", () => {
  test("git show と同じ中身を返し、読めないものは含めない", async () => {
    // 末尾の改行なし・空・複数バイト文字・cat-file の見出しに似た行でも、区切りを誤らない。
    const contents = {
      "src/a.ts": "no newline at end",
      "src/empty.ts": "",
      "src/ja.ts": "日本語\n",
      "src/header.ts": `${"a".repeat(40)} blob 3\nabc\n`,
      "src/crlf.ts": "a\r\nb\r\n",
    };
    for (const [name, content] of Object.entries(contents)) {
      writeFileSync(path.join(root, name), content);
    }
    const commit = commitAll(root, "files");
    const runner = createGitRunner(root);
    const found = Object.keys(contents).map((name) => `${commit}:./${name}`);
    const unread = [
      `${commit}:./src/missing.ts`,
      `${commit}^1:./src/a.ts`,
      `${commit}:./src`,
      `${commit}:./src/a.ts\n${commit}:./src/ja.ts`,
      `${commit}:./src/a.ts\0x`,
      `${commit}:./src/a.ts\r`,
    ];
    const [first, ...rest] = found;
    const blobs = await runner.readBlobs([first, ...unread, ...rest]);
    assert.deepEqual([...blobs.keys()].sort(), [...found].sort());
    for (const spec of found) {
      const shown = await runner.run(["show", spec]);
      assert.ok(shown.ok);
      assert.equal(blobs.get(spec), shown.stdout, spec);
    }
  });

  test("サブディレクトリをルートにしても、そこからの相対パスで読む", async () => {
    mkdirSync(path.join(root, "app", "src"), { recursive: true });
    writeFileSync(path.join(root, "src", "a.ts"), "top\n");
    writeFileSync(path.join(root, "app", "src", "a.ts"), "app\n");
    const spec = `${commitAll(root, "files")}:./src/a.ts`;
    const blobs = await createGitRunner(path.join(root, "app")).readBlobs([spec]);
    assert.equal(blobs.get(spec), "app\n");
  });

  test("出力の上限を超えるときは、何も返さない", async () => {
    writeFileSync(path.join(root, "src", "big.ts"), "x".repeat(9 * 1024 * 1024));
    writeFileSync(path.join(root, "src", "a.ts"), "a\n");
    const commit = commitAll(root, "big");
    const specs = [`${commit}:./src/a.ts`, `${commit}:./src/big.ts`];
    assert.equal((await createGitRunner(root).readBlobs(specs)).size, 0);
  });

  // git show の出力の上限は、文字列にした後のバイト数で数える。UTF-8 でないバイトは 1 つが 3 バイト（U+FFFD）になる。
  test("文字列にすると上限を超える版は、git show と同じく読めない", async () => {
    // 8 MiB は 3 で割ると 2 余る。ASCII を 2 バイト足すと上限ちょうど、3 バイト足すと 1 バイト超える。
    const invalid = Buffer.alloc(Math.floor((8 * 1024 * 1024) / 3), 0xff);
    writeFileSync(path.join(root, "src", "fits.ts"), Buffer.concat([invalid, Buffer.from("ab")]));
    writeFileSync(path.join(root, "src", "over.ts"), Buffer.concat([invalid, Buffer.from("abc")]));
    const commit = commitAll(root, "not utf-8");
    const runner = createGitRunner(root);
    for (const [name, readable] of [
      ["fits.ts", true],
      ["over.ts", false],
    ] as const) {
      const spec = `${commit}:./src/${name}`;
      assert.equal((await runner.run(["show", spec])).ok, readable, `show ${name}`);
      assert.equal((await runner.readBlobs([spec])).has(spec), readable, `cat-file ${name}`);
    }
  });

  // git show は、引数の `..` をコミットの範囲と読むことがある（`a..main` は、a と main があると範囲になる）。
  test("`..` を含むパスは先読みせず、git show の結果に任せる", async () => {
    writeFileSync(path.join(root, "src", "a"), "a\n");
    writeFileSync(path.join(root, "src", "a..main"), "range\n");
    const commit = commitAll(root, "dots");
    const runner = createGitRunner(root);
    const spec = `${commit}:./src/a..main`;
    const shown = await runner.run(["show", spec]);
    assert.ok(shown.ok);
    assert.notEqual(shown.stdout, "range\n");
    const blobs = await runner.readBlobs([spec, `${commit}:./src/a`]);
    assert.deepEqual([...blobs.keys()], [`${commit}:./src/a`]);
  });

  test("時間か回数の上限に達していれば、先読みを始めない", async () => {
    writeFileSync(path.join(root, "src", "a.ts"), "a\n");
    const specs = [`${commitAll(root, "small")}:./src/a.ts`];
    assert.equal((await createGitRunner(root).readBlobs(specs)).size, 1);
    assert.equal((await createGitRunner(root, { deadlineMs: 0 }).readBlobs(specs)).size, 0);
    assert.equal((await createGitRunner(root, { maxGitCalls: 0 }).readBlobs(specs)).size, 0);
  });

  test("先読みした版も、使うときに git の起動の上限に数える", () => {
    const runner = createGitRunner(root, { maxGitCalls: 2 });
    assert.deepEqual([runner.charge(), runner.charge()], [true, true]);
    assert.equal(runner.exhausted, false);
    assert.equal(runner.charge(), false);
    assert.equal(runner.exhausted, true);
  });
});

describe("--since-bless は、版の数だけ git を起動しない", () => {
  test("履歴が長くても、版の中身はまとめて読む", async () => {
    const manifestPath = path.join(root, "traceability.yaml");
    writeFileSync(path.join(root, "src", "a.ts"), "export const a = 0;\n");
    writeFileSync(
      manifestPath,
      "version: 1\nlinks:\n  - id: l\n    label: l\n    spec: []\n    impl:\n      - path: src/a.ts\n        hash: PENDING\n    features: []\n",
    );
    await updateManifestHashes(manifestPath, root);
    commitAll(root, "bless");
    for (let index = 1; index <= 10; index += 1) {
      writeFileSync(path.join(root, "src", "a.ts"), `export const a = ${index};\n`);
      commitAll(root, `change ${index}`);
    }
    const report = await checkDrift(manifestPath, root);
    const manifest = await loadManifest(manifestPath);

    const trace = path.join(base, "trace.jsonl");
    vi.stubEnv("GIT_TRACE2_EVENT", trace);
    const runner = createGitRunner(root);
    const history = await findBlessedCommits(root, report.entries, manifest, { runner });
    const changes = await groupChangesSinceBless(runner, report.entries, history, manifest);
    vi.unstubAllEnvs();

    assert.equal(changes.commits.length, 10);
    assert.equal(changes.incomplete, false);
    assert.ok(existsSync(trace));
    const started = readFileSync(trace, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { event: string; argv?: string[] })
      .filter((event) => event.event === "start");
    const count = (name: string): number =>
      started.filter((event) => event.argv?.includes(name)).length;
    assert.equal(count("show"), 0);
    assert.ok(count("cat-file") <= 4, `cat-file: ${count("cat-file")}`);
  });
});
