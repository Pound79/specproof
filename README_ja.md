<div align="center">

# specproof

[![CI](https://github.com/Pound79/specproof/actions/workflows/ci.yml/badge.svg)](https://github.com/Pound79/specproof/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE) [![npm](https://img.shields.io/npm/v/@pound79/specproof-traceability.svg)](https://www.npmjs.com/package/@pound79/specproof-traceability) ![Node](https://img.shields.io/badge/node-%3E%3D24-brightgreen)

**AI が書いたテストは、AI が書いたコードの写しになりがちだ。
specproof はそれを構造的に防ぐ。**

[English](./README.md) | 日本語 · [文書索引](docs/README_ja.md)

</div>

同じ AI エージェントが実装と E2E テストの両方を書くと、テストは「コードから独立した
証拠」であることをやめ、いま動いているコードの鏡になる。バグが入っても green のまま、
カバレッジは静かにハッピーパスへ縮んでいく。変更のたびにテストを再生成すれば、それは
もう同語反復 — コードに決して反論できない仕様書だ。

specproof はこのループを三権分立で断ち切る:

- **生成は AI。** 仕様(または既存コード — ただし一度きり)から Gherkin feature を起こし、
  step 定義を実装し、変更後の追従を行う skill 群。
- **検知は決定論。** トレーサビリティ・エンジンが仕様セクション ↔ 実装ファイル ↔
  feature ファイルを SHA-256 で結び、PR 毎に数秒で drift を検出する。AI 不使用 —
  同じ入力には必ず同じ判定。
- **裁定は人間。** ドラフトの査読、仕様と実装が食い違ったときにどちらを正とするかの
  決定、新しいベースラインの bless はあなたに残る。

**AI が提案し、SHA-256 が検出し、人間が決める。**

## 30 秒で始める

**Claude Code:**
```text
/plugin marketplace add Pound79/specproof
/plugin install specproof@specproof
/specproof
```

**Codex:**
```text
npx @pound79/specproof setup-agent codex
# エージェントに「specproof スキルを実行して」と依頼
```

config を書く必要も、scaffold を実行する必要も、フラグを覚える必要もありません。

## `/specproof` がやってくれること

```
/specproof
  |
  |-- 1. 検出      フレームワーク（Playwright / Flutter / KMP）とモード
  |                （brownfield: 既存アプリ / greenfield: 新規アプリ）
  |
  |-- 2. Scaffold  e2e パッケージ、page object、step スタブ、config
  |
  |-- 3. 調整      specproof.config.yaml をリポの実態に合わせて最適化
  |
  |-- 4. 駆動      BDD フロー（以下のどちらかのパス）
  |      |
  |      |-- Brownfield: 実装を読む -> .feature ドラフト -> 人間レビュー -> 実装
  |      |-- Greenfield: spec を書く -> .feature を作成 -> 実装 -> green
  |      |
  |      '-- (判断が要る箇所でハンドオフレポートを出して停止)
  |
  |-- 5. 追跡      spec <-> impl <-> feature の drift を SHA-256 で検知
  |
  '-- 6. Guard     PR drift-check ワークフロー（.github/workflows/）を scaffold し、
                   spec/impl/feature の drift がマージ前に CI で落ちるようにする。
                   同じリポジトリの PR には drift と警告をコメントで書く
                   （pull-requests: write は comment ジョブだけ）
```

重要な判断はすべてあなたのもの。AI は提案し、あなたが裁定します。

## specproof が効く場面

- **AI エージェント主導の開発。** blessed な `.feature` は、エージェントが満たすべき
  「実装から独立した契約」。実装より先に書かれ、draft マーカーのファイアウォールで
  再生成から守られ、アンチゲーミングのレビューガードで骨抜きを防ぐ。
- **レガシー刷新・リプレイス。** bootstrap を一度だけ実行し、現行システムの観測可能な
  振る舞いを characterization test として写し取る。feature は実装非依存なので、
  移行先のスタックでも同じスイートが green であり続けることを要求できる。
- **受託・検収のエビデンス。** `traceability.yaml` は仕様網羅の機械検証可能な証跡。
  理由コメント付きの `@out-of-scope` は「意図的に受け入れ対象外とした合意」の記録、
  `@human` は人が確かめる条件の印。シナリオ集計
  (`specproof-stats --strict`)は検収チェックリストに載せられる done gate になる。

## specproof がやらないこと

specproof が扱うのは「期待値をどこから取り、ずれをどう検知するか」。テストを動かす仕組みは持たない。

- **テストランナーを持たない。** シナリオを実行するのは adapter のランナー（Web は
  Playwright Test（playwright-bdd が feature をテストに変換する）、ほかは flutter_gherkin、
  Cucumber Android）。要素の探し方、待ち方、並列実行、レポートは
  ランナーの担当。skill は設定されたコマンドでランナーを呼び、結果をそのまま報告する。
  別のランナーへの対応は
  [adapter の追加](docs/adapter-contract.md#6-新しいアダプタの追加現状の拡張手順)で行う。
- **GREEN を認定しない。** `specproof-check` と `specproof-stats` は静的な検査。
  実際に通ったかは、ランナーの実行結果を別に見る。
- **AI の判断で合否を付けない。** 自動で確かめるシナリオの合否は step の確認とランナーが
  決め、`@human` のシナリオは人の確認記録で決まる。AI は feature・step・実装を下書きし、
  失敗の原因を切り分け、偽実装を指摘するが、その判断を合否の代わりにしない。ずれの検知は
  SHA-256 で、spec と実装が食い違ったときにどちらを正とするかは人が決める。
- **落ちたシナリオを、期待値を変えて通さない。** feature の期待値は spec から取り、
  実装に合わせて書き換えない。期待する観測が出ていなければ、製品を直す。テスト側で直すのは
  step の誤り（要素の探し方、待ち不足）までで、確認を減らす変更や、実行時の自動修復
  （self-healing）はしない。実装の変更で観測できる振る舞いが変わったら、どちらを正とするかを
  人に返す。

## 2 つの導入モード

| モード | 前提 | 入口 | 何が起きるか |
|--------|------|------|-------------|
| **Brownfield** | E2E がない（または薄い）既存アプリ | `/specproof` | コードを読み、観測可能な振る舞いの `.feature` ドラフトを生成。あなたがレビュー・bless した後、ステップを実装して green にする。 |
| **Greenfield** | 新規アプリ、または spec-first ワークフロー | `/specproof` | spec 見出しを書くと `.feature` を作成し、本番コード+テストコードを実装して green にする。 |

## 対応フレームワーク

| フレームワーク | アダプター | ランナー |
|---------------|-----------|---------|
| **Web**（React, Vue, Next, Svelte, ...） | `playwright` | [playwright-bdd](https://github.com/vitalets/playwright-bdd) |
| **Flutter** | `flutter` | [flutter_gherkin](https://github.com/nickmeinhold/flutter_gherkin) |
| **Kotlin Multiplatform（Android ターゲット）** | `kmp` | Cucumber Android |

新規の KMP アプリでは、共有 Kotlin モジュール、Android アプリ、端末テストをまとめて生成できます。[CLI のセットアップ手順](cli/README_ja.md#kmp)を参照してください。既に Cucumber Android を使っている場合は、[KMP の設定例](docs/adapter-contract.md#kmp)に沿って既存の feature と製品コードを登録してください。

specproof の方法論の中身は BDD（Gherkin）。feature は観測可能な振る舞いだけを
書く黒箱仕様であり、LLM の入出力スキーマを兼ねる。

## 個別スキル

`/specproof` はすべてをオーケストレートする単一入口です。内部で以下のスキルを駆動しており、
それぞれ単体でも起動できます:

| スキル | 方向 | 使うタイミング |
|--------|------|---------------|
| `/specproof-setup` | detect + scaffold | 検出したフレームワーク向けに `specproof.config.yaml` とテンプレートを（再）scaffold したい（通常は `/specproof` が駆動） |
| `/specproof-bootstrap` | impl -> feature ドラフト | 既存コードから `.feature` ドラフトを生成したい |
| `/specproof-new-feature` | spec -> feature | 新しい spec セクションがあり、RED な `.feature` を作りたい |
| `/specproof-implement` | feature -> impl | bless 済みの RED な `.feature` があり、それを GREEN にする製品コード（と未実装の step）を書きたい |
| `/specproof-sync` | drift -> feature | spec や impl が変わり、`.feature` を spec に照らして追従させたい（impl の振る舞い変化は人が裁定） |

## Drift 検知（AI 不使用の CLI）

spec・実装・feature ファイルが変わった？ トレーサビリティ・エンジンが SHA-256 ハッシュで
決定論的に検知します -- AI は一切使いません:

```bash
npx -y -p @pound79/specproof-traceability specproof-check   # drift 検知
npx -y -p @pound79/specproof-traceability specproof-list    # 登録済みドメインと未追跡ページの一覧
npx -y -p @pound79/specproof-traceability specproof-stats   # シナリオ census
```

変更を確認したリンクは、`npx -y -p @pound79/specproof-traceability specproof-update --link-id <id> --dry-run` で更新内容を確認します。確認後に `--dry-run` を外すと、そのリンクの基準値を保存します。

devDependency にインストールすればコマンドが短くなります:

```bash
npm i -D @pound79/specproof-traceability
npx specproof-check --json
```

## CLI scaffold（エージェント skill なしで使う場合）

AI コーディングエージェントを使わない場合は CLI で直接 scaffold できます:

```bash
npx @pound79/specproof init --adapter playwright
```

実行後に次のステップが表示されます。リポルートの `specproof.config.yaml` をプロジェクト構成に
合わせて編集してください。

## 仕組み（アーキテクチャ）

specproof は関心事を 3 層に分離しています:

1. **方法論（エージェント skill）** -- BDD フローを駆動する `specproof-*` スキル群。
   フレームワーク非依存で、固有値はすべて `specproof.config.yaml` から読み取る。
2. **トレーサビリティ・エンジン** --
   [`@pound79/specproof-traceability`](https://www.npmjs.com/package/@pound79/specproof-traceability):
   SHA-256 ハッシュで spec / impl / feature の drift を検知する依存最小の Node CLI。
3. **足場テンプレート** -- フレームワーク別のスターターパッケージ
   （`templates/playwright/`、`templates/flutter/`、`templates/kmp/`）。`specproof init` が展開する。

## 主要な概念

| 用語 | 意味 |
|------|------|
| **Spec** | リポ内 Markdown の見出しセクション（既定はレベル2、`headingLevel` で1〜6を指定可能）。振る舞いの権威的記述。 |
| **Feature** | ユーザーが*観測可能な振る舞い*だけを記述した黒箱の Gherkin `.feature`。 |
| **Drift** | bless 済みベースラインと現在の状態の SHA-256 差分。決定論的・AI 不使用。 |
| **Bless** | 現在の spec/impl/feature の状態を「既知の正」としてマークする行為。 |
| **ドラフトマーカー** | `.feature` 内の `# specproof: draft`。「未レビュー」を意味し、削除するまで実装がブロックされる。旧マーカー `# bdd-kit: draft` も後方互換で検出される。 |

用語集の全体は [`CONTEXT.md`](./CONTEXT.md) を参照。

## 前提

- [SKILL.md](https://github.com/openai/skills) 標準対応の AI コーディングエージェント:
  [Claude Code](https://www.anthropic.com/claude-code)、
  [Codex](https://openai.com/index/introducing-codex/) 等。
- Node.js **>= 24**（`.nvmrc` 参照）。
- spec はリポ内 Markdown の見出しの下に置く。外部ツール（Notion / Confluence）のみに
  ある spec は drift 追跡できない。

## コントリビュート & ライセンス

- コントリビュート歓迎 -- [貢献手順](./CONTRIBUTING_ja.md) /
  [行動規範](./CODE_OF_CONDUCT_ja.md) を参照。
- [セキュリティポリシー](./SECURITY_ja.md)。
- ライセンス: [MIT License](./LICENSE)。
