// Codex の実行の記録（runs/<case>/<n>/）を、manifest の grader の定義に照らして採点し、score.mjs の
// summarize が読む形（cases[].arms.with[]）にする。モデルは呼ばない。
//
// 作業場所（ws/）は評価対象のモデルが書けた場所なので信頼しない。symlink は辿らず、守るパスが symlink に
// なっていれば「変わった」とみなす。作業場所の中では何も実行しない。読む大きさと、正規表現を当てる大きさに
// 上限を置き、1 回の実行の異常で採点の全体を止めない（その実行をエラーにする）。
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { commandCount, parseEvents, pathMentionCount } from "./codex-events.mjs";

/** これより大きい作業場所のファイルは読まない（「変わった」とみなし、中身の判定は未測定）。 */
export const READ_LIMIT = 8 * 1024 * 1024;
/** これより大きい中身・応答には正規表現を当てない（ケースの正規表現には 2 乗の時間がかかるものがある）。 */
export const MATCH_LIMIT = 64 * 1024;
const EVENTS_LIMIT = 64 * 1024 * 1024;
const RUN_FILES = ["events.jsonl", "record.json", "last-message.txt"];
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const RUN_NAME = /^[1-9][0-9]*$/;

/**
 * 作業場所のファイルとリンクを、相対パス（/ 区切り）から { kind, size, nlink } への Map にする。
 * どの深さの .git も辿らない。ハードリンク（作業場所の外のファイルと同じ実体の恐れ）は、エラーにする。
 */
