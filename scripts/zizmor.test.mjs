import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

// zizmor は、このリポジトリのワークフローと、利用者のリポジトリへ配る雛形のワークフローを検査する。
// 雛形は .github/workflows に無いので zizmor の既定の収集では拾われず、inputs に明示する。
// 雛形が増えたときに検査から漏れないよう、templates/*/github-workflows の実際のファイルと照合する。
// ジョブ全体の形も固定する（shell・env・手順の追加などで検査を止められないように）。
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const workflow = parse(read(".github/workflows/zizmor.yml"));
const job = workflow.jobs.zizmor;
const keys = (object) => Object.keys(object ?? {}).sort();

const templateWorkflows = () =>
  readdirSync(new URL("../templates", import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const dir = `templates/${entry.name}/github-workflows`;
      try {
        return readdirSync(new URL(`../${dir}`, import.meta.url))
          .filter((name) => /\.ya?ml$/.test(name))
          .map((name) => `${dir}/${name}`);
      } catch {
        return [];
      }
    })
    .sort();

test("workflow と job は実行の文脈を変える設定を持たない", () => {
  assert.deepEqual(keys(workflow), ["concurrency", "jobs", "name", "on", "permissions"]);
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.deepEqual(keys(workflow.jobs), ["zizmor"]);
  assert.deepEqual(keys(job), ["name", "runs-on", "steps"]);
  assert.equal(job["runs-on"], "ubuntu-latest");
});

test("手順は checkout・設定の作成・zizmor の 3 つだけで、zizmor-action を SHA で固定する", () => {
  assert.equal(job.steps.length, 3);
  const [checkout, config, audit] = job.steps;

  assert.deepEqual(keys(checkout), ["name", "uses", "with"]);
  assert.match(checkout.uses, /^actions\/checkout@[0-9a-f]{40}$/);
  assert.deepEqual(checkout.with, { "persist-credentials": false });

  // zizmor はリポジトリ内の zizmor.yml・.github/zizmor.yml を自動で読み、そこで規則を無効にできる。
  // checkout の外に空の設定を書いて --config で渡し、PR が置いた設定を使わせない。
  assert.deepEqual(keys(config), ["name", "run"]);
  assert.equal(config.run.trim(), `printf 'rules: {}\\n' > "$RUNNER_TEMP/zizmor.yml"`);

  // version は書かない。固定した action の SHA が、zizmor 本体の版とホイールのハッシュを決める。
  // action.sh は checkout の直下で `python3 -m pip` と `python3 -m zipfile` を実行する。`-m` は
  // カレントディレクトリを sys.path の先頭に置くので、PR が置いた pip.py などが本物の代わりに動く。
  // PYTHONSAFEPATH でカレントディレクトリを sys.path に入れさせない。
  assert.deepEqual(keys(audit), ["env", "name", "uses", "with"]);
  assert.deepEqual(audit.env, { PYTHONSAFEPATH: "1" });
  assert.match(audit.uses, /^zizmorcore\/zizmor-action@[0-9a-f]{40}$/);
  assert.deepEqual(
    { ...audit.with, inputs: undefined },
    {
      // Security タブへのアップロード（security-events: write が要る）は使わず、注釈とログに出す。
      "advanced-security": false,
      annotations: true,
      // 外部の状態（新しい advisory など）で、変更と無関係な PR を落とさない。
      "online-audits": false,
      persona: "regular",
      // 解析できないワークフローを黙って飛ばさない。
      "strict-collection": true,
      // 既定の収集は .gitignore を尊重し、PR が足した .gitignore で追跡中のワークフローを外せる。
      collect: "all",
      config: "${{ runner.temp }}/zizmor.yml",
      inputs: undefined,
    },
  );
});

test("このリポジトリのワークフローと、すべての雛形のワークフローを検査する", () => {
  const inputs = String(job.steps[2].with.inputs).trim().split(/\s+/);
  const templates = templateWorkflows();
  assert.ok(templates.length > 0, "no template workflows found");
  assert.deepEqual(inputs, [".", ...templates]);
});
