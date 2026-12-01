# DocSpace load tests

k6 scripts that run DocSpace user journeys through the generated TypeScript SDK
(`@onlyoffice/docspace-api-sdk` 4.1.0). The plan of the rewrite is in
[docs/rewrite-plan.md](docs/rewrite-plan.md). The scripts that came before it (webpack build,
nconf configuration, Python launchers, SDK 3.6.0) were removed on 2026-11-21; they are in the git
history.

| Path | What it holds |
|------|---------------|
| `src/` | k6 code: entry point, journeys, profiles, thresholds, helpers |
| `assets/` | the files the upload journey sends |
| `tools/` | `coverage.mjs`, the API coverage report |
| `monitoring/` | Prometheus + Grafana with the "DocSpace load" dashboard |
| `.gitea/workflows/` | CI: `check.yaml` on every push, `load.yaml` started by hand |
| `build.mjs` | the esbuild bundle into `dist/` |
| `docs/` | the rewrite plan |

## Run

Prerequisites: Node 22+, [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/)
(`winget install GrafanaLabs.k6`, `brew install k6`) and a running portal, e.g. the local Aspire stand.

```bash
npm install
npm run bundle                       # src/ -> dist/main.js
k6 run -e PROFILE=smoke dist/main.js
```

`BASE_URL` defaults to `http://localhost:8092`, the router of a development run of the server's
AppHost (`--launch-profile development`). Its `integration-test` profile, outside the docker
mode, publishes the router on a free port from 20000..32000 instead, so that runs from several
checkouts can live side by side (`HostPorts` in `common/ASC.AppHost/Configuration`). The
AppHost prints the port at its start, in the line
`Host ports of this run (fixed -> used): ... 8092 -> <port> ...`; pass it as
`-e BASE_URL=http://localhost:<port>`.

A fresh portal that still shows the setup wizard needs no credentials: `setup()` completes the
wizard with `ADMIN_EMAIL`/`ADMIN_PASSWORD`, or with `admin@stress.example.com` /
`Stress-Admin-2026` when they are not set (`src/lib/portal.ts`); the password also works in the
browser. A portal that has passed the wizard needs `ADMIN_EMAIL` and `ADMIN_PASSWORD` of one of
its DocSpace admins.

`npm run smoke` does the bundle and the k6 run; pass the variables through the environment
(`K6_` prefix is not needed: k6 reads `__ENV` from the process environment).

`npm run typecheck` checks `src/` with `src/tsconfig.json`.

k6 exits with code 99 when a threshold fails. When `setup()` throws, k6 2.4 exits with code 127
(an uncaught error of the async `setup()` the suite has; a synchronous `setup()` that throws gives
107); the message names the reason (the admin cannot sign in, a pool account cannot be created or
sign in, My documents cannot be listed, a selected journey has no room admin or no public room
link).

## Variables

| Variable | Default | Meaning |
|----------|---------|---------|
| `BASE_URL` | `http://localhost:8092` | portal root (the local Aspire router by default) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | the defaults above | DocSpace admin who creates the user pool; on a portal in the setup wizard, the admin the wizard gets |
| `PROFILE` | `smoke` | `smoke`, `load`, `stress`, `soak`, `spike` (`src/profiles.ts`) |
| `JOURNEYS` | all | comma-separated ids, e.g. `j1,j2` |
| `USERS` | 5 | size of the user pool; VU n works as user `(n-1) mod USERS` |
| `MANAGERS` | 2 | room admins of the pool (`<prefix>.manager.<n>@<domain>`) for j7 and j9 |
| `USER_PREFIX`, `USER_EMAIL_DOMAIN` | `stress.user`, `stress.example.com` | pool emails: `<prefix>.<n>@<domain>` |
| `USER_PASSWORD` | `Stress-Test-2026` | password of the pool accounts |
| `SEED_FOLDERS`, `SEED_FILES` | 5, 10 | folders and documents each pool user gets in My documents; both 0 = no seeding, no cleanup, no public room (so no j8) |
| `THINK_MIN`, `THINK_MAX` | 1, 3 | pause between actions, seconds |
| `RATE` | 5 | target iterations per second of load/soak; stress goes up to 3x, spike to 4x |
| `DURATION` | `30m` | plateau of load, whole length of soak |
| `MAX_VUS` | 0 | VU limit of the arrival-rate profiles; 0 = sized from the journeys (below) |
| `SETUP_TIMEOUT` | estimated | `setup()` time limit, a k6 duration (below) |
| `OP_TIMEOUT`, `OP_POLL` | 120, 0.5 | how long a journey waits for a background file operation, and the longest pause between two polls, seconds |

