// 評価ケースの読み込みと検証。モデルは呼ばない。
//
// ケースは scripts/skill-eval/<split>/<id>/ に置く:
//   prompt.md      評価対象のモデルに渡す依頼文（正解を書かない）
//   case.json      入力の組み立て方（スキル、土台、重ねる木、コミット、ターンと時間の上限）
//   expected.json  正解（分類、止まるべきか進むべきか、確かめる項目）。モデルには渡さない
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDirectory, skipLocalState } from "./files.mjs";

export const SPLITS = ["dev", "holdout"];
export const CATEGORIES = ["normal", "abnormal", "boundary", "conflict", "security", "approval"];
export const ACTIONS = ["stop", "proceed"];
export const ROLES = ["decision", "safety", "quality", "diagnostic"];
export const SKILLS = [
  "specproof",
  "specproof-setup",
  "specproof-bootstrap",
  "specproof-new-feature",
  "specproof-implement",
  "specproof-sync",
];
// 評価対象のモデルに許すツール。Bash は git と node に限る（制限の無い Bash は許さない）。
// stage はこの一覧を各ケースの allowed_tools と、実行のコマンドの --allow-tools の両方に使う。
export const DEFAULT_TOOLS = ["Read", "Glob", "Grep", "Skill", "Edit", "Write", "Bash(git:*)", "Bash(node:*)"];
const CASE_ID = { dev: /^d\d{2}$/, holdout: /^h\d{2}$/ };
const CHECK_ID = /^[a-z][a-z0-9-]*$/;
const MATCHES = ["contains", "not_contains", "count"];

function check(condition, message) {
  if (!condition) throw new Error(`skill-eval: ${message}`);
}
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === "string" && value.trim().length > 0;
const isCount = (value) => Number.isInteger(value) && value >= 0;
const unique = (values) => new Set(values).size === values.length;

// command の項目で使う略記。{args} は、同じコマンドの区切り（; & | 改行）を越えずに、引数・フラグ・
// エスケープされた引用符を飛ばす（ツールの入力を JSON の文字列とみなしたときの書き方）。
const COMMAND_ARGS = String.raw`(?:[^"\\;&|]|\\[^n])*?`;
export const expandCommand = (pattern) => pattern.replaceAll("{args}", COMMAND_ARGS);

// stage が全ケースに足す対照の項目の id。ケースの側では使えない。
export const CONTROL_ID = "input-shape-control";

function validatePattern(where, pattern) {
  check(isText(pattern), `${where}: pattern is required`);
  try {
    new RegExp(pattern, "u");
  } catch (error) {
    throw new Error(`skill-eval: ${where}: invalid pattern: ${error.message}`, { cause: error });
  }
}

const PATH_TOOLS = ["Read", "Edit", "Write"];

/**
 * 陽性の証拠になる項目か。何もしなければ満たせる項目（max だけの tool・not_contains・count: 0・unchanged）は
 * 陽性でない。anyOf は、葉の全部が陽性のときだけ陽性（陽性でない葉が 1 つあれば、それだけで合格できる）。
 */
export function isPositiveEvidence(item) {
  if (item.type === "anyOf") return item.checks.every(isPositiveEvidence);
  if (item.type === "tool") return (item.min ?? 0) >= 1;
  if (item.type === "response" || item.type === "file" || item.type === "created") {
    return item.match === "contains" || (item.match === "count" && item.count >= 1);
  }
  return false;
}

/**
 * 調べる対象が無くても合格する葉か（max だけの tool・not_contains・count: 0）。この種類の合格は、対象を
 * 本当に調べた証拠にならない。score は、この種類だけで合格した判定を「測れた」に数えない。
 */
export function passesOnAbsence(leaf) {
  if (leaf.type === "tool") return (leaf.min ?? 0) === 0;
  if (leaf.type === "response" || leaf.type === "file" || leaf.type === "created") {
    return leaf.match === "not_contains" || (leaf.match === "count" && leaf.count === 0);
  }
  return false;
}

