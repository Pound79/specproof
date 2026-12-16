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

// 行の折り返しに左右されないよう、空白をそろえてから照合する。
const flat = (text) => text.replace(/\s+/g, " ");

test("Playwright 雛形の README は、待たずに読む件数と一覧の読み方を書いている", () => {
  // all() と count() は描画の前に空を返すので、一覧の各行の確認が 1 回も走らずに通る。
  const ja = flat(section(read("templates/playwright/README_ja.md"), "## ページオブジェクトの変更", "## トレーサビリティ"));
  assert.match(ja, /`locator\.all\(\)` と `locator\.count\(\)` は待ちません/);
  // all() は Locator の配列、count() は件数を返す。
  assert.match(ja, /`all\(\)` はその時点で一致する要素の Locator の配列を、`count\(\)` はその件数を返します/);
  assert.match(ja, /1 回も走らずに通ります/);
  assert.match(ja, /`await expect\(rows\)\.toHaveCount\(n\)`/);
  // 1 行目だけを待つと、分けて描画する一覧の一部だけを確かめて通る。
  assert.match(ja, /1 行目が見えたことは待つ相手にしません/);
  assert.doesNotMatch(ja, /少なくとも 1 行目が見えること/);
  // 0 件や更新前と同じ件数は読み込む前にも成り立つので、toHaveCount だけでは待てない。
  // 分けて描画する一覧では、期待の件数を途中で一時的に通る。
  assert.match(ja, /`toHaveCount\(n\)` だけで待てるのは、その件数が操作の前には成り立たず、読み込みの途中でも一時的に成り立たないときだけです/);
  assert.match(ja, /途中で成り立たないと言えなければ、一覧全体を読み終えたことを示す表示を先に肯定で待ちます/);
  assert.match(ja, /0 件を期待するときや、更新の前と同じ件数を期待するときは/);
  assert.match(ja, /今回の読み込みが終わったことを示す表示を先に肯定で待ちます。目印は操作の後にだけ出るもの/);
  // 操作の前から出ている件数や空の案内を待つと、再取得の前に通る。
  assert.match(ja, /操作の前から出ている件数の表示や空の一覧の案内は、目印になりません/);
  assert.match(ja, /そのような目印が無ければ、下の「待つ相手になる表示が無いとき」と同じく人に返します/);

  const en = flat(section(read("templates/playwright/README.md"), "## Customising Page Objects", "## Traceability"));
  assert.match(en, /`locator\.all\(\)` and `locator\.count\(\)` do not wait/);
  assert.match(en, /`all\(\)` returns an array of locators for the elements that match at that moment, and `count\(\)` returns how many match/);
  assert.match(en, /never runs/);
  assert.match(en, /`await expect\(rows\)\.toHaveCount\(n\)`/);
  assert.match(en, /Do not wait for the first row only/);
  assert.doesNotMatch(en, /at least the first row/);
  assert.match(
    en,
    /`toHaveCount\(n\)` alone is a wait only when that count cannot hold before the action and cannot hold for a moment while the list is loading/,
  );
  assert.match(en, /When you cannot rule that out, first wait positively for a sign that the whole list has finished loading/);
  assert.match(en, /When the expected count is 0, or the same as before the update/);
  assert.match(en, /first wait positively for a sign that this load finished\. Use a sign that appears only after the action/);
  assert.match(en, /A count or an empty-list message already shown before the action is not a sign/);
  assert.match(en, /return the choice to a person as in "When there is nothing to wait for" below/);
});

