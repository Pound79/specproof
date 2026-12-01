# 現在の実装対象と残件

日本語 | [English](roadmap_en.md)

S1/S2 は 0.3.0 で実装した。0.2.2 以前には含まれない。
実行の入口は [AGENTS.md](../AGENTS.md)、CLI の現行保証は
[traceability README](../packages/traceability/README_ja.md)。静的集計は実行済み GREEN を認定しない。

## 静的集計と条件 ID の対応

| 工程 | 契約と状態 | 対応ソース |
|---|---|---|
| S1（0.3.0） | phase（draft/pending/complete）と verification（machine/human）を別軸で集計。条件と Outline 展開ケースを区別する。 | `packages/traceability/src/feature-scan.ts`、`stats.ts`、`cli-stats.ts` |
| S2（0.3.0） | version 1 の `links[].criteria` を任意の string 配列として検証・保持する。 | `packages/traceability/src/manifest.ts`、`update.ts` |

S1 は `@draft`→draft、`@red-contract`→pending、状態タグなし→complete。
verification は `@human`→human、それ以外→machine。complete は静的分類であり GREEN ではない。
Feature/Rule からの状態タグ継承・不正な併記、
JSON と表示の一致を検査する。

`--strict` は `@red-contract` と、シナリオを止めたり失敗を想定扱いにしたりするタグ（`@fixme` / `@skip` / `@fail`）が
0 件であることを確認する（理由は [ADR 0009](./adr/0009-retire-fixme-skip.md)）。登録された feature ファイルや、設定した `featuresDir` が見つからない場合も、未集計の条件が残るため `done: false` になり、`specproof-stats --strict` は失敗する。

S2 は省略・空配列を許容し、不正型・空文字・制御文字・同一 link 内の重複を拒否する。
同じ条件 ID を複数 link に置ける多対多を維持し、未知キーも load/update/save と
全件/単一 link 更新・dry-run で保持する。ID は不透明な非空文字列とし、AC / TC 等の形式を
固定・正規化しない。consumer 固有の形式は consumer の設定が検査する。
検証と writer の範囲は [traceability README](../packages/traceability/README_ja.md#manifest-の-criteria) が正本。
既存 hash/strict の保証は変更しない。

## 配布

公開は [リリース手順](../RELEASING_ja.md) の手順で、`scripts/release.sh` から tag を push して
Release workflow で行う。release script は同じ版の未公開候補も扱え、全 workspace と
lock の版を照合する。公開確認を拒否したときの復元と、main 以外・既存 tag・未コミット変更の
拒否は fixture で検証する。

## 採択済み未実装

[ADR 0008](./adr/0008-flow-layer-separation.md) の `scenarios` ID 台帳、
`@id` の解釈、ID 検証 warning は未実装。S1/S2 の範囲に追加しない。
run 結果・正式 GREEN・時系列・進捗 UI は別ツールの責務という境界は採択済み。

## 従来の残件と未採択案

- 未実装: `@red-contract` の最古日付・レビュー周期、`--adapter-dir`。
- 未確認: 外部の本番 Playwright スイートでの dogfood 完了。
- Flutter の現行実行入口・残件は [flutter-readiness](./flutter-readiness.md)。
  Patrol の native 操作・flavor 等の拡張キーは未採択案で、同梱 template/skill は読まない。

### scaffold CLI の改善候補

| 提案 | 現在の動作と回避方法 | 完了条件 |
|---|---|---|
| 既存プロジェクトへの導入差分を事前に表示する | `detect` はフレームワーク候補を返し、`init` は書き込み後に作成・スキップしたファイルを報告する。現在はリポジトリの作業用コピーで試せる。 | 書き込みを行わず、ルート設定と CI ワークフローを含む全配置先について作成・上書き・スキップを表示する。既定配置、独自配置、`--force` で既存ファイルと競合する場合に、表示と実行結果が一致する。 |
| 任意の名前の KMP モジュールを検出する | 自動検出は既知の Gradle 配置を調べる。それ以外のモジュール配置では `--adapter kmp` を明示できる。 | Gradle を実行せず、`settings.gradle.kts` が参照する独自名のモジュールで KMP プラグインを検出する。Android 専用の fixture は KMP 候補を返さず、Web と KMP が同じ高確度で共存する fixture では選択を求める。 |
| KMP 雛形の端末テストを CI で継続する | 梱包テストは静的な参照と件数を検査する。端末での振る舞いは生成先の手順で確認できる。 | 雛形を変更した PR で梱包済み CLI からサンプルを生成し、Android エミュレーターのレポートに対象シナリオが1件成功したことを確認する。対象が0件の場合も失敗にする。 |

## 履歴

設計判断は [ADR 索引](adr/README_ja.md)、過去の計画と検証記録は [履歴索引](history/README_ja.md) で参照できる。
完了済み Phase A/B と当時の監査番号・理由は
[旧ロードマップ](./history/2026-07-06-roadmap.md) と
[旧改善バックログ](./history/2026-07-06-improvement-backlog.md) に保存した。
過去の Done や試験数を、現在の実装・実運用の証拠には使わない。

## 公開前の consumer 検証

同版の未公開候補は registry の `npx` では解決できない。`npm test` の
`scaffold-traceability.test.mjs` はローカルの同版 tarball に package spec だけを置換し、
Playwright・Flutter・KMP について、リポジトリ直下・各 adapter の既定パス・独自パスで4つの生成済み traceability コマンドを実行する。
これは npm 公開の代わりではなく、公開前検証である。registry からの利用開始には
別途承認されたリリースが必要で、修正PRから公開処理は行わない。
