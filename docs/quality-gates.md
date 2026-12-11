# 品質チェック基準

[English](quality-gates_en.md) | 日本語

[開発環境と検証](../CONTRIBUTING_ja.md#開発環境と検証)の順に実行します。TypeScript は strict です。Biome は到達不能コード・debugger・曖昧な等価比較を検出し、引用符・セミコロン・字下げ・改行の書式も検査します。

Vitest はテストを除く TypeScript ソース全体を測定し、CLI 入口も含めます。子プロセスで実行した CLI の経路は Vitest 側に計上されない場合があります。ワークスペースごとの下限と worker 数は [CLI の設定](../cli/vitest.config.ts)と[エンジンの設定](../packages/traceability/vitest.config.ts)が正本です。下限を下げる変更には理由とレビューが必要です。

大きい manifest のテストが制限時間内に収まるよう Vitest はエンジンで1、CLI で最大2 worker とし、スクリプト試験はファイル単位で直列に実行します。並行性は各ケース内で検証します。参照数の境界は20,001件で試験します。シグナル試験では Git の代役を使い、実際の終了経路で終了状態、復元、一度だけの後始末を確かめます。

## 秘密情報の検査

このリポジトリでは、GitHub の secret scanning と push protection は提供元の決まった形式しか検出しません。[Secret Scan](../.github/workflows/secret-scan.yml) は CI と同じ条件で gitleaks を既定の規則で起動し、checkout したコミットから辿れる履歴をすべて検査します。PR では main と PR のコミット、main への push では main です。他のブランチは検査しません。検出した値はログに出しません。同じ行にある別の値が伏せられずに出るのを避けるため、ログには検出の件数だけを出します。場所を確かめるときは、ワークフローと同じ設定とオプションに `--verbose` を足して、gitleaks を手元で実行します（同じオプションのままでは件数しか出ません）。手元の出力には値が平文で出ることがあるので、公開の場所に貼りません。既定の規則はすべての形の秘密を検出するわけではありません。gitleaks のリリースのバイナリは版と SHA-256 で固定し、手動で更新します。リポジトリ内の `.gitleaks.toml` と `gitleaks:allow` のコメントでは除外できず、`.gitleaksignore` があると検査が失敗します。`.gitattributes` でも中身を隠せません。マージコミットだけに入れた変更も検査します。ただし既定の規則は、lockfile（`package-lock.json` など）、`node_modules/`・`vendor/` の配下、`gradlew`、画像や PDF などのパスを検査の対象から外します。コミットメッセージ、UTF-16 のファイル、サブモジュールと LFS の中身も検査しません。PR のコミットは push した時点で公開されるので、この検査は公開を防ぐものではなく、見つけるものです。検出したら、履歴から消すだけでなく資格情報を無効にします。誤検知を除外するときはワークフローの検査設定を変更し、その変更を除外するコードと同じ注意でレビューします。

## 後続 PR の base を変更するとき

通常の PR を別の PR のブランチに積む場合、[CI](../.github/workflows/ci.yml) は main を対象にした PR だけで動きます。base を main に変更したときにも検証するため、`pull_request` の `edited` を既定の3種類（`opened`、`synchronize`、`reopened`）に加えています。[Dependency Review](../.github/workflows/dependency-review.yml) も新しい base との差分を再検査します。タイトルや本文の編集でも再実行されます。必須ジョブを編集内容で skip しません。

GitHub による自動 base 変更で実行が起きるかは、実際の PR で確認してください。新しい base に対する PR のチェックが起動しない場合は、責任者が PR を close・reopen して `reopened` を発火させ、最新 head と base で必須チェックが成功したことを確かめてからマージします。古い base に対する成功や未実施のチェックで代替しません。
