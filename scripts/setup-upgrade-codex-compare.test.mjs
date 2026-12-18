import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// setup §7 手順 5 は、ユーザーが一時ディレクトリにいるまま導入先と見本を比べる手順を案内する。
// 文面の照合だけでは、書いたコマンドがその場所で動くか、段の順番で判定が正しく分かれるかは
// 分からない。手順 5 の番号つきの段から、段の順番とコマンドを取り出し、一時ディレクトリを
// 作業ディレクトリにして実際に流す。段の意味（終了コードと出力の読み方）だけをここに書く。

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const step5 = (distribution) => {
  const skill = read(`${distribution}/specproof-setup/SKILL.md`);
  const from = skill.indexOf("5. skill も同じ版に上げるよう案内する");
  const to = skill.indexOf("6. 雛形の差を確かめる", from);
  assert.ok(from >= 0 && to > from, `${distribution}: 手順 5 の範囲が無い`);
  return skill.slice(from, to);
};

// 段の意味。文面の段は、この順で、このコマンドでなければならない。
const STEPS = [
  { kind: "status", command: "git -C '<導入先>' status --porcelain -- .agents" },
  { kind: "agents-exists", command: "test -e '<導入先>/.agents' -o -L '<導入先>/.agents'" },
  { kind: "links", command: "find '<導入先>/.agents' -type l" },
  { kind: "agents-dir", command: "test -d '<導入先>/.agents'" },
  { kind: "skills-exists", command: "test -e '<導入先>/.agents/skills'" },
  { kind: "skills-dir", command: "test -d '<導入先>/.agents/skills'" },
  { kind: "compare", command: "diff -rq '<見本>/.agents/skills' '<導入先>/.agents/skills'" },
];

