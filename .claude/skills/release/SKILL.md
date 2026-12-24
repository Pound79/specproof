---
name: release
description: >
  Release / publish a new version of the specproof npm packages
  (@pound79/specproof = cli, @pound79/specproof-traceability = packages/traceability).
  specproof の新バージョンを切る / publish するときに使う。トリガ例: "リリースして",
  "v0.1.5 を出して", "バージョンを上げて publish", "cut a release", "bump and tag".
  Prepares a release for scripts/release.sh, which bumps every workspace version
  + the lockfile + the two Claude Code plugin manifests, stamps the CHANGELOG,
  verifies all version sources agree, commits, tags vX.Y.Z, and pushes — the tag
  fires .github/workflows/release.yml, which publishes to npm with provenance.
  The agent stops after the --dry-run; a human runs the script itself.
---

# Release specproof

specproof の npm パッケージをリリースする。**機械的処理は `scripts/release.sh` が担う**ので、
このスキルは判断が要る部分 — バージョン選定・CHANGELOG 執筆・`--dry-run` での確認 — を担当する。
**`scripts/release.sh` の本番の実行（commit・タグ・push・npm 公開）は人間が端末で行う。**
エージェントは `--yes` を付けて実行しない（理由は手順 4）。

## 必ず理解しておく前提

- リリースは `.github/workflows/release.yml` が **`v*` タグの push で発火**し、各 `package.json` の
  `version` を読んで npm publish する。**既に publish 済みのバージョンは skip**。
- **タグ名 ≠ publish される version**。version は `package.json` から読まれる。ただし
  `release.yml` の `build` job 冒頭で `v<tag> == v<cli/package.json version>` を検証しており、
  不一致なら **npm publish の前に**失敗する（`package.json` を上げずにタグだけ打つケースを含む。
  `publish` job は `needs: build` なので、build が落ちれば publish は走らない）。
  この検証は npm publish より前に置くことが必須 — publish は取り消せないため、後段（Release 作成）
  で検出しても手遅れ。
- `npm version --workspaces` は `package.json` だけでなく **`package-lock.json` も更新**する。怠ると
  workflow 冒頭の `npm ci` が不整合で落ちる。`scripts/release.sh` はこの更新を検証する。
- **Claude Code プラグインは別チャネル**。プラグインの version は npm ではなく
  `.claude-plugin/marketplace.json`（`metadata.version`）と
  `plugins/specproof/.claude-plugin/plugin.json`（`version`）から読まれる。これらは npm workspace の外なので
  `npm version --workspaces` では**絶対に更新されない** → `scripts/release.sh` が明示的に bump する。
  ここを怠ると、コードは新しいのにプラグインだけ旧バージョンに据え置かれる（`/plugin install` が「既に最新」と誤報告する）。
  4つの version 源（cli / traceability / marketplace / plugin）が一致するかは `npm run check:versions` が検証し、
  CI（`ci.yml`）で毎 PR 走るほか、Release workflow（`release.yml`）でも publish 前ゲートとして走る（ドリフト時は publish されない）。
- Release workflow は 3 job で動く:
  1. `build`（`id-token` なし）— タグと版の照合、`npm ci --ignore-scripts`（依存の install script を
     動かさない）・`check:versions`・typecheck・build・test の順（`--ignore-scripts` では workspace の
     `prepare` も動かないため、build 済みの CLI を使うテストより前に build する）、
     2 パッケージの `npm pack`、tarball を `npm-tarballs` artifact に upload。
  2. `publish`（`id-token: write`）— artifact を download し、ディレクトリに 2 つの tarball 以外が
     無いことと、`scripts/verify-publish-tarball.sh` で tarball を検査してから
     `npm publish <tarball> --provenance` する。依存のコードは実行しない。
  3. `release` — GitHub Release を作成する。
