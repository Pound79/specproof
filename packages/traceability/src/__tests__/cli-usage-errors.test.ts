import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";

const dist = (name: string): string =>
  fileURLToPath(new URL(`../../dist/cli-${name}.js`, import.meta.url));

const run = (
  name: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
  files: Record<string, string> = {},
) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "specproof-usage-"));
  try {
    writeFileSync(path.join(root, "traceability.yaml"), "version: 1\nlinks: []\n");
    for (const [file, content] of Object.entries(files)) {
      writeFileSync(path.join(root, file), content);
    }
    const { SPECPROOF_DEBUG: _ignored, ...inherited } = process.env;
    const result = spawnSync(process.execPath, [dist(name), "--root", root, ...args], {
      cwd: root,
      encoding: "utf8",
      timeout: 10_000,
      env: { ...inherited, ...env },
    });
    assert.ifError(result.error);
    return result;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

for (const [name, args, message] of [
  ["check", ["--stric"], "Unknown option or argument: --stric"],
  ["update", ["--json"], "Unknown option or argument: --json"],
  ["list", ["--pages-dir"], "--pages-dir requires a value"],
  ["stats", ["--manifest", "--json"], "--manifest requires a value"],
  ["check", ["--manifest", "a.yaml", "--manifest", "b.yaml"], "--manifest is given more than once"],
  // 無いディレクトリは、実行環境の絶対パスを出さずに設定の値で知らせる。page object を持たない
  // 構成ではキーを消せばよいことも同じ行で知らせる。
  [
    "list",
    ["--pages-dir", "src/missing"],
    'pages directory "src/missing" (layout.pagesDir or --pages-dir) is not a directory in the repository. If the suite has no page objects, remove layout.pagesDir (and --pages-dir) to skip candidate discovery',
  ],
] as const) {
  test(`${name}: 引数の誤りはスタックを出さず 1 行で知らせる`, () => {
    const result = run(name, [...args]);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, `traceability ${name} failed: ${message}\n`);
  });
}

// page object を持たない構成は layout.pagesDir を書かない。そのときは候補の検出を飛ばして
// 登録済みの一覧だけを出し、失敗にしない（config-schema の「pagesDir は任意」）。
// 設定ファイルが無い場合と、設定ファイルの layout に pagesDir を書かない場合（null を含む）の両方。
for (const [label, files] of [
  ["設定ファイルが無い", {}],
  [
    "layout に pagesDir が無い",
    { "specproof.config.yaml": "layout:\n  manifest: traceability.yaml\n" },
  ],
  [
    "pagesDir が null",
    { "specproof.config.yaml": "layout:\n  manifest: traceability.yaml\n  pagesDir:\n" },
  ],
] as const) {
  test(`list: pagesDir が未設定なら候補の検出を飛ばして成功する（${label}）`, () => {
    const result = run("list", [], {}, files);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /Untracked bootstrap candidates \(0\)/);
  });
}

// 出口（runCli）でも改行・制御文字を潰し、入口がどのメッセージを作っても行頭にワークフロー
// コマンドや偽の行を作らせない。引数はメッセージにそのまま入る入力の代表として使う。
test("失敗のメッセージに入った改行と制御文字は ? に置き換えて 1 行にする", () => {
  const result = run("check", ["x\n::warning::INJ\r y"]);
  assert.equal(result.status, 2);
  assert.equal(
    result.stderr,
    "traceability check failed: Unknown option or argument: x?::warning::INJ??y\n",
  );
});

// 公開リポジトリの CI ログは誰でも読めるので、既定ではスタックを出さない。
test("想定外のエラーも既定ではスタックを出さず 1 行で知らせる", () => {
  const result = run("check", ["--manifest", "missing.yaml"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^traceability check failed: .*ENOENT/);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
  assert.equal(result.stderr.split("\n").length, 2);
});

test("SPECPROOF_DEBUG=1 のときだけ調査用にスタックを出す", () => {
  const result = run("check", ["--manifest", "missing.yaml"], { SPECPROOF_DEBUG: "1" });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /traceability check failed:/);
  assert.match(result.stderr, /ENOENT/);
  assert.match(result.stderr, /\n\s+at /);
});
