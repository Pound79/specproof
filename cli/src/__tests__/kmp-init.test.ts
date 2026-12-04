import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { parse } from "yaml";

const cli = fileURLToPath(new URL("../../dist/index.js", import.meta.url));
const fixture = (run: (root: string) => void) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "specproof-kmp-"));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};
const invoke = (root: string, ...args: string[]) => {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.ifError(result.error);
  return result;
};
const write = (root: string, name: string, text: string) => {
  const file = path.join(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const candidates = (root: string) => {
  const result = invoke(root, "detect", "--json");
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).candidates.map((c: { adapter: string }) => c.adapter);
};

for (const dir of ["kmp-e2e", "quality/mobile tests", "."]) {
  test(`空のプロジェクトに KMP を初期化して編集後の再実行でも保持する (${dir})`, () =>
    fixture((root) => {
      const args = ["init", "--adapter", "kmp"];
      if (dir !== "kmp-e2e") args.push("--dir", dir);
      const result = invoke(root, ...args);
      assert.equal(result.status, 0, result.stderr);
      const configPath = path.join(root, "specproof.config.yaml");
      const config = parse(readFileSync(configPath, "utf8"));
      assert.equal(config.adapter, "kmp");
      assert.equal(config.layout.e2eRoot, dir);
      assert.ok(existsSync(path.join(root, config.layout.featuresDir, "counter.feature")));
      assert.ok(existsSync(path.join(root, dir, "gradle/wrapper/gradle-wrapper.jar")));
      const cd = dir.includes(" ") ? `cd -- './${dir}'` : dir === "." ? "cd ." : `cd ./${dir}`;
      assert.ok(
        result.stdout.includes(`${cd} && sh gradlew :androidApp:connectedDebugAndroidTest`),
      );
      assert.ok(config.commands.smoke.startsWith(`${cd} && `));
      const feature = path.join(root, config.layout.featuresDir, "counter.feature");
      writeFileSync(feature, "# 利用者の編集\n");
      writeFileSync(configPath, "# 利用者の設定\n");
      const second = invoke(root, ...args);
      assert.equal(second.status, 0, second.stderr);
      assert.equal(readFileSync(feature, "utf8"), "# 利用者の編集\n");
      assert.equal(readFileSync(configPath, "utf8"), "# 利用者の設定\n");
    }));
}
const catalog =
  '[plugins]\nmobile-core = { id = "org.jetbrains.kotlin.multiplatform", version.ref = "kotlin" }\n';

for (const [file, script] of [
  ["build.gradle.kts", 'plugins { kotlin("multiplatform") version "2.2.0" }'],
  ["shared/build.gradle", "plugins { id 'org.jetbrains.kotlin.multiplatform' }"],
  ["kmp/composeApp/build.gradle.kts", "plugins { alias(libs.plugins.mobile.core) }"],
]) {
  test(`KMP の適用を読んで detect と init auto が一致する (${file})`, () =>
    fixture((root) => {
      write(root, file, script);
      if (file.startsWith("kmp/")) write(root, "kmp/gradle/libs.versions.toml", catalog);
      assert.deepEqual(candidates(root), ["kmp"]);
      const result = invoke(root, "init", "--adapter", "auto");
      assert.equal(result.status, 0, result.stderr);
      assert.ok(existsSync(path.join(root, "kmp-e2e/settings.gradle.kts")));
    }));
}

// build.gradle は JVM の web backend の手掛かりだが、Android アプリの build.gradle でもある。
// Android 単体に合う adapter は無いので、Playwright を黙って選ばずに明示を求める。
const ANDROID_CATALOG =
  '[plugins]\nandroid-application = { id = "com.android.application", version = "8.5.0" }\n';
for (const [name, files] of [
  [
    "plugins ブロック（Groovy）",
    {
      "build.gradle": "plugins {\n  id 'com.android.application' version '8.5.0' apply false\n}\n",
      "app/build.gradle": "plugins {\n  id 'com.android.application'\n}\nandroid { }\n",
    },
  ],
  [
    "apply plugin（Groovy）",
    {
      "build.gradle":
        "buildscript { dependencies { classpath 'com.android.tools.build:gradle:8.5.0' } }\n",
      "app/build.gradle": "apply plugin: 'com.android.application'\nandroid { }\n",
    },
  ],
  ["library をルートに適用", { "build.gradle": 'plugins {\n  id "com.android.library"\n}\n' }],
  [
    "バージョンカタログの alias（kts と Groovy の混在）",
    {
      "build.gradle": "// root\n",
      "gradle/libs.versions.toml": ANDROID_CATALOG,
      "app/build.gradle.kts": "plugins {\n  alias(libs.plugins.android.application)\n}\n",
    },
  ],
] as const) {
  test(`KMP でない Android は Playwright を選ばず、adapter の明示を求める: ${name}`, () =>
    fixture((root) => {
      for (const [file, text] of Object.entries(files)) write(root, file, text);
      assert.deepEqual(candidates(root), []);
      const result = invoke(root, "init", "--adapter", "auto");
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Could not detect a supported framework/);
      assert.match(result.stderr, /Android app without Kotlin Multiplatform/);
      assert.equal(existsSync(path.join(root, "e2e")), false);
    }));
}

