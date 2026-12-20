/** Site-scoped credential refresh and account identity enrichment. */
import { type AccountIdentitySnapshot } from '../protocol/account/account-api.js';
import { type CredentialStore, type StoredCredential } from '../protocol/auth/credentials.js';
import { type SwitchIdentityTarget } from '../protocol/auth/identities.js';
import type { FetchLike } from '../protocol/request.js';
import type { IdentityItem } from '../shared/contracts.js';
import type { LoggerLike } from '../shared/logger.js';
import { type SiteId } from '../shared/sites.js';
import type { SiteTransport } from './transport.js';
export declare class SiteCredentials {
    readonly siteId: SiteId;
    readonly store: CredentialStore;
    private readonly transport;
    private readonly requestTimeoutMs?;
    private readonly logger?;
    private refreshInflight;
    private proactiveRefreshCooldownUntil;
    readonly site: import("../shared/sites.js").SitePreset;
    constructor(siteId: SiteId, store: CredentialStore, transport: SiteTransport, requestTimeoutMs?: number | undefined, logger?: LoggerLike | undefined);
    reset(): void;
    fetchAt(endpoint: string): FetchLike;
    gateway(cred: StoredCredential): {
        siteId: "cn" | "intl";
        endpoint: string;
        token: string;
        fetchImpl: FetchLike;
        timeoutMs: number | undefined;
    };
    private auth;
    hasCredential(): Promise<boolean>;
    getValidCredential(opts?: {
        forceRefresh?: boolean;
        now?: number;
    }): Promise<StoredCredential>;
    listIdentities(signal?: AbortSignal): Promise<IdentityItem[]>;
    switchIdentity(target: SwitchIdentityTarget, signal?: AbortSignal): Promise<StoredCredential>;
    exchangePat(personalToken: string, machineIdPath?: string, signal?: AbortSignal): Promise<StoredCredential>;
    private resolveMissingTeamId;
    persistAccountIdentity(expectedToken: string, identity: AccountIdentitySnapshot): Promise<StoredCredential | undefined>;
    backfillCredentialIdentity(credential: StoredCredential, signal?: AbortSignal): Promise<StoredCredential>;
    private refreshSerialized;
}
//# sourceMappingURL=site-credentials.d.ts.map