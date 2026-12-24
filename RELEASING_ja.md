# リリース手順

[English](RELEASING.md) | 日本語

## 対象と準備

`@pound79/specproof`（`cli/`）と `@pound79/specproof-traceability`（`packages/traceability/`）を npm に公開します。Claude Code プラグインは GitHub から配布し、marketplace の `metadata.version` とプラグインの `version` を使います。リリーススクリプトは workspace、lockfile、両プラグイン manifest、同梱アダプターの設定と drift ワークフローの固定バージョンを揃えます。CI と公開直前に `npm run check:versions` で照合します。

```sh
git switch main && git pull --ff-only origin main
# Dependabot が見ない 2 つの部品を確かめる（次の節）
# CHANGELOG.md の [Unreleased] に今回の変更を書く
npm run release -- 0.1.5 --dry-run
npm run release -- 0.1.5
```

バージョンは今回の値に置き換えます。今後の互換性変更と移行手順は同じリリース節に日英で書いてください。`main` 上で実行し、`CHANGELOG.md` 以外の未コミット変更がなく、対象タグが未作成であることを確認します。

## リリース前: Dependabot が見ない部品の確認

次の2つは、リリースのたびに手動で確認すると [SECURITY_ja.md](SECURITY_ja.md) で約束しています。リリーススクリプトは確認しません。

| 部品 | 版を固定している場所 |
|---|---|
| `actions/github-script` | `templates/*/github-workflows/specproof-drift-check.yml`（すべてのアダプター） |
| gitleaks のバイナリ | `.github/workflows/secret-scan.yml` の `GITLEAKS_VERSION` と `GITLEAKS_SHA256` |

それぞれについて、次を行います。

