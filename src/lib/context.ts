/**
 * The operation the VU is calling right now. `call()` sets it before it starts an SDK method and
 * the adapter reads it when the request goes out. A VU runs one iteration at a time and every SDK
 * call is awaited before the next one starts, so a single module-level slot is enough.
 */
import { CookieJar } from 'k6/http';

export interface RequestContext {
    /** operationId from the OpenAPI document; becomes the `op` tag of the request. */
    op?: string;
    /** Statuses that are an expected answer for this call and must not count in http_req_failed. */
    expectedStatuses?: number[];
}

let current: RequestContext = {};
let visitJar: CookieJar | undefined;

export function setRequestContext(context: RequestContext): void {
    current = context;
}

export function getRequestContext(): RequestContext {
    return current;
}

/**
 * Runs `visit` with one cookie jar for all its requests, as a browser keeps the cookies of one
 * visit: the session cookie of a sign-in (j1, which signs out with it) or the anonymous session an
 * external link opens (j8). Outside such a visit every request gets an empty jar (see the adapter).
 */
export async function withCookies<T>(jar: CookieJar, visit: () => Promise<T>): Promise<T> {
    visitJar = jar;
    try {
        return await visit();
    } finally {
        visitJar = undefined;
    }
}

export function getVisitJar(): CookieJar | undefined {
    return visitJar;
}
