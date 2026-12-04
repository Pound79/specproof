import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectSnapshot, detectAdapter, selectAdapterCandidate } from "./detect.js";
import {
  assertNotHardLinked,
  assertSafeRepositoryWrite,
  walkRegularFilesWithoutSymlinks,
} from "./path-security.js";
import {
  assertScaffoldDirectory,
  rewriteScaffoldConfig,
  rewriteScaffoldManifest,
  shellCdCommand,
} from "./scaffold-config.js";
import { printable } from "./display-text.js";
import { missingSensitiveEntries } from "./gitignore-gap.js";
import { readSmallTextFile } from "./bounded-read.js";
import { ScaffoldJournal } from "./scaffold-journal.js";
import { keptConfigWarning } from "./kept-config.js";

export type AgentType = "claude" | "codex" | "all";

export interface InitOptions {
  adapter?: string;
  dir?: string;
  force?: boolean;
  agent?: AgentType;
}

const SUPPORTED = ["playwright", "flutter", "kmp", "auto"];

// 既存の .gitignore を比べるために読む上限。これを超えるものは読まない。
const GITIGNORE_MAX_BYTES = 1024 * 1024;

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Pick the templates root between the bundled copy and the monorepo
 * checkout source, preferring the monorepo source whenever both exist.
 *
 * `bundled` (<pkg>/templates) is a build artifact: cli/package.json's
 * `prepack` script copies the monorepo `templates/` there before `npm
 * pack` and `postpack` removes it afterward, purely so the tarball has a
 * self-contained copy. If a pack run is interrupted, that copy can be left
 * behind stale on disk. In a real published/installed package, `monorepo`
 * resolves to a path like `node_modules/@pound79/templates`, and no such
 * package exists in that scope — so both candidates existing at once can
 * only happen in a monorepo checkout with a stale `prepack` leftover, and
 * in that case the monorepo source is always the authoritative, current one.
 */
export const pickTemplatesRoot = (bundled: string, monorepo: string): string | undefined => {
  if (existsSync(monorepo)) return monorepo;
  if (existsSync(bundled)) return bundled;
  return undefined;
};

/**
 * Locate the templates root. Two layouts are supported:
 *   1. bundled inside the published package: <pkg>/templates  (cli/dist -> cli/templates)
 *   2. monorepo / git checkout:              <kitRoot>/templates  (cli/dist -> ../../templates)
 */
const resolveTemplatesRoot = (): string => {
  const bundled = path.resolve(here, "../templates");
  const monorepo = path.resolve(here, "../../templates");
  const found = pickTemplatesRoot(bundled, monorepo);
  if (!found) {
    throw new Error(
      `Could not locate the templates directory (looked in: ${bundled}, ${monorepo}).`,
    );
  }
  return found;
};

/** Recursively list files under dir, returned as paths relative to base. */
// Local build leftovers that can appear inside a template checkout (they are
// gitignored, so they exist only in working trees where someone ran the
// template locally). Copying them into a consumer scaffold — or into the
// published tarball via cli's prepack — would ship stale generated state.
const SCAFFOLD_EXCLUDED_DIRS = new Set([
  ".dart_tool",
  "node_modules",
  ".git",
  ".auth",
  "test-results",
  "playwright-report",
  ".features-gen",
  ".features-gen-smoke",
  "build",
  "coverage",
  ".gradle",
  ".kotlin",
  ".idea",
]);
const SCAFFOLD_EXCLUDED_FILES = new Set([
  ".flutter-plugins",
  ".flutter-plugins-dependencies",
  "pubspec.lock",
  "local.properties",
]);

export const isScaffoldExcluded = (name: string, isDirectory: boolean): boolean =>
  name === ".env" ||
  name.startsWith(".env.") ||
  name === ".npmrc" ||
  name.endsWith(".keystore") ||
  name.endsWith(".jks") ||
  (isDirectory ? SCAFFOLD_EXCLUDED_DIRS.has(name) : SCAFFOLD_EXCLUDED_FILES.has(name));

