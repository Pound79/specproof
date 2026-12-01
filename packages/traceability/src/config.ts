import { readSpecSources, type SpecSource } from "./spec-sources.js";
import path from "node:path";
import { collectUnknownConfigKeys } from "./config-keys.js";
import {
  CONFIG_FILENAMES,
  findConfigFileName,
  isMapping,
  parseConfigFile,
  readConfigText,
  type PartialConfigFile,
} from "./config-file.js";
import { assertNoRemovedConfig, resolveDefaultManifestPath, resolveRepoRoot } from "./paths.js";
import { resolveWithinRoot } from "./resolve.js";
import type { GherkinFlavor } from "./feature-scan.js";

export interface TraceabilityConfig {
  /** Absolute path of the repo root. */
  repoRoot: string;
  /** Absolute path of the manifest YAML file. */
  manifestPath: string;
  /** Repo-relative pages directory used to discover bootstrap candidates. */
  pagesDir?: string;
  /** File-name suffix marking a file as a domain page (default 'Page.tsx'). */
  candidateSuffix?: string;
  /** Repo-relative features directory; scanned for unreviewed draft markers. */
  featuresDir?: string;
  /** Glob patterns (from `layout.implGlobs`) identifying implementation files
   *  that should be registered in some link's impl[]. Undefined (not an empty
   *  array) when the config omits it, so the engine can skip the audit
   *  entirely rather than warn about every file. */
  implGlobs?: string[];
  /** `layout.implExcludeGlobs`: unregistered-impl から外すファイルの glob。 */
  implExcludeGlobs?: string[];
  /** `layout.specHeadingIgnore`: unregistered-spec-heading から外すファイル（`path`）・見出し（`path#見出し`）。 */
  specHeadingIgnore?: string[];
  /** Opt-in hard enforcement (top-level `strictUnregisteredImpl`, default
   *  false) making --strict fail on unregistered-impl warnings. implGlobs is
   *  structurally noisier than the other warning kinds, so it stays warn-only
   *  under --strict unless a repo explicitly opts in. */
  strictUnregisteredImpl: boolean;
  /** Opt-in hard enforcement (top-level `strictUnregisteredSpecHeadings`,
   *  default false) making --strict fail on unregistered-spec-heading
   *  warnings. Real spec docs often mix multiple domains' headings with
   *  intentionally-unlinked sections (revision history, glossary) in one
   *  file, so this stays warn-only under --strict unless a repo explicitly
   *  opts in. */
  strictUnregisteredSpecHeadings: boolean;
  /** Opt-in hard enforcement (top-level `strictFeatureLint`, default false)
   *  making --strict fail on missing-then, step-order, duplicate-scenario-name
   *  and duplicate-scenario warnings. */
  strictFeatureLint: boolean;
  /** feature を読む規則（top-level `adapter`）。flutter は Dart の gherkin、それ以外は Gherkin の規則。 */
  gherkin: GherkinFlavor;
  /** runner の既定の Gherkin 言語（top-level `language`）。dart の規則で、宣言の無い feature に使う。 */
  language?: string;
  /** 読んだ設定ファイルのリポジトリ相対の名前。設定ファイルが無ければ undefined。 */
  configFile?: string;
  /** 設定ファイルにある、どの consumer も読まないキーの経路（出現順）。check が
   *  unknown-config-key として報告する。設定ファイルが無ければ空。 */
  unknownConfigKeys?: string[];
  /** `specSources`: 写した仕様の取り込み元。省略なら空。 */
  specSources?: SpecSource[];
}

export interface DiscoverConfigOverrides {
  /** Force the repo root (skips the walk-up / git fallback). */
  root?: string;
  /** Force the manifest path (skips config-file and default resolution). */
  manifest?: string;
  /** Force the pages directory (wins over the config file). */
  pagesDir?: string;
  /** Force the candidate suffix (wins over the config file). */
  candidateSuffix?: string;
  /** Force the features directory (wins over the config file). */
  featuresDir?: string;
  /** Directory to start the walk-up from (default process.cwd()). */
  startDir?: string;
}

