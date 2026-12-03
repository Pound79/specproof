import path from "node:path";
import { isScalar, parseDocument, visit } from "yaml";
import { readRegularFile } from "./bounded-read.js";
import { printable } from "./display-text.js";
import { featureIdentity } from "./feature-identity.js";
import { resolveWithinRoot } from "./resolve.js";
import { formatStaticDone, type FeatureScenarios, type StatsReport } from "./stats.js";

interface Target {
  partition: string;
  tag: string;
  expected: number;
}
interface Assignment {
  feature: string;
  line: number;
  tags: string[];
  cases: number;
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const invalid = () => new Error("Invalid CI target declaration");
const validName = (name: unknown): name is string =>
  typeof name === "string" && name.length > 0 && printable(name) === name;

export async function readCiTargets(root: string, relativePath: string) {
  if (path.isAbsolute(relativePath) || path.win32.isAbsolute(relativePath)) {
    throw new Error("--ci-targets requires a repository-relative file");
  }
  const file = resolveWithinRoot(root, relativePath);
  const bytes = await readRegularFile(file, 1024 * 1024, {
    tooLarge: () => new Error("CI target file exceeds 1 MiB"),
    notRegular: () => new Error("CI targets must be a regular file"),
  }).catch(() => {
    throw new Error("Cannot read CI target declaration (regular file, at most 1 MiB)");
  });
  let value: unknown;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    value = JSON.parse(text);
    // JSON.parse は同じキーを黙って上書きする。失われた割当を一致と判定しない。
    const document = parseDocument(text, {
      schema: "json",
      prettyErrors: false,
      uniqueKeys: false,
    });
    if (document.errors.length) throw invalid();
    // 大きな区分でも、キーごとに先行する全キーと比較しない。
    visit(document, {
      Map(_, map) {
        const keys = new Set<string>();
        for (const pair of map.items) {
          if (!isScalar(pair.key) || typeof pair.key.value !== "string" || keys.has(pair.key.value))
            throw invalid();
          keys.add(pair.key.value);
        }
      },
    });
  } catch {
    throw invalid();
  }
  if (
    !object(value) ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.features) ||
    !object(value.partitions)
  ) {
    throw invalid();
  }
  const features = new Set<string>();
  for (const name of value.features) {
    if (!validName(name) || !name.endsWith(".feature") || /[/\\]/u.test(name) || features.has(name))
      throw invalid();
    features.add(name);
  }
  const targets = new Map<string, Target[]>();
  for (const [partition, spec] of Object.entries(value.partitions)) {
    if (!validName(partition) || !object(spec) || !object(spec.tags)) throw invalid();
    for (const [tag, expected] of Object.entries(spec.tags)) {
      if (
        !validName(tag) ||
        !/^@[^\s@]+$/u.test(tag) ||
        typeof expected !== "number" ||
        !Number.isSafeInteger(expected) ||
        expected < 1
      )
        throw invalid();
      const target = { partition, tag, expected };
      const entries = targets.get(tag);
      if (entries) entries.push(target);
      else targets.set(tag, [target]);
    }
  }
  return { features, targets };
}

/**
 * 実体での重複排除の前に呼ぶ。排除後は別実体の同名ファイルが消え、曖昧さを検出できない。
 * 同名・同一実体（リンク）は許し、同名・別実体は失敗させる。欠落した参照は欠落として別に報告する。
 */
export function assertUnambiguousCiFeatures(
  repoRoot: string,
  paths: readonly string[],
  names: ReadonlySet<string>,
): void {
  const identities = new Map<string, string>();
  for (const relPath of paths) {
    const name = path.posix.basename(relPath);
    if (!names.has(name)) continue;
    const identity = featureIdentity(repoRoot, relPath);
    if (identity === undefined) continue;
    const known = identities.get(name);
    if (known !== undefined && known !== identity) {
      throw new Error("CI target feature basename is ambiguous");
    }
    identities.set(name, identity);
  }
}

