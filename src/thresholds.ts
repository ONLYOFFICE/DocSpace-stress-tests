/**
 * Pass/fail rules (docs/rewrite-plan.md, section 6). Only requests and checks of the journeys
 * count (`phase:main`); the preparation in setup() stops the run by itself when it fails.
 *
 * Latency limits per operation are not set yet: they come from the first baseline run of the
 * load profile. Until then every operation gets a report-only rule (`max>=0`, always true), which
 * makes k6 show its own p95/p99 line in the summary.
 *
 * A rate rule passes on an empty sample, and so does a report-only rule: k6 shows an empty
 * `checks` sample as `rate==1` ✓. So every selected journey must send at least one request
 * (`http_reqs{phase:main,journey:<id>}`); a journey that quietly does nothing turns the run red.
 */
import { Threshold } from 'k6/options';
import { config } from './lib/config';
import { Journey } from './journeys';

/** Every operationId a journey calls (`downloadFile` and `downloadFileByLink` are the file-handler GETs of j5 and j8); keep in step with src/journeys. */
export const OPERATIONS = [
    'authenticateMe',
    'getSelfProfile',
    'getRootFolders',
    'getRoomsFolder',
    'getMyFolder',
    'getFolderByFolderId',
    'getRecentFolder',
    'getFavoritesFolder',
    'getRoomInfo',
    'uploadFile',
    'createUploadSessionInFolder',
    'uploadAsyncSession',
    'finalizeSession',
    'getFileInfo',
    'openEditFile',
    'getPresignedUri',
    'downloadFile',
    'getFileHistory',
    'createFolder',
    'createFile',
    'updateFile',
    'copyBatchItems',
    'moveBatchItems',
    'deleteBatchItems',
    'logout',
    'getOperationStatuses',
    'createRoom',
    'setRoomSecurity',
    'getRoomSecurityInfo',
    'getRoomsPrimaryExternalLink',
    'archiveRoom',
    'deleteRoom',
    'getExternalShareData',
    'downloadFileByLink',
    'getAllProfiles',
    'searchUsersByExtendedFilter',
    'getProfileByEmail',
];

/** Operations that start a background job; their whole duration is the `op_completion` trend. */
export const BACKGROUND_OPERATIONS = ['copyBatchItems', 'moveBatchItems', 'deleteBatchItems', 'archiveRoom', 'deleteRoom'];

export function buildThresholds(journeys: Journey[]): Record<string, Threshold[]> {
    const thresholds: Record<string, Threshold[]> = { 'http_reqs{phase:main}': ['count>0'] };
    for (const journey of journeys) {
        thresholds[`http_reqs{phase:main,journey:${journey.id}}`] = ['count>0'];
    }

    switch (config.profile) {
        case 'smoke':
            thresholds['http_req_failed{phase:main}'] = ['rate==0'];
            thresholds['checks{phase:main}'] = ['rate==1'];
            break;
        case 'stress':
            // A stress run is expected to break; it is read from the graphs, not from pass/fail.
            break;
        default:
            thresholds['http_req_failed{phase:main}'] = ['rate<0.01'];
            thresholds['checks{phase:main}'] = ['rate>0.99'];
            thresholds['dropped_iterations'] = ['count==0'];
    }

    // The failure rule also holds for every journey alone, so a journey with few requests (j8, j9)
    // cannot hide its failures in the requests of the others.
    const failedRule = thresholds['http_req_failed{phase:main}'];
    if (failedRule) {
        for (const journey of journeys) {
            thresholds[`http_req_failed{phase:main,journey:${journey.id}}`] = failedRule;
        }
    }

    for (const op of OPERATIONS) {
        thresholds[`http_req_duration{phase:main,op:${op}}`] = ['max>=0'];
    }
    for (const op of BACKGROUND_OPERATIONS) {
        thresholds[`op_completion{phase:main,op:${op}}`] = ['max>=0'];
    }
    return thresholds;
}
