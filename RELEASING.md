# Releasing

English | [日本語](RELEASING_ja.md)

This repo publishes two npm packages from an npm-workspaces monorepo:

- `@pound79/specproof` — `cli/`
- `@pound79/specproof-traceability` — `packages/traceability/`

It also ships a **Claude Code plugin** whose version lives in two manifests
outside the npm workspaces:

- `.claude-plugin/marketplace.json` (`metadata.version`)
- `plugins/specproof/.claude-plugin/plugin.json` (`version`)

The package versions, both plugin manifests and the version pins in every adapter’s configuration and drift workflow are released in lockstep (same version). The npm
packages are published by
[`.github/workflows/release.yml`](.github/workflows/release.yml); the plugin is
served straight from the repo, so its manifests must be bumped too or the
plugin stays pinned to the old version even though the code is current. CI runs
`npm run check:versions` on every PR, and the Release workflow runs it again as
a pre-publish gate, so a drifted version can neither merge nor publish.

For future releases, write compatibility changes and migration instructions in both English and Japanese in the same release section of CHANGELOG.md.

## TL;DR

```bash
git switch main && git pull --ff-only origin main
# check the two parts Dependabot does not watch (next section)
# edit CHANGELOG.md "## [Unreleased]" with this release's notes (no need to commit)
npm run release -- 0.1.5      # or: scripts/release.sh 0.1.5
```

The script runs typecheck/build/test, bumps every workspace `package.json` +
`package-lock.json` **and both plugin manifests**, stamps the CHANGELOG (heading
+ compare links), asserts all version sources agree (`check-versions.mjs`),
commits `chore: release v0.1.5`, then pushes `main` and the `v0.1.5` tag together in one
`git push --atomic`. Pushing the tag triggers the Release workflow, which
publishes both packages to npm with provenance. (Fallible work runs before any
file is changed, and the version bump / stamp is snapshotted and rolled back if
it fails partway — e.g. a failed `npm version` reify — so a failed or aborted run
never leaves a half-bumped tree.)

## Before releasing: check what Dependabot does not watch

[SECURITY.md](SECURITY.md) promises that these two parts are checked by hand
before each release. The release script does not check them.

| Part | Where it is pinned |
|---|---|
| `actions/github-script` | `templates/*/github-workflows/specproof-drift-check.yml` (every adapter) |
| gitleaks binary | `GITLEAKS_VERSION` and `GITLEAKS_SHA256` in `.github/workflows/secret-scan.yml` |

For each part:

