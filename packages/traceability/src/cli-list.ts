#!/usr/bin/env node
import { readdir } from "node:fs/promises";
import { resolveWithinRoot } from "./resolve.js";
import { buildDomainList, formatDomainList } from "./list.js";
import { loadManifest } from "./manifest.js";
import { discoverConfig } from "./config.js";
import { parseCliArgs, runCli } from "./cli-args.js";
import { printJson, printText } from "./output.js";
import { printable } from "./display-text.js";

const main = async (): Promise<void> => {
  const { flags, manifest, root, pagesDir, candidateSuffix } = parseCliArgs(
    process.argv.slice(2),
    "list",
  );
  const config = discoverConfig({ manifest, root, pagesDir, candidateSuffix });
  const loaded = await loadManifest(config.manifestPath);

  // Candidate discovery only runs when a pages directory is configured;
  // without it the report shows registered domains and an empty candidate list.
  let pageFileNames: string[] = [];
  if (config.pagesDir) {
    const { pagesDir: configuredPagesDir } = config;
    // 既定のエラーは実行環境の絶対パスを含む（公開の CI ログに出る）。設定の値で知らせる。
    // page object を持たない構成はキーを書かないのが正しい設定なので、その直し方も添える。
    const dirents = await readdir(resolveWithinRoot(config.repoRoot, configuredPagesDir), {
      withFileTypes: true,
    }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      throw new Error(
        `pages directory ${printable(JSON.stringify(configuredPagesDir))} (layout.pagesDir or --pages-dir) is not a directory in the repository. If the suite has no page objects, remove layout.pagesDir (and --pages-dir) to skip candidate discovery`,
      );
    });
    pageFileNames = dirents.filter((dirent) => dirent.isFile()).map((dirent) => dirent.name);
  }

  const domainList = buildDomainList(loaded, pageFileNames, {
    pagesDir: config.pagesDir,
    candidateSuffix: config.candidateSuffix,
  });

  if (flags.has("--json")) {
    printJson(domainList);
    return;
  }

  printText(formatDomainList(domainList));
};

runCli("traceability list", main);
