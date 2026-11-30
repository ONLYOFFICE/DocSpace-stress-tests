/**
 * Every setting comes from an environment variable (`k6 run -e NAME=value` or the process
 * environment). Numbers are checked against both bounds; a value outside them stops the run
 * before it starts instead of silently falling back.
 */

function text(name: string, fallback?: string): string {
    const value = __ENV[name];
    if (value !== undefined && value !== '') {
        return value;
    }
    if (fallback === undefined) {
        throw new Error(`Environment variable ${name} is required`);
    }
    return fallback;
}

function integer(name: string, fallback: number, min: number, max: number): number {
    const raw = __ENV[name];
    if (raw === undefined || raw === '') {
        return fallback;
    }
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(`${name}=${raw} must be an integer from ${min} to ${max}`);
    }
    return value;
}

function decimal(name: string, fallback: number, min: number, max: number): number {
    const raw = __ENV[name];
    if (raw === undefined || raw === '') {
        return fallback;
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max) {
        throw new Error(`${name}=${raw} must be a number from ${min} to ${max}`);
    }
    return value;
}

export const config = {
    /** Portal root, e.g. http://localhost:8092 (the local Aspire router). */
    baseUrl: text('BASE_URL', 'http://localhost:8092').replace(/\/+$/, ''),
    /** Empty = the defaults of portal.ts; on a portal still in the setup wizard they become its admin. */
    adminEmail: text('ADMIN_EMAIL', ''),
    adminPassword: text('ADMIN_PASSWORD', ''),

    /** Load profile: smoke | load | stress | soak | spike (see profiles.ts). */
    profile: text('PROFILE', 'smoke'),
    /** Comma-separated journey ids to run (j1,j2); empty = all of them. */
    journeys: text('JOURNEYS', ''),

    /** Size of the user pool; VU n works as user ((n - 1) mod USERS). */
    users: integer('USERS', 5, 1, 10_000),
    /** Room admins of the pool (j7, j9); VU n works as manager ((n - 1) mod MANAGERS). */
    managers: integer('MANAGERS', 2, 0, 1_000),
    /** Shared password of the pool users; they are reused between runs. */
    userPassword: text('USER_PASSWORD', 'Stress-Test-2026'),
    userEmailDomain: text('USER_EMAIL_DOMAIN', 'stress.example.com'),
    /** Prefix of the pool users' emails; a different prefix gives a separate pool. */
    userPrefix: text('USER_PREFIX', 'stress.user'),

    /** Folders and files each pool user gets in My documents before the run. */
    seedFolders: integer('SEED_FOLDERS', 5, 0, 1_000),
    seedFiles: integer('SEED_FILES', 10, 0, 10_000),

    /** Pause between two actions of a journey, seconds; 0..0 turns pauses off. */
    thinkMin: decimal('THINK_MIN', 1, 0, 600),
    thinkMax: decimal('THINK_MAX', 3, 0, 600),

    /** How long a journey waits for a background file operation to finish, seconds. */
    opTimeout: decimal('OP_TIMEOUT', 120, 1, 3600),
    /** Pause between two polls of a background file operation, seconds. */
    opPoll: decimal('OP_POLL', 0.5, 0.1, 60),

    /** Target iterations per second for the arrival-rate profiles. */
    rate: integer('RATE', 5, 1, 100_000),
    /** Plateau length for load/soak, a k6 duration string. */
    duration: text('DURATION', '30m'),
    /** VU limit of the arrival-rate profiles; 0 = sized from the journeys and the peak rate (profiles.ts). */
    maxVus: integer('MAX_VUS', 0, 0, 100_000),
    /** setup() time limit, a k6 duration; empty = estimated from the pool size (main.ts). */
    setupTimeout: text('SETUP_TIMEOUT', ''),
};

if (config.thinkMax < config.thinkMin) {
    throw new Error(`THINK_MAX (${config.thinkMax}) is below THINK_MIN (${config.thinkMin})`);
}
