import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import {
  runInit,
  buildNextSteps,
  resolveAutoAdapter,
  scaffoldTemplate,
  pickTemplatesRoot,
} from "../init.js";

describe("runInit", () => {
  let originalCwd: string;
  let root: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    root = await mkdtemp(path.join(tmpdir(), "specproof-init-"));
    await mkdir(path.join(root, "repo"));
    process.chdir(path.join(root, "repo"));
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await rm(root, { recursive: true, force: true });
  });

  it("共有モジュールで適用した KMP を見つけ、指定した配置先にガイドと追跡リンクを揃える", async () => {
    await mkdir("gradle");
    await mkdir("shared");
    await writeFile("settings.gradle.kts", 'rootProject.name = "sample"\ninclude(":shared")\n');
    await writeFile(
      "gradle/libs.versions.toml",
      '[versions]\nkotlin = "2.2.0"\n[plugins]\nmobile-core = { id = "org.jetbrains.kotlin.multiplatform", version.ref = "kotlin" }\n',
    );
    await writeFile(
      "build.gradle.kts",
      "plugins {\n  alias(libs.plugins.mobile.core)\n    .apply(false)\n}\n",
    );
    await writeFile("shared/build.gradle.kts", "plugins { alias(libs.plugins.mobile.core) }");
    const dir = "mobile tests";
    await runInit({ adapter: "auto", dir });

    const config = parse(await readFile("specproof.config.yaml", "utf8"));
    expect(config.adapter).toBe("kmp");
    expect(config.layout.e2eRoot).toBe(dir);
    expect(config.examples.specDoc).toBe(`${dir}/docs/counter.md`);
    expect(config.conventions.agentsDoc).toBe(`${dir}/README.md`);
    expect(config.commands.smoke).toBe(
      `cd -- './${dir}' && sh gradlew :androidApp:connectedDebugAndroidTest -PspecproofSmoke="$OLDPWD"`,
    );
    const manifest = parse(await readFile(config.layout.manifest, "utf8"));
    const counter = manifest.links.find((link: { id: string }) => link.id === "counter");
    expect(counter).toBeDefined();
    for (const side of ["spec", "impl", "features"]) {
      const references = counter[side];
      expect(references.length).toBeGreaterThan(0);
      for (const ref of references) {
        expect(ref.path.startsWith(`${dir}/`)).toBe(true);
        expect(existsSync(ref.path)).toBe(true);
      }
    }
  });

  it.each([false, true])("既存の .yml に force=%s を適用し .yaml を追加しない", async (force) => {
    const oldConfig = "strictFeatureLint: true\n";
    await writeFile("specproof.config.yml", oldConfig);
    await runInit({ adapter: "flutter", force });
    expect(existsSync("specproof.config.yaml")).toBe(false);
    const content = await readFile("specproof.config.yml", "utf8");
    if (force) expect(content).toContain("adapter: flutter");
    else expect(content).toBe(oldConfig);
  });

  it.each(["specproof.config.yaml", "specproof.config.yml"])(
    "設定名 %s がディレクトリなら force の有無によらず足場を作る前に止める",
    async (name) => {
      await mkdir(name);
      for (const force of [false, true]) {
        await expect(runInit({ adapter: "flutter", force })).rejects.toThrow(
          `${name} must be a regular file`,
        );
        expect(await readdir(".")).toEqual([name]);
      }
    },
  );

  it("リンク切れの .yml があるときは足場を作る前に止める", async () => {
    await symlink("missing", "specproof.config.yml");
    await expect(runInit({ adapter: "flutter" })).rejects.toThrow(/symbolic link/i);
    expect(await readdir(".")).toEqual(["specproof.config.yml"]);
  });

  it(".yaml と .yml が両方あるとき force でも .yaml だけを上書きし .yml は変えない", async () => {
    const oldYaml = "strictFeatureLint: true\n";
    const oldYml = Buffer.from("# 残す設定\r\nstrictFeatureLint: false\n", "utf8");
    await writeFile("specproof.config.yaml", oldYaml);
    await writeFile("specproof.config.yml", oldYml);
    await runInit({ adapter: "flutter", force: true });
    expect(await readFile("specproof.config.yaml", "utf8")).toContain("adapter: flutter");
    expect((await readFile("specproof.config.yml")).equals(oldYml)).toBe(true);
  });

  it("rejects target directories outside the current repo", async () => {
    await expect(runInit({ adapter: "playwright", dir: "../outside" })).rejects.toThrow(
      /--dir must stay within the current repo/,
    );
  });

  it("rejects absolute target directories outside the current repo", async () => {
    await expect(
      runInit({ adapter: "playwright", dir: path.join(root, "outside") }),
    ).rejects.toThrow(/--dir must stay within the current repo/);
  });

  it("rejects a target directory that escapes through a repository symlink", async () => {
    const repo = path.join(root, "repo");
    const outside = path.join(root, "outside");
    await mkdir(path.join(repo, "packages"), { recursive: true });
    await mkdir(outside);
    await symlink(outside, path.join(repo, "packages", "e2e"));

    await expect(runInit({ adapter: "playwright" })).rejects.toThrow(/symbolic link|symlink/i);
    expect(await readdir(outside)).toEqual([]);
  });

  it.each([
    [
      "playwright",
      "packages/e2e",
      ["playwright/.auth", "test-results", "playwright-report", ".env.*", ".npmrc"],
    ],
    ["flutter", "bdd_tests", [".env.*", ".npmrc"]],
    ["kmp", "kmp-e2e", ["local.properties", "*.jks", "*.keystore", ".env.*", ".npmrc"]],
  ])(
    "%s: 既存の .gitignore に足りない機密の除外を警告し、ファイルは変えない",
    async (adapter, dir, missing) => {
      const gitignore = path.join(root, "repo", dir, ".gitignore");
      await mkdir(path.dirname(gitignore), { recursive: true });
      await writeFile(gitignore, "node_modules\n.env\n");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        await runInit({ adapter, agent: "claude" });
        const warned = warn.mock.calls.map((call) => call.join(" ")).join("\n");
        expect(warned).toContain(`${path.join(dir, ".gitignore")} was left unchanged`);
        for (const entry of missing) expect(warned).toContain(`  - ${entry}\n`);
        expect(warned).not.toContain("  - .env\n");
        expect(await readFile(gitignore, "utf-8")).toBe("node_modules\n.env\n");
      } finally {
        warn.mockRestore();
        log.mockRestore();
      }
    },
  );
});

