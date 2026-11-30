/**
 * The admin of the portal under test. On a portal that has not passed the setup wizard yet (a
 * fresh local Aspire stand), setup() completes the wizard itself with ADMIN_EMAIL/ADMIN_PASSWORD,
 * or with the defaults below; on a portal past the wizard it only signs that admin in.
 *
 * The defaults are fixed, not random: the wizard runs once, and the next run has to sign in with
 * the same account. The password is hashed the way the web client hashes it (PBKDF2 with the
 * portal's own salt, `PasswordHasher.GetClientPassword` on the server), so the admin can also sign
 * in through the browser with ADMIN_PASSWORD.
 */
import { CommonSettingsApi } from '@onlyoffice/docspace-api-sdk/dist/api/settings/common-settings-api';
import { Configuration } from '@onlyoffice/docspace-api-sdk/dist/configuration';
import { call } from './call';
import { config } from './config';
import { signIn } from './users';

export const DEFAULT_ADMIN_EMAIL = 'admin@stress.example.com';
export const DEFAULT_ADMIN_PASSWORD = 'Stress-Admin-2026';

interface HashSettings {
    size?: number;
    iterations?: number;
    salt?: string | null;
}

/** The hash the web client sends instead of the password: PBKDF2-HMAC-SHA256, lowercase hex. */
async function clientPasswordHash(password: string, settings: HashSettings): Promise<string> {
    if (!settings.salt || !settings.size || !settings.iterations) {
        throw new Error('The portal did not return its password hash settings');
    }
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(settings.salt), iterations: settings.iterations },
        key,
        settings.size,
    );
    return Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Signs the admin in, completing the setup wizard first when the portal still has it. */
export async function adminToken(): Promise<string> {
    const email = config.adminEmail || DEFAULT_ADMIN_EMAIL;
    const password = config.adminPassword || DEFAULT_ADMIN_PASSWORD;
    const settingsApi = new CommonSettingsApi(new Configuration({ basePath: config.baseUrl }));

    const settings = await call('getPortalSettings', () => settingsApi.getPortalSettings({ withpassword: true }));
    if (!settings.response) {
        throw new Error(`The portal at ${config.baseUrl} does not answer: status ${settings.status}`);
    }

    const wizardToken = settings.response.wizardToken;
    if (wizardToken) {
        const passwordHash = await clientPasswordHash(password, settings.response.passwordHash ?? {});
        const wizard = await call('completeWizard', () => settingsApi.completeWizard(
            { wizardRequestDto: { email, passwordHash, lng: 'en-US', timeZone: 'UTC' } },
            { headers: { confirm: wizardToken } }));
        if (!wizard.ok) {
            throw new Error(`The setup wizard of ${config.baseUrl} failed: status ${wizard.status}`);
        }
        console.log(`Setup wizard completed: the portal admin is ${email}`);
    }

    const token = await signIn(email, password);
    if (!token) {
        throw new Error(config.adminEmail
            ? `The admin ${email} cannot sign in at ${config.baseUrl}`
            : `The portal at ${config.baseUrl} has passed the setup wizard with another admin; ` +
              'set ADMIN_EMAIL and ADMIN_PASSWORD of a DocSpace admin of it');
    }
    return token;
}
