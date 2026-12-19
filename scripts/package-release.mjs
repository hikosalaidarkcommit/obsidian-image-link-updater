#!/usr/bin/env node
/**
 * Release packaging pipeline. Every step is a hard gate: the first non-zero
 * exit aborts the run, so "done" is decided by exit codes rather than opinion.
 *
 *   1. version contract  manifest / package.json / versions.json agree,
 *                        minAppVersion is semver, plugin is desktop-only
 *   2. npm test          vitest unit + contract suite
 *   3. npm run build     esbuild bundle -> dist/main.js -> main.js
 *   4. prepare-release   reuses scripts/prepare-release.mjs: version +
 *                        artifact-freshness checks, staging copy, zip
 *   5. verify-release    whitelist, flat layout, sha256 vs root, manifest
 *                        contract, bundle regression guards
 *
 * Output artifact: release/<plugin-id>-<version>.zip containing exactly a flat
 * main.js + manifest.json (this plugin ships no styles.css), ready to unzip
 * into <vault>/.obsidian/plugins/<plugin-id>/.
 *
 * WHY E2E IS DELIBERATELY NOT A GATE
 * ----------------------------------
 * `npm run test:e2e` drives a real Obsidian instance plus Chrome through
 * WebdriverIO. It downloads a pinned Obsidian build and a matching ChromeDriver
 * on first run, takes minutes, needs a display/GPU path, and is flaky on shared
 * CI runners. Making packaging depend on it would gate a release on browser
 * download availability rather than on the code. E2E therefore stays a
 * separate, manually-run verification step; this pipeline depends only on
 * hermetic, deterministic checks.
 */
import { execFileSync, execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

const TOTAL_STEPS = 5;

function fail(msg) {
  console.error(`\nPACKAGE FAILED: ${msg}`);
  process.exit(1);
}

function stepLabel(n, label) {
  console.log(`\n=== [${n}/${TOTAL_STEPS}] ${label} ===`);
}

/** Run an npm script with inherited stdio; execSync throws on non-zero exit. */
function npmRun(script) {
  execSync(`npm run ${script}`, { stdio: "inherit" });
}

// ---------------------------------------------------------------------------
// 1. version contract (fails before any expensive work)
// ---------------------------------------------------------------------------
stepLabel(1, "version contract");

const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const versions = JSON.parse(fs.readFileSync("versions.json", "utf8"));

const SEMVER = /^\d+\.\d+\.\d+$/;

if (typeof manifest.id !== "string" || manifest.id.length === 0) {
  fail("manifest.json is missing a plugin id");
}
if (!SEMVER.test(manifest.version ?? "")) {
  fail(`manifest.version is not semver: ${manifest.version}`);
}
if (!SEMVER.test(manifest.minAppVersion ?? "")) {
  fail(`manifest.minAppVersion is not semver: ${manifest.minAppVersion}`);
}
if (pkg.version !== manifest.version) {
  fail(`version mismatch: manifest ${manifest.version} != package.json ${pkg.version}`);
}
if (versions[manifest.version] !== manifest.minAppVersion) {
  fail(
    `versions.json["${manifest.version}"] (${versions[manifest.version]}) ` +
      `!= manifest.minAppVersion (${manifest.minAppVersion})`
  );
}
if (manifest.isDesktopOnly !== true) {
  fail("manifest.isDesktopOnly must be true (this plugin is desktop-only)");
}

console.log(
  `ok  ${manifest.id} ${manifest.version} (minApp ${manifest.minAppVersion}, desktop-only)`
);

// ---------------------------------------------------------------------------
// 2. tests  3. build
// ---------------------------------------------------------------------------
stepLabel(2, "npm test");
npmRun("test");

stepLabel(3, "npm run build");
npmRun("build");

// ---------------------------------------------------------------------------
// 4. package (reuses the existing prepare-release script)
// ---------------------------------------------------------------------------
stepLabel(4, "prepare-release");
execFileSync(process.execPath, [path.join("scripts", "prepare-release.mjs")], {
  stdio: "inherit",
});

// ---------------------------------------------------------------------------
// 5. verify the packaged artifact
// ---------------------------------------------------------------------------
stepLabel(5, "verify-release");

const zipPath = path.join("release", `${manifest.id}-${manifest.version}.zip`);
if (!fs.existsSync(zipPath)) {
  fail(`expected artifact was not produced: ${zipPath}`);
}

execFileSync(process.execPath, [path.join("scripts", "verify-release.mjs"), zipPath], {
  stdio: "inherit",
});

console.log(`\nPACKAGE OK: ${zipPath}`);
