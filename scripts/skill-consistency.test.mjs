import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const distributions = [".agents/skills", "plugins/specproof/skills"];
const skill = (distribution, name) => read(`${distribution}/${name}/SKILL.md`);

// feature を書く 3 つの skill が、生成ガイドの選び方で食い違わない。同梱のガイドを基本にし、
// idiomGuide は併せて読んで文体と言い回しだけを優先する。雛形は idiomGuide に e2e の README を
// 入れており、そこにはタグ規約などが無いので、idiomGuide だけを読む書き方にしない。
const GUIDE =
  "prompts/system.md` の生成ガイド（`{{config:layout.idiomGuide}}` が設定されている場合はそのファイルも読み、文体と言い回しはそちらを優先）に";
for (const distribution of distributions) {
  test(`${distribution}: feature を書く skill は、idiomGuide を同じ優先順で使う`, () => {
    for (const name of ["specproof-sync", "specproof-new-feature", "specproof-bootstrap"]) {
      const text = skill(distribution, name);
      assert.ok(text.includes(GUIDE), name);
      assert.doesNotMatch(text, /system\.md`（存在する場合）または/, name);
      assert.doesNotMatch(text, /system\.md`（または `\{\{config:layout\.idiomGuide\}\}`/, name);
      assert.doesNotMatch(text, /idiomGuide\}\}` が設定されている場合はそのパス）/, name);
    }
  });

  // 設定のコマンドを実行する 5 つの skill は、同じ前文を持つ。値の引用の規則は、人に渡す場合に
  // 限らず自分で実行する場合にも及ぶ。
  test(`${distribution}: コマンドに入れる値の引用の規則を、コマンドを実行する全 skill が持つ`, () => {
    for (const name of ["specproof", "specproof-sync", "specproof-new-feature", "specproof-bootstrap", "specproof-implement"]) {
      const text = skill(distribution, name);
      assert.match(text, /コマンドに\n入れるときは、人に渡すときも自分で実行するときも単一引用符で囲む。/, name);
      assert.match(text, /含む値はコマンドに入れず、値とともにユーザーに示して扱いを聞く。/, name);
      assert.match(text, /`-` で始まる値も、引用符で囲んでもオプションと\nして読まれるので同じく入れない。/, name);
    }
  });

  // bless を人が行うのは implement の後。sync・new-feature・bootstrap は手順の中で、自分が扱った
  // リンクだけを更新する（docs/methodology.md の「各スキルとマニフェストの関係」）。
  test(`${distribution}: bless の主体を skill ごとに書き分ける`, () => {
    const text = skill(distribution, "specproof");
    assert.doesNotMatch(text, /^- コミット \/ bless は人間。/m);
    assert.match(text, /`specproof-implement` が実装した後のコミット \/ bless は人間。/);
    assert.match(text, /自分が同期・追加したリンクだけを `--link-id` で更新する。/);
  });

  // specproof-check に無い報告を、あるものとして案内しない。
  test(`${distribution}: spec の無いリンクを check が報告するとは書かない`, () => {
    const text = skill(distribution, "specproof");
    assert.doesNotMatch(text, /未アンカー（spec 側 drift 未ガード）」と\n\s*明示報告する/);
    assert.match(text, /spec の無い\n\s*リンクを区別して報告しない/);
  });
}

test("methodology は、implement 以外の skill が自分のリンクを bless すると定めている", () => {
  const text = read("docs/methodology.md");
  assert.match(text, /\| `specproof-sync` \|[^\n]*--link-id <id>`[^\n]*bless \|/);
  assert.match(text, /\| `specproof-implement` \| bless（コミットとともに）は人間が行う \|/);
});

// 同梱の drift-check は最初から --strict で走る。見本の feature を登録していない雛形は、生成直後の
// 検査が失敗する。README がそれを書いていなければ、利用者は最初の PR で理由の分からない失敗を見る。
for (const [adapter, readmes] of [
  ["playwright", ["README.md", "README_ja.md"]],
  ["flutter", ["README.md", "README_en.md"]],
  ["kmp", []],
]) {
  test(`${adapter}: 見本の feature が未登録なら、README が生成直後の失敗と対処を書いている`, () => {
    const manifest = parse(read(`templates/${adapter}/traceability.yaml`));
    const registered = manifest.links.flatMap((link) => link.features ?? []).length > 0;
    assert.equal(registered, readmes.length === 0);
    for (const readme of readmes) {
      assert.match(read(`templates/${adapter}/${readme}`), /`unregistered-feature`/, readme);
    }
  });
}
