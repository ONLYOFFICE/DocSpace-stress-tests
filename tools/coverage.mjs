// Coverage of the DocSpace API by the load tests.
//
//   node tools/coverage.mjs [--spec <docspace-backend.yaml>] [--openspec <openspec/specs>]
//                           [--summary <k6 --summary-export file>] [--out <report.md>]
//
// Without --summary the report is static: the operations the sources call (`call('<operationId>', ...)`
// in src/), split into those a journey sends under load and those only setup() sends. With --summary
// (`k6 run --summary-export=dist/summary.json dist/main.js`) it also shows which of them a run really
// sent: a journey can skip a step, e.g. j2 skips getRoomInfo when the user sees no room.
//
// Exit code 1 when the sources call an operationId the spec does not have (a typo or a renamed
// operation), when a journey operation is missing from OPERATIONS in src/thresholds.ts (its
// latency would not get its own line in the k6 summary), or when a helper in src/lib sends an
// operation that HELPERS does not attribute to a journey, or when the `pauses` of a journey in
// src/journeys/index.ts differs from the think() calls of its file.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function argument(name, fallback) {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 && process.argv[i + 1] ? resolve(process.argv[i + 1]) : fallback;
}

const specPath = argument('spec', resolve(root, '../../server/sdk/docspace-api-spec/docspace-backend.yaml'));
const openspecPath = argument('openspec', resolve(root, '../../server/openspec/specs'));
const summaryPath = argument('summary', undefined);
const outPath = argument('out', join(root, 'dist', 'coverage.md'));

// Requests that are not API operations: GETs of file-handler links (j5, j8).
const OUTSIDE_SPEC = new Set(['downloadFile', 'downloadFileByLink']);
const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options', 'trace'];

if (!existsSync(specPath)) {
    console.error(`The OpenAPI document is not at ${specPath}; pass --spec`);
    process.exit(2);
}

// --- the spec -------------------------------------------------------------------------------
const spec = parse(readFileSync(specPath, 'utf8'));
/** @type {Map<string, {method: string, path: string, tag: string, deprecated: boolean}>} */
const operations = new Map();
for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const method of METHODS) {
        const op = item?.[method];
        if (op?.operationId) {
            operations.set(op.operationId, {
                method: method.toUpperCase(),
                path,
                tag: op.tags?.[0] ?? '(no tag)',
                deprecated: !!op.deprecated,
            });
        }
    }
}

// --- the sources ----------------------------------------------------------------------------
function walk(dir) {
    return readdirSync(dir).flatMap(name => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : full.endsWith('.ts') ? [full] : [];
    });
}

