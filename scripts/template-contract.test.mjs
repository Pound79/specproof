import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const files = execFileSync("git", ["ls-files", "plugins/specproof/skills"], { encoding: "utf8" }).trim().split("\n").filter((file) => file.endsWith(".md"));
const keys = [...new Set(files.flatMap((file) => [...read(file).matchAll(/\{\{config:([A-Za-z]\w*(?:\.[A-Za-z]\w*)*)\}\}/g)].map((match) => match[1])))];

for (const adapter of ["playwright", "flutter", "kmp"]) {
  test(`${adapter}: skill の参照キーがテンプレートまたは明示済み fallback で解決する`, () => {
    const config = parse(read(`templates/${adapter}/specproof.config.yaml`));
    const missing = keys.filter((key) => {
      if (adapter !== "flutter" && key.startsWith("flutter.")) return false;
      if (
        [
          "agents.codeReviewer",
          "agents.securityReviewer",
          "implement.blastRadiusGlobs",
          "implement.productChanges",
          "commands.productLint",
          "commands.productTypecheck",
        ].includes(key)
      )
        return false;
      const object = key.startsWith("auth.") ? { auth: config.environments[0].auth } : config;
      return key.split(".").reduce((value, part) => value?.[part], object) === undefined;
    });
    assert.deepEqual(missing, [], `Missing keys for ${adapter}`);
    assert.ok(config.projects.length > 0);
    assert.ok(config.env.baseUrl);
    assert.equal(config.strictUnregisteredImpl, false);
    assert.equal(config.strictUnregisteredSpecHeadings, false);
    assert.equal(config.conventions.i18nLintPlugin, "none");
    assert.match(config.conventions.pendingStubBody, /throw /);
    assert.equal(config.runner?.authDir, undefined);
  });
}

test("Claude と Codex の skill 配布物が同期している", () => {
  for (const file of files) assert.equal(read(file.replace("plugins/specproof/skills/", ".agents/skills/")), read(file), file);
});

test("Flutter の宣言キーは setup skill が実ファイルと照合する", () => {
  const config = parse(read("templates/flutter/specproof.config.yaml"));
  const setup = read("plugins/specproof/skills/specproof-setup/SKILL.md");
  for (const key of Object.keys(config.flutter)) assert.ok(setup.includes(`{{config:flutter.${key}}}`), key);
});

for (const adapter of ["playwright", "flutter", "kmp"]) {
  test(`${adapter}: sticky comment は偽マーカーを無視し最新の Actions bot だけ選ぶ`, () => {
    const workflow = read(`templates/${adapter}/github-workflows/specproof-drift-check.yml`);
    const declaration = workflow.match(/const existing = comments[\s\S]*?;/)?.[0];
    assert.ok(declaration);
    const marker = "<!-- specproof-drift-check -->";
    const bot = { type: "Bot", login: "github-actions[bot]" };
    const human = { type: "User", login: "example" };
    const comments = [
      { id: 100, user: human, body: marker },
      { id: 99, user: { type: "Bot", login: "other[bot]" }, body: marker },
      { id: 10, user: bot, body: marker + "\nold" },
      { id: 12, user: bot, body: marker + "\nnew" },
      { id: 30, user: bot, body: "quoted " + marker },
    ];
    const select = new Function("comments", "marker", declaration + "\nreturn existing;");
    assert.equal(select(comments, marker).id, 12);
    assert.equal(select([comments[0], comments[1], comments[4]], marker), undefined);
  });
}

test("警告の JSON 仕様に未実装の heading フィールドを載せない", () => {
  const doc = read("docs/methodology.md");
  // 目印が無いと切り出しが空になり、下の否定の検査が何も見ずに通る。
  const from = doc.indexOf('"warnings": [');
  const to = doc.indexOf('"bothSidesChanged":', from);
  assert.ok(from >= 0 && to > from, "警告の JSON の例が見つからない");
  const warningExample = doc.slice(from, to);
  assert.doesNotMatch(warningExample, /"heading"\s*:/);
});

