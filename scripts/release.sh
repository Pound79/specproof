#!/usr/bin/env bash
#
# Release the specproof npm packages.
#
# The Release workflow (.github/workflows/release.yml) fires on a `v*` tag push
# and publishes whatever version is in each package.json (skipping versions that
# are already on npm). The tag NAME is just the trigger — the published version
# is read from package.json. So this script's whole job is to make the repo state
# correct *before* the tag is pushed. Fallible work runs before any file is
# mutated, AND the mutation itself is snapshotted and rolled back on failure, so
# a failed/aborted run never leaves a half-bumped tree:
#
#   1. sync main; validate the CHANGELOG "[Unreleased]" section has notes
#   2. install deps + run typecheck/build/test  (before any mutation)
#   3. bump every workspace package + the lockfile to <version>   (npm version)
#   4. bump the two Claude Code plugin manifests to <version>
#      (.claude-plugin/marketplace.json + plugins/specproof/.claude-plugin/plugin.json)
#      -- npm version --workspaces cannot reach these, so they are bumped here;
#      forgetting this is what once stranded the plugin at 0.1.4 while npm was 0.1.5
#   5. bump generated consumer traceability pins to <version>
#   6. stamp the CHANGELOG: [Unreleased] -> [<version>] - <date>, update compare links
#   7. assert every version source agrees (scripts/check-versions.mjs)
#   8. commit only the release files as "chore: release v<version>"
#   9. create the tag, then push main + tag atomically  -> triggers npm publish
#
# Usage:
#   scripts/release.sh <version> [options]
#
# Options:
#   --yes                    skip the interactive confirmation before pushing
#   --skip-checks            don't run typecheck/build/test locally (CI runs them anyway)
#   --allow-empty-changelog  allow releasing with an empty "[Unreleased]" section
#   --dry-run                run preconditions and print the plan; make NO changes
#
# Example:
#   scripts/release.sh 0.1.5
#
set -euo pipefail

VERSION=""
ASSUME_YES=false
SKIP_CHECKS=false
ALLOW_EMPTY_CHANGELOG=false
DRY_RUN=false

for arg in "$@"; do
  case "$arg" in
    --yes) ASSUME_YES=true ;;
    --skip-checks) SKIP_CHECKS=true ;;
    --allow-empty-changelog) ALLOW_EMPTY_CHANGELOG=true ;;
    --dry-run) DRY_RUN=true ;;
    -*) echo "error: unknown option: $arg" >&2; exit 64 ;;
    *)
      if [ -n "$VERSION" ]; then echo "error: version specified twice ($VERSION, $arg)" >&2; exit 64; fi
      VERSION="$arg"
      ;;
  esac
done

die() { echo "error: $*" >&2; exit 1; }

[ -n "$VERSION" ] || die "missing <version>. Usage: scripts/release.sh <version> [--yes] [--skip-checks] [--allow-empty-changelog] [--dry-run]"

# Plain X.Y.Z (optionally with a -prerelease suffix). No leading "v".
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]]; then
  die "version must be semver like 0.1.5 (got: '$VERSION'; do not prefix with 'v')"
fi
TAG="v$VERSION"

# Always operate from the repo root.
cd "$(git rev-parse --show-toplevel)"

echo "==> Releasing $TAG"

# --- preconditions -----------------------------------------------------------

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[ "$BRANCH" = "main" ] || die "must be on 'main' to release (currently on '$BRANCH')"

# Allow CHANGELOG.md to be pre-edited (the "[Unreleased]" notes for this
# release); reject any other uncommitted change so the release commit stays
# focused on the version bump + changelog.
DIRTY="$(git status --porcelain --untracked-files=no | grep -v ' CHANGELOG\.md$' || true)"
if [ -n "$DIRTY" ]; then
  printf 'error: working tree has uncommitted changes other than CHANGELOG.md:\n%s\n' "$DIRTY" >&2
  exit 1
fi

if [ "$DRY_RUN" != true ]; then
  echo "==> Syncing main with origin"
  git pull --ff-only origin main
