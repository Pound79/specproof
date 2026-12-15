# KMP カウンターの E2E テスト

日本語 | [English](README_en.md)

Android アプリの「増やす」ボタンを押し、画面の数字が 0 から 1 になることを Cucumber と Espresso で確かめます。カウンターは `shared/src/commonMain` にあり、Android と JVM の両方を対象にします。[カウンターの仕様](docs/counter.md)

## 準備と実行

1. JDK 21 を用意し、`JAVA_HOME` に設定します。Android SDK Manager で SDK Platform 37、Build-Tools 36.0.0、Platform-Tools をインストールし、`ANDROID_HOME` を SDK のディレクトリに設定します。
2. テスト用の Android エミュレーターを起動するか、USB デバッグを有効にしたテスト端末を接続します。API 26 以上が必要です。`adb devices` で対象の状態が `device` であることを確認します。接続する端末はテスト用のものだけにします。
3. この README のあるディレクトリで次のコマンドを実行します。Windows では `sh gradlew` を `.\gradlew.bat` に置き換えます。最初のビルドで固定バージョンの Gradle と Maven 依存を取得します。

```sh
sh gradlew :shared:jvmJar :androidApp:assembleDebug :androidApp:assembleDebugAndroidTest
sh gradlew :androidApp:connectedDebugAndroidTest
```

2 番目のコマンドはアプリとテスト APK を端末にインストールして全件を実行します。速いケースだけを走らせるときは、同じディレクトリから `sh gradlew :androidApp:connectedDebugAndroidTest -PspecproofSmoke="/設定のあるリポジトリの絶対パス"` を実行します。引用符の中は生成された設定ファイルのあるディレクトリに置き換えてください。これがルート設定の `commands.smoke` に対応します。

| シナリオのタグ | 全件 | smoke |
|---|---|---|
| タグなし、または `@red-contract` のみ | 実行 | 実行 |
| `tags.slow` または `tags.generate`（初期値は `@slow` と `@generate`） | 実行 | 除外 |
| `@draft`・`@human`・`@out-of-scope` のいずれか | 除外 | 除外 |

複数のタグがあるときは除外条件が優先します。smoke は実行のたびにリポジトリの設定からタグ名を読みます。各設定には1個のタグ名を指定します。4つの状態タグは予約済みです。タグ名に空白・括弧・2つ目の `@`・バックスラッシュは含められません。スターターの端末実行はローカルの Android を対象とし、`projects` と `environments` は skill 用の宣言です。実行後、`androidApp/build/reports/androidTests/connected/` のレポートで期待するシナリオ名と実行件数（初期状態では 1 件）を確認してください。実行件数が 0 の場合は未検証です。

## シナリオと根拠を追加する

受け入れ条件は `androidApp/src/androidTest/assets/features/` の日本語 Gherkin に書きます。`CounterSteps.kt` と同じ要領で、画面を操作する step と、表示を照合する step を `androidApp/src/androidTest/kotlin/example/counter/test/` に追加します。テスト APK はこの feature をそのまま読みます。

仕様を変える場合は、`docs/` に利用者から見える振る舞いを書き、それに対応する feature で期待値の不一致を確認してから実装します。既存実装からの feature の起草は初回の導入時に限ります。`traceability.yaml` の `counter` は仕様、共有実装、画面、feature をリポジトリルート基準のパスで結びます。ルート設定の `commands.traceabilityCheck` で差分を調べ、受け入れた変更のリンクだけを `specproof-update --link-id counter` で更新します。

変異を試すには共有実装の `Counter.increment()` で加算量を一時的に 0 にし、同じ端末テストで期待値 1 と実際の表示 0 が報告されることを確認します。加算量を 1 に戻して再実行します。

## drift の検査と PR のコメント

`specproof init` は `.github/workflows/specproof-drift-check.yml` も置き、PR ごとに `specproof-check --strict` を実行します。このワークフローは、同じリポジトリのブランチから出た PR に結果をコメントで投稿し、以後の push ではそのコメントを書き換えます。drift も警告も無く、既存のコメントも無いときは投稿しません。`pull-requests: write` の権限は `comment` ジョブだけに与えます。PR を checkout して npm から取得したエンジンを実行するジョブは、読み取り専用のトークンで動きます。fork からの PR にはコメントせず、注釈と drift-check ジョブの成否で結果を示します。コメントが不要なら、生成したワークフローから `comment` ジョブを削除します。`drift-check comment` を必須のステータスチェックにしている場合は、先に必須の設定から外します。ブランチの保護と CODEOWNERS は [drift のゲートが保証しないこと](https://github.com/Pound79/specproof/blob/main/docs/security-model.md#drift-のゲートが保証しないこと)、通信の範囲は [通信先](https://github.com/Pound79/specproof/blob/main/docs/security-model.md#通信先) を参照してください。

## ソースから導入した場合

KMP 対応版が npm で公開される前に試す場合は、`SPECPROOF_ROOT` にビルド済み specproof のソースディレクトリを指定し、生成先の `specproof.config.yaml` があるディレクトリで実行します。公開前に生成した場合は、KMP 対応版の npm 公開後に `specproof.config.yaml` と `.github/workflows/specproof-drift-check.yml` の両方の固定バージョンをその公開版へ更新してください。

```sh
node "$SPECPROOF_ROOT/packages/traceability/dist/cli-check.js" --strict --json
node "$SPECPROOF_ROOT/packages/traceability/dist/cli-stats.js" --strict --json
```
