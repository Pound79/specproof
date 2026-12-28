import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { parse } from "yaml";
import { includeInBundle } from "../cli/scripts/prepack-lib.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
let temp;
let tarball;
let yamlTarball;
let scaffolder;
let sharedDistBefore;
const sharedDist = path.join(repo, "cli/dist/index.js");
const run = (command, args, cwd, env = process.env) => {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", timeout: 120_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${command}: ${result.stderr}\n${result.stdout}`);
  return result.stdout;
};
const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
const offline = (cache) => ({
  ...process.env,
  npm_config_cache: cache,
  npm_config_offline: "true",
  npm_config_audit: "false",
  npm_config_fund: "false",
  npm_config_ignore_scripts: "true",
});

// cli の pack は prepare で dist を作り直し、prepack で templates と skills を写す。スクリプト試験は並列に走り、
// 他の試験が cli/dist を起動するので、共有のツリーではなく写しの中で pack する。
const CLI_GENERATED = new Set(["node_modules", "dist", "templates", "skills", "coverage"]);
const copyCliWorkspace = (dest) => {
  mkdirSync(dest);
  for (const file of ["package.json", "package-lock.json"]) cpSync(path.join(repo, file), path.join(dest, file));
  const cliRoot = path.join(repo, "cli");
  cpSync(cliRoot, path.join(dest, "cli"), {
    recursive: true,
    filter: (src) => !CLI_GENERATED.has(path.relative(cliRoot, src)) && includeInBundle(src),
  });
  for (const dir of ["templates", "plugins/specproof/skills"]) {
    cpSync(path.join(repo, dir), path.join(dest, dir), { recursive: true, filter: includeInBundle });
  }
  symlinkSync(path.join(repo, "node_modules"), path.join(dest, "node_modules"), "dir");
  return dest;
};

before(() => {
  sharedDistBefore = statSync(sharedDist).mtimeMs;
  temp = mkdtempSync(path.join(os.tmpdir(), "specproof-packed-consumer-"));
  const env = offline(path.join(temp, "pack-cache"));
  const pack = (args) => {
    const packed = JSON.parse(run("npm", ["pack", ...args, "--json", "--ignore-scripts", "--pack-destination", temp], repo, env));
    return path.join(temp, packed[0].filename);
  };
  tarball = pack(["--workspace", "@pound79/specproof-traceability"]);
  // npm ci は tarball だけをキャッシュし、範囲解決用 metadata を残さない場合がある。
  // 実際に lock から導入済みの runtime 依存も pack し、外部キャッシュに依存させない。
  const engine = JSON.parse(readFileSync(path.join(repo, "packages/traceability/package.json"), "utf8"));
  assert.deepEqual(Object.keys(engine.dependencies), ["yaml"]);
  const installed = JSON.parse(readFileSync(path.join(repo, "node_modules/yaml/package.json"), "utf8"));
  const lock = JSON.parse(readFileSync(path.join(repo, "package-lock.json"), "utf8"));
  assert.equal(installed.version, lock.packages["node_modules/yaml"].version);
  assert.deepEqual(Object.keys(installed.dependencies ?? {}), []);
  yamlTarball = pack([path.join(repo, "node_modules/yaml")]);
  const workspace = copyCliWorkspace(path.join(temp, "workspace"));
  // 利用者と同じ prepack を通し、ソースツリーを参照できない配置から init する。
  const cliPack = JSON.parse(run("npm", [
    "pack", "--workspace", "@pound79/specproof", "--json", "--pack-destination", temp,
  ], workspace, { ...env, npm_config_ignore_scripts: "false" }));
  const installDir = path.join(temp, "tooling");
  mkdirSync(installDir);
  run("npm", ["install", "--no-save", "--prefix", installDir,
    yamlTarball, path.join(temp, cliPack[0].filename)], temp, env);
  scaffolder = path.join(installDir, "node_modules/@pound79/specproof/dist/index.js");
});
test("cli の pack は、並行する他の試験が起動する共有の cli/dist を作り直さない", () => {
  assert.equal(statSync(sharedDist).mtimeMs, sharedDistBefore);
});

after(() => { if (temp) rmSync(temp, { recursive: true, force: true }); });

for (const [adapter, defaultDir] of [["playwright", "packages/e2e"], ["flutter", "bdd_tests"], ["kmp", "kmp-e2e"]]) {
  for (const [index, dir] of [".", defaultDir, "custom-bdd"].entries()) {
    test(`${adapter}/${dir}: 生成した全 traceability コマンドが未公開 tarball で動く`, { timeout: 180_000 }, () => {
      const consumer = path.join(temp, `${adapter}-${index}`);
      mkdirSync(consumer);
      run(process.execPath, [scaffolder, "init", "--adapter", adapter, "--dir", dir], consumer);
      const config = parse(readFileSync(path.join(consumer, "specproof.config.yaml"), "utf8"));
      if (adapter === "kmp") {
        const wrapper = "gradle/wrapper/gradle-wrapper.jar";
        assert.deepEqual(readFileSync(path.join(consumer, dir, wrapper)), readFileSync(path.join(repo, "templates/kmp", wrapper)));
        // 端末の代わりに引数を記録し、どの配置でも設定を読む場所が呼び出し元に固定されることを確かめる。
        writeFileSync(path.join(consumer, dir, "gradlew"), 'printf "%s\\n" "$PWD" "$@"\n');
        const args = run("sh", ["-c", config.commands.smoke], consumer).trimEnd().split("\n");
        assert.equal(realpathSync(args[0]), realpathSync(path.join(consumer, dir)));
        assert.equal(args[1], ":androidApp:connectedDebugAndroidTest");
        assert.equal(args.length, 3);
        assert.ok(args[2].startsWith("-PspecproofSmoke="));
        assert.equal(realpathSync(args[2].slice("-PspecproofSmoke=".length)), realpathSync(consumer));
      }
      const version = JSON.parse(readFileSync(path.join(repo, "packages/traceability/package.json"), "utf8")).version;
      const expectedPin = `@pound79/specproof-traceability@${version}`;
      // 各配置で新しい空キャッシュを使い、他のテストの npm install に依存させない。
      const env = offline(path.join(temp, `cache-${adapter}-${index}`));
      for (const key of ["traceabilityCheck", "traceabilityList", "traceabilityStats", "traceabilityUpdate"]) {
        assert.ok(config.commands[key].includes(expectedPin), key);
        // engine と lock 済み runtime 依存の package spec だけを実 tarball に置換する。
        // CLI 名・引数・cwd は生成コマンドのまま。registry への通信は禁止する。
        const command = config.commands[key].replace(expectedPin, `${quote(yamlTarball)} -p ${quote(tarball)}`);
        if (adapter === "kmp" && (key === "traceabilityCheck" || key === "traceabilityStats")) {
          const report = JSON.parse(run("bash", ["-c", command + " --strict --json"], consumer, env));
          if (key === "traceabilityCheck") {
            assert.equal(report.clean, true);
          } else {
            assert.equal(report.totals.total, 1);
            assert.equal(report.totals.cases, 1);
          }
        } else {
          run("bash", ["-c", command], consumer, env);
        }
      }
    });
  }
}
