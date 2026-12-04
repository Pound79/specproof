import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { checkDrift } from "../check.js";
import { isCheckFailure, warningFailsUnderStrict } from "../cli-check-format.js";
import { warningGroup } from "../cli-check-warning-groups.js";
import { computeFileHash, computeHeadingSectionHash } from "../hash.js";

// hash は中身を UTF-8 の文字列にしてから取る（BOM と CRLF をそろえるため）。UTF-8 として読めない
// バイトはどれも同じ置換文字になるので、その部分の書き換えは hash に現れない。hash の取り方は
// manifest の契約（ADR 0010）で変えられないので、検出できないことを黙らせずに知らせる。
const SJIS_A = Buffer.from([0x82, 0xa0]);
const SJIS_I = Buffer.from([0x82, 0xa2]);

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "specproof-non-utf8-"));
  mkdirSync(path.join(root, "docs"));
  mkdirSync(path.join(root, "src"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const write = (relPath: string, ...parts: (string | Buffer)[]): void => {
  writeFileSync(
    path.join(root, relPath),
    Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part) : part))),
  );
};

const HASH = "0".repeat(64);
const manifest = (links: object[]): string => {
  const file = path.join(root, "traceability.yaml");
  writeFileSync(file, JSON.stringify({ version: 1, links }));
  return file;
};
const link = (id: string, spec: object[], impl: object[]) => ({
  id,
  label: id,
  spec,
  impl,
  features: [],
});

const nonUtf8 = async (links: object[]) =>
  (await checkDrift(manifest(links), root)).warnings.filter(
    (warning) => warning.kind === "non-utf8-content",
  );