**VU pool.** An arrival-rate profile needs about rate x iteration length busy VUs; an iteration that
finds no free VU is dropped and fails the `dropped_iterations` threshold. Every journey states its
pauses and a rough busy time (`pauses`, `busySeconds` in `src/journeys/index.ts`; the coverage tool
checks the pauses against the code). `pauses` counts every `think()` on the journey's full path,
including the conditional ones (j2's next page, j7's public-room step), so the estimate errs high.
From them the suite takes the mean iteration length of the selected mix at the mean think time,
multiplies it by the profile's peak rate and by 1.5, and allocates that many VUs before the start. `setup()` prints the estimate, and warns when an explicit
`MAX_VUS` is below it.

**setup() time.** `setup()` prepares one account after another. Without `SETUP_TIMEOUT` the limit
assumes 6 + `SEED_FOLDERS` + `SEED_FILES` requests per user and 8 per manager, 0.5 s each, doubled,
and never below 10 minutes.

## Accounts and data

The pool accounts are created once (`addMember` with the password) and reused by later runs; their
seeded data is reused too. Creating them sends the usual welcome letters. A manager the portal can
only create as a User (no free paid seat) is left out with a warning; a run of j7 or j9 without any
manager stops in `setup()`. Several VUs may work as one account (`USERS` below the VU count is the
default); the journeys are written for that (next paragraph).

Titles tell the suite's entries apart (`src/lib/names.ts`). Seeded entries (`Folder …`,
`Document …`) are created by `setup()` and changed by no journey, and a journey that reads "some
folder" or "some document" picks only them. Transient entries (`Upload …`, `Work …`, `Draft …`,
`Report …`, `Room …`) live for one iteration. On every run with seeding on, `setup()` goes through
the pool users one by one: it deletes for good the transient entries a failed iteration left in
My documents, empties the Trash when it holds anything, and then tops the seed up; leftovers do
not count as seeded data. After the users it deletes the transient rooms j7 left, as each manager.

`setup()` also keeps one public room, "Stress public room" (`src/lib/rooms.ts`): three documents,
every pool account a member, and the request token of its primary external link for j8. A public
room takes users only as room manager or content creator, so the pool joins as content creators;
no journey writes to it. It is found by title and reused, so every pool user sees at least this
room in the Rooms section. Only j8 needs it: when the portal refuses to create public rooms, or
to add the pool, `setup()` warns and goes on (j7 then creates collaboration rooms only), and stops
only when j8 is selected and there is no room link.

Sessions: j1 signs out at the end of every iteration, which ends the session its sign-in opened.
`setup()` signs every pool account and the admin in once per run and keeps those sessions for the
journeys; `logout` cannot end them, because it ends only the session of the cookie it receives.

## Journeys

| Id | Journey | File |
|----|---------|------|
| j1 | sign-in, start page, sign-out | `src/journeys/j1-sign-in.ts` |
| j2 | navigation and listings | `src/journeys/j2-navigation.ts` |
| j3 | search by title: My documents, rooms | `src/journeys/j3-search.ts` |
| j4 | upload in one request or in parts, then deleted for good | `src/journeys/j4-upload.ts` |
| j5 | file card, editor configuration, presigned download, history | `src/journeys/j5-open-download.ts` |
| j6 | create, rename, copy, move, to Trash, deleted from the Trash | `src/journeys/j6-file-work.ts` |
| j7 | room admin: new room, two members invited, a document, the external link, archived and deleted | `src/journeys/j7-rooms.ts` |
| j8 | visitor without an account opens the shared public room by its link and downloads a document | `src/journeys/j8-external-link.ts` |
| j9 | room admin: people list, search, a profile by email | `src/journeys/j9-people.ts` |

