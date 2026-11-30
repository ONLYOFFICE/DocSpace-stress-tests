/**
 * J8. A visitor without an account opens the external link of the shared public room: the link
 * data, the room listing, a document's card and its download. Every request carries the link's
 * request token in the `Request-Token` header, as the web client sends it; none is signed in.
 * The visit keeps its cookies (withCookies), as a browser does: `getExternalShareData` opens an
 * anonymous session whose cookie the later requests of the visit send back.
 *
 * OpenSpec: shared-links, room-types (public room), file-operations (download).
 */
import http from 'k6/http';
import { ExternalShareStatus } from '@onlyoffice/docspace-api-sdk/dist/models/external-share-status';
import { call } from '../lib/call';
import { clients } from '../lib/client';
import { Shared } from '../lib/shared';
import { withCookies } from '../lib/context';
import { PUBLIC_FILE } from '../lib/names';
import { pick, think } from '../lib/think';
import { verify } from '../lib/verify';

export async function externalLinkJourney(shared: Shared): Promise<void> {
    const room = shared.publicRoom;
    if (!room) {
        return;
    }
    const jar = new http.CookieJar();
    await withCookies(jar, () => visit(room, jar));
}

async function visit(room: NonNullable<Shared['publicRoom']>, jar: http.CookieJar): Promise<void> {
    const api = clients();
    const withToken = { headers: { 'Request-Token': room.requestToken } };

    const data = await call('getExternalShareData', () =>
        api.sharing.getExternalShareData({ key: room.requestToken }, withToken));
    // The call reports a refused link in `status`, not with an HTTP error code.
    const status = (data.response as { status?: number } | undefined)?.status;
    verify('getExternalShareData: link status Ok', status === ExternalShareStatus.Ok, 'getExternalShareData');
    if (status !== ExternalShareStatus.Ok) {
        return;
    }
    think();

    const listing = await call('getFolderByFolderId', () =>
        api.folders.getFolderByFolderId({ folderId: room.id, count: 100 }, withToken));
    const file = pick(((listing.response?.files ?? []) as { id?: number; title?: string | null }[])
        .filter(f => f.title?.startsWith(PUBLIC_FILE)));
    const fileId = file?.id;
    if (!fileId) {
        return;
    }
    think();

    const info = await call('getFileInfo', () => api.files.getFileInfo({ fileId }, withToken));
    const viewUrl = (info.response as { viewUrl?: string | null } | undefined)?.viewUrl;
    if (viewUrl) {
        // Not an SDK call: `viewUrl` points at the file handler, outside the OpenAPI document.
        const res = http.get(viewUrl, {
            headers: { 'Request-Token': room.requestToken },
            responseType: 'none',
            jar,
            tags: { name: 'file download by link', op: 'downloadFileByLink' },
        });
        verify('downloadFileByLink: status 2xx', res.status >= 200 && res.status < 300, 'downloadFileByLink');
    }
    think();
}
