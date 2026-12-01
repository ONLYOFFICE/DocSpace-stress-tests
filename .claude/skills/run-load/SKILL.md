---
name: run-load
description: Run a DocSpace k6 load test of this repository end to end - ask which stand, profile, journeys and load, check the stand answers, optionally start the Prometheus + Grafana stack, bundle, run k6 in the background and report thresholds, failures and where to see the graphs. USE FOR - run the load test, start a smoke / load / stress / soak / spike run, load the local stand, run j4 only, run with Grafana, how loaded can the portal be, why did the k6 run fail (exit code 99 / 107 / 127). DO NOT USE FOR - changing the journeys or thresholds (edit src/ and follow CLAUDE.md), the server's own integration tests (server repo, run-tests skill).
---

# run-load

Runs one k6 load test against a DocSpace portal and reports it. Talk to the user in their
language. The facts below come from `README.md`, `src/lib/config.ts`, `src/profiles.ts` and the
server's AppHost; when they disagree, the code wins and this file is fixed.

## 1. Ask what to run

Ask in one `AskUserQuestion` call (skip any question the user's request already answered, e.g.
`/run-load smoke` or "j4 at rate 3 for 10 minutes"):

1. **Stand** - where the load goes:
   - local development stack, `http://localhost:8092` (default);
   - local `integration-test` stack (free port; the skill starts one when none runs, §2);
   - another URL the user gives (ask for it and for `ADMIN_EMAIL`/`ADMIN_PASSWORD` unless the
     portal is still in the setup wizard).
2. **Profile** (`PROFILE`, `src/profiles.ts`):
   - `smoke` - per journey 2 VUs (1 with `USERS=1`), one iteration each, at most 5 min: does
     everything work;
   - `load` - 5 min ramp to `RATE`, `DURATION` plateau (default 30m), 2 min down;
   - `stress` - steps of +25% of `RATE` every 5 min up to 3x (45 min): where does it degrade;
   - `soak` - constant `RATE` for `DURATION`: leaks and growth over hours;
   - `spike` - `RATE` for 2 min, 30 s up to 4x, 2 min at 4x, 30 s down, 3 min at `RATE` (8 min).
3. **Journeys** (`JOURNEYS`): all, or a subset of j1 sign-in, j2 navigation, j3 search, j4 upload,
   j5 open/download, j6 file work, j7 rooms, j8 public link, j9 people.
4. **Load** (not for smoke): `RATE` iterations per second (default 5), `DURATION` (default 30m),
   `USERS` pool size (default 5). Offer the defaults and a small option (RATE=2, DURATION=5m) for
   a local laptop stand.
5. **Grafana**: with (Prometheus + Grafana in Docker, graphs live) or without (k6 summary only).

Other variables (`SEED_*`, `THINK_*`, `MAX_VUS`, `OP_TIMEOUT`) keep their defaults unless the user
names them; their meaning is in README "Variables".

## 2. The stand

Never send load to a portal the user did not name or start for this run, and never to production.

Server launch profiles (`../../server/common/ASC.AppHost`, `Properties/launchSettings.json` and
`Program.cs`), for a stand started by hand from `../../server`:

| Profile | Router | What runs | Use for load |
|---|---|---|---|
| `development` | fixed `:8092` (and 443) | every service, MailPit, DBGate, RedisInsight, OpenSearch, data volumes kept | yes, the usual local stand |
| `test` | fixed `:8092` | `development` plus the Playwright API and e2e test runners | no: the runners start their own tests |
| `integration-test` | free port 20000..32000 | the services the server's integration tests need, databases on tmpfs, no volumes (empty on each start), payment services off, portal registration allowed | yes, a clean throw-away stand; it can run next to a development stack |
| `integration-test-billing`, `notify-test` | none | no router at all | no |
| `preview` | fixed `:8092` | the monolith (one process) | only to load the monolith |
| `frontend-dev` | fixed `:8092` | services for client work, no OpenSearch | no: no search |

Check the stand answers before anything else:

```bash
curl -s -o /dev/null -w "%{http_code}\n" --max-time 10 "$BASE_URL/api/2.0/capabilities"
```

200 is a working portal. What happens when it does not answer depends on the stand:

- **Development stack or another URL**: say the stand is down or still starting, and stop. The
  skill never starts or stops these: a development stack holds the user's own data, another URL
  is someone else's.
- **`integration-test`**: the skill starts its own stand (below). It is a throw-away stack on free
  ports with empty databases, so it disturbs nothing, and it can run next to a development stack.
  When the user says one is already running, ask for its router port instead of starting another.

### Starting an integration-test stand

A stand started from a git worktree of the server needs its submodules first
(`git submodule update --init` in that worktree): without `common/resources/DocStore` the
documents `setup()` creates from templates have no content, and every download of them fails
with 500 or 404.

