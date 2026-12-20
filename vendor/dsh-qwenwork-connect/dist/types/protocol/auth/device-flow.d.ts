/**
 * OAuth2 PKCE Device Flow for QwenWork (.cn and .ai).
 */
import { type SiteId } from '../../shared/sites.js';
import type { FetchLike } from '../request.js';
import { type CredentialStore, type StoredCredential } from './credentials.js';
export interface PkcePair {
    readonly verifier: string;
    readonly challenge: string;
}
export declare function createPkce(): PkcePair;
export declare function buildAuthUrl(params: {
    readonly siteId: SiteId;
    readonly challenge: string;
    readonly nonce: string;
    readonly machineId: string;
    readonly base?: string;
}): string;
export interface DevicePollPayload {
    readonly token: string;
    readonly nonce: string;
    readonly code_challenge: string;
    readonly code_challenge_method: 'S256';
    readonly refresh_token?: string;
    readonly refreshToken?: string;
    readonly expires_at?: string | number;
    readonly expiresAt?: string | number;
    readonly expires_in?: string | number;
    readonly expiresIn?: string | number;
    readonly refresh_token_expires_at?: string | number;
    readonly refreshTokenExpiresAt?: string | number;
    readonly refresh_token_expires_in?: string | number;
    readonly refreshTokenExpiresIn?: string | number;
    readonly user_id?: string;
    readonly user_name?: string;
}
export declare function pollDeviceToken(options: {
    readonly siteId: SiteId;
    readonly nonce: string;
    readonly verifier: string;
    readonly intervalMs?: number;
    readonly timeoutMs?: number;
    readonly perRequestTimeoutMs?: number;
    readonly fetchImpl?: FetchLike;
    readonly base?: string;
    readonly signal?: AbortSignal;
}): Promise<DevicePollPayload>;
export declare function credentialFromPollPayload(payload: DevicePollPayload, params: {
    readonly siteId: SiteId;
    readonly machineId: string;
    readonly now?: number;
}): StoredCredential;
export interface DeviceLoginSession {
    readonly siteId: SiteId;
    readonly url: string;
    readonly machineId: string;
    readonly wait: (signal?: AbortSignal) => Promise<StoredCredential>;
}
/**
 * Shared PKCE session factory used by both `SiteRuntime` and standalone CLI flows.
 */
export declare function createDeviceLoginSession(options: {
    readonly siteId: SiteId;
    readonly machineIdPath?: string;
    readonly intervalMs?: number;
    readonly timeoutMs?: number;
    readonly fetchImpl?: FetchLike;
    readonly base?: string;
    readonly signal?: AbortSignal;
}): Promise<DeviceLoginSession>;
export declare function startDeviceLogin(options: {
    readonly siteId: SiteId;
    readonly store: CredentialStore;
    readonly machineIdPath?: string;
    readonly intervalMs?: number;
    readonly timeoutMs?: number;
    readonly fetchImpl?: FetchLike;
    readonly base?: string;
    readonly signal?: AbortSignal;
    readonly onUrl?: (url: string) => void;
}): Promise<{
    readonly siteId: SiteId;
    readonly url: string;
    readonly machineId: string;
    readonly credential: StoredCredential;
}>;
//# sourceMappingURL=device-flow.d.ts.map