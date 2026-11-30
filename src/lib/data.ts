/**
 * Test data the journeys read. Each pool user gets SEED_FOLDERS folders and SEED_FILES empty
 * documents in My documents (titles in names.ts); only the missing part is created, so a reused
 * pool is filled once. Leftovers of iterations that failed half-way (transient titles) are
 * deleted for good first, so My documents do not grow from run to run.
 */
import { call } from './call';
import { clients } from './client';
import { config } from './config';
import { isSeededFile, isSeededFolder, isTransient, SEEDED_FILE, SEEDED_FOLDER } from './names';
import { waitForOperation } from './ops';
import { PoolUser } from './users';

const EXTENSIONS = ['docx', 'xlsx', 'pptx'];
/** The server refuses a listing page over 100 entries with 400. */
const PAGE = 100;

interface Entry {
    id?: number;
    title?: string | null;
}

/** Every folder and file of a folder, page by page; throws if a page fails. */
async function listAll(user: PoolUser, folderId: number): Promise<{ folders: Entry[]; files: Entry[] }> {
    const api = clients(user.token);
    const folders: Entry[] = [];
    const files: Entry[] = [];
    for (let startIndex = 0; ; startIndex += PAGE) {
        const page = await call('getFolderByFolderId', () =>
            api.folders.getFolderByFolderId({ folderId, count: PAGE, startIndex }));
        if (!page.response) {
            throw new Error(`Cannot list My documents of ${user.email}: status ${page.status}`);
        }
        const pageFolders = (page.response.folders ?? []) as Entry[];
        const pageFiles = (page.response.files ?? []) as Entry[];
        folders.push(...pageFolders);
        files.push(...pageFiles);
        if (pageFolders.length + pageFiles.length < PAGE || startIndex + PAGE >= page.response.total) {
            return { folders, files };
        }
    }
}

/** With SEED_FOLDERS=0 and SEED_FILES=0 nothing is seeded or cleaned, and Files is not called here. */
export function seedingWanted(): boolean {
    return config.seedFolders > 0 || config.seedFiles > 0;
}

export async function seedMyDocuments(user: PoolUser): Promise<void> {
    if (!seedingWanted()) {
        return;
    }
    const api = clients(user.token);
    const my = await call('getMyFolder', () => api.folders.getMyFolder({ count: 1 }));
    const myId = my.response?.current?.id;
    if (!myId) {
        throw new Error(`My documents of ${user.email} are not available: status ${my.status}`);
    }

    const { folders, files } = await listAll(user, myId);

    const leftoverFolders = folders.filter(f => isTransient(f.title) && f.id).map(f => f.id!);
    const leftoverFiles = files.filter(f => isTransient(f.title) && f.id).map(f => f.id!);
    if (leftoverFolders.length + leftoverFiles.length > 0) {
        const startedAt = Date.now();
        const deletion = await call('deleteBatchItems', () => api.operations.deleteBatchItems({
            deleteBatchRequestDto: {
                folderIds: leftoverFolders, fileIds: leftoverFiles, immediately: true, returnSingleOperation: true,
            },
        }));
        await waitForOperation(api, 'deleteBatchItems', deletion.response, startedAt);
    }

    // Folders j6 left in the Trash. Only setup() empties the Trash: no journey runs yet, so no other
    // VU of this account can race on the call (see j6). The Trash is read first: on an empty Trash
    // the call queues nothing and answers with every unread delete operation of the account, so its
    // first entry would be someone else's job.
    const trash = await call('getTrashFolder', () => api.folders.getTrashFolder({ count: 1 }));
    if ((trash.response?.total ?? 0) > 0) {
        const startedAt = Date.now();
        const emptied = await call('emptyTrash', () => api.operations.emptyTrash({ single: true }));
        await waitForOperation(api, 'emptyTrash', emptied.response, startedAt);
    }

    for (let i = folders.filter(f => isSeededFolder(f.title)).length; i < config.seedFolders; i++) {
        await call('createFolder', () =>
            api.folders.createFolder({ folderId: myId, createFolderRequest: { title: `${SEEDED_FOLDER}${i + 1}` } }));
    }
    for (let i = files.filter(f => isSeededFile(f.title)).length; i < config.seedFiles; i++) {
        const ext = EXTENSIONS[i % EXTENSIONS.length];
        await call('createFile', () =>
            api.files.createFile({ folderId: myId, createFileRequest: { title: `${SEEDED_FILE}${i + 1}.${ext}` } }));
    }
}
