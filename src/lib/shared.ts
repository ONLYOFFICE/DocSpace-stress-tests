/** What setup() reads from the portal once and every journey may use. */
export interface Shared {
    /** Part size of a chunked upload, bytes: the portal's `chunkUploadSize`; 0 when j4 is not selected. */
    chunkSize: number;
    /**
     * The shared public room (src/lib/rooms.ts): every pool user is a member, and j8 opens it as
     * an anonymous visitor with `requestToken`. Missing when setup() could not prepare it.
     */
    publicRoom?: { id: number; requestToken: string };
    /** False when the portal refused to create a public room; j7 then creates collaboration rooms only. */
    publicRoomsAllowed: boolean;
}
