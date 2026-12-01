# CLAUDE.md - DocSpace load tests

k6 load tests of ONLYOFFICE DocSpace: nine user journeys (`src/journeys/j1..j9`) driven through the
generated TypeScript SDK `@onlyoffice/docspace-api-sdk` 4.1.0, bundled by esbuild into
`dist/main.js`. `README.md` is the reference for every variable, journey, profile, the Grafana
stack and CI; read the section you need there instead of guessing. `docs/rewrite-plan.md` holds
the design decisions and open questions.

## Running a load test

Use the `run-load` skill (`/run-load`). It asks for the stand, the profile, the journeys and the
load, checks the stand (and starts a throw-away `integration-test` stand when that one was
chosen and none runs), optionally starts Grafana, runs k6 and reports the result. Run by hand,
the steps are in README "Run" and "Metrics in Grafana".

Where a run may go:

- **A stand the user named or started for this run.** A local server stack is started from the
  server checkout (`../../server`) with
  `dotnet run --project common/ASC.AppHost --launch-profile <profile>`; the profiles are compared
  in the `run-load` skill. Ask before sending load to any other portal: a shared stand serves
  other people, and the suite creates accounts there (with welcome letters) and fills their
  My documents.
- **Never** a production portal.

## Before a commit

Run what CI (`.gitea/workflows/check.yaml`) runs; all must pass:

```bash
npm run typecheck
npm run bundle
for p in smoke load stress soak spike; do k6 inspect -e PROFILE=$p dist/main.js > /dev/null && echo "$p ok"; done
npm run coverage
```

`npm run coverage` also fails when a journey's `pauses` in `src/journeys/index.ts` differ from the
`think()` calls of its file, or a new operation is missing from `OPERATIONS` in
`src/thresholds.ts` (README "Coverage").

## Conventions

- **Settings come from environment variables only**, read in `src/lib/config.ts` with both bounds;
  a new variable gets a row in README "Variables" in the same change.
- **A journey sends only what a real client sends.** Before changing how a journey calls the API
  (part sizes, order, parameters), check what the web client does (`../../client/packages/client`):
  the upload in parts is cut by the portal's `chunkUploadSize` exactly like the client, because
  smaller parts make the portal store truncated files.
- **Titles are the contract with `setup()`'s cleanup** (`src/lib/names.ts`): seeded entries are
  never changed by a journey; transient ones carry a transient prefix so a failed iteration's
  leftovers are deleted on the next run.
- **Every journey waits for the background operations it starts** (`src/lib/ops.ts`) and leaves
  the account as it found it, so a long soak run does not grow the data.
- **The README follows the code.** A change of behaviour, a variable, a threshold or a profile
  updates the README in the same commit; every number written there is the one the code uses.
- **Product defects are not described in public texts** (README, commit messages) beyond what a
  user of the suite needs to know; report them to the server team instead.
- `dist/` and `node_modules/` are build output; never edit them. The SDK is the packed
  `onlyoffice-docspace-api-sdk-4.1.0.tgz`; a new SDK version replaces that file and the version in
  `package.json` and README together.
- Line endings are LF. Commit messages and PRs carry no AI attribution (no co-author trailer, no
  "Generated with" line).