- npm への認証は **Trusted Publishing（OIDC）**。npm token の secret は使わない。npmjs.com の
  両パッケージ（`@pound79/specproof`・`@pound79/specproof-traceability`）に、GitHub Actions の
  Trusted Publisher（user `Pound79` / repo `specproof` / workflow `release.yml` / environment なし /
  **Allow `npm publish` にチェック**）が登録されている必要がある。workflow のファイル名や
  environment を変えたら、npmjs.com 側の登録も同時に直す。
- publish は `id-token: write` + `--provenance` で行われるため supply-chain 来歴が付く。
  **必ずこの workflow 経由でリリースする**（ローカルからの手動 `npm publish` は使わない）。
- npm publish 成功後、workflow が `gh release create` で GitHub Release も自動作成する
  （`scripts/changelog-section.mjs <version>` が CHANGELOG.md の該当バージョン節をそのまま notes
  本文にする。既に同名 Release があれば skip）。**タイトルは `vX.Y.Z` のみ**（過去の
  `vX.Y.Z — <一言要約>` 形式は人手による要約なので自動生成の対象外）。見出し的な一言を足したい
  場合はリリース後に手動で `gh release edit v<version> --title "v<version> — <要約>"`。
  version に `-` を含む場合（例: `0.3.0-rc.1`。`scripts/release.sh` の semver 正規表現が
  prerelease suffix を許可している）は GitHub Release に自動で `--prerelease` を付け、
  通常リリースの `Latest` 扱いにはならない。同様に npm publish も dist-tag を
  `next`（通常は `latest`）に切り替えるため、`npm i @pound79/specproof` が誤って
  prerelease を解決することはない。

## 手順

### 1. バージョンを決める
- 直近タグ: `git tag --sort=-v:refname | head -1`
- npm の現状: `npm view @pound79/specproof version`
- 変更内容から semver を判断（破壊的変更 = major / 機能追加 = minor / 修正のみ = patch）。
- 両パッケージは lockstep（同一バージョン）で運用している。`npm version --workspaces` が両方を揃える。

### 2. main を最新化
```bash
git switch main && git pull --ff-only origin main
```
SSH が使えない環境では、この `git pull` で止まる。送り方を自分で切り替えず、出力を示して
この手順から先（手順 4 の `--dry-run` を含む）を人間に頼む。

#### Dependabot が見ない部品の確認
`actions/github-script` と gitleaks は、リリースのたびに手で確かめると `SECURITY.md` で約束している。
調べ方と、見つかったときの直し方は `RELEASING.md` の「Before releasing: check what Dependabot does
not watch」に従う。
- 固定した版、調べた先、結果（該当なし / 該当あり / 未確認）を部品ごとに控え、手順 4 で示す。
- 取得に失敗したものは「未確認」とし、「該当なし」と書かない。
- 該当ありか未確認が残れば、手順 3 に進まずに止まり、人間に伝える。

### 3. CHANGELOG の `## [Unreleased]` を執筆（このスキルの主担当）
- 前回タグからの差分を読む: `git log v<last>..main --oneline`
- 各コミット / PR を Keep a Changelog 形式（`### Added/Changed/Fixed/Removed`）に整理し、
  `CHANGELOG.md` の `## [Unreleased]` 直下に bullet を書く。該当する PR 番号
  （例: `(#123)`）を各項目に添える。
- 今後のリリースでは、互換性変更とその移行手順を、同じリリース節の中に日本語と英語の
  両方で書く（`RELEASING.md` / `RELEASING_ja.md` の規則）。片方の言語だけ書いて済ませない。
- publish 物に影響しない純内部変更（CI 設定変更など）は省略するか `Changed` に簡潔に。
- **コミットは不要**。`scripts/release.sh` は CHANGELOG.md の未コミット編集だけは許容し、
  stamp 後にバージョン bump とまとめて 1 コミットにする（他の未コミット変更があると弾く）。