describe("buildNextSteps", () => {
  it("shows only Claude Code steps for 'claude'", () => {
    const output = buildNextSteps("claude");
    expect(output).toContain("/plugin marketplace add Pound79/specproof");
    expect(output).not.toContain("npx @pound79/specproof setup-agent codex");
  });

  it("shows only Codex steps for 'codex'", () => {
    const output = buildNextSteps("codex");
    expect(output).toContain("npx @pound79/specproof setup-agent codex");
    expect(output).not.toContain("/plugin marketplace add");
  });

  it("shows both agent steps for 'all'", () => {
    const output = buildNextSteps("all");
    expect(output).toContain("/plugin marketplace add Pound79/specproof");
    expect(output).toContain("npx @pound79/specproof setup-agent codex");
  });
});

describe("resolveAutoAdapter", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "specproof-auto-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("カタログの別名は実際の ID を照合し、コメントや文字列中の宣言を除く", async () => {
    await mkdir(path.join(root, "gradle"));
    const file = path.join(root, "gradle/libs.versions.toml");
    const script = [
      '/* plugins { kotlin("multiplatform") } */',
      "plugins { alias(libs.plugins.kotlin.multiplatform) }",
      'val example = """',
      'plugins { id("org.jetbrains.kotlin.multiplatform") }',
      '"""',
    ].join("\n");
    await writeFile(path.join(root, "build.gradle.kts"), script);
    await writeFile(file, '[plugins]\nkotlin-multiplatform = "org.jetbrains.kotlin.jvm:2.2.0"\n');
    await expect(resolveAutoAdapter(root)).rejects.toThrow(/Could not detect/);
    await writeFile(
      file,
      '[plugins]\nkotlin-multiplatform = "org.jetbrains.kotlin.multiplatform:2.2.0"\n',
    );
    await expect(resolveAutoAdapter(root)).resolves.toEqual({ adapter: "kmp", dir: "kmp-e2e" });
  });

  it("auto-picks a lone medium-confidence candidate instead of erroring", async () => {
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({
        name: "app",
        dependencies: { react: "^18.2.0", "react-dom": "^18.2.0" },
      }),
    );

    const result = await resolveAutoAdapter(root);

    expect(result).toEqual({ adapter: "playwright", dir: "e2e" });
  });

  it("still throws Ambiguous when multiple candidates compete", async () => {
    await writeFile(
      path.join(root, "pubspec.yaml"),
      "name: app\nenvironment:\n  sdk: '>=3.0.0 <4.0.0'\ndependencies:\n  flutter:\n    sdk: flutter\n",
    );
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({
        name: "app",
        devDependencies: { "@playwright/test": "^1.60.0" },
      }),
    );

    await expect(resolveAutoAdapter(root)).rejects.toThrow(/Ambiguous detection/);
  });

  it("still throws Ambiguous for a low-confidence-only candidate", async () => {
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ name: "app", dependencies: { express: "^4.18.0" } }),
    );

    await expect(resolveAutoAdapter(root)).rejects.toThrow(/Ambiguous detection/);
  });
});

