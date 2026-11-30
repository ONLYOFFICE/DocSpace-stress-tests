/**
 * J1. Sign-in and the start page: the user signs in and the client loads the profile, the section
 * roots and the first page of rooms, as the web client does after the login form; then signs out.
 * The visit keeps its cookies (withCookies), so `logout` ends the session the sign-in opened:
 * the call ends only the session of the cookie it gets, and sessions would pile up otherwise.
 *
 * OpenSpec: portal-settings (sign-in), people-and-groups (own profile), room-types (rooms list).
 */
import http from 'k6/http';
import { SortOrder } from '@onlyoffice/docspace-api-sdk/dist/models/sort-order';
import { call } from '../lib/call';
import { clients } from '../lib/client';
import { config } from '../lib/config';
import { withCookies } from '../lib/context';
import { think } from '../lib/think';
import { PoolUser, signIn } from '../lib/users';

export async function signInJourney(user: PoolUser): Promise<void> {
    await withCookies(new http.CookieJar(), async () => {
        const token = await signIn(user.email, config.userPassword);
        if (!token) {
            return;
        }
        const api = clients(token);

        await call('getSelfProfile', () => api.profiles.getSelfProfile());
        await call('getRootFolders', () => api.folders.getRootFolders());
        await call('getRoomsFolder', () =>
            api.rooms.getRoomsFolder({ count: 100, sortBy: 'DateAndTime', sortOrder: SortOrder.Descending }));
        think();

        await call('logout', () => api.authentication.logout());
    });
}
