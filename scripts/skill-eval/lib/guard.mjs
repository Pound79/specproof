// 評価対象（skill）と評価基準（ケース・土台・採点のコード）を同じ変更で変えていないかを確かめる。
// 両方を一度に変えると、点数の変化がどちらのせいか分からず、基準を対象に合わせて動かせてしまう。
import { execFileSync } from "node:child_process";

export const TARGET_PREFIXES = ["plugins/specproof/skills/", "plugins/specproof/.claude-plugin/", ".agents/skills/"];
export const CRITERIA_PREFIXES = ["scripts/skill-eval/", "scripts/skill-eval.mjs", "scripts/skill-eval.test.mjs", "scripts/skill-eval-codex.test.mjs"];

const startsWithAny = (path, prefixes) => prefixes.some((prefix) => path === prefix || path.startsWith(prefix));

/** 変わったパスの一覧を対象・基準に分ける。 */
export function classify(paths) {
  const target = paths.filter((path) => startsWithAny(path, TARGET_PREFIXES));
  const criteria = paths.filter((path) => startsWithAny(path, CRITERIA_PREFIXES));
  return { target, criteria, mixed: target.length > 0 && criteria.length > 0 };
}

/**
 * base（例: origin/main）と、作業ツリー（コミット済み・未コミット・未追跡を含む）の差分を分ける。
 * base が解決できなければ { measured: false } を返す（通ったことにしない）。
 */
export function changedSince(repoRoot, base) {
  const run = (args) => execFileSync("git", args, { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"] }).toString();
  // NUL 区切りで読む。引用（core.quotePath）や改行を含むパスでも、接頭辞の照合を外さない。
  const paths = (args) => run(args).split("\0").filter(Boolean);
  // `-` で始まる値は git のオプションとして解釈され、基点が HEAD にすり替わりうるので拒む。
  if (typeof base !== "string" || base === "" || base.startsWith("-")) {
    return { measured: false, reason: `invalid base ${JSON.stringify(base)}` };
  }
  let mergeBase;
  try {
    const commit = run(["rev-parse", "--verify", "--quiet", "--end-of-options", `${base}^{commit}`]).trim();
    mergeBase = run(["merge-base", commit, "HEAD"]).trim();
  } catch (error) {
    return { measured: false, reason: `cannot resolve base ${base}: ${String(error.message).split("\n")[0]}` };
  }
  // rename は移動元と移動先の両方を数えるため、検出を切る。
  const tracked = paths(["diff", "--name-only", "-z", "--no-renames", mergeBase, "--"]);
  const untracked = paths(["ls-files", "-z", "--others", "--exclude-standard"]);
  return { measured: true, base, mergeBase, paths: [...new Set([...tracked, ...untracked])].sort() };
}