test("編集範囲の省略には対象ドメインに限定する明示済み fallback がある", () => {
  const skill = read("plugins/specproof/skills/specproof-implement/SKILL.md");
  assert.match(skill, /implement\.blastRadiusGlobs` が未設定なら/);
  assert.ok(skill.includes("対象ドメインに対応する"));
});

test("製品の変更を置く場所の省略は同じブランチに置く明示済み fallback がある", () => {
  const skill = read("plugins/specproof/skills/specproof-implement/SKILL.md");
  assert.match(skill, /`\{\{config:implement\.productChanges\}\}` が未設定か `sameBranch` なら/);
  assert.match(skill, /`separateBranch`/);
});

// page object を持たない構成は layout.pagesDir を書かない。pagesDir を読む skill が、未設定を
// 「必須値の未設定」として止まらず、代わりに読む範囲をリポジトリ内に限っていることを確かめる。
test("pagesDir の省略は page object を持たない構成として扱う明示済み fallback がある", () => {
  for (const distribution of [".agents/skills", "plugins/specproof/skills"]) {
    for (const name of ["specproof-bootstrap", "specproof-sync", "specproof-setup"]) {
      const skill = read(`${distribution}/${name}/SKILL.md`).replace(/\s+/g, " ");
      // page object の有無を pagesDir だけで決めない。fixtures と食い違えば推測せず確かめる。
      assert.ok(
        skill.includes(
          "`layout.pagesDir` は任意。未設定で、`{{config:fixtures}}` にも page object の fixture が無ければ、page object を持たない構成 として扱う。",
        ),
        `${distribution}/${name}`,
      );
      assert.ok(skill.includes("page object の場所を推測せずユーザーに確かめる"), `${distribution}/${name}`);
      assert.doesNotMatch(skill, /未設定は page object を持たない構成という明示済みの意味/);
    }
    // pagesDir を消すのに雛形の page object の fixtures を残すと、以後の skill が毎回確かめに来る。
    const setup = read(`${distribution}/specproof-setup/SKILL.md`).replace(/\s+/g, " ");
    assert.ok(setup.includes("も消すことを同じ提案に含める"), `${distribution}/specproof-setup`);
    // page object でない fixture（world・認証など）まで消さない。
    assert.ok(
      setup.includes("page object でない fixture は残し、ほかに無ければ `fixtures: {}` にする"),
      `${distribution}/specproof-setup`,
    );
    const bootstrap = read(`${distribution}/specproof-bootstrap/SKILL.md`);
    assert.match(bootstrap, /import している、リポジトリ内のソースファイルだけを読む/);
    assert.match(bootstrap, /`\.env\*`・\s*ログイン状態の保存ファイル・`node_modules`・リポジトリの外のパスは読まない/);
  }
});

// この環境では Dart を実行できないため、tool/smoke.dart と suite からタグ式の組み立て部分
// （既定値・検証の正規表現・文字列の補間）を取り出して JS で評価し、テンプレートの設定から
// runner に届くタグ式を求める。組み立ての形が変わったら取り出しが失敗して気づける。
const dartTemplate = (template, values) =>
  template.replace(/\$(\w+)/g, (_, name) => {
    assert.ok(name in values, `未知の補間 $${name}`);
    return values[name];
  });

const flutterSmokeTags = (config) => {
  const launcher = read("templates/flutter/tool/smoke.dart");
  const fallback = launcher.match(/final slow = config\['tags'\]\?\['slow'\] \?\? '([^']+)';/)?.[1];
  // 判定の分岐は JS で書き直して評価するので、Dart 側の条件式そのものも固定する。
  const pattern = launcher.match(
    /\n {2}if \(slow is! String \|\|\n {6}!RegExp\(r'([^']+)'\)\.hasMatch\(slow\) \|\|\n {6}stateTags\.contains\(slow\)\) \{\n {4}throw FormatException\('tags\.slow /,
  )?.[1];
  const states = launcher.match(/const stateTags = \{([^}]*)\};/)?.[1];
  const extraSource = launcher.match(/final extra = projects\.first\['tags'\] \?\? '([^']*)';/);
  const compose = launcher.match(/final tags = extra\.trim\(\)\.isEmpty \? '([^']*)' : '([^']*)';/);
  assert.ok(fallback && pattern && states && extraSource && compose, "smoke.dart の組み立てを読めない");
  assert.match(launcher, /'--dart-define=SPECPROOF_TAGS=\$tags'/);
  const stateTags = [...states.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  const slow = config.tags?.slow ?? fallback;
  if (typeof slow !== "string" || !new RegExp(pattern).test(slow) || stateTags.includes(slow)) {
    throw new Error("tags.slow must be a single non-state tag");
  }
  const extra = config.projects[0].tags ?? extraSource[1];
  return dartTemplate(extra.trim() === "" ? compose[1] : compose[2], { slow, extra });
};

const flutterRunnerTags = (define) => {
  const suite = read("templates/flutter/integration_test/gherkin_suite_test.dart");
  assert.match(suite, /const _tagExpression = String\.fromEnvironment\('SPECPROOF_TAGS'\);/);
  const neverRun = suite.match(/const _neverRun = '([^']+)';/)?.[1];
  const state = suite.match(/final _stateTag = RegExp\(r'([^']+)'\)/)?.[1];
  const compose = suite.match(/tagExpression:\s*_tagExpression\.isEmpty \? _neverRun : '([^']*)'/)?.[1];
  assert.ok(neverRun && state && compose, "suite の組み立てを読めない");
  // 下の JS は suite の拒否条件と _balanced をなぞるので、Dart 側の本体も一致で固定する。
  assert.ok(
    suite.includes(
      [
        "bool _balanced(String expression) {",
        "  var depth = 0;",
        "  for (final char in expression.split('')) {",
        "    if (char == '(') depth++;",
        "    if (char == ')') depth--;",
        "    if (depth < 0) return false;",
        "  }",
        "  return depth == 0;",
        "}",
      ].join("\n"),
    ),
    "suite の _balanced が想定と違う",
  );
  assert.match(
    suite,
    /\n {2}if \(_stateTag\.hasMatch\(_tagExpression\) \|\| !_balanced\(_tagExpression\)\) \{\n {4}throw StateError\(/,
  );
  let depth = 0;
  for (const char of define) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (depth < 0) break;
  }
  if (new RegExp(state).test(define) || depth !== 0) throw new Error("suite rejects SPECPROOF_TAGS");
  return define === "" ? neverRun : dartTemplate(compose, { _tagExpression: define, _neverRun: neverRun });
};

test("Flutter の smoke は設定の tags.slow と projects[0].tags から runner のタグ式を作る", () => {
  const config = parse(read("templates/flutter/specproof.config.yaml"));
  assert.match(config.commands.smoke, /dart run tool\/smoke\.dart integration_test\/gherkin_suite_test\.dart/);
  assert.doesNotMatch(config.commands.smoke, /@slow|SPECPROOF_TAGS/);
  assert.match(read("templates/flutter/pubspec.yaml"), /^dev_dependencies:\n(?: .*\n)*? {2}yaml: /m);

  // 既定の設定は、以前の smoke の define（"not @slow"）と同じ式を渡す。
  assert.equal(flutterSmokeTags(config), "not @slow");
  assert.equal(
    flutterRunnerTags(flutterSmokeTags(config)),
    "(not @slow) and not @draft and not @human and not @out-of-scope",
  );

  const withProject = (tags) => ({ ...config, projects: [{ ...config.projects[0], tags }, ...config.projects.slice(1)] });
  const withSlow = (slow) => ({ ...config, tags: { ...config.tags, slow } });
  assert.equal(flutterSmokeTags(withProject("@admin or @user")), "(@admin or @user) and not @slow");
  assert.equal(flutterSmokeTags(withSlow("@long-running")), "not @long-running");
  assert.equal(flutterSmokeTags({ ...config, tags: {} }), "not @slow");
  for (const slow of ["@red-contract", "@draft", "@first or @second", "not @slow", "@slow\\", "slow", 1]) {
    assert.throws(() => flutterSmokeTags(withSlow(slow)), /tags\.slow/, String(slow));
  }
  // projects[0].tags の状態タグや括弧の崩れは、smoke が組み立てた後に suite が拒否する。
  for (const tags of ["not @red-contract", "@admin)"]) {
    assert.throws(() => flutterRunnerTags(flutterSmokeTags(withProject(tags))), /suite rejects/, tags);
  }
});

test("implement スキルは E2E 側と製品側の検証を取り違えない", () => {
  // テンプレートの commands.lint / typecheck は E2E パッケージを検査する。製品コードを変更する
  // スキルがそれを製品側の検証と報告すると、製品側の lint / 型検査を確認せずに済ませてしまう。
  const skill = read("plugins/specproof/skills/specproof-implement/SKILL.md");
  for (const adapter of ["playwright", "flutter", "kmp"]) {
    const config = parse(read(`templates/${adapter}/specproof.config.yaml`));
    const e2eRoot = config.layout.e2eRoot;
    for (const key of ["lint", "typecheck"]) {
      assert.ok(config.commands[key].includes(`cd ${e2eRoot}`), `${adapter}: commands.${key}`);
    }
  }
  assert.doesNotMatch(skill, /commands\.lint\}\}\s*#\s*製品/);
  assert.match(skill, /\{\{config:commands\.productLint\}\}/);
  assert.match(skill, /\{\{config:commands\.productTypecheck\}\}/);
  assert.match(skill, /未設定なら[^\n]*未検証/);
  const schema = read("docs/config-schema.md");
  assert.match(schema, /`productLint`/);
  assert.match(schema, /`productTypecheck`/);
});

test("オーケストレータの報告も E2E 側と製品側の検証を分ける", () => {
  // implement の結果を中継する上の層で、E2E の lint を製品側の検証として報告させない。
  const skill = read("plugins/specproof/skills/specproof/SKILL.md");
  const handoff = skill.slice(skill.indexOf("**到達した検証**"), skill.indexOf("**決めてほしいこと"));
  assert.match(handoff, /E2E lint（`\{\{config:commands\.lint\}\}`）/);
  assert.match(handoff, /\{\{config:commands\.productLint\}\}/);
  assert.match(handoff, /\{\{config:commands\.productTypecheck\}\}/);
  assert.match(handoff, /未設定なら[^\n]*未検証/);
});

// start から end の手前までを切り出す。どちらかが見つからなければ失敗させ、
// 「見つからずファイル全体を検査して通る」を防ぐ。
const between = (text, start, end) => {
  const from = text.indexOf(start);
  assert.ok(from >= 0, `not found: ${start}`);
  const to = text.indexOf(end, from + start.length);
  assert.ok(to >= 0, `not found after ${start}: ${JSON.stringify(end)}`);
  return text.slice(from, to);
};

test("生成ガイドがドラフトの点検 5 項目を持ち、点検は提案だけにする", () => {
  // 条件の書き方の弱さ（否定だけの確認・値の無い確認など）を、人のレビュー任せにせず
  // AI が提案として挙げる。提案に留め、feature 本文を黙って書き換えない。
  const guide = read("plugins/specproof/skills/specproof-sync/prompts/system.md");
  const section = between(guide, "## ドラフトの点検", "\n---");
  // 各項目は、項目名と提案の要点が表の同じ行にあること（別の節の文言で通らないようにする）
  const row = (name) => section.split("\n").find((line) => line.startsWith(`| ${name} |`)) ?? "";
  assert.match(row("否定だけの確認"), /肯定で確かめる行/);
  assert.match(row("否定だけの確認"), /消さずに残す/);
  assert.match(row("値の無い確認"), /値を推測しない/);
  assert.match(row("統制できない前提"), /`@human`（人が確かめて記録を残す）を提案/);
  assert.match(row("確認を減らす変更"), /`@out-of-scope` に変える/);
  // `@red-contract` を外すと通常の失敗判定に移る（確認は強くなる）。確認を減らす変更とは分け、GREEN の根拠を添えた提案にする。
  assert.doesNotMatch(row("確認を減らす変更"), /`@red-contract` を外す/);
  assert.match(section, /`@red-contract` を外す変更は「確認を減らす変更」に当たらない/);
  assert.match(section, /GREEN の根拠/);
  assert.match(row("確認を減らす変更"), /停止/);
  assert.match(row("権限との矛盾"), /権限の節/);
  assert.match(row("権限との矛盾"), /どちらが正かは決めない/);
  assert.match(section, /点検の結果でドラフトを書き換えない/);
  assert.match(section, /idiomGuide.*を設定していても/);
  // bootstrap と new-feature はシナリオ単位の 4 項目を名前で列挙する。表に行を足すだけでは当たらない。
  assert.match(section, /否定だけの確認・値の無い確認・\s*統制できない前提・権限との矛盾/);
});

test("生成ガイドが feature 単位の認可の点検で欠落・未決・問題なしを区別する", () => {
  // 「無い拒否シナリオ」はシナリオを 1 件ずつ見ても見つからない。feature 全体を権限の節と照合する。
  const guide = read("plugins/specproof/skills/specproof-sync/prompts/system.md");
  const section = between(guide, "## ドラフトの点検", "\n---");
  // 点検の節の中（次の `---` より前）に置く。別の節の文言で通らないようにする。
  const authz = between(guide, "### 認可の点検（feature 単位）", "\n---");
  assert.ok(section.endsWith(authz), "認可の点検がドラフトの点検の節の末尾に無い");
  // 区分の欄の表記を固定する（「欠落なし」のような否定の書き方をさせない）。
  assert.match(authz, /区分の欄には、矛盾・欠落・未決・問題なしのどれか/);
  assert.match(authz, /「欠落なし」のような、区分の否定は書かない/);
  assert.match(authz, /「問題なし」の但し書きは提案の欄に書く/);
  assert.match(authz, /入力不足は feature の行ではなく、報告ごとに 1 回だけ/);
  const row = (name) => authz.split("\n").find((line) => line.startsWith(`| ${name} |`)) ?? "";
  assert.match(authz, /シナリオを 1 件ずつ見るだけでは/);
  assert.match(row("矛盾"), /権限との矛盾/);
  assert.match(row("欠落"), /拒否/);
  assert.match(row("欠落"), /肯定で確かめる/);
  assert.match(row("欠落"), /「決めてほしいこと」/);
  assert.match(row("未決"), /推測で補わない/);
  assert.match(row("未決"), /「やってほしいこと」/);
  assert.match(row("問題なし"), /創作しない/);
  assert.match(row("矛盾"), /同じ指摘を重ねない/);
  assert.match(authz, /範囲の限定[\s\S]*?読み取らない/);
  assert.match(authz, /1 つに特定できるときだけ入力に含める/);
  assert.match(authz, /入力不足/);
  assert.match(authz, /否定だけの確認/);
  assert.match(authz, /rationale doc/);
  assert.match(authz, /製品側のテスト/);
  assert.match(authz, /`feature 名 \/ 区分 \/ 根拠の権限の節 \/ 提案`/);
  // 照合だけで実装の認可を確かめたと読まれないようにする。
  assert.match(row("問題なし"), /spec の権限の節と feature の照合のみ。実装の認可の検証ではない/);
  // 「創作しない」は新規の提案だけに当てる。根拠が消えた既存の拒否は未決にし、削除・緩和の規則に回す。
  assert.match(row("問題なし"), /新規の提案だけ/);
  assert.match(row("未決"), /既存の拒否シナリオの根拠が権限の節から消えた/);
  assert.match(row("未決"), /Step 3 の 5・6/);
  assert.match(authz, /実装・画面・既存 feature から権限を推測して入力にしない/);
  assert.match(authz, /new-feature と bootstrap では、feature を書く元にした spec 文書/);
  assert.match(authz, /対象の spec 文書に権限を決める記述が 1 つも無い/);
  assert.match(authz, /報告ごとに 1 回だけ/);
});

test("生成ガイドは sync での認可の点検の当て方と、当てないものを区別する", () => {
  const guide = read("plugins/specproof/skills/specproof-sync/prompts/system.md");
  const bullet = between(guide, "- 権限の節が drift したリンク:", "\n\n");
  // 「関わる」を、変わった記述と同じ役割・操作・対象の組み合わせとして定義し、判別できないときは安全側に倒す。
  assert.match(bullet, /変わった記述と同じ役割・同じ操作・同じ対象についての点/);
  assert.match(bullet, /判別できないときは関わるものとして扱う/);
  // 範囲の限定・役割の定義・複数の操作に及ぶ規則が変わったときは、それが及ぶ組をすべて関わるものにする。
  assert.match(bullet, /範囲の限定そのものが今回変わったときは、範囲の外の組も関わるものとして扱う/);
  assert.match(bullet, /役割や対象の範囲の定義、複数の操作に及ぶ規則が変わったときは、それが及ぶ組をすべて関わるものとして扱う/);
  assert.match(bullet, /権限の節が drift していないリンクには、sync は認可の点検を当てない。/);
  // spec のみ changed で権限の節に feature を合わせるのは決定表の更新。矛盾の行の「人に尋ねる」は当てない。
  assert.match(bullet, /Step 2 の決定表による更新/);
  assert.match(bullet, /「どちらに合わせるかを人に尋ねる」「提案に留める」は当てない/);
  assert.match(bullet, /権限に関わる行を変えずに停止し、manifest を更新しない/);
  // 停止は今回の drift で変わった記述に関わるものだけ。変わっていない記述の未決は報告して止めない。
  assert.match(bullet, /今回の drift で変わった記述/);
  assert.match(bullet, /変わっていない記述から出る未決は報告するが、それだけでは停止しない/);
  const others = between(guide, "sync は表のほかの項目", "\n");
  assert.match(others, /否定だけの確認・値の無い確認・統制できない前提）は当てず/);
  assert.match(others, /「否定だけの確認にも当たる」も報告しない/);
});

test("bootstrap と new-feature はドラフトの点検を報告の裁定に回し、書き換えない", () => {
  const steps = {
    "specproof-bootstrap": ["あわせて、`../specproof-sync/prompts/system.md`", "\n7. "],
    "specproof-new-feature": ["7. 作成物の一覧", "\n## "],
  };
  for (const [name, [start, end]] of Object.entries(steps)) {
    const step = between(read(`plugins/specproof/skills/${name}/SKILL.md`), start, end);
    assert.match(step, /「ドラフトの点検」/, name);
    assert.match(step, /権限との矛盾/, name);
    assert.match(step, /「認可の点検」/, name);
    assert.match(step, /feature 全体/, name);
    assert.match(step, /「決めてほしいこと」に提案として並べる/, name);
    assert.match(step, /書き換えない/, name);
    assert.match(step, /idiomGuide.*を設定していても/, name);
  }
  // 盲点の自己点検の横断認可は共通の点検に寄せ、他の盲点は残す。
  const blind = between(read("plugins/specproof/skills/specproof-bootstrap/SKILL.md"), "6. **bootstrap の盲点", "あわせて、");
  assert.match(blind, /「認可の点検」/);
  assert.match(blind, /API 契約バリデーション/);
  assert.match(blind, /別エンドポイント／別ページの操作フロー/);
  assert.match(blind, /認可以外のセキュリティ契約（セッション切れの扱いなど）/);
  assert.match(blind, /impl から権限を読み取って拒否シナリオを足さない/);
  // 「観測可能なら feature に追加し」は横断認可には当てない。
  const addRule = between(blind, "上の 3 つは", "\n");
  assert.match(addRule, /観測可能なら feature に追加し/);
  assert.ok(blind.indexOf("横断認可") > blind.indexOf("上の 3 つは"), "横断認可が追加の規則より前にある");
  const orchestrator = read("plugins/specproof/skills/specproof/SKILL.md");
  assert.match(between(orchestrator, "**決めてほしいこと", "**やってほしいこと"), /ドラフトの点検/);
  assert.match(between(orchestrator, "**決めてほしいこと", "**やってほしいこと"), /認可の点検/);
  assert.match(between(orchestrator, "**やってほしいこと", "\n5. "), /権限の節/);
});

test("sync は権限の節が drift したリンクに編集前の認可の点検を当て、報告だけにする", () => {
  const skill = read("plugins/specproof/skills/specproof-sync/SKILL.md");
  const gate = between(skill, "**認可の点検（編集前）**", "\n対象リンクごとに:");
  assert.match(gate, /`entries`/);
  assert.match(gate, /権限の節/);
  assert.match(gate, /feature 全体/);
  assert.match(gate, /矛盾・欠落・未決/);
  assert.match(gate, /報告/);
  assert.match(gate, /推測/);
  assert.match(gate, /Step 2 の決定表/);
  assert.match(gate, /編集を始める前に/);
  assert.match(gate, /編集前ゲートと同じ読み取りの段階で、全対象リンク/);
  assert.match(gate, /停止するときも点検の結果を報告に含める/);
  assert.match(gate, /「どちらに合わせるかを人に尋ねる」「提案に留める」は当てない/);
  assert.match(gate, /未決を含むリンク/);
  assert.match(gate, /権限に関わる行を変えずに停止/);
  assert.match(gate, /今回の drift で変わった記述/);
  assert.match(gate, /変わっていない記述から出る未決は報告するが、それだけでは停止しない/);
  assert.match(gate, /変わった記述と同じ役割・同じ操作・同じ対象についての点/);
  assert.match(gate, /判別できないときは関わるものとして扱う/);
  assert.match(gate, /manifest を更新しない/);
  assert.match(gate, /「欠落（sync で追加済み）」/);
});

test("方法論が権限の節の manifest 登録と sync の起動契機を区別する", () => {
  const methodology = read("docs/methodology.md");
  const review = between(methodology, "### ドラフトの点検", "\n### drift 検知");
  assert.match(review, /認可の点検/);
  assert.match(review, /spec の権限の節と feature の照合で、実装の認可の検証ではない/);
  assert.match(review, /対象の spec 文書に権限を決める記述が 1 つも無/);
  assert.match(review, /決定表による更新/);
  assert.match(between(methodology, "### rationale doc は自動生成しない", "\n### "), /画面から観測できない部分の横断認可/);
  const section = between(methodology, "### 権限の節を各リンクに登録する", "\n### ");
  assert.match(section, /登録済みの見出しと同じレベルの見出しだけ/);
  assert.match(section, /`links\[\]\.spec\[\]`/);
  assert.match(section, /`criteria`/);
  assert.match(section, /登録しただけでは sync は起動しない/);
  assert.match(section, /`strictUnregisteredSpecHeadings: true`/);
  assert.match(section, /他のリンクへの登録漏れは検出できない/);
  assert.match(section, /レビューの承認や動作の確認の証拠ではない/);
});

test("sync は spec の明示が無い確認を減らす変更を行わず停止する", () => {
  const skill = read("plugins/specproof/skills/specproof-sync/SKILL.md");
  const rule = between(between(skill, "### 3. Feature / steps の更新", "### 4. "), "6. **確認を減らす変更", "\n\n");
  assert.match(rule, /spec が明示していない限り行わない/);
  assert.match(rule, /feature \/ manifest を変更せずに停止/);
  assert.match(rule, /`@out-of-scope` に変える/);
  assert.match(between(skill, "| spec のみ changed", "\n"), /Step 3 の 6/);
  const methodology = read("docs/methodology.md");
  assert.match(between(methodology, "| spec のみ changed", "\n"), /確認を減らす更新は spec の明示が要る/);
  assert.match(between(methodology, "### 既存シナリオを削除しない原則", "\n### "), /確認を減らす変更/);
});

// drift-check は PR のコードを checkout し、npm から取ったコードを実行する。そのジョブには書き込みの
// トークンも認証情報も渡さず、コメントを書くジョブは PR や npm 由来のコードを一切実行しない。
const DRIFT_WORKFLOWS = ["playwright", "flutter", "kmp"].map(
  (adapter) => `templates/${adapter}/github-workflows/specproof-drift-check.yml`,
);
const checkoutSteps = (workflow) =>
  Object.values(workflow.jobs).flatMap((job) =>
    (job.steps ?? []).filter((step) => String(step.uses ?? "").startsWith("actions/checkout@")),
  );

for (const file of DRIFT_WORKFLOWS) {
  test(`${file}: 書き込みの権限はコードを実行しないコメントのジョブだけが持つ`, () => {
    const workflow = parse(read(file));
    assert.deepEqual(workflow.permissions, { contents: "read" });
    // `permissions: write-all` のような文字列の指定も書き込みとみなす。
    const writes = (permissions) =>
      typeof permissions === "string"
        ? permissions !== "read-all" && permissions !== "{}"
        : Object.values(permissions ?? {}).includes("write");
    const writers = Object.entries(workflow.jobs)
      .filter(([, job]) => writes(job.permissions))
      .map(([name]) => name);
    assert.deepEqual(writers, ["comment"]);
    const comment = workflow.jobs.comment;
    assert.deepEqual(comment.permissions, { "pull-requests": "write" });
    for (const step of comment.steps) {
      assert.equal(step.run, undefined, `comment job must not run shell steps: ${step.name}`);
      assert.ok(
        /^actions\/(download-artifact|github-script)@[0-9a-f]{40}$/.test(step.uses),
        `comment job may only download the report and post: ${step.uses}`,
      );
    }
    assert.match(String(comment.if), /head\.repo\.full_name == github\.repository/);
    // drift があって drift-check が失敗してもコメントする。取り消しには従う（always() は使わない）。
    assert.equal(comment.needs, "drift-check");
    assert.match(String(comment.if), /!cancelled\(\)/);
    assert.doesNotMatch(String(comment.if), /always\(\)/);
  });

  test(`${file}: report の受け渡し（upload・download・読むファイル名）がそろっている`, () => {
    const workflow = parse(read(file));
    const upload = workflow.jobs["drift-check"].steps.find((s) =>
      String(s.uses).startsWith("actions/upload-artifact@"),
    );
    const download = workflow.jobs.comment.steps.find((s) =>
      String(s.uses).startsWith("actions/download-artifact@"),
    );
    const post = workflow.jobs.comment.steps.find((s) => s.name === "Comment on PR");
    assert.match(upload.with.path, /\/drift-report\.json$/);
    assert.match(post.with.script, /readFileSync\('drift-report\.json'/);
    // ジョブの再実行で同じ名前の artifact を作り直しても失敗しない。
    assert.equal(upload.with.overwrite, true);
    assert.match(String(upload.if), /!cancelled\(\)/);
    // 再実行で今回の report が作られなかったとき、同じ run に残る前回の artifact を名前で拾って
    // 前の結果を表示しない。今回 upload が作った artifact の ID だけを渡し、無ければ取りに行かない。
    const job = workflow.jobs["drift-check"];
    const output = Object.entries(job.outputs ?? {}).find(([, value]) =>
      String(value).includes(`steps.${upload.id}.outputs.artifact-id`),
    );
    assert.ok(upload.id && output, "drift-check must expose the uploaded artifact-id");
    const ref = `needs.drift-check.outputs.${output[0]}`;
    assert.equal(download.with.name, undefined, "download by name can pick up a stale artifact");
    assert.equal(download.with["artifact-ids"], `\${{ ${ref} }}`);
    assert.match(String(download.if), new RegExp(`${ref.replaceAll(".", "\\.")} != ''`));
  });

  test(`${file}: checkout は認証情報を残さない`, () => {
    const steps = checkoutSteps(parse(read(file)));
    assert.ok(steps.length > 0);
    for (const step of steps) assert.equal(step.with?.["persist-credentials"], false);
  });

  test(`${file}: npx は checkout の外で、取得元を固定し、インストールスクリプトを止めて動かす`, () => {
    const workflow = parse(read(file));
    const step = workflow.jobs["drift-check"].steps.find((s) => s.id === "check");
    assert.equal(step["working-directory"], "${{ runner.temp }}");
    assert.equal(step.env?.npm_config_ignore_scripts, "true");
    assert.match(step.run, /npx -y --registry=https:\/\/registry\.npmjs\.org -p @pound79\/specproof-traceability@/);
    assert.match(step.run, /--root "\$GITHUB_WORKSPACE"/);
  });

  test(`${file}: どのジョブにも時間の上限がある`, () => {
    for (const [name, job] of Object.entries(parse(read(file)).jobs)) {
      assert.ok(Number.isInteger(job["timeout-minutes"]) && job["timeout-minutes"] <= 15, name);
    }
  });
}

test("specproof 自身の CI の checkout も認証情報を残さない", () => {
  for (const file of [".github/workflows/ci.yml", ".github/workflows/release.yml"]) {
    const steps = checkoutSteps(parse(read(file)));
    assert.ok(steps.length > 0, file);
    for (const step of steps) assert.equal(step.with?.["persist-credentials"], false, file);
  }
});

// drift-check のコメント投稿スクリプトを、GitHub API を模したオブジェクトで実際に実行する。
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const runCommentScript = async (
  adapter,
  { headSha, currentHeadSha, checkedSha = headSha, headAfterPagination, report, comments = [] },
) => {
  const workflow = parse(read(`templates/${adapter}/github-workflows/specproof-drift-check.yml`));
  const step = workflow.jobs.comment.steps.find((s) => s.name === "Comment on PR");
  const calls = [];
  const github = {
    paginate: async () => {
      if (headAfterPagination !== undefined) currentHeadSha = headAfterPagination;
      return comments;
    },
    rest: {
      issues: {
        listComments: {},
        createComment: async (args) => calls.push(["create", args]),
        updateComment: async (args) => calls.push(["update", args]),
      },
      pulls: { get: async () => ({ data: { head: { sha: currentHeadSha } } }) },
    },
  };
  const context = {
    sha: checkedSha,
    repo: { owner: "o", repo: "r" },
    payload: { pull_request: { number: 7, head: { sha: headSha } } },
  };
  const core = { warning() {}, notice() {}, info() {} };
  const require = (name) => {
    assert.equal(name, "fs");
    return { readFileSync: () => JSON.stringify(report) };
  };
  await new AsyncFunction("require", "core", "github", "context", step.with.script)(
    require,
    core,
    github,
    context,
  );
  return calls;
};

const DRIFT = {
  clean: false,
  driftCount: 1,
  driftLinkCount: 1,
  entries: [{ linkId: "a", side: "spec", path: "docs/a.md", status: "changed" }],
  warnings: [],
  bothSidesChanged: [],
};
const CLEAN = { clean: true, driftCount: 0, driftLinkCount: 0, entries: [], warnings: [], bothSidesChanged: [] };
const BOT_COMMENT = {
  id: 1,
  user: { type: "Bot", login: "github-actions[bot]" },
  body: "<!-- specproof-drift-check -->\nold",
};

for (const adapter of ["playwright", "flutter", "kmp"]) {
  test(`${adapter}: drift-check は同じ PR の古い実行を取り消す`, () => {
    const workflow = parse(read(`templates/${adapter}/github-workflows/specproof-drift-check.yml`));
    assert.match(String(workflow.concurrency?.group), /github\.event\.pull_request\.number/);
    assert.equal(workflow.concurrency?.["cancel-in-progress"], true);
  });

  test(`${adapter}: head が進んだ古い実行はコメントを書かない`, async () => {
    for (const report of [DRIFT, CLEAN]) {
      const calls = await runCommentScript(adapter, {
        headSha: "a".repeat(40),
        currentHeadSha: "b".repeat(40),
        report,
        comments: [BOT_COMMENT],
      });
      assert.deepEqual(calls, []);
    }
  });

  test(`${adapter}: 最新の実行は検査したコミットを本文に示す`, async () => {
    const sha = "c".repeat(40);
    const created = await runCommentScript(adapter, { headSha: sha, currentHeadSha: sha, report: DRIFT });
    assert.equal(created.length, 1);
    assert.equal(created[0][0], "create");
    assert.match(created[0][1].body, new RegExp(sha.slice(0, 7)));
    const updated = await runCommentScript(adapter, {
      headSha: sha,
      currentHeadSha: sha,
      report: CLEAN,
      comments: [BOT_COMMENT],
    });
    assert.equal(updated[0][0], "update");
    assert.match(updated[0][1].body, new RegExp(sha.slice(0, 7)));
  });

  test(`${adapter}: 検査したコミットは report 由来の文字列より前に示す`, async () => {
    // report の文字列が閉じない HTML コメントなどで後続を隠しても、出所の行は残す。
    const sha = "d".repeat(40);
    const [[, { body }]] = await runCommentScript(adapter, { headSha: sha, currentHeadSha: sha, report: DRIFT });
    const checkedAt = body.indexOf(`Checked commit \`${sha.slice(0, 7)}\``);
    assert.ok(checkedAt !== -1 && checkedAt < body.indexOf("docs/a.md"), body);
  });
}