const resolveTargetDir = (repoRoot: string, dir: string): string => {
  assertScaffoldDirectory(dir);
  const resolved = path.resolve(repoRoot, dir);
  const relative = path.relative(repoRoot, resolved);
  if (
    relative === "" ||
    (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  ) {
    assertSafeRepositoryWrite(repoRoot, resolved);
    return resolved;
  }
  throw new Error(`--dir must stay within the current repo: ${dir}`);
};

export async function resolveAutoAdapter(
  repoRoot: string,
): Promise<{ adapter: string; dir: string }> {
  const result = detectAdapter(await collectSnapshot(repoRoot));
  const picked = selectAdapterCandidate(result);
  if (picked) {
    console.log(
      `Auto-detected adapter: ${picked.adapter} (${picked.confidence} confidence — signals: ${printable(picked.signals.join(", "))}). Re-run with --adapter to override.`,
    );
    return { adapter: picked.adapter, dir: picked.dir };
  }
  if (result.candidates.length === 0) {
    const found = (result.unsupported ?? [])
      .map((item) => `Found: ${printable(item)} (no adapter covers it yet).\n`)
      .join("");
    throw new Error(
      "Could not detect a supported framework from the repository files.\n" +
        found +
        "Specify an adapter explicitly: specproof init --adapter <playwright|flutter|kmp>",
    );
  }
  const summary = result.candidates
    .map(
      (candidate) =>
        `  - ${candidate.adapter} (${candidate.confidence}): ${candidate.signals.join(", ")}`,
    )
    .join("\n");
  throw new Error(
    `Ambiguous detection — multiple or low-confidence candidates found:\n${summary}\n\n` +
      "Specify an adapter explicitly: specproof init --adapter <playwright|flutter|kmp>",
  );
}

const CLAUDE_NEXT_STEPS = `
Next steps (recommended) — let the Claude Code plugin drive the flow:
  1. /plugin marketplace add Pound79/specproof
  2. /plugin install specproof@specproof
  3. Run /specproof — it detects your framework + mode and walks you through
     editing specproof.config.yaml, reviewing the scaffold, and the BDD flow.`;

const CODEX_NEXT_STEPS = `
Next steps (recommended) — let the Codex skills drive the flow:
  1. npx @pound79/specproof setup-agent codex
  2. Ask the agent: "run the specproof skill"`;

export const buildNextSteps = (agent: AgentType): string => {
  if (agent === "claude") return CLAUDE_NEXT_STEPS;
  if (agent === "codex") return CODEX_NEXT_STEPS;
  return `${CLAUDE_NEXT_STEPS}

  — or, if you use Codex —
${CODEX_NEXT_STEPS}`;
};

/** Literal e2e-package path baked into each template's specproof.config.yaml. */
const templateDefaultDir = (adapter: string): string =>
  adapter === "kmp" ? "kmp-e2e" : adapter === "flutter" ? "bdd_tests" : "packages/e2e";

export interface ScaffoldResult {
  configName: string;
  written: string[];
  skipped: string[];
  skippedWorkflows: string[];
  layoutRewritten: boolean;
  /** 残した既存の .gitignore に、雛形の機密の除外が足りないとき（file はリポジトリ相対）。 */
  gitignoreGap?: { file: string; missing: string[] };
}

// 読み込み側と同じ優先順で既存設定を選ぶ。壊れた symlink も書き込み境界で拒否する。
const scaffoldConfigName = (root: string): string => {
  for (const name of ["specproof.config.yaml", "specproof.config.yml"]) {
    const file = path.join(root, name);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) continue;
    assertSafeRepositoryWrite(root, file);
    if (!stat.isFile()) throw new Error(`${name} must be a regular file`);
    return name;
  }
  return "specproof.config.yaml";
};

// Dotfiles are restored to their real names on scaffold.
const DOTFILE_RESTORE: Record<string, string> = {
  gitignore: ".gitignore",
  "env.example": ".env.example",
  "biome.template.json": "biome.json",
};

/**
 * Copy a template tree into the target repo, applying the same path
 * mappings `specproof init` has always used (gitignore -> .gitignore,
 * env.example -> .env.example, specproof.config.yaml -> repo root) plus:
 *   - specproof.config.yaml's hardcoded layout paths are rewritten to match
 *     `e2eDir` when it differs from the template's default (H4).
 *   - files under `github-workflows/` land in `<repoRoot>/.github/workflows/`
 *     instead of the e2e package, and are never overwritten (even with
 *     --force) so a consumer's own CI edits are never clobbered.
 */
