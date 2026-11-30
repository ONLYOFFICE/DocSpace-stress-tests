/**
 * Every check of the suite goes through `verify`: it is a k6 `check` (the thresholds and the end
 * summary read the built-in `checks` metric) and it also counts into two counters for Grafana.
 *
 * Why the counters: remote-write sends the built-in `checks` Rate as a pass ratio counted from the
 * start of the run. In a probe on 2026-11-25 checks that passed for 40 s and then only failed gave
 * 0.80, 0.67, 0.57, 0.50 instead of 0, and an average over check series weighs a check that ran
 * once like one that ran ten thousand times. Counters give windowed, weighted rates:
 * `k6_check_failures_total` / `k6_check_evaluations_total`, by `check_name`, `op` and the VU tags.
 */
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const evaluations = new Counter('check_evaluations');
const failures = new Counter('check_failures');

export function verify(name: string, ok: boolean, op: string): boolean {
    const tags = { op, check_name: name };
    check(null, { [name]: () => ok }, { op });
    evaluations.add(1, tags);
    if (!ok) {
        failures.add(1, tags);
    }
    return ok;
}
