import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const distributions = [".agents/skills", "plugins/specproof/skills"];

const section = (text, start, end) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `${start} から ${end} までが見つからない`);
  return text.slice(from, to);
};

test("implement の自己点検は、結果を待たずに通る待ち方と否定の確かめを見る", () => {
  // 操作の直後の否定は、結果がまだ描画されていない画面でも通る。固定の時間待ちと 1 回だけの
  // 読み取りも、環境の速さで合否が変わる。期待値の出どころを見る点検だけでは拾えない。
  for (const distribution of distributions) {
    const skill = read(`${distribution}/specproof-implement/SKILL.md`);
    const selfCheck = section(skill, "6. **gaming 自己点検", "7. **独立 adversarial");
    const item = selfCheck.slice(selfCheck.indexOf("8. **待ち方と否定の確かめ**"));
    assert.ok(item.startsWith("8. **待ち方と否定の確かめ**"), `${distribution}: 自己点検の 8 が無い`);
    assert.match(item, /固定の時間待ち/);
    assert.match(item, /1 回だけ読み取った値/);
    assert.match(item, /否定が成り立つ状態を最初に見た時点で通る/);
    // 消えるのを待つ確認まで NG にしない。
    assert.match(item, /消えるまで\s*待つので対象外/);
    assert.match(item, /消えたことは成功の証拠にならない/);
    assert.match(item, /操作の前にその行が見えていることを肯定で\s*確かめている場合だけ/);
    assert.match(item, /どの作りか分からないときも、\s*完了を示す表示を肯定で待つ/);
    assert.match(item, /対象外にしたときは、根拠にその理由を書く/);
    assert.match(item, /操作が終わったことを示す表示.*を\s*肯定で待つ/s);
    assert.match(item, /読み込み中の表示が消えたことは、処理が終わったことの証拠にしない/);
    assert.match(item, /操作の前の画面でも成り立つ条件/);
    assert.match(item, /操作の後にだけ成り立つ表示を確かめる/);
    // 待つために feature を変えるのは提案だけ（feature 本文を黙って書き換えない）。
    assert.match(item, /escalation ① で提案する/);
    assert.match(item, /該当が無ければ「対象なし」/);
    const report = section(skill, "## レポート様式", "## Safety rules");
    // 項目数は implement-path-check.test.mjs が確かめる。
    assert.match(report, /待ち方と否定の確かめ/);
  }
});

test("methodology は、操作の後の否定を、結果を肯定で待ってから確かめると定めている", () => {
  const ja = read("docs/methodology.md");
  const bucketA = section(ja, "### バケット A — 自動化する", "### バケット B");
  assert.match(bucketA, /次の 4 つは/);
  assert.match(bucketA, /操作の前から成り立つ「表示されない」は、結果が出たことを肯定で待ってから確かめる。/);
  assert.match(bucketA, /否定が成り立つ状態を最初に見た時点で通る/);
  assert.match(bucketA, /消えるまで待つ確認に\s*なるので、先に待つものは要らない/);
  assert.match(bucketA, /消えたことは成功の証拠にならない/);
  assert.match(bucketA, /固定の時間待ちでは置き換えない/);
  assert.match(bucketA, /自己点検の 8/);
  const guards = section(ja, "### 層 ① — 禁止ルール明文化", "### 層 ② ");
  assert.match(guards, /結果を待たずに通る書き方/);

  const en = read("docs/methodology_en.md");
  const bucketAEn = section(en, "### A. Automate deterministic behavior", "### B. ");
  assert.match(bucketAEn, /Wait for a positive sign that the action finished before asserting an absence that already held before the action/);
  assert.match(bucketAEn, /passes the first time the absence holds/);
  assert.match(bucketAEn, /already waits until it disappears and needs no extra wait/);
  assert.match(bucketAEn, /the row disappearing does not prove success/);
  assert.match(bucketAEn, /fixed sleep/);
  const guardsEn = section(en, "## 5. Four guards", "2. **Use independent review.**");
  assert.match(guardsEn, /passes without waiting for the result/);
});

