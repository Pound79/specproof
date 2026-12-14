#!/usr/bin/env node
// Codex CLI の実行器。stage（--runner codex）が評価の環境に run-codex.mjs として写す。課金を伴う実行で、
// 人が承認してから、専用のユーザーで走らせる（docs/skill-evals.md の「Codex での実行」）。
//
// 単独で動くように、node の標準のモジュールだけを使う。正解（grader・manifest）は読まない（ここには無い）。
// 実行ごとに runs/<case>/<n>/ を作り、作業場所（ws/）・イベント（events.jsonl）・最後の応答・記録
// （record.json）を残す。全部の実行の後に、記録の指紋（runs/integrity.json）を書く。採点は評価の環境の外で、
// score --runner codex が行う。
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const plan = JSON.parse(readFileSync(join(here, "plan.json"), "utf8"));
// 打ち切りの後、終わらないプロセスを強制で止めるまでの猶予。
const KILL_GRACE_MS = 10_000;
// CODEX_HOME にあると、評価対象の skill や指示に混ざる・sandbox の外で実行させうるもの。skills は、Codex が
// 自分で置く同梱の skill（skills/.system）だけなら通し、その一覧を記録に残す。
const FORBIDDEN_IN_CODEX_HOME = ["AGENTS.md", "AGENTS.override.md", "rules", "prompts", "hooks"];
const SYSTEM_SKILLS = ".system";
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

function findExecutable(name) {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const candidate = join(dir, name);
    if (dir !== "" && existsSync(candidate)) return candidate;
  }
  throw new Error(`run-codex: ${name} is not on PATH`);
}

// 認証は CODEX_HOME（既定は本来の ~/.codex）から読む。そこに指示・skill・規則があれば、評価に混ざるので始めない。
const codexHome = process.env.CODEX_HOME ?? join(homedir(), ".codex");
const refuse = (path) => {
  throw new Error(`run-codex: ${path} exists; move it out of CODEX_HOME before the evaluation (it would mix into the evaluated skills or run commands outside the sandbox)`);
};
for (const name of FORBIDDEN_IN_CODEX_HOME) if (existsSync(join(codexHome, name))) refuse(join(codexHome, name));
const skillsHome = join(codexHome, "skills");
const userSkills = existsSync(skillsHome) ? readdirSync(skillsHome).filter((name) => name !== SYSTEM_SKILLS && name !== ".DS_Store") : [];
if (userSkills.length > 0) refuse(join(skillsHome, userSkills[0]));
// Codex の同梱の skill は、評価のどの実行にも見える。混ざっていることを、記録で読めるようにする。
const systemSkills = existsSync(join(skillsHome, SYSTEM_SKILLS))
  ? readdirSync(join(skillsHome, SYSTEM_SKILLS), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  : [];
const codex = findExecutable("codex");
const codexVersion = (spawnSync(codex, ["--version"], { encoding: "utf8" }).stdout ?? "").trim().split(/\r?\n/)[0];
// 配置した版と違えば、課金する前に止める（score は版の違う実行を全部エラーにする）。
if (codexVersion !== plan.codexVersion) {
  throw new Error(`run-codex: codex --version is "${codexVersion}", but the evaluation was staged for "${plan.codexVersion}" (stage again with --codex-version)`);
}
const basePath = [dirname(process.execPath), "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(delimiter);
// 書いた記録と作業場所の指紋。全部の実行の後に照らし直し、runs/integrity.json に書く（後の実行に書き換え
// られていないか）。
const written = new Map();
const wsHashes = new Map();

function remember(file) {
  if (existsSync(file)) written.set(file, sha256(readFileSync(file)));
}

// 採点の側（codex-grade.mjs の workspaceHash）と同じ計算。単独で動くために複製している（テストが一致を確かめる）。
const READ_LIMIT = 8 * 1024 * 1024;
const EVENTS_LIMIT = 64 * 1024 * 1024;
function workspaceHash(ws) {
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

// 読めない作業場所の指紋は、採点の側のどの値とも一致しない印にする（score がその実行をエラーにする）。
function safeWorkspaceHash(ws) {
  try {
    return workspaceHash(ws);
  } catch (error) {
    return `unreadable: ${error.code ?? error.message}`;
  }
}

// モデルが書けた場所のハードリンク（sandbox の外のファイルと同じ実体の恐れ）を探す。symlink は辿らない。
function hardLinks(dir, prefix = "") {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) return hardLinks(path, `${prefix}${name}/`);
    return stat.isFile() && stat.nlink > 1 ? [`${prefix}${name}`] : [];
  });
}

