import path from "node:path";
import { parse } from "yaml";
import { readSmallTextFile } from "./bounded-read.js";
import { printable } from "./display-text.js";

// 設定は PR の作者が書ける。照合のための読み込みで大きなファイルを抱えない。
const MAX_CONFIG_BYTES = 1024 * 1024;

const show = (value: unknown): string =>
  typeof value === "string" ? printable(value) : "(not set)";

const samePath = (a: unknown, b: string): boolean =>
  typeof a === "string" && path.posix.join(a, ".") === path.posix.join(b, ".");

/**
 * init が既存の設定を上書きせずに残したとき、今回の指定（adapter と足場の場所）と食い違う点を
 * 警告文にする。食い違いが無ければ undefined。設定は書き換えない。読めないときは、照合できな
 * かったことを知らせる（警告のための読み込みで init を止めない）。
 */
export const keptConfigWarning = (
  repoRoot: string,
  configName: string,
  expected: { adapter: string; e2eRoot: string },
): string | undefined => {
  const head = `Warning: ${printable(configName)} was kept (use --force to overwrite)`;
  let config: unknown;
  try {
    config = parse(readSmallTextFile(path.join(repoRoot, configName), MAX_CONFIG_BYTES));
  } catch {
    return `${head}, and it could not be read as YAML, so it was not compared with this run. Check that it matches the scaffold.`;
  }
  const record = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const { adapter, layout } = record(config);
  const { e2eRoot } = record(layout);
  const differences = [
    ...(adapter === expected.adapter
      ? []
      : [`adapter: ${show(adapter)} (this run: ${printable(expected.adapter)})`]),
    ...(samePath(e2eRoot, expected.e2eRoot)
      ? []
      : [`layout.e2eRoot: ${show(e2eRoot)} (this run: ${printable(expected.e2eRoot)})`]),
  ];
  if (differences.length === 0) return undefined;
  return (
    `${head}, but it does not match this run:\n` +
    differences.map((line) => `  - ${line}\n`).join("") +
    "The scaffold was written for this run, and the config still points at the earlier one. " +
    "Edit the config, or re-run with the adapter and --dir it names."
  );
};
