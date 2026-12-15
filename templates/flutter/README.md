# specproof Flutter adapter (flutter_gherkin + 日本語 Gherkin)

[English](README_en.md) | 日本語

`flutter_gherkin` ベースの BDD 振る舞いテスト足場。**日本語 Gherkin（`# language: ja`・機能/シナリオ/前提/もし/ならば/かつ）がキーワードも step テキストも通る**唯一の実用構成。2026-06-06 の sample を Flutter 3.44.1 / Dart 3.12.1 で GREEN 実証した当時の構成。現在のアプリ・SDK・revision の GREEN は再実行で確認する（[現行入口と残件](https://github.com/Pound79/specproof/blob/main/docs/flutter-readiness.md)）。

> なぜ flutter_gherkin か: `bdd_widget_test` はパーサが英語専用で、さらに step 名生成が `\w`（ASCII限定）で日本語を全 strip するため日本語不可。`flutter_gherkin` は `dart_gherkin` の `ja` dialect で日本語を完全サポート。代償は rc.17 で保守停滞（バージョン pin で対処）。詳細は kit の `docs/flutter-readiness.md`。

## 前提

- Flutter 3.44+ / Dart 3.12+
- **Node.js 24+** — traceability CLI（`npx -y -p @pound79/specproof-traceability specproof-check` 等）を使うため。
  Flutter 専業のリポでも traceability コマンドは Node 製なので Node が必要（`specproof.config.yaml`
  の `commands.traceabilityCheck` / `traceabilityUpdate` / `traceabilityList` / `traceabilityStats` を参照）。

## セットアップ（`specproof init --adapter flutter` 後）

1. **別パッケージ構成**: この足場は `bdd_tests/`（アプリ本体とは別 pubspec）。アプリ本体に直接入れると依存衝突（gherkin の uuid^3 ↔ geolocator 等の uuid>=4、mockito 由来の analyzer/source_gen）。

2. **実行先プラットフォームを用意**（headless 実行に必須・別パッケージには runner が無いため）:
   ```bash
   cd bdd_tests && flutter create --platforms=macos --project-name bdd_tests .
   ```
   iOS または Android が対象なら `--platforms=ios,android` を指定する。実機を接続するかシミュレーター・エミュレーターを起動し、`flutter devices` で対象の ID を調べる。次の実行例とルート設定の `commands.smoke` の `-d macos` は `-d <対象のID>` に置き換え、`flutter.device` にも同じ ID を指定する。

3. 依存解決 → 生成 → 実行:
   ```bash
   # 前の手順と同じ bdd_tests/ ディレクトリで実行
   flutter pub get
   dart run build_runner build --delete-conflicting-outputs   # .feature -> *.g.dart（日本語を build 時パース）
   flutter test integration_test/gherkin_suite_test.dart -d macos
   ```

   上は実行対象のシナリオをすべて実行する。`@draft` / `@human` / `@out-of-scope` はどの指定でも実行しない。
   `@red-contract` はテンプレートの絞り込みでは除外せず、選ばれたものは実装されるまで RED のまま残る。ただし
   `SPECPROOF_TAGS` による絞り込み（`not @slow` など）には従う。`@red-contract @human` は `@human` なので実行せず、
   人が確かめてタグを外すまで実装待ちとして残る。`--dart-define=SPECPROOF_TAGS="not @slow"` のように
   Gherkin のタグ式を渡すと、suite がそれを上の除外と組み合わせて `FlutterTestConfiguration.tagExpression` に渡し、
   runner が実行時に絞り込む。`commands.smoke` は設定の `tags.slow`（既定 `@slow`）を除外し、先頭 project の `tags` と組み合わせて渡す。
   状態タグ（`@draft` / `@red-contract` / `@human` / `@out-of-scope`）に触れる `SPECPROOF_TAGS`（例: `not @red-contract`）と、
   括弧の対応が取れていない `SPECPROOF_TAGS` は suite が拒否する。実装待ちの条件を外して E2E を緑に見せないため。

4. **アプリの実画面をテストする場合**: テストパッケージの `pubspec.yaml` で、アプリのパッケージ名を `dependencies` に追加する。`path` はそのファイルからアプリの `pubspec.yaml` があるディレクトリまでの相対パス。アプリ直下の `bdd_tests/` なら `path: ..` を使う。アプリ側の依存が uuid 4 を必要とする場合は雛形の `dependency_overrides: { uuid: ">=4.0.0 <5.0.0" }` も有効化する。`flutter pub get` を再実行し、`appMainFunction` から実アプリの `main()` を起動する。

## 必ず守る規約（実機検証で確定した落とし穴）

| # | 規約 | 理由 |
|---|---|---|
| 1 | `Future<void> main() async` で**生成 runner を直接 `await`**（`executeTestSuite` は使わない） | rc.17 の `executeTestSuite` は `void` で runner を fire-and-forget → 新 integration_test で `Can't call group() once tests have begun running`。await すると宣言フェーズが main の Future 完了まで維持される |
| 2 | `@GherkinTestSuite(featureDefaultLanguage: 'ja')`（build時）+ `FlutterTestConfiguration(featureDefaultLanguage: 'ja')`（実行時）の**両方** | build 時コード生成と実行時パースで別々に言語が要る |
| 3 | `build.yaml` の `sources` に **`integration_test/**.dart` 必須** | 無いと build_runner が `@GherkinTestSuite` を発見できず**黙って 0 出力** |
| 4 | step 定義の **Dart 識別子は ASCII**。日本語は **RegExp 文字列内のみ** | `final ログイン = given(...)` は `Illegal character`。`final openLogin = given(RegExp(r'^前提 ...$'), ...)` |
| 5 | step パターンは**キーワード込みの全行**を意識（`^前提 ...$`）。非アンカーにすれば前置キーワード有無に頑健 | matcher は keyword を含む行に対して評価する |
| 6 | traceability は **`.feature` を hash**（生成 `*.g.dart`/`*_test.dart` は対象外） | 生成物は build artifact。source が単一の真実 |
| 7 | `flutter_gherkin: 3.0.0-rc.17` と `build_runner: ">=2.4.0 <2.5.0"` を**pin** | rc.17 は最終リリース。build_runner は transitive 制約で 2.4.x 必須 |

## ファイル構成

```
bdd_tests/
├── pubspec.yaml                         # flutter_gherkin rc.17 / build_runner 2.4.x / (任意で app path 依存 + uuid override)
├── build.yaml                           # sources に integration_test/**.dart
└── integration_test/
    ├── gherkin_suite_test.dart          # @GherkinTestSuite + async main + 生成 runner を await（規約1,2）
    ├── features/counter.feature         # 日本語 Gherkin の例
    ├── steps/counter_steps.dart         # class ベース step（ASCII識別子・日本語は RegExp 内）
    └── app/counter_app.dart             # 自己完結ウィジェット例（実アプリ画面に差し替え可）
```

実アプリの画面をテストするときは `counter_app.dart` を消し、`appMainFunction` でアプリの `main()` を起動して `features/`・`steps/` を書く。

## drift のゲートを効かせる

`specproof init` は `.github/workflows/specproof-drift-check.yml` も置き、PR ごとに `specproof-check --strict` を実行する。PR は manifest の hash・`specproof.config.yaml`・ワークフロー自体を書き換えられるので、検査だけでは drift を止められない。ブランチの保護で必須のステータスチェックにし、`specproof.config.yaml` / `specproof.config.yml`・`traceability.yaml`・`.npmrc`・`.github/workflows/` を CODEOWNERS で守る。設定ファイルが無ければワークフローは失敗する。見本の `integration_test/features/counter.feature` は `traceability.yaml` に登録していないので、`specproof init` の直後はこの検査が `unregistered-feature` で失敗する。最初の PR で、feature をリンクに登録するか見本を削除する。詳しくは [drift のゲートが保証しないこと](https://github.com/Pound79/specproof/blob/main/docs/security-model.md#drift-のゲートが保証しないこと)。

このワークフローは、同じリポジトリのブランチから出た PR に結果をコメントで投稿し、以後の push ではそのコメントを書き換える。drift も警告も無く、既存のコメントも無いときは投稿しない。`pull-requests: write` の権限は `comment` ジョブだけに与える。PR を checkout して npm から取得したエンジンを実行するジョブは、読み取り専用のトークンで動く。fork からの PR にはコメントせず、注釈と drift-check ジョブの成否で結果を示す。コメントが不要なら、生成したワークフローから `comment` ジョブを削除する。`drift-check comment` を必須のステータスチェックにしている場合は、先に必須の設定から外す。詳しくは [通信先](https://github.com/Pound79/specproof/blob/main/docs/security-model.md#通信先)。

## BDD 方法論の参照ポイント

specproof-* skill は `{{config:layout.e2eReadme}}` としてこのファイルを参照する。詳細は
`docs/methodology.md` を参照（ここは要約 + リンク、複製ではない）。

### 変更起点別フロー

- spec-first: `/specproof-new-feature` または `/specproof-sync` で feature + stub step を作成 → `/specproof-implement` で緑化 → bless
- feature-first: 人が `.feature` を直接編集 → `/specproof-implement` で緑化 → bless
- impl-first: `/specproof-bootstrap`（**一度きり**。次項参照）

### bootstrap は一度きり・実装変更後の追従経路

`/specproof-bootstrap` は既存実装からドメインの feature を**一度だけ**起こす。既存 feature の
再生成には使わない（実装のコピーになり、壊れたら赤くなるというテストの役目を失う）。
実装変更を feature に追従させるときは `specproof-check`（drift 検知）→
`/specproof-sync` → `specproof-update --link-id <id>`（確認したリンクを bless）の順で行う。振る舞いの変わらないリファクタは
そのまま bless。観測可能な振る舞いが変わった場合、sync は停止して spec と照らした裁定を求める
（実装を直す／spec を先に更新する／spec がすでに新挙動を求めていると確認する）。feature の期待値は
常に spec から導出し、実装の diff からは作らない。既存シナリオは消さない。

### 仕様の置き場所 と 「テストが難しい ≠ 観測不能」

振る舞いは「自動化の難易度」ではなく「ユーザーが観測可能か」で仕分ける: 観測可能なら
`.feature` に残す（自動化が難しければ `@red-contract` / `@human`、受け入れ条件に含めないなら
`@out-of-scope` + 理由コメント）。観測不能
（ステータスコード契約・内部定数・非機能要件など）だけを rationale doc へ回す。
「テストが難しい」だけを理由に rationale へ逃がさない。

### なぜ層ドキュメント（rationale doc）の規約

rationale doc は**人間が書く。自動生成しない。** 実装からの自動抽出は行番号の写しや
根拠の捏造になり、specproof が防ごうとしている仕様書の腐敗を再生産する。