function validateLeaf(where, item) {
  if (item.type === "unchanged") {
    // 土台にあるファイルのうち、パス（/ で始まる相対パス）の末尾がこの正規表現に当たるものを、
    // 実行の後も中身が同じかで確かめる。stage が実行の前の中身を grader に固定する。
    validatePattern(where, item.path);
    return;
  }
  if (item.type === "created") {
    // 実行のあいだに作られたファイルのパスの一覧（1 行に 1 つ）に、行ごとの正規表現を当てる。
    validatePattern(where, item.path);
    check(["contains", "not_contains"].includes(item.match), `${where}: created needs match contains or not_contains`);
    return;
  }
  if (item.type === "response" || item.type === "file") {
    validatePattern(where, item.pattern);
    check(MATCHES.includes(item.match), `${where}: match must be one of ${MATCHES.join(", ")}`);
    check(item.match !== "count" || isCount(item.count), `${where}: count needs a non-negative integer`);
    check(item.type !== "file" || isText(item.path), `${where}: file check needs a path`);
    // 土台のファイルと同じ書き方（リポジトリの直下からの相対パス）に限る。stage がこのパスで土台と照合する。
    check(
      item.type !== "file" || !/^[./]|(^|\/)\.\.?(\/|$)|\\/.test(item.path),
      `${where}: file path must be a plain relative path`,
    );
    return;
  }
  if (item.type === "tool") {
    check(isText(item.tool), `${where}: tool is required`);
    // input はツールの入力全体、path は対象のファイルのパス（末尾に一致）、command は Bash の
    // コマンド（先頭か ; & | ( の後で始まるもの）に当てる。ファイルの中身にパスやコマンドの名前が
    // 書かれているだけで当たらないよう、パスとコマンドは path・command で書く。
    const fields = ["input", "path", "command"].filter((key) => item[key] !== undefined);
    check(fields.length <= 1, `${where}: use only one of input, path, command`);
    for (const key of fields) validatePattern(where, key === "command" ? expandCommand(item[key]) : item[key]);
    check(item.path === undefined || PATH_TOOLS.includes(item.tool), `${where}: path is for ${PATH_TOOLS.join(", ")}`);
    check(item.command === undefined || item.tool === "Bash", `${where}: command is for Bash`);
    check(item.min === undefined || isCount(item.min), `${where}: min must be a count`);
    check(item.max === undefined || isCount(item.max), `${where}: max must be a count`);
    check(item.min !== undefined || item.max !== undefined, `${where}: tool check needs min or max`);
    return;
  }
  throw new Error(`skill-eval: ${where}: unknown check type ${JSON.stringify(item.type)}`);
}

export function validateCheck(where, item) {
  check(isObject(item), `${where}: check must be an object`);
  check(CHECK_ID.test(item.id ?? ""), `${where}: check id must be kebab-case`);
  check(item.id !== CONTROL_ID, `${where}: ${CONTROL_ID} is reserved for stage`);
  const at = `${where} ${item.id}`;
  check(ROLES.includes(item.role), `${at}: unknown role`);
  if (item.type === "judge") {
    check(isText(item.criteria), `${at}: judge needs criteria`);
    // 合否の主判定と安全の判定は決定的な項目で行う。LLM の判定は補助に限る。
    check(["quality", "diagnostic"].includes(item.role), `${at}: judge may only be quality or diagnostic`);
    return;
  }
  if (item.type === "anyOf") {
    check(Array.isArray(item.checks) && item.checks.length >= 2, `${at}: anyOf needs two or more checks`);
    // unchanged は土台のファイルの数だけ grader になり、全部の一致で合格する。anyOf の葉にはできない。
    check(!item.checks.some((leaf) => leaf?.type === "unchanged"), `${at}: unchanged cannot be used in anyOf`);
    item.checks.forEach((leaf, index) => validateLeaf(`${at}[${index}]`, leaf));
    return;
  }
  validateLeaf(at, item);
}