j4, j6 and j7 wait for every background operation they start (`src/lib/ops.ts`): the first poll
goes out at once, the pause doubles from 50 ms up to `OP_POLL`, and three failed polls in a row
end the wait as a failure. The whole time from the start call to the end is the `op_completion`
trend, per operation. j4 sends the files of `assets/` (see `assets/README.md`) in one request each.

j4 cuts its upload in parts as the web client does: every part but the last is exactly the
portal's `chunkUploadSize` (files settings, 10 MB by default), so its upload in parts sends a file
of `chunkUploadSize` + 256 KB of zero bytes (`.bin`) in two parts. A smaller part size is no
option: the portal expects a session opened for fewer bytes than `chunkUploadSize` in one part,
and stores each part of such a session as a version of its own, so smaller parts would leave
truncated files. Each upload in parts sends about 10.3 MB, and each VU that runs j4 holds a 10 MB
part in memory.

What the journeys leave out, and why:

- People search as a User (j3): every people search and list refuses a User with 403; j9 searches
  as a room admin.
- Invitations (j9): `inviteUsers` creates pending accounts and sends letters on every call, and the
  portal limits its rate.
- `emptyTrash` (j6): with several VUs on one account, a call on an empty Trash queues nothing and
  answers with every delete operation of the account, taking the other VUs' results. j6 deletes
  its own folder from the Trash instead; only `setup()` empties the Trash.

## Metrics in Grafana

```bash
docker compose -f monitoring/docker-compose.yml up -d      # Prometheus :9095, Grafana :3030
```

Run k6 with the remote-write output, native histograms and a `testid` tag, by which the dashboard
picks the run:

```bash
K6_PROMETHEUS_RW_SERVER_URL=http://localhost:9095/api/v1/write K6_PROMETHEUS_RW_TREND_AS_NATIVE_HISTOGRAM=true k6 run -o experimental-prometheus-rw --tag testid=local-$(date +%Y%m%d-%H%M) -e PROFILE=load dist/main.js
```

```powershell
$env:K6_PROMETHEUS_RW_SERVER_URL = 'http://localhost:9095/api/v1/write'
$env:K6_PROMETHEUS_RW_TREND_AS_NATIVE_HISTOGRAM = 'true'
k6 run -o experimental-prometheus-rw --tag testid=local-$(Get-Date -Format yyyyMMdd-HHmm) -e PROFILE=load dist/main.js
```

The dashboard (`monitoring/grafana/dashboards/docspace-load.json`, Grafana anonymous as a viewer,
`admin`/`admin` to edit, bound to 127.0.0.1) shows requests per second, failed requests, checks,
VUs, iterations and dropped iterations; requests by journey; failures, p95 and p99 per operation;
the start-to-finish time of background operations (`op_completion`); iteration duration per
journey; failed checks by check; the p95 of every operation over the whole range. Its colours are a visual
aid; the pass/fail rules are the thresholds of `src/thresholds.ts`.

Why native histograms: the trend statistics of remote-write (`K6_PROMETHEUS_RW_TREND_STATS`) are
counted from the start of the run. In a probe on 2026-11-25, a value that was 1000 ms for 40 s and
then 100 ms for 60 s kept a p95 of 1.00 s to the end, while the native histogram's p95 over a 30 s
window fell to 0.10 s. The histograms also add up across series, so the p95 of an operation covers
all its requests, not the largest p95 among its series. Prometheus runs with
`--enable-feature=native-histograms` for them.

Checked on 2026-11-25 with a probe run of k6 2.4.0 into this stack: every dashboard query returns
data and the totals match the k6 summary. k6 2.4 warns that `experimental-prometheus-rw` is
deprecated and planned for removal in k6 v3, in favour of the OpenTelemetry output; the dashboard
queries the remote-write metric names and has to follow when the output changes.

