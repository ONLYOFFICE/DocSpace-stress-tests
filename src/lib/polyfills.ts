/**
 * The generated SDK builds every request path with `new URL(path, DUMMY_BASE_URL)` and
 * `new URLSearchParams(url.search)`. The k6 runtime has neither global, so this module adds the
 * small subset the SDK uses: `pathname`, `search`, `hash` and the query-string methods.
 * It must be imported before the SDK (see main.ts).
 */

type Pair = [string, string];

function decode(part: string): string {
    return decodeURIComponent(part.replace(/\+/g, ' '));
}

class SearchParamsPolyfill {
    private pairs: Pair[] = [];

    constructor(init?: string) {
        const query = (init ?? '').replace(/^\?/, '');
        if (!query) {
            return;
        }
        for (const piece of query.split('&')) {
            if (!piece) {
                continue;
            }
            const eq = piece.indexOf('=');
            const key = eq < 0 ? piece : piece.slice(0, eq);
            const value = eq < 0 ? '' : piece.slice(eq + 1);
            this.pairs.push([decode(key), decode(value)]);
        }
    }

    has(key: string): boolean {
        return this.pairs.some(([k]) => k === key);
    }

    get(key: string): string | null {
        const found = this.pairs.find(([k]) => k === key);
        return found ? found[1] : null;
    }

    getAll(key: string): string[] {
        return this.pairs.filter(([k]) => k === key).map(([, v]) => v);
    }

    set(key: string, value: unknown): void {
        const index = this.pairs.findIndex(([k]) => k === key);
        if (index < 0) {
            this.pairs.push([key, String(value)]);
            return;
        }
        this.pairs[index][1] = String(value);
        this.pairs = this.pairs.filter(([k], i) => k !== key || i === index);
    }

    append(key: string, value: unknown): void {
        this.pairs.push([key, String(value)]);
    }

    delete(key: string): void {
        this.pairs = this.pairs.filter(([k]) => k !== key);
    }

    forEach(callback: (value: string, key: string) => void): void {
        this.pairs.forEach(([k, v]) => callback(v, k));
    }

    toString(): string {
        return this.pairs
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
            .join('&');
    }
}

class UrlPolyfill {
    origin: string;
    pathname: string;
    hash: string;
    private query = '';

    /** Like the real URL: reads back with a leading `?` (or empty) whatever form was assigned. */
    get search(): string {
        return this.query;
    }

    set search(value: string) {
        const query = (value ?? '').replace(/^\?/, '');
        this.query = query ? '?' + query : '';
    }

    constructor(url: string, base?: string) {
        const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
        const full = absolute ? url : (base ?? '').replace(/\/+$/, '') + (url.startsWith('/') ? url : '/' + url);

        const hashAt = full.indexOf('#');
        const withoutHash = hashAt < 0 ? full : full.slice(0, hashAt);
        this.hash = hashAt < 0 ? '' : full.slice(hashAt);

        const queryAt = withoutHash.indexOf('?');
        const withoutQuery = queryAt < 0 ? withoutHash : withoutHash.slice(0, queryAt);
        this.search = queryAt < 0 ? '' : withoutHash.slice(queryAt);

        const originMatch = /^([a-z][a-z0-9+.-]*:\/\/[^/]+)(.*)$/i.exec(withoutQuery);
        this.origin = originMatch ? originMatch[1] : '';
        this.pathname = (originMatch ? originMatch[2] : withoutQuery) || '/';
    }

    get href(): string {
        return this.origin + this.pathname + this.search + this.hash;
    }

    toString(): string {
        return this.href;
    }
}

const g = globalThis as Record<string, unknown>;
if (typeof g.URLSearchParams === 'undefined') {
    g.URLSearchParams = SearchParamsPolyfill;
}
if (typeof g.URL === 'undefined') {
    g.URL = UrlPolyfill;
}
