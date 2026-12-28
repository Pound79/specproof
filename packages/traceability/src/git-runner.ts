// --since-bless が git を起動する役。起動の総量に上限（回数と経過時間）を置き、上限に達したら打ち切る。
//
// 引数のパスやコミットは manifest 由来（PR が書ける）なので、次を守る。
// - git は execFile で引数の配列として起動し、シェルを通さない。
// - GIT_LITERAL_PATHSPECS でワイルドカードや `:(...)` を文字どおりに扱わせる。
// - 部分 clone で足りない版を取りに行かせない（GIT_NO_LAZY_FETCH）。資格情報を尋ねさせない（GIT_TERMINAL_PROMPT=0）。
// - リポジトリの設定で外部のプログラムを動かさない（下の SAFE_CONFIG）。作業ツリーを読む呼び出し（status・diff）は
//   .gitattributes のフィルタを起動しうるので使わず、版の中身は `git show <commit>:<path>` か、それと同じ中身を
//   まとめて返す `git cat-file --batch` で読む。
import { execFile } from "node:child_process";

const MAX_GIT_CALLS = 2_000;
const DEADLINE_MS = 60_000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const GIT_TIMEOUT_MS = 10_000;

/** 失敗のときは git の終了コード（起動できない・上限で起動しなかったときは undefined）。 */
export type GitResult = { ok: true; stdout: string } | { ok: false; code?: number };

export interface GitRunnerOptions {
  /** git を起動してよい回数の上限（既定 2,000）。 */
  maxGitCalls?: number;
  /** 探索にかけてよい時間の上限（既定 60 秒）。 */
  deadlineMs?: number;
  /** 読むリポジトリの git ディレクトリ。渡すと、作業ディレクトリからリポジトリを探させない。 */
  gitDir?: string;
}

export interface GitRunner {
  run(args: string[]): Promise<GitResult>;
  /**
   * `<commit>:./<path>` の中身を、git を 1 回だけ起動してまとめて先読みする。読めたファイルだけを返す（無い版・
   * ファイルでないもの・git の失敗・出力の上限を超えたときは含めない）ので、返らなかったものは run で読み直す。
   * ここでは起動回数に数えない。使うときに charge で 1 件ずつ数える。
   */
  readBlobs(specs: string[]): Promise<ReadonlyMap<string, string>>;
  /** 先読みした中身を 1 件使うことを、git の起動 1 回と同じに数える。上限に達していれば false（使わない）。 */
  charge(): boolean;
  /** 時間の上限を過ぎていれば打ち切りにする。照合のループの中でも見る（git を起動しない間も止まるように）。 */
  overDeadline(): boolean;
  readonly exhausted: boolean;
}

const GIT_ENV = {
  GIT_LITERAL_PATHSPECS: "1",
  GIT_NO_LAZY_FETCH: "1",
  GIT_TERMINAL_PROMPT: "0",
  // refs/replace でコミットや中身を差し替えさせない。
  GIT_NO_REPLACE_OBJECTS: "1",
};

// リポジトリや利用者の設定で、外部のプログラム（fsmonitor・署名の検証の gpg）を起動させない。
// log.follow で辿る履歴を変えさせない。作業ツリーの中の bare リポジトリを暗黙に見つけさせない。
const SAFE_CONFIG = [
  "-c",
  "core.fsmonitor=false",
  "-c",
  "log.showSignature=false",
  "-c",
  "log.follow=false",
  "-c",
  "safe.bareRepository=explicit",
  // どの transport も使わせない（部分 clone の lazy fetch で、リポジトリの設定のコマンドを起動させない）。
  "-c",
  "protocol.allow=never",
  // 名前ごとの指定（protocol.<名前>.allow）はリポジトリの設定からでも protocol.allow より先に見られるので、
  // 内蔵の transport はコマンドラインで名前ごとにも禁じる（それ以外の remote helper は、部分 clone を読まない
  // ことと GIT_NO_LAZY_FETCH で止める）。
  ...["file", "git", "ssh", "http", "https", "ftp", "ftps", "ext", "fd"].flatMap((name) => [
    "-c",
    `protocol.${name}.allow=never`,
  ]),
];

// 呼び出し元（git のフックなど）から受け継ぐと、別のリポジトリを読ませる環境変数。
const INHERITED_GIT_VARIABLES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_COMMON_DIR",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CEILING_DIRECTORIES",
  "GIT_NAMESPACE",
  "GIT_REPLACE_REF_BASE",
  "GIT_SHALLOW_FILE",
  "GIT_QUARANTINE_PATH",
];