test("Playwright 雛形の README は、押しても何も起きないことの確かめ方を書いている", () => {
  const ja = flat(
    section(read("templates/playwright/README_ja.md"), "**押しても何も起きないことを確かめる。**", "**サーバーが断った後"),
  );
  assert.match(ja, /feature が「押せない」ことを期待しているなら、押さずに、押せない形で描かれていることを肯定で確かめます/);
  assert.match(ja, /`toBeDisabled\(\)` が見るのは `disabled` 属性と `aria-disabled` だけ/);
  assert.match(ja, /それだけで押せない証拠にしません/);
  assert.match(ja, /step の文を変える必要があるなら、提案として人に返します（specproof-implement の escalation ①）/);
  assert.match(ja, /目印になる表示を feature に足すか、`@human` にするかを人に返します（specproof-implement の escalation ①・③）/);

  const en = flat(
    section(read("templates/playwright/README.md"), "**Checking that pressing a control does nothing.**", "**Checking the page after"),
  );
  assert.match(en, /When the feature expects that the control cannot be pressed, do not press it; assert positively that it is rendered as not clickable/);
  assert.match(en, /`toBeDisabled\(\)` looks only at the `disabled` attribute and `aria-disabled`/);
  assert.match(en, /not as proof on its own/);
  assert.match(en, /If the step text has to change, propose it to a person \(escalation 1 of `specproof-implement`\)/);
  assert.match(en, /Return the choice to a person: add a visible sign to the feature, or tag the scenario `@human` \(escalations 1 and 3/);
});

test("Playwright 雛形の README は、サーバーが断った後の画面の確かめ方を書いている", () => {
  const ja = flat(
    section(read("templates/playwright/README_ja.md"), "**サーバーが断った後の画面を確かめる", "**読み込み中に、権限で"),
  );
  // 応答は step の本体で、待ち受けは操作の前に始める。画面は拒否の表示を肯定で待つ。
  // 待つ応答は引数で断られる要求に絞る。引数なしの形を残さない。
  assert.match(ja, /断られる要求の URL か条件を渡した `page\.waitForResponse\(\.\.\.\)` の待ち受けを操作の前に始め/);
  assert.match(ja, /引数で絞らないと、無関係な応答の状態コードを確かめてしまいます/);
  assert.doesNotMatch(ja, /waitForResponse\(\)/);
  assert.match(ja, /自己点検の 6/);
  assert.match(ja, /401 と 403 の区別は rationale 文書/);
  assert.match(ja, /拒否を示す表示（エラーのメッセージ・通知）か戻り先の画面を肯定で待ってから確かめます/);
  // 応答だけにする案は確認を減らす変更で、ほかの選択肢と並べて人に返す。
  assert.match(ja, /選択肢を挙げて人に返します（specproof-implement の escalation ①・③）/);
  assert.match(ja, /`@human` か `@out-of-scope`（理由のコメント付き）/);
  assert.match(ja, /最後のものは確認を減らす変更/);
  assert.match(ja, /仕様の根拠が要ります/);

  const en = flat(
    section(read("templates/playwright/README.md"), "**Checking the page after the server refuses", "**Pages that show items by permission"),
  );
  assert.match(en, /Start `page\.waitForResponse\(\.\.\.\)` before the action, with the URL or a predicate that matches the refused request/);
  assert.match(en, /Without that argument the step may check the status of an unrelated response/);
  assert.doesNotMatch(en, /waitForResponse\(\)/);
  assert.match(en, /item 6 of the self-review/);
  assert.match(en, /401 versus 403 belongs in the rationale document/);
  assert.match(en, /wait positively for the sign of the refusal \(an error message or notification\) or for the page the user is sent back to/);
  assert.match(en, /return the choice to a person with the options \(escalations 1 and 3/);
  assert.match(en, /`@human` or `@out-of-scope` \(with a reason comment\)/);
  assert.match(en, /The last one reduces the checks/);
  assert.match(en, /needs a basis in the spec/);
});

test("Playwright 雛形の README は、権限で出し分ける画面の目印を書いている", () => {
  const ja = flat(section(read("templates/playwright/README_ja.md"), "**読み込み中に、権限で", "## トレーサビリティ"));
  assert.match(ja, /権限の判定が済んだことを示す表示を肯定で待ってから/);
  // 目印は権限の情報が届いた後にだけ出るもの。だれにでも出る項目は目印にならない。
  assert.match(ja, /目印は、権限の情報が届いた後にだけ出るものにします/);
  assert.match(ja, /だれにでも出る項目は権限の情報を待たずに出るので、目印になりません/);
  assert.match(ja, /ユーザー名も、権限と同じ応答から出る場合のほかは目印になりません/);
  // 目印が無いときに応答を待って否定を確かめると、描画の前に通る。人に返す。
  assert.match(ja, /画面にそのような目印が無いときは、画面の否定を確かめたことにしません/);
  assert.match(ja, /応答を待って否定を確かめる形で step を書かず、選択肢を挙げて人に返します（specproof-implement の escalation ①・③）/);
  assert.doesNotMatch(ja, /目印を待つより弱いことをレポートに書き/);
  assert.match(ja, /目印になる表示を feature に足す、`@human` か `@out-of-scope`（理由のコメント付き）にする、のどちらかです/);
  assert.match(read("templates/playwright/README_ja.md"), /どの形でも、固定の時間待ちで置き換えません/);

  const en = flat(section(read("templates/playwright/README.md"), "**Pages that show items by permission", "## Traceability"));
  assert.match(en, /wait positively for something that shows the permission check finished/);
  assert.match(en, /Use a sign that appears only after the permissions arrive/);
  assert.match(en, /An item everyone sees renders without waiting for the permissions, so it is not a sign/);
  assert.match(en, /Neither is the user name, unless it comes from the same response as the permissions/);
  assert.match(en, /When the page has no such sign, do not treat the absence on the page as checked/);
  assert.match(en, /Do not write the step as "wait for the response, then check the absence"/);
  assert.match(en, /Return the choice to a person with the options \(escalations 1 and 3 of `specproof-implement`\)/);
  assert.doesNotMatch(en, /weaker than waiting for a sign/);
  assert.match(en, /add a sign to the feature, or tag the scenario `@human` or `@out-of-scope` \(with a reason comment\)\./);
  assert.match(read("templates/playwright/README.md"), /In every case, do not\s+replace the wait with a fixed sleep/);
});

test("Playwright 雛形の README は、storageState を使わない認証にもサーバー側の状態の共有を当てる", () => {
  const ja = flat(
    section(read("templates/playwright/README_ja.md"), "### 保存したログイン状態を共有するシナリオ", "### smoke の実行"),
  );
  assert.match(ja, /`storageState` を使わない認証/);
  assert.match(ja, /専用のペルソナ/);
  assert.match(ja, /秘密情報として扱い/);
  assert.match(ja, /trace に入る点も同じです/);

  const en = flat(
    section(read("templates/playwright/README.md"), "#### Scenarios that share a saved login state", "### 4. (Optional) Create test users"),
  );
  assert.match(en, /Authentication without `storageState`/);
  assert.match(en, /dedicated persona/);
  assert.match(en, /Treat the token as a secret/);
  assert.match(en, /traces record it/);
});

test("traceability の README は、step-order を分けるときの型を書いている", () => {
  const ja = flat(read("packages/traceability/README_ja.md"));
  assert.match(ja, /`step-order` は、1 つのシナリオに「操作して確かめる」が 2 回入っていることが多い/);
  // 分けるのは feature の本文の変更なので、エージェントは提案だけにする。
  assert.match(ja, /分けるのは feature の本文の変更なので、エージェントは提案し、人が決める/);
  // 前の操作は前提の step の本体で行う。操作（もし）に入れない。
  assert.match(ja, /2 つ目のシナリオの `前提` の step の本体で、前の操作と、確かめる画面が開いたことの肯定までを行う/);
  // seed をシナリオごとに分けても、再試行では使い切ったまま。自己点検の 7 を当てる。
  assert.match(ja, /シナリオごとに seed のデータを 1 件ずつ用意する/);
  assert.match(ja, /CI の再試行では、使い切ったデータがそのまま残る/);
  assert.match(ja, /前提の step の本体で試行ごとに状態を作るか戻し/);
  assert.match(ja, /自己点検の 7/);
  assert.match(ja, /`strictFeatureLint` を有効にしたリポジトリでは `--strict` が失敗する/);

  const enText = read("packages/traceability/README.md");
  const en = flat(enText);
  assert.match(en, /A `step-order` warning usually means one scenario acts and checks twice/);
  assert.match(en, /Splitting changes the feature text, so an agent proposes it and a person decides/);
  assert.match(en, /Perform the earlier action in the body of the second scenario's Given step, and assert positively that the screen to check has opened/);
  assert.match(en, /give each scenario its own seed record/);
  assert.match(en, /a CI retry still finds the record used up/);
  assert.match(en, /create or restore the state for each attempt in the body of the Given step/);
  assert.match(en, /item 7 of the `specproof-implement` self-review/);
  assert.match(en, /With `strictFeatureLint` on, `--strict` fails/);
  // 既存の段落の途中に差し込まない（「Likewise」が前の文を指したまま）。
  assert.match(enText, /`possible-contradiction` warnings are printed; `--json` has them all\.\nLikewise at most 20/);
  // 表示の上限の段落の直後に「also leave out」の段落が続く（間に差し込まない）。
  assert.match(enText, /run with --json for the full list\)`\.\n\nThe text output and annotations also leave out/);
  assert.match(enText, /`--strict` fails, so decide on the split and the seed\n  first\.\n\nBecause `unregistered-impl`/);
});