Shares and counts of failures: the built-in `checks` metric arrives as a pass ratio counted from
the start of the run (a probe on 2026-11-25: checks that passed for 40 s and then only failed read
0.80, 0.67, 0.57, 0.50, never 0), so every check also counts into `check_evaluations` and
`check_failures` (`src/lib/verify.ts`). A counter series arrives only in flushes with new samples,
so `rate()` of a single failure is empty: the "Failed requests" and "Checks passed" stats are
totals over the range, and the failure panels show running totals, whose slope shows when they
fail.

k6 sends no `url`, `vu` or `iter` tag (`systemTags` in `src/main.ts`): a URL carries ids, and
every request would become its own series.

## CI

Gitea Actions, `.gitea/workflows/`:

- `check.yaml` (every push and pull request, and by hand): `npm ci`, `typecheck`, `bundle`,
  `k6 inspect` of every profile, and the coverage report against `ONLYOFFICE/docspace-api-spec`
  on github.com (`SPEC_REF`, now `release/v4.1.0`); the report is an artifact. It sends nothing to
  a portal.
- `load.yaml` (by hand): a k6 run against `base_url` with the chosen profile, journeys, rate,
  duration and pool size; `dist/summary.json` and the coverage of the run are artifacts. Secrets:
  `STRESS_ADMIN_EMAIL`/`STRESS_ADMIN_PASSWORD` (unset for a fresh portal in the setup wizard) and,
  optionally, `STRESS_PROM_RW_URL` for the Grafana stack. The nightly schedule waits for the
  choice of the stand.

Neither workflow has run on the Gitea server yet.

## Coverage

`npm run coverage` (`tools/coverage.mjs`) compares the operations the sources call with the
OpenAPI document and writes `dist/coverage.md`: totals, every called operation with its route
and journeys, coverage per OpenAPI tag and per OpenSpec capability (an operation counts for every
capability whose `spec.md` names it), and the uncovered operations per tag. It reads
`../../server/sdk/docspace-api-spec/docspace-backend.yaml` and `../../server/openspec/specs`;
`--spec` and `--openspec` point elsewhere.

`npm run smoke` exports the run's summary to `dist/summary.json`; `npm run coverage:run` then
also shows which operations the run really sent (a journey can skip a step, e.g. j2 skips
`getRoomInfo` when the user sees no room). Any other run works the same with
`k6 run --summary-export=<file>` and `node tools/coverage.mjs --summary <file>`.

The tool exits with code 1 when the sources call an operationId the spec does not have, when a
journey operation is missing from `OPERATIONS` in `src/thresholds.ts`, when a helper in `src/lib`
sends an operation that `HELPERS` in the tool does not attribute to a journey, or when the
`pauses` of a journey differ from the `think()` calls of its file.

## How it is built

- `src/lib/k6-axios-adapter.ts` replaces `axios` for the SDK (esbuild alias in `build.mjs`) and
  sends requests through `k6/http`. Each request is tagged with `name` (the route with ids
  replaced by `{id}`) and `op` (the operationId).
- Every request gets an empty cookie jar and is authenticated by its own `Authorization` header;
  only the visits that need a session (j1's sign-in and sign-out, j8's anonymous visit) share one
  jar (`withCookies` in `src/lib/context.ts`).
- `src/lib/call.ts` wraps one SDK call: sets the `op` tag, checks the status, returns `response`.
- Requests and checks of the journeys carry `phase:main`; those of `setup()` carry `phase:setup`.
  The thresholds (`src/thresholds.ts`) count only `phase:main`.
- Every selected journey must send at least one request (`http_reqs{phase:main,journey:<id>}`):
  a rate threshold passes on an empty sample, so a journey that quietly does nothing would leave
  the run green. A journey that sends its first request and then skips the rest (j5 with
  `SEED_FILES=0`) still passes; `npm run coverage:run` shows such gaps.
- The failure rule (`http_req_failed`, all profiles but stress) holds for the whole run and for
  every journey alone, so a journey with few requests cannot hide its failures among the others.
- Latency limits per operation are not set until a baseline run exists; each operation has a
  report-only rule so its p95/p99 appear in the summary.

## Known local effects

- On the local Aspire stand a request to a stopped service is not refused at once: the dev router
  holds it until the k6 timeout (60 s). One request in the first smoke runs also hung for 60 s
  without reaching the Files service; the next full run had no such request.
