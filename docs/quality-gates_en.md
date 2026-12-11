# Quality gates

English | [日本語](quality-gates.md)

Follow the [contributor checks](../CONTRIBUTING.md#set-up-and-verify) in order. TypeScript uses strict checking. Biome checks unreachable code, debugger statements and loose equality. Formatting checks quotes, semicolons, indentation and line endings.

Vitest measures all TypeScript sources including CLI entry points, excluding tests. Some CLI paths run in child processes and their coverage is not attributed to the Vitest worker. Each workspace enforces its own thresholds. The current percentages and worker limits are in the [CLI configuration](../cli/vitest.config.ts) and the [engine configuration](../packages/traceability/vitest.config.ts). Lowering a threshold requires justification and review.

The engine uses one Vitest worker and the CLI uses up to two to keep large-manifest tests within their timeouts. Script tests run one file at a time. Concurrency tests still exercise parallel operations within a case. Boundary tests cover 20,001 references. Signal tests use a Git stub and verify exit status, restoration and single cleanup on the real exit path.

## Secret scan

GitHub secret scanning and push protection only match provider patterns on this repository. [Secret Scan](../.github/workflows/secret-scan.yml) runs gitleaks with its default rules on the same triggers as CI. It scans all history reachable from the checked-out commit: main plus the PR's commits on a pull request, and main on a push. Other branches are not scanned. Detected values are redacted from the log. To keep a second value on the same line from appearing unredacted, the log shows only the number of findings; to see where they are, run gitleaks locally with the workflow's config and options plus `--verbose` (the same options alone print only the count). That local output can show values in plain text, so do not paste it anywhere public. The default rules do not catch every secret shape. The gitleaks release binary is pinned by version and SHA-256 and is updated by hand. An in-repo `.gitleaks.toml` or `gitleaks:allow` comment does not exempt anything, a `.gitleaksignore` fails the scan, and `.gitattributes` cannot hide a file's content from it. Changes made only in a merge commit are scanned too. The default rules skip some paths, however: lockfiles such as `package-lock.json`, anything under `node_modules/` or `vendor/`, `gradlew`, and images and PDFs. Commit messages, UTF-16 files, and submodule and LFS contents are not scanned either. A PR's commits are public as soon as they are pushed, so the scan detects a leak rather than preventing it. When it finds one, revoke the credential rather than only removing it from history. To exempt a false positive, change the scan configuration in the workflow and review that change as carefully as the code it exempts.

## Retargeting stacked pull requests

When an ordinary pull request targets another PR's branch, [CI](../.github/workflows/ci.yml) runs only for PRs targeting main. To check a PR retargeted to main, the `pull_request` trigger includes `edited` alongside the three default activity types (`opened`, `synchronize`, and `reopened`). [Dependency Review](../.github/workflows/dependency-review.yml) also rechecks the dependency diff against the new base. Title and description edits also trigger runs. Required jobs are not skipped based on the edited field.

Verify GitHub's automatic base change behavior on an actual PR. If the PR checks do not start against the new base, a maintainer should close and reopen the PR to trigger `reopened`, and confirm that the required checks pass for the latest head and base before merging. Do not substitute a success against the old base or a check that did not run.