// runner がシナリオを止めたり、失敗を想定扱いにしたりするタグ。実装待ちは @red-contract、人が確かめる条件は @human、
// 受け入れ条件から外すものは @out-of-scope（理由コメント必須）で表す。
// feature に付いていれば check が disallowed-tag を出し、stats は完了にしない。
// @fail は playwright-bdd が「失敗を想定どおり」として扱う印で、落ちるテストを黙らせられるので同じく扱う。
export const DISALLOWED_TAGS: readonly string[] = Object.freeze(["@fixme", "@skip", "@fail"]);

// 受け入れ条件から外す宣言。理由コメントを必須にする。
export const OUT_OF_SCOPE_TAG = "@out-of-scope";

interface ConfigSource {
  /** エラーで示す、実際に読んだ設定ファイル名。 */
  name: string;
  config: PartialConfigFile;
}

const readConfigFile = (repoRoot: string): ConfigSource | null => {
  const name = findConfigFileName(repoRoot);
  if (name !== undefined) {
    return { name, config: parseConfigFile(name, readConfigText(repoRoot, name)) };
  }
  // 改名前の名前だけがあれば止める（--root で渡したルートも対象）。
  assertNoRemovedConfig(repoRoot);
  return null;
};

const isOmitted = (value: unknown): value is null | undefined =>
  value === undefined || value === null;

// 設定したつもりの値が型違いで「未設定」に落ちると、監査が黙って無効になる。
// キーの省略と空の値（null）は既定値を使い、値があるのに型が違えばキーを示して止める。
// エラーには実際に読んだファイル名を付ける。
const configReaders = (source: string) => {
  const invalid = (key: string, expected: string, value: unknown): Error =>
    new Error(
      `${source}: ${key} must be ${expected} (got ${
        Array.isArray(value) ? "array" : value === "" ? "empty string" : typeof value
      })`,
    );

  const readSection = (value: unknown, key: string): Record<string, unknown> => {
    if (isOmitted(value)) return {};
    if (!isMapping(value)) throw invalid(key, "a mapping", value);
    return value;
  };

  const readString = (value: unknown, key: string): string | undefined => {
    if (isOmitted(value)) return undefined;
    if (typeof value !== "string" || value.length === 0) {
      throw invalid(key, "a non-empty string", value);
    }
    return value;
  };

  const readStringArray = (value: unknown, key: string): string[] | undefined => {
    if (isOmitted(value)) return undefined;
    if (
      !Array.isArray(value) ||
      !value.every((item) => typeof item === "string" && item.length > 0)
    ) {
      throw invalid(key, "an array of non-empty strings", value);
    }
    return [...value];
  };

  const readBoolean = (value: unknown, key: string, fallback: boolean): boolean => {
    if (isOmitted(value)) return fallback;
    if (typeof value !== "boolean") throw invalid(key, "true or false", value);
    return value;
  };

  return { readSection, readString, readStringArray, readBoolean };
};

/**
 * Discovers the effective traceability config. Resolution order:
 *   1. Explicit overrides (--root / --manifest / --pages-dir) win.
 *   2. `layout.*` / `tags.*` fields from specproof.config.yaml (or .yml) at
 *      the repo root.
 *   3. Conventional defaults (`traceability.yaml`).
 *
 * Synchronous because `resolveRepoRoot` may shell out to `git rev-parse`.
 */
