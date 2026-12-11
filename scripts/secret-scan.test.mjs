import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

// gitleaks は action を使わず、リリースのバイナリを版と SHA-256 で固定して実行する。
// Dependabot はこの固定を更新しないので、形が崩れたら気付けるようにここで検査する。
//
// 照合するのはコマンドの文字列だけでなく、それが動く文脈（shell・defaults・env・
// working-directory・手順の並び）も含めたジョブ全体。部分一致や行の存在だけを見ると、
// `|| true`、`shell: true {0}`、`env: RUNNER_TEMP` の差し替え、手順や行の追加で、
// テストを通したまま検査を止められるため。PR は自分の workflow とこのテストを両方
// 書き換えられるので、これはレビューで見落とされる弱体化への備えで、意図した改変は防げない。
const workflow = parse(
  readFileSync(new URL("../.github/workflows/secret-scan.yml", import.meta.url), "utf8"),
);
const job = workflow.jobs.gitleaks;

// run を 1 行 1 コマンドにする。`\` の継続行をつなぎ、空行と `#` で始まる行を落とす。
// 行の中の空白はそのまま比べる（sha256sum の行の 2 つの空白も形のうち）。
const commands = (step) =>
  (step.run ?? "")
    .replace(/[ \t]*\\\n\s*/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));

const keys = (object) => Object.keys(object ?? {}).sort();

const CHECKOUT = "actions/checkout@";

const INSTALL = [
  'archive="gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"',
  'curl -fsSL --retry 3 -o "$RUNNER_TEMP/$archive" "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/$archive"',
  'echo "${GITLEAKS_SHA256}  $RUNNER_TEMP/$archive" | sha256sum -c -',
  'tar -xzf "$RUNNER_TEMP/$archive" -C "$RUNNER_TEMP" gitleaks',
];

const GUARD = [
  "if [ -e .gitleaksignore ] || [ -L .gitleaksignore ]; then",
  'echo "::error::.gitleaksignore is not honoured; change the scan config in .github/workflows/secret-scan.yml instead"',
  "exit 1",
  "fi",
];

// --redact で値をログに出さない。--verbose は付けない（一致箇所の前後を表示し、同じ行にある
// 別の秘密は伏せられずに公開ログへ出るため）。--config・--ignore-gitleaks-allow でリポジトリ内の
// .gitleaks.toml と gitleaks:allow を効かせない。--text 等で .gitattributes に中身を隠させない。
// --diff-merges=first-parent でマージコミットだけに入れた変更も走査する（既定では差分が出ない）。
// HEAD で走査範囲を checkout した履歴に限る（--log-opts は gitleaks 既定の --all を置き換える）。
const SCAN = [
  "printf '[extend]\\nuseDefault = true\\n' > \"$RUNNER_TEMP/gitleaks.toml\"",
  [
    '"$RUNNER_TEMP/gitleaks" git',
    '--config "$RUNNER_TEMP/gitleaks.toml"',
    "--ignore-gitleaks-allow",
    '--log-opts="--full-history --text --no-textconv --no-ext-diff --diff-merges=first-parent HEAD"',
    "--redact --no-banner",
    ".",
  ].join(" "),
];

test("workflow と job は実行の文脈を変える設定を持たない", () => {
  assert.deepEqual(keys(workflow), ["concurrency", "jobs", "name", "on", "permissions"]);
  assert.deepEqual(keys(workflow.jobs), ["gitleaks"]);
  assert.deepEqual(keys(job), ["env", "name", "runs-on", "steps"]);
  assert.equal(job["runs-on"], "ubuntu-latest");
});

test("gitleaks の版と SHA-256 を job の env だけで固定する", () => {
  assert.deepEqual(keys(job.env), ["GITLEAKS_SHA256", "GITLEAKS_VERSION"]);
  assert.match(String(job.env.GITLEAKS_VERSION), /^\d+\.\d+\.\d+$/);
  assert.match(String(job.env.GITLEAKS_SHA256), /^[0-9a-f]{64}$/);
});

test("手順は checkout・取得・.gitleaksignore の拒否・走査の 4 つだけで、この順に並ぶ", () => {
  assert.equal(job.steps.length, 4);
  const [checkout, install, guard, scan] = job.steps;

  assert.deepEqual(keys(checkout), ["name", "uses", "with"]);
  assert.ok(checkout.uses.startsWith(CHECKOUT), "first step must be actions/checkout");
  assert.deepEqual(checkout.with, { "fetch-depth": 0, "persist-credentials": false });

  // shell・env・working-directory・if・continue-on-error などを持たせない。
  for (const step of [install, guard, scan]) {
    assert.deepEqual(keys(step), ["name", "run"], `extra keys on step: ${step.name}`);
  }
  // 取得したアーカイブは SHA-256 を照合してから展開し、その後に何も足さない。
  assert.deepEqual(commands(install), INSTALL);
  // .gitleaksignore は走査の前に、あれば必ず失敗させる。
  assert.deepEqual(commands(guard), GUARD);
  assert.deepEqual(commands(scan), SCAN);
});