fi

if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
  die "tag $TAG already exists locally"
fi
# --exit-code: 0 = the tag exists, 2 = no such tag. Anything else (network, credentials)
# means the check did not run — do not read that as "no tag" and carry on to commit and tag.
set +e
git ls-remote --exit-code --tags origin "$TAG" >/dev/null 2>&1
LS_REMOTE_RC=$?
set -e
case "$LS_REMOTE_RC" in
  0) die "tag $TAG already exists on origin" ;;
  2) ;;
  *) die "could not check whether tag $TAG exists on origin (git ls-remote exited $LS_REMOTE_RC) — check the network and credentials, then re-run" ;;
esac

RELEASE_DATE="$(date +%F)"

# Validate the CHANGELOG up front (read-only) so we fail before mutating anything.
# Exit codes from the check: 0 = has notes, 1 = empty, 2 = no "[Unreleased]" heading,
# 3 = a section for this version already exists.
set +e
node - "$VERSION" <<'NODE'
const fs = require("node:fs");
const [version] = process.argv.slice(2);
const text = fs.readFileSync("CHANGELOG.md", "utf8");
const marker = "## [Unreleased]";
const idx = text.indexOf(marker);
if (idx === -1) process.exit(2);
// Stamping again would put a second, empty "## [<version>]" above the existing one.
if (text.split("\n").some((line) => line.startsWith(`## [${version}]`))) process.exit(3);
const rest = text.slice(idx + marker.length);
const nextRel = rest.search(/^## \[/m);
const body = (nextRel === -1 ? rest : rest.slice(0, nextRel)).trim();
process.exit(body ? 0 : 1);
NODE
CHANGELOG_RC=$?
set -e
[ "$CHANGELOG_RC" = 2 ] && die 'CHANGELOG.md: "## [Unreleased]" heading not found'
[ "$CHANGELOG_RC" = 3 ] && die "CHANGELOG.md already has a \"## [$VERSION]\" section — an earlier run stamped it. If that run already made the release commit, do not re-run this script: create the tag and push it by hand (see RELEASING.md)."
case "$CHANGELOG_RC" in
  0|1) ;;
  *) die "CHANGELOG.md check failed (exit $CHANGELOG_RC)" ;;
esac
CHANGELOG_EMPTY=false
[ "$CHANGELOG_RC" = 1 ] && CHANGELOG_EMPTY=true

# Checked after the CHANGELOG: a re-run after an earlier run already made the release commit is
# one commit ahead too, and the message above (finish by hand) is the one that applies to it.
# The push below sends local main as it is. A commit that exists only here was never on
# origin (no pull request, no CI), and the tag would publish it. After the pull above,
# anything local main has beyond origin/main is such a commit. (A dry run does not pull,
# so it compares against the last fetched origin/main.)
set +e
AHEAD="$(git rev-list --count refs/remotes/origin/main..HEAD 2>/dev/null)"
AHEAD_RC=$?
set -e
if [ "$AHEAD_RC" != 0 ] || ! [[ "$AHEAD" =~ ^[0-9]+$ ]]; then
  die "could not compare local main with origin/main (git rev-list exited $AHEAD_RC) — run 'git fetch origin main', then re-run"
fi
if [ "$AHEAD" != 0 ]; then
  die "local main has $AHEAD commit(s) that are not on origin/main — the release would publish them unreviewed. Merge them through a pull request (or drop them), then re-run. List them with: git log origin/main..HEAD"
fi