export function scaffoldTemplate(params: {
  tplDir: string;
  repoRoot: string;
  e2eDir: string;
  templateDefaultDir: string;
  force: boolean;
}): ScaffoldResult {
  const { tplDir, repoRoot, e2eDir, templateDefaultDir, force } = params;
  assertScaffoldDirectory(e2eDir);
  // リポジトリ直下は空文字ではなく「.」で表し、絶対パス化を防ぐ。
  const e2eRelPosix = path.relative(repoRoot, e2eDir).split(path.sep).join("/") || ".";

  const written: string[] = [];
  const skipped: string[] = [];
  const skippedWorkflows: string[] = [];
  let layoutRewritten = false;
  let gitignoreGap: ScaffoldResult["gitignoreGap"];
  const configName = scaffoldConfigName(repoRoot);
  const journal = new ScaffoldJournal(repoRoot);

  try {
    for (const rel of walkRegularFilesWithoutSymlinks(tplDir, isScaffoldExcluded)) {
      // Templates ship these dotfiles WITHOUT the leading dot, restored on copy:
      //   - "gitignore":   npm strips a file literally named ".gitignore" from
      //                    the published tarball.
      //   - "env.example": ".env.example" matches `**/.env.*` deny rules in many
      //                    secret scanners / sandboxes (and CI), which blocks it
      //                    from being read, staged, or packed. Shipping it dotless
      //                    keeps it committable and packable everywhere; the
      //                    consumer still gets ".env.example".
      const base = path.basename(rel);
      const restoredDotfile = DOTFILE_RESTORE[base];
      const mappedRel = restoredDotfile ? path.join(path.dirname(rel), restoredDotfile) : rel;

      const relParts = mappedRel.split(path.sep);
      const isWorkflow = relParts[0] === "github-workflows";
      const isConfig = mappedRel === "specproof.config.yaml";

      // specproof.config.yaml belongs at the repo root; github-workflows/* belongs
      // in .github/workflows/; everything else lands in the e2e package.
      const dest = isConfig
        ? path.join(repoRoot, configName)
        : isWorkflow
          ? path.join(repoRoot, ".github", "workflows", ...relParts.slice(1))
          : path.join(e2eDir, mappedRel);

      assertSafeRepositoryWrite(repoRoot, dest);

      // Workflow files never overwrite an existing consumer CI file, even with
      // --force; everything else follows the usual --force semantics.
      if (existsSync(dest) && (isWorkflow || !force)) {
        (isWorkflow ? skippedWorkflows : skipped).push(path.relative(repoRoot, dest));
        if (base === "gitignore") {
          // 利用者の .gitignore は書き換えず、雛形の機密の除外で足りない行を知らせる。
          // 警告のための読み込みで init を止めない。読めない（通常のファイルでない・大きすぎる・
          // 権限が無い）ときは何も除外していないとみなす。
          let existing = "";
          try {
            existing = readSmallTextFile(dest, GITIGNORE_MAX_BYTES);
          } catch {
            existing = "";
          }
          const missing = missingSensitiveEntries(
            readFileSync(path.join(tplDir, rel), "utf8"),
            existing,
          );
          if (missing.length > 0) gitignoreGap = { file: path.relative(repoRoot, dest), missing };
        }
        continue;
      }

      assertNotHardLinked(dest);
      journal.recordCreatedDir(mkdirSync(path.dirname(dest), { recursive: true }));
      journal.recordBefore(dest);

      if (isConfig) {
        const raw = readFileSync(path.join(tplDir, rel), "utf-8");
        const content = rewriteScaffoldConfig(raw, templateDefaultDir, e2eRelPosix);
        if (e2eRelPosix !== templateDefaultDir && content !== raw) layoutRewritten = true;
        writeFileSync(dest, content);
      } else if (mappedRel === "traceability.yaml" && e2eRelPosix !== templateDefaultDir) {
        const raw = readFileSync(path.join(tplDir, rel), "utf8");
        writeFileSync(dest, rewriteScaffoldManifest(raw, templateDefaultDir, e2eRelPosix));
      } else if (base === "biome.template.json") {
        const raw = readFileSync(path.join(tplDir, rel), "utf8");
        let content = raw;
        let parent = path.resolve(e2eDir);
        const root = path.resolve(repoRoot);
        while (parent !== root && path.dirname(parent) !== parent) {
          parent = path.dirname(parent);
          if (
            existsSync(path.join(parent, "biome.json")) ||
            existsSync(path.join(parent, "biome.jsonc"))
          ) {
            // 固定テンプレートに root がないことを確かめ、既存の書式を保つ。
            const config = JSON.parse(raw);
            if (Object.hasOwn(config, "root") || !raw.startsWith("{\n")) {
              throw new Error("Biome template must start with an object and omit root");
            }
            content = raw.replace("{\n", '{\n  "root": false,\n');
            break;
          }
        }
        writeFileSync(dest, content);
      } else {
        copyFileSync(path.join(tplDir, rel), dest);
      }

      journal.recordWritten(dest);
      written.push(path.relative(repoRoot, dest));
    }
  } catch (error) {
    // 半端な足場を残さない。この実行の書き込みを取り消してから知らせる。
    const { undone, failed } = journal.rollback();
    const reason = (error instanceof Error ? error.message : String(error)).replace(/\.$/, "");
    const notRestored =
      failed.length === 0
        ? ""
        : ` Could not restore: ${failed.map((file) => path.relative(repoRoot, file)).join(", ")}.`;
    throw new Error(
      `specproof init failed and rolled back ${undone} file(s) it had written: ${reason}.${notRestored}`,
      { cause: error },
    );
  }

  return { configName, written, skipped, skippedWorkflows, layoutRewritten, gitignoreGap };
}