// 手順 5 の中の「     1. `...`」の形の段を、番号順に取り出す。
const stepsOf = (distribution) => {
  const found = [...step5(distribution).matchAll(/^ {5}(\d)\. `([^`]+)`/gm)];
  assert.deepEqual(
    found.map((m) => Number(m[1])),
    STEPS.map((_, i) => i + 1),
    `${distribution}: 段の番号が 1 から順に並んでいない`,
  );
  const commands = found.map((m) => m[2]);
  assert.deepEqual(commands, STEPS.map((s) => s.command), `${distribution}: 段の順番かコマンドが違う`);
  return commands.map((command, i) => ({ kind: STEPS[i].kind, command }));
};

// 引用符の中の空白を区切りにしない。シェルは通さない。
const tokenize = (command) => [...command.matchAll(/'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2]);

// 親の git（pre-commit のフックなど）の GIT_DIR や、利用者・OS 全体の設定を持ち込まない。
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  // TMPDIR が git のリポジトリの中にあっても、一時ディレクトリの外のリポジトリを見つけない。
  GIT_CEILING_DIRECTORIES: realpathSync(tmpdir()),
};

const run = (command, { sample, target }) => {
  const [file, ...args] = tokenize(command).map((t) => t.replaceAll("<導入先>", target).replaceAll("<見本>", sample));
  const result = spawnSync(file, args, { cwd: sample, encoding: "utf8", env });
  assert.ifError(result.error);
  return result;
};

const compareResult = (result, paths) => {
  if (result.status === 0) return "同一";
  if (result.status !== 1) return "比較未完了";
  // 終了コード 1 は差があるという意味。行ごとに、追加の候補・導入先にだけある・内容が違う、に分ける。
  const kinds = new Set();
  for (const line of result.stdout.trim().split("\n")) {
    if (line.startsWith(`Only in ${paths.sample}`)) kinds.add("追加の候補");
    else if (line.startsWith(`Only in ${paths.target}`)) kinds.add("導入先にだけある");
    else if (line.endsWith(" differ")) kinds.add("内容が違う");
    else return "比較未完了";
  }
  return [...kinds].sort().join("・");
};

// 文面の段を、その順のまま流す。
const classify = (steps, paths) => {
  for (const { kind, command } of steps) {
    const result = run(command, paths);
    switch (kind) {
      case "status":
        if (result.status !== 0) return "比較未完了";
        if (result.stdout.trim() !== "") return "差分があるので止まる";
        break;
      case "agents-exists":
      case "skills-exists":
        if (result.status !== 0) return "新規の導入";
        break;
      case "links":
        if (result.status !== 0) return "比較未完了";
        if (result.stdout.trim() !== "") return "リンクがあるので止まる";
        break;
      case "agents-dir":
      case "skills-dir":
        if (result.status !== 0) return "比較未完了";
        break;
      case "compare":
        return compareResult(result, paths);
      default:
        throw new Error(`unknown step: ${kind}`);
    }
  }
  throw new Error("比べる段まで届かなかった");
};

const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), "specproof-codex-compare-")));

const write = (root, rel, body) => {
  mkdirSync(join(root, rel, ".."), { recursive: true });
  writeFileSync(join(root, rel), body);
};

const sampleDir = () => {
  const sample = scratch();
  write(sample, ".agents/skills/specproof/SKILL.md", "new\n");
  return sample;
};

const git = (cwd, ...args) => {
  const r = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8", env },
  );
  assert.equal(r.status, 0, r.stderr);
};

// 導入先はコミット済みの状態にする（未コミットの変更があると、比べる前に止まるため）。
// links は、導入先の中に作るシンボリックリンク（パス → リンク先）。
const targetRepo = (files, links = {}) => {
  const target = scratch();
  git(target, "init", "-q");
  for (const [rel, body] of Object.entries(files)) write(target, rel, body);
  for (const [rel, to] of Object.entries(links)) {
    mkdirSync(join(target, rel, ".."), { recursive: true });
    symlinkSync(to.replaceAll("<導入先>", target), join(target, rel));
  }
  write(target, "README.md", "x\n");
  git(target, "add", "-A");
  git(target, "commit", "-q", "-m", "init");
  return target;
};

for (const distribution of [".agents/skills", "plugins/specproof/skills"]) {
  test(`${distribution}: 手順 5 の git は一時ディレクトリから導入先を指せる`, () => {
    const [status] = stepsOf(distribution);
    const sample = sampleDir();
    const target = targetRepo({ ".agents/skills/specproof/SKILL.md": "new\n" });
    const clean = run(status.command, { sample, target });
    assert.equal(clean.status, 0, clean.stderr);
    assert.equal(clean.stdout, "");
    // 未コミットの変更は見つける。
    write(target, ".agents/skills/specproof/SKILL.md", "edited\n");
    assert.notEqual(run(status.command, { sample, target }).stdout, "");
  });

  test(`${distribution}: 手順 5 の段の順で、導入先の状態ごとに判定が分かれる`, () => {
    const steps = stepsOf(distribution);
    const sample = sampleDir();
    const outside = scratch();
    write(outside, "skills/specproof/SKILL.md", "outside\n");
    const cases = [
      ["`.agents` が無い", [{}], "新規の導入"],
      ["別の用途の `.agents` だけがある", [{ ".agents/notes.md": "other\n" }], "新規の導入"],
      ["`.agents` が通常のファイル", [{ ".agents": "file\n" }], "比較未完了"],
      ["`.agents/skills` が通常のファイル", [{ ".agents/skills": "file\n" }], "比較未完了"],
      ["`.agents` が外を指すリンク", [{}, { ".agents": outside }], "リンクがあるので止まる"],
      ["`.agents` がリンク先の無いリンク", [{}, { ".agents": join(outside, "missing") }], "リンクがあるので止まる"],
      ["`.agents/skills` がリンク", [{ ".agents/notes.md": "x\n" }, { ".agents/skills": join(outside, "skills") }], "リンクがあるので止まる"],
      ["見本と同一", [{ ".agents/skills/specproof/SKILL.md": "new\n" }], "同一"],
      ["旧版か独自編集", [{ ".agents/skills/specproof/SKILL.md": "old\n" }], "内容が違う"],
      [
        "見本の skill が欠け、利用者の skill がある",
        [{ ".agents/skills/mine/SKILL.md": "mine\n" }],
        ["導入先にだけある", "追加の候補"].sort().join("・"),
      ],
    ];
    for (const [name, [files, links], expected] of cases) {
      assert.equal(classify(steps, { sample, target: targetRepo(files, links) }), expected, `${distribution}: ${name}`);
    }
  });

  test(`${distribution}: 導入先が git のリポジトリでなければ、比較未完了になる`, () => {
    const steps = stepsOf(distribution);
    const sample = sampleDir();
    const target = scratch();
    write(target, ".agents/skills/specproof/SKILL.md", "new\n");
    assert.equal(classify(steps, { sample, target }), "比較未完了");
  });

  test(`${distribution}: skills の無い .agents は、比べる段では比較未完了になる`, () => {
    // 段 5 の確かめが無いと、別の用途の .agents だけがある導入先で diff が失敗する（終了コード 2）。
    const steps = stepsOf(distribution);
    const sample = sampleDir();
    const target = targetRepo({ ".agents/notes.md": "other\n" });
    const compare = steps.find((s) => s.kind === "compare");
    assert.equal(run(compare.command, { sample, target }).status, 2);
  });

  test(`${distribution}: 空の skills は、すべてを導入先に無いファイルとして出す`, () => {
    const steps = stepsOf(distribution);
    const sample = sampleDir();
    const target = targetRepo({});
    mkdirSync(join(target, ".agents", "skills"), { recursive: true });
    // 空のディレクトリは git に載らないので、未コミットの変更にはならない。
    assert.equal(classify(steps, { sample, target }), "追加の候補");
  });

  test(`${distribution}: 空白を含むパスでも、引用符のある段のコマンドは動く`, () => {
    const steps = stepsOf(distribution);
    const base = scratch();
    const sample = join(base, "sample dir");
    write(sample, ".agents/skills/specproof/SKILL.md", "new\n");
    const target = join(base, "target dir");
    mkdirSync(target);
    git(target, "init", "-q");
    write(target, ".agents/skills/specproof/SKILL.md", "new\n");
    git(target, "add", "-A");
    git(target, "commit", "-q", "-m", "init");
    assert.equal(classify(steps, { sample, target }), "同一");
  });
}