if [ "$DRY_RUN" = true ]; then
  echo ""
  echo "DRY RUN — would do the following and make no changes:"
  echo "  - git pull --ff-only origin main"
  if [ "$CHANGELOG_EMPTY" = true ] && [ "$ALLOW_EMPTY_CHANGELOG" != true ]; then
    echo "  - ABORT: CHANGELOG '[Unreleased]' is empty — add notes first or pass --allow-empty-changelog"
  fi
  [ "$SKIP_CHECKS" = true ] && echo "  - skip local checks" || echo "  - npm ci (if node_modules missing) + npm run typecheck && npm run build && npm test"
  echo "  - snapshot release files (rolled back automatically if the bump fails)"
  echo "  - npm version $VERSION --workspaces --no-git-tag-version --allow-same-version   (bumps or verifies cli + packages/* + lockfile)"
  echo "  - bump plugin manifests to $VERSION (.claude-plugin/marketplace.json + plugins/specproof/.claude-plugin/plugin.json)"
  echo "  - bump generated consumer traceability pins to $VERSION"
  echo "  - stamp CHANGELOG [Unreleased] -> [$VERSION] - $RELEASE_DATE (+ update compare links)"
  echo "  - node scripts/check-versions.mjs   (assert all version sources agree)"
  echo "  - git commit --only -m \"chore: release $TAG\" -- <release files>   (other staged files stay staged)"
  echo "  - git tag -a $TAG -m \"$TAG\""
  echo "  - git push --atomic origin main $TAG   (triggers npm publish)"
  exit 0
fi

if [ "$CHANGELOG_EMPTY" = true ] && [ "$ALLOW_EMPTY_CHANGELOG" != true ]; then
  die 'CHANGELOG.md "## [Unreleased]" is empty — add release notes first, or re-run with --allow-empty-changelog'
fi

# --- install deps + checks (BEFORE any mutation) -----------------------------
# node_modules must exist so `npm version` updates package-lock.json; without it,
# npm only edits the package.json files and the lockfile drifts (CI's `npm ci`
# would then fail). Install regardless of --skip-checks for that reason.

if [ ! -d node_modules ]; then
  echo "==> Installing dependencies (npm ci)"
  npm ci
fi

if [ "$SKIP_CHECKS" = true ]; then
  echo "==> Skipping local checks (--skip-checks)"
else
  echo "==> Running checks (typecheck, build, test)"
  npm run typecheck
  npm run build
  npm test
fi

# --- safety net: snapshot release-managed files for atomic rollback ----------
# `npm version` edits the workspace package.json files and only THEN reifies the
# lockfile (which can hit the registry and fail). To make the whole mutation
# all-or-nothing, snapshot every file the release touches and restore them on
# any failure / interrupt / abort that happens before the commit is made — so a
# failed bump never leaves package.json ahead of the lockfile / CHANGELOG.
# Globs mirror the "workspaces" field of the root package.json. The two
# .claude-plugin manifests are NOT npm workspaces (npm version can't touch them)
# but are bumped below in lockstep, so they belong in the snapshot set too.
CONSUMER_PINS=()
for adapter in playwright flutter kmp; do
  CONSUMER_PINS+=("templates/$adapter/specproof.config.yaml"
    "templates/$adapter/github-workflows/specproof-drift-check.yml")
