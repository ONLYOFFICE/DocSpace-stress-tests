/**
 * Background file operations (copy, move, delete, empty Trash) answer as soon as the job is
 * queued. A journey measures the whole job: `waitForOperation` polls `GET api/2.0/files/fileops`
 * with the operation id until it is finished and records the time from the start call to the end
 * in the `op_completion` trend, tagged with the operationId that started it.
 *
 * The start call is sent with `returnSingleOperation=true` (`single=true` for emptyTrash) and
 * every poll with the operation id. The server reports a finished operation once and then drops
 * it; without the id, two VUs that work as the same pool user would read each other's results.
 * `returnSingleOperation` comes from `FileOperationRequestBaseDto`, the base of the SDK's
 * `BatchRequestDto` and `DeleteBatchRequestDto`.
 *
 * `op_completion` holds only jobs the server reported finished; a lost, timed-out or unpollable
 * job is a failed check and adds no time.
 */
import { sleep } from 'k6';
import { Trend } from 'k6/metrics';
import { call } from './call';
import { Clients } from './client';
import { config } from './config';
import { verify } from './verify';

export const opCompletion = new Trend('op_completion', true);

/** Polls that may fail in a row before the wait gives up. */
const MAX_FAILED_POLLS = 3;

interface OperationState {
    id?: string | null;
    finished?: boolean;
    error?: string | null;
}

/**
 * Waits for the operation a start call returned. `started` is the `response` of that call: the
 * list of operations, which with `returnSingleOperation` holds only the new one, or the single
 * job record that archiveRoom and deleteRoom return. Returns true when the operation finished
 * without an error; a failure is a failed check tagged with `op`.
 */
export async function waitForOperation(api: Clients, op: string,
                                       started: OperationState[] | OperationState | undefined,
                                       startedAt: number): Promise<boolean> {
    const first = Array.isArray(started) ? started[0] : started;
    let state: OperationState | undefined = first;
    const deadline = startedAt + config.opTimeout * 1000;
    // The first poll goes out at once and the pause doubles up to OP_POLL, so a job that ends in
    // a few hundred milliseconds is measured as such, not rounded up to the poll period.
    let pause = Math.min(0.05, config.opPoll);
    let failedPolls = 0;

    while (state && !state.finished && Date.now() < deadline) {
        const poll = await call('getOperationStatuses', () => api.operations.getOperationStatuses({ id: first!.id! }));
        if (poll.ok) {
            failedPolls = 0;
            // A finished operation is reported once; an empty answer after a running one means another
            // reader took the result, which the id filter rules out, so it counts as a lost operation.
            const reported = poll.response?.[0];
            if (!reported) {
                state = { id: first!.id, finished: false, error: 'lost: the server no longer reports it' };
                break;
            }
            state = reported;
        } else if (++failedPolls >= MAX_FAILED_POLLS) {
            // One fault must not become a stream of failed polls until OP_TIMEOUT.
            state = { id: first!.id, finished: false, error: `${failedPolls} polls in a row failed` };
            break;
        }
        if (state && !state.finished) {
            sleep(pause);
            pause = Math.min(pause * 2, config.opPoll);
        }
    }

    const finished = !!state?.finished;
    const ok = finished && !state?.error;
    if (finished) {
        opCompletion.add(Date.now() - startedAt, { op });
    }
    verify(`${op}: operation finished without error`, ok, op);
    if (!ok) {
        console.warn(`${op}: ${state?.error ?? (finished ? 'finished with an error' : `not finished within OP_TIMEOUT=${config.opTimeout} s`)}`);
    }
    return ok;
}