// 履歴の読み取りは呼び出し元の設定上書きを外す。ルート検証では safe.directory など
// 利用者自身が渡した Git の保護設定も尊重する。どちらも、別のリポジトリの場所は継承しない。
const CONFIG_OVERRIDE = /^GIT_CONFIG(?:_PARAMETERS|_COUNT|_(?:KEY|VALUE)_\d+)?$/i;
export const gitEnvironment = ({ inheritConfig = false } = {}): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !INHERITED_GIT_VARIABLES.includes(key.toUpperCase()) &&
        (inheritConfig || !CONFIG_OVERRIDE.test(key)),
    ),
  ),
  ...GIT_ENV,
});

// `git cat-file --batch` の出力（`<id> <type> <size>\n<中身>\n` の並び）から、ファイルの中身を取り出す。
// 読めなかったものは、見出しの代わりに `<spec> missing` などの 1 行になる。形が合わなければ何も返さない。
const parseBatch = (output: Buffer, specs: string[]): ReadonlyMap<string, string> => {
  const blobs = new Map<string, string>();
  let offset = 0;
  for (const spec of specs) {
    const end = output.indexOf(0x0a, offset);
    if (end < 0) return new Map();
    const header = /^[0-9a-f]{40,64} ([a-z]+) (\d+)$/.exec(output.toString("utf8", offset, end));
    offset = end + 1;
    if (header === null) continue;
    const contentEnd = offset + Number(header[2]);
    if (output[contentEnd] !== 0x0a) return new Map();
    // run の出力の上限は、文字列にした後のバイト数で数える（UTF-8 でないバイトは膨らむ）。それで読めない版は返さない。
    const text = output.toString("utf8", offset, contentEnd);
    if (header[1] === "blob" && Buffer.byteLength(text, "utf8") <= MAX_OUTPUT_BYTES) {
      blobs.set(spec, text);
    }
    offset = contentEnd + 1;
  }
  return offset === output.length ? blobs : new Map();
};

export const createGitRunner = (repoRoot: string, options: GitRunnerOptions = {}): GitRunner => {
  const maxCalls = options.maxGitCalls ?? MAX_GIT_CALLS;
  const deadline = Date.now() + (options.deadlineMs ?? DEADLINE_MS);
  let calls = 0;
  let exhausted = false;
  const charge = (): boolean => {
    if (exhausted || calls >= maxCalls || Date.now() >= deadline) {
      exhausted = true;
      return false;
    }
    calls += 1;
    return true;
  };
  const gitArgs = (args: string[]): string[] => [
    ...SAFE_CONFIG,
    ...(options.gitDir === undefined ? [] : [`--git-dir=${options.gitDir}`]),
    ...args,
  ];
  const execOptions = () => ({
    cwd: repoRoot,
    env: gitEnvironment(),
    maxBuffer: MAX_OUTPUT_BYTES,
    timeout: GIT_TIMEOUT_MS,
    windowsHide: true,
  });
  return {
    charge,
    get exhausted() {
      return exhausted;
    },
    overDeadline: () => {
      if (Date.now() >= deadline) exhausted = true;
      return exhausted;
    },
    run: (args) => {
      if (!charge()) return Promise.resolve({ ok: false });
      return new Promise((resolve) => {
        execFile("git", gitArgs(args), { ...execOptions(), encoding: "utf8" }, (error, stdout) =>
          resolve(
            error
              ? { ok: false, ...(typeof error.code === "number" ? { code: error.code } : {}) }
              : { ok: true, stdout },
          ),
        );
      });
    },
    readBlobs: (specs) => {
      // 1 行に 1 件を渡すので、改行を含むパスは区切りを壊し、NUL を含むパスは途中で切れて別のファイルを指す。
      // `..` を含むパスは、git show が範囲と読んで別の内容を返すことがあるので、結果を変えないよう run に任せる。
      const lines = specs.filter((spec) => !/[\0\r\n]|\.\./.test(spec));
      if (lines.length === 0 || exhausted || calls >= maxCalls || Date.now() >= deadline) {
        return Promise.resolve(new Map());
      }
      return new Promise((resolve) => {
        const child = execFile(
          "git",
          gitArgs(["cat-file", "--batch"]),
          { ...execOptions(), encoding: "buffer" },
          (error, stdout) => resolve(error ? new Map() : parseBatch(stdout, lines)),
        );
        // git が読み終える前に終わると書き込みが EPIPE になる。結果は上の終了の処理で決まる。
        child.stdin?.on("error", () => {});
        child.stdin?.end(`${lines.join("\n")}\n`);
      });
    },
  };
};
