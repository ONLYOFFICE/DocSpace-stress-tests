/**
 * J7. Rooms and access, as a room admin: a new collaboration or public room, two pool users
 * invited (read and editing in a collaboration room; content creators in a public room, which
 * takes users only as room manager or content creator), the member list, a document in the room
 * and its listing, the primary external link of a public room, then the room archived and
 * deleted. Both background jobs are awaited (`op_completion`), so the number of rooms stays the
 * same over a long run; a room left by a failed iteration is deleted by the next setup().
 *
 * OpenSpec: room-types, room-role-permissions, invitations, shared-links, file-operations.
 */
import { FileShare } from '@onlyoffice/docspace-api-sdk/dist/models/file-share';
import { RoomType } from '@onlyoffice/docspace-api-sdk/dist/models/room-type';
import { call } from '../lib/call';
import { clients } from '../lib/client';
import { waitForOperation } from '../lib/ops';
import { stamp, TRANSIENT_ROOM } from '../lib/names';
import { pick, think } from '../lib/think';
import { Shared } from '../lib/shared';
import { Pool, PoolUser } from '../lib/users';

export async function roomsJourney(manager: PoolUser, pool: Pool, shared: Shared): Promise<void> {
    const api = clients(manager.token);
    // A portal can restrict public rooms (setup() finds out when it creates the shared one).
    const roomType = shared.publicRoomsAllowed ? pick([RoomType.EditingRoom, RoomType.PublicRoom])! : RoomType.EditingRoom;

    const created = await call('createRoom', () => api.rooms.createRoom({
        createRoomRequestDto: { title: `${TRANSIENT_ROOM}${stamp()}`, roomType },
    }));
    const roomId = (created.response as { id?: number } | undefined)?.id;
    if (!roomId) {
        return;
    }
    think();

    const reader = pick(pool.users);
    const editor = pick(pool.users.filter(u => u !== reader));
    // Levels the room type accepts for a User (FileSecurity.AvailableRoomAccesses on the server).
    const isPublic = roomType === RoomType.PublicRoom;
    const invitations = [
        ...(reader ? [{ id: reader.id, access: isPublic ? FileShare.ContentCreator : FileShare.Read }] : []),
        ...(editor ? [{ id: editor.id, access: isPublic ? FileShare.ContentCreator : FileShare.Editing }] : []),
    ];
    if (invitations.length > 0) {
        await call('setRoomSecurity', () => api.rooms.setRoomSecurity({
            id: roomId, roomInvitationRequest: { invitations, notify: false },
        }));
    }
    await call('getRoomSecurityInfo', () => api.rooms.getRoomSecurityInfo({ id: roomId, count: 100 }));
    think();

    await call('createFile', () =>
        api.files.createFile({ folderId: roomId, createFileRequest: { title: `Room document ${stamp()}.docx` } }));
    await call('getFolderByFolderId', () => api.folders.getFolderByFolderId({ folderId: roomId, count: 100 }));
    think();

    if (isPublic) {
        await call('getRoomsPrimaryExternalLink', () => api.rooms.getRoomsPrimaryExternalLink({ id: roomId }));
        think();
    }

    await call('getRoomInfo', () => api.rooms.getRoomInfo({ id: roomId }));

    let startedAt = Date.now();
    const archive = await call('archiveRoom', () =>
        api.rooms.archiveRoom({ id: roomId, archiveRoomRequest: { deleteAfter: false } }));
    await waitForOperation(api, 'archiveRoom', archive.response, startedAt);
    think();

    startedAt = Date.now();
    const deletion = await call('deleteRoom', () =>
        api.rooms.deleteRoom({ id: roomId, deleteRoomRequest: { deleteAfter: false } }));
    await waitForOperation(api, 'deleteRoom', deletion.response, startedAt);
}
