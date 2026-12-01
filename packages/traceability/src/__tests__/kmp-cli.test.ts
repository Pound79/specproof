import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

test("KMP の日本語 Outline を全件数え、共有 Kotlin の変更を検出する", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "specproof-kmp-"));
  const sourceDir = "shared/src/commonMain/kotlin";
  const source = sourceDir + "/DeliveryScreen.kt";
  const feature = "features/delivery.feature";
  const run = (command: string, expectedStatus: number, ...args: string[]) => {
    const cli = fileURLToPath(new URL("../../dist/cli-" + command + ".js", import.meta.url));
    const result = spawnSync(process.execPath, [cli, "--root", root, ...args], {
      cwd: root,
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr || result.stdout).toBe(expectedStatus);
    return result.stdout;
  };
  try {
    mkdirSync(path.join(root, sourceDir), { recursive: true });
    mkdirSync(path.join(root, "features"));
    writeFileSync(path.join(root, source), 'val destination = "東京"\n');
    writeFileSync(
      path.join(root, feature),
      `# language: ja
機能: 配送
  @human
  ルール: 配送先を本人が確認する
    シナリオアウトライン: 指定した配送先を確認できる
      もし 配送先に<都市>を選ぶ
      ならば 配送先に<都市>が表示される
      例:
        | 都市 |
        | 東京 |
        | 大阪 |
    シナリオ: 未選択の配送先
      もし 配送先を選ばずに確認する
      ならば 配送先の選択を求められる
`,
    );
    writeFileSync(
      path.join(root, "specproof.config.yaml"),
      `adapter: kmp
bddRunner: cucumber-android
language: ja
strictFeatureLint: true
layout:
  featuresDir: features
  implGlobs: ["shared/src/commonMain/**/*.kt"]
  pagesDir: ${sourceDir}
  candidateSuffix: Screen.kt
`,
    );
    writeFileSync(
      path.join(root, "traceability.yaml"),
      JSON.stringify({
        version: 1,
        links: [
          {
            id: "delivery",
            label: "配送",
            spec: [],
            impl: [{ path: source, hash: "PENDING" }],
            features: [{ path: feature, hash: "PENDING" }],
          },
        ],
      }),
    );

    const stats = JSON.parse(run("stats", 0, "--strict", "--json"));
    expect(stats.totals).toMatchObject({ total: 2, cases: 3, verification: { human: 2 } });
    const list = JSON.parse(run("list", 0, "--json"));
    expect(list.registered).toMatchObject([{ id: "delivery", featureCount: 1 }]);
    run("update", 0, "--link-id", "delivery");
    expect(JSON.parse(run("check", 0, "--strict", "--json"))).toMatchObject({ clean: true });
    writeFileSync(path.join(root, source), 'val destination = "大阪"\n');
    expect(JSON.parse(run("check", 1, "--strict", "--json")).entries).toMatchObject([
      { linkId: "delivery", side: "impl", path: source, status: "changed" },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
