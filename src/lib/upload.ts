/**
 * Uploads. The sample files are read once per VU in the init context (k6 allows `open()` only
 * there) from dist/assets, which `npm run bundle` copies from assets/.
 *
 * - `uploadSmall`: one multipart request, `POST api/2.0/files/{folderId}/upload` (uploadFile);
 * - `uploadChunked`: `POST .../session` (createUploadSessionInFolder), the parts with
 *   `POST .../session/{id}/upload` (uploadAsyncSession), then `PUT .../session/{id}/finalize`
 *   (finalizeSession), as the web client uploads a file.
 *
 * The parts are cut as the web client cuts them (`chunkUploadSize` of the files settings, in the
 * client's `packages/client/src/store/uploadDataStore/chunkUpload.helpers.ts`): every part but the
 * last is exactly `chunkUploadSize` long. A session opened for fewer bytes than that is one the
 * portal expects in a single part: it stores every part it is sent as a version of its own, so a
 * file below `chunkUploadSize` cut into smaller parts ends up truncated, with a size in the
 * database that neither the stored bytes nor the used space have. The chunked upload therefore
 * sends a file just over `chunkUploadSize`, in two parts.
 */
import { call } from './call';
import { Clients } from './client';
import { K6FilePart } from './k6-axios-adapter';

export interface Sample {
    name: string;
    contentType: string;
    data: ArrayBuffer;
}

function sample(name: string, contentType: string): Sample {
    return { name, contentType, data: open(`./assets/${name}`, 'b') };
}

/** The documents of the one-request upload, all below `chunkUploadSize`. */
export const SAMPLES: Sample[] = [
    sample('sample.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
    sample('sample.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'),
    sample('sample.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    sample('sample.pdf', 'application/pdf'),
];

/** Bytes the chunked upload sends after its first, full part: its file is `chunkUploadSize` + this. */
export const CHUNKED_TAIL = 256 * 1024;
/** Extension of the chunked upload's file of zero bytes, a type no editor opens. */
export const CHUNKED_EXTENSION = 'bin';

/**
 * A full part of zero bytes, made on the first chunked upload of a VU and sent as is; the last
 * part is a slice of it. With the default `chunkUploadSize` of 10 MB, a VU that runs j4 holds
 * 10 MB more.
 */
let fullPart: ArrayBuffer | undefined;

function part(chunkSize: number, length: number): ArrayBuffer {
    if (!fullPart || fullPart.byteLength !== chunkSize) {
        fullPart = new ArrayBuffer(chunkSize);
    }
    return length === chunkSize ? fullPart : fullPart.slice(0, length);
}

/** Returns the id of the new file, or undefined after a failed check. */
export async function uploadSmall(api: Clients, folderId: number, file: Sample, title: string): Promise<number | undefined> {
    const res = await call('uploadFile', () => api.folders.uploadFile({
        folderId,
        createNewIfExist: true,
        file: new K6FilePart(file.data, title, file.contentType) as never,
    }));
    const created = res.response as { id?: number }[] | undefined;
    return created?.[0]?.id;
}

/**
 * Uploads a file of `chunkSize` + `CHUNKED_TAIL` zero bytes in two parts, `chunkSize` being the
 * portal's `chunkUploadSize`. Returns the id of the new file, or undefined after a failed check.
 */
export async function uploadChunked(api: Clients, folderId: number, title: string,
                                    chunkSize: number): Promise<number | undefined> {
    const size = chunkSize + CHUNKED_TAIL;
    const session = await call('createUploadSessionInFolder', () => api.operations.createUploadSessionInFolder({
        folderId,
        sessionRequest: { fileName: title, fileSize: size, createNewIfExist: true },
    }));
    const sessionId = (session.response as { id?: string | null } | undefined)?.id;
    if (!sessionId) {
        return undefined;
    }

    for (let offset = 0, number = 1; offset < size; offset += chunkSize, number++) {
        const chunk = part(chunkSize, Math.min(chunkSize, size - offset));
        const sent = await call('uploadAsyncSession', () => api.operations.uploadAsyncSession({
            folderId,
            sessionId,
            chunkNumber: number,
            file: new K6FilePart(chunk, title) as never,
        }));
        if (!sent.ok) {
            return undefined;
        }
    }

    const done = await call('finalizeSession', () => api.operations.finalizeSession({ folderId, sessionId }));
    return (done.response as { id?: number } | undefined)?.id;
}