export async function runInit(opts: InitOptions): Promise<void> {
  let { adapter } = opts;
  if (!adapter) {
    throw new Error("--adapter is required (playwright | flutter | kmp | auto)");
  }
  if (!SUPPORTED.includes(adapter)) {
    throw new Error(`Unknown adapter "${adapter}". Supported: ${SUPPORTED.join(", ")}`);
  }

  const repoRoot = process.cwd();
  let autoDir: string | undefined;
  if (adapter === "auto") {
    const resolved = await resolveAutoAdapter(repoRoot);
    adapter = resolved.adapter;
    autoDir = resolved.dir;
  }

  const tplDir = path.join(resolveTemplatesRoot(), adapter);
  if (!existsSync(tplDir)) {
    throw new Error(`No template found for adapter "${adapter}" at ${tplDir}`);
  }

  const fallbackDir = autoDir ?? templateDefaultDir(adapter);
  const e2eDir = resolveTargetDir(repoRoot, opts.dir ?? fallbackDir);
  const force = opts.force ?? false;

  const { configName, written, skipped, skippedWorkflows, layoutRewritten, gitignoreGap } =
    scaffoldTemplate({
      tplDir,
      repoRoot,
      e2eDir,
      templateDefaultDir: templateDefaultDir(adapter),
      force,
    });

  const e2eRelative = path.relative(repoRoot, e2eDir) || ".";
  // 表示には printable を通した値を、cd のコマンドには元のパスを使う（shellCdCommand が安全な形にする）。
  const e2eLabel = printable(e2eRelative);
  console.log(`specproof init (${adapter}) — scaffolded into ${e2eLabel}`);
  for (const w of written) console.log(`  + ${w}`);
  if (layoutRewritten) {
    console.log(`layout paths rewritten for ${e2eLabel}`);
  }
  if (skipped.length > 0) {
    console.log(`\nSkipped ${skipped.length} existing file(s) (use --force to overwrite):`);
    for (const s of skipped) console.log(`  = ${s}`);
  }
  if (skippedWorkflows.length > 0) {
    console.log(
      `\nSkipped ${skippedWorkflows.length} existing CI workflow file(s) ` +
        "(never overwritten, even with --force — merge manually):",
    );
    for (const s of skippedWorkflows) console.log(`  = ${s}`);
  }
  if (gitignoreGap) {
    console.warn(
      `\nWarning: ${printable(gitignoreGap.file)} was left unchanged and lacks these ` +
        "exclusions for secrets and test artifacts from the template:\n" +
        gitignoreGap.missing.map((entry) => `  - ${printable(entry)}\n`).join("") +
        "Add them by hand. Lines are compared as written (ignoring a leading / and trailing spaces), " +
        "so an equivalent pattern (e.g. .env*) or a parent .gitignore that already covers " +
        "an entry is not recognized.",
    );
  }
  if (skipped.includes(configName)) {
    const warning = keptConfigWarning(repoRoot, configName, {
      adapter,
      e2eRoot: e2eRelative.split(path.sep).join("/"),
    });
    if (warning !== undefined) console.warn(`\n${warning}`);
  }
  const agentType = opts.agent ?? "all";
  const nextSteps = buildNextSteps(agentType);
  console.log(nextSteps);

  const manualSteps =
    adapter === "kmp"
      ? `  a. Edit ${configName} at the repo root.
  b. Start an Android emulator or connect an Android device (see the project's README.md).
  c. ${shellCdCommand(e2eRelative)} && sh gradlew :androidApp:connectedDebugAndroidTest`
      : adapter === "flutter"
        ? `  a. Edit ${configName} at the repo root.
  b. ${shellCdCommand(e2eRelative)} && flutter create --platforms=macos --project-name bdd_tests .
  c. flutter pub get && dart run build_runner build --delete-conflicting-outputs
  d. flutter test integration_test/gherkin_suite_test.dart -d macos

  See ${e2eLabel}/README.md for the verified Japanese-Gherkin recipe and gotchas.`
        : `  a. Edit ${configName} at the repo root.
  b. ${shellCdCommand(e2eRelative)} && npm install && npm run install:browsers
  c. Copy .env.example to .env and fill in credentials.
  d. npm run test:smoke`;
  console.log(`
Prefer to set things up by hand? Manual steps:
${manualSteps}`);
}