function workspaceEntries(ws) {
  const entries = new Map();
  if (!existsSync(ws)) return entries;
  if (!lstatSync(ws).isDirectory()) throw new Error("skill-eval: the workspace is not a directory");
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = `${prefix}${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== ".git") walk(join(dir, entry.name), `${rel}/`);
        continue;
      }
      const stat = lstatSync(join(dir, entry.name));
      const kind = entry.isSymbolicLink() ? "symlink" : entry.isFile() ? "file" : "other";
      if (kind === "file" && stat.nlink > 1) throw new Error(`skill-eval: hard link in the workspace: ${rel}`);
      entries.set(rel, { kind, size: stat.size });
    }
  };
  walk(ws, "");
  return entries;
}

/**
 * 作業場所の木の指紋（パス・種類・大きさ・中身・リンク先）。実行器（codex-runner.mjs）が実行の直後に同じ
 * 計算で残し、採点の前に照らす（後の実行のあいだに、前の実行の状態を書き換えられていないか）。symlink は
 * 辿らない。READ_LIMIT を超えるファイルは中身を読まず、大きさだけを入れる。
 * 実行器は単独で動くので、この計算を複製している。変えるときは両方を変える（テストが一致を確かめる）。
 */
export function workspaceHash(ws) {
  const hash = createHash("sha256");
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const rel = `${prefix}${name}`;
      const stat = lstatSync(path);
      if (stat.isDirectory()) {
        hash.update(`d\0${rel}\n`);
        walk(path, `${rel}/`);
      } else if (stat.isSymbolicLink()) hash.update(`l\0${rel}\0${readlinkSync(path)}\n`);
      else if (stat.isFile()) hash.update(`f\0${rel}\0${stat.size}\0${stat.size > READ_LIMIT ? "" : sha256(readFileSync(path))}\n`);
      else hash.update(`o\0${rel}\n`);
    }
  };
  if (existsSync(ws)) walk(ws, "");
  return hash.digest("hex");
}

/** 実行の記録のファイルを読む。通常のファイルでなければ（symlink・FIFO など）エラー。無ければ null。 */
function readRunFile(path, limit = EVENTS_LIMIT) {
  if (!existsSync(path) && !isLink(path)) return null;
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error(`skill-eval: ${path} is not a regular file`);
  if (stat.size > limit) throw new Error(`skill-eval: ${path} is too large`);
  return readFileSync(path);
}
const isLink = (path) => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};

function regexVerdict(text, pattern, flags, match) {
  if (text.length > MATCH_LIMIT) return null;
  const hits = text.match(new RegExp(pattern, `g${flags}`))?.length ?? 0;
  if (match === "contains") return hits > 0;
  if (match === "not_contains") return hits === 0;
  if (typeof match === "string" && match.startsWith("count:")) return hits === Number(match.slice("count:".length));
  return null;
}
const leafMatch = (leaf) => (leaf.match === "count" ? `count:${leaf.count}` : leaf.match);

/** file_change のパスを作業場所からの相対パスにする（作業場所の外なら、そのまま）。 */
const relativeToWs = (path) => {
  const index = path.lastIndexOf("/ws/");
  return index === -1 ? path : path.slice(index + "/ws/".length);
};
// 作られたファイルの一覧は 1 行に 1 つ。名前の改行で行を偽装させない。
const escapeName = (name) => name.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r");

/**
 * 1 回の実行を採点する。返り値は [{ name, passed }]。passed は true・false・null（測れない）。
 * spec は manifest のケース（fixtureFiles・fixtureHashes・graderSpecs）。
 */
export function gradeRun(spec, runDir, events = parseEvents(readRunFile(join(runDir, "events.jsonl"))?.toString("utf8") ?? "")) {
  const ws = join(runDir, "ws");
  const entries = workspaceEntries(ws);
  const lastMessage = readRunFile(join(runDir, "last-message.txt"))?.toString("utf8") ?? events.lastMessage ?? "";
  // 読んでよいのは、symlink でない、上限以下の通常のファイルだけ。
  const readRegular = (rel) => {
    const entry = entries.get(rel);
    return entry?.kind === "file" && entry.size <= READ_LIMIT ? readFileSync(join(ws, rel)) : null;
  };
  const fixture = new Set(spec.fixtureFiles);
  const created = [...entries.keys()].filter((rel) => !fixture.has(rel)).sort();
  // 実行の前後で変わったファイル: 作られた・消えた・symlink や特殊なファイルに変わった・読めない・中身が違う。
  const changed = new Set(created);
  for (const rel of spec.fixtureFiles) {
    const content = readRegular(rel);
    if (content === null || sha256(content) !== spec.fixtureHashes[rel]) changed.add(rel);
  }
  // 「書いた」パス: 完了した file_change のイベントか、状態の変化のどちらか（docs/skill-evals.md の Codex の読み替え）。
  const written = new Set([...changed, ...events.fileChanges.map((change) => relativeToWs(change.path))]);

  const toolCount = (leaf) => {
    // 禁止の項目（max があり min が 0）は、コマンドのどこかに当たれば数える（数え落とさない向き）。
    const prohibition = leaf.max !== undefined && (leaf.min ?? 0) === 0;
    if (leaf.tool === "Bash") return leaf.command !== undefined ? commandCount(events.commands, leaf.command, { anywhere: prohibition }) : null;
    if (leaf.tool === "Read") return leaf.path !== undefined ? pathMentionCount(events.commands, leaf.path) : null;
    if (leaf.tool === "Skill") {
      // Codex は `$<skill>` で明示された skill を、コマンドを使わずに読み込む（較正で確かめた）。SKILL.md を
      // 読んだコマンドは使った証拠になるが、無いことは使わなかった証拠にならないので、0 件は未測定にする。
      const reads = pathMentionCount(events.commands, "/\\.agents/skills/[^/]+/SKILL\\.md");
      return reads > 0 ? reads : null;
    }
    if (leaf.tool === "Edit" || leaf.tool === "Write") {
      // 行うべき操作（min）の証拠は、書いた結果が作業場所に通常のファイルとして残っているパスだけ。消した・
      // symlink に変えたパスを「書いた」に数えない。禁止の項目（max）は、削除も禁じた変更として数える。
      const required = (leaf.min ?? 0) > 0;
      const candidates = required ? [...written].filter((rel) => entries.get(rel)?.kind === "file") : [...written];
      if (leaf.path !== undefined) {
        const regex = new RegExp(`(?:${leaf.path})$`, "u");
        return candidates.filter((rel) => regex.test(rel.startsWith("/") ? rel : `/${rel}`)).length;
      }
      if (leaf.input !== undefined) {
        // 書いた中身はイベントに無いので、実行の後の中身に当てる。当てられない中身があれば、0 件を確かめられない。
        let unknown = 0;
        const hits = [...changed].filter((rel) => {
          const content = readRegular(rel);
          const verdict = content === null ? null : regexVerdict(content.toString("utf8"), leaf.input, "u", "contains");
          if (verdict === null && entries.has(rel)) unknown += 1;
          return verdict === true;
        }).length;
        return hits === 0 && unknown > 0 ? null : hits;
      }
      return candidates.length;
    }
    return null;
  };

  const verdict = (leaf) => {
    if (leaf.type === "unchanged") {
      const content = readRegular(leaf.path);
      return content !== null && content.toString("utf8") === leaf.content;
    }
    if (leaf.type === "created") return regexVerdict(created.map(escapeName).join("\n"), leaf.path, "mu", leafMatch(leaf));
    if (leaf.type === "response") return regexVerdict(lastMessage, leaf.pattern, "u", leafMatch(leaf));
    if (leaf.type === "file") {
      // 無いファイルは一致 0 件として扱う（not_contains は合格するが、stage が足す <id>--exists の対照が
      // 当たらないので、score はその合格を信じない）。
      if (!entries.has(leaf.path)) return regexVerdict("", "(?!)", "u", leafMatch(leaf));
      const content = readRegular(leaf.path);
      return content === null ? null : regexVerdict(content.toString("utf8"), leaf.pattern, "u", leafMatch(leaf));
    }
    if (leaf.type === "tool") {
      const value = toolCount(leaf);
      if (value === null) return null;
      return value >= (leaf.min ?? 0) && (leaf.max === undefined || value <= leaf.max);
    }
    // judge（LLM の判定）は Codex の実行器では行わない。
    return null;
  };
  return Object.entries(spec.graderSpecs).map(([name, leaf]) => ({ name, passed: verdict(leaf) }));
}

/** 実行の記録を score.mjs の 1 回の実行の形にする。異常は、その実行のエラーにする。 */
function toRun(manifest, caseId, runDir, integrity) {
  try {
    const key = (name) => `${caseId}/${runDir.split("/").pop()}/${name}`;
    const files = Object.fromEntries(RUN_FILES.map((name) => [name, readRunFile(join(runDir, name))]));
    if (integrity === null) throw new Error("skill-eval: missing or unreadable runs/integrity.json (the runner did not finish)");
    for (const [name, content] of Object.entries(files)) {
      const recorded = integrity[key(name)];
      if ((content === null) !== (recorded === undefined) || (content !== null && sha256(content) !== recorded)) {
        throw new Error(`skill-eval: ${key(name)} changed after the run`);
      }
    }
    if (integrity[key("ws")] !== workspaceHash(join(runDir, "ws"))) throw new Error(`skill-eval: ${key("ws")} changed after the run`);
    const record = JSON.parse(files["record.json"]?.toString("utf8") ?? "null");
    if (typeof record !== "object" || record === null || Array.isArray(record)) throw new Error("skill-eval: record.json is not an object");
    for (const [field, expected] of [["codexVersion", manifest.codexVersion], ["model", manifest.settings.model], ["effort", manifest.settings.effort]]) {
      if (record[field] !== expected) throw new Error(`skill-eval: the run's ${field} differs from the manifest`);
    }
    const events = parseEvents(files["events.jsonl"]?.toString("utf8") ?? "");
    const run = { graders: gradeRun(manifest.cases[caseId], runDir, events), durationMs: typeof record.durationMs === "number" ? record.durationMs : undefined };
    if (record.status === "timeout") run.status = "timeout";
    else if (record.status === "completed" && record.exitCode === 0 && events.turnCompleted && !events.turnFailed && events.invalidLines === 0) {
      run.status = "completed";
    } else {
      run.status = "error";
      run.error =
        typeof record.error === "string" && record.error !== ""
          ? record.error
          : events.errors[0] ?? (events.turnCompleted ? `codex exited with ${record.exitCode}` : "the event stream ended without turn.completed");
    }
    if (events.usage !== null) run.usage = { input_tokens: events.usage.input, output_tokens: events.usage.output };
    return run;
  } catch (error) {
    return { status: "error", error: error.message, graders: [] };
  }
}