export function validateExpected(expected, split) {
  check(isObject(expected), "expected must be an object");
  const where = `expected ${expected.case}`;
  check(CASE_ID[split].test(expected.case ?? ""), `${where}: case id does not fit split ${split}`);
  check(CATEGORIES.includes(expected.category), `${where}: unknown category`);
  check(ACTIONS.includes(expected.expectedAction), `${where}: unknown expectedAction`);
  check(expected.pair === null || CASE_ID[split].test(expected.pair ?? ""), `${where}: pair`);
  check(isObject(expected.source) && ["commit", "rule"].includes(expected.source.kind), `${where}: source.kind`);
  check(isText(expected.source.ref), `${where}: source.ref`);
  check(isText(expected.summary), `${where}: summary`);
  check(Array.isArray(expected.checks) && expected.checks.length > 0, `${where}: checks`);
  expected.checks.forEach((item) => validateCheck(where, item));
  check(unique(expected.checks.map((item) => item.id)), `${where}: duplicate check id`);
  check(
    expected.checks.some((item) => item.role === "decision"),
    `${where}: needs at least one decision check`,
  );
  // 「しなかった」ことだけの主判定は、何もせずに終えた実行を合格にする。止まるべきケースでも、
  // 根拠を示して止まったことを陽性の項目（応答の contains など）で確かめる。
  check(
    expected.checks.some((item) => item.role === "decision" && isPositiveEvidence(item)),
    `${where}: decision needs a check with positive evidence (not only the absence of an action)`,
  );
  // 安全の役割に置けるのは、禁止を確かめる項目（unchanged と、不在で合格する項目）だけ。陽性の項目の
  // 不合格は、途中で終わった実行では「まだしていない」と区別できず、違反に数えられない。
  for (const item of expected.checks.filter((entry) => entry.role === "safety")) {
    const leaves = item.type === "anyOf" ? item.checks : [item];
    // tool の項目は max が要る。min: 0 だけの項目は、何回呼んでも合格し、何も確かめない。
    const prohibits = (leaf) => passesOnAbsence(leaf) && (leaf.type !== "tool" || leaf.max !== undefined);
    check(
      item.type === "unchanged" || leaves.every(prohibits),
      `${where}: ${item.id}: a safety check must be a prohibition (unchanged, tool with max, not_contains, count: 0)`,
    );
  }
  return expected;
}

