import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const section = (text, start, end) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `${start} から ${end} までが見つからない`);
  return text.slice(from, to);
};

// 節を箇条ごとに切り、太字の見出しで引く。ある箇条の文言が別の箇条の照合を満たさないようにする。
const bullets = (text) => text.split(/\n(?=- \*\*)/).slice(1);
const bullet = (items, heading) => {
  const found = items.filter((item) => item.startsWith(`- **${heading}**`));
  assert.equal(found.length, 1, `箇条「${heading}」が 1 つではない`);
  return found[0];
};

test("README は、specproof がやらないことを、skill の実際の手順と矛盾しない範囲で書いている", () => {
  // 実行層のツール（ランナー、AI のステップ、self-healing）と比べられたときに、担当の違いが
  // 読み取れないと、無い機能を期待されるか、検知の結果を実行の結果と取り違えられる。
  const ja = bullets(section(read("README_ja.md"), "## specproof がやらないこと", "## 2 つの導入モード"));
  assert.equal(ja.length, 4);
  const runnerJa = bullet(ja, "テストランナーを持たない。");
  assert.match(runnerJa, /シナリオを実行するのは adapter のランナー/);
  // playwright-bdd は feature を Playwright のテストに変換するだけで、実行は Playwright Test が行う。
  assert.match(runnerJa, /Playwright Test（playwright-bdd が feature をテストに変換する）/);
  // skill は smoke を流すので、「実行しない」とは書かない。
  assert.match(runnerJa, /skill は設定されたコマンドでランナーを呼び、結果をそのまま報告する/);
  assert.match(runnerJa, /docs\/adapter-contract\.md#6-/);
  const greenJa = bullet(ja, "GREEN を認定しない。");
  assert.match(greenJa, /静的な検査/);
  assert.match(greenJa, /ランナーの実行結果/);
  const judgeJa = bullet(ja, "AI の判断で合否を付けない。");
  assert.match(judgeJa, /自動で確かめるシナリオの合否は step の確認とランナーが\s*決め/);
  assert.match(judgeJa, /`@human` のシナリオは人の確認記録で決まる/);
  assert.match(judgeJa, /その判断を合否の代わりにしない/);
  assert.match(judgeJa, /SHA-256/);
  assert.match(judgeJa, /spec と実装が食い違ったときにどちらを正とするかは人が決める/);
  const repairJa = bullet(ja, "落ちたシナリオを、期待値を変えて通さない。");
  assert.match(repairJa, /期待値は spec から取り、\s*実装に合わせて書き換えない/);
  // implement は step の誤りを直して流し直すので、「直さない」とは書かない。
  assert.match(repairJa, /期待する観測が出ていなければ、製品を直す/);
  assert.match(repairJa, /テスト側で直すのは\s*step の誤り（要素の探し方、待ち不足）まで/);
  assert.match(repairJa, /確認を減らす変更/);
  assert.match(repairJa, /self-healing/);
  assert.match(repairJa, /どちらを正とするかを\s*人に返す/);

  const en = bullets(section(read("README.md"), "## What specproof does not do", "## Two ways to work"));
  assert.equal(en.length, 4);
  const runnerEn = bullet(en, "It has no test runner.");
  assert.match(runnerEn, /adapter's runner/);
  assert.match(runnerEn, /Playwright Test, with playwright-bdd converting features\s+into tests/);
  assert.match(runnerEn, /call the\s+runner through the configured commands and report its result unchanged/);
  assert.match(runnerEn, /docs\/adapter-contract_en\.md#6-adding-an-adapter/);
  const greenEn = bullet(en, "It does not certify GREEN.");
  assert.match(greenEn, /static checks/);
  assert.match(greenEn, /runner's\s+results/);
  const judgeEn = bullet(en, "It does not let AI judgment set pass or fail.");
  assert.match(judgeEn, /For automated scenarios,\s+step assertions and the runner decide the result/);
  assert.match(judgeEn, /For `@human` scenarios, a\s+person's recorded check decides it/);
  assert.match(judgeEn, /that judgment never stands in for the result/);
  assert.match(judgeEn, /SHA-256/);
  assert.match(judgeEn, /a person decides which side is authoritative when\s+spec and implementation disagree/);
  const repairEn = bullet(en, "It does not make a failing scenario pass by changing what it expects.");
  assert.match(repairEn, /come from the spec and are not rewritten to\s+match the implementation/);
  assert.match(repairEn, /When the expected behavior is missing, the product\s+changes/);
  assert.match(repairEn, /On the test side, the skills fix only step mistakes \(a wrong\s+locator, a missing wait\)/);
  assert.match(repairEn, /do not weaken assertions/);
  assert.match(repairEn, /self-healing/);
  assert.match(repairEn, /goes back\s+to a person/);
});

test("README の adapter の追加へのリンクは、実在する見出しを指している", () => {
  assert.match(read("docs/adapter-contract.md"), /^## 6\. 新しいアダプタの追加（現状の拡張手順）$/m);
  assert.match(read("README_ja.md"), /docs\/adapter-contract\.md#6-新しいアダプタの追加現状の拡張手順\)/);
  assert.match(read("docs/adapter-contract_en.md"), /^## 6\. Adding an adapter$/m);
});

test("methodology は、再生成の禁止の背景になる研究を、限定を添えて引いている", () => {
  const ids = [
    /arxiv\.org\/abs\/2410\.21136/,
    /arxiv\.org\/abs\/2510\.20270/,
    /metr\.org\/blog\/2025-06-05-recent-reward-hacking/,
  ];
  const ja = section(read("docs/methodology.md"), "## 2. 方向の非対称性不変条件", "## 3. 3 バケット分類");
  const en = section(read("docs/methodology_en.md"), "## 2. Why generation is asymmetric", "## 3. Classifying behavior");
  for (const id of ids) {
    assert.match(ja, id);
    assert.match(en, id);
  }
  // 研究の範囲を超えて言い切らない。
  assert.match(ja, /Java の 24 リポジトリ/);
  assert.match(en, /24 Java repositories/);
  assert.match(ja, /査読付きの論文ではない/);
  assert.match(en, /not a peer-reviewed paper/);
  // ガードが研究を受けて作られたとは書かない。
  assert.match(ja, /§5 のガードが防ごうとしている振る舞いの例/);
  assert.match(en, /illustrate what the guards in section 5 defend against/);
});

test("methodology は、入力バリエーションが見ない失敗（落ちないテスト）と mutation testing の位置づけを書いている", () => {
  const ja = section(read("docs/methodology.md"), "### 層 ④ — 入力バリエーション検証", "### 自己修正 2 回上限");
  assert.match(ja, /実装を壊しても落ちないテスト/);
  assert.match(ja, /mutation testing/);
  assert.match(ja, /specproof は mutation testing を実行しない/);
  assert.match(ja, /製品側の単体テストから始める/);
  assert.match(ja, /実装の前に RED を観測し（§6）/);
  assert.match(ja, /「修正を戻すと落ちるか」を確かめる（層 ①）/);
  const en = section(read("docs/methodology_en.md"), "4. **Vary inputs.**", "\n\n");
  assert.match(en, /a test that still passes when the product is broken/);
  assert.match(en, /mutation testing/);
  assert.match(en, /specproof does not run mutation testing/);
  assert.match(en, /start with the product's unit tests/);
  assert.match(en, /observe RED before implementing \(section 6\)/);
  assert.match(en, /fails when the fix is reverted \(guard 1\)/);
});
