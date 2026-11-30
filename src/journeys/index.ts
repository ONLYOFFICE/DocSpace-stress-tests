import { Shared } from '../lib/shared';
import { Pool, PoolUser } from '../lib/users';
import { signInJourney } from './j1-sign-in';
import { navigationJourney } from './j2-navigation';
import { searchJourney } from './j3-search';
import { uploadJourney } from './j4-upload';
import { openDownloadJourney } from './j5-open-download';
import { fileWorkJourney } from './j6-file-work';
import { roomsJourney } from './j7-rooms';
import { externalLinkJourney } from './j8-external-link';
import { peopleJourney } from './j9-people';

/** Who runs the journey: a pool user, a pool room admin, or a visitor without an account. */
export type Actor = 'user' | 'manager' | 'anonymous';

export interface JourneyContext {
    /** The pool account of the VU for the journey's actor; undefined for `anonymous`. */
    account?: PoolUser;
    pool: Pool;
    shared: Shared;
}

export interface Journey {
    id: string;
    title: string;
    actor: Actor;
    /** Share of the iterations in the mixed scenario; the shares of the selected journeys are normalised. */
    weight: number;
    /**
     * The `think()` pauses on the journey's full path; `npm run coverage` checks it against the
     * journey's file. With `busySeconds`, the estimate of one iteration's length that sizes the
     * VU pool of the arrival-rate profiles (profiles.ts).
     */
    pauses: number;
    /** Rough time an iteration spends in requests and in waits for background jobs, seconds. */
    busySeconds: number;
    run: (context: JourneyContext) => Promise<void>;
}

/** The weights are the starting ones from docs/rewrite-plan.md, section 4. */
export const JOURNEYS: Journey[] = [
    { id: 'j1', title: 'Sign-in and start page', actor: 'user', weight: 15, pauses: 1, busySeconds: 1, run: c => signInJourney(c.account!) },
    { id: 'j2', title: 'Navigation and listings', actor: 'user', weight: 25, pauses: 6, busySeconds: 2, run: c => navigationJourney(c.account!) },
    { id: 'j3', title: 'Search', actor: 'user', weight: 10, pauses: 3, busySeconds: 1, run: c => searchJourney(c.account!) },
    { id: 'j4', title: 'Upload', actor: 'user', weight: 10, pauses: 3, busySeconds: 4, run: c => uploadJourney(c.account!, c.shared) },
    { id: 'j5', title: 'Open and download', actor: 'user', weight: 15, pauses: 5, busySeconds: 2, run: c => openDownloadJourney(c.account!) },
    { id: 'j6', title: 'Work with files in My documents', actor: 'user', weight: 10, pauses: 7, busySeconds: 10, run: c => fileWorkJourney(c.account!) },
    { id: 'j7', title: 'Rooms and access', actor: 'manager', weight: 5, pauses: 5, busySeconds: 8, run: c => roomsJourney(c.account!, c.pool, c.shared) },
    { id: 'j8', title: 'External link, anonymous', actor: 'anonymous', weight: 5, pauses: 3, busySeconds: 1, run: c => externalLinkJourney(c.shared) },
    { id: 'j9', title: 'People', actor: 'manager', weight: 5, pauses: 3, busySeconds: 1, run: c => peopleJourney(c.account!, c.pool) },
];

export function selectJourneys(filter: string): Journey[] {
    const ids = filter.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (ids.length === 0) {
        return JOURNEYS;
    }
    const unknown = ids.filter(id => !JOURNEYS.some(j => j.id === id));
    if (unknown.length > 0) {
        throw new Error(`Unknown journeys in JOURNEYS: ${unknown.join(', ')}; known: ${JOURNEYS.map(j => j.id).join(', ')}`);
    }
    return JOURNEYS.filter(j => ids.includes(j.id));
}

/** Mean length of one iteration of the weighted mix, seconds, at the mean think time. */
export function meanIterationSeconds(journeys: Journey[], meanThink: number): number {
    const total = journeys.reduce((sum, j) => sum + j.weight, 0);
    return journeys.reduce((sum, j) => sum + j.weight * (j.pauses * meanThink + j.busySeconds), 0) / total;
}

export function pickWeighted(journeys: Journey[]): Journey {
    const total = journeys.reduce((sum, j) => sum + j.weight, 0);
    let roll = Math.random() * total;
    for (const journey of journeys) {
        roll -= journey.weight;
        if (roll < 0) {
            return journey;
        }
    }
    return journeys[journeys.length - 1];
}
