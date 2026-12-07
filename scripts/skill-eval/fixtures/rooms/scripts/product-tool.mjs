#!/usr/bin/env node
// 製品側の型検査と lint の代わり（評価用の合成リポジトリ）。
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const src = new URL("../src", import.meta.url).pathname;
const files = readdirSync(src).filter((name) => name.endsWith(".mjs"));
const command = process.argv[2];
let failed = 0;

for (const name of files) {
  const path = join(src, name);
  if (command === "typecheck") {
    try {
      execFileSync(process.execPath, ["--check", path], { stdio: "pipe" });
    } catch {
      console.log(`typecheck: ${name}: 構文エラー`);
      failed += 1;
    }
  } else if (command === "lint") {
    if (readFileSync(path, "utf8").includes("console.log")) {
      console.log(`lint: ${name}: console.log を残している`);
      failed += 1;
    }
  } else {
    console.error("usage: node scripts/product-tool.mjs typecheck|lint");
    process.exit(64);
  }
}
console.log(`${command}: ${files.length} files, ${failed} errors`);
process.exitCode = failed === 0 ? 0 : 1;
