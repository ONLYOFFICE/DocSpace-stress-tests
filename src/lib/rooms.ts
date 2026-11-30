/**
 * Rooms setup() prepares.
 *
 * The shared public room: found by title or created by the admin, with a few documents, every
 * pool user and manager a member, and the request token of its primary external link for the
 * anonymous journey (j8). A public room takes users only as room manager or content creator
 * (`FileSecurity.AvailableRoomAccesses` on the server), so the pool joins as content creators; no
 * journey writes to the room. It is kept and reused by later runs, like the pool, so every pool
 * user sees at least this room in the Rooms section (j2). Only j8 needs it: a refusal is a warning,
 * and setup() stops only when j8 is selected and the room has no link.
 *
 * Leftover rooms: j7 creates a room per iteration and deletes it at the end; a room left by an
 * iteration that failed half-way is deleted here, in the active rooms and in the archive.
 */
import { FileShare } from '@onlyoffice/docspace-api-sdk/dist/models/file-share';
import { RoomType } from '@onlyoffice/docspace-api-sdk/dist/models/room-type';
import { SearchArea } from '@onlyoffice/docspace-api-sdk/dist/models/search-area';
import { call } from './call';
import { clients } from './client';
import { PUBLIC_FILE, TRANSIENT_ROOM } from './names';
import { waitForOperation } from './ops';
import { Shared } from './shared';
import { Pool, PoolUser } from './users';

export const PUBLIC_ROOM_TITLE = 'Stress public room';
const PUBLIC_ROOM_FILES = 3;

interface Entry {
    id?: number;
    title?: string | null;
}

export interface PublicRoomResult {
    /** Missing when the room could not be created or has no link token; setup() decides whether j8 needs it. */
    room: Shared['publicRoom'];
    /** False when the portal refused to create a public room (403): j7 then creates only collaboration rooms. */
    publicRoomsAllowed: boolean;
}

/**
 * Prepares the room and reports what went wrong as warnings: only j8 needs the room, so a portal
 * that restricts public rooms must not stop the journeys that do not.
 */
export async function preparePublicRoom(adminToken: string, pool: Pool): Promise<PublicRoomResult> {
    const api = clients(adminToken);

    const found = await call('getRoomsFolder', () =>
        api.rooms.getRoomsFolder({ filterValue: PUBLIC_ROOM_TITLE, count: 100 }));
    const existing = ((found.response?.folders ?? []) as Entry[]).find(r => r.title === PUBLIC_ROOM_TITLE);
    let roomId = existing?.id;
    if (!roomId) {
        const created = await call('createRoom', () => api.rooms.createRoom({
            createRoomRequestDto: { title: PUBLIC_ROOM_TITLE, roomType: RoomType.PublicRoom },
        }), { expect: [200, 403] });
        if (created.status === 403) {
            console.warn(`The portal refuses to create public rooms: no "${PUBLIC_ROOM_TITLE}", j7 creates collaboration rooms only`);
            return { room: undefined, publicRoomsAllowed: false };
        }
        roomId = (created.response as Entry | undefined)?.id;
    }
    if (!roomId) {
        console.warn(`Cannot find or create "${PUBLIC_ROOM_TITLE}" (status ${found.status})`);
        return { room: undefined, publicRoomsAllowed: true };
    }

    const content = await call('getFolderByFolderId', () => api.folders.getFolderByFolderId({ folderId: roomId!, count: 100 }));
    const documents = ((content.response?.files ?? []) as Entry[]).filter(f => f.title?.startsWith(PUBLIC_FILE)).length;
    for (let i = documents; i < PUBLIC_ROOM_FILES; i++) {
        await call('createFile', () =>
            api.files.createFile({ folderId: roomId!, createFileRequest: { title: `${PUBLIC_FILE}${i + 1}.docx` } }));
    }

    // Idempotent: the call skips members who already have this access and sends no letters.
    const members = [...pool.users, ...pool.managers];
    if (members.length > 0) {
        const invited = await call('setRoomSecurity', () => api.rooms.setRoomSecurity({
            id: roomId!,
            roomInvitationRequest: {
                invitations: members.map(u => ({ id: u.id, access: FileShare.ContentCreator })),
                notify: false,
            },
        }));
        if (!invited.ok) {
            // j8 does not need the members; j2 then sees no room for some users and skips its room step.
            console.warn(`Cannot add the pool to "${PUBLIC_ROOM_TITLE}": status ${invited.status}`);
        }
    }

    const link = await call('getRoomsPrimaryExternalLink', () => api.rooms.getRoomsPrimaryExternalLink({ id: roomId! }));
    const share = link.response as { sharedLink?: { requestToken?: string | null }; sharedTo?: { requestToken?: string | null } } | undefined;
    const requestToken = share?.sharedLink?.requestToken ?? share?.sharedTo?.requestToken;
    if (!requestToken) {
        console.warn(`"${PUBLIC_ROOM_TITLE}" has no external link token (status ${link.status})`);
        return { room: undefined, publicRoomsAllowed: true };
    }
    return { room: { id: roomId, requestToken }, publicRoomsAllowed: true };
}

/** Deletes the transient rooms (j7) a manager left in the active rooms or in the archive. */
export async function deleteLeftoverRooms(manager: PoolUser): Promise<void> {
    const api = clients(manager.token);
    for (const searchArea of [SearchArea.Active, SearchArea.Archive]) {
        const found = await call('getRoomsFolder', () =>
            api.rooms.getRoomsFolder({ searchArea, filterValue: TRANSIENT_ROOM.trim(), count: 100 }));
        const leftovers = ((found.response?.folders ?? []) as Entry[])
            .filter(r => r.id && r.title?.startsWith(TRANSIENT_ROOM));
        for (const room of leftovers) {
            const startedAt = Date.now();
            const deletion = await call('deleteRoom', () =>
                api.rooms.deleteRoom({ id: room.id!, deleteRoomRequest: { deleteAfter: false } }), { expect: [200, 403, 404] });
            if (deletion.status === 200) {
                await waitForOperation(api, 'deleteRoom', deletion.response, startedAt);
            }
        }
    }
}