export function compareCiTargets(
  features: FeatureScenarios[],
  plan: Awaited<ReturnType<typeof readCiTargets>>,
  missingInputs: string[],
) {
  const actual = new Map<Target, number>();
  const seen = new Set<string>();
  const unlistedFeatures: string[] = [];
  const unregistered: Assignment[] = [],
    overlaps: Assignment[] = [];
  let totalCases = 0,
    registeredCases = 0,
    unregisteredCases = 0;
  for (const { domain, scenarios } of features) {
    const name = path.posix.basename(domain);
    const listed = plan.features.has(name);
    if (listed && seen.has(name)) throw new Error("CI target feature basename is ambiguous");
    seen.add(name);
    const before = totalCases;
    for (const scenario of scenarios) {
      if (
        scenario.effectiveStateTags?.some((tag) =>
          ["@draft", "@human", "@out-of-scope"].includes(tag),
        )
      )
        continue;
      if (!scenario.caseGroups) throw new Error("CI comparison requires per-Examples tag groups");
      for (const group of scenario.caseGroups) {
        if (group.cases === 0) continue;
        totalCases += group.cases;
        const matches = listed ? group.tags.flatMap((tag) => plan.targets.get(tag) ?? []) : [];
        for (const match of matches) actual.set(match, (actual.get(match) ?? 0) + group.cases);
        if (matches.length === 1) registeredCases += group.cases;
        else {
          const row = {
            feature: domain,
            line: scenario.line,
            tags: group.tags,
            cases: group.cases,
          };
          if (matches.length > 1) overlaps.push(row);
          else {
            unregisteredCases += group.cases;
            unregistered.push(row);
          }
        }
      }
    }
    if (!listed && totalCases > before) unlistedFeatures.push(domain);
  }
  const countMismatches = [...plan.targets.values()]
    .flat()
    .map((target) => ({ ...target, actual: actual.get(target) ?? 0 }))
    .filter((target) => target.expected !== target.actual);
  const duplicateAssignments = [...plan.targets]
    .filter(([, assignments]) => assignments.length > 1)
    .map(([tag, assignments]) => ({
      tag,
      partitions: assignments.map((target) => target.partition),
    }));
  const missingFeatures = [...plan.features].filter((name) => !seen.has(name));
  const matches =
    registeredCases === totalCases &&
    !countMismatches.length &&
    !duplicateAssignments.length &&
    !missingFeatures.length &&
    !missingInputs.length;
  return {
    matches,
    totalCases,
    registeredCases,
    unregisteredCases,
    unregistered,
    unlistedFeatures,
    missingFeatures,
    missingInputs,
    countMismatches,
    duplicateAssignments,
    overlaps,
  };
}

export function formatCiTargets(report: ReturnType<typeof compareCiTargets>): string {
  return [
    `CI target registration (static): ${report.registeredCases}/${report.totalCases} cases uniquely assigned; ${report.unregisteredCases} unregistered.`,
    ...report.unregistered.map(
      (r) => `  Unregistered: ${r.feature}:${r.line} ${r.tags.join(" ")} (${r.cases} cases)`,
    ),
    ...report.overlaps.map(
      (r) => `  Overlap: ${r.feature}:${r.line} ${r.tags.join(" ")} (${r.cases} cases)`,
    ),
    ...report.missingInputs.map((file) => `  Missing specification input: ${file}`),
    ...report.missingFeatures.map((file) => `  Missing declared feature: ${file}`),
    ...report.countMismatches.map(
      (t) => `  Count mismatch: ${t.partition} ${t.tag} declared ${t.expected}, found ${t.actual}`,
    ),
    ...report.duplicateAssignments.map(
      (t) => `  Duplicate selector: ${t.tag} in ${t.partitions.join(", ")}`,
    ),
  ]
    .map(printable)
    .join("\n");
}

/**
 * PR由来の値をHTML・Markdownとして解釈させず、Actionsの1MiB制限に余裕を持たせる。
 * --strict の終了コードは登録差と静的 done の両方で決まるため、両方の判定を一覧の打ち切りより前に示す。
 */
export function formatCiSummary(
  report: ReturnType<typeof compareCiTargets>,
  stats: StatsReport,
): string {
  const verdict = (pass: boolean) => (pass ? "PASS" : "FAIL");
  const header = [
    `Registration check: ${verdict(report.matches)}`,
    `Static done check: ${verdict(stats.done)}`,
    ...formatStaticDone(stats),
    "",
  ];
  const rows = formatCiTargets(report).split("\n");
  const escape = (line: string) =>
    line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const visible = rows
    .slice(0, 150)
    .map((row) => escape(row.length <= 512 ? row : row.slice(0, 511) + "…"));
  if (visible.length < rows.length) visible.push("More entries in --json.");
  return (
    "### CI target registration\n\n<pre>" +
    [...header.map(escape), ...visible].join("\n") +
    "</pre>"
  );
}