export const discoverConfig = (overrides: DiscoverConfigOverrides = {}): TraceabilityConfig => {
  const repoRoot = overrides.root
    ? path.resolve(overrides.root)
    : resolveRepoRoot(overrides.startDir);

  const source = readConfigFile(repoRoot);
  const fileConfig = source?.config ?? {};
  const sourceName = source?.name ?? CONFIG_FILENAMES[0];
  const { readSection, readString, readStringArray, readBoolean } = configReaders(sourceName);
  const layout = readSection(fileConfig.layout, "layout");
  // tags.* は runner 側の設定（slow など）で、この engine は読まない。ただし tags.fixme /
  // tags.skip は、実行を止めるタグに別名を付ける設定として書かれうる。別名は DISALLOWED_TAGS
  // で検出できず、止まったシナリオが黙って完了扱いになるので、書かれていたら失敗させる。
  // 値は出さない（改行で CI のログ行を偽装させない）。
  const tags = readSection(fileConfig.tags, "tags");
  for (const key of ["fixme", "skip"]) {
    if (tags[key] !== undefined) {
      throw new Error(
        `${sourceName}: tags.${key} is not supported — tags that switch scenarios off cannot be used. Remove it and tag those scenarios with @red-contract (not implemented yet), @human (checked by a person) or @out-of-scope (excluded, with a reason comment).`,
      );
    }
  }
  const fileManifest = readString(layout.manifest, "layout.manifest");
  const filePagesDir = readString(layout.pagesDir, "layout.pagesDir");
  const fileFeaturesDir = readString(layout.featuresDir, "layout.featuresDir");
  const fileCandidateSuffix = readString(layout.candidateSuffix, "layout.candidateSuffix");
  const candidateSuffix = overrides.candidateSuffix ?? fileCandidateSuffix;

  let manifestPath: string;
  if (overrides.manifest) {
    manifestPath = path.resolve(overrides.manifest);
  } else if (fileManifest) {
    manifestPath = path.resolve(repoRoot, fileManifest);
  } else {
    manifestPath = resolveDefaultManifestPath(repoRoot);
  }

  // 明示指定も含め、manifest の読み書きをリポジトリ内に限定する。
  manifestPath = resolveWithinRoot(repoRoot, manifestPath);

  const pagesDir = overrides.pagesDir ?? filePagesDir;
  const featuresDir = overrides.featuresDir ?? fileFeaturesDir;
  if (pagesDir !== undefined) resolveWithinRoot(repoRoot, pagesDir);
  if (featuresDir !== undefined) resolveWithinRoot(repoRoot, featuresDir);
  const implGlobs = readStringArray(layout.implGlobs, "layout.implGlobs");
  const implExcludeGlobs = readStringArray(layout.implExcludeGlobs, "layout.implExcludeGlobs");
  const specHeadingIgnore = readStringArray(layout.specHeadingIgnore, "layout.specHeadingIgnore");
  const strictUnregisteredImpl = readBoolean(
    fileConfig.strictUnregisteredImpl,
    "strictUnregisteredImpl",
    false,
  );
  const strictUnregisteredSpecHeadings = readBoolean(
    fileConfig.strictUnregisteredSpecHeadings,
    "strictUnregisteredSpecHeadings",
    false,
  );
  const strictFeatureLint = readBoolean(fileConfig.strictFeatureLint, "strictFeatureLint", false);
  const adapter = readString(fileConfig.adapter, "adapter");
  if (adapter !== undefined && !["playwright", "flutter", "kmp"].includes(adapter)) {
    throw new Error(`${sourceName}: adapter must be "playwright", "flutter" or "kmp"`);
  }
  // Flutter の runner は Dart の gherkin で feature を読む（キーワードの書式が Gherkin と違う）。
  const gherkin: GherkinFlavor = adapter === "flutter" ? "dart" : "js";
  const language = readString(fileConfig.language, "language");
  const specSources = readSpecSources(fileConfig.specSources, sourceName);
  return {
    repoRoot,
    manifestPath,
    pagesDir,
    candidateSuffix,
    featuresDir,
    implGlobs,
    implExcludeGlobs,
    specHeadingIgnore,
    strictUnregisteredImpl,
    strictUnregisteredSpecHeadings,
    strictFeatureLint,
    gherkin,
    language,
    configFile: source?.name,
    unknownConfigKeys: source === null ? [] : collectUnknownConfigKeys(source.config),
    ...(specSources.length > 0 ? { specSources } : {}),
  };
};
