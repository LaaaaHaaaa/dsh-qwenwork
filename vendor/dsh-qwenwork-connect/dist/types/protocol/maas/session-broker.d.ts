/**
 * QwenWork T1 -> T2 MaaS Session Credential Broker:
 * - Mints per-session short-lived MaaS Bearer keys via `POST /api/desktop-sessions`
 * - Rotates near-expiry T2 keys via `POST {maasBase}/v1/access-tokens/exchange` at ttl/2
 * - Singleflight per session, identity-scope isolated, targeted 401 invalidation
 */
import { type SiteId } from '../../shared/sites.js';
import { type FetchLike } from '../request.js';
export declare const DESKTOP_SESSIONS_PATH = "/api/desktop-sessions";
export declare const ACCESS_TOKEN_EXCHANGE_PATH = "/v1/access-tokens/exchange";
export interface MaasSessionCredential {
    readonly credentialId: string;
    readonly accessToken: string;
    readonly baseUrl: string;
    readonly sessionId: string;
    readonly expiresAtMs: number;
    readonly ttlMs: number;
}
export interface MaasSessionBrokerOptions {
    readonly siteId: SiteId;
    readonly getHostToken: () => Promise<{
        readonly token: string;
        readonly endpoint: string;
        readonly identityScopeKey: string;
    }>;
    readonly fetchForEndpoint?: (endpoint: string) => FetchLike;
    readonly fetchImpl?: FetchLike;
    readonly timeoutMs?: number;
    readonly now?: () => number;
}
/**
 * `/api/desktop-sessions` validates `session_id` strictly as a UUID.
 * - Valid UUIDs are preserved verbatim (lowercased).
 * - Non-UUID session IDs (such as DSH `session-<uuid>` or arbitrary IDs) are
 *   deterministically mapped to a stable RFC-4122 v5-shaped UUID so all turns
 *   in the same conversation share one MaaS session & prompt cache.
 */
export declare function normalizeDesktopSessionUuid(sessionId: string | undefined): string | undefined;
export declare class MaasSessionBroker {
    private readonly siteId;
    private readonly getHostToken;
    private readonly resolveFetch;
    private readonly timeoutMs;
    private readonly now;
    private cache;
    constructor(options: MaasSessionBrokerOptions);
    getLastKnownBaseUrl(): string | undefined;
    acquire(params?: {
        readonly sessionId?: string;
        readonly rejectedCredentialId?: string;
        readonly signal?: AbortSignal;
    }): Promise<MaasSessionCredential>;
    invalidate(sessionId: string | undefined, credentialId?: string): void;
    clear(): void;
    private isExpired;
    private isUsable;
    private resolveFresh;
    private mint;
    private exchange;
}
//# sourceMappingURL=session-broker.d.ts.map