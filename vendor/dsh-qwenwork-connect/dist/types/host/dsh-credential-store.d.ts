/**
 * DSH-native CredentialStore backed by `ctx.credentials` (`@deepseek-ai/dsh-credentials`).
 * Uses `FileCredentialStore` only when the host profile omits the `credentials` service.
 */
import { type CredentialStore, FileCredentialStore, type StoredCredential } from '../protocol/auth/credentials.js';
import type { SiteId } from '../shared/sites.js';
import type { OptionalCredentialsService } from './dsh-services.js';
export declare class DshCredentialStore implements CredentialStore {
    private readonly getDshCredentials;
    private readonly standaloneStore;
    constructor(getDshCredentials: () => OptionalCredentialsService | undefined, standaloneStore?: FileCredentialStore);
    read(siteId: SiteId): Promise<StoredCredential | undefined>;
    write(siteId: SiteId, credential: StoredCredential): Promise<void>;
    update(siteId: SiteId, mutate: (current: StoredCredential | undefined) => Promise<StoredCredential | undefined>): Promise<StoredCredential | undefined>;
    clear(siteId: SiteId): Promise<boolean>;
}
//# sourceMappingURL=dsh-credential-store.d.ts.map