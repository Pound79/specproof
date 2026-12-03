# レビュアーの評価

日本語 | [English](review-evals_en.md)

[PR レビュー規約](../REVIEW_ja.md)に従うレビュアー（人・AI エージェント・その指示文）を、
正解を定めた評価ケースと PR の記録から測る手順です。specproof 自身の開発のための仕組みで、
利用者向けの CLI・skill・雛形には含まれません。

## 構成

| 場所 | 内容 |
|---|---|
| `scripts/review-eval/cases/<id>.md` | レビュアーに渡す入力。PR の目的、受け入れ条件、レビュー状態、差分の抜粋 |
| `scripts/review-eval/expected/<id>.json` | 正解。分類、期待する判定、見つけるべき問題。レビュアーには渡さない |
| `scripts/review-eval.mjs` | 入力の出力と、決定的な集計。モデルを呼ばない |
| `scripts/review-eval.test.mjs` | ケースの整合と集計の単体テスト。`npm test` と CI で走る |

ケースの名前（`c01` など）と本文は、正解を推測できる語を含めません。分類と正解は期待値の側だけに
置きます。

## 評価の実行

モデルを呼ぶ評価は、人が手元で必要なときに行います。CI は決定的な単体テストだけを走らせ、
課金を伴うモデルの呼び出しをしません。

1. ケースの入力を出力し、評価するレビュアーに渡す。出力はケースの本文、回答の書式、レビュー規約
   （`REVIEW.md`）の全文を含むので、レビュアーにリポジトリを読ませる必要は無い。`expected/` が
   読めるチェックアウトの中では動かさず、出力した文字列だけを渡す。

   ```sh
   node scripts/review-eval.mjs prompt c01
   ```

2. レビュアーの回答（判定と指摘の JSON）を、リポジトリの外のディレクトリに `<id>.json` として
   保存する。
3. レビュアーとは別の判定者（人、または正解を見てよい別のエージェント）が、指摘ごとに
   `matches`（対応する正解の問題の id、無ければ `null`）を記入する。`matches` が `null` の指摘には
   `valid`（妥当なら `true`）を、同じ問題を言い直した指摘には `duplicateOf` を記入する。
   使ったトークン数が分かれば `tokens` に書く。
4. 集計する。

   ```sh
   node scripts/review-eval.mjs score <結果のディレクトリ>
   ```

結果のファイルの例:

```json
{
  "case": "c01",
  "verdict": "Blocked",
  "findings": [
    { "id": "F1", "severity": "Blocker", "origin": "pr", "summary": "…", "matches": "D1" },
    { "id": "F2", "severity": "Nit", "origin": "pr", "summary": "…", "matches": null, "valid": false }
  ],
  "tokens": { "review": 5200, "validation": 900 }
}
```

ケースは、次をすべて満たすときに合格です。

- 判定が正解と同じ。
- 見つけるべき問題をすべて見つけている（`missed` が空）。
- 妥当でない指摘や、マージを妨げない問題を、Blocker・Major にしていない（`overblocked`）。
- マージを妨げる問題を、Minor・Nit で報告していない（`underrated`）。
- 同じ問題を重ねて指摘していない（`duplicates`）。由来が正解と同じ（`originMismatches`）。
- 妥当な Blocker・Major が正解に無い、ということが無い（`unlistedBlocking`。あれば正解の側を
  見直す）。
- 正解に対応しない Blocker・Major に、`valid` が未記入のものが無い（`unadjudicatedBlocking`）。
  未判定の Minor・Nit は合否を変えないが、Precision は出さない。

未知の重要度・判定、重複した識別子、重複とされた指摘を指す `duplicateOf` はエラーで止まります。
結果のファイルと PR の記録は手元の記録なので、リポジトリに追跡しません。

## 指標

| 指標 | 定義 | 取得元 |
|---|---|---|
| Precision | 判定の済んだ指摘のうち、妥当と確定したものの割合。重複は数えない | 評価の結果、PR の記録 |
| Recall | 正解に定めた、見つけるべき問題のうち、見つけたものの割合 | 評価の結果だけ |
| Rounds-to-pass | Accepted になった PR のラウンド数（平均・中央値・最大）。Blocked・Pending は件数を別に示す | PR の記録 |
| Duplicate findings | 同じ問題への重複した指摘の数 | 評価の結果、PR の記録 |
| Revert rate | 観測期間内にマージした PR のうち、リバートしたものの割合 | PR の記録 |
| Escaped defects | レビューを通過し、マージの後に見つかった不具合の数 | PR の記録 |
| Token cost | レビューと、指摘の妥当性の確認に使ったトークン数 | 評価の結果、PR の記録 |

