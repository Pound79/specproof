# @pound79/specproof

[English](README.md) | 日本語

Node.js 24 以上で、既存リポジトリに BDD の設定、テストパッケージ、drift 検査の PR ワークフローを作成する CLI です。AI エージェントを使う場合は [specproof の skill](https://github.com/Pound79/specproof/blob/main/README_ja.md) を導入して `/specproof` から始めると、フレームワークの判定と設定の調整を順に進められます。

## 使い方

リポジトリ直下で実行します。個別インストールは不要です。

```sh
npx @pound79/specproof detect --json
npx @pound79/specproof init --adapter auto
```

`detect` はファイルを変更せず候補を表示します。`--json` で機械可読な結果を出します。`init` は `--adapter` で明示的に選択できます。KMP の対応版と手順は下記を参照してください。`auto` は高い確度の候補が1件、またはそれがなく中程度の候補が1件（React アプリなど）なら採用します。候補が競合する場合や確度が低い場合は明示してください。

| init のオプション | 意味 |
|---|---|
| `--adapter <playwright\|flutter\|kmp\|auto>` | 必須。使用するアダプターを選択します。 |
| `--dir <e2e-dir>` | 生成先。リポジトリ内に置きます。既定と異なる場合は生成設定内のパスも更新します。 |
| `--force` | 既存ファイルを上書きします。`.github/workflows/` の既存 CI ワークフローは `--force` でも上書きしないので、変更は手で統合します。 |
| `--agent <claude\|codex>` | 完了後の案内を指定したエージェント向けにします。省略時は両方を表示します。 |

`init` は `.github/workflows/specproof-drift-check.yml` も書き込みます。このワークフローは PR ごとに `specproof-check --strict` を実行します。同じリポジトリのブランチから出た PR には結果をコメントで投稿し、以後の push ではそのコメントを書き換えます。drift も警告も無く、既存のコメントも無いときは投稿しません。そのための `pull-requests: write` の権限は `comment` ジョブだけに与えます。fork からの PR にはコメントしません。コメントが不要なら `comment` ジョブを削除します。`drift-check comment` を必須のステータスチェックにしている場合は、先に必須の設定から外します。[通信先](https://github.com/Pound79/specproof/blob/main/docs/security-model.md#通信先)を参照してください。

## KMP

Kotlin Multiplatform の新規プロジェクトは `kmp` を明示して始めます。空のリポジトリには `auto` が判定するための Gradle 設定がありません。配布版は `npx @pound79/specproof init --help` の一覧に `kmp` があれば、プロジェクト直下で `npx @pound79/specproof init --adapter kmp` を使えます。

npm 公開前に試す場合は、KMP の足場を含む specproof のソースを用意し、そのルートから Node.js 24 以上で実行します。

```sh
SPECPROOF_ROOT="$(pwd -P)"
npm ci
npm run build
mkdir ../my-kmp-app
cd ../my-kmp-app
node "$SPECPROOF_ROOT/cli/dist/index.js" init --adapter kmp
```

プロジェクト直下に `specproof.config.yaml`、`kmp-e2e/` に独立した Gradle プロジェクトができます。生成先は `--dir` で変更できます。生成した `kmp-e2e/README.md` に沿って JDK・Android SDK を準備し、実機またはエミュレーターを接続して、生成先で端末テストを実行します。

```sh
cd kmp-e2e
sh gradlew :androidApp:connectedDebugAndroidTest
```

生成された traceability コマンドは、設定に固定したエンジンを npm から取得します。ソース版で静的検査する際はプロジェクト直下で `node "$SPECPROOF_ROOT/packages/traceability/dist/cli-check.js" --json` と `node "$SPECPROOF_ROOT/packages/traceability/dist/cli-stats.js" --json` を使うと、足場と同じリビジョンで検査できます。公開前に生成した場合は、KMP 対応版の npm 公開後に `specproof.config.yaml` と `.github/workflows/specproof-drift-check.yml` の両方の固定バージョンをその公開版へ更新してください。

既存プロジェクトでは `detect --json` がリポジトリ直下・`kmp/`・`kmp-e2e/` と、それぞれの `app/`・`shared/`・`composeApp/` の Gradle ビルドファイルを調べます。Kotlin Multiplatform プラグインの適用、または標準の version catalog で対応する alias の適用が検出対象です。それ以外の配置では `--adapter kmp` を明示できます。複数候補が競合した場合は、テスト対象に合う adapter を明示してください。Kotlin Multiplatform を適用していない Android アプリに合う adapter はありません。ルートか `app/` のビルドファイルが Android の application / library プラグインを適用していれば、`auto` はルートの `build.gradle` を web backend と読まず、`init` は `--adapter` の明示を求めます。それ以外のモジュール構成は見分けません。通常の再実行では、ルートの既存の `specproof.config.yaml`（または `.yml`）と既存ファイルを保持します。保持した設定の adapter か `layout.e2eRoot` が今回の指定と違う場合は、成功のまま stderr に警告を出します。既に実行しているスイートは、[既存プロジェクトの設定例](https://github.com/Pound79/specproof/blob/main/docs/adapter-contract.md#kmp)に沿って feature と製品コードのパスを登録できます。

## エージェントへの導入

```sh
npx @pound79/specproof setup-agent codex
npx @pound79/specproof setup-agent claude
npx @pound79/specproof setup-agent codex --force
```

Codex 用の skill は `.agents/skills/` に作成します。Claude Code の場合はインストール手順を表示します。

## 配置先と既存ファイル

配置先に空白や引用符を含める場合は、CLI に渡す `--dir` の値を shell で引用する。
生成設定は YAML と shell の両方に合わせて引用し、ディレクトリ名をコマンドとして実行しない。
制御文字を含む配置先は、ファイルを書き込む前に拒否する。

```bash
npx @pound79/specproof init --adapter playwright --dir 'e2e tests'
```

`init` / `setup-agent` は、配置先の symlink を `--force` でも拒否する。複数の
hardlink を持つ既存ファイルは、`--force` で上書きする時に拒否する（上書きしない
ファイルは従来どおり skip する）。hardlink の共有先がリポジトリ内か外かは判別せず、
共有ファイルを上書きしない。別プロセスによる検査後のパス差し替えには排他を保証しない。
書き込みの途中で失敗した `init` は、その実行で作ったファイルを消し、`--force` で上書きしたファイルを
元の内容と権限に戻してから止まる（作ったディレクトリは空になったものだけを消す）。取り消しの前に
パスの安全の検査をやり直し、別のプロセスが置き換えたファイルには触らず、戻せなかったものとして示す。

配置先に `.gitignore` が既にあると、`init` はそれを書き換えない（`--force` のときだけ雛形で上書きする）。
その代わり、雛形の `.gitignore` にある秘密と実行結果の除外（playwright は `.env`・`.env.*`・`.npmrc`・
`playwright/.auth`・`test-results`・`playwright-report`、flutter・kmp は `.env`・`.env.*`・`.npmrc`、kmp はさらに `*.jks`・`*.keystore`・`local.properties`）のうち、
既存のファイルで除外されていない行を警告として stderr に並べる。比べるのは行の文字列で、末尾の空白と
先頭の `/` を無視し、後の行の否定（`!.env` など）は前の除外を打ち消すとみなす。末尾の `/` はディレクトリの
項目（`test-results/` など）では同じとみなし、ファイルの項目（`.env/` など）では除外とみなさない。
`.env*` のような同等のパターンや親ディレクトリの `.gitignore` での除外は判定しないので、
警告に出た行は実際に追跡されうるかを確かめてから足す。既存の `.gitignore` が通常のファイルでない・1 MiB を超える・
読めないときは、`init` を止めず、どの除外も無いものとして警告する。

[トレーサビリティエンジン](https://www.npmjs.com/package/@pound79/specproof-traceability)・[MIT ライセンス](LICENSE)
