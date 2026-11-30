/**
 * J3. Search, as a pool user: by title in My documents (in the folder and with its subfolders)
 * and by title among rooms. The search words match the seeded data ("Document", "Folder") and the
 * shared public room ("Stress"), so the searches find something.
 *
 * People are not searched here: every people search and list (`searchUsersByQuery`, `getSearch`,
 * `getAllProfiles`, `searchUsersByExtendedFilter`) refuses a User with 403; j9 searches people as
 * a room admin.
 *
 * OpenSpec: file-operations (listings with a filter), room-types (rooms list).
 */
import { SortOrder } from '@onlyoffice/docspace-api-sdk/dist/models/sort-order';
import { call } from '../lib/call';
import { clients } from '../lib/client';
import { pick, think } from '../lib/think';
import { PoolUser } from '../lib/users';

const WORDS = ['Document', 'Folder', 'Document 1', 'xlsx'];
const PAGE = { count: 100, sortBy: 'DateAndTime', sortOrder: SortOrder.Descending } as const;

export async function searchJourney(user: PoolUser): Promise<void> {
    const api = clients(user.token);

    const my = await call('getMyFolder', () => api.folders.getMyFolder({ count: 1 }));
    const myId = my.response?.current?.id;
    if (myId) {
        await call('getFolderByFolderId', () =>
            api.folders.getFolderByFolderId({ folderId: myId, ...PAGE, filterValue: pick(WORDS) }));
        think();
        await call('getFolderByFolderId', () =>
            api.folders.getFolderByFolderId({ folderId: myId, ...PAGE, filterValue: pick(WORDS), withSubFolders: true }));
        think();
    }

    await call('getRoomsFolder', () => api.rooms.getRoomsFolder({ ...PAGE, filterValue: 'Stress' }));
    think();
}