describe("pickTemplatesRoot", () => {
  let root: string;
  let bundled: string;
  let monorepo: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "specproof-tpl-root-"));
    bundled = path.join(root, "cli-templates");
    monorepo = path.join(root, "kit-templates");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("prefers the monorepo source when both candidates exist", async () => {
    await mkdir(bundled, { recursive: true });
    await mkdir(monorepo, { recursive: true });

    expect(pickTemplatesRoot(bundled, monorepo)).toBe(monorepo);
  });

  it("falls back to the bundled copy when only it exists", async () => {
    await mkdir(bundled, { recursive: true });

    expect(pickTemplatesRoot(bundled, monorepo)).toBe(bundled);
  });

  it("picks the monorepo source when only it exists", async () => {
    await mkdir(monorepo, { recursive: true });

    expect(pickTemplatesRoot(bundled, monorepo)).toBe(monorepo);
  });

  it("returns undefined when neither candidate exists", () => {
    expect(pickTemplatesRoot(bundled, monorepo)).toBeUndefined();
  });
});

describe("scaffoldTemplate", () => {
  let root: string;
  let tplDir: string;
  let repoRoot: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "specproof-scaffold-"));
    tplDir = path.join(root, "tpl");
    repoRoot = path.join(root, "repo");
    await mkdir(repoRoot, { recursive: true });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const writeTplFile = async (relPath: string, content: string) => {
    const full = path.join(tplDir, relPath);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content);
  };

  // 途中で失敗したら、この実行で書いたものを戻し、実行前の状態に揃える（新しく作ったファイルと
  // ディレクトリは消し、--force で上書きしたファイルは元の内容に戻す）。
  it("rolls back the files it wrote when a later write fails", async () => {
    await writeTplFile("a.txt", "A");
    await writeTplFile("b/c.txt", "C");
    await writeTplFile("z.txt", "Z");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(path.join(e2eDir, "z.txt"), { recursive: true }); // 書き込めない（ディレクトリ）
    await writeFile(path.join(e2eDir, "a.txt"), "old");

    expect(() =>
      scaffoldTemplate({ tplDir, repoRoot, e2eDir, templateDefaultDir: "e2e", force: true }),
    ).toThrow(/rolled back/);

    expect(await readFile(path.join(e2eDir, "a.txt"), "utf8")).toBe("old");
    expect(existsSync(path.join(e2eDir, "b/c.txt"))).toBe(false);
    expect(existsSync(path.join(e2eDir, "b"))).toBe(false);
    expect(existsSync(path.join(e2eDir, "z.txt"))).toBe(true);
  });

  it("leaves an existing file untouched when it fails before writing it", async () => {
    await writeTplFile("a.txt", "A");
    await writeTplFile("specproof.config.yaml", "- not a mapping\n");
    await writeFile(path.join(repoRoot, "specproof.config.yaml"), "layout: {}\n");
    const e2eDir = path.join(repoRoot, "e2e");

    let message = "";
    try {
      scaffoldTemplate({ tplDir, repoRoot, e2eDir, templateDefaultDir: "e2e", force: true });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/rolled back \d+ file\(s\)/);
    expect(message).not.toMatch(/Could not restore/);
    expect(message).not.toMatch(/\.\./);
    expect(await readFile(path.join(repoRoot, "specproof.config.yaml"), "utf8")).toBe(
      "layout: {}\n",
    );
    expect(existsSync(path.join(e2eDir, "a.txt"))).toBe(false);
  });

  it("restores the permissions of a file it overwrote before failing", async () => {
    await writeTplFile("a.txt", "A");
    await writeTplFile("z.txt", "Z");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(path.join(e2eDir, "z.txt"), { recursive: true });
    await writeFile(path.join(e2eDir, "a.txt"), "secret", { mode: 0o600 });
    await chmod(path.join(e2eDir, "a.txt"), 0o600);

    expect(() =>
      scaffoldTemplate({ tplDir, repoRoot, e2eDir, templateDefaultDir: "e2e", force: true }),
    ).toThrow(/rolled back/);

    expect((await stat(path.join(e2eDir, "a.txt"))).mode & 0o777).toBe(0o600);
    expect(await readFile(path.join(e2eDir, "a.txt"), "utf8")).toBe("secret");
  });

  it("rewrites specproof.config.yaml layout paths when e2eDir differs from the template default", async () => {
    await writeTplFile(
      "specproof.config.yaml",
      [
        "layout:",
        '  e2eRoot: "packages/e2e"',
        '  featuresDir: "packages/e2e/features"',
        "fixtures:",
        '  loginPage: "packages/e2e/src/pages/LoginPage.ts"',
      ].join("\n"),
    );
    await writeTplFile("features/example.feature", "Feature: example\n");

    const e2eDir = path.join(repoRoot, "e2e");
    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "packages/e2e",
      force: false,
    });

    expect(result.layoutRewritten).toBe(true);
    expect(result.written).toContain("specproof.config.yaml");
    expect(result.written).toContain(path.join("e2e", "features", "example.feature"));

    const configText = await readFile(path.join(repoRoot, "specproof.config.yaml"), "utf-8");
    expect(configText).toContain('e2eRoot: "e2e"');
    expect(configText).toContain('featuresDir: "e2e/features"');
    expect(configText).toContain('loginPage: "e2e/src/pages/LoginPage.ts"');
    expect(configText).not.toContain("packages/e2e");
  });

  it("does not rewrite specproof.config.yaml when e2eDir matches the template default", async () => {
    await writeTplFile("specproof.config.yaml", 'layout:\n  e2eRoot: "packages/e2e"\n');

    const e2eDir = path.join(repoRoot, "packages", "e2e");
    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "packages/e2e",
      force: false,
    });

    expect(result.layoutRewritten).toBe(false);
    const configText = await readFile(path.join(repoRoot, "specproof.config.yaml"), "utf-8");
    expect(configText).toContain('e2eRoot: "packages/e2e"');
  });

  it("maps github-workflows/* into <repoRoot>/.github/workflows/, not the e2e package", async () => {
    await writeTplFile("github-workflows/specproof-drift-check.yml", "name: drift-check\n");

    const e2eDir = path.join(repoRoot, "e2e");
    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: false,
    });

    const expectedRel = path.join(".github", "workflows", "specproof-drift-check.yml");
    expect(result.written).toContain(expectedRel);
    expect(
      existsSync(path.join(repoRoot, ".github", "workflows", "specproof-drift-check.yml")),
    ).toBe(true);
    expect(existsSync(path.join(e2eDir, "github-workflows"))).toBe(false);
  });

  it("never overwrites an existing CI workflow file, even with --force", async () => {
    await writeTplFile("github-workflows/specproof-drift-check.yml", "name: from-template\n");
    const existingPath = path.join(repoRoot, ".github", "workflows", "specproof-drift-check.yml");
    await mkdir(path.dirname(existingPath), { recursive: true });
    await writeFile(existingPath, "name: from-consumer\n");

    const e2eDir = path.join(repoRoot, "e2e");
    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: true,
    });

    const expectedRel = path.join(".github", "workflows", "specproof-drift-check.yml");
    expect(result.skippedWorkflows).toContain(expectedRel);
    expect(result.written).not.toContain(expectedRel);
    const content = await readFile(existingPath, "utf-8");
    expect(content).toBe("name: from-consumer\n");
  });

  it("skips existing non-workflow files unless --force is set", async () => {
    await writeTplFile("steps/example.steps.ts", "// template version\n");
    const e2eDir = path.join(repoRoot, "e2e");
    const existingPath = path.join(e2eDir, "steps", "example.steps.ts");
    await mkdir(path.dirname(existingPath), { recursive: true });
    await writeFile(existingPath, "// consumer version\n");

    const skipResult = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: false,
    });
    expect(skipResult.skipped).toContain(path.join("e2e", "steps", "example.steps.ts"));
    expect(await readFile(existingPath, "utf-8")).toBe("// consumer version\n");

    const forceResult = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: true,
    });
    expect(forceResult.written).toContain(path.join("e2e", "steps", "example.steps.ts"));
    expect(await readFile(existingPath, "utf-8")).toBe("// template version\n");
  });

  it("restores dotless template dotfiles (gitignore, env.example) to their real names", async () => {
    // Templates ship these without the leading dot; scaffold must restore it so
    // the consumer ends up with .gitignore / .env.example.
    await writeTplFile("gitignore", "node_modules\n");
    await writeTplFile("env.example", "# E2E_BASE_URL=http://localhost:5173\n");

    const e2eDir = path.join(repoRoot, "e2e");
    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: false,
    });

    expect(result.written).toContain(path.join("e2e", ".gitignore"));
    expect(result.written).toContain(path.join("e2e", ".env.example"));
    expect(result.written).not.toContain(path.join("e2e", "env.example"));
    expect(existsSync(path.join(e2eDir, ".env.example"))).toBe(true);
    expect(existsSync(path.join(e2eDir, "env.example"))).toBe(false);
    expect(await readFile(path.join(e2eDir, ".env.example"), "utf-8")).toBe(
      "# E2E_BASE_URL=http://localhost:5173\n",
    );
  });

  it("既存の .gitignore に足りない機密の除外を返し、利用者のファイルは変えない", async () => {
    await writeTplFile(
      "gitignore",
      "node_modules\nplaywright/.auth\ntest-results\nplaywright-report\n.env\n.env.*\n!.env.example\n.npmrc\n",
    );
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(e2eDir, { recursive: true });
    await writeFile(path.join(e2eDir, ".gitignore"), "node_modules\n/test-results/\n.env\n");

    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: false,
    });

    expect(result.skipped).toContain(path.join("e2e", ".gitignore"));
    expect(result.gitignoreGap).toEqual({
      file: path.join("e2e", ".gitignore"),
      missing: ["playwright/.auth", "playwright-report", ".env.*", ".npmrc"],
    });
    expect(await readFile(path.join(e2eDir, ".gitignore"), "utf-8")).toBe(
      "node_modules\n/test-results/\n.env\n",
    );
  });

  it("既存の .gitignore が機密の除外をすべて持てば何も返さない", async () => {
    await writeTplFile("gitignore", "build/\n.env\n.env.*\n!.env.example\n.npmrc\n");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(e2eDir, { recursive: true });
    await writeFile(
      path.join(e2eDir, ".gitignore"),
      "# secrets\n/.env \n.env.*\r\n.npmrc/\n.npmrc\n",
    );

    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: false,
    });

    expect(result.skipped).toContain(path.join("e2e", ".gitignore"));
    expect(result.gitignoreGap).toBeUndefined();
  });

  it.each([
    ["ディレクトリだけに効く .env/", ".env/\n.npmrc\ntest-results\n", [".env"]],
    ["先頭に空白がある行（git では空白も模様の一部）", " .env\n.npmrc\ntest-results\n", [".env"]],
    ["後の行の否定で除外が外れた .env", ".env\n.npmrc\n!.env\ntest-results\n", [".env"]],
    ["否定の後でまた除外した .env", "!.env\n.env\n.npmrc\ntest-results\n", []],
    ["末尾の / はディレクトリの項目なら同じとみなす", ".env\n.npmrc\ntest-results/\n", []],
    ["末尾の空白は無視する", ".env  \n.npmrc\ntest-results\n", []],
  ])("既存の .gitignore を git に近い規則で比べる: %s", async (_label, existing, missing) => {
    await writeTplFile("gitignore", ".env\n.npmrc\ntest-results\n");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(e2eDir, { recursive: true });
    await writeFile(path.join(e2eDir, ".gitignore"), existing);

    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: false,
    });

    expect(result.gitignoreGap?.missing ?? []).toEqual(missing);
  });

  it("否定や雛形に無い機密の行は、足りない項目に数えない", async () => {
    // 雛形の gitignore に無い機密の行（ここでは playwright/.auth など）は求めない。
    await writeTplFile("gitignore", ".env\n!.env.example\n");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(e2eDir, { recursive: true });
    await writeFile(path.join(e2eDir, ".gitignore"), "!.env\n");

    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: false,
    });

    expect(result.gitignoreGap).toEqual({
      file: path.join("e2e", ".gitignore"),
      missing: [".env"],
    });
  });

  it("既存の .gitignore が通常のファイルでなければ読まず、機密の除外はすべて足りないとみなす", async () => {
    await writeTplFile("gitignore", ".env\n.npmrc\n");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(path.join(e2eDir, ".gitignore"), { recursive: true });

    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: false,
    });

    expect(result.gitignoreGap).toEqual({
      file: path.join("e2e", ".gitignore"),
      missing: [".env", ".npmrc"],
    });
  });

  it("既存の .gitignore が大きすぎても init を止めず、機密の除外はすべて足りないとみなす", async () => {
    await writeTplFile("gitignore", ".env\n.npmrc\n");
    await writeTplFile("steps/example.steps.ts", "// template\n");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(e2eDir, { recursive: true });
    await writeFile(path.join(e2eDir, ".gitignore"), `.env\n.npmrc\n${"#".repeat(1024 * 1024)}\n`);

    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: false,
    });

    expect(result.written).toContain(path.join("e2e", "steps", "example.steps.ts"));
    expect(result.gitignoreGap).toEqual({
      file: path.join("e2e", ".gitignore"),
      missing: [".env", ".npmrc"],
    });
  });

  it("既存の .gitignore が読めなくても init を止めない", async () => {
    await writeTplFile("gitignore", ".env\n");
    await writeTplFile("steps/example.steps.ts", "// template\n");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(e2eDir, { recursive: true });
    const gitignore = path.join(e2eDir, ".gitignore");
    await writeFile(gitignore, ".env\n");
    await chmod(gitignore, 0o000);
    try {
      const result = scaffoldTemplate({
        tplDir,
        repoRoot,
        e2eDir,
        templateDefaultDir: "e2e",
        force: false,
      });
      expect(result.written).toContain(path.join("e2e", "steps", "example.steps.ts"));
      expect(result.gitignoreGap?.file).toBe(path.join("e2e", ".gitignore"));
    } finally {
      await chmod(gitignore, 0o644);
    }
  });

  it("--force で .gitignore を上書きしたときは何も返さない", async () => {
    await writeTplFile("gitignore", ".env\n");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(e2eDir, { recursive: true });
    await writeFile(path.join(e2eDir, ".gitignore"), "node_modules\n");

    const result = scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: "e2e",
      force: true,
    });

    expect(result.written).toContain(path.join("e2e", ".gitignore"));
    expect(result.gitignoreGap).toBeUndefined();
  });

  it("rejects a nested destination symlink before writing outside the repo", async () => {
    await writeTplFile("steps/example.steps.ts", "// template\n");
    const outside = path.join(root, "outside");
    const e2eDir = path.join(repoRoot, "e2e");
    await mkdir(e2eDir, { recursive: true });
    await mkdir(outside);
    await symlink(outside, path.join(e2eDir, "steps"));

    expect(() =>
      scaffoldTemplate({
        tplDir,
        repoRoot,
        e2eDir,
        templateDefaultDir: "e2e",
        force: false,
      }),
    ).toThrow(/symbolic link|symlink/i);
    expect(await readdir(outside)).toEqual([]);
  });

  it("rejects a symlinked workflow destination before writing outside the repo", async () => {
    await writeTplFile("github-workflows/specproof-drift-check.yml", "name: drift\n");
    const outside = path.join(root, "outside");
    await mkdir(outside);
    await symlink(outside, path.join(repoRoot, ".github"));

    expect(() =>
      scaffoldTemplate({
        tplDir,
        repoRoot,
        e2eDir: path.join(repoRoot, "e2e"),
        templateDefaultDir: "e2e",
        force: false,
      }),
    ).toThrow(/symbolic link|symlink/i);
    expect(await readdir(outside)).toEqual([]);
  });

  it("rejects symlinks in the template source tree", async () => {
    const outsideFile = path.join(root, "outside.ts");
    await mkdir(tplDir, { recursive: true });
    await writeFile(outsideFile, "// outside\n");
    await symlink(outsideFile, path.join(tplDir, "escape.ts"));

    expect(() =>
      scaffoldTemplate({
        tplDir,
        repoRoot,
        e2eDir: path.join(repoRoot, "e2e"),
        templateDefaultDir: "e2e",
        force: false,
      }),
    ).toThrow(/symbolic link|symlink/i);
    expect(existsSync(path.join(repoRoot, "e2e"))).toBe(false);
  });
});
