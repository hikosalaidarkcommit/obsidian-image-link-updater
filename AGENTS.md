# AGENTS.md — Working Rules for This Repository

Rules for any automated agent or human contributor changing this codebase.
They exist so the release pipeline cannot ship something the Obsidian
Community review would reject.

## Mandatory closed loop

1. **Before** changing code, run `npm ci` once if `package-lock.json` changed.
2. **After every code change**, run the single gate:

   ```bash
   npm run verify
   ```

   `verify` runs `review:gate` (official Obsidian ESLint, **zero warnings**),
   then `package` (full vitest suite + `tsc --noEmit` + production build +
   deterministic zip + release-artifact verification), then `sbom`.
   **A non-zero exit means the work is not done.** There is no partial pass.
3. **The final verifier must independently re-run `npm run verify`** on the
   committed tree. Do not trust a report from the change author, including
   pasted output — re-run it yourself.
4. If a shell is unavailable, mark the task **BLOCKED** and say which gate
   could not be run. Never claim a gate passed without its output. No output
   means no evidence; absence of output is `BLOCKED`, not success.

## No suppressions

- **No `eslint-disable`** (block or line), no `@ts-ignore`, no
  `@ts-expect-error`, no rule turned `off` in `eslint.config.mjs` to hide a
  finding — unless a reviewer explicitly approves it in the change record.
- No `as any` / `as unknown as` to silence type-aware lint rules.
- Fix the code, not the linter.
- These rules are machine-enforced by `tests/contracts/no-suppressions.test.ts`,
  which scans `main.ts`, `src/**` and `e2e/**`.
- **Boundary for unit tests.** `tests/**` is outside that scan on purpose:
  Obsidian's `App`/`Editor` cannot be constructed for real, so partial doubles
  need a cast. Keep each one inside a single named factory (e.g.
  `createMockApp()`), never sprinkled through test bodies — a cast in a test is
  a statement about the double's shape, and it should be stated once.

## Hard red lines (from the Obsidian Community review)

These are the findings that actually blocked past submissions. Regressing any
of them fails review, so they are non-negotiable:

- **No full-vault enumeration.** The plugin is metadata-cache driven and must
  never call `getMarkdownFiles` or `getFiles` to list vault contents. Updates
  are targeted through the metadata cache (`resolvedLinks`). A vault-wide scan
  is both a Community-review finding and a performance hazard.
- **No bare `setTimeout()` for delays.** Use `window.setTimeout()` so timers
  work in popout windows. The Obsidian lint rule catches this; do not work
  around it.
- **No `innerHTML` / `outerHTML`** for rendering — build DOM nodes.
- `tests/contracts/docs-integrity.test.ts` keeps the docs from advertising
  vault-wide enumeration and from quoting a stale version.

## Scope discipline

- The plugin only rewrites links **inside the user's vault** in response to
  Obsidian's own rename/move events. Never add remote calls, telemetry, or
  analytics.
- **Never touch a real user vault** during development, tests, or debugging.
  E2E runs only against the committed sandbox copies under `e2e/vault-minimal`
  (and `e2e/vault-fixture`, which is a gitignored reference snapshot). Do not
  point a test run at the user's live vault.
- Never commit credentials, tokens, absolute machine paths, or private vault
  content.
- Do not edit `package.json` scripts from a task that is not about tooling;
  the gate commands are a fixed interface.

## Versioning

- Bump `manifest.json`, `package.json`, `package-lock.json`, and append to
  `versions.json` **together**, plus a `CHANGELOG.md` section for the version.
  All five must agree on the same version number.
- **Never rewrite a published `versions.json` mapping.** Append only.
- Release notes come from the matching `CHANGELOG.md` section.
- The release tag is the bare version (`1.3.20`), pushed only after
  `npm run verify` passes on the committed tree; the release workflow triggers
  on any tag matching `*.*.*`. Annotated tags are preferred, but existing
  releases are a mix of annotated and lightweight tags — do not rewrite one.
  Release assets are exactly `main.js` + `manifest.json` (plus `styles.css`
  only if the plugin ever ships one) — no zip.

## E2E safety boundary

- E2E (`npm run test:e2e`, wdio + real Obsidian) is an **advisory** check, run
  locally before a release. It is deliberately not in CI (see
  [docs/VERIFICATION.md](docs/VERIFICATION.md)).
- It operates only on the sandbox vault copies under `e2e/`. Do not widen that
  scope to the user's real vault.

## Reference

- Verification harness details and command matrix:
  [docs/VERIFICATION.md](docs/VERIFICATION.md).