1. 固定した版に当たる脆弱性の情報が無いかを、[GitHub Advisory Database](https://github.com/advisories) と、上流のリポジトリ（[actions/github-script](https://github.com/actions/github-script)、[gitleaks/gitleaks](https://github.com/gitleaks/gitleaks)）の Security タブとリリースノートで調べます。取得に失敗したときは「無い」とみなしません。
2. あれば、SECURITY_ja.md の期限内に直します。固定した版を PR で更新し、取り込んでからリリースします。上流に修正版が無ければ、SECURITY_ja.md のとおり、回避策か、影響するコード経路に到達しない理由を公開します。
   - `actions/github-script`: 上流のリリースのタグが指すコミット SHA を使い、`# vX.Y.Z` のコメントも直します。全アダプターと、`cli/src/__tests__/templates.test.ts` の `EXPECTED_ACTION_SHAS` を一緒に変えます。
   - gitleaks: 版と SHA-256 を一緒に変えます。`gitleaks_<version>_linux_x64.tar.gz` の SHA-256 は、リリースの `gitleaks_<version>_checksums.txt` から取ります。自分でダウンロードしたファイルから計算した値は使いません。
3. 無ければ、新しい版が出ているだけの理由ではリリースを止めません。

どちらかを確認できなかったときは、確認できるまでリリースしません。

## コマンドと復元

```text
scripts/release.sh <version> [--yes] [--skip-checks] [--allow-empty-changelog] [--dry-run]
```

- `--dry-run` は前提を確認して計画を表示します。`--yes` は push 前の最終確認を省略します。
- `--skip-checks` はローカルの型検査・ビルド・テストを省略します。CI では実行します。
- `--allow-empty-changelog` は例外的に空の `[Unreleased]` を許可します。

スクリプトは検査を実行し、対象ファイルを退避してから版、CHANGELOG の見出し・比較リンクを更新します。全 workspace と lock entry が指定版に一致することを確かめます。既に同版の未公開候補でも実行でき、その場合は lockfile の差分がなくても構いません。確認を拒否するか更新に失敗した場合は対象ファイルと stage を復元します。並行して stage された無関係なファイルはリリースコミットに含めません。

リリースコミットを作った後でタグの作成や push に失敗した場合は、ファイルを復元しません（変更は既にコミットにあります）。スクリプトは残った状態と続きのコマンドを表示するので、同じ版でスクリプトを再実行せず、表示された `git tag` と `git push --atomic` を実行します。CHANGELOG に同じ版の見出しが既にある場合と、origin のタグを確認できない場合（ネットワークや資格情報の失敗）は、何も変更せずに止まります。ローカルの `main` に `origin/main` に無いコミットがある場合も止まります。push はローカルの `main` をそのまま送るので、そのコミットは PR も CI も通らずに公開されるためです。PR で取り込むか取り除いてから、実行し直します。

承諾後、`chore: release vX.Y.Z` のコミットとタグを作り、`main` とタグを一度の `git push --atomic` で送ります。タグの push により公開が始まります。同版候補の受理は公開許可を代替しません。差分だけを準備するフラグはありません。公開対象のコミットが変わったら、最終 SHA で版・検査・tarball・空の導入先での動作を改めて確認します。

## 公開ワークフロー

[Release ワークフロー](.github/workflows/release.yml)は `v*` タグで起動し、タグと `cli/package.json` の版を照合します。続けて、タグの指すコミットが `origin/main` に載っていることを確かめ、載っていなければ依存を入れる前に失敗します。merge されていない branch や手元だけのコミットに付けた `v*` タグは公開しません。これは付け間違いを防ぐ検査で、タグを push できる人に対する境界ではありません。実行されるのはタグの指すコミットにあるワークフローなので、この検査が入る前のコミットや、検査を消したコミットに付けたタグは検査されません。`v*` タグを作れる人は、リポジトリの ruleset で制限します。npm に公開する版は各パッケージの manifest から決まり、既に公開済みの版は飛ばします。

1. **build** は `npm ci --ignore-scripts`、ビルド、テスト、両パッケージの `npm pack` を行い、tarball を `npm-tarballs` として渡します。このジョブは OIDC の公開資格情報を発行できません。
2. **publish** は期待する2つの tarball を検査し、`id-token: write` を使って `npm publish <tarball> --provenance` を実行します。依存をインストールせず、パッケージのスクリプトも実行しません。来歴はビルドの正しさを証明しないため、入力とビルド工程のレビューも必要です。公開する npm の pacote と同じ cache を使って manifest を取り出し、チェックアウトした `package.json` とバイト単位で照合します。`.git` を含む tarball は拒否します。npm が README 等から導く一部の値を除き、npm が解釈した manifest も一致させます。`binding.gyp`、`server.js`、`AUTHORS` からの暗黙の変更や、ビルド時の `publishConfig`・タグ・スクリプトの差し替えを防ぐためです。
3. **release** は npm の公開後、該当する CHANGELOG 節を本文にして GitHub Release を作成します。手作業での Release 作成は不要です。

## 公開の確認と再試行

```sh
# 確認するリリースのチェックアウトで、リポジトリのルートから実行する
version=$(node -p "require('./cli/package.json').version")
gh run watch
npm view "@pound79/specproof@$version" version
npm view "@pound79/specproof-traceability@$version" version
gh release view "v$version"
```

npm の trusted publisher は両パッケージで、所有者 `Pound79`、リポジトリ `specproof`、ワークフロー `release.yml`、Environment なし、`Allow npm publish` を指定します。OIDC に失敗すると npm の代替トークンで E404 または E401 が出ることがあります。設定を確認し、`gh run rerun <run-id> --failed` でやり直します。既に公開した版は再公開しません。

Claude Code の `.claude/skills/release/` は履歴から変更記録を準備し、`--dry-run` の結果を示すところで止まります。スクリプトの本番の実行（コミット・タグ・push・公開）は、確認プロンプトに答えられる人が端末で行います。スクリプトは push するコミットを実行中に作るので、エージェントは送る内容を事前に示して承認を得られないためです。SSH を使えない環境では、人が次のコマンドでコミットとタグを HTTPS 経由で送れます。資格情報は保存しません。

```sh
git -c credential.helper='!gh auth git-credential' push --atomic https://github.com/Pound79/specproof.git HEAD:main v0.1.5
```