/** operationId -> set of places ("j4", "setup") that call it */
const used = new Map();
function use(op, where) {
    if (!used.has(op)) used.set(op, new Set());
    used.get(op).add(where);
}
// Helper modules send requests on behalf of journeys; which journeys use them is listed by hand
// in HELPERS. Any other file outside src/journeys runs in setup().
const HELPER_FILES = new Set(['ops.ts', 'upload.ts']);
const HELPERS = {
    getOperationStatuses: ['j4', 'j6', 'j7'], // waitForOperation
    uploadFile: ['j4'],
    createUploadSessionInFolder: ['j4'],
    uploadAsyncSession: ['j4'],
    finalizeSession: ['j4'],
    authenticateMe: ['j1'], // signIn in users.ts, which setup() uses too
};
const helperOps = new Set();
for (const file of walk(join(root, 'src'))) {
    const text = readFileSync(file, 'utf8');
    const journey = /journeys[\\/](j\d+)-/.exec(file)?.[1];
    const helper = HELPER_FILES.has(file.split(/[\\/]/).pop());
    const found = [...text.matchAll(/\bcall\(\s*'(\w+)'/g)].map(m => m[1])
        .concat([...text.matchAll(/\bop:\s*'(\w+)'/g)].map(m => m[1]).filter(op => OUTSIDE_SPEC.has(op)));
    for (const op of found) {
        if (helper) helperOps.add(op);
        else use(op, journey ?? 'setup');
    }
}
for (const [op, journeys] of Object.entries(HELPERS)) for (const j of journeys) use(op, j);
const unattributed = [...helperOps].filter(op => !(op in HELPERS));
for (const op of unattributed) use(op, 'unattributed helper');

const inJourneys = op => [...(used.get(op) ?? [])].some(w => w !== 'setup');

// --- a run ----------------------------------------------------------------------------------
/** operationId -> requests a run sent under load */
let sent;
if (summaryPath) {
    const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
    sent = new Map();
    for (const [name, metric] of Object.entries(summary.metrics ?? {})) {
        const m = /^http_req_duration\{(.*)\}$/.exec(name);
        const op = m && /(?:^|,)op:(\w+)/.exec(m[1])?.[1];
        if (op && /(?:^|,)phase:main/.test(m[1])) sent.set(op, (sent.get(op) ?? 0) + (metric.count ?? 0));
    }
}

// --- OpenSpec -------------------------------------------------------------------------------
/** capability -> set of operationIds its spec.md names */
const capabilities = new Map();
if (existsSync(openspecPath)) {
    for (const name of readdirSync(openspecPath)) {
        const file = join(openspecPath, name, 'spec.md');
        if (!existsSync(file)) continue;
        const named = new Set();
        for (const m of readFileSync(file, 'utf8').matchAll(/`(\w+)`/g)) if (operations.has(m[1])) named.add(m[1]);
        if (named.size > 0) capabilities.set(name, named);
    }
}

// --- checks ---------------------------------------------------------------------------------
const unknown = [...used.keys()].filter(op => !operations.has(op) && !OUTSIDE_SPEC.has(op));
const thresholdsText = readFileSync(join(root, 'src', 'thresholds.ts'), 'utf8');
const listed = new Set([.../export const OPERATIONS = \[([\s\S]*?)\];/.exec(thresholdsText)?.[1].matchAll(/'(\w+)'/g) ?? []].map(m => m[1]));
const notListed = [...used.keys()].filter(op => inJourneys(op) && !listed.has(op));

// `pauses` of every journey (src/journeys/index.ts) against the think() calls of its file: the
// estimate sizes the VU pool, so a journey that gains a pause must not keep the old number.
const journeysIndex = readFileSync(join(root, 'src', 'journeys', 'index.ts'), 'utf8');
const pauseMismatches = [];
for (const m of journeysIndex.matchAll(/id: '(j\d+)'[^\n]*?pauses: (\d+)/g)) {
    const file = readdirSync(join(root, 'src', 'journeys')).find(n => n.startsWith(`${m[1]}-`));
    const counted = file ? (readFileSync(join(root, 'src', 'journeys', file), 'utf8').match(/\bthink\(\)/g) ?? []).length : -1;
    if (counted !== Number(m[2])) pauseMismatches.push(`${m[1]}: pauses ${m[2]}, think() calls ${counted}`);
}

// --- report ---------------------------------------------------------------------------------
const active = [...operations.entries()].filter(([, o]) => !o.deprecated);
const covered = active.filter(([op]) => inJourneys(op));
const setupOnly = active.filter(([op]) => used.has(op) && !inJourneys(op));
const pct = (a, b) => (b === 0 ? '—' : `${((100 * a) / b).toFixed(1)}%`);
const isSent = op => !sent || (sent.get(op) ?? 0) > 0;

const lines = [];
lines.push('# Load-test coverage of the DocSpace API', '');
lines.push(`- OpenAPI document: \`${specPath}\``);
lines.push(`- Sources: \`${relative(process.cwd(), join(root, 'src')) || 'src'}\``);
lines.push(`- Run summary: ${summaryPath ? `\`${summaryPath}\`` : 'none (static report)'}`);
lines.push(`- OpenSpec: ${capabilities.size > 0 ? `\`${openspecPath}\`` : 'not found'}`, '');
lines.push('| | Operations |', '|---|---:|');
lines.push(`| In the spec, not deprecated | ${active.length} |`);
lines.push(`| Called by a journey (under load) | ${covered.length} (${pct(covered.length, active.length)}) |`);
if (sent) {
    const reallySent = covered.filter(([op]) => isSent(op)).length;
    lines.push(`| … of them sent by this run | ${reallySent} (${pct(reallySent, active.length)}) |`);
}
lines.push(`| Called only by setup() | ${setupOnly.length} |`);
lines.push(`| Requests outside the spec | ${[...used.keys()].filter(op => OUTSIDE_SPEC.has(op)).join(', ') || '—'} |`, '');

if (unknown.length || notListed.length || unattributed.length || pauseMismatches.length) {
    lines.push('## Problems', '');
    for (const op of unknown) lines.push(`- \`${op}\` is called in ${[...used.get(op)].join(', ')} but is not an operationId of the spec`);
    for (const op of notListed) lines.push(`- \`${op}\` is called by a journey but is missing from OPERATIONS in src/thresholds.ts`);
    for (const p of pauseMismatches) lines.push(`- ${p} (src/journeys/index.ts)`);
    for (const op of unattributed) lines.push(`- \`${op}\` is sent by a helper in src/lib, but HELPERS in tools/coverage.mjs does not name its journeys`);
    lines.push('');
}