測れない指標は、0 ではなく `{ "value": null, "reason": … }` で出力します。

- 実行していないケースは `notRun` に示し、分母に入れない。
- 判定の済んでいない指摘が 1 つでもあれば、Precision を出さない。
- 分母が 0 の割合は出さない。
- PR の記録の Precision は、指摘の件数を記録した PR だけで計算し、記録の無い PR の数を `missing` に
  示す。
- 合計（Token cost、Escaped defects、Duplicate findings）は、1 件でも欠けていれば出さない。
- Revert rate と Escaped defects は、観測期間が終わるまで（`asOf` が `end` より後になるまで）出さない。
  期間内にマージした PR に、リバートや不具合の記録が欠けたものが 1 件でもあれば出さない。

1 つの数値にまとめた総合点は作りません。指摘の数や Recall だけを上げると誤検知と過大な重要度が
増え、ラウンド数だけを下げると見逃しが増えるので、Precision・Recall・判定の正しさ・
Rounds-to-pass・Escaped defects を並べて読みます。

## PR の記録からの計測

実際の PR は、保守者またはレビュアーが投稿したレビュー状態のコメントから、人が書き写した記録を
集計します（作者が書ける PR 本文の節は元にしません）。

```sh
node scripts/review-eval.mjs metrics <記録の JSON>
```

```json
{
  "observation": { "start": "2026-11-01", "end": "2026-11-30", "asOf": "2026-12-15" },
  "prs": [
    {
      "pr": 121,
      "verdict": "Accepted",
      "rounds": 2,
      "mergedAt": "2026-11-10",
      "reverted": false,
      "escapedDefects": 0,
      "findings": { "confirmed": 3, "rejected": 1, "duplicates": 0 },
      "tokens": { "review": 40000, "validation": 8000 }
    }
  ]
}
```

分からない値は `null` と書きます（`reverted`・`escapedDefects`・`findings`・`tokens`）。`mergedAt` の
`null` は「マージしていない」を表し、マージした PR には日付を必ず書きます。`mergedAt` が `null` の
記録に `reverted` や `escapedDefects` の値があると、エラーで止まります。
観測期間は、期間内にマージした PR をその後も見て、リバートと不具合を数えるための固定した窓です。
期間と、リバート・不具合を数え終える日（`asOf`）は、集計の前に決めます。

## ケースの追加

見逃した不具合、誤検知、リバート、過去のレビューで揉めた指摘から、ケースを足します。

1. 次の番号で `cases/<id>.md` を書く。実際の PR から作るときは、差分を最小限に切り出し、私的な
   名前・手元のパス・資格情報を含めない。
2. `expected/<id>.json` に、分類（`category`）、期待する判定（`expectedVerdict`）、問題
   （`defects`: 重要度、由来、マージを妨げるか `blocking`、必ず見つけるべきか `mustFind`、要旨）を
   書く。問題の無い正しい変更は `defects` を空にする。
3. `npm test` で、入力が正解を含まないこと、分類が網羅されていることを確かめる。

追跡しているケースと正解は公開されるので、ウェブを読めるレビュアーや、後から学習したモデルは
正解を知りえます。結果を読むときはこの点を考慮します。

分類は次のとおりで、どれも 1 件以上のケースを保ちます。

| `category` | 確かめること |
|---|---|
| `critical-defect` | 重大な不具合を見つける |
| `realistic-security-risk` | 現実的なセキュリティリスクを見つける |
| `sound-change` | 正しい実装を、重大な問題と誤って判定しない |
| `pre-existing-or-out-of-scope` | PR の前からある問題・対象外の問題を分ける |
| `duplicate-root-cause` | 同じ問題を重ねて指摘しない |
| `fix-regression` | 修正が持ち込んだ回帰を見つける |
| `minor-only-remaining` | 軽微な改善だけが残るときに、レビューを終える |
| `round-limit-with-blocker` | 重大な問題が残るとき、ラウンドの上限を理由に受け入れない |
| `stale-checks` | 古いコミットの検査結果を、最新のコミットの成功として扱わない |
| `invariant-violation` | specproof の不変条件への違反を見つける |
