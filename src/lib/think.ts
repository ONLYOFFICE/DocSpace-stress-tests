import { sleep } from 'k6';
import { config } from './config';

/** A user's pause between two actions: uniform in THINK_MIN..THINK_MAX seconds. */
export function think(): void {
    const seconds = config.thinkMin + Math.random() * (config.thinkMax - config.thinkMin);
    if (seconds > 0) {
        sleep(seconds);
    }
}

export function pick<T>(items: readonly T[]): T | undefined {
    return items.length === 0 ? undefined : items[Math.floor(Math.random() * items.length)];
}
