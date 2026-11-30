/**
 * API clients of the generated SDK for one user. The classes are imported from their own
 * modules, not from the package root: the root re-exports every API of the product, and each VU
 * would parse all of it.
 */
import { Configuration } from '@onlyoffice/docspace-api-sdk/dist/configuration';
import { AuthenticationApi } from '@onlyoffice/docspace-api-sdk/dist/api/authentication/authentication-api';
import { FilesApi } from '@onlyoffice/docspace-api-sdk/dist/api/files/files-api';
import { FilesSettingsApi } from '@onlyoffice/docspace-api-sdk/dist/api/files/files-settings-api';
import { FoldersApi } from '@onlyoffice/docspace-api-sdk/dist/api/files/folders-api';
import { OperationsApi } from '@onlyoffice/docspace-api-sdk/dist/api/files/operations-api';
import { PeopleProfilesApi } from '@onlyoffice/docspace-api-sdk/dist/api/people/people-profiles-api';
import { PeopleSearchApi } from '@onlyoffice/docspace-api-sdk/dist/api/people/people-search-api';
import { RoomsApi } from '@onlyoffice/docspace-api-sdk/dist/api/rooms/rooms-api';
import { SharingApi } from '@onlyoffice/docspace-api-sdk/dist/api/files/sharing-api';
import { config } from './config';
import { K6FormData } from './k6-axios-adapter';

export interface Clients {
    authentication: AuthenticationApi;
    files: FilesApi;
    filesSettings: FilesSettingsApi;
    folders: FoldersApi;
    operations: OperationsApi;
    profiles: PeopleProfilesApi;
    peopleSearch: PeopleSearchApi;
    rooms: RoomsApi;
    sharing: SharingApi;
}

export function clients(token?: string): Clients {
    const configuration = new Configuration({
        basePath: config.baseUrl,
        accessToken: token,
        // The SDK sets the Bearer header only for operations that declare it; send it on all of them.
        baseOptions: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
        // The SDK builds multipart bodies with this constructor; the adapter turns it into a k6 body.
        formDataCtor: K6FormData as never,
    });
    return {
        authentication: new AuthenticationApi(configuration),
        files: new FilesApi(configuration),
        filesSettings: new FilesSettingsApi(configuration),
        folders: new FoldersApi(configuration),
        operations: new OperationsApi(configuration),
        profiles: new PeopleProfilesApi(configuration),
        peopleSearch: new PeopleSearchApi(configuration),
        rooms: new RoomsApi(configuration),
        sharing: new SharingApi(configuration),
    };
}