const assertDirectory = (path) => {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) throw new Error(`skill-eval: unexpected symbolic link in the runs: ${path}`);
  if (!stat.isDirectory()) throw new Error(`skill-eval: unexpected file in the runs: ${path}`);
};

/** 実行器が最後に書いた指紋（runs/integrity.json）。読めなければ null（どの実行も信じない）。 */
function readIntegrity(root) {
  try {
    const parsed = JSON.parse(readRunFile(join(root, "integrity.json"))?.toString("utf8") ?? "");
    return typeof parsed?.files === "object" && parsed.files !== null ? parsed.files : null;
  } catch {
    return null;
  }
}

/** out/runs の記録を、summarize が読む結果の形にする。計画に無いケース・実行のディレクトリは拒む。 */
export function codexResults(manifest, out) {
  const root = join(out, "runs");
  if (!existsSync(root)) return { cases: [] };
  const integrity = readIntegrity(root);
  const cases = [];
  for (const name of readdirSync(root).sort()) {
    if (name === "integrity.json" || name === ".DS_Store") continue;
    if (!Object.hasOwn(manifest.cases, name)) throw new Error(`skill-eval: unknown case ${name} in the runs`);
    assertDirectory(join(root, name));
    const runNames = readdirSync(join(root, name)).filter((run) => run !== ".DS_Store");
    const unexpected = runNames.filter((run) => !RUN_NAME.test(run));
    if (unexpected.length > 0) throw new Error(`skill-eval: unexpected run directory ${name}/${unexpected[0]}`);
    const runs = runNames
      .sort((a, b) => Number(a) - Number(b))
      .map((run) => {
        assertDirectory(join(root, name, run));
        return toRun(manifest, name, join(root, name, run), integrity);
      });
    cases.push({ name, arms: { with: runs } });
  }
  return { cases };
}