test("Android の plugin を適用していない Gradle は、従来どおり web backend と読む", () =>
  fixture((root) => {
    write(
      root,
      "build.gradle",
      "// id 'com.android.application'\nplugins {\n  id 'java'\n  id 'com.android.application' apply false\n}\ndef note = \"apply plugin: 'com.android.application'\"\n",
    );
    assert.deepEqual(candidates(root), ["playwright"]);
  }));

test("Android と web の両方があるリポジトリは、web の手掛かりで Playwright を選べる", () =>
  fixture((root) => {
    write(root, "build.gradle", "plugins {\n  id 'com.android.application'\n}\n");
    write(root, "package.json", JSON.stringify({ dependencies: { react: "19.0.0" } }));
    assert.deepEqual(candidates(root), ["playwright"]);
  }));

test("未使用のカタログ・コメント・JVM Gradle は KMP を選ばない", () =>
  fixture((root) => {
    write(root, "gradle/libs.versions.toml", catalog);
    write(
      root,
      "build.gradle",
      "/*\nid 'org.jetbrains.kotlin.multiplatform'\n*/\nplugins { id 'java' }",
    );
    assert.deepEqual(candidates(root), ["playwright"]);
    write(
      root,
      "app/build.gradle.kts",
      'dependencies {\n  implementation(\n    kotlin("multiplatform")\n  )\n}',
    );
    assert.deepEqual(candidates(root), ["playwright"]);
    write(root, "build.gradle.kts", "plugins { alias(libs.plugins.mobile.core) apply false }");
    assert.deepEqual(candidates(root), ["playwright"]);
  }));

test("KMP と Playwright の強い根拠が共存すると自動初期化しない", () =>
  fixture((root) => {
    write(root, "package.json", JSON.stringify({ dependencies: { "@playwright/test": "1" } }));
    write(root, "build.gradle.kts", 'plugins { id("org.jetbrains.kotlin.multiplatform") }');
    const result = invoke(root, "init", "--adapter", "auto");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Ambiguous/);
    assert.equal(existsSync(path.join(root, "specproof.config.yaml")), false);
  }));

test("検出対象の Gradle スクリプトにもサイズ上限を適用する", () =>
  fixture((root) => {
    write(root, "shared/build.gradle.kts", "");
    truncateSync(path.join(root, "shared/build.gradle.kts"), 1024 * 1024 + 1);
    const result = invoke(root, "detect");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /exceeds 1 MiB/);
  }));

test.skipIf(process.platform === "win32")("モジュールへの symlink を判定に使わない", () =>
  fixture((root) => {
    write(root, "elsewhere/build.gradle.kts", 'plugins { kotlin("multiplatform") }');
    symlinkSync(path.join(root, "elsewhere"), path.join(root, "shared"));
    assert.deepEqual(candidates(root), []);
  }),
);

test("Groovy のプラグインバージョンに補間があっても Web の候補より KMP を選ぶ", () =>
  fixture((root) => {
    write(
      root,
      "build.gradle",
      'plugins { id "org.jetbrains.kotlin.multiplatform" version "${kotlinVersion}" }',
    );
    write(root, "package.json", JSON.stringify({ dependencies: { react: "1" } }));
    const result = invoke(root, "init", "--adapter", "auto");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Auto-detected adapter: kmp/);
  }));

test("改行した .apply(false) を伴う KMP 宣言を未適用として扱う", () =>
  fixture((root) => {
    write(
      root,
      "build.gradle.kts",
      'plugins {\n  kotlin("multiplatform")\n    .version("2.2.0")\n    .apply(false)\n}',
    );
    assert.deepEqual(candidates(root), []);
  }));

// Kotlin のブロックコメントは入れ子になり、Groovy は最初の */ で閉じる。
for (const [file, script, expected] of [
  ["build.gradle.kts", '/* a /* b */ plugins { kotlin("multiplatform") } */', []],
  ["build.gradle.kts", '/* a /* b */ c */\nplugins { kotlin("multiplatform") }', ["kmp"]],
  ["build.gradle.kts", '/* a /* b */\nplugins { kotlin("multiplatform") }', []],
  ["build.gradle", "/* a /* b */\nplugins { id 'org.jetbrains.kotlin.multiplatform' }", ["kmp"]],
] as const) {
  test(`入れ子のブロックコメントを言語の規則で読む (${file}: ${JSON.stringify(script)})`, () =>
    fixture((root) => {
      write(root, file, script);
      assert.deepEqual(candidates(root), expected);
    }));
}

for (const [file, declaration, quotes] of [
  ["build.gradle.kts", "val sample", '"""'],
  ["shared/build.gradle", "def sample", "'''"],
]) {
  test(`三重引用符 ${quotes} 内のビルドスクリプト例を KMP の根拠にしない`, () =>
    fixture((root) => {
      write(
        root,
        file,
        [
          `${declaration} = ${quotes}`,
          'plugins { id("org.jetbrains.kotlin.multiplatform") }',
          quotes,
        ].join("\n"),
      );
      assert.deepEqual(candidates(root), []);
    }));
}
