# specproof Playwright テンプレート

[English](./README.md)

Playwright と playwright-bdd で振る舞いを検証するためのテストパッケージです。リポジトリのルートにある `specproof.config.yaml` とページオブジェクトをアプリに合わせてから実行します。

## 必要なもの

Node.js 24 以上、npm 10 以上。

## 初期設定

E2E パッケージのディレクトリで依存関係と Chromium をインストールします。

```bash
npm install
npm run install:browsers
```

リポジトリのルートで次の設定を確認します。各項目の詳しい説明は同梱の設定ファイルにあります。

| 項目 | 確認する内容 |
|---|---|
| `language` | feature で使う Gherkin の言語。例は `ja`、`en` |
| `env.baseUrl` | アプリ URL を格納する環境変数名 |
| `projects[*].features` | 各 project が実行する feature のパス |
| `projects[*].credentialsEnv` | その project のテスト用資格情報を格納する環境変数名 |
| `layout.implGlobs` | 追跡対象の製品コードに一致する glob |
| `runner.webServerCommand` | 開発サーバーの起動コマンド（任意） |
| `runner.i18nLocaleStorageKey` | 表示言語を固定する localStorage のキー（任意） |

### 接続先と認証

E2E パッケージで `cp .env.example .env` を実行し、`E2E_BASE_URL`、`E2E_USERNAME`、`E2E_PASSWORD` を設定します。接続先の既定値は `http://localhost:5173` です。

