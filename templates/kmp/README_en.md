# KMP counter E2E test

[日本語](README.md) | English

Cucumber and Espresso press the Android app’s “増やす” (increment) button and check that the displayed count changes from 0 to 1. The counter in `shared/src/commonMain` targets Android and the JVM. [Counter specification](docs/counter.md)

## Build and run

1. Set `JAVA_HOME` to a JDK 21 installation. Install SDK Platform 37, Build-Tools 36.0.0 and Platform-Tools through the Android SDK Manager, then set `ANDROID_HOME` to the SDK directory.
2. Start a test emulator or connect a test device with USB debugging enabled. Use API 26 or later. Run `adb devices` and check that the intended device is listed as `device`. Connect only devices intended for testing.
3. Run the commands below from the directory containing this README. On Windows, replace `sh gradlew` with `.\gradlew.bat`. The first build downloads the pinned Gradle distribution and Maven dependencies.

```sh
sh gradlew :shared:jvmJar :androidApp:assembleDebug :androidApp:assembleDebugAndroidTest
sh gradlew :androidApp:connectedDebugAndroidTest
```

The second command installs the app and test APK and runs the full device suite. For a fast run, run `sh gradlew :androidApp:connectedDebugAndroidTest -PspecproofSmoke="/absolute/path/to/repository"` in the same directory, substituting the directory containing the generated configuration. This is the command configured as `commands.smoke`.

| Scenario tags | Full suite | Smoke |
|---|---|---|
| No tags or only `@red-contract` | Run | Run |
| `tags.slow` or `tags.generate` (defaults `@slow` and `@generate`) | Run | Exclude |
| Any of `@draft`, `@human`, `@out-of-scope` | Exclude | Exclude |

Exclusions take precedence when a scenario has multiple tags. Smoke reads the tag names from the repository configuration on each run. Each value must be a single non-state tag. Whitespace, parentheses, an additional `@` and backslashes are excluded. The starter targets local Android devices. The `projects` and `environments` entries are declarations for the skills. Check the expected scenario names and executed count (one in the starter) in the report under `androidApp/build/reports/androidTests/connected/`. A run with zero cases leaves the behavior unverified.

## Add a scenario and record its source

Write acceptance criteria in Japanese Gherkin under `androidApp/src/androidTest/assets/features/`. Add step definitions alongside `CounterSteps.kt` in `androidApp/src/androidTest/kotlin/example/counter/test/`. Operate the screen and check the displayed result. The test APK reads these source features directly.

For a change in requirements, describe the expected user-visible behavior in `docs/` and observe the new feature fail on the expected value before implementing it. Deriving features from existing code is a one-time bootstrap step. The `counter` link in `traceability.yaml` registers the specification, shared logic, screen and feature with paths relative to the repository root. Use `commands.traceabilityCheck` from the root configuration to inspect changes. After review, update the affected link with `specproof-update --link-id counter`.

To check the test with a mutation, temporarily change the increment in `Counter.increment()` to zero. Run the same device test and check that it reports an expected count of 1 and an actual display of 0. Restore the increment to 1 and run it again.

## Drift check and pull request comments

`specproof init` also adds `.github/workflows/specproof-drift-check.yml`, which runs `specproof-check --strict` on every pull request. The workflow posts the result as a comment on pull requests from branches in the same repository, and edits that comment on later pushes. It posts nothing when there is no drift, no warning and no earlier comment. Only the `comment` job gets the `pull-requests: write` permission. The job that checks out the pull request and runs the engine fetched from npm uses a read-only token. Pull requests from forks get no comment; annotations and the drift-check job status report the result. If you do not want the comment, delete the `comment` job from the generated workflow. If `drift-check comment` is a required status check, remove it from the required checks first. For branch protection and CODEOWNERS, see [what the drift gate does not guarantee](https://github.com/Pound79/specproof/blob/main/docs/security-model_en.md#protecting-the-drift-gate); for network access, see the [network destinations](https://github.com/Pound79/specproof/blob/main/docs/security-model_en.md#network-destinations).

## Checking an unpublished build

When testing a source build before its KMP support reaches npm, set `SPECPROOF_ROOT` to the built specproof checkout and run these commands in the directory containing the generated `specproof.config.yaml`. If you scaffolded before publication, update the pins in both `specproof.config.yaml` and `.github/workflows/specproof-drift-check.yml` to the KMP-capable version once it is published on npm.

```sh
node "$SPECPROOF_ROOT/packages/traceability/dist/cli-check.js" --strict --json
node "$SPECPROOF_ROOT/packages/traceability/dist/cli-stats.js" --strict --json
```
