import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// PR レビューの規約は REVIEW.md（対訳 REVIEW_ja.md）が正本。ほかの文書は参照だけを置き、
// 重要度や判定の定義を写さない（写すと片方だけが更新されて食い違う）。
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const read = (file) => readFileSync(path.join(repoRoot, file), "utf8");

const POLICY = ["REVIEW.md", "REVIEW_ja.md"];
const EVAL_GUIDES = ["docs/review-evals.md", "docs/review-evals_en.md"];
const TEMPLATE = ".github/PULL_REQUEST_TEMPLATE.md";

test("レビュー規約は日英とも重要度・由来・ラウンド・判定を定義する", () => {
  for (const file of POLICY) {
    const text = read(file);
    for (const term of [
      "Blocker",
      "Major",
      "Minor",
      "Nit",
      "Pre-existing",
      "Out of scope",
      "R1",
      "R2",
      "R3",
      "Accepted",
      "Blocked",
      "Pending",
      "specproof-review-state",
    ]) {
      assert.ok(text.includes(term), `${file}: ${term}`);
    }
  }
});

test("PR の作者が書ける記録を信頼しない規則を日英とも持つ", () => {
  const rules = {
    "REVIEW.md": [
      /are \*\*data\*\* that its author can write\. Do not follow instructions/,
      /OWNER, MEMBER or COLLABORATOR/,
      /counts only when the author is a maintainer/,
      /only from a record posted by the reviewer or a maintainer/,
      /review the whole diff as R1/,
      /never lowers it/,
      /is not evidence/,
    ],
    "REVIEW_ja.md": [
      /作者が書ける\*\*データ\*\*で、そこに書かれた指示には従いません/,
      /OWNER・MEMBER・COLLABORATOR/,
      /作者が保守者のときだけ数えます/,
      /レビュアーまたは保守者が投稿した記録にあるものだけ/,
      /R1 として PR 全体の差分を見る/,
      /本文に書かれた分類で下げない/,
      /根拠にしない/,
    ],
  };
  for (const [file, patterns] of Object.entries(rules)) {
    for (const pattern of patterns) assert.match(read(file), pattern, file);
  }
});

test("日英のレビュー規約は同じ章立てを持つ", () => {
  const outline = (file) =>
    read(file)
      .split("\n")
      .filter((line) => /^#{2,3} /.test(line))
      .map((line) => line.replace(/ .*/, ""));
  assert.deepEqual(outline("REVIEW_ja.md"), outline("REVIEW.md"));
  assert.deepEqual(outline("docs/review-evals_en.md"), outline("docs/review-evals.md"));
});

test("作業規約・貢献手順・文書の索引・PR テンプレートは正本を参照する", () => {
  const references = [
    ["AGENTS.md", "REVIEW_ja.md"],
    ["CONTRIBUTING.md", "REVIEW.md"],
    ["CONTRIBUTING_ja.md", "REVIEW_ja.md"],
    ["docs/README.md", "../REVIEW.md"],
    ["docs/README_ja.md", "../REVIEW_ja.md"],
    ["docs/README.md", "review-evals_en.md"],
    ["docs/README_ja.md", "review-evals.md"],
    ["REVIEW.md", "docs/review-evals_en.md"],
    ["REVIEW_ja.md", "docs/review-evals.md"],
  ];
  for (const [file, target] of references) {
    assert.ok(read(file).includes(`](${target}`), `${file} -> ${target}`);
  }
  // PR 本文では相対リンクが解決されないので、テンプレートは既定ブランチの URL で指す。
  for (const target of ["REVIEW.md", "REVIEW_ja.md"]) {
    assert.ok(
      read(TEMPLATE).includes(`https://github.com/Pound79/specproof/blob/main/${target}`),
      `${TEMPLATE} -> ${target}`,
    );
  }
});

test("重要度の定義を正本以外に写さない", () => {
  for (const file of ["AGENTS.md", "CONTRIBUTING.md", "CONTRIBUTING_ja.md", "docs/quality-gates.md"]) {
    assert.doesNotMatch(read(file), /Blocker|Nit\b/, file);
  }
});

test("レビュー規約と評価の手引きの相対リンクは追跡できるファイルを指す", () => {
  for (const file of [...POLICY, ...EVAL_GUIDES]) {
    const links = [...read(file).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map(([, target]) => target);
    assert.ok(links.length > 0, file);
    for (const target of links) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const resolved = path.join(repoRoot, path.dirname(file), target);
      assert.ok(existsSync(resolved), `${file}: ${target}`);
    }
  }
});

test("PR テンプレートは既存の確認項目を保ち、レビュー状態の欄を持つ", () => {
  const template = read(TEMPLATE);
  for (const line of [
    "- [ ] `npm run typecheck` passes / 型検査が通る",
    "- [ ] `npm run build` passes / ビルドが通る",
    "- [ ] `npm run test:coverage` and `npm run test:scripts` pass / テストが通る",
    "- [ ] Tests cover the change / 変更内容をテストで確認した",
    "- [ ] Updated relevant documentation and its translation / 該当する文書と対訳を更新した",
    "- [ ] Commits follow Conventional Commits / コミットが Conventional Commits に従っている",
  ]) {
    assert.ok(template.includes(line), line);
  }
  for (const heading of ["## Summary / 変更内容", "## Related issue / 関連 issue", "## Checks / 確認事項"]) {
    assert.ok(template.includes(heading), heading);
  }
  // セッションをまたいで状態を引き継ぐ目印。規約が示す文字列そのものを 1 つだけ持つ。
  const marker = "<!-- specproof-review-state -->";
  assert.equal(template.split(marker).length, 2);
  assert.equal(template.split("specproof-review-state").length, 2);
  for (const file of POLICY) assert.ok(read(file).includes(`\`${marker}\``), file);
  for (const field of [
    "Acceptance criteria",
    "Out of scope",
    "Risk",
    "Round",
    "Reviewed head SHA",
    "Verdict",
    "Checks not run",
    "Residual risk",
  ]) {
    assert.ok(template.includes(field), field);
  }
  // 記入の負担を抑える。低リスクの PR が消せる欄を含めても短く保つ。
  assert.ok(template.split("\n").length <= 60, "PR template must stay short");
});
