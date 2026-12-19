#!/usr/bin/env node
/**
 * Release artifact verifier. Usage: node scripts/verify-release.mjs [zip-path]
 *
 * Prints one PASS/FAIL line per invariant and exits 1 if any check fails, so
 * the caller's exit code — not prose — decides whether the artifact is shippable.
 *
 * Checks:
 *  1. The zip contains EXACTLY main.js and manifest.json at the root, with flat
 *     paths (this plugin ships no styles.css).
 *  2. The zip file name is <manifest.id>-<manifest.version>.zip.
 *  3. manifest.json inside the zip is byte-identical to the root copy, and
 *     main.js has the same SHA-256 as the root copy.
 *  4. Manifest contract: id / semver version / semver minAppVersion present,
 *     isDesktopOnly === true, package.json and versions.json agree.
 *  5. Bundle regression guards: no vault-enumeration APIs (the plugin must stay
 *     metadata-cache driven) and the normalize-image-links command shipped.
 */
import { execFileSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

const WHITELIST = ["main.js", "manifest.json"];

const rootManifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
const defaultZip = path.join("release", `${rootManifest.id}-${rootManifest.version}.zip`);
const zipPath = process.argv[2] ?? defaultZip;

if (!fs.existsSync(zipPath)) {
  console.error(`VERIFY FAILED: artifact not found: ${zipPath}`);
  process.exit(2);
}

let failures = 0;
function check(ok, label, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const unzipEntry = (entry) =>
  execFileSync("unzip", ["-p", zipPath, entry], { maxBuffer: 64 * 1024 * 1024 });

// --- 1. entry whitelist and flat layout ------------------------------------
const entries = execFileSync("zipinfo", ["-1", zipPath])
  .toString()
  .trim()
  .split("\n")
  .filter(Boolean)
  .sort();

check(
  entries.join(",") === [...WHITELIST].sort().join(","),
  "zip contains exactly main.js + manifest.json at root",
  entries.join(", ")
);
check(
  entries.every((e) => !e.includes("/")),
  "flat path structure (manual-install ready)"
);

// --- 2. artifact name contract --------------------------------------------
const expectedName = `${rootManifest.id}-${rootManifest.version}.zip`;
check(
  path.basename(zipPath) === expectedName,
  "zip name matches <plugin-id>-<version>.zip",
  path.basename(zipPath)
);

// --- 3. byte equality with the repo root ----------------------------------
const zipManifestBuf = unzipEntry("manifest.json");
const rootManifestBuf = fs.readFileSync("manifest.json");
check(zipManifestBuf.equals(rootManifestBuf), "manifest.json byte-identical to root");

const zipMainHash = sha256(unzipEntry("main.js"));
const rootMainHash = sha256(fs.readFileSync("main.js"));
check(
  zipMainHash === rootMainHash,
  "main.js sha256 matches root",
  zipMainHash.slice(0, 16)
);

// --- 4. manifest contract --------------------------------------------------
const m = JSON.parse(zipManifestBuf.toString("utf8"));
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const versions = JSON.parse(fs.readFileSync("versions.json", "utf8"));
const SEMVER = /^\d+\.\d+\.\d+$/;

check(typeof m.id === "string" && m.id.length > 0, "manifest.id present", m.id);
check(SEMVER.test(m.version ?? ""), "manifest.version is semver", m.version);
check(SEMVER.test(m.minAppVersion ?? ""), "manifest.minAppVersion is semver", m.minAppVersion);
check(m.isDesktopOnly === true, "manifest.isDesktopOnly === true");
check(m.version === pkg.version, "manifest.version === package.json version");
check(
  versions[m.version] === m.minAppVersion,
  `versions.json["${m.version}"] === manifest.minAppVersion`
);

// --- 5. bundle regression guards ------------------------------------------
const bundle = unzipEntry("main.js").toString("utf8");

// The plugin must stay metadata-cache driven: full-vault enumeration is a
// Community-review finding and a performance hazard. Built from fragments so
// this script never matches itself if it is ever scanned.
const enumerators = ["get" + "MarkdownFiles", "get" + "Files"];
for (const sym of enumerators) {
  check(!bundle.includes(sym), `main.js has no vault-enumeration call '${sym}'`);
}

check(
  bundle.includes("normalize-image-links"),
  "main.js ships the normalize-image-links command"
);

const stats = fs.statSync(zipPath);
console.log(`\nartifact: ${zipPath} (${stats.size} bytes)`);
console.log(failures === 0 ? "VERIFY OK" : `VERIFY FAILED: ${failures} check(s)`);
process.exit(failures === 0 ? 0 : 1);
