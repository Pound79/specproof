// 履歴の版の中身を、まとめて先読みしながら読む。先読みできなかった版は 1 件ずつ `git show` で読むので、
// 無い版と読めない版の区別は、呼び出し元がこれまでどおり git の結果で決められる。
import type { GitResult, GitRunner } from "./git-runner.js";

/** 1 回にまとめて先読みする版の数。探索は一致した版で止まるので、読みすぎないように小さく区切る。 */
export const VERSION_BATCH = 16;

export const versionSpec = (rev: string, searchPath: string): string => `${rev}:./${searchPath}`;

export interface VersionTextReader {
  /** 次に読む版を先読みする。前に先読みして使わなかった中身は捨てる。 */
  prefetch(specs: string[]): Promise<void>;
  read(spec: string): Promise<GitResult>;
}

export const createVersionTextReader = (git: GitRunner): VersionTextReader => {
  let texts: ReadonlyMap<string, string> = new Map();
  return {
    prefetch: async (specs) => {
      texts = new Map();
      texts = await git.readBlobs(specs);
    },
    read: async (spec) => {
      const text = texts.get(spec);
      if (text === undefined) return git.run(["show", spec]);
      return git.charge() ? { ok: true, stdout: text } : { ok: false };
    },
  };
};
