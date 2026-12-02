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

// 標準カタログの [plugins] 内で KMP の ID に対応するアクセサだけを採る。
const readKmpAliases = (root: string, limit: number): Set<string> => {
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
    if (
      /(?:^\{\s*|,\s*)id\s*=\s*["']org\.jetbrains\.kotlin\.multiplatform["']/.test(entry[2]) ||
      /^["']org\.jetbrains\.kotlin\.multiplatform:[^"']+["']$/.test(entry[2])
    ) {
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
const gradleCode = (script: string, nestedComments: boolean): string => {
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
    code.push(
      delimiter.length === 1 &&
        (value === "org.jetbrains.kotlin.multiplatform" || value === "multiplatform")
        ? `"${value}"`
        : '""',
    );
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
const usesKmpPlugin = (
  script: string,
  kotlinScript: boolean,
  aliases: () => Set<string>,
): boolean => {
  const source = gradleCode(script, kotlinScript);
  const direct =
    /^(?:kotlin\s*\(\s*"multiplatform"\s*\)|id\s*(?:\(\s*)?"org\.jetbrains\.kotlin\.multiplatform")/;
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

/** 固定の Gradle ルートとモジュールだけを読み、設定・ビルドは実行しない。 */
export const findKmpBuild = (root: string, limit: number): string | undefined => {
  for (const rootName of KMP_ROOTS) {
    const project = directory(root, rootName);
    if (!project) continue;
    let aliases: Set<string> | undefined;
    for (const moduleName of MODULES) {
      const moduleDir = directory(project, moduleName);
      if (!moduleDir) continue;
      for (const name of BUILD_FILES) {
        const file = path.join(moduleDir, name);
        const script = readOptional(file, limit);
        if (!script) continue;
        const kotlinScript = name.endsWith(".kts");
        if (
          usesKmpPlugin(script, kotlinScript, () => (aliases ??= readKmpAliases(project, limit)))
        ) {
          return path.relative(root, file).split(path.sep).join("/");
        }
      }
    }
  }
  return undefined;
};
