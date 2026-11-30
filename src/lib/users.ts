/**
 * The user pool. `setup()` makes sure the pool accounts exist, signs each one in once and hands
 * the tokens to the VUs:
 * - USERS users `<USER_PREFIX>.<n>@<USER_EMAIL_DOMAIN>`, type User;
 * - MANAGERS room admins `<USER_PREFIX>.manager.<n>@<USER_EMAIL_DOMAIN>`, type RoomAdmin, who
 *   create rooms (j7) and browse people (j9).
 * All have USER_PASSWORD. The accounts are kept after the run and reused by the next one, so the
 * portal does not collect a new set of users on every run; a different USER_PREFIX gives a
 * separate pool.
 */
import exec from 'k6/execution';
import { EmployeeType } from '@onlyoffice/docspace-api-sdk/dist/models/employee-type';
import { call } from './call';
import { clients } from './client';
import { config } from './config';

export interface PoolUser {
    id: string;
    email: string;
    token: string;
}

export interface Pool {
    users: PoolUser[];
    /** Empty when the portal could not give any manager the RoomAdmin type (no free paid seat). */
    managers: PoolUser[];
}

export async function signIn(userName: string, password: string): Promise<string | undefined> {
    const { response } = await call('authenticateMe', () =>
        clients().authentication.authenticateMe({ authRequestDto: { userName, password } }));
    return response?.token ?? undefined;
}

/**
 * 0 -> "A", 25 -> "Z", 26 -> "AA". The portal's name rule (`userNameRegex` of the portal settings,
 * letters, marks, apostrophe, space and hyphen) refuses digits, so the number goes into the last
 * name as letters.
 */
function lettersOf(index: number): string {
    let n = index + 1;
    let letters = '';
    while (n > 0) {
        letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
        n = Math.floor((n - 1) / 26);
    }
    return letters;
}

interface Account {
    email: string;
    type: typeof EmployeeType.User | typeof EmployeeType.RoomAdmin;
    lastName: string;
}

interface Profile {
    id?: string;
    isRoomAdmin?: boolean;
    isAdmin?: boolean;
}

async function ensureAccount(adminToken: string, account: Account): Promise<{ user: PoolUser; profile: Profile }> {
    const api = clients(adminToken).profiles;
    const { email } = account;

    const lookup = await call('getProfileByEmail', () => api.getProfileByEmail({ email }), { expect: [200, 404] });
    let profile = lookup.response as Profile | undefined;
    if (lookup.status === 404) {
        const created = await call('addMember', () => api.addMember({
            memberRequestDto: {
                email,
                password: config.userPassword,
                type: account.type,
                firstName: 'Stress',
                lastName: account.lastName,
            },
        }));
        if (!created.ok) {
            throw new Error(`Could not create pool user ${email}: status ${created.status}`);
        }
        profile = created.response as Profile | undefined;
    }
    if (!profile?.id) {
        throw new Error(`The profile of pool user ${email} has no id: status ${lookup.status}`);
    }

    const token = await signIn(email, config.userPassword);
    if (!token) {
        throw new Error(`Pool user ${email} cannot sign in with USER_PASSWORD; ` +
            'set the password it was created with, or a new USER_PREFIX');
    }
    return { user: { id: profile.id, email, token }, profile };
}

export async function preparePool(adminToken: string): Promise<Pool> {
    const users: PoolUser[] = [];
    for (let i = 0; i < config.users; i++) {
        const { user } = await ensureAccount(adminToken, {
            email: `${config.userPrefix}.${i + 1}@${config.userEmailDomain}`,
            type: EmployeeType.User,
            lastName: `User ${lettersOf(i)}`,
        });
        users.push(user);
    }

    const managers: PoolUser[] = [];
    for (let i = 0; i < config.managers; i++) {
        const email = `${config.userPrefix}.manager.${i + 1}@${config.userEmailDomain}`;
        const { user, profile } = await ensureAccount(adminToken, {
            email,
            type: EmployeeType.RoomAdmin,
            lastName: `Manager ${lettersOf(i)}`,
        });
        // Without a free paid seat the portal creates a User instead, who cannot create rooms.
        if (profile.isRoomAdmin || profile.isAdmin) {
            managers.push(user);
        } else {
            console.warn(`${email} is not a room admin (no free paid seat?); it is left out of the managers`);
        }
    }
    return { users, managers };
}

/** The pool user of the current VU. */
export function userOfVu(users: PoolUser[]): PoolUser {
    return users[(exec.vu.idInTest - 1) % users.length];
}
