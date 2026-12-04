import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "vitest";
import { globBaseDir, compileGlob } from "../glob.js";
import { assertGlobLimits, findImplCandidates } from "../impl-audit.js";

test("未サポートの ? は regex 演算子ではなくリテラルとして一致する", () => {
  const re = compileGlob("src/file?.ts");
  assert.equal(re.test("src/file?.ts"), true);
  assert.equal(re.test("src/fil.ts"), false);
  assert.equal(re.test("src/file.ts"), false);
});

test("ワイルドカードのない pattern は親ディレクトリから探索する", () => {
  assert.equal(globBaseDir("src/main.ts"), "src");
  assert.equal(globBaseDir("main.ts"), ".");
});

test("./ で始まる glob も repo 相対パスに一致する", () => {
  assert.equal(compileGlob("././src/**/*.ts").test("src/main.ts"), true);
});

for (const patterns of [["src/main.ts"], ["./src/**/*.ts"], ["./src/main.ts", "src/**/*.ts"]]) {
  test(`実ファイル探索: ${patterns.join(", ")}`, async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "glob-regression-"));
    try {
      await mkdir(path.join(root, "src"));
      await writeFile(path.join(root, "src/main.ts"), "export {};\n");
      assert.deepEqual(await findImplCandidates(root, patterns), ["src/main.ts"]);
      await assert.rejects(
        findImplCandidates(root, ["../outside/**/*.ts"]),
        /layout\.implGlobs: pattern "\.\.\/outside\/\*\*\/\*\.ts" has a \. or \.\. path segment/,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

// 正規化されていない書き方は 1 件も一致しない。黙って監査を無効にせず、設定の誤りとして止める。
for (const pattern of [
  "src//a.ts",
  "src/",
  "src/**/",
  "/src/**/*.ts",
  "src/./a.ts",
  "src/app/../a.ts",
  "../x/**",
  "src\\**\\*.ts",
  " src/**/*.ts",
  "src/**/*.ts ",
  "",
]) {
  test(`一致しえない形の glob を拒否する: ${JSON.stringify(pattern)}`, () => {
    for (const key of ["layout.implGlobs", "layout.implExcludeGlobs"]) {
      assert.throws(
        () => assertGlobLimits(["src/**/*.ts", pattern], key),
        (error: Error) => {
          assert.ok(error.message.startsWith(`${key}: `), error.message);
          return true;
        },
      );
    }
  });
}

test("文書にある書き方（リテラル・先頭の ./・* と **・リテラル扱いの記号）は受け付ける", () => {
  assertGlobLimits([
    ...["src/main.ts", "./src/**/*.ts", "././a.ts", "**", "**/*.feature", "src/**"],
    ...["src/file?.ts", "src/{a,b}.ts", "src/[ab].ts", "!src/**", "src/a b.ts", "src/.hidden/..a"],
  ]);
});

// 形の検査を通るパターンでも、base が symlink でリポジトリの外を指すなら走査しない。
test("symlink でリポジトリの外を指す base は走査しない", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "glob-regression-"));
  const outside = await mkdtemp(path.join(os.tmpdir(), "glob-regression-outside-"));
  try {
    await writeFile(path.join(outside, "secret.ts"), "export {};\n");
    await symlink(outside, path.join(root, "linked"));
    await assert.rejects(
      findImplCandidates(root, ["linked/**/*.ts"]),
      /outside the repository root/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
