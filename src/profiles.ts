/**
 * Load profiles (docs/rewrite-plan.md, section 5). RATE, DURATION and MAX_VUS shape them; the
 * defaults are placeholders until the target load is agreed, not targets.
 *
 * The arrival-rate profiles need about rate x iteration length busy VUs; an iteration that finds
 * no free VU is dropped, and the `dropped_iterations` threshold fails. The pool is sized from the
 * journeys' own estimate (`pauses`, `busySeconds` in journeys/index.ts) at the profile's peak rate,
 * with 50% headroom, and all of it is allocated before the start: VUs k6 adds during a ramp come
 * too late for the iterations that are due meanwhile.
 *
 * smoke runs every selected journey once per VU on its own scenario; the other profiles run the
 * weighted mix through the `mixed` function with an open (arrival-rate) model, so a slow server
 * does not lower its own load.
 */
import { Scenario } from 'k6/options';
import { config } from './lib/config';
import { Journey, meanIterationSeconds } from './journeys';

const TIME_UNIT = '1s';
const HEADROOM = 1.5;

/** Peak rate of a profile as a multiple of RATE. */
const PEAK: Record<string, number> = { load: 1, soak: 1, stress: 3, spike: 4 };

export interface VuSizing {
    iterationSeconds: number;
    needed: number;
    preAllocatedVUs: number;
    maxVUs: number;
}

export function vuSizing(journeys: Journey[]): VuSizing {
    const iterationSeconds = meanIterationSeconds(journeys, (config.thinkMin + config.thinkMax) / 2);
    const peak = config.rate * (PEAK[config.profile] ?? 1);
    const needed = Math.max(1, Math.ceil(peak * iterationSeconds * HEADROOM));
    const maxVUs = config.maxVus > 0 ? config.maxVus : needed;
    return { iterationSeconds, needed, preAllocatedVUs: Math.min(needed, maxVUs), maxVUs };
}

function rate(multiplier: number): number {
    return Math.max(1, Math.round(config.rate * multiplier));
}

export function buildScenarios(journeys: Journey[]): Record<string, Scenario> {
    const sizing = vuSizing(journeys);
    const vus = () => ({ preAllocatedVUs: sizing.preAllocatedVUs, maxVUs: sizing.maxVUs });
    switch (config.profile) {
        case 'smoke':
            return Object.fromEntries(journeys.map(j => [j.id, {
                executor: 'per-vu-iterations',
                exec: j.id,
                vus: Math.min(2, config.users),
                iterations: 1,
                maxDuration: '5m',
            } as Scenario]));

        case 'load':
            return {
                mixed: {
                    executor: 'ramping-arrival-rate', exec: 'mixed', timeUnit: TIME_UNIT, startRate: 1, ...vus(),
                    stages: [
                        { target: rate(1), duration: '5m' },
                        { target: rate(1), duration: config.duration },
                        { target: 0, duration: '2m' },
                    ],
                },
            };

        case 'stress':
            // Steps of +25% of RATE, 5 minutes each, up to 3x; the run is read for the step where it degrades.
            return {
                mixed: {
                    executor: 'ramping-arrival-rate', exec: 'mixed', timeUnit: TIME_UNIT, startRate: 1, ...vus(),
                    stages: Array.from({ length: 9 }, (_, i) => [
                        { target: rate(1 + i * 0.25), duration: '1m' },
                        { target: rate(1 + i * 0.25), duration: '4m' },
                    ]).flat(),
                },
            };

        case 'soak':
            return {
                mixed: {
                    executor: 'constant-arrival-rate', exec: 'mixed', timeUnit: TIME_UNIT,
                    rate: rate(1), duration: config.duration, ...vus(),
                },
            };

        case 'spike':
            return {
                mixed: {
                    executor: 'ramping-arrival-rate', exec: 'mixed', timeUnit: TIME_UNIT, startRate: rate(1), ...vus(),
                    stages: [
                        { target: rate(1), duration: '2m' },
                        { target: rate(4), duration: '30s' },
                        { target: rate(4), duration: '2m' },
                        { target: rate(1), duration: '30s' },
                        { target: rate(1), duration: '3m' },
                    ],
                },
            };

        default:
            throw new Error(`Unknown PROFILE=${config.profile}; use smoke, load, stress, soak or spike`);
    }
}
