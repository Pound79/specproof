# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.13.1] - 2026-12-28

### Changed

- `specproof-check --since-bless` の git の起動を減らした。履歴の版ごとに起動していた `git show` を、最大 17 版を
  まとめて読む `git cat-file --batch` に替えた。まとめて読めなかった版は、これまでどおり 1 件ずつ読む。全体の
  上限（2,000 回・60 秒）は、まとめて読んだ版も 1 件ずつ数える。出力は変わらない。(#149)
- `specproof-check --since-bless` starts fewer git processes. It used to run `git show` for every version in
  the history and now reads up to 17 versions at a time with `git cat-file --batch`. Versions that cannot be
  read that way are still read one at a time. The overall limits (2,000 calls, 60 seconds) still
  apply, with each version read from a batch counted as one call. The output is unchanged. (#149)
- `specSources` の `paths` を比べるときと記録するときの git の起動を減らした。`paths` 1 件ごとに起動していた
  `git ls-tree` を、1 つのコミットにつき 1 回にまとめる（`paths` が非常に長いときは分ける）。入れ子の `paths`（`docs` と `docs/api` など）は、まとめると
  git が親の行を出さないので、これまでどおり 1 件ずつ読む。判定の結果は変わらない。(#152)
- Comparing and recording the `paths` of `specSources` starts fewer git processes. `git ls-tree` used to
  run once per path and now runs once per commit (split when the paths are very long). Nested `paths` (such as `docs` and `docs/api`) are still
  read one at a time, because git omits the parent's entry when both are passed together. Results are
  unchanged. (#152)
- Playwright 雛形の `@biomejs/biome` を 2.6.11 に上げた。`specproof init` が配る drift-check ワークフロー
  （Flutter・KMP・Playwright）の `persist-credentials: false` のコメントから、checkout が資格情報を置く場所の
  断定を外した。ワークフローの動作は変わらない。(#145, #146)
- The Playwright scaffold uses `@biomejs/biome` 2.6.11. In the drift-check workflows that
  `specproof init` ships (Flutter, KMP, Playwright), the comment on `persist-credentials: false` no longer
  states where checkout stores the credentials. The workflows behave as before. (#145, #146)
## [0.13.0] - 2026-12-18

### Changed

- `specproof-setup` の §7「版を上げるとき」の手順 5 で、Codex の skill の上げ方の案内を改めた。`setup-agent codex` は
  導入先に無いファイルを追加できるが、既にあるファイルはスキップし、`Skipped` は上げる先の版と同じ内容であることを
  意味しない。そこで、上げる先の版を示し、手順 6 と同じ形（リポジトリの外の空の一時ディレクトリ、版とレジストリの
  固定）で `setup-agent codex` を流して `.agents/skills/` の見本を作り、導入先の同じパスのファイルと比べるよう案内する。
  導入先は絶対パスで指し（一時ディレクトリからの相対パスだと見本どうしを比べる）、`.agents` 自体を含めてシンボリック
  リンクが無いことを先に確かめる。未コミットの変更の確認は `git -C <導入先>` で導入先を指す（作業ディレクトリは
  一時ディレクトリのまま）。確かめる順番と各段のコマンドを番号つきで示し、リンク先の無い `.agents` もリンクとして
  止まる。`.agents` が無いときに加え、別の用途の `.agents` だけがあって `.agents/skills` が無いときも新規の導入として
  扱い、`.agents` か `.agents/skills` が通常のファイルなら「比較未完了」とする。すべて同一なら作業は要らない。違うファイルは由来の分からない差として示し、利用者の
  編集をユーザーに確かめてから、編集を保持したまま必要な差分だけを提案する。足りないファイルは承認の後に見本から写す。
  `--force` での一括上書き、導入先にだけあるファイルの削除はしない。片付けるのは記録した見本のパスだけで、見本を
  取得できないときや比べるコマンドが失敗したときは「比較未完了」と報告する。
  手順 5 は案内だけで、エージェントは見本を作るコマンドを流さない。セキュリティモデルの版上げの記述も合わせて直した。
  CLI の挙動は変えていない。
- Step 5 of §7 "upgrading" in `specproof-setup` now explains how to upgrade the Codex skills.
  `setup-agent codex` adds files the repository lacks but skips existing ones, and `Skipped` does
  not mean the file matches the target version. The step names the target version, builds a
  reference copy of `.agents/skills/` by running `setup-agent codex` in a new empty temporary
  directory outside the repository with the version and registry pinned (as in step 6), and
  compares it with the installed files at the same paths. The installed side is given as an
  absolute path (a path relative to the temporary directory would compare the reference with
  itself), and symlinks, including `.agents` itself, are checked first. The check for uncommitted
  changes uses `git -C <target>`, because the working directory stays the temporary one. The checks
  are numbered with their commands, in order, and a dangling `.agents` link also stops as a link. A
  repository with no `.agents/skills`, including one whose `.agents` is used for something else, is
  treated as a new install, and a regular file at `.agents` or `.agents/skills` makes the comparison
  incomplete. When all match, nothing is
  needed. Differences are shown as of unknown origin, the user confirms which are their own edits,
  and only the needed changes are proposed while keeping those edits. Missing files are copied from
  the reference after approval. It does not overwrite with `--force` or delete files that only the
  repository has, cleans up only the recorded reference path, and reports the comparison as
  incomplete when the reference cannot be fetched or the comparison commands fail. Step 5 only gives guidance; the agent does not run the command
  that builds the reference. The upgrade section of the security model is updated to match. The
  CLI behaviour is unchanged.
- `layout.pagesDir` を任意のキーとして文書化した（設定の資料と Playwright の雛形は required としていた）。
  page object を持つ構成では設定し、持たずに step と共通の部品だけで書く構成では書かない。未設定なら
  `specproof-list` は未追跡ページの候補の検出を飛ばす（以前からの動作）。指す先がディレクトリでないときの
  エラーの末尾に、page object が無ければ `layout.pagesDir`（と `--pages-dir`）を消せばよいことを添えた。
  終了コードは 2 のまま。skill は、`pagesDir` が未設定で `fixtures` にも page object の fixture が無いときに、
  page object を持たない構成として扱う。bootstrap は step が import しているリポジトリ内のソースファイルを
  読み、sync は既存の steps の書き方に倣い、setup はキーと、雛形が置いた page object の `fixtures` を消すよう提案する。fixture があるのに未設定なら、
  page object の場所をユーザーに確かめる。
- `layout.pagesDir` is now documented as optional (the config reference and the Playwright
  template marked it required). Set it when the suite has page objects, and leave it out when
  steps use shared helpers instead. When it is unset, `specproof-list` skips untracked-page
  discovery, as it already did. The error for a `pagesDir` that is not a directory now ends with a
  hint to remove `layout.pagesDir` (and `--pages-dir`) when there are no page objects; the exit code
  is still 2. The skills treat a suite as having no page objects when `pagesDir` is unset and
  `fixtures` lists no page-object fixture: bootstrap reads the in-repo source files the steps
  import, sync follows the existing steps, and setup suggests removing the key together with the template's page-object `fixtures`. When a fixture
  exists but `pagesDir` is unset, they ask the user where the page objects are.
- `specproof-setup` の §7「版を上げるとき」に 2 つの手順を足した。手順 6 は、上げる先の版の `specproof init` を
  リポジトリの外の空の一時ディレクトリで流し、雛形と導入済みのファイルの差を示す（導入済みのファイルは書き換えない。
  GitHub の比較の画面は途中で切れることがある）。導入済みの版の雛形とも比べ、利用側の書き換えと雛形の更新を分ける。
  手順 7 は、step や feature を書く規則が足されたとき、その規則を既存の step と feature に当てる監査を提案し、
  確定した修正・判断の要るもの・対象外に分けて報告する。規則は上げる先の版のタグの skill・方法論・traceability の
  README から読み、CHANGELOG の規則が見つからなければ止まる。step が呼ぶ page object・helper と feature も読む
  （追跡済みのソースだけで、`.env*` やログイン状態の保存ファイルは開かない）。確定した修正は承認されたものだけを
  step の本体と画面操作の抽象層に当て、検証ゲートの前に設定のコマンドの確認を取り直す。セキュリティ
  モデルの版上げの記述も合わせて直した。`/specproof` の入口からも案内する。
- Section 7 of `specproof-setup` (upgrading) has two more steps. Step 6 runs `specproof init` of the
  target version in a new empty temporary directory outside the repository and shows how the
  template differs from the installed files, without writing them (GitHub's compare view can
  truncate). It also compares with the template of the installed version, to separate local edits
  from template updates. Step 7 offers, when a release adds rules for writing steps or features, to
  audit existing steps and features against them and to report fixes, items that need a decision,
  and exempt items separately. The rules are read from the skills, methodology and traceability
  README at the target version tag, and the audit stops when a rule the changelog names is not
  found. The audit also reads the page objects and helpers that steps call, and the feature files
  (tracked sources only; never `.env*` or saved login state). Only approved fixes are applied, to
  step bodies and the page-object layer, and the config command review is repeated before the
  verification gates. The security model's description of
  the upgrade procedure is updated to match. The `/specproof` entry point mentions both.

### Documentation

- Playwright の雛形の README に、待つ相手になる表示が無いときの 3 つの形を書いた。feature が押せないことを
  期待するボタンは、押さずに押せない形を肯定で確かめる。サーバーが断った後は、応答を step の本体で確かめ、
  画面の否定は拒否の表示か戻り先を肯定で待ってから確かめる。権限で表示を出し分ける画面は、権限の情報が届いた
  後にだけ出る目印を待つ。目印が無いときは選択肢を挙げて人に返す。あわせて、`locator.all()` と
  `locator.count()` が待たないこと（一覧を読み終えたことを待ってから読む。0 件や更新の前と同じ件数を期待する
  ときは `toHaveCount` だけでは待てない）、`storageState` を使わない認証でも
  サーバー側の状態の共有に気をつけることを書いた。traceability の README には、`step-order` の警告を、前の
  操作の結果が前提になるシナリオで分ける型（前の操作は前提の step の本体で行い、再試行には自己点検の 7 を
  当てる）を書いた。
- The Playwright template README now covers three cases with nothing to wait for after the action:
  a control the feature expects to be unpressable (assert, without pressing it, that it is rendered
  as not clickable), the page after the server refuses (check the response in the step body, then
  wait for the refusal sign or the page the user is sent back to before an absence), and pages that
  show items by permission while loading (wait for a sign that appears only after the permissions
  arrive). Where no sign exists, it lists options for a person to choose. It also says that
  `locator.all()` and `locator.count()` do not wait (wait until the whole list has loaded;
  `toHaveCount` alone is not a wait when the expected count is 0 or unchanged), and that
  authentication without `storageState` still shares server-side state. The traceability README
  shows how to split a scenario flagged by `step-order` when the precondition only exists as the
  result of the earlier action: perform that action in the Given step body, and apply item 7 of
  the self-review for retries.
- roadmap に、版上げと既存の step の監査の改善候補（step の本体の待ち方の検出、リリースごとの「利用側で
  やること」、雛形と導入済みのファイルの差、skill と CLI の版のずれの警告、新しく出た feature lint の警告の
  通知）を載せた。
- The roadmap lists candidate improvements for upgrades and step audits: detecting wait patterns in
  step bodies, a per-release "what consumers need to do" section, a template diff, a warning when
  skill and CLI versions differ, and reporting newly added feature lint warnings.
## [0.12.1] - 2026-12-15

### Documentation

- 導入手順（ルートと CLI の README、Playwright・Flutter・KMP のテンプレートの README）に、生成する
  drift-check ワークフローの動作を書き加えた。同じリポジトリのブランチから出た PR には、結果をコメントで
  投稿し、以後の push ではそのコメントを書き換える。drift も警告も無く、既存のコメントも無いときは投稿しない。
  `pull-requests: write` は `comment` ジョブだけに与え、fork からの PR にはコメントしない。コメントを止めるには
  `comment` ジョブを削除する（`drift-check comment` を必須のステータスチェックにしている場合は、先に外す）。(#138)
- The install guides (root and CLI READMEs, and the Playwright, Flutter and KMP template READMEs)
  now state that the generated drift-check workflow posts the result as a comment on pull requests
  from branches in the same repository and edits it on later pushes. Nothing is posted when there is
  no drift, no warning and no earlier comment. Only the `comment` job gets `pull-requests: write`,
  and pull requests from forks get no comment. Delete the `comment` job to stop the comment (first
  remove `drift-check comment` from the required status checks if it is one). (#138)

## [0.12.0] - 2026-12-15

### Security

- PR と main への push で gitleaks を実行し、checkout したコミットから辿れる履歴の秘密情報を検査する
  （`.github/workflows/secret-scan.yml`）。この公開リポジトリの GitHub secret scanning は提供元の決まった
  形式しか検出しないため、その他の形式を補う。gitleaks はリリースのバイナリを版と SHA-256 で固定し、
  検出した値はログに出さない。リポジトリ内の `.gitleaks.toml`・`gitleaks:allow`・`.gitattributes` では
  検出を消せず、`.gitleaksignore` があると失敗する。既定の規則が外すパス（lockfile、`node_modules/`
  など）と検査しない対象は `docs/quality-gates.md` に記載した。(#133)
- Pull requests and pushes to main now run gitleaks over the history reachable from the checked-out
  commit (`.github/workflows/secret-scan.yml`). GitHub secret scanning on this public repository
  only matches provider patterns, so gitleaks covers other common forms. The gitleaks release binary
  is pinned by version and SHA-256, and detected values are redacted from the log. An in-repo
  `.gitleaks.toml`, `gitleaks:allow` comment or `.gitattributes` cannot suppress a finding, and a
  `.gitleaksignore` fails the scan. The paths the default rules skip (lockfiles, `node_modules/`
  and others) and what is not scanned are listed in `docs/quality-gates_en.md`. (#133)
- PR と main への push で zizmor を実行し、このリポジトリのワークフローと、`specproof init` が配る
  雛形のワークフロー（`templates/*/github-workflows/`）を静的に検査する（`.github/workflows/zizmor.yml`）。
  zizmor は action の SHA で版とハッシュを固定し、オンラインの検査は使わない。リポジトリ内の
  `zizmor.yml` や `.gitignore` では規則を無効にしたりワークフローを外したりできず、PR が置いた
  `pip.py` なども action の中で動かない。(#134)
- Pull requests and pushes to main now run zizmor over this repository's workflows and the
  workflows that `specproof init` ships from `templates/*/github-workflows/`
  (`.github/workflows/zizmor.yml`). The pinned action SHA fixes the zizmor version and hashes,
  online audits are off, an in-repo `zizmor.yml` or `.gitignore` cannot disable rules or hide
  a workflow, and a `pip.py` or similar added by a PR does not run inside the action. (#134)

### Changed

- `specproof-implement` の自己点検に 8 項目目「待ち方と否定の確かめ」を足した（レポートの自己点検も
  8 項目）。固定の時間待ち、1 回だけ読み取った値の比較、結果が出る前の否定の確認、操作の前の画面でも
  成り立つ肯定の確認を、step の本体について確かめる。方法論のバケット A にも、操作の後の
  「表示されない」は結果が出たことを肯定で待ってから確かめると書いた。(#136)
- The `specproof-implement` self-review has an eighth item for waits and negative assertions (the
  report lists eight items). It checks step bodies for a fixed sleep, a comparison of a value read
  once, an absence asserted before the result appears, and a positive assertion that already held
  before the action. The methodology now says to wait for a positive sign that an action finished
  before asserting an absence. (#136)
- Playwright 雛形の README に、要素の探し方の順（role → label → text → test id）と待ち方、保存した
  ログイン状態を共有するシナリオがサーバー側の状態も共有すること（順序や再試行で落ちる原因）と
  その避け方を書いた。(#136)
- The Playwright scaffold README now lists the locator order (role, label, text, test id) and how
  to wait, and explains that scenarios sharing a saved login state also share server-side state,
  which causes order-dependent and retry failures, with ways to avoid it. (#136)
- README に「specproof がやらないこと」を足した（テストランナーを持たない、GREEN を認定しない、
  AI の判断で合否を付けない、落ちたシナリオを期待値を変えて通さない）。方法論には、再生成を禁じる背景になる研究への参照と、
  入力バリエーションが見ない失敗（実装を壊しても落ちないテスト）に対する mutation testing の
  位置づけを足した。(#137)
- The README now has a "What specproof does not do" section (it has no test runner, does not
  certify GREEN, does not let AI judgment set pass or fail, and does not make a failing scenario pass
  by changing what it expects). The methodology now cites research behind
  the regeneration ban and explains where mutation testing fits for the failure that varying inputs
  does not reveal, a test that still passes when the product is broken. (#137)
- `specproof init` が配る drift-check ワークフロー（Flutter・KMP・Playwright）の
  `actions/setup-node` を v7.2.0 の SHA に、Playwright 雛形の `@biomejs/biome` を 2.6.10 に
  上げた。(#130, #131)
- The drift-check workflows that `specproof init` ships (Flutter, KMP, Playwright) now pin
  `actions/setup-node` to the v7.2.0 SHA, and the Playwright scaffold uses `@biomejs/biome`
  2.6.10. (#130, #131)

### Fixed

- `specproof-implement` と `specproof-bootstrap` が案内する E2E の README の節に、KMP の
  「シナリオと根拠を追加する」を足した。プラグインの説明文とキーワードに KMP を足した。(#126)
- `specproof-implement` and `specproof-bootstrap` now point KMP users to the "シナリオと根拠を追加する"
  (Add a scenario and record its source) section of the E2E README. The plugin description and
  keywords now mention KMP. (#126)
## [0.11.0] - 2026-12-04

### Added

- `specproof init --adapter kmp` で、共有 Kotlin モジュール、Android アプリ、日本語の feature、
  Cucumber Android の端末テストを生成できる。既存アプリを登録する手順も掲載した。
  `specproof init --adapter auto` と `specproof detect` は、Kotlin Multiplatform のプラグインを適用した
  Gradle の設定から KMP を候補にする（コメントの中の宣言は数えない）。(#118, #119)
- `specproof init --adapter kmp` scaffolds a shared Kotlin module, an Android app, a Japanese
  feature and a Cucumber Android device test. The adapter guide also covers registering an existing app.
  `specproof init --adapter auto` and `specproof detect` suggest KMP from a Gradle build that applies the
  Kotlin Multiplatform plugin, ignoring declarations inside comments. (#118, #119)
- 設定の `adapter` に `kmp` を指定できる（これまでは設定エラー）。Cucumber Android を使う
  Kotlin Multiplatform の suite の feature を、`specproof-check` と `specproof-stats` が Rule からの
  タグの継承を含む標準の Gherkin の規則で読む。既存の manifest の hash は変わらない。(#117)
- `adapter: kmp` is accepted in the config (previously a config error). `specproof-check` and
  `specproof-stats` read the features of a Kotlin Multiplatform suite that uses Cucumber Android with the
  standard Gherkin rules, including tag inheritance from Rule. Existing manifest hashes are unchanged. (#117)
- `specproof-stats --ci-targets <file>` は、採択済みで機械検証するシナリオ（Examples の各行を含む）を、
  リポジトリに置いた CI の登録の宣言（JSON）と静的に照合する。未登録のシナリオ、宣言に無い feature や
  欠けた feature、タグごとの件数のずれ、二重の割当を報告し、`--json` では `ciTargets` に返す。差は既定では
  表示だけで、`--strict` では終了コード 1 になる。`--github-summary` は同じ結果を GitHub Actions の
  ジョブのサマリーに出す。オプションを付けない集計と JSON は変わらない。テストを実行した結果は判定しない。(#120)
- `specproof-stats --ci-targets <file>` statically compares machine-verifiable, adopted scenarios (each
  Examples row included) with a CI registration declared in a JSON file in the repository. It reports
  unregistered scenarios, unlisted or missing features, per-tag count mismatches and duplicate assignments,
  and `--json` returns them in `ciTargets`. Differences are informational by default; `--strict` exits 1.
  `--github-summary` writes the same result for the GitHub Actions job summary. The census and JSON without
  the option are unchanged. It does not tell whether any test ran. (#120)
- 貢献者向けに PR のレビュー規約（`REVIEW.md`・`REVIEW_ja.md`）を追加した。指摘の重要度と由来、
  リスクに応じたレビュー、最大 3 ラウンドでの受け入れ判定、セッションをまたぐレビュー状態の引き継ぎを定める。
  レビュアーを評価するケースとオフラインの集計（`scripts/review-eval.mjs`）も追加した。配布する
  CLI・skill・雛形の挙動は変わらない。(#121)
- A pull request review policy for contributors (`REVIEW.md`, `REVIEW_ja.md`): finding severity and
  origin, risk-based review, an acceptance verdict within three rounds, and review state carried
  across sessions on the pull request. Reviewer evaluation cases and an offline aggregator
  (`scripts/review-eval.mjs`) are included. The shipped CLI, skills and templates are unchanged. (#121)

### Changed

- **BREAKING**: `specproof-check` は、登録したファイルが UTF-8 として読めないとき、警告 `non-utf8-content` を出す。hash は
  中身を UTF-8 として読んだ文字列から計算するので、読めないバイトだけの書き換えは drift にならない。これまでは
  何も出なかった。`--strict` では失敗になるので、UTF-8 でないファイルを登録している CI は、変換するか登録を
  やめるまで止まる。hash の計算方法と manifest の形式は変わらない。(#125)
- **BREAKING**: `specproof-check` reports the `non-utf8-content` warning for a registered file that is not valid UTF-8.
  Hashes are computed from the content decoded as UTF-8, so a change limited to the undecodable bytes is not
  drift. Nothing was reported before. The warning fails `--strict`, so CI that registers a file that is not
  UTF-8 stops until the file is converted or no longer registered. Hash computation and the manifest format
  are unchanged. (#125)
- **BREAKING**: `specproof-check` と `specproof-stats` は、本文があるのに Feature 行もシナリオも読めない
  feature（英語・日本語以外のキーワードで書き、`# language:` の無いもの）を、0 件として通さずエラーで止める。
  対象は標準の Gherkin の規則で読む adapter（Playwright・KMP）。公開関数 `parseScenarios` も同じ入力で
  例外を投げる。該当する feature は英語か日本語のキーワードで書き直す。manifest の version は変わらない。(#125)
- **BREAKING**: `specproof-check`, `specproof-stats` stop with an error on a feature whose content has no
  Feature line or scenario the scanner can read (keywords of a language other than English or Japanese, with no
  `# language:` line) instead of counting zero scenarios. This applies to adapters read with the standard
  Gherkin rules (Playwright, KMP). The exported `parseScenarios` throws on the same input. Rewrite such a
  feature with English or Japanese keywords. The manifest version is unchanged. (#125)
- **BREAKING**: `layout.implGlobs` と `layout.implExcludeGlobs` は、どのファイルにも一致しない形のパターン
  （先頭・末尾の `/` や `//`、`.`・`..` のセグメント、バックスラッシュ、前後の空白）を設定エラーにする。
  これまでは黙って 0 件一致になり、監査や除外が効いていなかった。(#125)
- **BREAKING**: `layout.implGlobs` and `layout.implExcludeGlobs` reject a pattern that is not a normalized
  repository-relative path (a leading or trailing `/`, `//`, a `.` or `..` segment, a backslash, or leading or trailing whitespace).
  Such a pattern used to match nothing silently, so the audit or exclusion did not apply. (#125)
- **BREAKING**: `specproof-check`・`specproof-update`・`specproof-list`・`specproof-stats` は、値を取る
  オプション（`--root`・`--manifest` など）を 2 回指定するとエラーで止まる。`--link-id` と `--spec-ref` は
  従来どおり重ねて指定できる。重ねて指定している呼び出しは 1 回に直す。(#125)
- **BREAKING**: `specproof-check`, `specproof-update`, `specproof-list` and `specproof-stats` stop with an
  error when an option that takes a value (`--root`, `--manifest`, ...) is given more than once. `--link-id` and
  `--spec-ref` can still be repeated. Pass such an option once. (#125)
- `specproof-list` の候補名は、ファイル名から `candidateSuffix` を除いた残りから作る
  （`company_data_page.dart` は `company-data`。これまでは `company_data_page`）。公開関数 `toDomainName` は
  `_` を `-` にする。`pagesDir` が無いときの
  エラーは、絶対パスではなく設定の値を示す。(#125)
- `specproof-list` suggests a domain name from the file name without `candidateSuffix`
  (`company_data_page.dart` becomes `company-data`, previously `company_data_page`). The exported
  `toDomainName` turns `_` into `-`. The error for a missing
  `pagesDir` shows the configured value, not an absolute path. (#125)
- `specproof init --adapter auto` と `specproof detect` は、Kotlin Multiplatform を適用していない Android
  アプリの `build.gradle` を web backend と読まない。Playwright を選ばず、`--adapter` の明示を求める。(#125)
- `specproof init --adapter auto` and `specproof detect` no longer read the `build.gradle` of an Android app
  without Kotlin Multiplatform as a web backend. They do not pick Playwright and ask for an explicit `--adapter`. (#125)
- `specproof init` は、上書きせずに残した設定の adapter か `layout.e2eRoot` が今回の指定と違うとき、
  stderr に警告を出す（終了コードは変わらない）。(#125)
- `specproof init` prints a warning on stderr when the config it kept names a different adapter or
  `layout.e2eRoot` than the current run. The exit status is unchanged. (#125)
- skill: `specproof-sync`・`specproof-new-feature`・`specproof-bootstrap` は、同梱の生成ガイドを基本にし、
  `layout.idiomGuide` を設定していれば併せて読んで文体と言い回しを優先する（3 つで読み方が食い違っていた）。コマンドに入れる値の引用の規則を、コマンドを
  実行する全 skill に書いた。bless を人が行う範囲（`specproof-implement` の後）と、spec の無いリンクを
  `specproof-check` が報告しないことを、実際の手順と実装に合わせて書き直した。(#125)
- Skills: `specproof-sync`, `specproof-new-feature` and `specproof-bootstrap` follow the bundled generation
  guide and, when `layout.idiomGuide` is set, read it too and prefer it on wording and style. The three skills
  used to disagree. Every skill that runs commands states how to quote
  values placed in a command. The scope of the human bless (after `specproof-implement`) and the fact that
  `specproof-check` does not report links without a spec now match the steps and the implementation. (#125)
- Playwright と Flutter の雛形の README に、見本の feature が未登録のため、生成直後の drift-check が
  `unregistered-feature` で失敗することと対処を書いた。(#125)
- The Playwright and Flutter template READMEs state that the generated drift check fails with
  `unregistered-feature` right after `specproof init`, because the sample feature is not registered, and what to do. (#125)

### Fixed

- `specproof-update --dry-run` は、manifest の中身の検査で拒否される更新（YAML の alias を共有する hash、
  hash 以外が変わる更新）を、成功として表示せずに同じエラーで止める。書き込み先の検査は、従来どおり
  実際の更新だけが行う。(#125)
- `specproof-update --dry-run` stops with the same error as a real run when the manifest content check rejects
  the update: a hash shared through a YAML alias, or a change to anything other than hashes. Checks on the
  write target still run only for a real update. (#125)
- 同じ spec ファイルの節を多数のリンクが参照するときの `specproof-check` / `specproof-update` を速くした
  （参照ごとにファイル全体の見出しを読み直さない）。hash の値は変わらない。(#125)
- `specproof-check` and `specproof-update` are faster when many links reference sections of one spec file.
  Headings are no longer re-read for every reference. Hash values are unchanged. (#125)
- `layout.specHeadingIgnore` の `<path>#<見出し>` は、`#` を名前に含む別のファイルの見出しを外さない。(#125)
- A `<path>#<heading>` entry in `layout.specHeadingIgnore` no longer excludes a heading of a different file
  whose name contains `#`. (#125)
- `specproof init` は、`--adapter`・`--dir`・`--agent` を重ねて指定すると、後ろの値を黙って採らずにエラーで止まる。(#125)
- `specproof init` stops with an error when `--adapter`, `--dir` or `--agent` is given more than once, instead
  of silently using the last value. (#125)
- `specproof-bootstrap` の page object の glob で拡張子の `.` が重なっていた誤りと、`specproof-setup` の
  Flutter の手順にあった未定義の `{{project-name}}` を直した。(#125)
- Fixed a doubled `.` before the extension in the page object glob of `specproof-bootstrap`, and an undefined
  `{{project-name}}` in the Flutter steps of `specproof-setup`. (#125)
- Release ワークフローは、タグの指すコミットが `origin/main` に載っていなければ公開の前に止まる。
  `scripts/release.sh` は、ローカルの `main` に `origin/main` に無いコミットがあれば何も変更せずに止まる。(#125)
- The Release workflow stops before publishing when the tagged commit is not on `origin/main`.
  `scripts/release.sh` stops without changing anything when local `main` has a commit that is not on
  `origin/main`. (#125)
- 貢献者向け: `core.hooksPath` が `scripts/githooks` を指していない clone では、`npm install` が私的な語の
  フックを有効にするコマンドを表示する（設定は変えない）。(#125)
- For contributors: in a clone where `core.hooksPath` does not point at `scripts/githooks`, `npm install`
  prints the command that enables the private-name hooks. It does not change git config. (#125)
- skill の手順の食い違いを直した。設定の解決は `specproof.config.yml` も探し、`specproof-sync` は
  手順に必要な設定だけを解決して、差分とブランチの基点に既定ブランチを使う（`main` に固定しない）。(#122)
- Fixed inconsistent skill instructions. Config resolution also looks for `specproof.config.yml`.
  `specproof-sync` resolves only the settings its steps need, and uses the default branch (no longer
  a fixed `main`) for its diff and branch base. (#122)
## [0.10.0] - 2026-11-26

### Added

- 利用者・貢献者向けの文書を日英の両方で提供し、各文書の冒頭から対訳へリンクした。npm に同梱する
  `cli/README_ja.md` と `packages/traceability/README_ja.md`、`specproof init` が書き出す
  Playwright の `README_ja.md` と Flutter の `README_en.md` を追加した。新しく `specproof init` した
  足場には対訳の README が入る。既存の利用者のファイルは変わらない。(#96, #102, #103, #106)
- GitHub 上の文書に英語版を追加した: 用語集・設定スキーマ・アダプター契約（#95）、セキュリティモデル
  （#101）、方法論（#108）、別リポジトリのバックエンドを使う Playwright CI の手引き（#104）、
  ロードマップ・設計判断と履歴の索引（#107）。貢献手順・リリース手順・セキュリティ窓口・行動規範・
  Issue テンプレートには日本語版を追加した（#99, #100, #101）。`docs/README.md` と
  `docs/README_ja.md` を文書の入口とし、対訳リンクの欠落をテストで検出する。(#107, #113)
- English and Japanese versions of the user and contributor documentation, each linking to its
  counterpart. The npm packages now include `cli/README_ja.md` and
  `packages/traceability/README_ja.md`, and `specproof init` writes the Playwright `README_ja.md`
  and the Flutter `README_en.md`. New scaffolds receive both READMEs; existing files are not
  changed. (#96, #102, #103, #106)
- English versions of the glossary, configuration schema and adapter contract (#95), the security
  model (#101), the methodology (#108), the Playwright CI guide for a backend in another repository
  (#104), and the roadmap, ADR and history indexes (#107). Japanese versions of the contributing,
  release and security policies, the code of conduct and the issue templates (#99, #100, #101).
  `docs/README.md` and `docs/README_ja.md` are the documentation entry points, and a test detects
  missing translation links. (#107, #113)

### Changed

- 互換: manifest v1 で、HTML コメントブロックの中の見出しやコードフェンスが登録した節の開始や終端を変える
  （従来の規則とコメントを考慮した規則で節の範囲が食い違う）とき、`check` と `update` はその節の hash を
  計算せずエラーにする（`update` は manifest を書く前に止まる）。エラーには、ファイル名・節の見出し・参照を
  登録したリンクの id と、同じファイルで見出しやフェンスを隠しているコメントの開始行（先頭の 10 件と参照の
  見出しを含むもの。残りは件数）を出す。対処は
  コメントごとに次のとおり（リスト項目の中のコメントは、下の hazard として拒否する。リスト内のコード例は
  コメントを開始しない）。閉じ忘れたコメント（例: `<!-- todo` の後に `-->` が無い）は、終わるべき位置に
  `-->` を補う。登録した節がまるごとコメントの中にあるなら、manifest からその参照（リンク）を外す。それ以外は、
  コメント内の見出しやフェンスの行を 4 スペース以上字下げするか書き直す。どの場合も、仕様の差分を確かめてから
  対象のリンクを更新する。境界が食い違わない節の hash の値は従来どおり。(#110)
- 互換: 同じ判定で、コメント以外の空行で終わらない HTML ブロック（`<script>`・`<pre>`・`<style>`・`<textarea>`、
  `<?`、`<!` と英字で始まる宣言、`<![CDATA[`）と、コードフェンスも表示上の規則（CommonMark の近似）で読み、
  節の範囲が従来の規則と食い違えば拒否する。HTML を含まない文書も拒否されうる。例えば、番号付きの項目
  `1. ```bash` で開いて 3 スペース字下げした ```` ``` ```` で閉じるフェンスの中の `# comment` の行を、従来の
  規則は見出しと読むので、その項目を含む節は拒否になる。フェンスは CommonMark に合わせて読む: リスト項目の中の
  フェンスは項目の字下げに従い、バッククォートのフェンスの情報文字列にバッククォートがあればフェンスでなく、
  閉じのフェンスの後ろに続いてよいのはスペースとタブだけ（全角スペースなどが続けば閉じない）。単独の CR・
  U+2028・U+2029 は下の hazard として拒否する。リスト項目も CommonMark に合わせて読む: 区切り線
  （`* * *`・`- - -`）、段落の直後の `-`（setext 見出しの下線）と、段落の直後の記号だけの項目はリストを始めず、
  記号だけの項目の後に空行が続くとその項目は終わり、字下げの無い段落の続きの行は項目を終わらせない。引用の
  段落の後の `>` の無い行も、新しいブロックを始めなければ段落の続きとして読む。リスト項目の中のフェンスの閉じ
  （例: `- ` の後に開いたフェンスを 2 スペース字下げした ```` ``` ```` で閉じる）を従来の規則はフェンスの開始と
  読むので、そうした文書では後ろの節も拒否になり、従来 `SECTION_MISSING` だった参照がエラーになることがある。
  エラーには、従来の規則と読み方が違う行（見出しかフェンスの開始・閉じ）を含むブロックだけを開始行で並べ、
  閉じていないブロックには閉じの記号（例: `</script>`・`?>`・```` ``` ````。長いフェンスは記号の数）を示す。
  空行で終わる HTML ブロック（`<div>`・`<details>` などと、完全なタグだけの行）も、空行まで見出しを隠す
  ブロックとして読む。従来の規則だけがフェンスと読む行も、原因の行としてエラーに並べる。
  (#110)
- 互換: 表示上の規則が読み方を決めきれない構文が登録した節に掛かると、範囲を推測せずに拒否する。エラーは
  `cannot determine how this section renders near line N (構文)` で、その行から文書の末尾までに掛かる節が
  対象になる。対象の構文: 引用の中の段落以外のブロック（フェンス・HTML・インデントコード・入れ子の項目・
  `>` の後のタブなど）、GFM の表の後の段落を中断しうる行とリスト項目の中の表、空白や方言で読み方が分かれる
  HTML の行、実装で読み方が分かれるリスト項目（インデントコードの直後や、段落を中断する項目の中の記号だけの
  項目・1 以外の番号の項目）、リンク参照定義になりうる行（`[label]: url`）の後の段落の有無で読み方が変わる行、
  段落の後の 4 列以上字下げしたブロックの開始や `>`（markdown-it は項目・引用の続きや新しいブロックと読む）、
  GFM の脚注の定義になりうる行（`[^label]:`）。
  リスト項目の外の表・引用・HTML の行とリンク参照定義になりうる行は、空行まで（HTML の行のほかは、見出し
  など段落を中断するブロックの行まで）見出しやフェンスになりうる行が無ければ拒否しない。脚注の定義になり
  うる行は、空行を挟んでも、次の見出しの行までそうした行が無ければ拒否しない。HTML ブロックは CommonMark
  0.31、GitHub の cmark-gfm 0.29、markdown-it の 3 つの読み方（`<textarea>`、`<!` と小文字で始まる宣言、
  `<search>`・`<source>` の扱いが違う）でそれぞれ範囲を比べ、どれかが従来の規則と食い違えば拒否する。
  setext 見出しは節の境界にせず、数式などの拡張構文は追跡しない。読み方を決めきれない構文が節の後ろに
  あっても、節の範囲に掛からなければ hash は従来どおり。(#110)
- 互換: 実装ごとの読み方の癖を個別に追わず、実装で読み方が分かれうる次の形（hazard）が出たら、その行から
  文書の末尾までに掛かる節を拒否する（Markdown は前から順に読むので、それより前で終わる節は拒否しない）。
  エラーは `cannot determine how this section renders from line N (種類)` で、種類は固定の語句。
  対象: タブ以外の C0 制御文字（NUL・垂直タブ `\v`・改ページ `\f`・バックスペースなど）・DEL・U+0085・
  U+2028・U+2029 か単独の CR を含む行（実装ごとの扱いを個別に確かめず、すべて対象にする。cmark-gfm は
  `\v`・`\f` を空白として読み、表の区切りの行や HTML のタグの読み方が変わる。単独の CR は CommonMark では
  改行で、従来の規則と行の数え方が変わる。CRLF は読み込みで LF にするので対象外）、記号だけのリスト項目の
  後の空白だけの（空でない）行
  （cmark-gfm 0.29 は項目の続きと読み、後ろの字下げした行を項目の中のブロックにする）、リスト項目の中の
  HTML ブロックの開始（コメントを含む。markdown-it は空行で終える）、65536 文字（UTF-16 の単位）を超える行
  （後戻りでスタックを使い切りうる HTML のタグの正規表現を照合しない）。`--since-bless` でも、hazard が掛かる
  過去の版は bless した版を特定できないとして扱う。リスト項目の中のコメントで見出しを隠していた節や、従来は
  hash を返していたリスト項目の中の HTML ブロックの後ろの節もエラーになる。対処は、文字を消すか空白に
  置き換える（単独の CR は消すか LF にする）、空白だけの行を空にする、HTML ブロックをリスト項目の外へ出す、長い行を分けることで、どの場合も
  仕様の差分を確かめてから対象のリンクを更新する。範囲が食い違うのに原因の行を並べられないエラーは、従来の
  規則と表示上の範囲（行番号）と、閉じの記号の前に終わるブロックの開始行を示す。表示を予測する規則には限界があり、
  GitHub 上での表示との完全な一致は保証しない。規則は過大に拾う側に倒してあり、
  実装が同じに読む形も拒否しうる（例: フェンスの行に ```` ```\b ```` のようなバックスペースを含む README、
  中身のある項目の中の `<details>`）。(#110)
- コメントブロック、上記の HTML ブロック、コードフェンスの中の見出しは、`unregistered-spec-heading` と
  `duplicate-heading` の警告に数えなくなった。コメントアウトした見出しについての、この 2 種類の警告は
  出なくなる。逆に、従来の規則がフェンスと読んでいた行（リスト項目の中のフェンスの閉じ、情報文字列に
  バッククォートを含む行など）の後ろの見出しや、単独の CR の後の見出しが数えられるようになり、未登録の警告が
  増えることがある。(#110)
- 互換: `specproof-check --since-bless` は、bless した版と一致した最も新しい過去の版で、HTML コメントが節の
  境界を曖昧にしているとき（上記の HTML ブロック・コードフェンス・単独の CR などで曖昧なときも同じ）、bless
  した版を特定できないとして扱う。そうした版はコメントの後ろの本文が変わっても同じ hash になり、これまでは
  bless の後に本文を変えた版を bless した版として示していた（差分からその変更が抜けていた）。テキストは
  `blessed version: cannot be identified` と仕様の履歴を手で確かめる案内を出し、コミットごとのまとめでは
  「特定できない」件数として出す。`--json` では `blessedCommit` を `null` にして
  `blessedCommitUnidentified: "html-comment-boundary"` を足し（コメント以外が原因でも、互換のため値の名前は
  このまま）、`sinceBless.notGrouped` に `unidentifiedBlessedVersion` を足した。`notGrouped` のキーを
  列挙して読む利用者は、このキーを足す。specproof-sync の skill は、この件数が 0 でなければ、ほかの
  `notGrouped` と同じく人に返す。コミットごとのまとめは、比べる版のどちらかで節の境界が曖昧なら、ファイルの
  単位でも比べる（これまでは、コメントの後ろの本文だけを変えたコミットが一覧から黙って漏れていた）。
  ライブラリの `computeHeadingSectionHash` には、省略できる第 4 引数（リンクの id。エラー文に使う）を
  足した。(#110)

- Compatibility: with a v1 manifest, `check` and `update` stop before computing a section hash
  when headings or code fences in an HTML comment change the start or end of the registered
  section. A comment inside a list item is a hazard (below): sections reaching it are rejected.
  Code examples inside items do not open comments. `update` leaves the manifest untouched. Unaffected v1 hashes keep their meaning.
- The diagnostic identifies the file, registered heading and link ID, and lists the opening lines
  of comments that hide headings or fences (the first ten plus the one containing the referenced
  heading, with a count for the remainder). Close an unterminated comment at its intended end.
  Remove a manifest reference if its entire section is commented out. Otherwise rewrite or indent
  the heading or fence inside the comment by at least four spaces. Review the spec diff before
  updating the affected link. Headings inside comment blocks no longer trigger
  `unregistered-spec-heading` or `duplicate-heading`. (#110)
- Compatibility: the same check reads other HTML blocks that do not end at a blank line
  (`<script>`, `<pre>`, `<style>`, `<textarea>`, `<?`, declarations starting with `<!` and a
  letter, and `<![CDATA[`) and code fences with a visible rule that approximates CommonMark, and
  rejects a section whose range differs from the v1 rule. Documents without any HTML can be
  rejected too: in a fence opened by the ordered item `1. ```bash` and closed by a fence
  indented three spaces, the v1 rule reads a `# comment` line as a heading, so the section that
  holds the item is rejected. Fences follow CommonMark: a fence in a list item follows the item's
  indentation, a backtick fence whose info string contains a backtick is not a fence, and only
  spaces or tabs may follow a closing fence (a full-width space, for example, keeps it open). A
  lone carriage return, U+2028 and U+2029 are hazards (below). List
  items follow CommonMark too: thematic breaks (`* * *`, `- - -`), a setext underline `-` after a
  paragraph and a marker-only item after a paragraph do not start a list, a marker-only item
  followed by a blank line ends, and an unindented paragraph continuation line does not end the
  item. A line without `>` after a block quote paragraph continues the paragraph unless it starts
  a new block. The v1 rule reads the closing fence of a list item (a fence opened after `- ` and
  closed by a fence indented two spaces) as an opening fence, so later sections in such documents
  are rejected as well, and a reference that used to hash to `SECTION_MISSING` can become an
  error. The diagnostic lists, by opening line, only the blocks that contain a line the two rules
  read differently (a heading, or a fence that opens or closes), and names the closing marker of
  an unclosed block (such as `</script>`, `?>` or ```` ``` ````; a long fence is given as a
  count). HTML blocks that end at a blank line (such as `<div>`, `<details>` or a line holding a
  single complete tag) are read as blocks that hide headings until that blank line. Lines that
  only the v1 rule reads as a fence are listed too. (#110)
- Compatibility: when the visible rule cannot determine how a construct renders and that
  construct reaches the registered section, the section is rejected instead of guessed. The error
  reads `cannot determine how this section renders near line N (construct)` and applies to every
  section that reaches from that line to the end of the file. Such constructs are blocks other
  than plain paragraphs in a block quote (fences, HTML, indented code, nested list items, a tab
  after `>`), a GFM table followed by a line that could interrupt a paragraph or a table inside a
  list item, HTML lines that parsers read differently because of whitespace or dialect, and list
  items that implementations read differently (an empty or non-1 numbered item right after
  indented code or nested in an item that interrupts a paragraph), lines whose reading depends
  on whether a possible link reference definition (`[label]: url`) opened a paragraph, and a
  block start or `>` indented four or more columns after a paragraph (markdown-it reads it as
  continuing the item or quote, or as a new block), and a possible GFM footnote definition
  (`[^label]:`). Outside list items, a table, block quote,
  HTML line or possible link reference definition does not cause a rejection when no line that
  could be a heading or a fence follows before the next blank line (except after an HTML line,
  before a line that starts a block interrupting a paragraph, such as a heading). After a
  possible footnote definition, the same holds up to the next heading, across blank lines.
  HTML blocks are compared under three readings: CommonMark 0.31, GitHub's cmark-gfm 0.29 and
  markdown-it, which differ for `<textarea>`, declarations starting with `<!` and a lowercase
  letter, and `<search>` or `<source>`. A disagreement with the v1 rule under any of them
  rejects the section. Setext headings never end a section, and other extensions such as math
  are not tracked. Constructs that do not reach the registered section leave its hash
  unchanged. (#110)
- Compatibility: instead of modelling each parser's quirks, a set of simple hazards rejects every
  section that reaches from the hazard's line to the end of the file (Markdown is read forward,
  so sections that end earlier are not affected). The error reads
  `cannot determine how this section renders from line N (kind)` with a fixed kind. Hazards: a
  line with a C0 control character other than tab (NUL, a vertical tab `\v`, a form feed `\f`,
  a backspace and so on), DEL, U+0085, U+2028, U+2029 or a lone carriage return (all of them,
  without checking each parser: cmark-gfm reads `\v` and `\f` as whitespace in table delimiter
  rows and HTML tags, and a lone carriage return is a line break in CommonMark that the v1 rule
  does not count; CRLF is read as LF and is not a hazard); a
  non-empty line of only spaces or tabs after a marker-only list item (cmark-gfm 0.29 continues
  the item and puts later indented lines inside it); the start of an HTML block, including a
  comment, inside a list item (markdown-it ends it at a blank line); and a line longer than 65536
  UTF-16 code units (the HTML tag pattern, whose backtracking can exhaust the stack, is not
  matched against it). `--since-bless` also treats a past version that a hazard reaches as one
  whose blessed version cannot be identified. Sections hidden by a comment in a list item, and
  sections after an HTML block in a list item that used to hash, now fail too. Remove the
  character or replace it with a space (remove a lone carriage return or make it LF), empty the
  whitespace-only line, move the HTML block out of the list item, or split the long line, and
  review the spec diff before updating the link. When the ranges differ but no causing line can
  be listed, the error gives both ranges by line number and the opening lines of blocks that end
  before their closing marker. These checks cannot guarantee an exact match to rendering on github.com.
  The rules err on the side of rejecting, so they can reject what every parser reads
  the same way (for example, a README with a backspace in a fence line such as ```` ```\b ````,
  or `<details>` inside a list item with content). (#110)
- Headings inside comment blocks, the HTML blocks above and code fences no longer count for the
  two warnings. Conversely, headings after a line the v1 rule read as a fence (the closing fence
  of a list item, a line whose info string contains a backtick) and headings after a lone
  carriage return now count and can raise new `unregistered-spec-heading` warnings. (#110)
- Compatibility: with `--since-bless`, the most recent historical match cannot identify the
  blessed commit when a comment makes its section boundary ambiguous (likewise for the HTML
  blocks, code fences and lone carriage returns above). The text directs you to review history
  manually. JSON returns `blessedCommit: null`, adds
  `blessedCommitUnidentified: "html-comment-boundary"` to the reference (the value keeps this
  name for compatibility even when the cause is not a comment), and counts it under
  `sinceBless.notGrouped.unidentifiedBlessedVersion`. Update consumers that enumerate the
  `notGrouped` keys. The sync skill requests human review when this count is nonzero.
  Commit grouping also compares the full file if either side has an ambiguous section boundary.
  The library’s `computeHeadingSectionHash` accepts an optional fourth argument, the link ID
  to include in diagnostics. (#110)

- 互換: `specproof-check` / `-update` / `-stats` / `-list` とライブラリの `resolveRepoRoot` / `discoverConfig` が
  リポジトリのルートを探すとき（`--root`（`root`）を渡さないとき）、親へたどる探索を `.git` の項目がある段で
  止める。`specproof init` は実行したディレクトリを使うので変わらない。その段の設定ファイルと manifest は読み、それより上は見ない。チェックアウトの外に置かれた設定で
  ルートを広げさせないため。当たるのは次のとき。
  - git の最上段より上にある `specproof.config.yaml`（`.yml`）・`traceability.yaml` は読まれなくなる。
    git の最上段にマーカーが無ければ、その段を越えない範囲で Git の通常の探索と所有者確認を行う。
    Git が返す作業ツリーのルートがその段と一致する場合だけ、そのパスを末尾の空白も含めて使う。
    bare リポジトリや、`core.worktree` が別の作業ツリーを指す場合は、必要なルートを `--root` で指定する。Git が
    `.git` を退けるとそのパスを示すエラーになり、親を選ばない。取り除く案内は中身の無い `.git`
    （空のディレクトリ・リンク切れ）のときだけで、それ以外は git の終了コードと理由を添え、
    リポジトリと Git の設定を確かめるか `--root` を付けるよう案内する。git を起動できない・応答が
    無いときも `--root` を付けるよう案内する。
    親の Git 環境変数も境界を変えない。上の段の設定を使っていたときは、
    設定を git の最上段に移すか `--root` を付ける。
  - submodule や `git worktree` の中（`.git` が `gitdir: ...` を書いたファイル）から実行すると、その段が
    ルートになる。これまでは上の段の設定ファイル・manifest まで探しに行っていた。
  - 上の段にある旧名の設定ファイル（`bdd-kit.config.yaml` / `.yml`）の改名のエラーが出なくなる。git の
    最上段とその中の旧名は、これまでどおりエラーにする。(#111)

- Compatibility: when no `--root` (library option `root`) is supplied, root discovery for
  `specproof-check`, `specproof-update`, `specproof-stats`, `specproof-list`, `resolveRepoRoot`
  and `discoverConfig` stops at the first directory containing a `.git` entry. It still checks
  that directory for a config or manifest. If neither exists, Git performs its normal repository
  discovery and ownership check within that boundary. The worktree root reported by Git must
  match the boundary, and trailing spaces in its name are preserved. For a bare repository or a
  different worktree selected by `core.worktree`, specify the intended root with `--root`.
  If Git rejects the `.git` entry, the error names it.
  Only an empty `.git` directory or a broken `.git` link is reported as safe to remove; otherwise
  the error adds Git's exit status and reason and asks you to check the repository and your Git
  config, or pass `--root`. If Git cannot be run or does not answer, pass `--root`. Inherited
  parent-repository Git settings cannot redirect this lookup. With no `.git` entry anywhere, the usual
  `git rev-parse --show-toplevel` fallback still applies. `specproof init` continues
  to use the invocation directory.
  - If you relied on a config or manifest above the repository, move it to the repository root
    or pass `--root` explicitly.
  - A submodule or linked worktree uses the directory containing its `.git` file as the boundary.
    Legacy `bdd-kit.config.yaml` / `.yml` files at or below that boundary still trigger the rename
    error. Files above it no longer affect discovery. (#111)

- 互換: `specproof-stats` は、manifest に登録した feature のファイルが見つからないとき、または設定した
  `layout.featuresDir` が無いとき、`--json` の `done` を `false` にする。これまでは `--strict` の終了コード
  だけが 1 になり、`done` は残った feature だけで `true` になりえた。テキスト出力も、そのときは
  `the static half of "done" is met` と言わなくなる（`@red-contract` と禁止タグが 0 件なら、代わりに
  `Feature input is missing` の 1 行を出す）。`done` だけを見て完了を判定していた利用者は、欠落を直すまで
  完了にならない。(#112)

- 互換: `specproof-stats` は、`layout.featuresDir` を設定しているとき、その外に置いて manifest に登録した
  feature も集計する。これまではその外の feature を実在の確認にだけ使い、数えていなかった。そのため
  `totals`・`questions`・`done` と `--strict` の終了コードが変わる。例えば、`featuresDir` の外に
  `@red-contract` を含む feature を登録していると、`--strict` がこれまでの 0 でなく 1 で失敗するように
  なる。(#112)

- 互換: `specproof-stats` は、`--manifest` で指定したファイルが見つからないとき、`--strict` の
  有無にかかわらず終了コード 2 で停止する。指定パスを修正するか、探索ディレクトリだけを集計するなら
  `--manifest` を省略する。(#112)

- Compatibility: `specproof-stats` now counts registered features outside `layout.featuresDir`.
  This can change `totals`, `questions`, and `done`. A pending condition in one of those features now makes
  `--strict` exit with code 1. A missing registered feature or configured directory sets `done` to
  `false` in JSON and prevents the text report from declaring completion. Restore the missing
  input before relying on the completion result. An explicit `--manifest` that cannot be found
  exits with code 2, including without `--strict`. Correct the path or omit the option to count
  the feature directory alone when no manifest exists. (#112)

- 互換: `specproof init` は、リポジトリのルートにある設定を `.yaml`、`.yml` の順に選ぶ。
  選んだパスがシンボリックリンク・ディレクトリなどの通常ファイル以外なら、
  `--force` の有無にかかわらず、足場を書き込む前に停止する。
  既存の設定を引き継ぐにはルートに通常ファイルを置く。(#97)
- Compatibility: `specproof init` now chooses the root configuration in `.yaml`, then `.yml`
  order. If the selected path is a symlink, directory or other non-regular file, initialization stops
  before writing the scaffold, including with `--force`. Use a regular file to retain an
  existing configuration. (#97)

- 互換: Playwright の `test:smoke` は設定の `tags.slow`（既定 `@slow`）をタグ単位で除外する。
  以前の `--grep-invert @slow` が除外していた、似た名前のタグやタイトルも実行対象になる。
  `test:smoke` は `scripts/smoke.mjs` から bddgen と Playwright の両方に `SPECPROOF_SMOKE=1` を
  渡す。直接起動するときは両方にこの変数を指定する。smoke 用の生成先は project ごとに
  `.features-gen-smoke/` 以下へ分け、通常実行や IDE が使う `.features-gen/` を保つ。
  snapshot は通常実行と同じ比較元を使い、project や全体に指定した `snapshotDir` も引き継ぐ。
  既定の比較元が `.features-gen/` の外を指す project 名は smoke でエラーになる。
  不正な `tags.slow` は通常実行でも設定読み込み時にエラーになる。(#109)
- Compatibility: Playwright smoke runs exclude the configured `tags.slow` (default `@slow`) as
  an exact Gherkin tag. Similar tags and scenario titles previously filtered by
  `--grep-invert @slow` can now run. `test:smoke` uses `scripts/smoke.mjs` to pass
  `SPECPROOF_SMOKE=1` to both bddgen and Playwright. Set the variable on both commands when
  running them directly. Smoke files are generated per project under `.features-gen-smoke/`,
  preserving `.features-gen/` for regular runs and IDEs. Each project shares its snapshot
  baselines with regular runs, including project-level and global `snapshotDir` settings. Smoke
  rejects project names that would put the default baseline outside `.features-gen/`. Invalid
  slow-tag settings now fail configuration loading even outside smoke runs. (#109)
- 互換: Flutter の `commands.smoke` は `dart run tool/smoke.dart` を使う。ホストで
  `tags.slow` と先頭 project の `tags` を組み合わせ、Gherkin 式を `flutter test` へ渡す。
  `projects[0].tags` の既定は空になり、追加で必要な条件だけを指定できる。(#109)
- Compatibility: the Flutter smoke command now uses `dart run tool/smoke.dart` on the host. It
  combines the slow-tag exclusion with the first project's tags and passes the Gherkin expression
  to `flutter test`. The default `projects[0].tags` is now empty; use it for additional
  filters. (#109)
- 互換: 導入済みの Playwright 足場は、テンプレートから `package.json` の `test:smoke`、
  `scripts/smoke.mjs`、`playwright.config.ts`、`src/config/specproof-config.ts` の変更を取り込み、
  `.features-gen-smoke` を E2E パッケージの `.gitignore` と `tsconfig.json` の除外に追加する。
  Flutter は `commands.smoke` と `tool/smoke.dart` を取り込む。
  `integration_test/gherkin_suite_test.dart` の状態タグ判定も更新し、`@human-review` などの
  独立したタグが `@human` と誤認されないようにする。`pubspec.yaml` の
  `dev_dependencies` に `yaml` を追加する。元の `not @slow` が残ると、`tags.slow` を変更しても
  `@slow` が追加で除外されるため、意図する project 条件だけを残す。(#109)
- Compatibility: for existing Playwright scaffolds, port the template's `test:smoke` script,
  `scripts/smoke.mjs`, `playwright.config.ts` and `src/config/specproof-config.ts`. Add
  `.features-gen-smoke` to the E2E package's `.gitignore` and TypeScript exclusions. For Flutter,
  update `commands.smoke`, add `tool/smoke.dart` and add `yaml` to `dev_dependencies`. Update the
  state-tag check in `integration_test/gherkin_suite_test.dart` so tags such as `@human-review`
  remain distinct from `@human`. Remove the
  old `not @slow` project filter unless it should keep excluding `@slow` even after `tags.slow` is
  renamed. (#109)

- 互換: `cli/README.md`・`packages/traceability/README.md`・Playwright の雛形の `README.md` に混在して
  いた日本語の記述を同じ場所の `README_ja.md` へ移し、`README.md` を英語に統一した。skill は
  `layout.e2eReadme` の節を、Playwright では英語の見出し（例: 「Choosing a workflow」）、Flutter では
  従来の日本語の見出しで示し、両方を併記する。既存の Playwright 足場の README は従来の日本語の見出しの
  ままで、skill が併記する日本語の見出しと同じ名前の節が対応する。英語の見出しに揃えるには、雛形の
  `README.md` と `README_ja.md` を取り込む。(#96, #102, #106)
- Compatibility: the Japanese text that was mixed into `cli/README.md`,
  `packages/traceability/README.md` and the Playwright scaffold's `README.md` moved to `README_ja.md`
  beside each, leaving `README.md` in English. Skills name `layout.e2eReadme` sections by English
  headings for Playwright (for example "Choosing a workflow") and by the existing Japanese headings
  for Flutter, listing both. An existing Playwright scaffold's README keeps the earlier Japanese
  headings, which match the Japanese headings the skills list. To use the English headings, port
  the template's `README.md` and `README_ja.md`. (#96, #102, #106)
- `specproof init` が書き出す drift-check ワークフローの PR コメントは、drift の対処として、影響する
  リンクを確かめてから `specproof-update --link-id <id>` で更新するよう案内する。助言だけの警告には
  `strictFeatureLint` と、人の判断が要る警告もあることを示す。既存の利用者のワークフローは変わらない。
  (#105)
- The drift-check workflow written by `specproof init` now tells PR authors to review each affected
  link and run `specproof-update --link-id <id>`. Its advisory message also mentions
  `strictFeatureLint` and that some advisories always need human judgment. Existing workflows are not
  changed. (#105)

### Fixed

- 既存の設定が `specproof.config.yml` だけなら、その隣に優先順位の高い `.yaml` を作らず、
  `.yml` を保持する。`--force` を付けた場合はその `.yml` を更新する。
  両方あるときは `.yaml` を対象とし、初期化後の案内には選んだ名前を表示する。(#97)
- When only `specproof.config.yml` exists, initialization preserves it and avoids creating a
  higher-priority `.yaml` alongside it. With `--force`, it updates the existing `.yml`.
  When both exist, it targets `.yaml`. The next-steps message names the selected file. (#97)
## [0.9.0] - 2026-11-24

### Security

- `specSources[].ref` を、取り込み元に置かれた同じ名前のタグで乗っ取られないようにした。これまでは `ref` を短い
  名前のまま git に渡していたため、git の名前の探索（`refs/tags/<名前>` が `refs/heads`・`refs/remotes` より先）で、
  取り込み元に `origin/develop` などの名前のタグがあると、`specproof-update --record-spec-source` はタグのコミットを
  記録し、`specproof-check --spec-sources` もタグのコミットと比べた（ブランチが先に進んでも `current` と言った）。
  今は、commit id はそのコミット、`refs/` で始まる完全な名前はその ref だけ、それ以外は `refs/remotes/<ref>`、
  `refs/heads/<ref>` の順に、名前が完全に一致する ref だけを読む。commit id（設定の `ref` と manifest の記録）は、
  解決した id が書いた値（大文字は小文字にそろえる）と同じときだけ使う（リポジトリの形式と桁数が合わない hex は、git が名前として探して同じ
  名前のタグを読むため）。`docs/config-schema.md` の、取り込みのコマンドを
  `ref` から読む形にするときの手引きも、同じ決め方に直した（`rev-parse` に `<ref>` を直接渡さない）。(#90)

### Changed

- 互換: `specSources[].ref` の短い名前は、タグとして解決しなくなった。短い名前のタグ（例: `ref: v1.2`）を使って
  いた設定は、記録で「解決できない」として失敗し、check では `spec-source-unresolved` の警告を出して比べない
  （下の項目）。`ref: refs/tags/v1.2` と書き換える。`HEAD`・短縮したコミット id・`heads/<名前>`・
  `tags/<名前>` の形も解決しなくなったので、ブランチの名前・完全な ref 名・40 桁（64 桁）の commit id に書き換える。同じ短い名前でローカルのブランチ
  （`refs/heads/<ref>`）とリモートのブランチ（`refs/remotes/<ref>`）が両方あるときは、これまでのローカルの
  ブランチでなく、リモートのブランチを読む。記録で失敗したときのメッセージに、読んだ ref の名前と
  タグの書き方を出す。(#90, #94)

- 互換: `specproof-check --spec-sources` は、取り込み元のディレクトリはあるのに確かめられないとき、黙って飛ばさず
  新しい種類 `spec-source-unresolved` の参考の警告を 1 行出す。上の `ref` の書き換えが要る設定で、上げた後に
  取り込み直しの合図（`spec-source-outdated`）が出なくなったことに気づけるようにするため。当たるのは、`ref` を
  解決できない（短い名前のタグ・`HEAD`・短縮した commit id・打ち間違い・fetch していないブランチ。調べた ref の
  名前とタグの書き方を出す）、記録したコミットが取り込み元に無い（fetch していない・浅い clone・履歴の書き換え）、
  `repo` を取り込み元として読まない（実体の `.git` が無い・持ち主が違う・`git worktree`・部分 clone。どれに当たったかは
  分けず `docs/config-schema.md` の条件を案内する）、git が途中で読めないとき。`repo` のパスが無いとき（取り込み元を
  checkout していない PR の CI など）は、これまでどおり何も出さない。`--strict` でも失敗せず、終了コードは変わらない。
  `--json` の `specSources` の `unavailable` の項目に `reason`（`source-missing` / `source-unreadable` /
  `ref-unresolved` / `recorded-missing` / `read-failed`）を足した。`kind` で警告を絞っている利用者は、
  `spec-source-unresolved` を拾うよう足す（既存の `spec-source-outdated`・`spec-source-unrecorded` の意味は変えて
  いない）。specproof-sync の skill は、この警告があれば取り込みも clean での終了もせず人に返す。(#94)

- Playwright の雛形の README の「テストの前に環境を確かめる」の例に、0（画面と API の URL が手元（ループバック、
  または `E2E_PREFLIGHT_ALLOWED_HOSTS` に書いたホスト）を指しているかを、要求を送る前に確かめる）と、7（seed が
  書いた JWT の期限が、`E2E_RUN_BUDGET_MINUTES` の所要時間より前に切れないか）を足した。0 はどの project の
  `baseURL` も確かめる。6 の行き先の確認のブラウザは、Service Worker を使わせず、手元の外への要求を送らずに
  止め、開く画面を温める要求は転送を追わない（止まらないもの: WebSocket、手元の URL が返す転送の先）。3 に、Next.js の App Router ではビルド ID が HTML の中の RSC の
  payload に入り `/_next/static/<id>/` のパスには出ないことを書き、どの確認を残すかの目安を足した。雛形のファイルは
  増やしていない。新しく `specproof init` した README にはこの例が入る。既存の利用者のファイルは変わらない。(#93)

- 互換: `specproof-check` のテキスト出力と注釈（`--github-annotations`）は、テストや生成物に見えるファイル
  （`*.test.*`・`*.spec.*`・`__tests__/`・`__mocks__/`・`*_test.dart`・`*.g.dart`・`*.freezed.dart`・`*.mocks.dart`）の
  `unregistered-impl` を既定で一覧に出さず、件数と戻し方を 1 行で出す（注釈では 1 件の注釈）。先頭の件数のまとめもそれを除いて数える。
  これまでどおり一覧に出すには `--include-tests` を付ける。`--json` の `warnings` と終了コードは変わらない。
  `strictUnregisteredImpl: true` で `--strict` の失敗の理由になるときは、これまでどおり一覧に出す。(#92)
- `specproof init` が置く `specproof.config.yaml` に、`layout.implExcludeGlobs` の典型（Playwright: `__tests__`・
  `__mocks__`・`*.test.*`・`*.spec.*`、Flutter: `*_test.dart`・`*.g.dart`・`*.freezed.dart`・`*.mocks.dart`）を書く
  ようにした。新しく init した設定だけが変わり、既存の設定は変わらない。(#92)

- specproof-implement の自己点検の 7（状態を使い切るシナリオ）に、対象の選び方（操作の動詞でなく「その操作の後、
  同じシナリオがもう一度は成り立たないか」。参加・通報・印を付ける更新・名前や本文を変える更新も当てはまり、
  毎回新しい値で作るもの・断られて何も変わらないもの・失敗しても次の試行の前に状態が戻ることを確かめたものは
  対象外。最後の step で戻すだけのものは対象に残す）と、前提を画面で確かめられない
  ときにシナリオごとの印で止める形で守ること（印を残すのは確定の操作の直前、鍵は再試行と run をまたいで同じ値、
  1 シナリオに 1 つまで、守れないもの）を足した。Playwright の雛形の README に、その例（`guardSeedData`・step・
  seed で印を消すスクリプト）の節「状態を使い切るシナリオのガード」を足した。雛形のファイルは増やしていない。
  新しく `specproof init` した README にはこの節が入る。既存の利用者のファイルは変わらない。(#91)
## [0.8.0] - 2026-11-21

### Added

- 写した仕様の取り込み元を設定の `specSources`（`name` / `repo` / `ref` / `paths` / `specDir` / `importCommand`）に
  書けるようにした。`specproof-update --record-spec-source <name>` が、取り込み元のチェックアウトで `ref` が指す
  コミットを manifest の `specSources` に記録し、`specproof-check --spec-sources` は取り込み元の `ref` が記録した
  コミットから `paths` の中で進んでいれば（今の ref に無ければ）`spec-source-outdated`、記録が無ければ
  `spec-source-unrecorded` を参考の警告として出す（`--strict` でも失敗しない。`--json` には `specSources` を足す）。
  取り込み元が手元に無い環境では警告を出さずに飛ばし、fetch もしない。`--spec-sources` を付けなければ取り込み元を
  読まず、PR の CI で PR が指すディレクトリの git を起動しない。`importCommand` は CLI では実行せず、sync の skill が
  毎回、人の承認を得てから実行する。設定に `specSources` が無ければ、出力も manifest も変わらない。
  記録の前に、取り込み元の HEAD と `ref` で `paths` の中身を比べ、違えば何も書かずに失敗する（取り込みのコマンドが
  作業ツリーから写していて取り込み元が別のブランチのままだと、記録と写した中身が食い違うため）。取り込みのコマンドが
  `ref` から読む形なら `--allow-head-mismatch` で記録できる。HEAD を解決できないときも記録しない。コミットして
  いない変更は見ない。`docs/config-schema.md` に、取り込みのコマンドを `ref` から読む形にするときに守ること（CLI と
  同じ制限で git を起動する、コミット id を 1 度だけ決める、通常のファイルだけを写し `..`・`.git` を含むパスで止める、
  `cat-file blob` で読む）と、`git worktree` の作業ツリーを `repo` に使えない理由を書いた。(#81, #86)
- `--since-bless` と取り込み元の git は、transport を禁じ（`protocol.allow=never`）、受け継いだ `GIT_DIR` などの
  環境変数を消して起動する。(#81)
- 取り込み元の `paths` に明示したファイルは、中身（object id）と mode（通常のファイル・実行できるファイル・
  シンボリックリンク）を合わせて比べる。通常のファイルの中身とシンボリックリンクの指す先の文字列が同じだと
  object id も同じになるため。ディレクトリやリポジトリ全体の比べも mode の違いを含む（tree の id に含まれる）。
  mode だけが変わったとき（実行ビットの付け外しを含む）も `spec-source-outdated` になる。同じ名前のエントリが
  重複した壊れた tree は、比べずに読めないもの（`unavailable`）とする。(#88)
- `specproof-check --since-bless` が、drift した参照を、bless した版の後にそれを変えたコミットごとにまとめて
  出すようにした（`Changes since bless, by commit`）。HEAD の first-parent の列で辿るので、PR のマージや squash の
  コミットが 1 件として、件名（PR の番号を含むことが多い）と一緒に出る。spec の見出しの参照は節の単位で、
  ほかはファイルの単位で、そのコミットで変わったものだけを割り当て、bless した版を持ち込んだだけのマージは
  外す。コミットしていない変更は `(uncommitted)` にまとめる。`--json` には `sinceBless`（`commits`・`uncommitted`・
  `notGrouped`・`incomplete`）を足した。既存のキーは変えず、`--since-bless` を付けないときの出力も変わらない。
  git の起動の上限（2,000 回・60 秒）は bless した版の探索と共有する。(#79)
- `--since-bless` の git は、利用者やリポジトリの設定の署名の検証（gpg）・`log.follow` を切り、作業ツリーの中の
  bare リポジトリを暗黙に見つけないようにした。(#79)

- シナリオが仕様の未決の問いに依存していることを表す `@question:<ID>` タグを決め、`specproof-stats` が問いの
  ID ごとに、依存するシナリオの数と feature を出すようにした（テキストの「Open spec questions」、`--json` の
  `questions: [{ id, scenarios, features }]`）。Feature・Rule に付けたタグは配下に継承する。状態タグではないので、
  実行と done の判定は変えない。既存のキーは変えない。生成ガイドのタグ規約にも書いた。(#80)

- 前提の状態を操作で使い切るシナリオ（未読を開くと既読になる、など）の扱いを足した。seed が run ごとに 1 回しか
  入らないと、CI の再試行で前提が成り立たず、期待する要求を待って理由の分からない時間切れになる。
  `specproof-implement` の自己点検に 7 項目目「状態を使い切るシナリオ」を足し（レポートの自己点検も 7 項目）、
  前提の step の本体で試行ごとに専用の状態を作ること、作れなければ操作の前に前提を確かめて理由付きで止めることを
  確かめる。生成ガイドの「ドラフトの点検」の「統制できない前提」に、この種のシナリオと提案（前提の step で状態を
  明示する・試行ごとか専用の seed で状態を作る）を足した。提案だけで、feature と共有の seed は変えない。
  `docs/methodology.md` にも同じ規則を足した。(#78)

- `docs/playwright-ci.md` に「キャッシュは読むだけにする」の節を足した。別のブランチを流すときは、入力で
  ブランチを指定せず、run の ref をそのブランチにして起動する。入力で指定する作りでは、ジョブの中のコードが
  cache に直接書けること、Environment の制限が効かないこと、印を付けないことを書いた。依存のキャッシュは
  `actions/cache/restore` で読むだけにし、`actions/setup-node` には `package-manager-cache: false` を付ける。(#77)
- 同じ手引きに、流したかの印の 2 つの付け方（通ったときだけ・落ちても付ける）とそれぞれの注意、画面のビルドの
  設定を雛形からコピーしてからビルドすること、E2E の前に E2E 側の Node の版を入れ直すことを足した。骨組みの例は、
  印の保存を checkout しない別のジョブ（`mark`）に移した。(#77)
- 同じ手引きに、落ちた run の `test-results/` を短く残す条件付きの例外を足した。認証情報とセッションが実行ごとに
  作って捨てるもので、鍵をテストのプロセスに渡さず、データは合成で DB も捨て、公開リポジトリでないときだけ。
  既定の「trace を上げない」は変えず、雛形の README と `playwright.config.ts` のコメントから例外を参照した。(#77)

- Playwright の雛形の README の「テストの前に環境を確かめる」に、確認の例を 2 つ足した。5 は、
  `E2E_API_MAX_RESPONSE_MS` を設定したときだけ、温めた後のヘルスチェックを 3 回計り、上限を超えたら
  「バックエンドが遅い」で止める（ヘルスチェックが 200 でも全要求が遅く、待ちの上限を超えて落ちる崩れを拾う）。
  6 は、`E2E_EXPECT_API_ORIGIN` を設定したときだけ chromium で `baseURL`（または `E2E_API_PROBE_PATH`）を開き、
  画面がその origin に fetch / xhr を送るかを確かめる（ビルドに埋め込む API の URL が空のまま作られ、画面が
  自分自身に要求を送る崩れを拾う）。どちらも新しい変数を設定したときだけ動くので、既存の例を写して使っている
  利用者の動きは変わらない。例の要求が届かないときの文は、URL のパスとクエリを写さず origin だけを出すようにした。(#76)

- `specproof-update --spec-ref '<path>#<見出し>'` を足した。その仕様の節の spec 側の hash だけを、それを参照する
  全リンクで取り直す。共通の決まりを書いた 1 つの節を多くのリンクが参照していると、関係の無い決まりを 1 つ
  足しただけで全リンクが drift し、リンクごとに bless し直すしかなかった。impl も drift したリンクは、spec 側だけを
  bless すると「spec と impl の両方が変わった」の信号が消えるので、書き換えずに飛ばし、終了コードを 1 にする
  （impl の判定は check と同じで、無くなったファイルも drift と数える）。
  manifest に保存した参照は空白を残したまま照合し、旧形式の見出しや空白で区別されるファイルを取り違えない。
  `#` の前後に空白のある指定は、似た名前の別の節を選ばずに失敗する。
  深さの違う同名の節に当たる指定や、bless した版がリンクごとに違う（`PENDING` を含む）ときは、何も書かずに
  失敗する。`check` は、同じ節が 2 つ以上のリンクで drift したときに Next でこの形を示す。ライブラリには `specRefs` と
  結果の `skipped`（`specRefs` を指定したときだけ）を足した。sync の skill にも使う条件を書いた。(#72)

- `docs/playwright-ci.md` に、別のリポジトリのバックエンドが要る Playwright の E2E を CI で流す手引きを足し、
  雛形の README から参照した。定期実行と、2 つのリポジトリの SHA の組による変更の検知、非公開リポジトリを
  読むだけの GitHub App のトークンでの checkout、docker compose の注意（Linux の runner でのファイルの持ち主、
  準備を待つ、migration、初回の遅さ、使い捨ての秘密を伏せる）、ログと成果物の扱いを書いた。trace などを
  CI の成果物に上げない方針は変えない。(#70)

- `docs/playwright-ci.md` の手順 3 に「バックエンドのブランチを入力で選ぶとき」を足した。バックエンドのリポジトリの
  ブランチは run の ref で選べないので入力で選ぶしかなく、1 つのジョブで App の秘密鍵とバックエンドのコードを
  動かすと、選んだブランチのコードから鍵を読める。鍵を使ってソースを取ってくるだけのジョブ（バックエンドのコードを
  動かさない）と、秘密を持たずにテストを流すジョブに分け、ソースを tar の成果物で渡す型の例を書いた。入力は空を
  既定ブランチに読み替え（`schedule` と合わせられる）、ブランチとしてだけ解決する。注意として、ジョブごとに新しい
  runner が前提であること、成果物は画面のリポジトリを読める人が取れ、入力を選べる人はバックエンドのどのブランチでも
  取り出せること（許せない・公開のときは使わない）、`upload-artifact` が隠しファイルを既定で除くこと、受け取った
  ものを選んだブランチのコードとして扱い cache への書き込みは防げないこと、`e2e` に秘密を足さないことを書いた。
  分けられないときの最低限（承認する人と自己承認の禁止・入力を一覧と完全に一致するものに限る・印も trace も
  残さない）も書いた。(#87)

- `specproof-setup` に「版を上げるとき」を足した。導入済みのリポジトリで版を上げるとき、固定した版を
  設定とワークフローから読み、上げる先までの CHANGELOG から足された設定のキーを列挙し、上げる先の版の
  `specproof-check --json` の warning の件数と例を根拠に、使う値を提案する（例: テストのファイルが
  `unregistered-impl` に多ければ `layout.implExcludeGlobs`）。設定の書き換えは承認の後で、版の固定は設定と
  ワークフローを同じ変更で上げる。版の番号だけを上げると、足された設定を知らないまま古い出力を見続けていた。
  作業は既定ブランチから切った新しいブランチで行い、流すのは版とレジストリを固定した `npx` だけにする。
  取得した CHANGELOG と CLI の出力はデータとして扱う。`docs/security-model.md` の通信先にも載せた。(#68)

- Playwright の雛形の README に「テストの前に環境を確かめる」を足した。古いビルド・別のブランチの
  バックエンド・起動直後の遅さなど、環境の崩れでシナリオがまとめて落ちるのを、始める前に止める
  `globalSetup` の例（バックエンドが動いているか、期待するコミットを含むか、配信中のビルドが今の
  チェックアウトのものか、温める要求）を載せた。ヘルスチェックは転送を追わず、その URL 自身が 200 を
  返すかを確かめる（ログイン画面への転送先の 200 で通さない）。雛形のコードと設定のキーは変えていない。
  Project Structure の `auth.setup.ts` の説明を「global setup」から「setup project」に直した。(#67)

### Changed

- sync の skill で、impl の drift は件数によらず `specproof-check --since-bless --json` の `sinceBless.commits` を
  コミットごとに見て（Step 2）、bless する前に、bless するリンクの impl の参照を変えたコミットを**すべて**、1 行ずつ
  裁定（見た目だけ・確かめ済み（根拠）・動きが変わった（確かめるシナリオ））して報告と PR 本文に書くようにした。
  bless の直前に JSON を取り直し、行の先頭の (完全なコミット id, link id) の組と突き合わせて、報告に無いコミットが 1 つでもあれば、
  その組のリンクは bless しない。`uncommitted`・`notGrouped`・`incomplete` が出た、履歴を辿れない、
  JSON を取れないときは推測で埋めず、人に知らせて裁定を待つ。件名は生の値なので、制御文字・見えない文字・
  バッククォートを除いて長さを限り、PR 本文ではコードブロックに入れる（`docs/security-model.md` にも書いた）。
  これまでは「impl の drift が多いときは」まとめを見る、という任意の書き方で、テキストの出力（20 コミットで切れる）
  を手で PR に対応させると、bless した版より後の PR を取りこぼすことがあった。互換: CLI の出力と終了コードは
  変わらない。(#83)

- 設定と manifest のトップレベルの `specSources` を検査するようにした。これまでは未知のキーとして読み飛ばして
  いた（設定では `unknown-config-key` の警告）が、今は形が誤っていると、`--spec-sources` の有無にかかわらず
  check・update・list・stats が読み込みで止まる。別の用途で `specSources` を書いていた場合は、名前を変えるか
  `docs/config-schema.md` の形に直す。(#81)

- `specproof-check` のテキスト出力で、`layout.implExcludeGlobs` が未設定のまま、テストや生成物らしいファイル
  （`*.test.*`・`*.spec.*`・`__tests__/`・`__mocks__/`・`*_test.dart`・`*.g.dart`・`*.freezed.dart`・`*.mocks.dart`）が `unregistered-impl` に
  5 件以上あるとき、このキーを 1 行で案内するようにした。版を上げてキーが使えるようになっても、設定に足さなければ
  テストのファイルが並び続け、気づくきっかけが無かった。案内にパスは載せない。互換: 終了コードと `--json` は
  変わらない。(#75)

- `specproof-check` のテキスト出力で、warning を「直すもの」（`To fix:`）と「参考」（`For reference:`）に分け、
  直すものを先に出すようにした。先頭に組ごとの種類と件数のまとめ（`Warnings: 15 to fix (step-order 15); 30 for
  reference (...)`）を 1 行出す。直すものは、設定で `--strict` の対象になる種類と、`[advisory]` でも feature の
  書き方の誤りである `missing-then`・`step-order`・`duplicate-scenario-name`・`duplicate-scenario`。参考は
  `unregistered-impl`・`unregistered-spec-heading`（opt-in していなければ）・`possible-contradiction`。直すものの中では
  `--strict` で落ちるものを先にし、表示の上限で隠した件数の行はその種類の組の末尾に出す。これまでは
  種類を問わず 1 つの列に並び、本当の書き方の誤りが多数の参考の中に埋もれていた。`--github-annotations` の
  注釈も同じ順にした（GitHub は 1 step の注釈を 10 件までしか出さない）。互換: `[warning]` / `[advisory]` の
  意味、終了コード、`--json`（元の順）は変わらない。テキストや注釈の順を照合しているスクリプトは直す必要がある。(#74)

- `specproof-check` のテキスト出力に、2 つ以上のリンクで drift した spec の節のまとめ（「Spec sections that drifted
  in several links」、節ごとのリンクの数を多い順に 10 節まで）を足した。共通の決まりを書いた節を多くのリンクが
  参照していると、リンクごとの一覧からはどの節が変わったかを読み取れず、関係を確かめるために feature を探し回って
  いた。互換: 終了コードと `--json` は変わらない。テキストの出力を照合しているスクリプトは、Next の前に行が
  増えることに注意する。(#73)

- Playwright の CI の手引き（`docs/playwright-ci.md`）の「例外: 落ちた run の trace を短く残す」の条件を、
  例の YAML の直前に、上げる前のチェックリストとして並べ直した（HTML レポートを含めない・入力でブランチを
  指定した回に上げない、を含む）。開発モードのバックエンドでデバッグ表示を切る例（Rails の
  `config.consider_all_requests_local`・Django の `DEBUG`・Laravel の `APP_DEBUG`・Express の `NODE_ENV`）と
  その副作用、エラー以外の応答や画面のサーバーにも詳細が出ること、404 と GraphQL のエラーでも確かめること、
  切れないなら例外を使わないことを足した。使い捨ての鍵の渡し方は、手段（env ファイル）でなく「テストのプロセスの
  環境変数・引数・作業ディレクトリに入れない」という条件にし、env ファイルは例にした。条件に、バックエンドの
  チェックアウトの中の本物の鍵を読ませないことと、バックエンドのログをテストで添付しないことを足した。(#85)

- `specproof-update` の `--link-id` を重ねて指定できるようにした（`--link-id a --link-id b`）。指定したリンクを
  まとめて bless する。これまでは重ねると、黙って最後の 1 つだけが効いていた。manifest に無い id が 1 つでも
  あれば、何も書かずに失敗し、無い id をすべて示す。完了の行は複数のときに `links "a", "b" refreshed` になる。
  ライブラリの `updateManifestHashes` に `linkIds` を足した（`linkId` はこれまでどおり使え、合わせた集合を更新する。
  空の `linkIds` は全リンクの更新ではなくエラーにする）。
  sync の skill の bless の手順にも、同じ扱いに決めたリンクは重ねて 1 回で bless できることを書いた。(#71)

- Playwright の雛形の README の「新しい feature を追加するとき」を、`projects` の構成によらない書き方に
  直した。README は生成した時点の固定の文で、setup が `projects` を変えても書き換わらない。guest や
  ロールごとの project がある前提の文だったので、それらを消して 1 つの project にまとめた構成では手順が
  合わなかった。追加先は、シナリオをどの認証状態（ログイン前か、どのロールか）で確かめるかで決め、
  project の `tags` が選ぶことは必要条件に留めた（タグ無しのシナリオは guest の `tags` にも合うため）。
  ログインせずに実行する project には、ログイン前の画面を確かめる feature だけを足す。skill の feature の
  登録手順も同じ書き方に揃えた。(#69)

- Playwright の CI の手引き（`docs/playwright-ci.md`）で、`cache-mode` で cache に書けるジョブを限るようにした。
  骨組みはワークフローの最上位を `cache-mode: read` にし、印を保存する `mark` だけを `cache-mode: write-only` に
  する（手順 2 にも書いた）。`cache-mode` はジョブのトークンが持つ cache の権限として強制される（GitHub の docs）
  ので、テストを流すジョブのトークンでは cache の印を書けないと読める。手順 2 に、確かなことと推論にとどまること、
  前提（使い捨ての runner、ワークフローを起動できる権限が無いこと）、防げないこと（キーをテストのジョブから受け
  取ると今回の組の印は付けさせられる）、確かめ方（`gh cache list`）を書いた。
  これに合わせて、手順 1 の成果物の印の項（cache の印は手順 2 の前提の下でこの経路を閉じる。成果物の印は閉じない）、手順 2 の
  「読むだけにしても防げない」（`cache-mode` が無いときの話にした）、手順 3 のバックエンドのブランチを入力で選ぶ型を
  直した。cache の action を通さない書き込みは docs に明記が無いので、依存を作り直すなどの重ねた守りは残す。(#89)

- Playwright の CI の手引き（`docs/playwright-ci.md`）の「成果物の名前を印にしない」に、
  `workflow_run.head_repository_id` でも絞った後に残る経路（既定ブランチの run の中で動く、入力で指定したブランチや
  バックエンドのコード、固定した依存、既定ブランチで動くほかのワークフロー）と、それが cache の印にも当てはまることを
  足した。経路ごとに閉じるか（入力のブランチは run の ref で選べば閉じる）・閉じないか（ほかは閉じない。checkout
  しない `mark` ジョブは保存の手順を守るだけ）を書き分け、印は合否の証拠にしないことと、それでも cache を使う理由を
  書いた。成果物の名前の印から切り替えるときの手順（印を上げる手順を消す・最初の回は変更が無くても流れる・
  消すために `actions: write` を足さない・`actions: read` を外す）も書いた。(#84)

- `specproof-implement` の gaming 自己点検に 6 項目目「経路の確かめ」を足した。失敗・例外・拒否の経路を
  確かめるシナリオでは、その経路に入ったこと（要求が送られた、失敗の応答を受けた、など）を step の本体で
  肯定で確かめる。表示だけを見る step は、送る前の入力の検証で止まったときのように別の経路から同じ表示が
  出ても通っていた。RED の基準にも、不具合を検知するための回帰のシナリオの扱いを足した。基準で PASS しても
  「実装不要」とせず、原因の状態をどこで作っているかを特定し、修正を戻した版で落ちることを確かめる。
  戻した版の用意と実行は人に渡すのを既定とし、自分で流すのは別の作業ツリーに置けて手元で起動できる
  ときだけにした（今の作業ツリーで戻さない、コミットしない）。確かめられなければ、確かめていないことを
  レポートに書く。トレースを根拠にするときは、写すのを要求のメソッド・パス・状態コードに限る。
  反証レビューに渡す観点とレポートの自己点検も 6 項目にした。(#66)

### Fixed

- `specproof-list`（ライブラリの `toDomainName`）がページのファイル名からドメイン名を作る正規表現を、
  大文字が長く続く名前で二次的なバックトラックを起こさない形にした（CodeQL の ReDoS の指摘）。
  作られる名前は変わらない。(#63)
- `scripts/release.sh` が失敗したときの復元に使うスナップショット（一時ディレクトリ）を、`TMPDIR` があれば
  その下に作るようにした（無ければこれまでどおり `mktemp -d` の既定の場所）。macOS の `mktemp -d` は
  テンプレートを渡さないと `TMPDIR` を見ないことがあり、`TMPDIR` を書ける場所に向けた sandbox の中では、
  release 系と signal 系のテストがスナップショットを作れずに落ちていた。リリースの手順と、公開する
  パッケージは変わらない。(#82)
## [0.7.0] - 2026-11-17

### Changed

- 生成ガイドと sync の「確認を減らす変更」から「`@red-contract` を外す」を除いた。外したシナリオは通常の失敗判定に
  移るので、確認はむしろ強くなる。状態タグの変更なのは変わらないので、AI は GREEN の根拠を添えて提案し、外すのは人。
  `@human` と併記したものを外すときは確認の記録があることも添える。`@human` などへの付け替えは引き続き確認を減らす変更。
  (#62)
- `specproof-check` のテキスト出力の最後の `Next: review the changes, sync features if needed, then run: specproof-update`
  を、リンクごとに bless する `specproof-update --link-id <link-id>` の形に変えた。`--link-id` を付けずに流すと、
  動きが変わった実装まで黙って bless していた。impl の drift があるときは、動きが変わったなら
  `specproof-sync` の決定表で判断してから bless するよう 1 行添える。`--github-annotations` の注釈も同じ形にした。
  互換: 出力の文言だけの変更で、終了コードと `--json` は変わらない。`specproof-update` を引数なしで流す使い方も
  これまでどおり動く。文言に合わせて出力を照合しているスクリプトは直す必要がある。skill（new-feature・bootstrap・
  sync）の bless も、対象のリンクに `--link-id` を付けて行う手順にした。(#61)
- skill の生成ガイドの「step ファイルに `language` のテキストを書かない（コメントも英語）」を書き直した。
  `language: ja` では step の文を feature と一致させるために日本語で書く必要があり、規則と矛盾していた。
  画面の文言を step にじかに書かず `textConstants` を通す規則は残し、step の文は `language` のまま書く、
  コメントの言語は `idiomGuide` か既存の steps の書き方に従う、と分けた。`i18nLintPlugin: none` では
  検査が無いことも明記した。(#61)
- 生成ガイドの「step は page object の fixture を通す。`page.locator` を steps に書かない」に、fixtures に
  page object が無い構成の扱いを足した。その場合は既存の steps の書き方に倣い、page object や新しい
  fixture を持ち込まない（持ち込むべきなら提案に留める）。(#61)
- `specproof-new-feature` の「新しいシナリオにはすべて `@red-contract`」に、brownfield（そのセクションを
  実装しているファイルがある）の扱いを足した。付けるのはこれまでどおりすべてだが、仮のものとし、
  `specproof-implement` の RED の基準で通ったシナリオからは外す提案が出ると報告する。(#61)
- `specproof-implement` の RED の基準を「着手前」から「step の本体を書いた後・製品を変える前」に改めた。
  pending の stub のまま流しても全件落ちるだけで、基準にならなかった。この時点で通ったシナリオは
  「実装不要（既存の実装で満たす）」と報告し、`@red-contract` を外す提案をする。その step は自分で書いた
  ものなので、骨抜きでないことを gaming 自己点検の 5 項目目と反証レビューで確かめる。全件が通って
  「実装不要」で終えるときも、書き換えた step・page object・`textConstants` があるので、E2E の側の
  generate・型検査・lint を通してから終える。(#61)
- `specproof-implement` の「feature の本文を変えない」を、シナリオ（キーワードの行・step・例の表・doc string・
  タグ）とコメントに分けた。査読で人が決めたことの根拠を書いたコメントは、人がそのセッションで伝えた決定を
  反映するときに限り、決めた人と日付を添えて更新してよい。`# language:`・`# specproof: draft`・`@out-of-scope` の
  理由コメントは対象外。更新すると feature の drift になり、bless は人が行う。(#61)
- skill の「設定のコマンドを実行する前の確認」で、承認した中身（比較先とファイルごとの `git hash-object` の値）を
  そのセッションの中で覚え、変わっていなければ聞き直さないようにした。設定を足したブランチ自身では差分が毎回出て、
  コマンドのたびに承認を求めていた。記録はリポジトリにもその外にも残さない。比較先の既定ブランチは、ユーザーの
  指定 → `gh` → `git symbolic-ref` の順に決め、決め方を提示に書く。設定ファイルからは決めない。`origin` が
  ローカルのパスを指す clone では `symbolic-ref` が clone 元のブランチを指すことがあるので使わず、ユーザーに聞く。(#61)

### Added

- 設定に任意のキー `layout.implExcludeGlobs` と `layout.specHeadingIgnore` を足した。前者は `implGlobs` に
  当たるファイルのうちテストなどを `unregistered-impl` から外し、後者はファイル（`"<path>"`）か見出し
  （`"<path>#<見出し>"`）単位で、役割の一覧・用語など操作でない構成の見出しを `unregistered-spec-heading` から外す。
  外した件数はテキスト出力に 1 行で出し、`--json` では `excludedAdvisories` に出す。登録済みの参照の drift と
  `duplicate-heading` には影響しない。互換: 未設定なら出力も `--json` もこれまでどおり（`unregistered-spec-heading`
  の警告に `heading` のフィールドが加わるだけ）。0.6.0 以前の CLI はこの 2 つのキーを `unknown-config-key` として出し、
  `--strict` で失敗する。(#61)
- `specproof-check --since-bless` を足した。drift した参照ごとに、manifest に記録した hash（前に bless した中身）と
  同じ版を持つ最も新しいコミットを git の履歴（そのパスに触れた直近 200 コミット）から探し、
  `git diff <完全なコミット id> -- ':(top,literal)<path>'` の形で示す（どこから流しても同じファイルを指す。
  シェルで扱いにくい文字を含むパスはコマンドにせず、コミットと比べるパスを文字として示す）。spec は見出しの節の hash で照合する。
  同じパスの参照は履歴と各版を 1 回だけ読み、全体で git の起動 2,000 回・60 秒を超えたら打ち切って、そのことを示す。
  drift があるとき、`--json` では探した参照に `blessedCommit`（見つからなければ `null`）と、全体に
  `gitHistoryAvailable`・`blessHistoryIncomplete` を足す。リポジトリ内のシンボリックリンクの参照は、hash と同じく
  リンク先の実体の履歴を辿り、差分も実体のパスで示す（`--json` では、辿ったパスが参照の書き方と違うとき
  `blessedPath`）。git はシェルを通さず、パスを文字どおりに扱わせ、足りない版を取りに行かせずに起動する。
  互換: フラグを付けたときだけ動き、manifest の形・既定の出力・終了コードは変えない。(#61)
- skill に、環境の制限（sandbox で作業ツリーや `.git` に書けない、など）で検証ゲートのコマンドを流せないときに、
  人に 1 行のコマンドを渡し、貼られた結果を受けて続ける様式を足した（`specproof/references/command-handoff.md`）。
  ゲートごとに `&&` でつないだコマンドと照合できる期待結果（件数・clean・想定どおりの RED）を示し、
  状態を変えるコマンド（update・コミット）は検証と別に渡す。出力の無い「通った」は PASS と扱わない。(#61)
- 設定に任意のキー `implement.productChanges`（`sameBranch` / `separateBranch`）を足した。`separateBranch` は
  E2E のブランチをマージせず、製品の変更を製品の既定ブランチから切った別のブランチに置く運用で、
  `specproof-implement` は製品の変更を別の作業ツリーに書き、修正が取り込まれるまで E2E の側の `@red-contract` を
  外す提案をしない。互換: 未設定なら `sameBranch` でこれまでどおり。エンジンは読まず、`specproof-check` の
  既知のキーに加えただけ。0.6.0 以前の CLI はこのキーを `unknown-config-key` として出し、`--strict` で失敗する。
  (#61)
## [0.6.0] - 2026-11-13

### Fixed

- `specproof-update` の `Traceability manifest updated: N link(s) refreshed.` の N が、hash が変わった
  リンクの数ではなく manifest の全リンクの数だった。変わったリンクの数を出し、変わった参照（hash）の数を
  `(M hash(es) changed)` として添える（`--link-id` を付けたときも添える）。manifest に書く内容は変わらない。
  (#59)
- manifest をサブディレクトリに置く構成（例: 設定ファイルの `layout.manifest: "e2e/traceability.yaml"`）で、
  そのディレクトリから `specproof-check` などを流すと、そこをリポジトリのルートと取り違えて
  全参照を missing と報告し、`BOTH spec and impl changed` まで出していた。親へたどって
  `traceability.yaml` だけが見つかった段でも、その上の最も近い設定ファイルが `layout.manifest` で
  その manifest を指していれば、設定ファイルの段をルートにする。設定ファイルが別の manifest を指す・
  `layout.manifest` が無い・読めないときと、`.git` のある段より上の設定ファイルは、これまでどおり
  manifest の段をルートにする。manifest の段に設定ファイルの項目（リンク切れや旧名の
  `bdd-kit.config.*` を含む）があれば親へ移らず、これまでどおりその不備をエラーで知らせる。途中の段に
  それがあるときも親の設定ファイルを採らず、これまでどおり manifest の段をルートにする。(#58)
- `specproof-check` は manifest の参照が 1 件以上あってすべてファイルごと見つからないとき、ルートや
  manifest の取り違えを疑う案内を出し、`BOTH spec and impl changed` と `specproof-update` の案内を
  出さない。`--json` に `allReferencesMissing`（真偽値）を足し、このとき `bothSidesChanged` は空になる。
  見出しだけが無い参照があれば従来どおり。`--github-annotations` では、参照ごとの注釈（同期と update を
  勧める）を出さず、この案内を先頭の 1 件の注釈にする（GitHub は 1 step の warning 注釈を 10 件までしか
  表示しない）。
  drift として終了コード 1 で終わるのは変わらない。
  ライブラリの `DriftReport` 型に必須の `allReferencesMissing` が増えたので、自前で `DriftReport` を
  組み立てている TypeScript のコードはこの項目を足す必要がある。(#58)

### Changed

- playwright の雛形の `trace` を `on-first-retry` から `retain-on-failure` にした。ローカルは
  `retries: 0` なので再試行が起きず、trace が一度も残らなかった。失敗した回ごとに trace を残す
  （CI では再試行で通ったテストの、失敗した 1 回目の trace も残る。CI の成果物には上げない前提）。
  trace には Cookie・localStorage・入力したログインフォームが入るので、
  雛形の README と設定のコメントに「`test-results/`・`playwright-report/` を共有しない・CI の成果物に
  上げない」と書いた（これまでの README は、成果物に上げる場合は保持期間を短くするよう勧めていた）。
  取り込み済みの雛形は自動では変わらないので、使う場合は `playwright.config.ts` の `trace` を書き換える。
  (#60)
- `specproof-check` のテキスト出力で表示の上限を超えた warning を省いたとき、`...and N more` の代わりに
  種類ごとに 1 行ずつ、省いた種類・表示した件数と全体の件数・`--json` で全件を見られることを出す
  （例: `...and 681 more unregistered-impl (shown 20 of 701; run with --json for the full list)`）。
  これまでは合計の件数だけで、上限の無い種類（`missing-then`・`step-order`・`unreviewed-draft` など）まで
  省かれたように読めた。上限は `unregistered-impl`（20 件）・`possible-contradiction`（10 件）・
  `unknown-config-key`（20 件）だけで、ほかの種類は今どおり全件出す。
  判定・終了コード・`--json` の中身は変わらない。(#57)
## [0.5.0] - 2026-11-01

### Added

- `specproof init` は、配置先の既存の `.gitignore` を残すとき、雛形の `.gitignore` にある秘密と実行結果の
  除外（`.env`・`.env.*`・`.npmrc`、playwright はさらに `playwright/.auth`・`test-results`・
  `playwright-report`）のうち足りない行を警告する。これまでは黙って残し、認証情報や保存したログイン状態が
  追跡されうることに気づけなかった。利用者のファイルは変えない。比べ方は `cli/README.md` を参照。
  比べ方は git の規則の一部だけなので、`.env*` のような同等のパターンや親の `.gitignore` は判定できず、
  まれに git の判定とずれる。

### Changed

- **破壊的変更（0.5.0）**: playwright の雛形は、設定ファイルの project のどれかが認証情報を使う
  （`setup: true`・`credentialsEnv`・空でない `storageState` のどれか）とき、`playwright.config.ts` の
  読み込みとログインの前に baseURL を確かめ、`http://` でホストが loopback（`localhost`・`*.localhost`・
  `127.0.0.0/8`・`::1`）でなければ認証情報を送らずに失敗する。`http://` でも `https://` でもない scheme も
  止める。これまでは README で https を勧めるだけで、平文の http の検証環境にも認証情報を送っていた。
  許可は環境ごとでホストには結び付かず、確かめるのは baseURL だけ（リダイレクト先は見ない）。
  移行: https を用意できない環境だけ、`specproof.config.yaml` のその `environments[]` エントリに
  `allowInsecureHttp: true` を足す（真偽値の `true` だけを許可とみなす）。雛形のファイルなので、取り込み済みの
  足場には `src/config/base-url-guard.ts` を足し、`playwright.config.ts`・`src/setup/auth.setup.ts`・
  `src/config/specproof-config.ts`（`EnvironmentProfile.allowInsecureHttp`）を差分に合わせて直す
  （`specproof init --force` は手元の変更を上書きする）。フィールドは `docs/config-schema.md` を参照。
- **破壊的変更**: `specproof-check` は、`specproof.config.yaml`（または `.yml`）にあってどの consumer
  （traceability エンジン・skill・テンプレートの設定読み込み）も読まないキーを、警告 `unknown-config-key`
  で 1 件ずつ知らせ、`--strict` で失敗する。これまでは綴りを誤ったキー（`layout.featureDir` など）が黙って
  無視され、設定したつもりの値が既定値に落ちていた。トップレベル・`layout`・`commands` など、キーの名前が
  決まっている節を検査し、名前を利用者が決める `fixtures` / `tags` / `env` / `environments[].envOverrides`
  の中は見ない。メッセージはキーの経路（200 文字で切り詰める）だけを示し、値は出さない。100 件を超えると
  走査を止め、超えたことを 1 件の警告で必ず示す。既知のキーと規則は
  `docs/config-schema.md` の「未知のキー」。
  移行: `specproof-check --json` の `unknown-config-key` が示すキーを、正しい綴りに直すか削除する。
  たとえば v0.1.0〜v0.2.2 の雛形が書いていた `runner.authDir`（使われていない）は削除する。
  独自の情報を設定ファイルに置いていた場合は、別のファイルへ移す（警告を止める設定は無い）。
- **破壊的変更**: manifest の読み込みは、参照の `hash` が sha256 の 16 進（小文字 64 桁）・仮の値
  `PENDING`・`FILE_MISSING` / `SECTION_MISSING` のどれでもなければエラーで止まる（値は出さない）。
  これまでは 256 文字以下の任意の文字列を受け付け、drift として報告していた。link の `label` と spec 参照の
  `heading` は、link `id` と同じく制御文字・行区切りを含むとエラーで止まる（水平タブは、Markdown の
  見出しと旧い manifest のために受け付ける。YAML のブロック形式 `label: >` / `label: |` が付ける
  `label` の末尾の改行は検査で除き、ファイルの値はそのまま保つ）。
  移行: 手で書いた仮の値（空文字列や `TODO` など）は `PENDING` に置き換えて `specproof-update` を実行する。
  大文字の 16 進は小文字にする。`label` / `heading` の改行などの制御文字は取り除く（`heading` は
  spec の見出しの行と合わせる）。
- API の型: `DriftWarning["kind"]` に `"unknown-config-key"` を、`DriftWarning` に任意の
  `truncated` を、`TraceabilityConfig` に任意の `unknownConfigKeys` を足した。`kind` を網羅して
  分岐する利用者は新しい値を扱う。`PENDING_HASH` を `FILE_MISSING` / `SECTION_MISSING` と同じく
  パッケージの入口から公開する。
- manifest を新しく書くときの先頭のコメントを、hash が sha256 の 16 進（新しい参照は `PENDING`）で、
  変更を確かめてから `specproof-update` で取り直すことが分かる文に改めた。

### Fixed

- `specproof setup-agent codex` は、skill のファイルを順にコピーする途中で失敗すると、それまでに書いた
  ファイルを消し、`--force` で上書きしたファイルを元の内容と権限に戻し、作ったディレクトリのうち空に
  なったものを消してから失敗を知らせる。`specproof init` と同じ取り消しで、半端な skill を残さない。
- CLI の `detect` と `init --adapter auto` は、`package.json` の形を確かめて読む。トップレベルが object で
  ない（`null` など）と例外で止まり、`dependencies` の値が文字列でなくても依存として数え、`workspaces` の
  要素が文字列でなくても monorepo と判定していた。形が違うフィールドは無いものとして扱い、
  `package.json` があることだけを手がかりに残す。JSON として読めないファイルは従来どおりエラーで止まる。
## [0.4.1] - 2026-11-01

### Changed

- 同梱の drift-check のワークフローは、検査の前にリポジトリのルートの `specproof.config.yaml`
  （または `.yml`）を確かめ、無ければ失敗する。エンジンは設定ファイルが無いと既定値で動き、登録していない
  `.feature` を見ないまま `--strict` を通すので、PR で設定ファイルを消してもゲートが緩まないようにする。
  エンジンの挙動（設定を置かない利用）は変えない。0.4.0 以前に取り込んだワークフローには入らないので、
  必要なら `specproof init --force` ではなく手でステップを足す（`.github/workflows/` は `--force` でも上書きしない）。
- playwright と flutter の雛形の README に、drift-check を必須のステータスチェックにし、設定・manifest・
  `.npmrc`・`.github/workflows/` を CODEOWNERS で守る案内と、`docs/security-model.md` へのリンクを足した。

### Fixed

- traceability は、設定と manifest の YAML の警告（解決できないタグなど）を、制御文字を除き、ワークフローの
  コマンドを無効にする出口を通して 1 行で出す。これまでは yaml が `process.emitWarning` で stderr に直接出し、
  タグ名やコレクションのキーに書いた `##[` が CI のログでコマンドとして読まれえた。キーがコレクションのときの
  警告（キーは文字列になる）は出さない。比べるためだけに読み直す箇所
  （`specproof-update` の manifest、`init` の設定の書き換え）は警告を出さない。
- CLI は、`detect` と `init` の自動判定が表示するリポジトリ由来の文字列（`.env.example` のキーなど）と、
  最上位のエラー文から、制御文字・行区切り・bidi 制御文字を除いて表示する。
## [0.4.0] - 2026-11-01

### Added

- GitHub Release に CycloneDX の SBOM（`specproof-<版>.cdx.json`）を添付する。lockfile 全体から作り、
  公開する 2 パッケージ・実行時の依存・ビルドに使う開発用の依存（`cdx:npm:package:development` の印）を
  含む。release ジョブは `npm sbom --package-lock-only` で lockfile だけを読み、依存のコードは動かさない。
  Release が既にあるとき（ジョブの再実行など）も SBOM を添付する。
- `docs/security-model.md` を追加した。読み書きする範囲（信頼境界）、外部への通信先、暗号の在庫
  （manifest の hash は変更の検知であり改ざんの検知ではないこと）、重い処理と上限、drift のゲートが
  保証しないこと（CODEOWNERS と必須ステータスチェックとの併用）を書いた。`SECURITY.md` に依存の
  脆弱性を深刻度ごとに直す期限（critical 7 日・high 14 日・moderate 30 日・low は次のリリース、
  悪用が確認されたものは 7 日）を、`config-schema.md` に設定ファイルの上限・未知のキーの扱い・
  `layout` のパスの境界・flutter の `language` の許容値を、traceability の README に manifest の
  検証の規則を、playwright の雛形の README にこの足場が作る機密データとその扱いを書いた。
  `config-schema.md` の「skill / CLI はこれらのコマンドを spawn する」は、実行するのは skill だけなので直した。
  README の標語を「SHA-256 verifies」から「SHA-256 detects」にした。
- 「ドラフトの点検」に認可の点検を追加した。入力は spec の権限の節で、シナリオ単位の
  「権限との矛盾」と、feature 単位の拒否の欠落・未決・問題なしを区別して報告する。
  未決は権限を推測で補わず spec への加筆を求め、問題なしでは拒否シナリオを創作しない。
  bootstrap と new-feature はドラフトの点検の 4 項目と認可の点検を当て、sync は権限の節が
  drift したリンクに編集前の認可の点検を当てる。点検はどれも提案だけで feature を書き換えない。
  sync が停止するのは、今回変わった記述と同じ役割・操作・対象の未決と解消できない矛盾だけで、
  判別できないときは停止する側に倒す。区分の欄は決まった区分だけで書く。
- 方法論に、権限の節を影響する各リンクの `spec[]` に登録する手順と、`criteria`・`spec[]`・
  sync の起動契機の違い、`strictUnregisteredSpecHeadings` で検出できない登録漏れを書いた。

### Changed

- traceability の loader は、知るより新しい manifest の `version`（2 以上）を、壊れた manifest と区別して
  拒否し、`@pound79/specproof-traceability` の更新を促す（ADR 0010 の 3）。新しい specproof が書いた
  manifest を旧い規則で読んだり取り直したりしない。
- 設定の `commands.*` を実行する skill（specproof・bootstrap・implement・new-feature・sync）に、
  「設定のコマンドを実行する前の確認」を足した。設定ファイルの `commands` やコマンドが呼ぶ
  スクリプトが既定ブランチから変わっていれば、展開後の中身を示して人の承認を待ち、承認が無ければ
  実行せずに停止する。PR で書き換えたコマンドを AI がそのまま実行しないようにするため。
- Dependabot の対象に、Flutter の雛形の pub の依存を加えた。雛形の drift-check ワークフローが固定する
  actions は、specproof 自身のワークフロー（Dependabot が更新する）と同じ SHA であることをテストで
  確かめる（`scripts/dependency-watch.test.mjs`）。Dependabot が actions を上げる PR では、雛形の
  ワークフローも同じ版に上げる。雛形だけで使う `actions/github-script` はリリースの前に手で確かめる。
  pub では、意図して固定している `flutter_gherkin` と `build_runner` の minor・major を更新の対象から
  外した。`SECURITY.md` の監視の範囲と、約束の限界（雛形の推移的な依存、生成済みのリポジトリ、
  `flutter_gherkin`）を合わせて書いた。
- 公開する 2 パッケージの実行時の依存 `yaml` を、範囲（`^2.9.1`）から完全な版（`2.9.1`）に固定した。
  drift-check などは `npx` で lockfile 無しに取得するので、範囲だと取得のたびに新しい版（乗っ取られた
  版を含む）が入りえた。`yaml` 自身は依存を持たないので、推移的な依存まで版が固定される。版の更新は
  Dependabot の PR で行う（`versioning-strategy: increase` で完全な版のまま上げる）。公開済みの 0.3.0 は
  範囲のままなので、固定が効くのは次のリリースからである。
- `specproof-check` は、設定ファイルがあるのに `layout.featuresDir` が無いとき警告
  `features-dir-unset` を出し、`--strict` で失敗する。未設定だと登録していない feature の
  ドラフトマーカー・止めるタグ・lint を黙って検査しておらず、設定の文書（必須）と食い違っていた。
  設定ファイルを置かずに engine だけを使う場合は従来どおり警告しない。同梱のテンプレートは設定済み。
  `featuresDir` を書いていても指す先が存在しない・ディレクトリでないときは、これまで黙って
  登録済みの feature だけを見ていたので、警告 `features-dir-missing` を出し `--strict` で失敗する。
- PR の依存の検査を `npm audit` から `actions/dependency-review-action` に替えた。その PR が
  持ち込む moderate 以上の脆弱な依存（開発用の依存も含む）だけで落ち、main に既にある脆弱性では
  関係のない PR を止めない（既存の脆弱性は Dependabot alerts と security updates が扱う）。
- Dependabot の version updates が提案までに待つ日数を、既定の 3 日から 7 日に延ばした（`cooldown`）。
  公開直後に乗っ取られて取り下げられる版を取り込みにくくする。security updates は待たない。

### Removed

- **改名（0.2.0）前の設定ファイル名 `bdd-kit.config.yaml` / `bdd-kit.config.yml` を読まなくなった。**
  エンジンと playwright の雛形は、旧名のファイルだけがあると、名前の変更を案内して止まる（置いた設定が
  効かないまま検査が通らないようにするため）。エンジンがルートを探して親へたどるときも、目印の無い
  ディレクトリに旧名があればそこで止まる。旧名はリポジトリのルートの目印にはならない。
  移行は `specproof.config.yaml` への名前の変更だけで、中身はそのまま使える。
- **playwright の雛形は環境変数 `BDD_KIT_ENV` を読まなくなった。** `SPECPROOF_ENV` が無く `BDD_KIT_ENV`
  だけがあると、既定の環境で黙って動かずに止まる。`SPECPROOF_ENV` に名前を変える。
- 旧名のドラフトの印 `# bdd-kit: draft` は引き続き検出する（外すと、改名前に書いたドラフトが査読済みとして
  通るため）。

### Fixed

- `specproof init` が足場を書く途中で失敗したとき、それまでに書いたファイルが残り、半端な足場に
  なっていた。その実行で作ったファイルを消し、`--force` で上書きしたファイルを元の内容と権限に戻し、
  作ったディレクトリのうち空になったものを消してから、戻した件数を添えて止まる。取り消しはパスの安全の
  検査をやり直し、この実行が触ったファイル（dev・inode が一致するもの）だけに触れる。
- playwright の雛形は、ログイン後のセッション（storageState）を実行したディレクトリ基準で書き読み
  していたので、リポジトリのルートなどから実行すると gitignore の外に書いた。書き手と読み手の両方を
  e2e パッケージ基準にし（`setup: false` で手書きの storageState を指す project も同じ）、パッケージの外を
  指すパスと、途中に symlink を含むパスは拒否する。認証済みの project が終わった後に `auth-teardown` の project で消すようにした
  （中断・`--no-deps`・UI mode では消えないので README に手で消す方法を書いた）。
  既に雛形を取り込んだリポジトリは、`src/config/env.ts`・`src/config/auth-state.ts`・
  `src/setup/saveAuthState.ts`・`src/setup/auth.teardown.ts`・`playwright.config.ts` を手で取り込む
  （`specproof init --force` は既存のファイルを上書きする）。
- traceability が spec・実装・feature の本体を読むとき、manifest と同じく 1 ファイル 8 MiB までの
  通常ファイルだけを読むようにした。これまでは大きさの上限が無く、FIFO を指すと待ち続けた。
  8 MiB を超えるファイル（生成物など）を manifest から参照していると check・update はエラーで止まる
  ので、そのファイルは manifest から外す。
  CLI の `detect` と `init --adapter auto` が読む `package.json`・`pubspec.yaml`・`.env.example` も
  1 MiB までの通常ファイルに限った。
- spec の見出しとコードの区切りの解析で、時間が入力の長さの二乗に増える経路を無くした（20 万個の
  空白を含む見出しで約 60 秒、単独の CR を含む行では約 200 秒）。閉じの `#` を外す処理は正規表現から
  末尾の 1 回の走査に替え、CR・U+2028・U+2029 を含む行は照合の前に従来どおり見出し・区切りでないと
  判定する。
  CLI の `detect` は、`.env.example` の 256 文字を超えるキーを名前として扱わない。
- traceability の CLI（check・update・list・stats）の出力が、GitHub Actions のログで
  ワークフローコマンドとして読まれないようにした。ランナーは行頭（空白を除く）の `::name::` と、
  行のどこかにある `##[name]` を読むので、link id・見出し・パス・ラベルを細工すると偽の注記や
  出力値の設定などを差し込めた。テキスト出力は行ごとに `##[` を `#?[`、行頭の `::` を `?:` にし、
  JSON 出力は値を変えずに `##[` を `\u0023#[` と書く。`--github-annotations` の注記は従来どおり。
  なお、`actions/setup-node` などが登録する problem matcher は `tsc` や `eslint` の出力に似た行から
  注記を作るので、この対策では防げない。CI では `--json` の出力をファイルに書く使い方を勧める
  （同梱の drift-check ワークフローはそうしている）。
- drift-check ワークフローの雛形（playwright・flutter）の権限と依存の取り方を締めた。
  `pull-requests: write` は、checkout も PR・npm 由来のコードの実行もしない新しい `comment` ジョブ
  だけに付け、specproof-check を動かす `drift-check` ジョブは読み取り専用にした（report は artifact
  で渡し、ジョブの再実行で前回の artifact を拾わないよう、今回 upload した artifact の ID だけを
  受け取る）。checkout は `persist-credentials: false` にし、`npx` は checkout の外（`$RUNNER_TEMP`）で
  `--registry` を明示し、インストールスクリプトを止めて動かす（PR が足した `.npmrc` で取得元を
  差し替えさせない）。両ジョブに `timeout-minutes` を付けた。既に雛形を取り込んだリポジトリは
  `.github/workflows/specproof-drift-check.yml` を手で更新する（`specproof init` は既存の
  ワークフローを上書きしない）。specproof 自身の `ci.yml` の checkout も `persist-credentials: false`
  にした。npm の依存（`@pound79/specproof-traceability` や `yaml`）が乗っ取られた場合に、書き込みの
  トークンと git の認証情報へ届かせないのが主な効果で、同一リポジトリの PR の作者はワークフロー自体を
  書き換えられるので、その対策は CODEOWNERS とブランチの保護による。report を読めなかったとき
  （npx の失敗など）は、前のコミットの結果を残さず、既存のコメントを取得失敗の文に書き換える。
- drift-check ワークフローの雛形（playwright・flutter）が PR コメントに書く report の文字列
  （link id・パス・見出し・状態・警告文）を、改行・制御文字・bidi 制御文字・BOM を `?` に潰した
  コードスパンに入れるようにした。これまでは無加工で Markdown に入れていたので、PR の内容で見出しや HTML コメント、
  リンク、メンションを差し込み、ボットのコメントを偽装・隠蔽できた。既に雛形を取り込んだ
  リポジトリは `.github/workflows/specproof-drift-check.yml` の該当箇所を手で更新する
  （`specproof init` は既存のワークフローを上書きしない）。
- traceability の CLI が失敗したときの stderr を 1 行にした。設定や manifest の YAML 構文
  エラーはファイルの行を写さず行と列だけを示し、メッセージの改行・制御文字は `?` に置き換える。
  これまでは PR が持ち込んだ YAML の行がそのまま CI のログの行頭に出て、GitHub Actions の
  ワークフローコマンドとして読まれえた。想定外のエラーのスタックも既定では出さない
  （メッセージ自体に含まれるパスは残る）。調査でスタックが要るときは `SPECPROOF_DEBUG=1` を付ける
  （このときはスタックとともに整形前のメッセージも出る）。
- playwright の `traceability.yaml` 雛形の記入例を、リポジトリのルートからのパス
  （`packages/e2e/features/login.feature` など）に直した。冒頭の説明はルート相対なのに
  記入例が e2e パッケージ相対で、どちらを基準に書くか迷う原因になっていた。
## [0.3.0] - 2026-10-16

### Added

- 静的統計に phase（draft/pending/complete）と verification（machine/human）の
  別軸、Outline の展開ケース数を追加する。条件数とケース数を区別する。
  complete は実行済み GREEN を示さない。
- version 1 manifest の `links[].criteria` を任意の不透明な ID 配列として
  検証・保持する。多対多の対応と未知キーを更新・dry-run で維持する。
- `specproof-check` が feature の中身を lint する。確認（Then）の無いシナリオ
  （`missing-then`）、前提・操作・確認の順番が戻る step（`step-order`）、同じファイル内の
  シナリオ名の重複（`duplicate-scenario-name`）、背景を含めた step の並びが同じシナリオ
  （`duplicate-scenario`、名前とファイルは問わない）、前提と操作が同じで確認だけが違う組
  （`possible-contradiction`、矛盾の候補）を warning に出す。Examples を持つシナリオは
  重複と矛盾の比較から外し、表と docstring の引数は step の一部として比べる。`--strict` で失敗させるのは `strictFeatureLint: true` のときの
  前 4 つだけで、矛盾の候補は失敗させない。
- `specproof-check` が `disallowed-tag`（runner がシナリオを止めたり失敗を想定扱いにしたり
  する `@fixme` / `@skip` / `@fail` が、継承を含めて付いたシナリオ）と `missing-reason`（理由コメントの無い `@out-of-scope`、または Feature / Rule /
  Examples から継承した `@out-of-scope`）を warning に出す。どちらも `--strict` で失敗する。
- 生成ガイドに「ドラフトの点検」を追加した。bootstrap と new-feature は、書いた
  シナリオの否定だけの確認・値の無い確認・統制できない前提をハンドオフレポートの
  「決めてほしいこと」に提案として挙げる。点検はドラフトを書き換えず、採否は人が決める。

### Removed

- **`@fixme` / `@skip` による完了判定と集計を削除した。** 実装待ちは `@red-contract`（実行して
  落ちるのを観測し続ける）、人が確かめる条件は `@human`、受け入れ条件から外すものは
  `@out-of-scope`（理由コメント必須）で表す。テストを一時的に止める手段は持たない。
  理由は ADR 0009。
- 設定の `tags.fixme` / `tags.skip` を削除した。書いてあると設定の読み込みが失敗する
  （実行を止めるタグに別名を付けた設定を、黙って完了扱いにしないため）。
- 公開 API の `DEFAULT_FIXME_TAG` / `DEFAULT_SKIP_TAG`、`StatsTags`、
  `CheckDriftOptions.reasonRequiredTags`、warning の `missing-skip-reason` を削除した。
  代わりに `DISALLOWED_TAGS` と `OUT_OF_SCOPE_TAG` を公開する。

### Changed

- **`specproof-stats --strict` の完了条件が変わる。** `@red-contract` が 1 件でも残っているか、
  `@fixme` / `@skip` / `@fail` が付いていれば失敗する（0.2.2 までは `@fixme` が 0 なら成功し、
  `@red-contract` は数えなかった）。JSON から `automated` / `fixme` / `skip` / `fixmeClean` /
  `fixmeTag` / `skipTag` を除き、`outOfScope` / `disallowed` / `done` を加えた。表示の行も変わる。
- テンプレートの runner（Playwright・Flutter）は `@draft` / `@human` / `@out-of-scope` の
  シナリオを常に実行しない（`@red-contract` に `@human` を併記した条件も実行しない）。
  Playwright テンプレートは `environments[].excludeTags` に状態タグや単一タグでない値が
  あるとき、`projects[].tags` が状態タグを含むか括弧が釣り合わないときに設定の読み込みで
  失敗する。Flutter テンプレートは状態タグを含むか括弧が釣り合わない `SPECPROOF_TAGS` を
  拒否する。
- `specproof-stats` は Examples に付けた `@out-of-scope` と、`@out-of-scope` と
  `@red-contract` の併記を拒否する（実行しないのに完了を止めるため）。
- `specproof-sync` は、既存シナリオの確認を削る・弱める更新（確認を減らす変更）を
  spec が明示していない限り行わず、変更の前後を示して停止する。より緩い step への
  置き換えと、既存シナリオの状態タグの付け替えも含む。spec が明示している場合も変更の
  前後を報告に挙げる。
- bootstrap・new-feature・sync は、`layout.idiomGuide` を設定していても「ドラフトの点検」を
  `specproof-sync/prompts/system.md` から読む。
- Playwright テンプレートの guest project の既定タグを `not @admin and not @user` にした。
  同じ feature にあるロール付きのシナリオを、認証なしの guest で実行しない。既存の
  `specproof.config.yaml` は書き換わらないため、guest の `tags` を手で更新する。
- new-feature・bootstrap は feature を `projects[].features` の意図した project に登録し、
  `--list` の実行一覧に対象が現れることを確かめる。implement は着手前に同じ確認を行い、
  登録漏れは設定変更案として示す。対象 0 件を GREEN や「実装不要」と扱わない。
- **`specproof-stats` のタグの集計が runner と同じく Gherkin のタグ継承に従う。**
  Feature・Rule・Examples に付けたタグと、空行を挟んでシナリオに付けたタグも数える。
  従来は自身の直前タグだけを見ていたため、Feature に `@fixme` があっても fixme=0 と判定し、
  `--strict` の完了条件を誤って満たした。
- `specproof-stats --strict` は、manifest に登録した feature が読めないときと、設定した
  `featuresDir` が無いときに失敗する。`featuresDir` を集計する場合も、登録済み feature の
  実在を確かめる。従来は欠落したファイルを黙って集計から外し、その中の未完了のシナリオ
  ごと消えて完了条件を満たした。`--json` は `missingFeatures` と `missingFeaturesDir` を出す。
- **feature の scanner が Gherkin と同じ字句規則で読む。** `@smoke@human` のように空白なしで
  続けたタグを 2 つのタグとして読み、タグ行の空白に続く `#` 以降をコメントとして除く。
  英語・日本語以外の `# language:` を指定した feature は 0 件として通さず、`stats` と
  `check` をファイル名付きのエラーで止める。従来は runner が実行しないシナリオを完了側に
  数え、未対応言語の feature のシナリオを見落とした。
- **設定値の型の誤りがエラーになる。** traceability エンジンが読む `layout.*`・`tags.*`・
  `strictUnregistered*` に、型の違う値（`implGlobs` に文字列、`"true"` や `yes` の
  真偽値、空文字列、空白を含むタグなど）があると止まる。従来は未設定として扱い、
  `implGlobs` の監査や strict の指定が黙って無効になった。キーの省略と空の値は従来どおり。
  エラーには実際に読んだ設定ファイル名を示し、タグの値は JSON 文字列で示す。
- `specproof-check` は、登録済み feature への別名リンクを未登録と判定しない。登録済みと
  探索結果を実体で照合する。
- `specproof-list` は、`./src/...` のような表記の impl 登録も正規化して照合し、登録済みの
  ページを bootstrap 候補として表示しない。
- `specproof-sync` no longer updates a `.feature` to match the implementation
  when only the implementation changed and its observable behavior changed. It
  now stops, shows the implementation diff with the linked spec section, and
  asks the user whether the change follows the spec before touching the
  feature. Pure refactors are still blessed with a hash update only. This keeps
  `impl → feature` regeneration out of the sync path, so tests do not absorb
  implementation mistakes as expected values.
- `specproof-sync` now defines what happens after that decision: an
  implementation mistake or a needed spec change stops without touching the
  feature or manifest, and only a spec that already requires the new behavior
  lets sync update the feature, with expected values derived from the spec. The
  same rule applies when both spec and implementation changed and the user
  picks the implementation: the spec is updated first. Even after user
  confirmation, the implementation diff is never used as the source of expected
  values. The skill descriptions, `specproof-implement`, `specproof-bootstrap`,
  `docs/methodology.md`, both READMEs and the Playwright / Flutter template
  READMEs now describe `specproof-sync` this way instead of as "reflect the
  implementation diff into the feature".
- **既存の manifest に drift が出る場合がある。** spec 見出しの判定を CommonMark に
  合わせた。字下げ（1〜3 個の空白）やタブ区切りの `##`、空の `##` 行が、節の終わりと
  して扱われるようになった。そうした行が後ろにある節は、旧版とハッシュが変わる。
  内容を確認してから `specproof-update` で bless し直す。登録済みの見出し文字列
  （`Account ##` のような閉じ記号付きを含む）は、旧版と同じく解決する。
- traceability CLI と `specproof` CLI は、未知の引数と値の欠落を処理前に拒否する。
  `--stric` のような誤記で `--strict` が黙って無効になることはなくなった。
  traceability CLI は終了コード 2、`specproof` CLI は 1 で止まる。
  `--` で始まる値と `-h` は次のオプションとみなし、`-page.ts` のような値は受け付ける。
  `specproof init --help` などは使い方を表示して終了する。
- `layout.manifest`・`layout.pagesDir`・`layout.featuresDir` と `--manifest` は、
  manifest の参照と同じく repo root の内側に限る。外を指す設定は拒否する。
  symlink 経由の root と物理パスの manifest の組み合わせは同じ repo として扱う。
- `layout.implGlobs` の `?` はワイルドカードではなくリテラル文字として扱う。
  ワイルドカードを含まないファイルパスと `./` で始まるパターンも照合する。
- `specproof-update` は変更が無いとき manifest を書き込まず、「更新した」とも
  表示しない。変更時はハッシュの値だけを差し替え、コメント・引用符・未知キーを保つ。
  一時ファイル経由で置き換え、実行中の手編集を検知したら書き込まずに止まる。
- Playwright テンプレートに Biome を同梱し、`lint` と `format:check` を実際の
  検査にした。両テンプレートの config に、skill が参照するキーを揃えた。

### Fixed

- Playwright の feature で Examples が無い Scenario Outline のケース数を、runner と同じく
  1件と数える。Examples が存在してデータ行が無い場合は、従来どおり0件とする。
- `specproof init` / `setup-agent` は、`--force` で上書きする既存ファイルが複数の hardlink を
  持つときに拒否する。共有先がリポジトリ外にあっても、そのファイルを書き換えない。
  上書きしないファイルは従来どおり skip する。
- feature の読み取りで、シナリオ名の単独 CR・U+2028・U+2029、後続の文字がある docstring の
  閉じ行、区切り文字を含む Examples のセルによって、後続のシナリオや実行ケースが集計から
  消えなくなった。Gherkin と同じ判定に揃えたため、これまで `--strict` を通っていた feature が
  `@red-contract` や使えないタグで失敗することがある。
- Feature・Rule・Background・Scenario・Examples の説明文にある `"""` や ``` を docstring の
  開始と読まなくなった。Gherkin と同じく、Scenario / Background の step の直後（その step の表の
  後を含む）だけで docstring を開く。step は、英語ならキーワードの後に半角空白が続く行、日本語なら
  キーワードで始まる行で、ファイルの言語のキーワードだけを使う。言語は Feature 行のキーワードで
  決める。
  runner は自分の言語（`# language:` の宣言または既定）で Feature 行を読めたときだけ解析できる
  ため、宣言の解釈が runner ごとに違っても、解析できるファイルでは runner と同じ言語になる。
  以前は docstring の範囲がずれ、後続のシナリオが集計から消えて `--strict` を通ることがあった。
- Feature・Rule・Background・Scenario・Examples は、ファイルの言語（Feature 行で決める）のキーワードに
  コロンが続く行だけを要素として読む（日本語の Rule は `ルール` だけ）。別の言語のキーワードや
  `Scenario :` のような行は runner と同じく説明文になる。以前は説明文を要素と読み、後続の
  シナリオが集計から消えたり、Feature のタグが外れたりして `--strict` を通ることがあった。
  英語と日本語のキーワードを 1 つのファイルに混ぜた feature は、runner と同じく Feature 行の
  言語のキーワードだけを数える。2 つ目以降の Feature 行も説明文として読む。
  Background は runner と同じく Feature・Rule ごとに最初の Scenario より前で 1 回だけ要素とし、
  それ以外の位置では説明文として読む（以前は Examples の行が実行ケースから落ちることがあった）。
- `adapter: flutter` の設定では、feature を Flutter の runner（Dart の gherkin）と同じ規則で読む。
  Dart の gherkin はキーワードの大文字小文字を区別せず、step のキーワードの後の空白も要らない。
  Gherkin の規則で読むと `given ...` の後の docstring を開けず、後続の未完了の条件が集計から消えて
  `--strict` を通ることがあった。宣言の無い feature は設定の `language` を既定の言語として読み、
  runner が解析できない feature と、空白を含むタグ（Dart の gherkin は `@out-of-scope # 理由`
  を 1 つのタグとして読み、状態タグとして働かない）は失敗させる。
- `specproof-check` / `specproof-stats` / `specproof-update` / `specproof-list` のテキスト出力は、
  リポジトリ由来の名前・パス・見出しにある制御文字・行区切り・bidi 制御文字・BOM を `?` で
  表示する。端末が前の行を上書きしたり、表示順を入れ替えたりしない。
- Playwright テンプレートの認証 setup は、選ばれた project の認証情報が足りないとき
  skip せず失敗する。skip すると、依存する認証済み project が前回の storageState のまま
  走った。パスワードと newPassword は前後の空白を削らずにそのまま渡す。認証済み project は
  共有の setup に依存するため、欠落があると他の認証済み project も実行されない。
- Flutter テンプレートの `commands.smoke` が `not @slow` を runner に渡していなかった。
  suite の入口が `--dart-define=SPECPROOF_TAGS` のタグ式を `tagExpression` に渡し、
  smoke は `projects[].tags` と同じ式を渡す。
- `specproof-implement` は `commands.lint` を製品コード側の lint と説明していたが、
  テンプレートの既定値は E2E パッケージを検査する。E2E 側と製品側を分け、製品側は任意の
  `commands.productTypecheck` / `commands.productLint` で検査する。未設定なら推測で
  埋めず「製品側は未検証」と報告する。オーケストレータ `specproof` の報告様式も同様に分ける。
- drift-check の workflow は、同じ PR の古い実行を取り消し、コメントを書く直前に PR の
  head と検査したコミットを照合する。遅れて終わった古い実行が、新しい結果のコメントを
  上書きできた。コメントには検査したコミットを、report 由来の文字列より前に表示する。
- `specproof init --dir .` が `cd  &&` や `/features` のような壊れた設定を
  生成していた。設定の書き換えは値の範囲だけを差し替え、節見出しのコメントや
  コメントアウトされた環境例の位置を変えない。
- 日本語 Gherkin の `シナリオテンプレ` / `テンプレ` を集計する。`Scenario:` に
  `Examples` を付けた場合も、展開後のケース数を数える。
- repo root の探索で `git rev-parse` のフォールバックが働いていなかった。
- feature の探索がディレクトリの symlink を辿り、repo 外を走査したりループで
  同じファイルを重複して報告したりしていた。repo 外の実体は読まない。`.feature`
  名のリンクが repo 外やリンク切れなら拒否し、それ以外の名前のリンクは無視する。
  repo 内の別ディレクトリへのリンクは辿る順序によらず一度ずつ数え、同じ実体の
  ファイルは重複させない。`.feature` という名前のディレクトリはファイルとして扱わない。
- symlink の manifest を `specproof-update` で更新できなかった。リンク先の実体を
  更新し、リンクは残す。保存の直前にも、実体が repo 内にあることを確かめる。
- 新規作成した manifest が所有者しか読めない権限（0600）になっていた。
- GitHub annotation の値をエスケープする。
- traceability CLI の引数の誤りは、スタックトレースを付けずに 1 行で知らせる。
- repo 外の絶対パスや、repo 外を指すリンクを経由した参照を拒否するとき、リンク先が
  存在するか・権限があるか・ループしているかで文言を変えない。OS のエラー文も出さず、
  常に「is dangling or resolves outside the repository root」で知らせる。
- `specproof detect` と `init --adapter auto` の推奨を一致させ、pubspec の
  コメント行や Flutter のプロジェクト名を正しく扱う。
- drift-check workflow の sticky comment は、Actions bot が書いたものだけを更新する。
- `scripts/release.sh` は INT/TERM で後続処理へ進まず、後始末を一度だけ最後まで行う。

### Security

- scaffold と npm の配布物から `.env*`・`.npmrc`・`playwright/.auth`・テスト生成物を
  除外する。テンプレートの gitignore も `.env.*`（`.env.example` を除く）を無視する。
- manifest は通常ファイルだけを読み、FIFO やデバイスを拒否する。
- 推移的依存 `source-map-js` を監査指摘の修正版（1.2.2）へ更新した。
- `layout.implGlobs` の照合を正規表現から計算量に上限のある方法に替えた。`*` の繰り返しと
  末尾の不一致を組み合わせたパターンで、照合時間が爆発して CI を止められた。一致の意味は
  従来と同じ。あわせてパターンの数（重複を除き 256）と長さ（1024 文字）に上限を設け、
  同じ base のパターンは 1 回の走査で照合する。
- `specproof.config.yaml` 自体にも manifest と同じ読み取りの境界を適用する。repo 外を指す
  symlink、通常ファイル以外（FIFO・ディレクトリ）、1 MiB を超えるファイルを拒否する。
  従来は FIFO で読み込みが止まり、リンク切れは設定なしとして既定値で動いた。
- manifest の link `id` に改行などの制御文字・区切り文字を拒否する。id は check の報告と
  PR コメントにそのまま出るため、見出しや行を偽装できた。
## [0.2.2] - 2026-09-02

### Added

- A dependency audit workflow now blocks pull requests when `npm audit` finds
  moderate-or-higher vulnerabilities.

### Changed

- Traceability manifest loading now rejects files larger than 8 MiB, more than
  10,000 links, more than 1,000 refs per link or 20,000 refs total, empty/NUL
  paths, and oversized path/id/label/heading/hash fields. File hashing for both
  `check` and `update` is capped at 32 concurrent reads, and queued reads are
  cancelled after the first failure.
- GitHub Actions are pinned to reviewed immutable commit SHAs. Generated
  traceability commands pin `@pound79/specproof-traceability` to the scaffold
  release version, and the release script updates/verifies those pins.

### Fixed

- `specproof init` and `specproof setup-agent` now reject pre-existing symbolic
  links in destination ancestors instead of following them to write outside the
  target repository. Template and skill source walks also reject symbolic links.
- Manifest references now enforce physical repository containment immediately
  before hashing: pre-existing symlinks that resolve outside the repository or
  cannot be resolved are rejected while internal symlinks remain supported.
  Concurrent filesystem replacement after validation remains outside the
  check's threat model.
- Updated the transitive `esbuild` dependency to 0.28.2, resolving the Windows
  development-server arbitrary file-read advisory.

## [0.2.1] - 2026-07-07

### Changed

- Playwright template ships its dotenv sample as `env.example` (no leading dot)
  instead of `.env.example`; `specproof init` restores the dot on scaffold, so
  consumers still get `.env.example`. The dotless name keeps the file
  committable and packable in environments where `**/.env.*` deny rules (secret
  scanners, sandboxes, some CI) would otherwise block reading or publishing it —
  the same reason templates already ship `gitignore` rather than `.gitignore`.

### Fixed

- Playwright template dotenv sample referenced the pre-rename
  `bdd-kit.config.yaml` in a comment; corrected to `specproof.config.yaml`
  (missed by the 0.2.0 rename because the sandbox blocked writing `.env.example`).

## [0.2.0] - 2026-07-06

### Changed

- **BREAKING**: Project renamed from `bdd-kit` to `specproof` (see
  [`docs/adr/0000-rename-note.md`](./docs/adr/0000-rename-note.md)). Package,
  binary, config, and skill names all move to the new prefix:
  - npm: `@pound79/bdd-kit` → `@pound79/specproof`, `@pound79/bdd-traceability`
    → `@pound79/specproof-traceability`.
  - bins: `bdd-traceability-check` → `specproof-check`,
    `bdd-traceability-update` → `specproof-update`,
    `bdd-traceability-list` → `specproof-list`,
    `bdd-traceability-stats` → `specproof-stats`.
  - Claude Code plugin: marketplace/plugin id `bdd-kit` → `specproof`
    (`/plugin marketplace add Pound79/specproof` then
    `/plugin install specproof@specproof`).
  - Skills: single entry point `/bdd-kit` → `/specproof`; internal movements
    `bdd-setup` → `specproof-setup`, `bdd-bootstrap` → `specproof-bootstrap`,
    `bdd-new-feature` → `specproof-new-feature`, `bdd-implement` →
    `specproof-implement`, `bdd-sync` → `specproof-sync`.
  - Config file: `bdd-kit.config.yaml` → `specproof.config.yaml`.
  - Draft marker: `# bdd-kit: draft` → `# specproof: draft`.
  - Env var: `BDD_KIT_ENV` → `SPECPROOF_ENV`.

  **Migration** — old and new names interoperate, so there is no forced flag
  day:
  - Config discovery prefers `specproof.config.yaml` and falls back to
    `bdd-kit.config.yaml` with a one-line stderr deprecation warning
    (`bdd-kit.config.yaml is deprecated; rename it to specproof.config.yaml`);
    rename the file at your convenience.
  - The draft-marker detector recognizes both `# specproof: draft` and the
    legacy `# bdd-kit: draft`; only the new marker is ever generated going
    forward.
  - `SPECPROOF_ENV` takes priority; `BDD_KIT_ENV` is still read as a fallback
    where it applied before.
  - The old packages (`@pound79/bdd-kit`, `@pound79/bdd-traceability`) are
    `npm deprecate`d pointing at their replacements and keep working for
    existing installs. Upgrade at your own pace by installing the new package
    names and switching to the new bin names — no aliases are provided for the
    old bins.
- **BREAKING**: file content is now normalized before hashing, heading
  parsing, and draft-marker detection — a leading UTF-8 BOM is stripped and
  `\r\n` is normalized to `\n`. A manifest whose blessed hashes were computed
  against CRLF or BOM-prefixed content will show those refs as drifted on the
  next `specproof-check`. Migration: run `specproof-check`, review the
  reported diffs (they should be no-op content changes), then
  `specproof-update` to re-bless.

### Added

- `specproof-check` (formerly `bdd-traceability-check`) now detects four
  additional kinds of structural drift, surfaced as `warnings[]` entries and
  shown but not failing unless `--strict` is passed:
  - `unregistered-feature` — a `.feature` file under `featuresDir` that no
    link's `features[]` registers.
  - `unregistered-spec-heading` — a heading in an already-referenced spec file
    that no link's `spec[]` registers (file-limited: only markdown files with
    at least one registered spec ref are scanned). Does **not** escalate under
    `--strict` unless the new `strictUnregisteredSpecHeadings: true` config
    flag is also set — even file-limited, a real spec doc can mix several
    domains' headings with intentionally-unlinked sections (revision history,
    glossary) in one file.
  - `unregistered-impl` — a file matching the new `layout.implGlobs` config
    (self-implemented `*`/`**` glob matcher, no new dependency) that no link's
    `impl[]` registers. Opt-in: skipped entirely when `implGlobs` is unset.
    Does **not** escalate under `--strict` unless the new
    `strictUnregisteredImpl: true` config flag is also set.
  - `duplicate-heading` — a registered heading appears more than once in its
    spec file, making the section hash ambiguous.
- `specproof-check --json`'s `warnings[]` entries now include
  `failsUnderStrict: boolean` — the effective per-warning verdict (does this
  warning's `kind` fail under `--strict`, given the resolved
  `strictUnregisteredImpl` / `strictUnregisteredSpecHeadings` config),
  independent of whether the current run actually passed `--strict`. Non-JSON
  output labels each warning line to match: `[warning]` vs `[advisory]`.
  `checkDrift`/`DriftWarning` stay config-agnostic; the field is attached at
  the CLI output layer only. The Playwright/Flutter `specproof-drift-check.yml`
  workflow templates now split the PR comment accordingly — hard warnings are
  listed under "Warnings (fail under `--strict`)"; advisory warnings collapse
  into a `<details>` block so a large `unregistered-impl` count no longer
  visually equates to a blocking failure.
- `DriftReport.bothSidesChanged`: a list of link ids where both a spec ref and
  an impl ref drifted in the same `check` run — the case `specproof-sync` must
  never auto-resolve, now machine-checkable instead of requiring its own
  grouping logic.
- `specproof-update --dry-run` (formerly `bdd-traceability-update
  --dry-run`): previews the hash changes a bless would make (`<linkId> <side>
  <path>: <old 8 chars> -> <new 8 chars>`) without writing the manifest.
  `update`'s return value now also includes the list of changed refs for
  programmatic callers.

## [0.1.6] - 2026-07-01

### Fixed

- Bumped the Claude Code plugin manifests
  (`.claude-plugin/marketplace.json`, `plugins/bdd-kit/.claude-plugin/plugin.json`)
  to match the published npm version. They were stranded at `0.1.4` while npm was
  already `0.1.5`, so `/plugin install` reported the plugin was "already at the
  latest version" even though the code was current.

### Changed

- Release automation now bumps the two plugin manifests in lockstep with the npm
  workspaces (`scripts/release.sh`), and a new `npm run check:versions`
  (`scripts/check-versions.mjs`) asserts all four version sources agree. It runs
  on every PR (CI), in the release script, and as a pre-publish gate in the
  Release workflow, so plugin/npm version drift can neither merge nor publish.

## [0.1.5] - 2026-06-30

### Fixed

- bdd-kit orchestrator no longer treats a non-JS backend (PHP/Laravel, Go,
  Python, etc.) as a reason a repository is "unsupported". Adapter selection
  follows the observable surface (browser UI → Playwright, Flutter app →
  Flutter), not the server language; the orchestrator entry point now carries
  the same backend-agnostic guard `bdd-setup` documents, and `detect` flags
  `composer.json` / `artisan` as a web-backend signal that raises a Playwright
  candidate.
- Corrected `detect` failure guidance: `ENOVERSIONS` is now diagnosed as an npm
  `min-release-age` cooldown (versions newer than the cooldown window are
  filtered out) rather than a private/scoped-registry problem, with the in-place
  `npx -y --min-release-age=0 @pound79/bdd-kit ...` override documented. The
  public-registry override is kept as a separate branch for genuine `E404`
  cases.

### Changed

- Updated the bundled Playwright template dependencies: `playwright-bdd`
  8.5.1 → 9.2.0, `typescript` 5.9.3 → 6.0.3, and `@types/node`
  22.20.0 → 26.0.1.

## [0.1.4] - 2026-06-28

### Fixed

- `resolveRepoRoot` now correctly handles MSYS / Git Bash paths
  (`/c/Users/...`) on Windows by converting to native format (`C:/Users/...`)
  before `path.resolve()`. Guarded by `process.platform === "win32"` to avoid
  false positives on Unix systems.
- `buildDomainList` now normalises backslash `pagesDir` (`src\pages`) to
  forward slashes so manifest path matching works on Windows.
- Manifest-relative path operations in `list.ts` use `path.posix.join` /
  `path.posix.basename` to make the POSIX convention explicit.
- Build scripts use Node.js `fs.chmodSync` instead of shell `chmod` for
  cross-platform compatibility.
- Printed "Next steps" instructions use platform-neutral wording instead of
  Unix-only `cp` command.
- Added `.gitignore` rules for Flutter scaffold generated files (`.dart_tool/`,
  `.flutter-plugins*`, `pubspec.lock`).

## [0.1.3] - 2026-06-28

### Added

- OpenAI Codex support: bdd-kit is now multi-agent. The existing SKILL.md files
  work with any agent that supports the SKILL.md open standard (Claude Code,
  Codex, Gemini CLI, Cursor, etc.).
- `bdd-kit setup-agent <codex|claude>` subcommand to install skills for a
  specific AI coding agent. `setup-agent codex` copies skills to
  `.agents/skills/` for Codex discovery.
- `bdd-kit init --agent <claude|codex>` flag to tailor the "Next steps" output
  to a specific agent.
- `AGENTS.md` at the repo root — project instructions for Codex (equivalent to
  CLAUDE.md for Claude Code).
- `.agents/skills/` directory with full skill copies for Codex skill discovery.

### Changed

- SKILL.md files are now agent-neutral: Claude Code-specific tool references
  (`AskUserQuestion`) replaced with generic wording.
- `bdd-setup` skill install instructions now cover Claude Code, Codex, and
  manual copy.
- README, README_ja, cli README, CONTRIBUTING, and package.json descriptions
  updated from "Claude Code plugin" to "AI coding agent skills (SKILL.md
  standard)".
- npm tarball now includes `skills/` so `setup-agent codex` works from the
  published package.

## [0.1.2] - 2026-06-26

### Changed

- `bdd-kit init` now leads its "Next steps" with the recommended Claude Code
  plugin flow (`/plugin marketplace add` → `/bdd-kit`), with the manual setup
  steps shown as the alternative.
- Fixed the Flutter "Next steps" hint to reference the actual scaffold directory
  instead of a hard-coded `bdd_tests/` path.

- README quick start now leads with the plugin-only path — `/bdd-kit` scaffolds
  the config and e2e package itself, so no manual `npx ... init` or hand-placed
  config is needed. The CLI scaffold is documented as an optional standalone path.

## [0.1.1] - 2026-06-26

### Added

- Per-package READMEs for `@pound79/bdd-traceability` and `@pound79/bdd-kit` so
  the npm package pages render documentation.

## [0.1.0] - 2026-06-26

Initial public release.

### Added

- `@pound79/bdd-traceability` — framework-agnostic, minimal-dependency spec ↔ impl
  ↔ feature traceability engine with SHA-256 drift detection, scenario census
  (`stats`), and configurable heading levels and tags.
- `@pound79/bdd-kit` — `bdd-kit init` scaffolder for Playwright (web) and
  Flutter (`flutter_gherkin`) adapters.
- Claude Code plugin with `bdd-*` skills (bootstrap / new-feature / sync /
  implement) driven by a single `bdd-kit.config.yaml`.
- Documentation: methodology, adapter contract, config schema, and ADRs
  0001–0007.
- Community health files (CONTRIBUTING, CODE_OF_CONDUCT, SECURITY), issue/PR
  templates, Dependabot, and CODEOWNERS.

[Unreleased]: https://github.com/Pound79/specproof/compare/v0.13.1...HEAD
[0.13.1]: https://github.com/Pound79/specproof/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/Pound79/specproof/compare/v0.12.1...v0.13.0
[0.12.1]: https://github.com/Pound79/specproof/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/Pound79/specproof/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/Pound79/specproof/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/Pound79/specproof/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/Pound79/specproof/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/Pound79/specproof/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/Pound79/specproof/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/Pound79/specproof/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/Pound79/specproof/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/Pound79/specproof/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/Pound79/specproof/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Pound79/specproof/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/Pound79/specproof/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/Pound79/specproof/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/Pound79/specproof/compare/v0.1.6...v0.2.0
[0.1.6]: https://github.com/Pound79/specproof/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/Pound79/specproof/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/Pound79/specproof/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/Pound79/specproof/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/Pound79/specproof/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/Pound79/specproof/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/Pound79/specproof/releases/tag/v0.1.0
