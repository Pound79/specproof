// ファイルの木の複製と、内容から決まる hash（評価対象と評価基準の指紋に使う）。
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

/**
 * 評価が見ない手元の状態: Claude Code の .claude と、Finder の .DS_Store。指紋（skillHash・suiteHash）と
 * 複製（plugin・土台のリポジトリ）の両方で同じものを飛ばす。片方だけが飛ばすと、指紋が同じまま、
 * 配置した入力が変わる。
 */
export const skipLocalState = (name) => name === ".claude" || name === ".DS_Store";

/**
 * dir の下のファイルを、dir からの相対パス（/ 区切り）で並べる。skip(name, dirent) に当たる通常のファイルと
 * ディレクトリは辿らない。
 * symlink と特殊なファイル（FIFO・ソケット・デバイス）は、skip に当たる名前でも黙って飛ばさず、エラーにする。
 * 飛ばすと、複製に写らず hash にも入らないまま、読む側（plugin eval・scaffold）にだけ見えるものが残る。
 */
export function listFiles(dir, skip = () => false) {
  const walk = (current) =>
    readdirSync(current, { withFileTypes: true }).flatMap((entry) => {
      const path = join(current, entry.name);
      const name = relative(dir, path).split(sep).join("/");
      if (entry.isSymbolicLink()) throw new Error(`skill-eval: unsupported entry (symbolic link): ${name}`);
      if (!entry.isDirectory() && !entry.isFile()) throw new Error(`skill-eval: unsupported entry (special file): ${name}`);
      if (skip(entry.name, entry)) return [];
      return entry.isDirectory() ? walk(path) : [name];
    });
  return existsSync(dir) ? walk(dir).sort() : [];
}

/** src の下を dest へ重ねて写す（同じパスは上書き）。写したパスを返す。 */
export function copyTree(src, dest, skip = () => false) {
  const files = listFiles(src, skip);
  for (const file of files) {
    const target = join(dest, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(src, file), target);
  }
  return files;
}

/**
 * 木の内容の SHA-256。相対パス、各ファイルの内容、実行権限の有無で決まる。mtime と、実行権限の
 * ほかの権限のビットは含めない（umask の違いで変わらないように）。空のディレクトリは含めない。
 */
export function treeHash(dirs, skip = () => false) {
  const hash = createHash("sha256");
  for (const { label, dir } of dirs) {
    for (const file of listFiles(dir, skip)) {
      const content = readFileSync(join(dir, file));
      const executable = (statSync(join(dir, file)).mode & 0o111) !== 0;
      hash.update(`${label}/${file}\0${executable ? "x" : "-"}\0${content.length}\0`);
      hash.update(content);
    }
  }
  return hash.digest("hex");
}

export const isDirectory = (path) => existsSync(path) && statSync(path).isDirectory();