// report の文字列は PR の内容（パス・見出し）から作られ、PR が npm の取得元を差し替えれば report
// 自体も偽造できる。全項目を未信頼として、Markdown・HTML・メンションとして解釈させない。
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// text が、中身のどのバッククォートの並びより長いフェンスで閉じたコードスパンとして本文にあるか。
// 同じ長さの並びが中にあると、そこでコードスパンが閉じて残りが Markdown として解釈される。
const inCodeSpan = (body, text) => {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const match = new RegExp(`(?<!\`)(\`+) ${escapeRegExp(text)} \\1(?!\`)`).exec(body);
  return match !== null && match[1].length > longest;
};
const HOSTILE = {
  clean: false,
  driftCount: 1,
  driftLinkCount: 1,
  entries: [
    {
      linkId: "a`b**c",
      side: "spec\n# side",
      path: "docs/a.md\n## injected <!-- hide",
      heading: "@octocat [x](https://evil.example)",
      status: "changed</details>",
    },
    {
      linkId: "`edge`",
      side: "a``b",
      path: "docs/‮evil﻿.md",
      status: "missing",
    },
  ],
  warnings: [
    { message: "hard @octocat\n# forged", failsUnderStrict: true },
    { message: "advisory </details><img src=x> #1", failsUnderStrict: false },
  ],
  bothSidesChanged: [],
};

