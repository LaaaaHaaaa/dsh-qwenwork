/**
 * QwenWork multi-identity directory and hot identity switch:
 * - GET  /api/v1/adapter/auth/identities
 * - POST /api/v1/adapter/auth/switch
 */
import type { IdentityItem } from '../../shared/contracts.js';
import { type SiteId } from '../../shared/sites.js';
import { type FetchLike } from '../request.js';
import { type AccountTarget, type StoredCredential } from './credentials.js';
export declare const AUTH_IDENTITIES_PATH = "/api/v1/adapter/auth/identities";
export declare const AUTH_SWITCH_PATH = "/api/v1/adapter/auth/switch";
export declare function parseIdentitiesPayload(payload: unknown, currentCredential: StoredCredential): IdentityItem[];
export declare function fetchAuthIdentities(options: {
    readonly siteId: SiteId;
    readonly endpoint: string;
    readonly credential: StoredCredential;
    readonly fetchImpl: FetchLike;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
}): Promise<IdentityItem[]>;
export interface SwitchIdentityTarget {
    readonly target: AccountTarget;
    readonly teamId?: string;
    readonly orgId?: string;
}
export declare function switchAuthIdentity(options: {
    readonly siteId: SiteId;
    readonly endpoint: string;
    readonly credential: StoredCredential;
    readonly target: SwitchIdentityTarget;
    readonly fetchImpl: FetchLike;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly now?: number;
}): Promise<StoredCredential>;
//# sourceMappingURL=identities.d.ts.map