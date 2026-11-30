/**
 * J5. Open and download: a seeded document of My documents (names.ts; j4 and j6 delete their own
 * documents within seconds), its card, the editor configuration the client asks for before it
 * opens the editor, the download through a presigned address, and the file's history. The editor
 * itself (Document Server) is not loaded.
 *
 * The address comes from `getPresignedUri` (`.../presigneduri`); `getPresignedFileUri`
 * (`.../presigned`) is rewritten to the host the document service reaches and may not be reachable
 * from outside. The download carries the user's token: without it the file handler answers 403 to
 * this address (2026-11-29, local stand). For an anonymous `action=stream` request
 * `FileHandler.ashx.cs::StreamFileAsync` requires the document service's signature header besides
 * the `stream_auth` key, while the spec says an app that cannot sign in can download from it.
 *
 * OpenSpec: file-operations (file info, download), file-sharing (presigned link), history-and-audit.
 */
import http from 'k6/http';
import { call } from '../lib/call';
import { clients } from '../lib/client';
import { isSeededFile } from '../lib/names';
import { verify } from '../lib/verify';
import { pick, think } from '../lib/think';
import { PoolUser } from '../lib/users';

export async function openDownloadJourney(user: PoolUser): Promise<void> {
    const api = clients(user.token);

    const my = await call('getMyFolder', () => api.folders.getMyFolder({ count: 100 }));
    const file = pick(((my.response?.files ?? []) as { id?: number; title?: string | null }[]).filter(f => isSeededFile(f.title)));
    const fileId = file?.id;
    if (!fileId) {
        return;
    }
    think();

    await call('getFileInfo', () => api.files.getFileInfo({ fileId }));
    think();

    await call('openEditFile', () => api.files.openEditFile({ fileId }));
    think();

    const link = await call('getPresignedUri', () => api.files.getPresignedUri({ fileId }));
    const url = link.response;
    if (url) {
        // Not an SDK call: the address points at the file handler, outside the OpenAPI document.
        const res = http.get(url, {
            headers: { Authorization: `Bearer ${user.token}` },
            responseType: 'none',
            jar: new http.CookieJar(),
            tags: { name: 'presigned file download', op: 'downloadFile' },
        });
        verify('downloadFile: status 2xx', res.status >= 200 && res.status < 300, 'downloadFile');
    }
    think();

    await call('getFileHistory', () => api.files.getFileHistory({ fileId, count: 25 }));
    think();
}
