import { setRequestContext } from './context';
import { verify } from './verify';

interface Wrapped {
    status: number;
    data: unknown;
}

type Payload<R> = R extends { data: { response?: infer P } } ? P : never;

export interface CallOptions {
    /** Statuses that count as success; 2xx by default. */
    expect?: number[];
}

/**
 * Calls one SDK operation and checks its status. The operationId becomes the `op` tag of the
 * request and of the check, so thresholds and the coverage report can be set per operation.
 *
 * Returns the `response` field of the answer, or `undefined` when the status is not the expected
 * one; the failed check is what makes the run red, the caller only decides whether it can go on.
 */
export async function call<R extends Wrapped>(
    op: string,
    send: () => Promise<R>,
    options: CallOptions = {},
): Promise<{ ok: boolean; status: number; response: Payload<R> | undefined }> {
    setRequestContext({ op, expectedStatuses: options.expect });
    let res: R;
    try {
        res = await send();
    } finally {
        setRequestContext({});
    }

    const ok = options.expect
        ? options.expect.includes(res.status)
        : res.status >= 200 && res.status < 300;
    verify(`${op}: status ${options.expect ? options.expect.join('|') : '2xx'}`, ok, op);

    const data = res.data as { response?: Payload<R> } | undefined;
    return { ok, status: res.status, response: ok ? data?.response : undefined };
}
