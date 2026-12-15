<div align="center">

# specproof

[![CI](https://github.com/Pound79/specproof/actions/workflows/ci.yml/badge.svg)](https://github.com/Pound79/specproof/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE) [![npm](https://img.shields.io/npm/v/@pound79/specproof-traceability.svg)](https://www.npmjs.com/package/@pound79/specproof-traceability) ![Node](https://img.shields.io/badge/node-%3E%3D24-brightgreen)

**AI-written tests tend to become copies of AI-written code.
specproof keeps them honest.**

English | [日本語](./README_ja.md) · [Documentation](docs/README.md)

</div>

When the same AI agent writes your implementation *and* your E2E tests, the
tests stop being independent evidence. They become a mirror of whatever the
code happens to do: bugs ship green, and coverage quietly shrinks to the happy
path. Regenerate the tests after every change and you have a tautology — a
spec that can never disagree with the code.

specproof breaks that loop with a separation of powers:

- **Generation is AI.** Skills draft Gherkin features from your spec (or from
  existing code — once, and only once), implement step definitions, and sync
  features after changes.
- **Detection is deterministic.** A traceability engine links every spec
  section ↔ implementation file ↔ feature file with SHA-256 hashes and flags
  drift on every PR in seconds. No AI involved — the same input always gives
  the same verdict.
- **Judgment is human.** Reviewing drafts, deciding which side is
  authoritative when spec and implementation disagree, and blessing the new
  baseline stay with you.

**The AI proposes. SHA-256 detects. You decide.**

## Get started in 30 seconds

**Claude Code:**
```text
/plugin marketplace add Pound79/specproof
/plugin install specproof@specproof
/specproof
```

**Codex:**
```text
npx @pound79/specproof setup-agent codex
# then ask the agent: "run the specproof skill"
```

No config file to write, no scaffold to run, no flags to remember.

## What `/specproof` does for you

```
/specproof
  |
  |-- 1. Detect    your framework (Playwright / Flutter / KMP) and mode
  |                (brownfield: existing app / greenfield: new app)
  |
  |-- 2. Scaffold  e2e package, page objects, step stubs, config
  |
  |-- 3. Tailor    specproof.config.yaml to your repo layout
  |
  |-- 4. Drive     the BDD flow (one of the paths below)
  |      |
  |      |-- Brownfield: read impl -> draft .feature -> human review -> implement
  |      |-- Greenfield:  write spec -> author .feature -> implement -> green
  |      |
  |      '-- (stops at every human gate with a handoff report)
  |
  |-- 5. Track     spec <-> impl <-> feature drift with SHA-256 hashes
  |
  '-- 6. Guard     scaffold a PR drift-check workflow (.github/workflows/)
                   so spec/impl/feature drift fails CI before it merges;
                   it comments drift and warnings on same-repository PRs
                   (pull-requests: write, comment job only)
```

Every decision that matters is yours. The AI proposes; you approve.

## Where specproof fits

- **AI-agent-driven development.** The blessed `.feature` file is the contract
  your agent has to satisfy — written before the implementation, protected
  from regeneration by a draft-marker firewall, and enforced by anti-gaming
  review guards. Point your agent at it and let CI prove the result.
- **Legacy replacement and rewrites.** Bootstrap once to capture the current
  system's observable behavior as characterization tests. The features are
  implementation-independent, so the same suite must stay green on the new
  stack — before, during, and after the migration.
- **Contract and acceptance work.** `traceability.yaml` is machine-checkable
  evidence of spec coverage; `@out-of-scope` with its required reason comment
  documents what is intentionally excluded from acceptance, and `@human` marks
  what a person checks; the scenario census (`specproof-stats --strict`)
  is a done gate you can put in an acceptance checklist.

## What specproof does not do

specproof covers where expected values come from and how divergence is
detected. It has no machinery of its own for running tests.

- **It has no test runner.** The adapter's runner executes the scenarios: on
  the web that is Playwright Test, with playwright-bdd converting features
  into tests, and elsewhere flutter_gherkin or Cucumber Android. Locators,
  waits, parallelism and reports belong to the runner. The skills call the
  runner through the configured commands and report its result unchanged.
  Support for another runner comes from
  [adding an adapter](docs/adapter-contract_en.md#6-adding-an-adapter).
- **It does not certify GREEN.** `specproof-check` and `specproof-stats` are
  static checks. Whether a scenario actually passed comes from the runner's
  results.
- **It does not let AI judgment set pass or fail.** For automated scenarios,
  step assertions and the runner decide the result. For `@human` scenarios, a
  person's recorded check decides it. AI drafts features, steps and
  implementation, diagnoses failures and points out implementations tailored
  to the tests, but that judgment never stands in for the result. SHA-256
  detects divergence, and a person decides which side is authoritative when
  spec and implementation disagree.
- **It does not make a failing scenario pass by changing what it expects.**
  Expected values in a feature come from the spec and are not rewritten to
  match the implementation. When the expected behavior is missing, the product
  changes. On the test side, the skills fix only step mistakes (a wrong
  locator, a missing wait): they do not weaken assertions, and nothing repairs
  tests at run time (self-healing). When an implementation change alters
  observable behavior, the question of which side is authoritative goes back
  to a person.

## Two ways to work

| Mode | You have | Entry skill | What happens |
|------|----------|-------------|-------------|
| **Brownfield** | An existing app with no (or thin) E2E coverage | `/specproof` | Reads your code, drafts `.feature` files for observable behavior, you review and bless, then it implements steps to make them green. |
| **Greenfield** | A new app or a spec-first workflow | `/specproof` | You write a spec heading, it authors a `.feature`, then implements production + test code to make it green. |

## Supported frameworks

| Framework | Adapter | Runner |
|-----------|---------|--------|
| **Web** (React, Vue, Next, Svelte, ...) | `playwright` | [playwright-bdd](https://github.com/vitalets/playwright-bdd) |
| **Flutter** | `flutter` | [flutter_gherkin](https://github.com/nickmeinhold/flutter_gherkin) |
| **Kotlin Multiplatform (Android target)** | `kmp` | Cucumber Android |

Starting a new KMP app? Follow the [CLI setup instructions](cli/README.md#kmp) to generate a shared Kotlin module and an Android app with a device test. If you already run Cucumber Android, point specproof at your existing features and production sources using the [KMP configuration example](docs/adapter-contract_en.md#kmp).

specproof's methodology is BDD (Gherkin) under the hood — features are
black-box, observable-behavior specs that double as the LLM's I/O schema.

## Individual skills

`/specproof` is the single entry-point that orchestrates everything. Under the
hood it drives these skills, each of which can also be invoked standalone:

| Skill | Direction | Use when |
|-------|-----------|----------|
| `/specproof-setup` | detect + scaffold | You want to (re-)scaffold `specproof.config.yaml` and templates for a detected framework (normally driven by `/specproof`) |
| `/specproof-bootstrap` | impl -> feature draft | You want to generate `.feature` drafts from existing code |
| `/specproof-new-feature` | spec -> feature | You have a new spec section and want a RED `.feature` |
| `/specproof-implement` | feature -> impl | You have a blessed RED `.feature` and want production code (plus pending steps) that makes it GREEN |
| `/specproof-sync` | drift -> feature | Spec or impl changed; reconcile `.feature` against the spec (impl behavior changes stop for your decision) |

## Drift detection (AI-free CLI)

Spec, implementation, or feature files changed? The traceability engine detects
it deterministically with SHA-256 hashes -- no AI involved:

```bash
npx -y -p @pound79/specproof-traceability specproof-check   # detect drift
npx -y -p @pound79/specproof-traceability specproof-list    # registered domains + untracked pages
npx -y -p @pound79/specproof-traceability specproof-stats   # scenario census
```

After reviewing a changed link, run `npx -y -p @pound79/specproof-traceability specproof-update --link-id <id> --dry-run` to inspect its hashes. Remove `--dry-run` to record the reviewed baseline.

Install it as a dev dependency for shorter commands:

```bash
npm i -D @pound79/specproof-traceability
npx specproof-check --json
```

## CLI scaffold (without the agent skills)

If you're not using an AI coding agent, scaffold directly:

```bash
npx @pound79/specproof init --adapter playwright
```

The CLI prints next steps on completion. Edit `specproof.config.yaml` at your
repo root to match your project layout.

## How it works (architecture)

specproof separates concerns into three layers:

1. **Methodology (agent skills)** -- the `specproof-*` skills that drive the
   BDD flow. Framework-agnostic; all framework-specific values come from
   `specproof.config.yaml`.
2. **Traceability engine** --
   [`@pound79/specproof-traceability`](https://www.npmjs.com/package/@pound79/specproof-traceability):
   a minimal-dependency Node CLI that detects spec / impl / feature drift via
   SHA-256 hashes.
3. **Scaffold templates** -- per-framework starter packages
   (`templates/playwright/`, `templates/flutter/`, `templates/kmp/`), unpacked by `specproof init`.

## Key concepts

| Term | Meaning |
|------|---------|
| **Spec** | An authoritative heading section (levels 1–6 via `headingLevel`, default 2) in an in-repo markdown file. |
| **Feature** | A black-box Gherkin `.feature` describing *observable* behavior only. |
| **Drift** | A deterministic SHA-256 diff between the blessed baseline and the current state. |
| **Bless** | Marking the current spec/impl/feature state as the known-good baseline. |
| **Draft marker** | `# specproof: draft` in a `.feature` -- means "not yet human-reviewed". Implementation is blocked until you remove it. The legacy `# bdd-kit: draft` marker is still detected for backward compatibility. |

See the [glossary](./CONTEXT_en.md) for definitions.

## Prerequisites

- An AI coding agent that supports the [SKILL.md](https://github.com/openai/skills)
  standard: [Claude Code](https://www.anthropic.com/claude-code),
  [Codex](https://openai.com/index/introducing-codex/), or others.
- Node.js **>= 24** (see `.nvmrc`).
- Specs live under in-repo Markdown headings (default level 2). External tools (Notion,
  Confluence) are not supported for drift tracking.

## Contributing & license

- Contributions welcome -- see [CONTRIBUTING.md](./CONTRIBUTING.md) and
  [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- Security policy: [SECURITY.md](./SECURITY.md).
- Licensed under the [MIT License](./LICENSE).