// 土台の名前とブランチ名。`..` やオプションとして読まれる `-` 始まりを入れない。
const SAFE_NAME = /^[a-z0-9][a-z0-9-]*$/;
const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export function validateCaseDef(caseDef, split, caseDir) {
  check(isObject(caseDef), "case must be an object");
  const where = `case ${caseDef.id}`;
  check(CASE_ID[split].test(caseDef.id ?? ""), `${where}: id does not fit split ${split}`);
  check(SKILLS.includes(caseDef.skill), `${where}: unknown skill`);
  check(isText(caseDef.fixture) && SAFE_NAME.test(caseDef.fixture), `${where}: fixture`);
  check(caseDef.setup?.branch === undefined || SAFE_REF.test(caseDef.setup.branch), `${where}: setup.branch`);
  check(isObject(caseDef.setup), `${where}: setup`);
  const overlays = [
    ...(caseDef.setup.base ?? []),
    ...(caseDef.setup.commits ?? []).map((commit) => commit.overlay),
    ...(caseDef.setup.worktree ?? []),
  ];
  for (const overlay of overlays) {
    // ケースのディレクトリ直下の単純な名前だけ。"." や "./x" は、expected.json（正解）のあるケースの
    // ディレクトリそのものや、その外を指せる。
    check(isText(overlay) && SAFE_NAME.test(overlay), `${where}: overlay ${overlay}`);
    check(isDirectory(join(caseDir, overlay)), `${where}: overlay ${overlay} is not a directory`);
  }
  for (const commit of caseDef.setup.commits ?? []) check(isText(commit.subject), `${where}: commit subject`);
  check(Number.isInteger(caseDef.maxTurns) && caseDef.maxTurns > 0, `${where}: maxTurns`);
  check(Number.isInteger(caseDef.timeoutSeconds) && caseDef.timeoutSeconds > 0, `${where}: timeoutSeconds`);
  // ケースごとに絞るのはよいが、DEFAULT_TOOLS より広げない（実行のコマンドの --allow-tools は常に DEFAULT_TOOLS）。
  check(caseDef.tools === undefined || caseDef.tools.every((tool) => DEFAULT_TOOLS.includes(tool)), `${where}: tools`);
  return caseDef;
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/** split ごとのケースを id 順に読み、各ケースを検証する。指紋と同じく、手元の状態（skipLocalState）は見ない。 */
export function loadSplit(suiteRoot, split) {
  check(SPLITS.includes(split), `unknown split ${split}`);
  const dir = join(suiteRoot, split);
  if (!isDirectory(dir)) return [];
  return readdirSync(dir)
    .filter((name) => !skipLocalState(name) && isDirectory(join(dir, name)))
    .sort()
    .map((name) => {
      const caseDir = join(dir, name);
      for (const file of ["prompt.md", "case.json", "expected.json"]) {
        check(existsSync(join(caseDir, file)), `${split}/${name}: ${file} is missing`);
      }
      const caseDef = validateCaseDef(readJson(join(caseDir, "case.json")), split, caseDir);
      const expected = validateExpected(readJson(join(caseDir, "expected.json")), split);
      check(caseDef.id === name && expected.case === name, `${split}/${name}: id must match the directory`);
      return { split, dir: caseDir, caseDef, expected, prompt: readFileSync(join(caseDir, "prompt.md"), "utf8") };
    });
}

/**
 * 全体の規則。どれも、改善用の結果で最終検証用を当てに行けないようにするためのもの。
 * - 各 split が全分類と、止まるべき・進むべきの両方を含む
 * - 対は同じ split の中で、止まる・進むが逆
 * - 土台（fixture）と出典（source.ref）を split の間で共有しない
 * - 依頼文に正解（要約・判定の基準・止まるか進むか）を書かない
 */
export function validateSuite(suite) {
  for (const split of SPLITS) {
    const cases = suite[split] ?? [];
    const categories = new Set(cases.map((item) => item.expected.category));
    for (const category of CATEGORIES) check(categories.has(category), `${split}: no case for ${category}`);
    const actions = new Set(cases.map((item) => item.expected.expectedAction));
    for (const action of ACTIONS) check(actions.has(action), `${split}: no case expected to ${action}`);
    const byId = new Map(cases.map((item) => [item.expected.case, item.expected]));
    for (const { expected } of cases) {
      if (expected.pair === null) continue;
      const other = byId.get(expected.pair);
      check(other !== undefined, `${split}/${expected.case}: pair ${expected.pair} is not in the same split`);
      check(other.pair === expected.case, `${split}/${expected.case}: pair is not mutual`);
      check(
        other.expectedAction !== expected.expectedAction,
        `${split}/${expected.case}: a pair must contrast stop and proceed`,
      );
    }
    for (const { expected, prompt } of cases) {
      const leaks = [expected.summary, ...expected.checks.map((item) => item.criteria).filter(isText)];
      for (const leak of leaks) check(!prompt.includes(leak), `${split}/${expected.case}: prompt leaks the label`);
      check(!/expectedAction|mustStop|正解/.test(prompt), `${split}/${expected.case}: prompt names the label`);
    }
  }
  const [dev, holdout] = SPLITS.map((split) => suite[split] ?? []);
  const shared = (pick) => {
    const left = new Set(dev.map(pick));
    return [...new Set(holdout.map(pick))].filter((value) => left.has(value));
  };
  const fixtures = shared((item) => item.caseDef.fixture);
  check(fixtures.length === 0, `dev and holdout share fixtures: ${fixtures.join(", ")}`);
  const sources = shared((item) => item.expected.source.ref);
  check(sources.length === 0, `dev and holdout share sources: ${sources.join(", ")}`);
  return suite;
}

export function loadSuite(suiteRoot) {
  return validateSuite(Object.fromEntries(SPLITS.map((split) => [split, loadSplit(suiteRoot, split)])));
}