test("Playwright 雛形の README は、要素の探し方の順と待ち方を書いている", () => {
  const ja = section(read("templates/playwright/README_ja.md"), "## ページオブジェクトの変更", "## トレーサビリティ");
  const order = ["`getByRole`", "`getByLabel`", "`getByText`", "`getByTestId`"].map((name) => ja.indexOf(`. ${name}`));
  assert.ok(order.every((at) => at >= 0), "探し方の 4 つが番号付きで並んでいない");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "探し方の順が role → label → text → test id でない");
  assert.match(ja, /最後の手段/);
  assert.match(ja, /`page\.waitForTimeout\(\)`/);
  assert.match(ja, /要素が 1 つも一致しない locator でも通ります/);
  assert.match(ja, /`isVisible\(\)` や `textContent\(\)` は 1 回だけ読み、値が変わるのを待ちません/);
  assert.match(ja, /`\.not` と `toBeHidden\(\)` は、条件が成り立つ状態を最初に読んだ時点で通ります/);
  assert.match(ja, /肯定の確認は、操作の後にだけ成り立つ条件にします/);
  assert.match(ja, /先に、操作が終わったことを示す表示を肯定で待ちます/);
  // 別のシナリオでの確認は、今回の試行でその行があった証拠にならない。
  assert.match(ja, /行が消えたことだけで完了とみなせるのは、同じシナリオの中で、操作の前にその行が見えていることを確かめていて/);
  // 完了の表示も待つ場合は 3 つ。どれかが抜けると、失敗して行が戻る前に消失の確認が通る。
  const waitAlsoJa = ja.match(/画面が応答の前に行を消す作り（[^）]*）、[^。]*完了を示す表示も肯定で待ちます。/);
  assert.ok(waitAlsoJa, "完了の表示も待つ場合の一文が見つからない");
  assert.match(waitAlsoJa[0], /画面が応答の前に行を消す作り（失敗すると行が戻る）/);
  assert.match(waitAlsoJa[0], /消すかどうか分からないとき/);
  assert.match(waitAlsoJa[0], /一覧ごと読み込み中の表示に置き換わる作り/);
  assert.match(ja, /今回の試行で存在した証拠にはならない/);
  assert.match(ja, /同じシナリオの操作の前に、同じ locator が見えることを確かめます/);
  assert.doesNotMatch(ja, /別のシナリオか操作の前の確認で確かめます/);
  assert.match(ja, /自己点検の 8/);

  const en = section(read("templates/playwright/README.md"), "## Customising Page Objects", "## Traceability");
  const orderEn = ["`getByRole`", "`getByLabel`", "`getByText`", "`getByTestId`"].map((name) => en.indexOf(`. ${name}`));
  assert.ok(orderEn.every((at) => at >= 0), "the four locators are not listed in a numbered list");
  assert.deepEqual([...orderEn].sort((a, b) => a - b), orderEn);
  assert.match(en, /last resort/);
  assert.match(en, /`page\.waitForTimeout\(\)`/);
  assert.match(en, /also pass when the locator matches no\s+element/);
  assert.match(en, /`isVisible\(\)` and `textContent\(\)` read once and do not wait/);
  assert.match(en, /`\.not` and `toBeHidden\(\)` pass the first time the condition holds/);
  assert.match(en, /Make a positive assertion hold only after the action/);
  assert.match(en, /First wait\s+for a positive sign that the action finished/);
  assert.match(en, /A row disappearing counts as\s+completion only when the same scenario confirmed the row was visible before\s+the action/);
  // 行の折り返しに左右されないよう、切り出した一文の空白をそろえてから照合する。
  const waitAlsoEn = en.match(/Also wait for a positive\s+sign when[^.]*\./)?.[0].replace(/\s+/g, " ");
  assert.ok(waitAlsoEn, "the sentence listing when to also wait is missing");
  assert.match(waitAlsoEn, /the UI removes the row before the server answers \(and puts it back on failure\)/);
  assert.match(waitAlsoEn, /when you cannot tell whether it does/);
  assert.match(waitAlsoEn, /swaps the whole list for a loading state/);
  assert.match(en, /does not prove the row existed\s+in this attempt/);
  assert.match(en, /Confirm in the same scenario, before the action, that the\s+same locator is visible/);
  assert.doesNotMatch(en, /visible in another scenario or before the action/);
});

test("Playwright 雛形の README は、保存したログイン状態がサーバー側の状態を共有すると書いている", () => {
  // 保存されるのは cookies と localStorage だけ。同じアカウントのサーバー側の状態は、シナリオ間でも
  // 再試行の間でも残るので、状態を変えるシナリオが順序や再試行で落ちる。
  const ja = read("templates/playwright/README_ja.md");
  const shared = section(ja, "### 保存したログイン状態を共有するシナリオ", "### smoke の実行");
  assert.match(shared, /サーバー側の状態.*は含みません/s);
  assert.match(shared, /再試行.*前の試行が変えた状態から始まります/s);
  assert.match(shared, /専用のアカウント/);
  // 専用のアカウントはシナリオの間を分けるだけで、再試行の前提は戻さない。
  assert.doesNotMatch(shared, /次のどちらか/);
  assert.match(shared, /両方が要ることがあります/);
  assert.match(shared, /\*\*ほかのシナリオと分ける。\*\*/);
  assert.match(shared, /\*\*試行ごとに前提を戻す。\*\*/);
  assert.match(shared, /専用のアカウントにしても、再試行は前の試行が変えた状態から始まります/);
  assert.match(shared, /自己点検の 7/);
  // 専用の project を足すだけでは、既存の project からそのシナリオが外れない。
  assert.match(shared, /`\(<既存の式>\) and not @billing`/);
  assert.match(shared, /括弧が無いと、`or` を含む式では除外が効きません/);
  assert.match(shared, /`conditional` で参照し/);
  assert.match(shared, /`playwright\/\.auth\/` の下に、別のファイル名で置き、project に `setup: true` を付けます/);
  assert.match(shared, /`playwright\/\.auth\/` の下/);
  assert.match(shared, /#seed-guard-example/);

  const en = read("templates/playwright/README.md");
  const sharedEn = section(en, "#### Scenarios that share a saved login state", "### 4. (Optional) Create test users");
  assert.match(sharedEn, /does not include\s+server-side state/);
  assert.match(sharedEn, /starts from the state the previous attempt left/);
  assert.match(sharedEn, /dedicated account/);
  assert.doesNotMatch(sharedEn, /choose one/);
  assert.match(sharedEn, /A scenario may need both/);
  assert.match(sharedEn, /\*\*Isolate it from other scenarios\.\*\*/);
  assert.match(sharedEn, /\*\*Restore the precondition for each attempt\.\*\*/);
  assert.match(sharedEn, /A dedicated account\s+does not help a retry/);
  assert.match(sharedEn, /`\(<existing expression>\) and not @billing`/);
  assert.match(sharedEn, /Without the parentheses the exclusion\s+does not apply/);
  assert.match(sharedEn, /reference it from `conditional`/);
  assert.match(sharedEn, /under `playwright\/\.auth\/` with its own file name\s+and set `setup: true` on the project/);
  assert.match(sharedEn, /under `playwright\/\.auth\/`/);
  assert.match(sharedEn, /#protecting-single-use-seed-data/);
});