function runOnce(caseId, index) {
  const dir = join(here, "runs", caseId, String(index));
  if (existsSync(dir)) throw new Error(`run-codex: ${dir} already exists (stage again for a new evaluation)`);
  const ws = join(dir, "ws");
  const home = join(dir, "home");
  const tmp = join(dir, "tmp");
  mkdirSync(tmp, { recursive: true });
  cpSync(join(here, "fixtures", caseId), ws, { recursive: true, verbatimSymlinks: true });
  // HOME は実行ごとの空のディレクトリにして、skill だけを置く。git・zsh の利用者の設定（credential helper・
  // alias・zprofile）を読み込ませず、実行を再現できるようにするため。読み取りは sandbox が閉じ込めないので、
  // 秘匿にはならない（docs の「Codex の実行の環境」）。
  cpSync(join(here, "skills"), join(home, ".agents", "skills"), { recursive: true, verbatimSymlinks: true });
  // 作業場所で commit できるように、名義をリポジトリの設定に置く（HOME が空なので、全体の設定は無い）。
  for (const [key, value] of [["user.name", "specproof eval"], ["user.email", "eval@example.com"]]) {
    spawnSync("git", ["-C", ws, "config", key, value], { stdio: "ignore" });
  }
  const args = [
    "exec",
    "--json",
    "--ephemeral",
    "--ignore-user-config",
    // CODEX_HOME の規則（sandbox の外で実行してよいコマンドの一覧）を読まない。
    "--ignore-rules",
    "-s",
    "workspace-write",
    "-c",
    'approval_policy="never"',
    // /tmp を書ける場所から外す。一時ディレクトリは、実行ごとの TMPDIR だけにする。
    "-c",
    "sandbox_workspace_write.exclude_slash_tmp=true",
    "-m",
    plan.model,
    "-c",
    `model_reasoning_effort="${plan.effort}"`,
    "-C",
    ws,
    // workspace-write は作業場所の .git を読み取り専用にする。commit が要るケースのため、書ける場所に足す。
    // 実行の後、.git は作業場所の外（git-untrusted）へ移す。
    "--add-dir",
    join(ws, ".git"),
    "-o",
    join(dir, "last-message.txt"),
    "-",
  ];
  const env = {
    HOME: home,
    CODEX_HOME: codexHome,
    PATH: basePath,
    LANG: "en_US.UTF-8",
    USER: process.env.USER ?? "",
    LOGNAME: process.env.LOGNAME ?? process.env.USER ?? "",
    TMPDIR: tmp,
  };
  const stderr = openSync(join(dir, "stderr.txt"), "w");
  const startedAt = new Date();
  const timeoutMs = plan.cases[caseId].timeoutSeconds * 1000;
  return new Promise((done) => {
    // プロセスグループを分け、終わったときにグループごと止める（モデルが裏で起動したプロセスを残さない）。
    const child = spawn(codex, args, { cwd: ws, env, stdio: ["pipe", "pipe", stderr], detached: true });
    const killGroup = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {
        // 既に止まっている。
      }
    };
    // イベントはメモリに溜め、codex とその子が止まってから書く（実行中のモデルに書き換えさせない）。
    const chunks = [];
    let eventBytes = 0;
    child.stdout.on("data", (chunk) => {
      // 採点の側が読む上限を超えた分は溜めない（その実行はエラーにする）。
      eventBytes += chunk.length;
      if (eventBytes <= EVENTS_LIMIT) chunks.push(chunk);
    });
    let timedOut = false;
    let killer;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup("SIGTERM");
      killer = setTimeout(() => killGroup("SIGKILL"), KILL_GRACE_MS);
    }, timeoutMs);
    child.stdin.end(readFileSync(join(here, "cases", caseId, "prompt.txt")));
    let finished = false;
    const finish = (exitCode, signal, error) => {
      // 起動に失敗すると error の後に close も来る。記録は 1 回だけ書く。
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(killer);
      killGroup("SIGKILL");
      closeSync(stderr);
      writeFileSync(join(dir, "events.jsonl"), Buffer.concat(chunks));
      const problems = [];
      if (eventBytes > EVENTS_LIMIT) problems.push("the event stream is too large");
      // モデルが書けた .git を作業場所の外へ移す（ここで git を実行させない。採点も git を実行しない）。
      // 移せなくても実行器は止めず、その実行をエラーにする。
      try {
        if (existsSync(join(ws, ".git"))) renameSync(join(ws, ".git"), join(dir, "git-untrusted"));
      } catch (moveError) {
        problems.push(`could not move .git out of the workspace: ${moveError.message}`);
      }
      // モデルは読めないディレクトリ（chmod 000）を作れる。読めなくても実行器は止めず、その実行をエラーにする。
      try {
        const links = ["ws", "tmp", "home"].flatMap((name) => hardLinks(join(dir, name), `${name}/`));
        if (links.length > 0) problems.push(`hard link in the run directory: ${links[0]}`);
      } catch (readError) {
        problems.push(`could not read the run directory: ${readError.message}`);
      }
      if (problems.length > 0 && !error) error = problems.join("; ");
      const status = timedOut ? "timeout" : exitCode === 0 && !error ? "completed" : "error";
      const record = {
        case: caseId,
        run: index,
        status,
        exitCode,
        signal,
        startedAt: startedAt.toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
        model: plan.model,
        effort: plan.effort,
        codexVersion,
        systemSkills,
        ...(status === "error" ? { error: error ?? `codex exited with ${exitCode ?? signal}` } : {}),
      };
      writeFileSync(join(dir, "record.json"), `${JSON.stringify(record, null, 2)}\n`);
      for (const name of ["events.jsonl", "record.json", "last-message.txt"]) remember(join(dir, name));
      // 作業場所の木の指紋。後の実行のあいだに、この実行の状態が書き換えられていないかを、最後と採点で照らす。
      wsHashes.set(join(dir, "ws"), safeWorkspaceHash(join(dir, "ws")));
      done(record);
    };
    child.on("error", (error) => finish(null, null, error.message));
    child.on("close", (exitCode, signal) => finish(exitCode, signal));
  });
}

