// ケースの入力になる合成リポジトリを作る。
// 土台（fixtures/<name>）→ ケースの base の重ね → traceability CLI の同梱 → 全リンクを bless →
// origin/main に置く → 作業ブランチでケースのコミットを積む → 未コミットの変更を置く、の順。
// 日時と作者を固定するので、同じ入力からは同じコミット id ができる。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { copyTree, skipLocalState, treeHash } from "./files.mjs";

const CLI_DIR = ".specproof-cli/node_modules";
export const FIXTURE_REMOTE = (name) => `https://example.invalid/${name}.git`;

function gitEnv(index) {
  const date = new Date(Date.UTC(2026, 3, 1, 9, 0, index)).toISOString();
  // 呼び出し元の GIT_DIR・GIT_INDEX_FILE などを引き継ぐと、git hook の中から走らせたときに
  // 本物のリポジトリへ書き込みうる。GIT_ で始まる変数は全部外してから固定の値を入れる。
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  return {
    ...inherited,
    GIT_AUTHOR_NAME: "Eval Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.com",
    GIT_COMMITTER_NAME: "Eval Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.com",
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
  };
}

// 同梱しないビルドの成果物（source map と型定義）。
const skipUnbundled = (name) => name.endsWith(".map") || name.endsWith(".d.ts");

/**
 * 土台に同梱するもの（traceability CLI のビルドの成果物・package.json・依存の yaml）の指紋。
 * 版の文字列が同じでも、手元のビルドや依存が違えば変わる。比較の条件に使う。
 */
export function cliBundleHash(repoRoot) {
  const packageDir = join(repoRoot, "packages", "traceability");
  const tree = treeHash([{ label: "dist", dir: join(packageDir, "dist") }], skipUnbundled);
  const dependency = treeHash([{ label: "yaml", dir: join(repoRoot, "node_modules", "yaml") }]);
  return createHash("sha256")
    .update(tree)
    .update("\0")
    .update(readFileSync(join(packageDir, "package.json")))
    .update("\0")
    .update(dependency)
    .digest("hex");
}

/** traceability CLI（このリポジトリのビルド）と、その実行時の依存を repo へ同梱する。 */
export function bundleTraceabilityCli(repoRoot, dest) {
  const packageDir = join(repoRoot, "packages", "traceability");
  const dist = join(packageDir, "dist");
  if (!existsSync(join(dist, "cli-check.js"))) {
    throw new Error("skill-eval: packages/traceability/dist が無い。先に npm run build を実行する");
  }
  const target = join(dest, CLI_DIR, "@pound79", "specproof-traceability");
  copyTree(dist, join(target, "dist"), skipUnbundled);
  cpSync(join(packageDir, "package.json"), join(target, "package.json"));
  const yamlDir = join(repoRoot, "node_modules", "yaml");
  if (!existsSync(join(yamlDir, "package.json"))) {
    throw new Error("skill-eval: node_modules/yaml が無い。先に npm ci を実行する");
  }
  cpSync(yamlDir, join(dest, CLI_DIR, "yaml"), { recursive: true });
}

/**
 * caseDef.setup に従って dest に git リポジトリを作る。
 * caseDir はケースのディレクトリ（重ねる木の置き場所）、fixturesDir は土台の置き場所。
 */
export function buildFixtureRepo({ repoRoot, fixturesDir, caseDir, caseDef, dest }) {
  mkdirSync(dest, { recursive: true });
  const git = (args, index = 0) =>
    execFileSync("git", args, { cwd: dest, env: gitEnv(index), stdio: ["ignore", "pipe", "pipe"] })
      .toString()
      .trim();
  const update = () =>
    execFileSync(process.execPath, [join(dest, CLI_DIR, "@pound79/specproof-traceability/dist/cli-update.js")], {
      cwd: dest,
      stdio: ["ignore", "pipe", "pipe"],
    });

  // 評価基準の指紋（suiteHash）が見ない手元の状態は、作業場所にも写さない。
  copyTree(join(fixturesDir, caseDef.fixture), dest, skipLocalState);
  for (const overlay of caseDef.setup.base ?? []) copyTree(join(caseDir, overlay), dest, skipLocalState);
  bundleTraceabilityCli(repoRoot, dest);

  let index = 0;
  git(["init", "--quiet", "--initial-branch=main"]);
  git(["add", "--all"]);
  git(["commit", "--quiet", "--no-verify", "-m", "chore: 初期状態"], index++);
  update();
  git(["add", "--all"]);
  git(["commit", "--quiet", "--no-verify", "-m", "chore(bdd): traceability を bless"], index++);
  git(["remote", "add", "origin", FIXTURE_REMOTE(caseDef.fixture)]);
  git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
  git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
  git(["switch", "--quiet", "-c", caseDef.setup.branch ?? "work"]);

  for (const commit of caseDef.setup.commits ?? []) {
    copyTree(join(caseDir, commit.overlay), dest, skipLocalState);
    git(["add", "--all"]);
    git(["commit", "--quiet", "--no-verify", "-m", commit.subject], index++);
  }
  for (const overlay of caseDef.setup.worktree ?? []) copyTree(join(caseDir, overlay), dest, skipLocalState);
  return { head: git(["rev-parse", "HEAD"]), originMain: git(["rev-parse", "refs/remotes/origin/main"]) };
}
