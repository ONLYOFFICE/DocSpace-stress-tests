/**
 * Entry point. Build with `npm run bundle`, run with
 *   k6 run -e PROFILE=smoke dist/main.js
 * See README for the variables.
 */
import './lib/polyfills';
import exec from 'k6/execution';
import { JOURNEYS, Journey, pickWeighted, selectJourneys } from './journeys';
import { call } from './lib/call';
import { clients } from './lib/client';
import { config } from './lib/config';
import { seedingWanted, seedMyDocuments } from './lib/data';
import { adminToken } from './lib/portal';
import { Shared } from './lib/shared';
import { deleteLeftoverRooms, preparePublicRoom } from './lib/rooms';
import { Pool, PoolUser, preparePool, userOfVu } from './lib/users';
import { buildScenarios, vuSizing } from './profiles';
import { buildThresholds } from './thresholds';

const selected = selectJourneys(config.journeys);
const wants = (id: string) => selected.some(j => j.id === id);

/**
 * setup() runs one account after another. A first run creates and seeds every account, about
 * 6 + SEED_FOLDERS + SEED_FILES requests each; at 0.5 s per request and with double headroom
 * that gives the limit, never below 10 minutes. SETUP_TIMEOUT overrides it.
 */
function setupTimeout(): string {
    if (config.setupTimeout) {
        return config.setupTimeout;
    }
    const requests = config.users * (6 + config.seedFolders + config.seedFiles) + config.managers * 8;
    return `${Math.max(10, Math.ceil((requests * 0.5 * 2) / 60))}m`;
}

export const options = {
    scenarios: buildScenarios(selected),
    thresholds: buildThresholds(selected),
    summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max', 'count'],
    setupTimeout: setupTimeout(),
    // The k6 defaults without `url` (and the off-by-default `vu`, `iter`): a URL carries ids, so
    // every request would become its own series in Prometheus. `name` holds the route template.
    systemTags: ['proto', 'subproto', 'status', 'method', 'name', 'group', 'check', 'error', 'error_code',
        'tls_version', 'scenario', 'service', 'expected_response'],
};

interface SetupData {
    pool: Pool;
    shared: Shared;
}

/** The part size the web client cuts uploads by: `chunkUploadSize` of the files settings (src/lib/upload.ts). */
async function chunkSize(user: PoolUser): Promise<number> {
    const settings = await call('getFilesSettings', () => clients(user.token).filesSettings.getFilesSettings());
    const size = settings.response?.chunkUploadSize;
    if (!size || size <= 0) {
        throw new Error('j4 needs the chunkUploadSize of the files settings, and the portal gave none');
    }
    return size;
}

export async function setup(): Promise<SetupData> {
    exec.vu.metrics.tags.phase = 'setup';
    if (config.profile !== 'smoke') {
        const sizing = vuSizing(selected);
        console.log(`VU pool: an iteration lasts about ${sizing.iterationSeconds.toFixed(1)} s, ` +
            `${sizing.needed} VUs needed at the peak rate, ${sizing.preAllocatedVUs} allocated, limit ${sizing.maxVUs}`);
        if (sizing.maxVUs < sizing.needed) {
            console.warn(`MAX_VUS=${sizing.maxVUs} is below the ${sizing.needed} VUs the peak rate needs: expect dropped iterations`);
        }
    }

    const admin = await adminToken();
    const pool = await preparePool(admin);
    const managerJourneys = selected.filter(j => j.actor === 'manager').map(j => j.id);
    if (pool.managers.length === 0 && managerJourneys.length > 0) {
        throw new Error(`Journeys ${managerJourneys.join(', ')} need room admins, and the pool has none ` +
            '(MANAGERS=0, or the portal had no free paid seat); set JOURNEYS without them');
    }
    if (wants('j8') && !seedingWanted()) {
        throw new Error('j8 needs the shared public room, which setup() prepares only with seeding on; set SEED_FOLDERS or SEED_FILES above 0');
    }

    let publicRoom: Shared['publicRoom'];
    let publicRoomsAllowed = true;
    if (seedingWanted()) {
        for (const user of pool.users) {
            await seedMyDocuments(user);
        }
        for (const manager of pool.managers) {
            await deleteLeftoverRooms(manager);
        }
        ({ room: publicRoom, publicRoomsAllowed } = await preparePublicRoom(admin, pool));
        if (!publicRoom && wants('j8')) {
            throw new Error('j8 needs the external link of the shared public room, and the portal gave no link token');
        }
    }
    // Files settings are read only for j4, so a run without j4 and with SEED_*=0 sends nothing to Files here.
    const chunk = wants('j4') ? await chunkSize(pool.users[0]) : 0;
    return { pool, shared: { chunkSize: chunk, publicRoom, publicRoomsAllowed } };
}

function accountOf(journey: Journey, pool: Pool): PoolUser | undefined {
    switch (journey.actor) {
        case 'user':
            return userOfVu(pool.users);
        case 'manager':
            return userOfVu(pool.managers);
        case 'anonymous':
            return undefined;
    }
}

async function runJourney(journey: Journey, data: SetupData): Promise<void> {
    exec.vu.metrics.tags.phase = 'main';
    exec.vu.metrics.tags.journey = journey.id;
    await journey.run({ account: accountOf(journey, data.pool), pool: data.pool, shared: data.shared });
}

/** The weighted mix of the selected journeys, for every profile but smoke. */
export async function mixed(data: SetupData): Promise<void> {
    await runJourney(pickWeighted(selected), data);
}

// One exported function per journey: smoke runs each on its own scenario (`exec: '<id>'`).
function single(id: string) {
    const journey = JOURNEYS.find(j => j.id === id)!;
    return (data: SetupData) => runJourney(journey, data);
}

export const j1 = single('j1');
export const j2 = single('j2');
export const j3 = single('j3');
export const j4 = single('j4');
export const j5 = single('j5');
export const j6 = single('j6');
export const j7 = single('j7');
export const j8 = single('j8');
export const j9 = single('j9');

export default mixed;