### 4. `--dry-run` で確かめ、本番の実行を人間に渡す
エージェントが実行するのは `--dry-run` だけ:
```bash
scripts/release.sh <version> --dry-run   # 例: scripts/release.sh 0.1.5 --dry-run
```
次を示して止まる:
- バージョン、`--dry-run` の出力、CHANGELOG の `[Unreleased]` の差分
- 手順 2 で控えた、Dependabot が見ない部品の確認の結果
- 送り先（URL のホストとリポジトリのパスだけ）。認証情報（`user:token@` など）が出力に
  載らないよう、生の `git remote get-url` は実行せず、出力の段階で伏せる:
  `git remote get-url --push --all origin | sed -E 's#^(https?://)[^@/]*@#\1<redacted>@#'`。
  `<redacted>` が出たら push 先として示さず、remote に認証情報が入っていると人間に伝える。
  送るもの（`main` とタグ `v<version>`）、タグの push で npm 公開が始まること
- 人間が端末で実行するコマンド: `scripts/release.sh <version>`（または
  `npm run release -- <version>`）。スクリプトの確認プロンプトに人間が答える

`--dry-run` は origin のタグを `git ls-remote` で確かめる。手順 2 の `git pull` が通ったのに
ここで origin に届かず止まったときも、その出力を示し、`--dry-run` を人間に実行してもらう。

本番の実行をエージェントが行わない理由: スクリプトは commit・タグ・push を 1 回で行うので、
送るコミットの SHA を実行前に示せない。また確認プロンプトに答えられないエージェントが
完走させるには `--yes` が要り、人間が内容を見る機会が無いまま公開まで進む。

スクリプトがやること（**失敗しうる検証・検査は mutation 前**に実行し、さらに **mutation
（bump / stamp）は snapshot され、コミット成立前に失敗・中断すれば自動 rollback** されるので、
半端な bump 状態が残らない設計）:
1. 前提チェック（main 上 / CHANGELOG 以外 clean / タグ未存在）+ CHANGELOG `[Unreleased]` が空でないか検証
2. `npm ci`（node_modules が無い時のみ）+ `npm run typecheck && npm run build && npm test`（`--skip-checks` で省略可）
3. `npm version <version> --workspaces --no-git-tag-version`（package.json 群 + lockfile）
4. プラグインマニフェスト2つ（`.claude-plugin/marketplace.json` + `plugins/specproof/.claude-plugin/plugin.json`）を `<version>` に bump
5. CHANGELOG を stamp（`[Unreleased]` → `[<version>] - <date>`、compare link も更新）
6. `node scripts/check-versions.mjs` で全 version 源の一致をアサート（不一致なら rollback して中断）
7. 差分を表示し **push 前に確認プロンプト**（`--yes` で省略可）
8. `chore: release v<version>` を commit → `v<version>` タグ作成 →
   `git push --atomic origin main <tag>` で **main とタグを一括 push**（タグ push で publish 発火）

便利オプション:
- `--dry-run` — 前提チェックして実行計画だけ表示（変更しない）。まず叩いて確認すると安全。
- `--yes` — 確認プロンプトを飛ばす（CI / 非対話）。エージェントは使わない。
- `--skip-checks` — ローカル検証を省略（CI 側でも走る）。
- `--allow-empty-changelog` — Unreleased が空でもリリース（非推奨）。この場合 CHANGELOG に
  該当バージョン節の本文が無いため、Release workflow は自動で `--generate-notes`
  （コミットログからの自動生成）にフォールバックする。

### 5. リリース後の検証
```bash
gh run watch                                  # Release workflow を監視
npm view @pound79/specproof@<version> version             # <version> が存在すれば成功
npm view @pound79/specproof-traceability@<version> version
gh release view v<version>                    # GitHub Release も自動作成されているはず
```
GitHub Release は workflow が自動作成する（上記「必ず理解しておく前提」参照）。手動での
`gh release create` は不要 — 二重作成にはならない（既存タグの Release があれば workflow 側が skip する）。

## トラブルシュート

