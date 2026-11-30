/**
 * J9. People, as a room admin: the first page of the accounts list, a search by name with the
 * extended filter, and one account's profile by its email.
 *
 * Invitations (`inviteUsers`) are left out of the load on purpose: each call creates pending
 * accounts and sends letters, a repeat for the same addresses changes nothing, and the portal
 * limits the rate of the call, so a load run would measure the rate limiter.
 *
 * OpenSpec: people-and-groups.
 */
import { SortOrder } from '@onlyoffice/docspace-api-sdk/dist/models/sort-order';
import { call } from '../lib/call';
import { clients } from '../lib/client';
import { pick, think } from '../lib/think';
import { Pool, PoolUser } from '../lib/users';

export async function peopleJourney(manager: PoolUser, pool: Pool): Promise<void> {
    const api = clients(manager.token);

    await call('getAllProfiles', () =>
        api.profiles.getAllProfiles({ count: 100, sortBy: 'displayName', sortOrder: SortOrder.Ascending }));
    think();

    await call('searchUsersByExtendedFilter', () =>
        api.peopleSearch.searchUsersByExtendedFilter({ filterValue: 'Stress', count: 100 }));
    think();

    const someone = pick(pool.users);
    if (someone) {
        await call('getProfileByEmail', () => api.profiles.getProfileByEmail({ email: someone.email }));
    }
    think();
}
