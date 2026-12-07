// ファイルの木の複製と、内容から決まる hash（評価対象と評価基準の指紋に使う）。
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

/** dir の下のファイルを、dir からの相対パス（/ 区切り）で並べる。skip に当たる名前は辿らない。 */
export function listFiles(dir, skip = () => false) {
  const walk = (current) =>
    readdirSync(current, { withFileTypes: true })
      .filter((entry) => !skip(entry.name))
      .flatMap((entry) => {
        const path = join(current, entry.name);
        if (entry.isDirectory()) return walk(path);
        return entry.isFile() ? [relative(dir, path).split(sep).join("/")] : [];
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

/** 木の内容の SHA-256。相対パスと各ファイルの内容だけで決まる（mtime・権限は含めない）。 */
export function treeHash(dirs, skip = () => false) {
  const hash = createHash("sha256");
  for (const { label, dir } of dirs) {
    for (const file of listFiles(dir, skip)) {
      const content = readFileSync(join(dir, file));
      hash.update(`${label}/${file}\0${content.length}\0`);
      hash.update(content);
    }
  }
  return hash.digest("hex");
}

export const isDirectory = (path) => existsSync(path) && statSync(path).isDirectory();