- **npm は新しいのにプラグインだけ旧バージョンのまま**（`/plugin install` が「既に最新」と言う）→
  プラグインマニフェスト2つの version bump 漏れ。`npm run check:versions` で不一致を確認し、
  `.claude-plugin/marketplace.json` と `plugins/specproof/.claude-plugin/plugin.json` を揃える。
  正攻法は次の patch を `scripts/release.sh` で切ること（4源を lockstep で bump する）。
- **`build` job の `Verify tag matches package version` で落ちる** → 打ったタグと `cli/package.json` の
  version が食い違っている（`package.json` の bump 忘れ、またはタグの打ち間違い）。npm publish の
  前に落ちるので安全。`npm view <pkg> version` で現状を確認し、タグを打ち直すか
  `package.json` を揃えてから再タグする。タグの push は公開を始めるので、打ち直しは人間が行う。
- **何も publish されない / workflow が skip した**（上記チェックは通ったのに）→
  既に publish 済みのバージョンでタグを打った。`npm view <pkg> version` で確認し、version を上げ直して
  新しいタグを切る（手順 1〜4 をやり直し、本番の実行は人間が行う）。
- **publish ステップが `E404 Not Found - PUT https://registry.npmjs.org/@pound79%2f...`・`E401`・
  `ENEEDAUTH` などの認証関連エラーで落ちる** → `E404` もパッケージが無いのではなく認証の失敗。
  次を確認する: そのパッケージの npmjs.com の Trusted Publisher 設定（repo・workflow ファイル名・
  environment・Allow `npm publish`）、publish job の `id-token: write`、runner の npm のバージョン
  （Trusted Publishing には npm 11.5.1 以上が要る）。エラーコードだけで原因を決めつけない。直したら
  人間が `gh run rerun <run-id> --failed` で失敗した job だけ再実行する（publish 済みの版は skip される）。
- **`Verify the downloaded artifact` か `verify-publish-tarball.sh` が `refusing to publish` で落ちる**
  → build job の成果物が想定と違う（artifact に 2 つの tarball 以外がある、または tarball から npm が
  読む `package.json` が checkout と一致しない・`.git` を含む）。正規の手順では起きないので、build 中に
  package.json を書き換える変更が入っていないか、依存が改ざんしていないかを調べる。検査を外して
  通さない。原因を直したら新しい patch 版で切り直す。
- **workflow が `npm ci` で落ちる** → `package-lock.json` が package.json と不整合。
  手で version を編集していないか確認し、`npm version --workspaces` で揃え直す（スクリプト経由なら自動）。
- **スクリプトがリリースコミットの後でタグの作成か push に失敗した** → スクリプトが表示する
  続きの `git tag` / `git push --atomic` は人間が実行する。エージェントは出力を読んで状態を説明する。
- **`git push` が SSH で失敗する制限環境** → エージェントは送り方を自分で切り替えない。失敗の
  出力を示し、人間が HTTPS で送るときのコマンド（token を config に残さない）を渡す:
  ```bash
  git -c credential.helper='!gh auth git-credential' \
    push --atomic https://github.com/Pound79/specproof.git HEAD:main v<version>
  ```
- **間違ったタグを push してしまった（publish 前に気づいた）** →
  人間が `git push --delete origin v<version>` でリモートタグを削除（既に publish 済みなら npm の unpublish は
  原則不可なので、次の patch を出す）。
- **GitHub Release が CHANGELOG ではなく自動生成 notes になった** →
  `CHANGELOG.md` に `## [<version>]` 節が無い、または節が空（`scripts/release.sh` を通さず
  手でタグを打った、または `--allow-empty-changelog` を使った等）。`node scripts/changelog-section.mjs <version>`
  をローカルで実行して、CHANGELOG 由来の notes を作れる状態か確認する。
- **`Create GitHub Release` ステップ自体が失敗する**（npm publish 自体は成功している）→
  GitHub API / `contents: write` 権限 / tag / 既存 Release の状態などを確認する。publish 済みの npm
  パッケージには影響しない（この失敗はロールバック対象ではない）。
