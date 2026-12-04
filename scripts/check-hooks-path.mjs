#!/usr/bin/env node
// The hooks in scripts/githooks stop private names from reaching commits and pushes. They are
// enabled by hand, once per clone (CONTRIBUTING.md), and nothing happens when that step is
// forgotten. This runs from the root `prepare` script and says so once per install.
//
// It only prints. It never changes git config (hooks run code from the checkout, so enabling
// them is the contributor's decision) and never fails the install.
import { spawnSync } from "node:child_process";
import path from "node:path";

const HOOKS_DIR = "scripts/githooks";

const git = (...args) => {
  const result = spawnSync("git", args, { encoding: "utf8" });
  return result.error || result.status !== 0 ? undefined : result.stdout.trim();
};

const notice = () => {
  if (process.env.CI) return undefined;
  const root = git("rev-parse", "--show-toplevel");
  // Not a checkout (an extracted archive), or git is not installed: nothing to enable.
  if (root === undefined) return undefined;
  const configured = git("config", "--get", "core.hooksPath");
  if (configured !== undefined && path.resolve(root, configured) === path.resolve(root, HOOKS_DIR)) {
    return undefined;
  }
  return (
    "specproof: the git hooks that check commits and pushes for private names are not enabled in this clone.\n" +
    `  Enable them with: git config core.hooksPath ${HOOKS_DIR}\n` +
    '  See "Check what you publish" in CONTRIBUTING.md.'
  );
};

try {
  const message = notice();
  if (message !== undefined) console.error(message);
} catch {
  // A notice must not stop `npm install`.
}