lines.push('## Operations the sources call', '', '| Operation | Route | Journeys' + (sent ? ' | Requests in the run' : '') + ' |');
lines.push('|---|---|---' + (sent ? '|---:' : '') + '|');
for (const [op] of [...used.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const o = operations.get(op);
    const route = o ? `${o.method} ${o.path}` : OUTSIDE_SPEC.has(op) ? 'file-handler link' : '**not in the spec**';
    const where = [...used.get(op)].sort().join(', ');
    lines.push(`| \`${op}\` | ${route} | ${where}` + (sent ? ` | ${sent.get(op) ?? 0}` : '') + ' |');
}
lines.push('');

const byTag = new Map();
for (const [op, o] of active) {
    if (!byTag.has(o.tag)) byTag.set(o.tag, { total: 0, covered: 0, missing: [] });
    const t = byTag.get(o.tag);
    t.total++;
    if (inJourneys(op) && isSent(op)) t.covered++;
    else t.missing.push(op);
}
lines.push('## By OpenAPI tag', '', '| Tag | Operations | Covered | % |', '|---|---:|---:|---:|');
for (const [tag, t] of [...byTag.entries()].sort((a, b) => b[1].covered - a[1].covered || a[0].localeCompare(b[0]))) {
    lines.push(`| ${tag} | ${t.total} | ${t.covered} | ${pct(t.covered, t.total)} |`);
}
lines.push('');

if (capabilities.size > 0) {
    lines.push('## By OpenSpec capability', '',
        'An operation counts for every capability whose spec.md names it.', '',
        '| Capability | Operations it names | Covered | % |', '|---|---:|---:|---:|');
    const rows = [...capabilities.entries()].map(([name, ops]) => {
        const live = [...ops].filter(op => !operations.get(op).deprecated);
        return [name, live.length, live.filter(op => inJourneys(op) && isSent(op)).length];
    });
    for (const [name, total, cov] of rows.sort((a, b) => b[2] / b[1] - a[2] / a[1] || a[0].localeCompare(b[0]))) {
        lines.push(`| ${name} | ${total} | ${cov} | ${pct(cov, total)} |`);
    }
    lines.push('');
}

lines.push('## Not covered, by tag', '');
for (const [tag, t] of [...byTag.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (t.missing.length === 0) continue;
    lines.push(`<details><summary>${tag} — ${t.missing.length}</summary>`, '', t.missing.sort().map(op => `\`${op}\``).join(', '), '', '</details>', '');
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, lines.join('\n'));

console.log(`API operations (not deprecated): ${active.length}`);
console.log(`called by journeys: ${covered.length} (${pct(covered.length, active.length)}), setup only: ${setupOnly.length}`);
if (sent) console.log(`sent by the run: ${covered.filter(([op]) => isSent(op)).length}`);
for (const op of unknown) console.error(`not in the spec: ${op}`);
for (const op of notListed) console.error(`missing from OPERATIONS in src/thresholds.ts: ${op}`);
for (const op of unattributed) console.error(`helper operation without journeys in HELPERS: ${op}`);
console.log(`report: ${outPath}`);
for (const p of pauseMismatches) console.error(`journey pauses do not match: ${p}`);
process.exit(unknown.length || notListed.length || unattributed.length || pauseMismatches.length ? 1 : 0);
