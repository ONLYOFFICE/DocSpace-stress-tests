/**
 * J4. Upload: a document in one request, or a file just over the portal's `chunkUploadSize` in two
 * parts (src/lib/upload.ts), then the file card. The
 * uploaded file is deleted for good at the end and the deletion is awaited, so My documents of
 * a pool user keep their size over a long run.
 *
 * OpenSpec: file-operations (upload, delete), quotas (used space on upload).
 */
import { call } from '../lib/call';
import { clients } from '../lib/client';
import { stamp, TRANSIENT_UPLOAD } from '../lib/names';
import { waitForOperation } from '../lib/ops';
import { Shared } from '../lib/shared';
import { pick, think } from '../lib/think';
import { CHUNKED_EXTENSION, SAMPLES, uploadChunked, uploadSmall } from '../lib/upload';
import { PoolUser } from '../lib/users';

/** Share of the uploads that go in parts; the rest are one-request uploads. */
const CHUNKED_SHARE = 0.4;

export async function uploadJourney(user: PoolUser, shared: Shared): Promise<void> {
    const api = clients(user.token);

    const my = await call('getMyFolder', () => api.folders.getMyFolder({ count: 1 }));
    const myId = my.response?.current?.id;
    if (!myId) {
        return;
    }
    think();

    let fileId: number | undefined;
    if (Math.random() < CHUNKED_SHARE) {
        fileId = await uploadChunked(api, myId, `${TRANSIENT_UPLOAD}${stamp()}.${CHUNKED_EXTENSION}`, shared.chunkSize);
    } else {
        const sample = pick(SAMPLES)!;
        fileId = await uploadSmall(api, myId, sample, `${TRANSIENT_UPLOAD}${stamp()}.${sample.name.split('.').pop()}`);
    }
    if (!fileId) {
        return;
    }
    think();

    await call('getFileInfo', () => api.files.getFileInfo({ fileId }));
    think();

    const startedAt = Date.now();
    const deletion = await call('deleteBatchItems', () => api.operations.deleteBatchItems({
        deleteBatchRequestDto: { fileIds: [fileId], immediately: true, returnSingleOperation: true },
    }));
    await waitForOperation(api, 'deleteBatchItems', deletion.response, startedAt);
}
