#!/usr/bin/env node
import { runInit } from "./init.js";
import type { AgentType } from "./init.js";
import { runDetect } from "./cli-detect.js";
import { printableLines } from "./display-text.js";
import { runSetupAgent } from "./setup-agent.js";
import { parseFlags, wantsHelp } from "./flags.js";

const argv = process.argv.slice(2);
const command = argv[0];
const SUBCOMMANDS: readonly string[] = ["init", "detect", "setup-agent"];

const VALID_AGENT_FLAGS = ["claude", "codex"] as const;

const usage = `specproof — BDD behavior-test kit scaffolder

Usage:
  specproof init --adapter <playwright|flutter|kmp|auto> [--dir <e2e-dir>] [--force] [--agent <claude|codex>]
  specproof detect [--json]
  specproof setup-agent <codex|claude> [--force]

Commands:
  init          Scaffold a BDD test package into the repo.
  detect        Detect the framework and suggest an adapter (read-only).
  setup-agent   Install specproof skills for a specific AI coding agent.

Options (init):
  --adapter   Test framework adapter (playwright | flutter | kmp | auto). Required.
  --dir       Target directory for the e2e package.
  --force     Overwrite existing files instead of skipping them.
  --agent     Tailor next-steps to an agent (claude | codex). Omit for both.

Options (detect):
  --json      Output detection result as JSON.

Options (setup-agent):
  --force     Overwrite existing skill files.

  -h, --help  Show this help.
`;

const parseAgentType = (value: string | boolean | undefined): AgentType | undefined => {
  if (value === undefined) return undefined;
  if (value === true) {
    throw new Error(`--agent requires a value. Supported: ${VALID_AGENT_FLAGS.join(", ")}`);
  }
  if (VALID_AGENT_FLAGS.includes(value as (typeof VALID_AGENT_FLAGS)[number])) {
    return value as AgentType;
  }
  throw new Error(`Unknown --agent value "${value}". Supported: ${VALID_AGENT_FLAGS.join(", ")}`);
};

const main = async (): Promise<void> => {
  if (command === undefined || command === "--help" || command === "-h") {
    console.log(usage);
    return;
  }
  // 既知のサブコマンドでは、引数の検証や書き込みより先に help を優先する。
  if (SUBCOMMANDS.includes(command) && wantsHelp(argv.slice(1))) {
    console.log(usage);
    return;
  }
  if (command === "init") {
    const flags = parseFlags(argv.slice(1), command);
    await runInit({
      adapter: typeof flags.adapter === "string" ? flags.adapter : undefined,
      dir: typeof flags.dir === "string" ? flags.dir : undefined,
      force: flags.force === true,
      agent: parseAgentType(flags.agent),
    });
    return;
  }
  if (command === "detect") {
    const flags = parseFlags(argv.slice(1), command);
    await runDetect({ json: flags.json === true });
    return;
  }
  if (command === "setup-agent") {
    const agentArg = argv[1];
    const flags = parseFlags(argv.slice(2), command);
    runSetupAgent({
      agent: agentArg,
      force: flags.force === true,
    });
    return;
  }
  console.error(`Unknown command: ${command}\n\n${usage}`);
  process.exitCode = 1;
};

main().catch((error: unknown) => {
  // エラー文には --dir の値や利用者のリポジトリのパスが入る。端末の表示を偽装させない。
  console.error(
    "specproof failed:",
    printableLines(error instanceof Error ? error.message : String(error)),
  );
  process.exitCode = 1;
});
