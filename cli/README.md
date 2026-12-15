# @pound79/specproof

[![npm](https://img.shields.io/npm/v/@pound79/specproof.svg)](https://www.npmjs.com/package/@pound79/specproof) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Scaffolder CLI for [**specproof**](https://github.com/Pound79/specproof): drops a
config-driven BDD behavior-test scaffold into your repository, wired to a single
`specproof.config.yaml`.

English | [日本語](https://github.com/Pound79/specproof/blob/main/cli/README_ja.md)

## Usage

> **Recommended**: if you use an AI coding agent
> ([Claude Code](https://www.anthropic.com/claude-code),
> [Codex](https://openai.com/index/introducing-codex/), etc.),
> install the [specproof skills](https://github.com/Pound79/specproof) and run
> `/specproof` — it calls this CLI internally and drives the full BDD flow for you.

No install required — run it with `npx`:

```bash
# Scaffold a Playwright (web) e2e package
npx @pound79/specproof init --adapter playwright

# Scaffold a Flutter (flutter_gherkin) package
npx @pound79/specproof init --adapter flutter

# Let the CLI detect the framework and pick an adapter
npx @pound79/specproof init --adapter auto

# Detect the framework without writing anything (read-only)
npx @pound79/specproof detect --json
```

Requires Node.js **>= 24**.

Quote paths containing spaces or quotes in your shell, for example `--dir 'e2e tests'`. The CLI quotes generated YAML and shell commands and rejects control characters before writing.

Both `init` and `setup-agent` reject destination symlinks, including with `--force`. When overwriting, they reject multiply hard-linked files regardless of where the other links reside. Concurrent path replacement by another process is outside this guarantee. On a write failure, `init` removes the files it created and restores the contents and permissions of overwritten files. It removes only newly created empty directories, rechecks paths before rollback, and reports any file replaced by another process that it could not restore.

An existing `.gitignore` is preserved unless you use `--force`. The CLI warns on stderr about missing template exclusions for credentials and test output. All three templates check `.env`, `.env.*` and `.npmrc`. Playwright also checks `playwright/.auth`, `test-results` and `playwright-report`. KMP also checks `*.jks`, `*.keystore` and `local.properties`. Comparison ignores trailing spaces and an initial slash. A later negation cancels an earlier exclusion. A trailing slash matches a directory entry, but `.env/` does not exclude a file. Equivalent globs and parent ignore files may already protect the path, so check before adding a rule. If the existing file is unreadable, is not regular or exceeds 1 MiB, initialization continues and reports all required exclusions as missing.

## KMP

For a new Kotlin Multiplatform project, choose `kmp` explicitly. An empty repository has no Gradle metadata for `auto` to detect. Check which adapters your npm CLI offers with `npx @pound79/specproof init --help`. If it lists `kmp`, run `npx @pound79/specproof init --adapter kmp` from your project root.

To use a checkout containing the KMP scaffold before it reaches npm, start in the specproof checkout with Node.js 24 or later:

```sh
SPECPROOF_ROOT="$(pwd -P)"
npm ci
npm run build
mkdir ../my-kmp-app
cd ../my-kmp-app
node "$SPECPROOF_ROOT/cli/dist/index.js" init --adapter kmp
```

This writes `specproof.config.yaml` at the project root and an independent Gradle build in `kmp-e2e/` (`--dir` changes that directory). Follow the generated `kmp-e2e/README_en.md` to prepare the JDK, Android SDK and a connected device or emulator. From the generated directory run:

```sh
cd kmp-e2e
sh gradlew :androidApp:connectedDebugAndroidTest
```

For a source checkout, run static checks from the project root with `node "$SPECPROOF_ROOT/packages/traceability/dist/cli-check.js" --json` and `node "$SPECPROOF_ROOT/packages/traceability/dist/cli-stats.js" --json`. The generated traceability commands resolve their pinned engine from npm. The local commands exercise the engine from the same revision as the scaffold. If you scaffolded before publication, update the pins in both `specproof.config.yaml` and `.github/workflows/specproof-drift-check.yml` to the KMP-capable version once it is published on npm.

In an existing project, `detect --json` checks Gradle build files at the root, in `kmp/` and in `kmp-e2e/`, including their `app/`, `shared/` and `composeApp/` modules. An applied Kotlin Multiplatform plugin or its matching alias in the standard version catalog qualifies. Select `--adapter kmp` explicitly for other layouts. When several frameworks match, choose the adapter for the target under test. An Android app that does not apply Kotlin Multiplatform has no adapter. When the Android application or library plugin is applied in the root or `app/` build file, `auto` does not read the root `build.gradle` as a web backend, and `init` asks for an explicit `--adapter`. Other module layouts are not recognized. On a normal rerun, `init` skips existing files, including a root `specproof.config.yaml` or `.yml`. When the kept config names a different adapter or `layout.e2eRoot` than the current run, `init` still succeeds and prints a warning on stderr. To track a suite you already run, configure its feature and source paths following the [existing-project example](https://github.com/Pound79/specproof/blob/main/docs/adapter-contract_en.md#kmp).

## Commands

| Command | Description |
|---|---|
| `init` | Scaffold a BDD test package into the repo. |
| `detect` | Detect the framework and suggest an adapter (read-only). |
| `setup-agent` | Install specproof skills for a specific AI coding agent. |

### `init` options

| Option | Description |
|---|---|
| `--adapter <playwright\|flutter\|kmp\|auto>` | Test framework adapter. **Required.** `auto` also accepts a lone medium-confidence match (e.g. a plain React app) — multiple or low-confidence-only candidates still require an explicit `--adapter`. |
| `--dir <e2e-dir>` | Target directory for the e2e package. It must stay inside the current directory (the repository root); a path outside it, or through a symlink, is rejected. When it differs from the template default, the hardcoded paths inside the scaffolded `specproof.config.yaml` are rewritten to match. |
| `--force` | Overwrite existing files instead of skipping them. CI workflow files under `.github/workflows/` are never overwritten this way — merge those by hand. |
| `--agent <claude\|codex>` | Tailor next-steps output to a specific agent. Omit for both. |

`init` also writes `.github/workflows/specproof-drift-check.yml`. On every pull request it runs `specproof-check --strict`. On pull requests from branches in the same repository it posts the result as a comment and edits that comment on later pushes (nothing is posted when there is no drift, no warning and no earlier comment), using the `pull-requests: write` permission given to its `comment` job only. Pull requests from forks get no comment. Delete the `comment` job if you do not want the comment; if `drift-check comment` is a required status check, remove it from the required checks first. See the [network destinations](https://github.com/Pound79/specproof/blob/main/docs/security-model_en.md#network-destinations).

### `detect` options

| Option | Description |
|---|---|
| `--json` | Output the detection result as JSON. |

### `setup-agent` usage

```bash
# Install skills for Codex (creates .agents/skills/)
npx @pound79/specproof setup-agent codex

# Show Claude Code install instructions
npx @pound79/specproof setup-agent claude

# Overwrite existing skill files
npx @pound79/specproof setup-agent codex --force
```

## Documentation

See the [specproof repository](https://github.com/Pound79/specproof) for the
methodology, the agent skills, and the traceability engine
([`@pound79/specproof-traceability`](https://www.npmjs.com/package/@pound79/specproof-traceability)).

## License

[MIT](./LICENSE) © Pound79
