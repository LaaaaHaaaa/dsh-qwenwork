/**
 * Credential domain model, JWT parsing, identity scope key derivation,
 * and FileCredentialStore.
 */
import { type SiteId } from '../../shared/sites.js';
export declare const CREDENTIAL_SCHEMA_VERSION = 3;
export type AccountTarget = 'c' | 'biz';
export interface CredentialUser {
    readonly id: string | null;
    readonly name: string | null;
    readonly username: string | null;
    readonly email: string | null;
    readonly organizationId: string | null;
    readonly teamId: string | null;
    readonly dataPolicyAgreed: boolean;
}
export interface StoredCredential {
    readonly schemaVersion: number;
    readonly siteId: SiteId;
    readonly token: string;
    readonly refreshToken: string;
    readonly expiresAt: string | null;
    readonly refreshTokenExpiresAt: string | null;
    readonly loginDeviceId: string;
    readonly loginMethod: 'device-flow' | 'pat' | 'identity-switch';
    readonly accountTarget: AccountTarget;
    readonly gatewayOrigin?: string;
    readonly user: CredentialUser;
}
export interface CredentialStore {
    read(siteId: SiteId): Promise<StoredCredential | undefined>;
    write(siteId: SiteId, credential: StoredCredential): Promise<void>;
    update(siteId: SiteId, mutate: (current: StoredCredential | undefined) => Promise<StoredCredential | undefined>): Promise<StoredCredential | undefined>;
    clear(siteId: SiteId): Promise<boolean>;
}
export declare function resolveSiteCredentialPath(siteId: SiteId, explicit?: string, env?: NodeJS.ProcessEnv, homeDir?: string): string;
export declare function getOrCreateMachineId(filePath?: string): Promise<string>;
export declare function decodeJwtPayload(token: string): Record<string, unknown> | null;
export declare function resolveGatewayOrigin(credential: StoredCredential, siteId: SiteId): string;
/**
 * QwenWork identity scope key:
 * `v2:[authority, kind, userId, orgId]`
 */
export declare function deriveIdentityScopeKey(credential: StoredCredential, gatewayOrigin: string): string;
export declare function isTokenExpired(credential: Pick<StoredCredential, 'expiresAt'>, skewMs?: number, now?: number): boolean;
export declare function computeRefreshSkewMs(credential: Pick<StoredCredential, 'expiresAt'> & {
    readonly token?: string;
}, minSkewMs?: number): number;
export declare function normalizeCredential(raw: unknown, siteId: SiteId): StoredCredential;
export interface FileCredentialStoreOptions {
    readonly pathForSite?: (siteId: SiteId) => string;
}
export declare class FileCredentialStore implements CredentialStore {
    private readonly pathForSite;
    private readonly queues;
    constructor(options?: FileCredentialStoreOptions);
    read(siteId: SiteId): Promise<StoredCredential | undefined>;
    write(siteId: SiteId, credential: StoredCredential): Promise<void>;
    update(siteId: SiteId, mutate: (current: StoredCredential | undefined) => Promise<StoredCredential | undefined>): Promise<StoredCredential | undefined>;
    clear(siteId: SiteId): Promise<boolean>;
    private runSerialized;
}
//# sourceMappingURL=credentials.d.ts.map