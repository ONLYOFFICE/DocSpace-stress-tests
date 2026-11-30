/**
 * J2. Navigation and listings: My documents, a subfolder, the next page of a long listing,
 * Recent, Favorites and a room with its contents. The subfolder is a seeded one and the room is
 * not a transient one of j7 (names.ts): entries other VUs are about to delete would answer 404.
 *
 * OpenSpec: file-operations (listings), room-types (room info).
 */
import { SortOrder } from '@onlyoffice/docspace-api-sdk/dist/models/sort-order';
import { call } from '../lib/call';
import { clients } from '../lib/client';
import { isSeededFolder, TRANSIENT_ROOM } from '../lib/names';
import { pick, think } from '../lib/think';
import { PoolUser } from '../lib/users';

const PAGE = 100;

interface Entry {
    id?: number;
    title?: string | null;
}
const BY_DATE = { count: PAGE, sortBy: 'DateAndTime', sortOrder: SortOrder.Descending } as const;

export async function navigationJourney(user: PoolUser): Promise<void> {
    const api = clients(user.token);

    const my = await call('getMyFolder', () => api.folders.getMyFolder(BY_DATE));
    think();

    const myContent = my.response;
    if (myContent?.current?.id && myContent.total > PAGE) {
        await call('getFolderByFolderId', () =>
            api.folders.getFolderByFolderId({ folderId: myContent.current!.id!, ...BY_DATE, startIndex: PAGE }));
        think();
    }

    const folder = pick(((myContent?.folders ?? []) as Entry[]).filter(f => isSeededFolder(f.title)));
    const folderId = folder?.id;
    if (folderId) {
        await call('getFolderByFolderId', () => api.folders.getFolderByFolderId({ folderId, ...BY_DATE }));
        think();
    }

    await call('getRecentFolder', () => api.folders.getRecentFolder(BY_DATE));
    think();

    await call('getFavoritesFolder', () => api.folders.getFavoritesFolder(BY_DATE));
    think();

    const rooms = await call('getRoomsFolder', () => api.rooms.getRoomsFolder(BY_DATE));
    const room = pick(((rooms.response?.folders ?? []) as Entry[]).filter(r => !r.title?.startsWith(TRANSIENT_ROOM)));
    const roomId = room?.id;
    if (roomId) {
        await call('getRoomInfo', () => api.rooms.getRoomInfo({ id: roomId }));
        await call('getFolderByFolderId', () => api.folders.getFolderByFolderId({ folderId: roomId, ...BY_DATE }));
    }
    think();
}