done
RELEASE_FILES=(
  package-lock.json
  CHANGELOG.md
  cli/package.json
  .claude-plugin/marketplace.json
  plugins/specproof/.claude-plugin/plugin.json
  "${CONSUMER_PINS[@]}"
)
for p in packages/*/package.json; do
  [ -e "$p" ] && RELEASE_FILES+=("$p")
done

# macOS の mktemp -d は TMPDIR を見ないことがあるので、TMPDIR があればテンプレートで置き場を明示する。
# 無ければ mktemp の既定（macOS では利用者ごとの一時ディレクトリ）に任せ、共有の /tmp に落とさない。
if [ -n "${TMPDIR:-}" ]; then
  SNAP_DIR="$(mktemp -d "${TMPDIR%/}/specproof-release.XXXXXXXX")"
else
  SNAP_DIR="$(mktemp -d)"
fi
SNAPSHOT_TAKEN=false
MUTATION_FINALIZED=false
TAG_CREATED=false
RELEASE_PUSHED=false
STAGING_STARTED=false
# 本番 index の lock を取得してから最新の内容を複製する。対象外の並行 stage を
# 保ち、reset / apply の両方が成功した場合だけ同じディレクトリで原子的に置換する。
restore_release_index() (
  local index_file index_lock
  index_file="$(git rev-parse --path-format=absolute --git-path index)" || return 1
  index_lock="${index_file}.lock"
  (set -o noclobber; : > "$index_lock") 2>/dev/null || return 1
  # 自分が取得できた lock だけを片付ける。失敗しても本番 index は変更しない。
  trap 'rm -f -- "$index_lock"' EXIT
  cp -p "$index_file" "$index_lock" || return 1
  GIT_INDEX_FILE="$index_lock" git reset -q -- "${RELEASE_FILES[@]}" || return 1
  if [ -s "$SNAP_DIR/index.patch" ]; then
    GIT_INDEX_FILE="$index_lock" git apply --cached --binary --whitespace=nowarn \
      "$SNAP_DIR/index.patch" || return 1
  fi
  mv -f -- "$index_lock" "$index_file" || return 1
  trap - EXIT
)
rollback_release_files() {
  [ "$SNAPSHOT_TAKEN" = true ] || return 0
  echo "==> Rolling back: restoring release files to their pre-release state" >&2
  for f in "${RELEASE_FILES[@]}"; do
    [ -e "$SNAP_DIR/$f" ] || continue
    mkdir -p "$(dirname "$f")" || return 1
    cp -p "$SNAP_DIR/$f" "$f" || return 1
  done
  # 確認拒否など、release が stage する前の失敗では既存の index を触らない。
  if [ "$STAGING_STARTED" = true ]; then
    restore_release_index || return 1
  fi
}
cleanup() {
  local original_status=$?
  # 後始末中の 2 回目のシグナルで復元やスナップショット削除を中断させない。
  # 終了コードは最初に届いたシグナル（または元の失敗）のまま保たれる。
  trap '' INT TERM
  if [ "$MUTATION_FINALIZED" != true ]; then
    if ! rollback_release_files; then
      echo "==> 復元に失敗しました。スナップショットを保持しています: $SNAP_DIR" >&2
      echo "    本番 index は復元開始前のままです（release の stage が残る場合があります）。" >&2
      echo "    作業ファイルを snapshot と比較し、失敗原因を解消してから index を復旧してください:" >&2
      printf '    bash %q\n' "$SNAP_DIR/restore-index.sh" >&2
      [ "$original_status" -ne 0 ] || original_status=1
      exit "$original_status"
    fi
  elif [ "$RELEASE_PUSHED" != true ]; then
    # The bump is in a commit, so nothing is rolled back. Re-running would stop at the
    # stamped CHANGELOG (or the local tag); say what is left to do instead.
    echo "==> The release commit \"chore: release $TAG\" was created, but the release was not pushed." >&2
    echo "    The release files belong to that commit and were not rolled back." >&2
    echo "    Do not re-run scripts/release.sh for $VERSION. Finish the release by hand:" >&2
    [ "$TAG_CREATED" = true ] || echo "      git tag -a $TAG -m $TAG" >&2
    echo "      git push --atomic origin main $TAG" >&2
  fi
  rm -rf "$SNAP_DIR"
  return "$original_status"
}
# シグナルは終了だけを担当し、後始末は EXIT で一度だけ実行する。
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

for f in "${RELEASE_FILES[@]}"; do
  mkdir -p "$SNAP_DIR/$(dirname "$f")"
  cp -p "$f" "$SNAP_DIR/$f"
done
# release 対象だけの既存 stage を保存し、対象外の並行 stage は復元時にも触らない。
git diff --cached --binary --unified=3 --no-color --no-ext-diff --no-textconv \
  --src-prefix=a/ --dst-prefix=b/ -- "${RELEASE_FILES[@]}" > "$SNAP_DIR/index.patch"
# 失敗時の手動復旧も同じトランザクションを使い、本番 index を先に reset しない。
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf 'cd -- %q\n' "$PWD"
  printf 'SNAP_DIR=%q\n' "$SNAP_DIR"
  printf 'RELEASE_FILES=('
  printf ' %q' "${RELEASE_FILES[@]}"
  printf ' )\n'
  declare -f restore_release_index
  printf 'restore_release_index\n'
} > "$SNAP_DIR/restore-index.sh"
SNAPSHOT_TAKEN=true

# --- mutate: bump versions (package.json files + package-lock.json) ----------

echo "==> Bumping all workspaces to $VERSION"
npm version "$VERSION" --workspaces --no-git-tag-version --allow-same-version >/dev/null

# 同版の未公開候補では lock に差分がなくてもよい。差分の存在だけでは
# 整合性を保証できないため、全 workspace と lock の対象版を直接照合する。
node - "$VERSION" <<'NODE'
const fs = require("node:fs");
const path = require("node:path");
const [version] = process.argv.slice(2);
const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
const files = ["cli/package.json", ...fs.globSync("packages/*/package.json")];
for (const file of files) {
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  const locked = lock.packages?.[path.dirname(file)];
  if (pkg.version !== version || locked?.version !== version) {
    console.error(`${file}: workspace/lock version mismatch (expected ${version}, package ${pkg.version}, lock ${locked?.version ?? "missing"})`);
    process.exit(1);
  }
  console.log(`    ${file} + package-lock.json: version ${version}`);
}
NODE

