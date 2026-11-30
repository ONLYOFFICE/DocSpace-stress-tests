/**
 * Stand-in for the `axios` package (esbuild aliases `axios` to this module, see build.mjs).
 * The generated SDK hands every request to `axios.request(config)`; this module sends it through
 * k6/http, so k6 measures it, and tags it:
 *   - `name`: the route with ids replaced by `{id}`, so one route is one metric series;
 *   - `op`:   the operationId set by `call()`.
 *
 * Unlike axios it never throws on a 4xx/5xx answer: the caller checks `status`.
 * Every request gets its own empty cookie jar, so it is authenticated only by its own
 * `Authorization` header. With the VU's shared jar, the `asc_auth_key` cookie of the last sign-in
 * went out with every later request, and the server authenticates by that cookie before the
 * Bearer header: an admin call made after a pool user signed in ran as that user. Inside
 * `withCookies()` (context.ts) the requests of one visit share that visit's jar instead.
 */
import http, { RefinedParams, ResponseType } from 'k6/http';
import { getRequestContext, getVisitJar } from './context';

interface RequestConfig {
    method?: string;
    url?: string;
    baseURL?: string;
    params?: Record<string, unknown>;
    headers?: Record<string, unknown>;
    data?: unknown;
    responseType?: string;
    timeout?: number;
}

export interface AdapterResponse {
    data: unknown;
    status: number;
    statusText: string;
    headers: Record<string, string>;
    config: RequestConfig;
}

/** Minimal FormData for the SDK's multipart calls (`Configuration.formDataCtor`). */
export class K6FormData {
    readonly parts: { name: string; value: unknown; filename?: string }[] = [];

    append(name: string, value: unknown, filename?: string): void {
        this.parts.push({ name, value, filename });
    }
}

/** A file part for K6FormData: bytes plus the name and content type the server sees. */
export class K6FilePart {
    constructor(
        readonly data: ArrayBuffer | string,
        readonly filename: string,
        readonly contentType = 'application/octet-stream',
    ) {}
}

const ID_SEGMENT = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/i;

/** `/api/2.0/files/folder/123` -> `/api/2.0/files/folder/{id}`. */
export function routeTemplate(path: string): string {
    return path
        .split('/')
        .map(segment => (ID_SEGMENT.test(decodeURIComponent(segment)) ? '{id}' : segment))
        .join('/');
}

function buildUrl(config: RequestConfig): string {
    let url = config.url ?? '';
    if (config.baseURL && !/^https?:\/\//i.test(url)) {
        url = config.baseURL.replace(/\/$/, '') + '/' + url.replace(/^\//, '');
    }
    if (config.params) {
        const query = Object.keys(config.params)
            .filter(k => config.params![k] != null)
            .map(k => `${encodeURIComponent(k)}=${encodeURIComponent(String(config.params![k]))}`)
            .join('&');
        if (query) {
            url += (url.includes('?') ? '&' : '?') + query;
        }
    }
    return url;
}

function buildBody(data: unknown, headers: Record<string, string>): string | Record<string, unknown> | null {
    if (data == null) {
        return null;
    }
    if (data instanceof K6FormData) {
        // k6 builds the multipart body and its boundary itself.
        delete headers['Content-Type'];
        const body: Record<string, unknown> = {};
        for (const part of data.parts) {
            body[part.name] = part.value instanceof K6FilePart
                ? http.file(part.value.data, part.value.filename, part.value.contentType)
                : String(part.value);
        }
        return body;
    }
    if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
    }
    return typeof data === 'string' ? data : JSON.stringify(data);
}

function request(config: RequestConfig): AdapterResponse {
    const method = (config.method ?? 'GET').toUpperCase();
    const url = buildUrl(config);

    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(config.headers ?? {})) {
        if (value != null && typeof value !== 'object') {
            headers[key] = String(value);
        }
    }
    const body = buildBody(config.data, headers);

    const context = getRequestContext();
    const path = url.replace(/^https?:\/\/[^/]+/i, '').split('?')[0];
    const params: RefinedParams<ResponseType> = {
        headers,
        jar: getVisitJar() ?? new http.CookieJar(),
        tags: { name: routeTemplate(path), ...(context.op ? { op: context.op } : {}) },
    };
    if (context.expectedStatuses) {
        params.responseCallback = http.expectedStatuses(...context.expectedStatuses);
    }
    if (config.responseType === 'arraybuffer' || config.responseType === 'blob') {
        params.responseType = 'binary';
    }
    if (config.timeout) {
        params.timeout = config.timeout;
    }

    const res = http.request(method, url, body as never, params);

    let responseData: unknown = res.body;
    const contentType = String(res.headers['Content-Type'] ?? '');
    if (contentType.includes('json') && typeof res.body === 'string' && res.body.length > 0) {
        try {
            responseData = JSON.parse(res.body);
        } catch {
            responseData = res.body;
        }
    }

    return {
        data: responseData,
        status: res.status,
        statusText: res.status_text || String(res.status),
        headers: res.headers,
        config,
    };
}

const k6Axios = {
    defaults: { baseURL: '', headers: {} },
    request,
    create: () => k6Axios,
};

export default k6Axios;