describe("UTF-8 として読めない登録ファイル", () => {
  test("前提: 読めないバイトだけが違う 2 つの中身は同じ hash になる", async () => {
    write("src/a.bin", "x", SJIS_A, "\n");
    write("src/b.bin", "x", SJIS_I, "\n");
    assert.equal(
      await computeFileHash(path.join(root, "src/a.bin")),
      await computeFileHash(path.join(root, "src/b.bin")),
    );
  });

  test("impl に登録したファイルが UTF-8 でなければ、リンクとパスを添えて知らせる", async () => {
    write("src/legacy.ts", "// ", SJIS_A, "\n");
    const warnings = await nonUtf8([link("a", [], [{ path: "src/legacy.ts", hash: HASH }])]);
    assert.deepEqual(
      warnings.map(({ linkId, path: relPath }) => ({ linkId, relPath })),
      [{ linkId: "a", relPath: "src/legacy.ts" }],
    );
    assert.match(warnings[0].message, /not valid UTF-8/);
  });

  test("spec の節を登録したファイルが UTF-8 でなければ知らせる", async () => {
    write("docs/spec.md", "# Doc\n\n## Rule\n\n", SJIS_A, "\n");
    const warnings = await nonUtf8([
      link("a", [{ path: "docs/spec.md", heading: "Rule", hash: HASH }], []),
    ]);
    assert.deepEqual(
      warnings.map((warning) => warning.path),
      ["docs/spec.md"],
    );
  });

  // この警告が要るのは hash が一致している場面（読めないバイトの書き換えが drift にならない）。
  test("保存した hash と一致していて drift が無くても知らせる", async () => {
    write("src/legacy.ts", "// ", SJIS_A, "\n");
    write("docs/spec.md", "# Doc\n\n## Rule\n\n", SJIS_A, "\n");
    const implHash = await computeFileHash(path.join(root, "src/legacy.ts"));
    const specHash = await computeHeadingSectionHash(path.join(root, "docs/spec.md"), "Rule");
    const file = manifest([
      link(
        "a",
        [{ path: "docs/spec.md", heading: "Rule", hash: specHash }],
        [{ path: "src/legacy.ts", hash: implHash }],
      ),
    ]);
    // 読めないバイトだけを書き換える。hash は変わらず、drift としては何も出ない。
    write("src/legacy.ts", "// ", SJIS_I, "\n");
    write("docs/spec.md", "# Doc\n\n## Rule\n\n", SJIS_I, "\n");
    const report = await checkDrift(file, root);
    assert.equal(report.clean, true);
    assert.deepEqual(
      report.warnings
        .filter((warning) => warning.kind === "non-utf8-content")
        .map((warning) => warning.path)
        .sort(),
      ["docs/spec.md", "src/legacy.ts"],
    );
  });

  test("公開の computeFileHash は 1 引数のままで、map に直接渡せる（型検査と実行の両方）", async () => {
    write("src/a.bin", "x", SJIS_A, "\n");
    const files = [path.join(root, "src/a.bin")];
    const direct = await computeFileHash(files[0]);
    assert.deepEqual(await Promise.all(files.map(computeFileHash)), [direct]);
  });

  test("同じファイルを複数の参照が登録していても 1 件にまとめ、最初のリンクを添える", async () => {
    write("docs/spec.md", "# Doc\n\n## One\n\n", SJIS_A, "\n\n## Two\n\nx\n");
    const refs = ["One", "Two"].map((heading) => ({ path: "docs/spec.md", heading, hash: HASH }));
    const warnings = await nonUtf8([
      link("first", refs, []),
      link("second", [], [{ path: "./docs/spec.md", hash: HASH }]),
    ]);
    assert.deepEqual(
      warnings.map(({ linkId, path: relPath }) => ({ linkId, relPath })),
      [{ linkId: "first", relPath: "docs/spec.md" }],
    );
  });

  test("有効な UTF-8（多バイト文字・BOM・CRLF・空のファイル）と無いファイルでは知らせない", async () => {
    write("docs/spec.md", "\uFEFF# 文書\r\n\r\n## 規則\r\n\r\n本文はそのまま読める。\r\n");
    write("src/a.ts", "export const 名前 = '値';\n");
    write("src/empty.ts", "");
    const warnings = await nonUtf8([
      link(
        "a",
        [{ path: "docs/spec.md", heading: "規則", hash: HASH }],
        [
          { path: "src/a.ts", hash: HASH },
          { path: "src/empty.ts", hash: HASH },
          { path: "src/missing.ts", hash: HASH },
        ],
      ),
    ]);
    assert.deepEqual(warnings, []);
  });

  // 書き換えを検出できないファイルを残したまま「検査済み」にしない。strict を付けない実行は通る。
  test("--strict では失敗にし、直すものとして並べる", async () => {
    write("src/legacy.ts", "// ", SJIS_A, "\n");
    const hash = await computeFileHash(path.join(root, "src/legacy.ts"));
    const report = await checkDrift(
      manifest([link("a", [], [{ path: "src/legacy.ts", hash }])]),
      root,
    );
    assert.equal(report.clean, true);
    assert.equal(warningFailsUnderStrict("non-utf8-content"), true);
    assert.equal(isCheckFailure(report, true), true);
    assert.equal(isCheckFailure(report, false), false);
    assert.equal(warningGroup("non-utf8-content"), "fix");
  });
});

// 公開の関数に引数を足すと、コールバックとして渡している利用者のコードが型検査を通らなくなる。
// 引数の数を固定し、通知つきの版は内部の別関数に分ける。
describe("公開の hash 関数のシグネチャ", () => {
  test("computeFileHash は 1 引数、computeHeadingSectionHash は 4 引数までを受け取る", () => {
    assert.equal(computeFileHash.length, 1);
    // 引数が増えていれば、下の 2 行は型エラーにならず、@ts-expect-error が型検査を落とす。
    // @ts-expect-error computeFileHash は 2 つ目の引数を受け取らない
    const fileArity: Parameters<typeof computeFileHash>["length"] = 2;
    // @ts-expect-error computeHeadingSectionHash は 5 つ目の引数を受け取らない
    const sectionArity: Parameters<typeof computeHeadingSectionHash>["length"] = 5;
    assert.deepEqual([fileArity, sectionArity], [2, 5]);
  });
});