for (const adapter of ["playwright", "flutter", "kmp"]) {
  test(`${adapter}: report 由来の文字列は改行を潰したコードスパンに入れ、Markdown として解釈させない`, async () => {
    const sha = "e".repeat(40);
    const [[, { body }]] = await runCommentScript(adapter, {
      headSha: sha,
      currentHeadSha: sha,
      report: HOSTILE,
    });
    for (const text of [
      "a`b**c",
      "spec?# side",
      "docs/a.md?## injected <!-- hide",
      "@octocat [x](https://evil.example)",
      "changed</details>",
      "hard @octocat?# forged",
      "advisory </details><img src=x> #1",
      "`edge`",
      "a``b",
      // bidi 制御文字と BOM は表示順の偽装に使えるので潰す。
      "docs/?evil?.md",
    ]) {
      assert.ok(inCodeSpan(body, text), `${JSON.stringify(text)} must be in a code span:\n${body}`);
    }
    // `<!--` などは文字としてコードスパンの中に残るだけなので、上の検査で足りる。
    assert.doesNotMatch(body, /^#+ (side|injected|forged)/m);
  });

  // npx 自体が失敗すると report は空になる。ジョブは赤でも、前のコミットの clean のコメントを
  // 残さず、取得できなかったことに書き換える。既存のコメントが無ければ何も書かない。
  test(`${adapter}: report を読めなければ既存のコメントを取得失敗の文に書き換える`, async () => {
    const sha = "f".repeat(40);
    const updated = await runCommentScript(adapter, {
      headSha: sha,
      currentHeadSha: sha,
      report: undefined,
      comments: [BOT_COMMENT],
    });
    assert.equal(updated.length, 1);
    assert.equal(updated[0][0], "update");
    assert.match(updated[0][1].body, /^<!-- specproof-drift-check -->/);
    assert.match(updated[0][1].body, /could not be read/);
    assert.match(updated[0][1].body, /Checked commit `fffffff`/);
    const none = await runCommentScript(adapter, {
      headSha: sha,
      currentHeadSha: sha,
      report: undefined,
    });
    assert.deepEqual(none, []);
  });

  test(`${adapter}: コメント探索中に head が進んだら作成も更新もしない`, async () => {
    for (const [report, comments] of [[DRIFT, []], [DRIFT, [BOT_COMMENT]], [CLEAN, [BOT_COMMENT]]]) {
      const calls = await runCommentScript(adapter, {
        headSha: "a".repeat(40),
        currentHeadSha: "a".repeat(40),
        headAfterPagination: "b".repeat(40),
        report,
        comments,
      });
      assert.deepEqual(calls, []);
    }
  });

  test(`${adapter}: 実際に検査した merge commit と PR head を区別する`, async () => {
    for (const [report, comments] of [[DRIFT, []], [DRIFT, [BOT_COMMENT]], [CLEAN, [BOT_COMMENT]]]) {
      const calls = await runCommentScript(adapter, {
        headSha: "a".repeat(40),
        currentHeadSha: "a".repeat(40),
        checkedSha: "c".repeat(40),
        report,
        comments,
      });
      assert.equal(calls.length, 1);
      assert.match(calls[0][1].body, /Checked commit `ccccccc` \(PR head `aaaaaaa`\)/);
      assert.doesNotMatch(calls[0][1].body, /Checked commit `aaaaaaa`/);
    }
  });
}

test("playwright の manifest 雛形の記入例は、リポジトリのルートからのパスで書く", () => {
  // check / update は manifest のパスをリポジトリのルートから解決する。記入例が e2e パッケージからの
  // パス（features/login.feature）だと、利用者がどちらを基準にするか迷い、誤ったパスを書く。
  const template = read("templates/playwright/traceability.yaml");
  const example = between(template, "# Example:", "# ----");
  const paths = [...example.matchAll(/- path: (\S+)/g)].map((m) => m[1]);
  assert.ok(paths.length >= 3, example);
  const feature = paths.find((p) => p.endsWith(".feature"));
  // 記入例は雛形の既定の featuresDir（e2eRoot を含むルートからのパス）と一致させる。
  const config = read("templates/playwright/specproof.config.yaml");
  const featuresDir = config.match(/^\s*featuresDir:\s*"([^"]+)"/m)?.[1];
  assert.ok(featuresDir, "templates/playwright/specproof.config.yaml に featuresDir が無い");
  assert.ok(feature.startsWith(`${featuresDir}/`), `${feature} は ${featuresDir}/ で始まらない`);
  assert.doesNotMatch(paths.join("\n"), /^src\/pages\//m);
  // 既定以外の --dir では例のパスが変わることを書いておく（init は manifest のコメントを書き換えない）。
  assert.match(example, /default layout\.e2eRoot/);
  assert.match(template, /all paths are relative to the repo root/);
  assert.match(template, /e2eRoot/);
});

test("implement は全件 PASS で終えるときも、書いた E2E コードの生成・型検査・lint を通す", () => {
  // RED の基準は step の本体を書いた後に取るので、全件 PASS でも E2E のコードは変わっている。
  const skill = read("plugins/specproof/skills/specproof-implement/SKILL.md");
  const exit = skill.slice(skill.indexOf("5. 全件 PASS なら"), skill.indexOf("3. **実装計画**"));
  assert.ok(exit.length > 0, "全件 PASS の終了の分岐が見つからない");
  for (const key of ["generate", "typecheck", "lint"]) {
    assert.ok(exit.includes(`{{config:commands.${key}}}`), key);
  }
});