# --- mutate: bump the Claude Code plugin manifests ---------------------------
# The plugin's version is read from these manifests, NOT from npm. They live
# outside the npm "workspaces", so `npm version --workspaces` above left them
# untouched. Bump them here so the plugin ships the same version as the npm
# packages (otherwise the plugin stays pinned to the old version even though the
# code is current — the bug this whole section exists to prevent).

echo "==> Bumping plugin manifests to $VERSION"
node - "$VERSION" <<'NODE'
const fs = require("node:fs");
const [version] = process.argv.slice(2);
// [file, accessor] — accessor knows where the version lives in each manifest.
const targets = [
  [".claude-plugin/marketplace.json", (j) => { j.metadata.version = version; }],
  ["plugins/specproof/.claude-plugin/plugin.json", (j) => { j.version = version; }],
];
for (const [file, set] of targets) {
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  set(json);
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
  console.log(`    ${file}: version -> ${version}`);
}
NODE

# --- mutate: bump generated consumer traceability pins ----------------------

echo "==> Bumping generated consumer traceability pins to $VERSION"
node - "$VERSION" "${CONSUMER_PINS[@]}" <<'NODE'
const fs = require("node:fs");
const [version, ...files] = process.argv.slice(2);
const packageName = "@pound79/specproof-traceability";
const pinnedVersion = new RegExp(
  `${packageName}@[0-9]+\\.[0-9]+\\.[0-9]+(?:-[0-9A-Za-z.]+)?`,
  "g",
);
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  if (!pinnedVersion.test(text)) {
    console.error(`${file}: pinned ${packageName} version not found`);
    process.exit(1);
  }
  pinnedVersion.lastIndex = 0;
  fs.writeFileSync(file, text.replace(pinnedVersion, `${packageName}@${version}`));
  console.log(`    ${file}: pin -> ${version}`);
}
NODE

# --- mutate: stamp the CHANGELOG ---------------------------------------------

