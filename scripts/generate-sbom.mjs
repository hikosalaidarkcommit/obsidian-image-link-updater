#!/usr/bin/env node
/**
 * Generate a CycloneDX SBOM for the production dependency set.
 *
 * Output: release/sbom.cdx.json — a generated artifact, never committed
 * (release/ is gitignored). package-lock.json stays the source of truth and the
 * SBOM is regenerated from it on every run.
 *
 * Safety: fails if the SBOM would embed a local absolute path (e.g. $HOME), so
 * no machine-specific information can leak into a published artifact.
 */
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

fs.mkdirSync("release", { recursive: true });

const raw = execFileSync(
  "npm",
  ["sbom", "--sbom-format", "cyclonedx", "--omit", "dev"],
  { maxBuffer: 16 * 1024 * 1024 }
).toString("utf8");

const home = os.homedir();
if (home && raw.includes(home)) {
  console.error("SBOM FAILED: output contains the local home directory path");
  process.exit(1);
}

const sbom = JSON.parse(raw);
const outPath = path.join("release", "sbom.cdx.json");
fs.writeFileSync(outPath, JSON.stringify(sbom, null, 2) + "\n");

console.log(
  `SBOM OK: ${sbom.bomFormat} ${sbom.specVersion}, ` +
    `${sbom.components?.length ?? 0} components -> ${outPath}`
);
