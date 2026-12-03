import { realpathSync } from "node:fs";
import { resolveWithinRoot } from "./resolve.js";

/** 実体のパス。存在しない参照は undefined（呼出元で欠落として扱う）。 */
export const featureIdentity = (repoRoot: string, relativePath: string): string | undefined => {
  const resolved = resolveWithinRoot(repoRoot, relativePath);
  try {
    return realpathSync(resolved);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
    return undefined;
  }
};

/** 読取対象は実体ごとに一度だけ残す。manifest の各参照の hash 検査には使わない。 */
export const uniqueFeatureTargets = <T>(
  repoRoot: string,
  targets: readonly T[],
  relativePath: (target: T) => string,
): T[] => {
  const seen = new Set<string>();
  return targets.filter((target) => {
    const relPath = relativePath(target);
    // 欠落した参照も残し、呼出元の欠落検査を省かない。
    const identity = featureIdentity(repoRoot, relPath) ?? resolveWithinRoot(repoRoot, relPath);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
};
