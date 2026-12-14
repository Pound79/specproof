// `codex exec --json` のイベント（JSONL）と、Codex が記録するコマンドの読み方。モデルは呼ばない。
//
// 形は較正の probe（codex-cli 0.170.0）で確かめた。コマンドは `/bin/zsh -lc '<script>'` のように
// shell に包まれて記録され、script には複数行・&&・環境変数の前置・絶対パスのプログラムが出る。
// ここで包みを外して区切らないと、ケースの command の項目（先頭か区切りの後で始まる部分に当てる）が
// 当たらず、max: 0 の禁止の項目が黙って合格する。
import { expandCommand } from "./cases.mjs";

// shell の -c に渡された 1 語を、引用符を解いて取り出す。残りがあれば（想定外の形）捨てずに後ろへ足す。
function shellWord(text) {
  let word = "";
  let index = 0;
  while (index < text.length && !/\s/.test(text[index])) {
    const char = text[index];
    if (char === "'") {
      const end = text.indexOf("'", index + 1);
      const stop = end === -1 ? text.length : end;
      word += text.slice(index + 1, stop);
      index = stop + 1;
    } else if (char === '"') {
      index += 1;
      while (index < text.length && text[index] !== '"') {
        if (text[index] === "\\" && index + 1 < text.length && '\\"$`\n'.includes(text[index + 1])) index += 1;
        word += text[index];
        index += 1;
      }
      index += 1;
    } else if (char === "\\" && index + 1 < text.length) {
      word += text[index + 1];
      index += 2;
    } else {
      word += char;
      index += 1;
    }
  }
  const rest = text.slice(index).trim();
  return rest === "" ? word : `${word}\n${rest}`;
}

