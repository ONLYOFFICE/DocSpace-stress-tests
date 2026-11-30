/**
 * Titles tell the suite's entries apart. Seeded entries are stable: setup() creates them and no
 * journey changes them, so a journey that reads "some document" or "some folder" picks only them
 * and never an entry another VU is about to delete. Transient entries live for one iteration;
 * setup() removes leftovers of failed iterations, and the seed count ignores them.
 */

/** Folders and documents setup() keeps in My documents of every pool user. */
export const SEEDED_FOLDER = 'Folder ';
export const SEEDED_FILE = 'Document ';
/** Documents of the shared public room. */
export const PUBLIC_FILE = 'Public document ';

/** Entries j4, j6 and j7 create and remove in the same iteration. */
export const TRANSIENT_UPLOAD = 'Upload ';
export const TRANSIENT_FOLDER = 'Work ';
export const TRANSIENT_FILES = ['Draft ', 'Report '];
export const TRANSIENT_ROOM = 'Room ';

export function isSeededFile(title: string | null | undefined): boolean {
    return !!title?.startsWith(SEEDED_FILE);
}

export function isSeededFolder(title: string | null | undefined): boolean {
    return !!title?.startsWith(SEEDED_FOLDER);
}

export function isTransient(title: string | null | undefined): boolean {
    return !!title && [TRANSIENT_UPLOAD, TRANSIENT_FOLDER, TRANSIENT_ROOM, ...TRANSIENT_FILES].some(p => title.startsWith(p));
}

/** A unique suffix for a transient title. */
export function stamp(): string {
    return `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}