| データ | 保存先と扱い |
|---|---|
| 環境変数のひな形 | `.env.example` は追跡します。変数名やダミー値だけを置きます。 |
| テストアカウントの資格情報 | 専用アカウントを用意し、ローカルでは `.env`、CI では secrets に保存します。`.env` と `.env.*` は Git の除外対象です。コミットとログに含めないでください。 |
| ログイン状態 | cookies と localStorage をパッケージ内の `playwright/.auth/*.json` に保存します。保存先の基準は E2E パッケージです。パッケージ外・シンボリックリンク経由は拒否します。認証を使う project の終了後に `auth-teardown` が削除します。中断、CI キャンセル、`globalTimeout`、`--no-deps`、UI モードでは削除されないため、共有マシンでは手動で消してください。`--no-deps` は setup 済みであることが前提です。 |
| trace・画像・動画 | `test-results/` と `playwright-report/` は Git の除外対象です。ローカル・CI とも、再試行で成功した場合も、失敗した試行の trace に入力値・通信・cookies・localStorage が残ります。認証状態と併せて共有・CI 成果物へのアップロードを避けてください。CI の失敗は手元で再現し、`npx playwright show-trace` で開きます。失敗時のみ短期保存できる条件は [CI ガイド](https://github.com/Pound79/specproof/blob/main/docs/playwright-ci.md#例外-落ちた-run-の-trace-を短く残す)にあります。 |

有効な project がログイン処理（`setup: true`）、`credentialsEnv`、保存済みセッションのいずれかを使う場合、ブラウザを起動する前と認証の直前に接続先を検査します。ループバック（`localhost`、`*.localhost`、`127.0.0.0/8`、`::1`）を除き HTTPS を使用してください。HTTP が必要な環境では対象の `environments[]` に `allowInsecureHttp: true` を指定できます。真偽値の `true` でのみ有効になり、その環境の全 HTTP ホストが対象です。HTTP/HTTPS 以外のスキームは拒否します。

認証を使うかは、`conditional` が成立した設定上の全 project で判断します。`--project guest` を指定しても、設定に有効な `authed` があれば検査されます。全てが資格情報を使わなければ検査されません。検査対象は base URL です。独自の `page.goto()`、リダイレクト、後処理 API で別の URL に資格情報を送る場合は、その URL も `src/config/base-url-guard.ts` の `assertSecureBaseUrl()` で確かめます。

テストユーザーの事前作成が必要な場合は、利用する認証サービスに合わせて `scripts/setup-auth-users.sh` を変更してから実行します。同梱のスクリプトに例があります。

### 保存したログイン状態を共有するシナリオ

保存したログイン状態に入るのは cookies と localStorage です。サーバー側の状態（アカウントの設定、作ったデータ、契約中のプランなど）は含みません。同じログイン状態を使うシナリオは同じアカウントで動くので、サーバー側の状態を共有します。

- あるシナリオが設定やデータを変えると、同じアカウントを使う別のシナリオが、実行の順序や並列の組み合わせによって落ちます。
- ログイン処理は run ごとに 1 回です。CI の再試行（雛形の既定は `retries: 1`）は、前の試行が変えた状態から始まります。
- ログアウトでサーバー側のセッションを無効にするアプリでは、ログアウトのシナリオが、同じログイン状態を使うほかのシナリオを巻き込みます。

状態を読むだけのシナリオは、ログイン状態を共有できます。状態を変えるシナリオでは、次の 2 つを分けて考えます。両方が要ることがあります。

- **ほかのシナリオと分ける。** 専用のアカウントを使います。`projects[]` に、別の `storageState` と `credentialsEnv` を持つ project を足します（雛形の `authed-admin` が同じ形です）。
  - 新しい project の `tags` に専用のタグ（例: `@billing`）を書き、`features` に対象の feature を入れます。
  - 既存の各 project の `tags` を括弧で囲み、`(<既存の式>) and not @billing` にします（`tags` が無い project には `not @billing` を書きます）。括弧が無いと、`or` を含む式では除外が効きません。除外しないと、そのシナリオは共有のアカウントの project でも、未ログインの `guest` でも実行されます。
  - 資格情報が無い環境では共有の `setup` が失敗し、認証を使う全 project が止まります。`authed-admin` と同じく `env` に変数の名前を足して `conditional` で参照し、変数が無い環境では project ごと外します。変数の名前は `.env.example` にも足します。外した環境では、そのシナリオは未実行です。
  - 保存先は既存の project と同じ `playwright/.auth/` の下に、別のファイル名で置き、project に `setup: true` を付けます（Git の除外の対象になり、`setup: true` の project の保存先は終了後に削除されます）。資格情報は上の表と同じく、ローカルでは `.env`、CI では secrets から渡します。
- **試行ごとに前提を戻す。** 専用のアカウントにしても、再試行は前の試行が変えた状態から始まります。たとえば無料から有料への変更が成功し、その後の確認で落ちると、再試行は有料の状態で始まり、最初の「無料」の表示を待ち続けます。前提の step の本体で、試行ごとに状態を作るか戻します。戻せないときは[状態を使い切るシナリオのガード](#seed-guard-example)で、操作の前に理由を出して止めます（specproof-implement の自己点検の 7）。

**`storageState` を使わない認証。** 雛形の外の方法で認証することがあります（テスト用のペルソナのトークンを、ページを開く前に cookie やヘッダーで入れる、など）。この節の注意は、保存の形式でなく、同じアカウントがサーバー側の状態を共有することから来るので、その方法でも同じく当てます。「ほかのシナリオと分ける」は、別の project の代わりに、状態を変えるシナリオ専用のペルソナを使います。「試行ごとに前提を戻す」はそのまま当てます。トークンは上の表のログイン状態と同じく秘密情報として扱い、コード・ログ・CI の成果物に残しません。trace に入る点も同じです。

### smoke の実行

`npm run test:smoke` で glue code を生成し、低速タグ（既定は `@slow`）を除いたシナリオを実行します。`SPECPROOF_SMOKE=1` があると smoke と判定し、設定の `tags.slow` をタグ式で除外します。npm スクリプトを使わず `bddgen` と `playwright` を直接呼んで smoke として実行するときは、両方に `SPECPROOF_SMOKE=1` を付けます。smoke の生成物は `.features-gen-smoke/` に分かれるため、片方だけに付けると生成と実行が別の生成物を見ます。`@draft`、`@human`、`@out-of-scope` は常に実行対象から除外します。`@red-contract` は通常の project・環境・smoke フィルターを通ったものを実行し、実装まで RED として残します。`@red-contract @human` は人が確認して `@human` を外すまで待機します。

`environments[].excludeTags` は `@google-auth` のような単一タグだけを受け付けます。状態タグ・タグ式をここに指定した場合や、`projects[].tags` に状態タグ・対応しない括弧を含めた場合はエラーです。CLI の `--grep-invert @red-contract` は防止できないため使わないでください。

## コマンド

| コマンド | 用途 |
|---|---|
| `npm run bddgen` | feature から glue code を生成 |
| `npm test` | 生成して全テストを実行 |
| `npm run test:smoke` | 生成して低速タグ以外を実行 |
| `npm run test:headed` / `npm run test:ui` | ブラウザを表示して実行／Playwright の UI モードを起動 |
| `npm run report` | 最新の HTML レポートを表示 |
| `npm run typecheck` | 出力ファイルを生成せず TypeScript の型を検査 |
| `npm run lint` / `npm run format:check` | Biome でコードの問題／書式を検査 |
| `npm run install:browsers` | Chromium をインストール |

## パッケージ構成

シナリオを `features/`、ステップを `steps/`、ページオブジェクトを `src/pages/` に置きます。`src/fixtures/test.ts` が fixture と BDD のステップを提供し、`src/config/` が設定・環境・言語を扱います。`src/setup/` が認証の準備と後処理、`playwright.config.ts` が project の構築を担当します。全体のファイル一覧は[構成図](./README.md#project-structure)にあります。

## 設定による動作

- `projects[]` の各要素が Playwright の project になります。既定の `authed-admin` は `E2E_ADMIN_USERNAME` 未設定でスキップします。
- `setup: true` の project は `auth.setup.ts` でセッションを準備します。有効な project の資格情報が欠ければ共有の `setup` が失敗し、それに依存する全 project が停止します。不足した変数を設定するか、条件に使う変数を解除します。
- `runner.i18nLocaleStorageKey` を設定すると、`forceAppLanguage` が各シナリオの前に localStorage で表示言語を固定します。
- `E2E_START_WEB_SERVER=true` と `runner.webServerCommand` を設定すると Playwright が開発サーバーを起動します。

### 新しい feature を追加するとき

manifest の登録に加えて、その feature のシナリオをどの認証状態で確かめるか（ログイン前か、
どのロールでログインした後か）から追加先の project を決め、その project の `tags` が対象のシナリオを
選ぶことを確かめてから、`specproof.config.yaml` の `projects[].features` にパスを追加する。
タグが合うだけでは追加しない。シナリオのロールが複数の project に分かれるなら、それぞれに追加する。
パスは E2E パッケージ相対。既定は明示列挙なので、features ディレクトリへ置くだけでは生成・実行されない。
ログインせずに実行することを前提にした project（雛形では `guest`。step の中でログインする project は
含めない）には、ログイン前の画面を確かめる feature だけを追加し、ロール付きのタグのシナリオも、
認証が要るタグ無しのシナリオもそこで実行させない。既存の project の `tags`・`conditional`・環境条件は広げない。
`npm run bddgen` の後に `npx playwright test --list --project <project-name>` で対象シナリオを確認する。
一覧に無ければ登録・`conditional`・タグ条件を確認し、未実行を GREEN と扱わない。

<a id="preflight-example"></a>

### テストの前に環境を確かめる

E2E が落ちた原因が、テスト対象のコードでなく環境にあることは多い。画面が古いビルドのまま、
バックエンドが別のブランチ、DB の migration を流していない、seed が失敗している、起動し直した
直後の遅さで最初のシナリオが待ちの上限を超える、などだ。テストを流すまで気づけないと、
変えていないシナリオまで落ちて切り分けに時間を使う。

specproof の CLI は環境を確かめない。確かめたい項目は Playwright の `globalSetup` に置き、
満たさなければシナリオを始める前に止める。雛形には `globalSetup` のファイルが無く、
`specproof.config.yaml` にもそのキーは無いので、ファイルを作り、`playwright.config.ts` の
`defineConfig` に `globalSetup: "./src/setup/preflight.ts"` を直接足す。（`auth.setup.ts` は
setup project で、`globalSetup` ではない。混ぜない。）次は置ける確認の例で、使うものだけを残す。
確かめる URL は、テストと同じく `playwright.config.ts` が決めた `baseURL` を使う。

```ts
// src/setup/preflight.ts（例）
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { FullConfig } from "@playwright/test";

// 応答の確認と温める要求。資格情報は送らない。転送は既定で追い、ヘルスチェックだけ追わない（1 を参照）。
// 認証の要る URL にするなら、先に src/config/base-url-guard.ts の assertSecureBaseUrl() で
// その URL を確かめ、別のホストへ資格情報を持ち出さないよう redirect: "error" を付ける。
const get = async (
  url: string,
  { timeoutMs = 30_000, redirect = "follow" }: { timeoutMs?: number; redirect?: RequestRedirect } = {},
): Promise<Response> => {
  try {
    const res = await fetch(url, { redirect, signal: AbortSignal.timeout(timeoutMs) });
    await res.arrayBuffer().catch(() => undefined); // 本文を読み切って接続を残さない
    return res;
  } catch (error) {
    // URL のパス・クエリ（トークンを含むことがある）はログに写さない。
    const where = URL.canParse(url) ? new URL(url).origin : "a preflight URL";
    throw new Error(`preflight: ${where} did not respond: ${error instanceof Error ? error.name : "error"}`);
  }
};

// 手元（ループバック）か。E2E_PREFLIGHT_ALLOWED_HOSTS（カンマ区切りのホスト名）に書いたホストも許す
// （docker compose のサービス名など、手元の使い捨ての環境だけを書く）。ポートは書かず、IPv6 は [::1] のように
// 角括弧で書く（URL の hostname と同じ形で比べる）。
const allowedHosts = new Set(
  (process.env.E2E_PREFLIGHT_ALLOWED_HOSTS ?? "").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean),
);
const isLocalTarget = (url: URL): boolean => {
  const host = url.hostname.toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    host === "[::1]" ||
    allowedHosts.has(host)
  );
};

export default async function preflight(config: FullConfig): Promise<void> {
  const baseUrl = config.projects.find((project) => project.use.baseURL)?.use.baseURL;
  if (!baseUrl) throw new Error("preflight: baseURL is not set");

  // 0. 画面と API の URL が手元を指しているか。E2E は書き込む（データを作る・消す）ので、環境変数の書き換えの
  //    残りでステージングや本番を指したまま流さない。ほかの確認より先に、要求を 1 つも送る前に確かめる。
  //    確かめるのはここに並べた URL だけ。seed やテストの中の API クライアントが別の環境変数から URL を読むなら、
  //    その変数もここに足す。画面がビルドに埋め込んだ API の URL は、6（E2E_EXPECT_API_ORIGIN）で確かめる。
  const projectBaseUrls = config.projects.flatMap((project, index) =>
    project.use.baseURL ? [[`baseURL of project ${index}`, project.use.baseURL] as const] : [],
  );
  for (const [name, value] of [
    ...projectBaseUrls,
    ["E2E_API_HEALTH_URL", process.env.E2E_API_HEALTH_URL],
    ["E2E_EXPECT_API_ORIGIN", process.env.E2E_EXPECT_API_ORIGIN],
  ] as const) {
    const url = value?.trim() && URL.canParse(value.trim()) ? new URL(value.trim()) : undefined;
    // URL でない値は、その値を使う確認が値を写さずに止める。
    if (!url || !["http:", "https:"].includes(url.protocol)) continue;
    if (!isLocalTarget(url)) {
      throw new Error(
        `preflight: ${name} is not a local target (${url.origin}); ` +
          "point it at localhost, or list a disposable local host in E2E_PREFLIGHT_ALLOWED_HOSTS",
      );
    }
  }

  // 1. バックエンドが動いているか（認証の要らない URL 自身が 200 を返すか）。転送は追わない。追うと、
  //    認証の要る URL を指していてもログイン画面への転送先の 200 で通ってしまう。
  const healthUrl = process.env.E2E_API_HEALTH_URL;
  if (healthUrl) {
    const health = await get(healthUrl, { redirect: "manual" });
    if (health.status !== 200) {
      const location = health.headers.get("location");
      const hint = location ? ` (redirect to ${location}; set E2E_API_HEALTH_URL to the final URL)` : "";
      throw new Error(`preflight: API health check returned ${health.status}${hint}`);
    }
  }

  // 2. バックエンドのチェックアウトが、期待する修正のコミットを含むか。
  //    E2E_API_CHECKOUT は自分が管理するチェックアウトの絶対パスにする。
  const apiDir = process.env.E2E_API_CHECKOUT;
  const commit = process.env.E2E_API_REQUIRED_COMMIT;
  if (apiDir && commit) {
    if (!/^[0-9a-f]{7,40}$/i.test(commit)) {
      throw new Error("preflight: E2E_API_REQUIRED_COMMIT must be a commit hash");
    }
    try {
      execFileSync("git", ["-C", apiDir, "merge-base", "--is-ancestor", commit, "HEAD"], {
        stdio: "ignore",
      });
    } catch (error) {
      const status = (error as { status?: number }).status;
      // 1 は「含まない」。それ以外（コミットが無い・リポジトリでない・git が無い）は取り違えない。
      if (status === 1) throw new Error(`preflight: E2E_API_CHECKOUT does not contain ${commit}`);
      throw new Error(`preflight: could not check ${commit} in E2E_API_CHECKOUT (git exit ${status ?? "n/a"})`);
    }
  }

  // 3. 画面が今のチェックアウトから作ったビルドで動いているか。ビルドの ID の置き場所は
  //    フレームワークごとに違うので、ビルドの出力にある ID が配信中の HTML に出るかで比べる例。
  //    Next.js は本番用のビルド（next build）の .next/BUILD_ID を使う。App Router は ID を HTML の中の
  //    RSC の payload（self.__next_f.push(...) のスクリプト）に入れ、/_next/static/<id>/ のパスには出さないので、
  //    パスでなく HTML の全文から探す（Pages Router は __NEXT_DATA__ の buildId）。開発サーバ（next dev）の
  //    画面には出ないので、この確認は本番用のビルドで流すときに使う。ほかのフレームワークでは、ビルドの
  //    識別子（コミットなど）を HTML の meta などに出すようにして、それと比べる。
  const buildIdFile = process.env.E2E_WEB_BUILD_ID_FILE;
  if (buildIdFile) {
    const buildId = readFileSync(buildIdFile, "utf8").trim();
    if (!buildId) throw new Error("preflight: the build id file is empty");
    const res = await fetch(baseUrl, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`preflight: the app returned ${res.status}`);
    if (!(await res.text()).includes(buildId)) {
      throw new Error("preflight: the served app is not this checkout's build");
    }
  }

  // 4. 温める。開発モードの初回の遅さで、最初のシナリオが待ちの上限を超えないようにする。
  //    初回のコンパイルを待てるよう、上限は webServer の timeout と同じくらい長くする。
  //    ログイン画面への転送が正常なアプリもあるので、ここは転送を追う。
  await get(baseUrl, { timeoutMs: 120_000 });

  // 5. 温めた後もバックエンドが遅くないか。ヘルスチェックが 200 でも、全要求が 1〜2 秒ずつ遅いと、
  //    1 画面で何回も API を呼ぶうちに待ちの上限を超える。1 回温めてから 3 回計り、1 回でも上限を超えたら止める。
  //    計る URL は 1 と同じ。プロキシが自分で返すヘルスチェックでなく、アプリの処理を通る URL にする。
  //    上限（ミリ秒）を E2E_API_MAX_RESPONSE_MS に設定したときだけ計る。
  const rawLimit = process.env.E2E_API_MAX_RESPONSE_MS?.trim();
  if (healthUrl && rawLimit) {
    const limitMs = Number(rawLimit);
    if (!Number.isFinite(limitMs) || limitMs <= 0) {
      throw new Error("preflight: E2E_API_MAX_RESPONSE_MS must be a positive number of milliseconds");
    }
    await get(healthUrl, { redirect: "manual" });
    const times: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const start = performance.now();
      await get(healthUrl, { redirect: "manual" });
      times.push(Math.round(performance.now() - start));
    }
    if (times.some((ms) => ms > limitMs)) {
      throw new Error(
        `preflight: the backend is slow (${times.join(", ")} ms after warm-up; limit ${limitMs} ms). ` +
          "Look for a development-mode file watcher scanning a large tree (e.g. node_modules under a watched directory) " +
          "or a slow network path between the containers.",
      );
    }
  }

  // 6. 画面が呼ぶバックエンドの行き先が、テストが期待するバックエンドか。ビルドに埋め込む値（API の URL）が
  //    空のまま作ると、画面は自分自身に要求を送って 404 になる。そのビルドも今のチェックアウトのものなので 3 は通る。
  //    E2E_EXPECT_API_ORIGIN に期待する API の origin を、E2E_API_PROBE_PATH に、ログインせずに開けて
  //    ブラウザから API を呼ぶ画面のパス（既定は baseURL）を設定したときだけ確かめる。
  //    サーバの側だけで API を呼ぶ画面や、API が画面と同じ origin の構成では見分けられないので使わない。
  //    chromium の新しいページ（資格情報もプロジェクトの use も引き継がない）で開き、
  //    失敗の文には origin だけを出す（パス・クエリを写さない）。
  const expectedApi = process.env.E2E_EXPECT_API_ORIGIN?.trim();
  if (expectedApi) {
    const app = new URL(baseUrl);
    const api = URL.canParse(expectedApi) ? new URL(expectedApi) : undefined;
    if (!api || !["http:", "https:"].includes(api.protocol)) {
      throw new Error("preflight: E2E_EXPECT_API_ORIGIN must be an http(s) URL");
    }
    if (api.origin === app.origin) {
      throw new Error("preflight: E2E_EXPECT_API_ORIGIN has the same origin as baseURL; this check cannot tell them apart");
    }
    // 指定が無ければ baseURL（パスを含む）をそのまま開く。
    const probePath = process.env.E2E_API_PROBE_PATH?.trim();
    const probeUrl = probePath ? new URL(probePath, app) : app;
    if (probeUrl.origin !== app.origin || probeUrl.username || probeUrl.password) {
      throw new Error("preflight: E2E_API_PROBE_PATH must be a path on baseURL");
    }
    // 開く画面も温める（開発モードの初回のコンパイル）。転送は追わない（転送先が手元の外でも送らない）。
    await get(probeUrl.toString(), { timeoutMs: 120_000, redirect: "manual" });
    const { chromium } = await import("@playwright/test"); // この確認を使うときだけブラウザを起動する
    const browser = await chromium.launch();
    try {
      // Service Worker を経た要求は route を通らないので、Service Worker を使わせない。
      const context = await browser.newContext({ serviceWorkers: "block" });
      const page = await context.newPage();
      // 画面が手元の外（解析のサービス、指し間違えた API など）へ送る要求は、送らずに止める。止めた
      // 要求も "request" には出るので、下の行き先の一覧に残る。止まらないもの: WebSocket（止めるなら
      // page.routeWebSocket）、手元の URL が返した転送の先（route は転送の最初の URL にだけ呼ばれる）。
      await page.route("**/*", (route) =>
        isLocalTarget(new URL(route.request().url())) ? route.continue() : route.abort("blockedbyclient"),
      );
      const isFetch = (request: { resourceType(): string }) => ["fetch", "xhr"].includes(request.resourceType());
      const isApiCall = (request: { resourceType(): string; url(): string }) =>
        isFetch(request) && new URL(request.url()).origin === api.origin;
      const seen = new Set<string>();
      let called = false;
      page.on("request", (request) => {
        if (isFetch(request)) seen.add(new URL(request.url()).origin);
        if (isApiCall(request)) called = true;
      });
      const response = await page.goto(probeUrl.toString(), { timeout: 120_000 }).catch(() => {
        throw new Error(`preflight: could not open the probe page on ${app.origin}`);
      });
      if (response && !response.ok()) {
        throw new Error(`preflight: the probe page returned ${response.status()}`);
      }
      // 画面の読み込みの後（hydration の後など）に出る要求も待つ。
      called ||= await page.waitForRequest(isApiCall, { timeout: 30_000 }).then(
        () => true,
        () => false,
      );
      if (!called) {
        const origins = [...seen].join(", ") || "none";
        throw new Error(
          `preflight: the app did not call ${api.origin} (fetch/xhr went to: ${origins}). ` +
            "Check the API URL built into the app (a build-time value such as NEXT_PUBLIC_* may have been empty).",
        );
      }
    } finally {
      await browser.close();
    }
  }

  // 7. seed が書いたテスト用の JWT が、全件を流し終えるまで期限切れにならないか。途中で切れると、
  //    後半のシナリオだけがばらばらに 401 や時間切れで落ちる。E2E_SEED_TOKENS_FILE に seed の出力（JSON）を、
  //    E2E_RUN_BUDGET_MINUTES に全件の所要時間（分。再試行を含めて余裕を持たせる）を設定したときだけ確かめる。
  //    署名は確かめない（期限を読むだけ）。トークンもその一部も、ログに写さない。
  const tokensFile = process.env.E2E_SEED_TOKENS_FILE;
  const rawBudget = process.env.E2E_RUN_BUDGET_MINUTES?.trim();
  if (tokensFile && rawBudget) {
    const budgetMinutes = Number(rawBudget);
    if (!Number.isFinite(budgetMinutes) || budgetMinutes <= 0) {
      throw new Error("preflight: E2E_RUN_BUDGET_MINUTES must be a positive number of minutes");
    }
    let seedOutput: unknown;
    try {
      seedOutput = JSON.parse(readFileSync(tokensFile, "utf8"));
    } catch {
      throw new Error("preflight: could not read the seed output in E2E_SEED_TOKENS_FILE (run the seed first)");
    }
    // 値のどこかにある JWT（3 つの base64url をつないだ文字列）の exp を集める。
    const JWT = /^[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+$/;
    const expiries: number[] = [];
    const visit = (value: unknown): void => {
      if (typeof value === "string") {
        const payload = JWT.exec(value)?.[1];
        if (!payload) return;
        let exp: unknown;
        try {
          ({ exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: unknown });
        } catch {
          return; // JWT の形でも中身が JSON でなければ数えない（エラーの文は入力の一部を含むので捨てる）。
        }
        if (typeof exp !== "number") return;
        // exp は秒。ミリ秒で入れる発行元だと遠い未来になって通ってしまうので、秒に見えなければ止める。
        if (exp > 1e11) {
          throw new Error("preflight: a seeded JWT has an exp claim that is not in seconds; check the token issuer");
        }
        expiries.push(exp * 1000);
      } else if (Array.isArray(value)) {
        value.forEach(visit);
      } else if (value && typeof value === "object") {
        Object.values(value).forEach(visit);
      }
    };
    visit(seedOutput);
    if (expiries.length === 0) {
      throw new Error("preflight: no JWT with an exp claim was found in E2E_SEED_TOKENS_FILE");
    }
    const earliest = expiries.reduce((min, value) => Math.min(min, value), Number.POSITIVE_INFINITY);
    const remainingMinutes = Math.floor((earliest - Date.now()) / 60_000);
    if (remainingMinutes < budgetMinutes) {
      throw new Error(
        `preflight: a seeded JWT expires in ${remainingMinutes} minute(s), before the run budget of ${budgetMinutes} minute(s). ` +
          "Re-run the seed (or issue longer-lived test tokens) and start again.",
      );
    }
  }
}
```

止まったときは、原因を直してから流し直す。確認を外して流し、落ちたシナリオを
テスト対象の不具合として扱わない。

5 と 6 は、1〜4 が通っても起きる崩れを拾う。どちらも変数を設定したときだけ動く。5 の上限は、
温めた後の手元の値を見て決める（例: 500）。6 はブラウザ（chromium）を 1 回起動するので、ほかの確認より遅い。

0 は常に動く。書き込む E2E を手元以外へ向けないための確認なので、外さない。ただし確かめるのは例に並べた
URL（各 project の `baseURL` と、設定した `E2E_API_HEALTH_URL`・`E2E_EXPECT_API_ORIGIN`）だけで、画面が
ビルドに埋め込んだ API の URL は 6 を使わないと確かめない。seed やテストの API クライアントが別の変数から
URL を読むなら、その変数を 0 の一覧に足す。CI で docker compose の
サービス名などを使うときは、そのホスト名だけを `E2E_PREFLIGHT_ALLOWED_HOSTS` に書く。共有のステージングや
本番のホストは書かない。7 は、seed がテスト用のトークンを書く構成で使う（期限の無いトークンや、セッションの
cookie だけの構成では要らない）。

どれを残すかの目安: 0・1・4 はほぼどこでも使える（URL と上限を環境変数から読む）。7 は seed がトークンを
書くとき。3 はフレームワークごとに置き場所が違う。5 は遅さで落ちたことがあるとき。6 は画面と API の origin が
別のときだけ意味がある。

<a id="seed-guard-example"></a>

### 状態を使い切るシナリオのガード

seed が run ごとに 1 回しか入らず、試行ごとにデータを作る手段も無いと、操作で前提の状態を使い切るシナリオは
CI の再試行（`retries`）で前提が成り立たず、理由の分からない時間切れになる。前提を画面で確かめられないときは、
シナリオごとの印で、操作の前に理由を出して止める（specproof-implement の自己点検の 7）。雛形にはこのファイルが
無いので、使うときに作る。

対象は、操作の動詞でなく「その操作の後、同じシナリオがもう一度は成り立たないか」で選ぶ。削除・承認のほか、
参加する、通報する、対応済みなどの印を付ける、名前や本文を変える、も当てはまる。前提を確かめる assert
（「チェックが付いていない」「元の名前が出ている」など）が 2 回目に時間切れで落ちるものも対象。毎回新しい値で
作るもの、要求が断られて何も変わらないもの、失敗の経路を含めて次の試行が前提を確かめる前に状態が戻ることを
確かめたものは対象外。シナリオの最後の step で戻すだけのものは、途中で落ちると戻す step が走らないので対象に残す。

```ts
// src/support/seed-guard.ts（例）
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { TestInfo } from "@playwright/test";

// このファイルを src/support/ に置く前提の深さ（src/config/auth-state.ts と同じ）。別の深さに置くなら直す。
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// seed のスクリプトが、seed が成功した後に消す。
const consumedDir = path.join(packageRoot, "state", "consumed");

// testId は project、ファイルの場所、タイトルから決まり、行番号を含まない。再試行でも run をまたいでも同じで、
// 例の表（Scenario Outline）の行ごとに別になる。再試行の番号や行番号を鍵にしない。
const markPath = (testInfo: TestInfo): string =>
  path.join(consumedDir, createHash("sha256").update(testInfo.testId).digest("hex").slice(0, 32));

// 例の表の行は、既定では title が「例: #2」だけになるので、先頭のファイルを除いた titlePath でシナリオ名から出す。
const scenarioName = (testInfo: TestInfo): string => testInfo.titlePath.slice(1).join(" > ");

export function guardSeedData(testInfo: TestInfo): { consume: () => void } {
  if (existsSync(markPath(testInfo))) {
    throw new Error(
      `"${scenarioName(testInfo)}" already used its seed data in an earlier attempt or run. ` +
        "Re-run the seed before running it again (look at the first attempt's failure first).",
    );
  }
  return {
    // 取り返しのつかない要求を出す確定の操作の直前に呼ぶ。
    consume: () => {
      mkdirSync(consumedDir, { recursive: true, mode: 0o700 });
      writeFileSync(markPath(testInfo), "", { flag: "wx", mode: 0o600 });
    },
  };
}
```

```ts
// step の例: 最初にガードを呼び、確認のダイアログの確定の直前に印を残す。
import { expect } from "@playwright/test";
import { When } from "../src/fixtures/test";
import { guardSeedData } from "../src/support/seed-guard";

When("ユーザー{string}を削除する", async ({ page, $testInfo }, name: string) => {
  const guard = guardSeedData($testInfo);
  await page.getByRole("row", { name }).getByRole("button", { name: "削除" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  guard.consume();
  await dialog.getByRole("button", { name: "削除する" }).click();
});
```

```sh
# seed のスクリプトの最後（seed が成功した後だけ届くようにする。失敗したら印を残す）。
# STATE_DIR は上の packageRoot の state と同じ場所を、スクリプトの場所から絶対パスで決める（例は、このスクリプトを
# パッケージの scripts/ に置いたとき）。外から受け継いだ環境変数を rm の起点にしない。空でも広がらない形にする。
STATE_DIR="$(cd -- "$(dirname -- "$0")/.." && pwd -P)/state"
rm -rf -- "${STATE_DIR:?}/consumed"
```

守ること:

- 印は、取り返しのつかない要求を出す確定の操作の直前に残す。ダイアログを開く前などに残すと、ダイアログを
  待つ間に落ちた試行が、何も使っていないのに印を残し、通るはずの再試行を止める。共通の関数の中で操作する
  ときも、その関数の前でなく、確定の操作の直前で残す。確定の操作そのものが落ちたときは、要求が届いていなくても
  印が残る（seed を流し直す）
- 1 つのシナリオに置けるガードは 1 つまで。印はシナリオごとなので、2 つ目は 1 つ目の印で止まる。ガードを
  置いた step が、どのシナリオでも 1 回しか通らないことを確かめる（feature を step の文で検索するなど）
- 守れないもの: `--repeat-each` の繰り返しは testId が変わるので止められない。同じ feature を複数の project で
  流すと、印は project ごとに別になる（seed のデータを project ごとに分ける）。seed を流し直さずに例の表の行を
  足す・並べ替える・値を変えると、印が別の行に付くか、付いた印が使われなくなることがある（行のタイトルは既定では
  行の番号で、`<列名>` や `examplesTitleFormat` で列の値にもなる）
- 印を消すのは seed のスクリプトで、step や `globalSetup` では消さない（消すと、使い切った状態のまま流れる）
- `state/` を `.gitignore` に足す（コミットすると、新しく取り出した環境で該当のシナリオが全部止まる）。`state/` と
  `state/consumed/` をシンボリックリンクにしない（例は途中のリンクを確かめないので、`rm` がリンク先を消す）
- 印は取り違えを防ぐためのもので、改ざんへの防御ではない（同じディレクトリに書ける人は、印を置いて止めることも
  消して外すこともできる）。共有のマシンでは自分だけが書けるディレクトリに置く
- 止めるメッセージにはシナリオ名が出る。行のタイトルを列の値にしている例の表には、秘密や個人のデータを置かない

---

## ページオブジェクトの変更

`LoginPage.ts` と `ExamplePage.ts` の TODO を確認し、画面の DOM に合わせてセレクターを変更します。

要素は、利用者に見える手がかりで探します。次の順に選びます。

1. `getByRole`（ロールと名前）。ボタン、リンク、見出し、入力欄はまずこれで探します。
2. `getByLabel`（入力欄のラベル）。
3. `getByText`（操作しない文言の確認）。ボタンやリンクを文言だけで探しません。
4. `getByTestId`。上の 3 つで 1 つに決まらないときの最後の手段です。

操作する対象は 1 つに決まるようにします。一覧の行のように同じ要素が並ぶときは、領域や行で範囲を絞ってから探します。

結果は、条件が成り立つまで読み直す確認（`await expect(locator).toBeVisible()` など）で待ちます。

- `page.waitForTimeout()` のような固定の時間待ちは使いません。遅い環境では足りず、速い環境では無駄に待ちます。
- `isVisible()` や `textContent()` は 1 回だけ読み、値が変わるのを待ちません。読んだ値を `expect(値)` で比べず、`expect(locator)` の確認を使います。
- `.not` と `toBeHidden()` は、条件が成り立つ状態を最初に読んだ時点で通ります。操作の前の画面でも成り立つ否定（エラーが出ていない、など）を操作の直後に置くと、結果が描画される前の画面で通ります。先に、操作が終わったことを示す表示を肯定で待ちます。行が消えたことだけで完了とみなせるのは、同じシナリオの中で、操作の前にその行が見えていることを確かめていて、一覧が表示されたままその行だけが消える場合です。この場合の `toBeHidden()` は、消えるまで待ちます。画面が応答の前に行を消す作り（失敗すると行が戻る）、消すかどうか分からないとき、再取得の間に一覧ごと読み込み中の表示に置き換わる作りでは、行が消えたことは成功の証拠にならないので、完了を示す表示も肯定で待ちます。
- `toBeHidden()` と `.not.toBeVisible()` は、要素が 1 つも一致しない locator でも通ります。探し方を誤っても、今回の試行でその行が初めから無くても落ちません。別のシナリオで同じ locator の表示を確かめても、今回の試行で存在した証拠にはならないので、同じシナリオの操作の前に、同じ locator が見えることを確かめます。
- 肯定の確認は、操作の後にだけ成り立つ条件にします。操作の前と同じ URL や見出しを確かめると、操作が何もしなくても通ります。
- `locator.all()` と `locator.count()` は待ちません。`all()` はその時点で一致する要素の Locator の配列を、`count()` はその件数を返します。描画の前なら空の配列や 0 が返り、`for (const row of await rows.all())` の中の確認は 1 回も走らずに通ります。先に `await expect(rows).toHaveCount(n)` か、一覧を読み終えたことを示す表示を肯定で待ってから読みます。`toHaveCount(n)` だけで待てるのは、その件数が操作の前には成り立たず、読み込みの途中でも一時的に成り立たないときだけです。分けて描画する一覧では、最後は 5 件になる途中で 3 件の時点を通るので、3 件を期待する確認がそこで通ります。途中で成り立たないと言えなければ、一覧全体を読み終えたことを示す表示を先に肯定で待ちます。0 件を期待するときや、更新の前と同じ件数を期待するときは、読み込む前の画面でも通るので、今回の読み込みが終わったことを示す表示を先に肯定で待ちます。目印は操作の後にだけ出るもの（完了の通知、更新した行の新しい内容、件数が変わるときの新しい件数の表示など）にします。操作の前から出ている件数の表示や空の一覧の案内は、目印になりません。そのような目印が無ければ、下の「待つ相手になる表示が無いとき」と同じく人に返します。1 行目が見えたことは待つ相手にしません（分けて描画する一覧では、読み終える前の一部の行だけを確かめて通ります）。件数は `expect(await rows.count())` で比べず、`await expect(rows).toHaveCount(n)` で確かめます。

specproof-implement は、自己点検の 8 でこれらを step の本体について確かめます。

### 待つ相手になる表示が無いとき

次の 3 つは、操作の後に待てる完了の表示が無く、否定だけで確かめたくなる形です。どの形でも、固定の時間待ちで置き換えません。

**押しても何も起きないことを確かめる。** 何も起きないことには、待てる完了の表示がありません。押した直後の否定（確認のダイアログが出ない、など）は、押した結果がまだ描画されていなくても通ります。

- feature が「押せない」ことを期待しているなら、押さずに、押せない形で描かれていることを肯定で確かめます（`await expect(button).toBeDisabled()`）。`toBeDisabled()` が見るのは `disabled` 属性と `aria-disabled` だけで、見た目だけで押せなくしたボタンでは落ちます。押せない理由の表示は、ボタンの状態の確かめと組み合わせて使い、それだけで押せない証拠にしません。
- feature の操作（もし）が「押す」なのに、本体で押さずに確かめると、step の文と本体が食い違います。step の文を変える必要があるなら、提案として人に返します（specproof-implement の escalation ①）。
- 押せる形のまま押して何も起きないことが期待で、画面に目印が無いときは、画面の否定だけでは確かめられません。目印になる表示を feature に足すか、`@human` にするかを人に返します（specproof-implement の escalation ①・③）。

**サーバーが断った後の画面を確かめる（403 など）。**

- 断られた経路に入ったことは、step の本体で応答を確かめます。断られる要求の URL か条件を渡した `page.waitForResponse(...)` の待ち受けを操作の前に始め、操作の後でその応答の状態コードを確かめます（引数で絞らないと、無関係な応答の状態コードを確かめてしまいます）（specproof-implement の自己点検の 6）。step の文には状態コードや API 名を書きません。画面から見えない 401 と 403 の区別は rationale 文書に書きます。
- 画面の否定（変更が反映されない、一覧に追加されない、など）は、拒否を示す表示（エラーのメッセージ・通知）か戻り先の画面を肯定で待ってから確かめます。応答を受け取った時点では、画面はまだ前の状態のことがあります。
- 拒否を示す表示も戻り先も画面に無いときは、選択肢を挙げて人に返します（specproof-implement の escalation ①・③）。目印を feature に足す、`@human` か `@out-of-scope`（理由のコメント付き）にする、画面の否定を外して応答の確かめだけにする、のどれかです。最後のものは確認を減らす変更で、画面から見えない拒否はバケット C（rationale 文書）か製品の側のテストに回すことになるので、仕様の根拠が要ります。

**読み込み中に、権限で表示を出し分ける画面。** ログイン中のユーザーや権限の情報が届く前は、権限で出す要素（メニューの項目など）が出ていません。この間は「出ない」の否定が、権限に関係なく通ります。

- 権限の判定が済んだことを示す表示を肯定で待ってから、否定を確かめます。目印は、権限の情報が届いた後にだけ出るものにします。たとえば、権限で出し分ける別の要素のうち、そのペルソナに許されている項目です。だれにでも出る項目は権限の情報を待たずに出るので、目印になりません。ユーザー名も、権限と同じ応答から出る場合のほかは目印になりません。
- 画面にそのような目印が無いときは、画面の否定を確かめたことにしません。権限の情報を返す要求の応答を待っても、応答を受けた直後はまだ描画されていないことがあり、出てはいけない要素が後から描画されても否定は通ります。応答を待って否定を確かめる形で step を書かず、選択肢を挙げて人に返します（specproof-implement の escalation ①・③）。目印になる表示を feature に足す、`@human` か `@out-of-scope`（理由のコメント付き）にする、のどちらかです。

## トレーサビリティ

`traceability.yaml` は仕様・実装・feature の参照を結びます。`specproof-sync` と設定の `commands.traceabilityCheck` / `commands.traceabilityUpdate` で差分を確認し、裁定したリンクの基準値を更新します。

`specproof init` は `.github/workflows/specproof-drift-check.yml` を生成し、各 PR で `specproof-check --strict` を実行します。設定ファイルが無い場合は失敗します。見本の `features/example.feature` は `traceability.yaml` に登録していないので、`specproof init` の直後はこの検査が `unregistered-feature` で失敗します。最初の PR で、feature をリンクに登録するか見本を削除します。PR で manifest、設定、ワークフロー自体も変更できるため、ブランチ保護で検査を必須にし、CODEOWNERS で `specproof.config.yaml` / `specproof.config.yml`、`traceability.yaml`、`.npmrc`、`.github/workflows/` を保護します。[セキュリティモデル](https://github.com/Pound79/specproof/blob/main/docs/security-model.md#drift-のゲートが保証しないこと)

このワークフローは、同じリポジトリのブランチから出た PR に結果をコメントで投稿し、以後の push ではそのコメントを書き換えます。drift も警告も無く、既存のコメントも無いときは投稿しません。`pull-requests: write` の権限は `comment` ジョブだけに与えます。PR を checkout して npm から取得したエンジンを実行するジョブは、読み取り専用のトークンで動きます。fork からの PR にはコメントせず、注釈と drift-check ジョブの成否で結果を示します。コメントが不要なら、生成したワークフローから `comment` ジョブを削除します。`drift-check comment` を必須のステータスチェックにしている場合は、先に必須の設定から外します。[通信先](https://github.com/Pound79/specproof/blob/main/docs/security-model.md#通信先)

## BDD の進め方

各スキルは `{{config:layout.e2eReadme}}` を通じてこのテンプレートの規約を参照します。

- **仕様が先に変わったとき**は `/specproof-new-feature` または `/specproof-sync` で feature と step のひな形を用意し、`/specproof-implement` で振る舞いを満たしてから対象リンクを bless します。
- **feature が先のとき**は人がシナリオを書き、`/specproof-implement` で実装してから bless します。
- **既存実装から初めて作るとき**はドメインにつき一度だけ `/specproof-bootstrap` を使います。以後は `specproof-check` で変更を検知し、`/specproof-sync` で仕様と比較します。振る舞いが変わらないリファクタリングなら確認して bless します。外から見える動作が変わった場合は、実装を戻す、仕様を先に更新する、現行仕様がすでにその動作を求めていると確認する、のいずれかを人が裁定します。期待値は仕様から導き、既存シナリオを保持します。

利用者から観測できる振る舞いは feature に置きます。自動化を待つ条件は `@red-contract`、人が確かめる条件は `@human`、対象外は `@out-of-scope` と理由を示す1行のコメントで表します。ステータスコード契約、内部定数、非機能要件など利用者に見えない判断の根拠は人が rationale 文書に記録します。実装からの自動生成では、設計を選んだ理由は得られません。

## 関連資料

- [playwright-bdd](https://playwright-bdd.github.io/) / [Playwright](https://playwright.dev/)
- [設定項目](https://github.com/Pound79/specproof/blob/main/docs/config-schema.md)
- [BDD 方法論](https://github.com/Pound79/specproof/blob/main/docs/methodology.md)
- [別のバックエンドが必要な E2E を CI で実行する](https://github.com/Pound79/specproof/blob/main/docs/playwright-ci.md)