1. Look for an advisory that affects the pinned version, in the
   [GitHub Advisory Database](https://github.com/advisories) and in the
   Security tab and release notes of the upstream repository
   ([actions/github-script](https://github.com/actions/github-script),
   [gitleaks/gitleaks](https://github.com/gitleaks/gitleaks)). A lookup that
   fails is not "no advisory".
2. If there is one, fix it within the windows in SECURITY.md. Bump the pin
   through a pull request and merge it before releasing. If upstream has no fix,
   publish the workaround or the reason the vulnerable path is not reachable, as
   SECURITY.md says.
   - `actions/github-script`: use the commit SHA that the upstream release tag
     points to, update the `# vX.Y.Z` comment, and change every adapter and
     `EXPECTED_ACTION_SHAS` in `cli/src/__tests__/templates.test.ts` together.
   - gitleaks: change the version and the SHA-256 together. Take the SHA-256 of
     `gitleaks_<version>_linux_x64.tar.gz` from the release's
     `gitleaks_<version>_checksums.txt`, not from a file you downloaded and
     hashed yourself.
3. If there is none, a newer version alone does not block the release.

If you could not check one of them, do not release until you have.

## How the publish actually works (read this once)

- The workflow fires on a **`v*` tag push**, then reads the `version` from each
  `package.json` and publishes it — **skipping any version already on npm**.
- The **published version comes from `package.json`**, not the tag name — but
  the workflow's first step verifies the pushed tag equals `v<cli/package.json
  version>` and fails loudly (before touching npm) if they disagree. This runs
  before any publish because npm publish can't be undone. Always bump
  `package.json` first — which `scripts/release.sh` does — so the tag you push
  already matches.
- The same job then verifies that the tagged commit is on `origin/main` and
  fails before installing anything if it is not. A `v*` tag on a branch that
  was never merged, or on a commit that was only local, is not published. This
  guards against a mistaken tag, not against someone who can push tags: the
  workflow file that runs is the one in the tagged commit, so a commit made
  before this check existed, or one that removes it, is not checked. Restrict
  who can create `v*` tags with a repository ruleset.
- The workflow runs three jobs in order. `build` installs with
  `npm ci --ignore-scripts` (no dependency install scripts), builds, tests and
  runs `npm pack` for both packages, then uploads the tarballs as the
  `npm-tarballs` artifact; it has no `id-token: write`. `publish` downloads those tarballs
  and runs `npm publish <tarball> --provenance` with `id-token: write`; it runs
  no `npm ci` or package scripts, so dependency code never runs where an npm
  publish credential can be minted. `release` then creates the GitHub Release.
  This removes credential theft, not tampering: code that runs in `build`
  (install scripts, tests, the build itself) can still change what is packed,
  and that tarball would carry valid provenance. What `publish` does check,
  because npm applies a tarball's `publishConfig` (and a `.npmrc` in the
  directory it runs in) as npm config — proxy, TLS, scoped registry — for the
  publish and its OIDC token exchange, which could route the publish
  credential elsewhere:
  - the downloaded artifact holds exactly the two expected tarballs;
  - `scripts/verify-publish-tarball.sh` reads each tarball with the pacote
    bundled with the publishing npm (`scripts/verify-publish-manifest.mjs`, the
    same extraction `npm publish <tarball>` does) and refuses it unless the
    package.json npm would read is byte-identical to the one checked out at
    this commit (`npm pack` stores it unchanged) and the tarball holds no
    `.git`, which npm would follow to read a file into `gitHead`. npm's own
    manifest for the tarball must also equal that package.json except for the
    few fields npm derives from it or from the README, so files such as
    `binding.gyp`, `server.js` or `AUTHORS` cannot add an install script, a
    start script or contributors to the published metadata. So any change to
    `publishConfig`, `tag`, `scripts` or other published fields has to come
    through a reviewed commit, not from the build job. The check uses the
    pacote of the `npm` on PATH and the same npm cache (`npm_config_cache`)
    as the publish step.
- A candidate already at the requested version can be released. A lockfile diff is optional in that case. Every workspace and corresponding lockfile entry must match the target before committing; a mismatch rolls back the release files.
- **The plugin is a separate channel.** `npm version --workspaces` only touches
  npm workspaces, so it cannot bump `.claude-plugin/marketplace.json` or
  `plugins/specproof/.claude-plugin/plugin.json`. `scripts/release.sh` bumps those
  explicitly. Claude Code reads the plugin's "latest version" from these
  manifests (not from npm), so if they lag, `/plugin install` reports the repo is
  already at the old version even after new code lands. `check-versions.mjs`
  (run in CI, by the release script, and as a pre-publish gate in the Release
  workflow) is the guard that keeps them in sync.

## Script options

```
scripts/release.sh <version> [--yes] [--skip-checks] [--allow-empty-changelog] [--dry-run]
```

- `--dry-run` — run the preconditions and print the plan; change nothing. Run
  this first if you want to see what will happen.
- `--yes` — skip the confirmation prompt before pushing (CI / non-interactive).
- `--skip-checks` — skip the local typecheck/build/test (CI runs them anyway).
- `--allow-empty-changelog` — allow releasing with an empty `[Unreleased]`
  section (discouraged).

The script refuses to run unless you are on `main`, the working tree is clean
except for `CHANGELOG.md`, and the target tag does not already exist.

The release commit includes only release files. Unrelated changes staged while checks or confirmation are pending stay in the index. A failed run preserves prior staging of release files and concurrent staging of unrelated files.

If creating the tag or pushing fails after the release commit exists, nothing is rolled back (the changes are already in that commit). The script prints what is left and the commands to finish; run the printed `git tag` and `git push --atomic` rather than re-running the script for the same version. The script stops without changing anything when `CHANGELOG.md` already has a section for the version, or when it cannot check the tag on origin (a network or credential failure). It also stops when local `main` has a commit that is not on `origin/main`: the push sends local `main` as it is, so such a commit would be published without a pull request or CI. Merge it through a pull request, or drop it, then run the script again.

There is no prepare-only flag. Declining confirmation restores the changes. Approval proceeds to commit, tag, atomic push and publication. Accepting a same-version candidate does not substitute for approval to publish. If the final source commit changes, repeat version checks, validation, packing and empty-consumer verification against that exact commit.

## After releasing

```bash
# From the root of the checkout for the release being verified
version=$(node -p "require('./cli/package.json').version")
gh run watch
npm view "@pound79/specproof@$version" version
npm view "@pound79/specproof-traceability@$version" version
gh release view "v$version"
```

The workflow creates the GitHub Release itself once both packages publish (title
`vX.Y.Z`, notes copied verbatim from the matching `CHANGELOG.md` section) — no
manual `gh release create` needed.

## Notes

- CI publishes with npm trusted publishing (OIDC), not a token secret. On
  npmjs.com, each package (`@pound79/specproof` and
  `@pound79/specproof-traceability`) lists a GitHub Actions trusted publisher:
  user `Pound79`, repository `specproof`, workflow `release.yml`, no
  environment, with **Allow `npm publish`** checked. If the OIDC exchange
  fails, npm falls back to setup-node's placeholder token and the publish step
  fails with `E404 Not Found - PUT https://registry.npmjs.org/@pound79%2f...` or
  `E401` — an authentication failure, not a missing package. Check this setting
  for that package, then re-run the failed job (`gh run rerun <run-id>
  --failed`); already-published versions are skipped.
- From Claude Code you can prepare this with the `release` skill
  (`.claude/skills/release/`), which authors the CHANGELOG from the git log,
  runs `scripts/release.sh <version> --dry-run` and stops there. A person runs the real
  release (commit, tag, push and publication) in a terminal and answers the
  script's confirmation prompt: the script creates the commit it pushes while
  it runs, so an agent cannot show what will be sent and get approval first.
- In a restricted shell where SSH push is blocked, a person can push over HTTPS
  without persisting a token:
  ```bash
  git -c credential.helper='!gh auth git-credential' \
    push --atomic https://github.com/Pound79/specproof.git HEAD:main v0.1.5
  ```
