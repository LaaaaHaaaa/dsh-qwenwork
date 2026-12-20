/**
 * QwenWork T1 device token refresh:
 * POST /api/v1/deviceToken/refresh
 * Sends { refresh_token, target: "c" | "biz", team_id?, client_id, redirect_uri }.
 */
import { type SiteId } from '../../shared/sites.js';
import { type FetchLike } from '../request.js';
import { type StoredCredential } from './credentials.js';
export declare const REFRESH_PATH = "/api/v1/deviceToken/refresh";
export interface ParsedRefreshResponse {
    readonly token: string;
    readonly refreshToken: string | null;
    readonly expiresAt: string | null;
    readonly refreshTokenExpiresAt: string | null;
}
export declare function buildRefreshRequestBody(credential: Pick<StoredCredential, 'refreshToken' | 'accountTarget' | 'user'>, siteId: SiteId): Record<string, unknown>;
export declare function parseRefreshResponse(json: unknown, now?: number): ParsedRefreshResponse;
export declare function refreshDeviceToken(options: {
    readonly siteId: SiteId;
    readonly endpoint: string;
    readonly credential: StoredCredential;
    readonly fetchImpl: FetchLike;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly now?: number;
}): Promise<ParsedRefreshResponse>;
//# sourceMappingURL=token-refresh.d.ts.map