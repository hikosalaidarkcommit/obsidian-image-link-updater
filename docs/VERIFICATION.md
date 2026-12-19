# Verification Harness

Single source of truth for how this repository is verified. Any change — code,
tests, docs, metadata — is accepted only when the gates below pass on the
committed tree.

## The one command

```bash
npm run verify
```

`verify` chains the whole mandatory harness:

| Step | Command | What it proves |
|---|---|---|
| 1 | `npm run review:gate` → `eslint . --max-warnings=0` | Official `eslint-plugin-obsidianmd` recommended config (ESLint core + typescript-eslint type-checked + Obsidian rules) reports **0 errors and 0 warnings**. Catches the review red lines: bare `setTimeout()`, `innerHTML`, unsafe casts. |
| 2 | `npm run package` | Full vitest suite, `tsc --noEmit` typecheck, esbuild production bundle, deterministic zip of `main.js` + `manifest.json`, and release-artifact verification (version consistency, freshness, whitelist). |
| 3 | `npm run sbom` | CycloneDX SBOM of the production dependency set; fails closed on local-path leakage. |

A non-zero exit from any step means the work is not done. See
[AGENTS.md](../AGENTS.md) for the working rules that surround this command.

## Command matrix

| Command | Purpose |
|---|---|
| `npm ci` | Locked install from `package-lock.json` — the only install used by CI. |
| `npm run review:gate` | **Required gate**: ESLint with `--max-warnings=0`. |
| `npm test` | vitest unit + contract suite (plugin logic, contracts). |
| `npx tsc --noEmit` | Typecheck the whole project. |
| `npm run build` | esbuild production bundle → `dist/main.js`, copied to `main.js`. |
| `node scripts/prepare-release.mjs` | Version consistency (`manifest`/`package`/`versions`), artifact freshness, `release/<id>/` folder + zip. |
| `npm run package` | Tests + typecheck + build + deterministic zip + artifact verification. |
| `npm run sbom` | Generate the CycloneDX SBOM. |
| `npm run verify` | **All mandatory gates in one command.** |
| `npm run test:e2e` | Real-Obsidian E2E (wdio). **Advisory, local only** — see below. |

## Contract tests

These live in `tests/contracts/` and are ordinary vitest tests, so they run as
part of `npm test` inside `package`:

- `no-suppressions.test.ts` — shipped source (`src/**`, `main.ts`, `e2e/**`)
  contains no `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, or
  `as unknown as`.
- `docs-integrity.test.ts` — relative links in `README.md` and `docs/*.md`
  resolve; README quotes the manifest version; docs never advertise vault-wide
  enumeration.
- `plugin-identity.test.ts` — plugin id/name/metadata stay consistent with
  `manifest.json`.

## CI and release gates

- `.github/workflows/ci.yml` — on every push to `main` and every pull request:
  `npm ci`, `npm audit --omit=dev`, then `npm run verify`. Node is pinned to
  **22** and the token is read-only (`contents: read`).
- `.github/workflows/release.yml` — on a version tag (`*.*.*`): `npm ci`, then
  `npm run verify` **before** `actions/attest@v4` and the
  `softprops/action-gh-release@v2` upload. The attestation and the upload
  consume the same asset list (`steps.package.outputs.files`), so every
  published asset carries a build-provenance attestation. A release cannot
  bypass the lint/test/package gate.

## Why E2E is advisory (not in CI)

`npm run test:e2e` runs the plugin inside a **real Obsidian instance** driven by
wdio (Chromium + a downloaded Obsidian build). It covers Scenarios 1–9 in
`e2e/specs/image-link-updater.e2e.ts`, clipboard-paste routing, and
`normalize-image-links` idempotency — 13 tests across 3 spec files (8 + 3 + 2;
the clipboard cases are generated in a loop, so a static `it(` count under-reports
them). Verify by the wdio run summary, not by grepping the spec files.

It is deliberately **not** a CI gate:

- It needs a Chrome/Chromium binary and an Obsidian binary on the runner, which
  must be downloaded and are not guaranteed to be available or stable on
  hosted runners.
- It is timing-sensitive (Obsidian's metadata cache indexing, window focus), so
  it can be flaky on shared runners.

So it is an **advisory**, local, pre-release check — run it before cutting a
release, and treat a failure as a real signal to investigate. It is not an
omission from CI; it is a deliberate placement. E2E always runs against the
committed sandbox vault copies under `e2e/` — never a real user vault.

## Feedback loop: external review → permanent regression test

The Obsidian Community review is an external reviewer. When it reports a
finding, the response is to turn it into a **permanent** check in this repo so
it cannot come back:

1. Reproduce the finding locally.
2. Encode it as a test:
   - A rule the linter should catch → fix the source and confirm
     `npm run review:gate` fails without the fix.
   - A behavioural rule → a unit test in `tests/` (or a contract test in
     `tests/contracts/`).
   - A docs rule → a test in `docs-integrity.test.ts`.
3. Fix the code (never suppress — see `AGENTS.md`).
4. Re-run `npm run verify`.

Examples already landed from past reviews:

| Review finding | Permanent check |
|---|---|
| Missing JS lockfile | `package-lock.json` tracked; CI uses `npm ci`; `npm run package` reproducible. |
| Missing artifact attestation | `release.yml` runs `actions/attest@v4` before upload. |
| E2E lint warnings | source fixed; `review:gate` is zero-warning. |
| Vault enumeration flagged | metadata-cache driven updates; `docs-integrity` forbids advertising it. |

## Rule-drift response

`eslint-plugin-obsidianmd` and its bundled ESLint/typescript-eslint configs can
change between releases. When a dependency update introduces new findings:

1. Run `npm run review:gate` and read the actual rule output.
2. Fix each finding in source — never suppress.
3. Only pin a previous plugin version if a new rule version is itself broken;
   record the reason in `CHANGELOG.md`.
4. Re-run `npm run verify` and commit the toolchain bump together with the
   source fixes.

## Post-release check (Community Review)

After a release is published:

1. Open the Obsidian Community plugin page and read the review status and
   source-code scan results.
2. If the review reports a warning or error, treat it as a defect and feed it
   back through the loop above.
3. Record the outcome (version, date, status); do not rewrite published
   `versions.json` mappings.
