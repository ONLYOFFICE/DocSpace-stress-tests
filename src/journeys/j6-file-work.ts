/**
 * J6. Work with files in My documents: a new folder and a new document, a rename, a copy and a
 * move of the document into the folder, the folder's listing, the folder to the Trash and then
 * deleted from the Trash for good. Every background operation is awaited (`op_completion`); the
 * journey leaves My documents and the Trash as it found them.
 *
 * The journey deletes its own folder from the Trash instead of emptying the Trash: VUs that share
 * a pool account would race on `emptyTrash` — when the Trash is already empty the call queues
 * nothing and answers with every delete operation of the account, taking the finished results of
 * the other VUs. setup() empties the Trash of each pool user once, while no journey runs.
 *
 * OpenSpec: file-operations (create, rename, copy, move, delete, Trash).
 */
import { FileConflictResolveType } from '@onlyoffice/docspace-api-sdk/dist/models/file-conflict-resolve-type';
import { call } from '../lib/call';
import { clients } from '../lib/client';
import { stamp, TRANSIENT_FILES, TRANSIENT_FOLDER } from '../lib/names';
import { waitForOperation } from '../lib/ops';
import { think } from '../lib/think';
import { PoolUser } from '../lib/users';

export async function fileWorkJourney(user: PoolUser): Promise<void> {
    const api = clients(user.token);

    const my = await call('getMyFolder', () => api.folders.getMyFolder({ count: 1 }));
    const myId = my.response?.current?.id;
    if (!myId) {
        return;
    }

    const folder = await call('createFolder', () =>
        api.folders.createFolder({ folderId: myId, createFolderRequest: { title: `${TRANSIENT_FOLDER}${stamp()}` } }));
    const folderId = folder.response?.id;
    if (!folderId) {
        return;
    }
    think();

    const file = await call('createFile', () =>
        api.files.createFile({ folderId: myId, createFileRequest: { title: `${TRANSIENT_FILES[0]}${stamp()}.docx` } }));
    const fileId = file.response?.id;
    think();

    if (fileId) {
        await call('updateFile', () =>
            api.files.updateFile({ fileId, updateFileRequest: { title: `${TRANSIENT_FILES[1]}${stamp()}.docx` } }));
        think();

        let startedAt = Date.now();
        const copy = await call('copyBatchItems', () => api.operations.copyBatchItems({
            batchRequestDto: {
                fileIds: [fileId], destFolderId: folderId, conflictResolveType: FileConflictResolveType.Duplicate,
                returnSingleOperation: true,
            },
        }));
        await waitForOperation(api, 'copyBatchItems', copy.response, startedAt);
        think();

        startedAt = Date.now();
        const move = await call('moveBatchItems', () => api.operations.moveBatchItems({
            batchRequestDto: {
                fileIds: [fileId], destFolderId: folderId, conflictResolveType: FileConflictResolveType.Duplicate,
                returnSingleOperation: true,
            },
        }));
        await waitForOperation(api, 'moveBatchItems', move.response, startedAt);
        think();
    }

    await call('getFolderByFolderId', () => api.folders.getFolderByFolderId({ folderId, count: 100 }));
    think();

    let startedAt = Date.now();
    const trash = await call('deleteBatchItems', () => api.operations.deleteBatchItems({
        deleteBatchRequestDto: { folderIds: [folderId], immediately: false, returnSingleOperation: true },
    }));
    await waitForOperation(api, 'deleteBatchItems', trash.response, startedAt);
    think();

    // Deleting an item that lies in the Trash deletes it for good.
    startedAt = Date.now();
    const purge = await call('deleteBatchItems', () => api.operations.deleteBatchItems({
        deleteBatchRequestDto: { folderIds: [folderId], immediately: true, returnSingleOperation: true },
    }));
    await waitForOperation(api, 'deleteBatchItems', purge.response, startedAt);
}