1. Start it in the background (the first start builds the server and takes several minutes),
   with its output in a file:

   ```bash
   cd ../../server && dotnet run --project common/ASC.AppHost --launch-profile integration-test > ../tests/stress-tests/dist/apphost.log 2>&1
   ```

2. Wait for the line `Host ports of this run (fixed -> used): ... 8092 -> <port> ...` in
   `dist/apphost.log` and take the router port from it: `BASE_URL=http://localhost:<port>`.
   Wait with one background loop, not with repeated polls: until the line is there and
   `curl .../api/2.0/capabilities` answers 200, at most 15 minutes. A build error or an exited
   AppHost ends the wait: show the error lines of `dist/apphost.log` and stop.
3. A fresh stand is in the setup wizard: run with no `ADMIN_EMAIL`/`ADMIN_PASSWORD`; `setup()`
   completes the wizard with the suite's default admin (README "Run").

After the report (§5) ask whether to stop this stand; it is empty on its next start anyway, so
stopping is the default. To stop it: end the AppHost background task, then remove the containers
it created, which killing the process leaves running. Find them by the stand's own Docker network,
never by "created after the start": other sessions start integration-test stacks of their own (the
server's test suites do), and one started during a run looks just like this stand's containers.

```bash
net=$(grep -aoE 'NetworkName": "aspire-session-network-[a-z0-9]+-ASC' dist/apphost.log | head -1 | cut -d'"' -f3)
docker ps -a --filter "network=$net" --format "{{.ID}} {{.Names}}"
```

Show the names, `docker rm -f` those ids, then `docker network rm "$net"`. Leave every other
container and network alone.
A stand the user started is never stopped by the skill.

## 3. Prepare

- `node_modules` missing: `npm ci`.
- `k6 version` fails: tell the user to install k6 (`winget install GrafanaLabs.k6`,
  `brew install k6`) and stop.
- `npm run bundle` every time (the bundle is not rebuilt by k6).
- With Grafana: `docker compose -f monitoring/docker-compose.yml up -d`, then Grafana at
  http://localhost:3030 (anonymous viewer, `admin`/`admin` to edit), dashboard "DocSpace load".

## 4. Run

Build one command; the run id tags the run in Grafana:

```bash
TESTID=local-$(date +%Y%m%d-%H%M)
k6 run -e BASE_URL=... -e PROFILE=... [-e JOURNEYS=...] [-e RATE=... -e DURATION=... -e USERS=...] \
  --summary-export=dist/summary.json \
  [-o experimental-prometheus-rw --tag testid=$TESTID] dist/main.js 2>&1 | tee dist/k6.log
```

With Grafana also set `K6_PROMETHEUS_RW_SERVER_URL=http://localhost:9095/api/v1/write` and
`K6_PROMETHEUS_RW_TREND_AS_NATIVE_HISTOGRAM=true` in the environment of that command. Show the
user the exact command before it starts.

Run it in the background (anything but a smoke run outlives a tool call) and tell the user how
long it will take: `setup()` first (it prints its time limit; with many users or seeded files it
takes minutes, more on a loaded stand - that is not a hang), then the profile's length. Do not
poll; wait for the background notification. Give the Grafana link with the `testid` right after
the start.

## 5. Report

Read the end of `dist/k6.log` and `dist/summary.json`:

- **Exit code**: 0 passed; 99 a threshold failed (name which, from the `✗` lines); 107 or 127
  `setup()` threw - quote its message (admin cannot sign in, a pool account cannot be created, no
  room admin for j7/j9, no public room link for j8).
- **Numbers**: iterations and dropped iterations, `http_req_failed` overall and per journey,
  failed checks by name, p95/p99 of the slowest operations, `op_completion` of the background
  operations.
- **Timeouts**: requests at the 60 s k6 timeout usually mean the stand is overloaded or a service
  is down (README "Known local effects"); look at the server logs (`../../Logs/`) for the
  operation before calling it a product defect.
- **Who answered a failed request**: break the failures down by status and route (Prometheus
  `k6_http_reqs_total{testid="...",expected_response="false"}` summed by `status`, `name`), then
  count the same status in the services' request logs over the run's minutes ("Request finished
  ... - 404 -" in `*.asp.log`; an integration-test stand writes to `../../Logs/test/`, which every
  test stack on the machine shares, so compare by time). A status that no service logged was
  given by the router, not by the product: report it as a stand problem.
- `npm run coverage:run` shows which API operations the run really sent, when the user asks.
- Where to look further: the Grafana dashboard with `testid`, `dist/summary.json`, `dist/k6.log`.

Offer to stop what this skill started: the Grafana stack
(`docker compose -f monitoring/docker-compose.yml down`) and an integration-test stand (§2).
Never stop a stand the user started.
