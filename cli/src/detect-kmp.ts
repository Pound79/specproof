import { lstatSync } from "node:fs";
import path from "node:path";
import { readSmallTextFile } from "./bounded-read.js";

const KMP_ROOTS = ["", "kmp", "kmp-e2e"];
const MODULES = ["", "app", "shared", "composeApp"];
const BUILD_FILES = ["build.gradle.kts", "build.gradle"];

const directory = (parent: string, name: string): string | undefined => {
  if (!name) return parent;
  const dir = path.join(parent, name);
  return lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() ? dir : undefined;
};

const readOptional = (file: string, limit: number): string | undefined => {
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (!entry || entry.isSymbolicLink()) return undefined;
  return readSmallTextFile(file, limit);
};

/** plugins ブロックで探す plugin。ids は文字列で書く id、direct は 1 つの宣言の先頭に当てる。 */
interface PluginTarget {
  ids: readonly string[];
  /** 字句解析で残す文字列（ids と、kotlin("multiplatform") のような短縮形の引数）。 */
  keep: ReadonlySet<string>;
  direct: RegExp;
  /** plugins ブロックの外で適用する書き方（apply plugin: "..."）。 */
  legacyApply?: RegExp;
}

const KMP: PluginTarget = {
  ids: ["org.jetbrains.kotlin.multiplatform"],
  keep: new Set(["org.jetbrains.kotlin.multiplatform", "multiplatform"]),
  direct:
    /^(?:kotlin\s*\(\s*"multiplatform"\s*\)|id\s*(?:\(\s*)?"org\.jetbrains\.kotlin\.multiplatform")/,
};

const ANDROID_IDS = ["com.android.application", "com.android.library"];
const ANDROID: PluginTarget = {
  ids: ANDROID_IDS,
  keep: new Set(ANDROID_IDS),
  direct: /^id\s*(?:\(\s*)?"com\.android\.(?:application|library)"/,
  legacyApply:
    /^[ \t]*apply\s*(?:\(\s*plugin\s*=|plugin\s*:)\s*"com\.android\.(?:application|library)"/m,
};

// 標準カタログの [plugins] 内で、対象の ID に対応するアクセサだけを採る。
const readAliases = (root: string, limit: number, ids: readonly string[]): Set<string> => {
  const gradle = directory(root, "gradle");
  const catalog = gradle && readOptional(path.join(gradle, "libs.versions.toml"), limit);
  const aliases = new Set<string>();
  let inPlugins = false;
  for (const line of catalog?.split(/\r?\n/) ?? []) {
    const source = line.split("#", 1)[0].trim();
    if (source.startsWith("[")) inPlugins = source === "[plugins]";
    if (!inPlugins) continue;
    const entry = /^([\w.-]+)\s*=\s*(.+)$/.exec(source);
    if (!entry) continue;
    const table = /(?:^\{\s*|,\s*)id\s*=\s*["']([^"']+)["']/.exec(entry[2])?.[1];
    const shorthand = /^["']([^"':]+):[^"']+["']$/.exec(entry[2])?.[1];
    if (ids.includes(table ?? "") || ids.includes(shorthand ?? "")) {
      aliases.add(entry[1].replace(/[-_]/g, "."));
    }
  }
  return aliases;
};

// Kotlin のブロックコメントは入れ子になり、Groovy は最初の */ で閉じる。閉じた直後の位置を返す。
const blockCommentEnd = (script: string, start: number, nested: boolean): number => {
  let depth = 1;
  let cursor = start;
  while (cursor < script.length) {
    if (script.startsWith("*/", cursor)) {
      cursor += 2;
      if (--depth === 0) return cursor;
    } else if (nested && script.startsWith("/*", cursor)) {
      cursor += 2;
      depth++;
    } else {
      cursor++;
    }
  }
  return script.length;
};

// コメントと文字列を一度だけ読み、プラグイン名の文字列だけを残す。
// バージョン補間の波括弧や、文字列中の plugins ブロックが構文に見えないようにする。
const gradleCode = (script: string, nestedComments: boolean, keep: ReadonlySet<string>): string => {
  const lexeme = /\/\/[^\r\n]*|\/\*|"""|'''|["']/g;
  const code: string[] = [];
  let cursor = 0;
  for (let token = lexeme.exec(script); token; token = lexeme.exec(script)) {
    code.push(script.slice(cursor, token.index));
    const delimiter = token[0];
    cursor = lexeme.lastIndex;
    if (delimiter.startsWith("/")) {
      if (delimiter === "/*") cursor = blockCommentEnd(script, cursor, nestedComments);
      code.push(" ");
      lexeme.lastIndex = cursor;
      continue;
    }
    if (delimiter.length === 3) {
      const end = script.indexOf(delimiter, cursor);
      cursor = end === -1 ? script.length : end + delimiter.length;
    } else {
      while (cursor < script.length) {
        const ch = script[cursor++];
        if (ch === delimiter) break;
        if (ch === "\\") cursor++;
      }
    }
    const value = script.slice(token.index + delimiter.length, cursor - delimiter.length);
    code.push(delimiter.length === 1 && keep.has(value) ? `"${value}"` : '""');
    lexeme.lastIndex = cursor;
  }
  return code.join("") + script.slice(cursor);
};

// 改行後の .version(...) や .apply(false) は直前の宣言に属する。
function* pluginStatements(body: string): Generator<string> {
  let parts: string[] = [];
  let parens = 0;
  for (const line of body.split(/[;\r\n]/)) {
    const part = line.trim();
    if (!part) continue;
    if (parts.length > 0 && parens === 0 && !part.startsWith(".")) {
      yield parts.join(" ");
      parts = [];
    }
    parts.push(part);
    for (const ch of part) {
      if (ch === "(") parens++;
      else if (ch === ")") parens--;
    }
  }
  if (parts.length > 0) yield parts.join(" ");
}

// settings は実行せず、plugins ブロック内に適用される宣言だけを手掛かりにする。
const usesPlugin = (
  script: string,
  kotlinScript: boolean,
  aliases: () => Set<string>,
  { keep, direct, legacyApply }: PluginTarget,
): boolean => {
  const source = gradleCode(script, kotlinScript, keep);
  if (legacyApply?.test(source)) return true;
  for (const block of source.matchAll(/^[ \t]*plugins\s*\{([^{}]*)\}/gm)) {
    for (const statement of pluginStatements(block[1])) {
      if (/\bapply\s*(?:\(\s*)?false\b/.test(statement)) continue;
      if (direct.test(statement)) return true;
      const alias = /^alias\s*\(\s*libs\.plugins\.([\w.]+)\s*\)/.exec(statement);
      if (alias && aliases().has(alias[1])) return true;
    }
  }
  return false;
};

// 固定の Gradle ルートとモジュールだけを読み、設定・ビルドは実行しない。
const findPluginBuild = (
  root: string,
  limit: number,
  target: PluginTarget,
  roots: readonly string[],
  modules: readonly string[],
): string | undefined => {
  for (const rootName of roots) {
    const project = directory(root, rootName);
    if (!project) continue;
    let aliases: Set<string> | undefined;
    for (const moduleName of modules) {
      const moduleDir = directory(project, moduleName);
      if (!moduleDir) continue;
      for (const name of BUILD_FILES) {
        const file = path.join(moduleDir, name);
        const script = readOptional(file, limit);
        if (!script) continue;
        const kotlinScript = name.endsWith(".kts");
        const catalog = () => (aliases ??= readAliases(project, limit, target.ids));
        if (usesPlugin(script, kotlinScript, catalog, target)) {
          return path.relative(root, file).split(path.sep).join("/");
        }
      }
    }
  }
  return undefined;
};

/** Kotlin Multiplatform の plugin を適用しているビルドファイル（リポジトリ相対）。 */
export const findKmpBuild = (root: string, limit: number): string | undefined =>
  findPluginBuild(root, limit, KMP, KMP_ROOTS, MODULES);

/**
 * Android の application / library plugin を適用しているビルドファイル。ルートの build.gradle が
 * JVM の web backend ではなく Android アプリのものかを見分けるために使う。
 */
export const findAndroidBuild = (root: string, limit: number): string | undefined =>
  findPluginBuild(root, limit, ANDROID, [""], ["", "app"]);