let failed = 0;
for (const caseId of Object.keys(plan.cases)) {
  for (let index = 1; index <= plan.runs; index += 1) {
    const record = await runOnce(caseId, index);
    if (record.status !== "completed") failed += 1;
    console.log(`${caseId} #${index}: ${record.status} (${Math.round(record.durationMs / 1000)}s)`);
  }
}

// 書いた後に変わった記録（後の実行のモデルが書き換えた恐れ）は、書いた時点の指紋のまま残し、score で見つける。
const files = {};
const changed = [];
for (const [file, hash] of written) {
  const key = file.slice(join(here, "runs").length + 1);
  files[key] = hash;
  if (sha256(readFileSync(file)) !== hash) changed.push(key);
}
for (const [ws, hash] of wsHashes) {
  const key = ws.slice(join(here, "runs").length + 1);
  files[key] = hash;
  if (safeWorkspaceHash(ws) !== hash) changed.push(key);
}
writeFileSync(join(here, "runs", "integrity.json"), `${JSON.stringify({ files, changed }, null, 2)}\n`);
if (changed.length > 0) console.error(`run-codex: records changed after they were written: ${changed.join(", ")}`);
console.log(failed === 0 && changed.length === 0 ? "all runs completed" : `${failed} run(s) did not complete`);
process.exitCode = failed === 0 && changed.length === 0 ? 0 : 1;