echo "==> Stamping CHANGELOG.md"
node - "$VERSION" "$RELEASE_DATE" "$ALLOW_EMPTY_CHANGELOG" <<'NODE'
const fs = require("node:fs");
const [version, date, allowEmpty] = process.argv.slice(2);
const file = "CHANGELOG.md";
const text = fs.readFileSync(file, "utf8");
const marker = "## [Unreleased]";
const idx = text.indexOf(marker);
if (idx === -1) {
  console.error('CHANGELOG.md: "## [Unreleased]" heading not found');
  process.exit(1);
}
const rest = text.slice(idx + marker.length);
const nextRel = rest.search(/^## \[/m);
const body = (nextRel === -1 ? rest : rest.slice(0, nextRel)).trim();
if (!body && allowEmpty !== "true") {
  console.error('CHANGELOG.md: "## [Unreleased]" is empty.');
  process.exit(2);
}
const tail = nextRel === -1 ? "" : rest.slice(nextRel);
let out =
  text.slice(0, idx) +
  `## [Unreleased]\n\n## [${version}] - ${date}\n\n` +
  (body ? body + "\n" : "") +
  tail;
out = out.replace(/\n{3,}/g, "\n\n");

// Update the compare-link reference definitions (Keep a Changelog style), if present:
//   [Unreleased]: .../compare/v<prev>...HEAD   ->   .../compare/v<version>...HEAD
//   + insert     [<version>]: .../compare/v<prev>...v<version>
const linkRe = /^\[Unreleased\]:\s*(https?:\/\/\S+\/compare\/)v([0-9A-Za-z.\-]+)\.\.\.HEAD\s*$/m;
const m = out.match(linkRe);
if (m) {
  const base = m[1];
  const prev = m[2];
  if (prev !== version) {
    out = out.replace(
      linkRe,
      `[Unreleased]: ${base}v${version}...HEAD\n[${version}]: ${base}v${prev}...v${version}`,
    );
  }
} else {
  console.error("    note: no '[Unreleased]: .../compare/vX...HEAD' link found — skipping link update");
}

fs.writeFileSync(file, out);
console.log(`    CHANGELOG.md: stamped [${version}] - ${date}`);
NODE

# --- assert: every version source now agrees ---------------------------------
# Belt-and-suspenders: if the bump logic above ever regresses (a renamed
# manifest, a bad accessor), fail here BEFORE committing/tagging. On failure the
# EXIT trap rolls the release files back, so nothing is left half-bumped.

echo "==> Verifying all version sources agree on $VERSION"
node scripts/check-versions.mjs

# --- review + confirm --------------------------------------------------------

echo ""
echo "==> Changes to be committed:"
git --no-pager diff --stat -- "${RELEASE_FILES[@]}"
echo ""

if [ "$ASSUME_YES" != true ]; then
  printf "Commit and push main + %s atomically (this triggers npm publish via the Release workflow)? [y/N] " "$TAG"
  read -r reply
  case "$reply" in
    y|Y|yes|YES) ;;
    *) die "aborted by user — release files rolled back; nothing committed, tagged, or pushed" ;;
  esac
fi

# --- commit, tag, then push branch + tag atomically --------------------------
# Push main and the tag in ONE atomic operation so we never end up with the
# release commit on main but no tag (which would leave publish un-triggered and
# hard to re-run). --atomic = all refs succeed or none do.

echo "==> Committing release"
STAGING_STARTED=true
git add -- "${RELEASE_FILES[@]}"
# 確認待ちの間に別の変更が stage されても、公開対象だけを commit する。
git commit --only -m "chore: release $TAG" -- "${RELEASE_FILES[@]}"
# Past this point the bump is captured in a commit; a later tag/push failure must
# NOT roll the files back (they belong to the commit now — just re-run the push).
MUTATION_FINALIZED=true

echo "==> Tagging $TAG"
git tag -a "$TAG" -m "$TAG"
TAG_CREATED=true

echo "==> Pushing main + $TAG atomically (this starts the Release workflow)"
# In a normal terminal the SSH remote works. In a restricted/sandboxed shell
# where SSH is blocked, push over HTTPS instead, e.g.:
#   git -c credential.helper='!gh auth git-credential' \
#     push --atomic https://github.com/Pound79/specproof.git HEAD:main "$TAG"
git push --atomic origin main "$TAG"
RELEASE_PUSHED=true

echo ""
echo "==> Done. Verify the release:"
echo "    gh run watch                                  # watch the Release workflow"
echo "    npm view @pound79/specproof@$VERSION version             # expect $VERSION"
echo "    npm view @pound79/specproof-traceability@$VERSION version    # expect $VERSION"
echo "    gh release view $TAG                          # GitHub Release should be auto-created"
