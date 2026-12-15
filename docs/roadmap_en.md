# Implementation status and open work

[日本語](roadmap.md) | English

S1 and S2 shipped in 0.3.0. Versions up to 0.2.2 do not include them. See the [contributor guide](../CONTRIBUTING.md) for development instructions and the [traceability README](../packages/traceability/README.md) for current CLI guarantees. Static counts alone cannot establish a successful test run.

## Static counts and condition IDs

| Work | Contract | Source |
|---|---|---|
| S1 (0.3.0) | Count phase (draft, pending, complete) separately from verification (machine, human). Count conditions and expanded Scenario Outline cases separately. | `packages/traceability/src/feature-scan.ts`, `stats.ts`, `cli-stats.ts` |
| S2 (0.3.0) | Validate and preserve optional string arrays in version 1 `links[].criteria`. | `packages/traceability/src/manifest.ts`, `update.ts` |

For S1, `@draft` sets the draft phase, `@red-contract` sets pending, and the default phase is complete. Verification is human with `@human` and machine otherwise. “Complete” describes the tags on a condition. Proving GREEN requires a run. Tests cover state-tag inheritance from Feature and Rule, invalid tag combinations, and agreement between JSON and text output.

The static done gate in `specproof-stats --strict` requires zero pending `@red-contract` conditions and zero conditions with disallowed `@fixme`, `@skip` or `@fail` tags. See [ADR 0009 (Japanese original)](adr/0009-retire-fixme-skip.md). If a registered feature file or the configured `featuresDir` is missing, some conditions may be uncounted. The report then sets `done` to false and `specproof-stats --strict` fails.

For S2, omitting `criteria` or supplying an empty array is valid. Invalid types, empty strings, control characters and duplicate entries within a link are rejected. A condition ID can appear in multiple links. Loading, updating and saving preserve unknown keys, including updates to all links, single-link updates and dry runs. IDs are opaque, nonempty strings. Consumer-specific formats such as AC or TC are validated by the consumer. The [manifest criteria reference](../packages/traceability/README.md#manifest-criteria) defines validation and writer behavior. Adding `criteria` preserved the existing hash and strict-mode contracts.

## Distribution

The [release guide](../RELEASING.md) describes how `scripts/release.sh` pushes the tag and the Release workflow publishes the packages. The script can release an unpublished candidate already at the requested version and checks all workspace and lockfile versions. Fixtures cover restoration after a declined publication prompt and rejection of a non-main branch, an existing tag or uncommitted changes.

## Accepted work awaiting implementation

[ADR 0008 (Japanese original)](adr/0008-flow-layer-separation.md) defines a `scenarios` ID registry, `@id` interpretation and ID validation warnings. These remain unimplemented and outside S1 and S2. A separate tool owns run results, confirmation of GREEN, time series and the progress UI.

## Open work and proposals

- Still unimplemented: tracking the oldest `@red-contract` date and review cadence, and supporting `--adapter-dir`.
- Still unconfirmed: completion of the planned trial on an external production Playwright suite.
- The [Flutter status](flutter-readiness_en.md) lists current execution entry points and remaining work. The bundled template and skills do not read proposed extension keys for Patrol native operations or flavors.

### Scaffolder improvements to evaluate

| Proposal | Current behavior and workaround | Acceptance criteria |
|---|---|---|
| Preview an existing project's setup | `detect` reports framework candidates. `init` reports the files it wrote or skipped after making changes. To preview a setup, run it in a disposable copy of the project. | A read-only preview lists every destination and whether `init` would create, overwrite or skip it, including the root config and CI workflow. Compare the preview with a real run for the default directory, a custom directory and a file conflict with `--force`. |
| Detect KMP modules with custom names | Detection checks known Gradle locations. In another module layout, select `--adapter kmp` explicitly. | Detect a KMP plugin in a custom module declared in `settings.gradle.kts` without executing Gradle. A fixture with only an Android module yields no KMP candidate, and a fixture with equally strong Web and KMP matches still requires an explicit choice. |
| Run the KMP device test in CI | The packaging test checks static links and case counts. Developers can follow the generated README to test device behavior. | For scaffold changes, generate the sample with the packed CLI, run it on an Android emulator, and require one passing result for the expected scenario. Fail when zero tests run. |

### Upgrade and step-audit improvements to evaluate

Candidates from the manual work of upgrading an installed repository. None is accepted yet.

| Proposal | Current behavior and workaround | Acceptance criteria |
|---|---|---|
| Detect wait patterns in step bodies | Item 8 of the `specproof-implement` self-review applies only to steps it writes. Existing steps are covered by the audit in step 7 of setup §7 (search, then read). The engine reads features, not step bodies. | From Playwright steps (TypeScript), list as "needs review": a fixed sleep, a value read once and compared with `expect(await …)`, a loop over `.all()` without waiting for the count, a value read once and compared with `.not.toContain`, and an absence right after an action in the same step with no positive assertion between them. Give no verdict and do not fail `--strict` by default. Check each pattern against fixtures that should and should not match (`expect(locator)` assertions, `.all()` after waiting for the count). Decide first whether reading step bodies belongs in the framework-neutral engine or in a separate lint. |
| Write what consumers need to do in each release | The CHANGELOG is bilingual, and changes that affect consumers sit among `### Changed` and other entries. Steps 2 and 7 of setup §7 pick them out. | Decide a per-release "what consumers need to do" section (new template README sections, settings worth adopting, how to check changes that may break). Add it to RELEASING and the `scripts/release.sh` checks, and have setup §7 read it. |
| Show the difference between the template and installed files | Step 6 of setup §7 runs `specproof init` of the target version into a scratch directory and compares. GitHub's compare view truncates when many files change. | Without writing, show the difference between the template of a given version and the installed files (README, `package.json`, workflows, config). Decide together whether it shares the output of "Preview an existing project's setup" above. |
| Warn when skills and the CLI versions differ | Step 5 of setup §7 tells the user to update the skills to the CLI version. A skill cannot reliably read its own version at run time (copies installed by `setup-agent` have no plugin manifest). | Decide how a skill learns its version (for example, `scripts/release.sh` writes it into the skills and `scripts/check-versions.mjs` checks it). Warn at the start of a skill when it differs from the consumer's pinned `@pound79/specproof-traceability` version. |
| Report newly added feature lint warnings | With `strictFeatureLint` off, warnings such as `step-order` do not fail CI, so new ones are easy to miss. | Report only the feature lint warnings added relative to the PR base, as CI annotations or a PR comment, regardless of `--strict`. Decide how to read the base features and how to handle PRs from forks. |

## Decision records and history

The [ADR index](adr/README.md) summarizes design decisions. The [history index](history/README.md) links earlier plans and validation notes. The [archived roadmap](history/2026-07-06-roadmap.md) and [archived improvement backlog](history/2026-07-06-improvement-backlog.md) record the completed Phase A and B items, audit identifiers and reasons. Historical Done labels and test counts describe the state at the time.

## Testing a consumer before publication

Registry-based `npx` cannot resolve an unpublished candidate at the intended version. During `npm test`, `scaffold-traceability.test.mjs` substitutes local tarballs of that version for the package specs and runs all four generated traceability commands. It exercises Playwright, Flutter and KMP at the repository root, at each adapter's default path and at a custom path. Registry availability requires a separately approved release. A fix PR does not publish packages.