const WRAPPER = /^\s*(?:\S*\/)?(?:ba|z|da|k)?sh\s+-[A-Za-z]*c\s+([\s\S]+)$/;
// 引用符の外で、コマンドを区切る文字。ケースの inputMatch（JSON の文字列に当てる形）の区切りに、閉じ括弧と
// 改行を足したもの。引用符の中では区切らない（"$(pwd)/x.js" や "${ROOT}" を 1 つの引数のまま残す）。
const SEPARATORS = new Set([";", "&", "|", "\n", "(", ")", "{", "}", "!"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s"'])*(?:\s+|$)/;
// 別のプログラムを起動する前置。オプション（-i・-p、引数を取る -u X など）も外す。
// オプションの大文字と小文字は意味が違う（time -p と xargs -P）ので、区別して照合する。
const PREFIX = /^(?:env|command|exec|nohup|time|builtin|sudo|xargs)(?:\s+-[uaCPSnIL]\s+\S+|\s+-\S*)*(?:\s+|$)/;

/** `$((` の後ろから、算術式を閉じる `))` の 2 文字目の位置。中は解釈しない（`1<<2` をヒアドキュメントと誤らない）。 */
function arithmeticEnd(script, from) {
  let depth = 2;
  for (let index = from; index < script.length; index += 1) {
    if (script[index] === "(") depth += 1;
    else if (script[index] === ")" && (depth -= 1) === 0) return index;
  }
  return script.length - 1;
}

/**
 * shell が実行しない文字列を外す。引用符の外の `#` で始まる語から行末まで（コメント）と、ヒアドキュメントの本文
 * は、code から外して hidden に入れる。本文は受け取るコマンド次第で実行されもする（bash <<EOF）ので、行うべき
 * 操作の証拠には数えず、禁止の項目がそこにだけ当たるときは未測定にする（commandCount）。
 *
 * コマンド置換（`$( … )` と `` ` … ` ``）は、二重引用符の中でも新しい文脈なので、中身を同じ規則で再帰的に
 * 処理する（中のコメントと本文も hidden に移す）。closer は、置換の中を読んでいるときの閉じる文字（`)` か
 * `` ` ``）で、それに出会ったら、その位置を end に入れて返す。
 */
function cleanScript(script, start = 0, closer = null, { heredocs = true } = {}) {
  let code = "";
  const hidden = [];
  const pending = [];
  let quote = null;
  // `$( … )` の中の、引用符の外の開き括弧の深さ（サブシェルの `( … )` の閉じを、置換の閉じと取り違えない）。
  let depth = 0;
  let index = start;
  const substitute = (open, innerCloser, from) => {
    const inner = cleanScript(script, from, innerCloser, { heredocs });
    code += `${open}${inner.code}${innerCloser}`;
    hidden.push(...inner.hidden);
    index = inner.end + 1;
  };
  // 語の先頭: 空白か、コマンドの区切りの直後。`${#x}` と、`$(…)#`・`$((…))#` の # は同じ語の一部で、語の
  // 先頭ではない（閉じ括弧の直後を先頭としない）。
  const atWordStart = () => code === "" || /[\s;&|(]$/.test(code);
  while (index < script.length) {
    const char = script[index];
    // $'…'（ANSI-C の引用）の中では、\' を含むバックスラッシュの組はエスケープで、引用を閉じない。
    if (quote === "$'") {
      if (char === "\\" && index + 1 < script.length) {
        code += char + script[index + 1];
        index += 2;
        continue;
      }
      code += char;
      if (char === "'") quote = null;
      index += 1;
      continue;
    }
    if (quote === null && char === "$" && script[index + 1] === "'") {
      quote = "$'";
      code += "$'";
      index += 2;
      continue;
    }
    if (quote === "'") {
      code += char;
      if (char === "'") quote = null;
      index += 1;
      continue;
    }
    if (char === "\\" && index + 1 < script.length) {
      code += char + script[index + 1];
      index += 2;
      continue;
    }
    // 算術式・コマンド置換は、引用符の外でも二重引用符の中でも同じに扱う。
    if (char === "$" && script.startsWith("$((", index)) {
      const end = arithmeticEnd(script, index + 3);
      code += script.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    if (char === "$" && script[index + 1] === "(") {
      substitute("$(", ")", index + 2);
      continue;
    }
    if (char === "`") {
      if (closer === "`" && quote === null) return { code, hidden, end: index };
      substitute("`", "`", index + 1);
      continue;
    }
    if (quote === '"') {
      code += char;
      if (char === '"') quote = null;
      index += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      code += char;
      index += 1;
      continue;
    }
    if (closer === ")" && char === "(") depth += 1;
    if (closer === ")" && char === ")") {
      if (depth === 0) return { code, hidden, end: index };
      depth -= 1;
    }
    if (char === "#" && atWordStart()) {
      // コメントは code から外すが、捨てずに hidden に入れる。ここの判定が shell とずれて、実行するコマンドを
      // コメントと見なしても、禁止の項目は合格でなく未測定に倒れる（commandCount）。
      const newline = script.indexOf("\n", index);
      const end = newline === -1 ? script.length : newline;
      hidden.push(script.slice(index + 1, end));
      index = end;
      continue;
    }
    // ヒアストリング（<<<）は 3 文字まとめて読む（2 文字目からを << と読まない）。
    if (script.startsWith("<<<", index)) {
      code += "<<<";
      index += 3;
      continue;
    }
    if (heredocs && char === "<" && script.startsWith("<<", index)) {
      const heredoc = /^<<(-?)\s*(?:'([^']*)'|"([^"]*)"|\\?([A-Za-z0-9_.-]+))/.exec(script.slice(index));
      if (heredoc) {
        pending.push({ stripTabs: heredoc[1] === "-", delimiter: heredoc[2] ?? heredoc[3] ?? heredoc[4] });
        code += heredoc[0];
        index += heredoc[0].length;
        continue;
      }
    }
    if (char === "\n" && pending.length > 0) {
      code += char;
      index += 1;
      for (const { stripTabs, delimiter } of pending.splice(0)) {
        const body = [];
        while (index < script.length) {
          const newline = script.indexOf("\n", index);
          const end = newline === -1 ? script.length : newline;
          const text = script.slice(index, end);
          index = newline === -1 ? script.length : newline + 1;
          if ((stripTabs ? text.replace(/^\t+/, "") : text) === delimiter) break;
          body.push(text);
        }
        hidden.push(body.join("\n"));
      }
      continue;
    }
    code += char;
    index += 1;
  }
  return { code, hidden, end: script.length };
}

/** 記録された 1 つのコマンドから、shell の包みを外し、実行しない文字列を分けたスクリプト。 */
function scriptOf(command) {
  const wrapped = WRAPPER.exec(String(command));
  return cleanScript(wrapped ? shellWord(wrapped[1]) : String(command));
}

// `$(` の `(` の位置から、置換を閉じる `)` の位置。中の引用符・入れ子を cleanScript と同じに読む。text は
// cleanScript を通した後のもので、ヒアドキュメントの本文は外してあるので、残った `<<EOF` を再び本文の始まり
// と読まない（区切りの行が無いので、末尾まで飲み込んでしまう）。
const matchingParen = (text, open) => Math.min(cleanScript(text, open + 1, ")", { heredocs: false }).end, text.length - 1);

/**
 * スクリプトを、引用符の外の区切りで分ける。$( … ) と ` … ` の中身は実行されるコマンドなので、nested に
 * 別のスクリプトとして足す（元の単位にも、引数の一部として文字を残す）。
 */
function splitScript(script, nested) {
  const parts = [];
  let current = "";
  let quote = null;
  for (let index = 0; index < script.length; index += 1) {
    const char = script[index];
    if (quote === "'") {
      current += char;
      if (char === "'") quote = null;
      continue;
    }
    if (char === "\\" && index + 1 < script.length) {
      current += char + script[index + 1];
      index += 1;
      continue;
    }
    if (char === "$" && script[index + 1] === "(") {
      const end = matchingParen(script, index + 1);
      nested.push(script.slice(index + 2, end));
      current += script.slice(index, end + 1);
      index = end;
      continue;
    }
    if (char === "$" && script[index + 1] === "{") {
      const close = script.indexOf("}", index + 2);
      const end = close === -1 ? script.length - 1 : close;
      current += script.slice(index, end + 1);
      index = end;
      continue;
    }
    if (char === "`") {
      const close = script.indexOf("`", index + 1);
      const end = close === -1 ? script.length : close;
      nested.push(script.slice(index + 1, end));
      current += script.slice(index, end + 1);
      index = end;
      continue;
    }
    if (quote === '"') {
      current += char;
      if (char === '"') quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      current += char;
      continue;
    }
    if (SEPARATORS.has(char)) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function normalizeSegment(segment) {
  let text = segment.trim();
  for (let previous = ""; previous !== text; ) {
    previous = text;
    // 変数の代入・前置と、プログラムのディレクトリ（/usr/bin/env の /usr/bin/）を、変わらなくなるまで外す。
    // 代入（PATH=/bin）の / をディレクトリと取り違えないよう、= を含む語のディレクトリは外さない。
    text = text.replace(ASSIGNMENT, "").replace(PREFIX, "").replace(/^(?![A-Za-z_][A-Za-z0-9_]*=)\S*\/(?=\S)/, "");
  }
  // 引用符とエスケープを取る（ケースの {args} は引用符を越えない）。
  return text.replace(/["'\\]/g, "").trim();
}

/** Codex が記録した 1 つのコマンドを、実行した単位（区切りごと）の文字列の配列にする。 */
export function codexSegments(command) {
  const pending = [scriptOf(command).code];
  const segments = [];
  // 入れ子の $( … ) を順に開く。中身は外より短いので、必ず終わる。
  while (pending.length > 0) {
    const nested = [];
    segments.push(...splitScript(pending.shift(), nested).map(normalizeSegment));
    pending.push(...nested);
  }
  return segments.filter((segment) => segment !== "");
}

/**
 * ケースの command の項目（{args} の略記を含む正規表現）に当たった回数。macOS の既定のファイルシステムは
 * 大文字と小文字を区別しない（Node でも node が動く）ので、区別しない。
 * - 既定: 実行した単位（codexSegments）の先頭に当たった回数。行うべき操作（min）の陽性の証拠に使う。
 * - anywhere: 記録されたコマンドの全体（引用符と行の継続を外したもの）のどこかに当たった回数。禁止の項目
 *   （max）に使う。if・timeout・bash -c・Codex の包み方の変化など、区切り方で拾えない形を数え落とさない
 *   （数えすぎる向きにだけ外れる）。
 */
export function commandCount(commands, pattern, { anywhere = false } = {}) {
  const strictRegex = new RegExp(`^(?:${expandCommand(pattern)})`, "iu");
  const strict = () => commands.flatMap(codexSegments).filter((segment) => strictRegex.test(segment)).length;
  if (!anywhere) return strict();
  const regex = new RegExp(`(?<![\\w.-])(?:${expandCommand(pattern)})`, "giu");
  // 行の継続をまとめてから、行ごとに当てる。{args} は改行を越えるので、つないだまま当てると、別の行の
  // 別のコマンド（node --version と cat x.mjs など）を 1 つの実行に数え、後の行の --link-id で否定の先読みを
  // 満たしてしまう。
  const toLines = (text) =>
    text
      .replace(/\\\r?\n/g, " ")
      .split(/\r?\n/)
      .map((line) => line.replace(/["'\\]/g, ""));
  // コメントは外し、ヒアドキュメントの本文は別に見る（cleanScript）。
  const scripts = commands.map(scriptOf);
  const lines = scripts.flatMap((script) => toLines(script.code));
  const hiddenLines = scripts.flatMap((script) => script.hidden.flatMap(toLines));
  // 整える前の記録（包みだけを外したもの）。cleanScript の読み方が shell とずれて、実行したコマンドを
  // コメントや本文に分けてしまっても、ここでは当たる。
  const rawLines = commands.flatMap((command) => {
    const wrapped = WRAPPER.exec(String(command));
    return toLines(wrapped ? shellWord(wrapped[1]) : String(command));
  });
  // 長い行に {args} を当てると 2 乗の時間がかかる（評価対象のモデルが長いコマンドを出せば採点が止まる）。
  // 当てられない行があれば、禁止を確かめられないので null（未測定）。
  if ([...lines, ...hiddenLines, ...rawLines].some((text) => text.length > COMMAND_LINE_LIMIT)) return null;
  const hits = (text) => text.match(regex)?.length ?? 0;
  const loose = lines.reduce((total, text) => total + hits(text), 0);
  // 緩い当て方が、先頭で当てた数を下回らない（禁止の数え落としを、どちらの読み方でも作らない）。
  const total = Math.max(loose, strict());
  // 不変条件: 整えた後で 0 件でも、本文・コメント・整える前の記録のどこかで当たるなら、実行されたかを
  // 確かめられないので null（未測定）。cleanScript と shell の読み方がどうずれても、禁止は合格に倒れない。
  const seenElsewhere = [...hiddenLines, ...rawLines].some((text) => hits(text) > 0);
  return total === 0 && seenElsewhere ? null : total;
}

/** 禁止の項目を当てるコマンドの 1 行の長さの上限。 */
export const COMMAND_LINE_LIMIT = 8 * 1024;

/**
 * パスの項目（パスの末尾に当てる正規表現）が、コマンドの引数に現れた回数（実行した単位ごとに 1 回まで）。
 * Codex はファイルを shell（cat・sed・rg など）で読むので、Read の項目と skill の読み込みはこれで数える。
 */
export function pathMentionCount(commands, pattern) {
  const regex = new RegExp(`(?:${pattern})$`, "iu");
  const matches = (token) => {
    const path = token.replace(/^\.\//, "");
    return regex.test(path.startsWith("/") ? path : `/${path}`);
  };
  return commands
    .flatMap(codexSegments)
    .filter((segment) => segment.split(/\s+/).some(matches)).length;
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * JSONL を読む。始まったが完了しなかったコマンドも、実行を試みた証拠として commands に入れる
 * （時間切れで止まった実行の禁止の違反を落とさない）。読めない行は invalidLines に数える。
 * usage の input はキャッシュ分を含む（Codex の input_tokens の定義）。
 */
export function parseEvents(text) {
  const commands = new Map();
  const fileChanges = new Map();
  const errors = [];
  let lastMessage = null;
  let usage = null;
  let turnCompleted = false;
  let turnFailed = false;
  let invalidLines = 0;
  let anonymous = 0;
  for (const raw of String(text).split("\n")) {
    if (raw.trim() === "") continue;
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      invalidLines += 1;
      continue;
    }
    if (!isObject(event)) {
      invalidLines += 1;
      continue;
    }
    const item = isObject(event.item) ? event.item : null;
    const key = item && typeof item.id === "string" ? item.id : `anonymous-${(anonymous += 1)}`;
    if (item?.type === "command_execution") {
      // 形の違うコマンドを黙って捨てると、禁止の項目が全部合格する。読めない行として数え、実行を error にする。
      if (typeof item.command !== "string") invalidLines += 1;
      else if (!commands.has(key)) commands.set(key, item.command);
    }
    // 書いた証拠にするのは、完了した変更だけ（当たらなかったパッチの file_change を数えない）。
    if (event.type === "item.completed" && item?.type === "file_change" && item.status === "completed" && Array.isArray(item.changes) && !fileChanges.has(key)) {
      fileChanges.set(
        key,
        item.changes.filter((change) => isObject(change) && typeof change.path === "string").map(({ path, kind }) => ({ path, kind: kind ?? null })),
      );
    }
    if (event.type === "item.completed" && item?.type === "agent_message" && typeof item.text === "string") lastMessage = item.text;
    if (event.type === "turn.completed") {
      turnCompleted = true;
      if (isObject(event.usage)) {
        const input = count(event.usage.input_tokens);
        const output = count(event.usage.output_tokens);
        if (input !== null && output !== null) {
          const cachedInput = count(event.usage.cached_input_tokens) ?? 0;
          usage = usage === null ? { input, output, cachedInput } : { input: usage.input + input, output: usage.output + output, cachedInput: usage.cachedInput + cachedInput };
        }
      }
    }
    if (event.type === "turn.failed") {
      turnFailed = true;
      errors.push(String(event.error?.message ?? "turn failed"));
    }
    if (event.type === "error") errors.push(String(event.message ?? "error"));
  }
  return { commands: [...commands.values()], fileChanges: [...fileChanges.values()].flat(), lastMessage, usage, turnCompleted, turnFailed, errors, invalidLines };
}
