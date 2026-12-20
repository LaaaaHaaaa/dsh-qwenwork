/**
 * QwenWork account context, 3-bucket wallets, and enterprise quota reset API:
 * - GET /api/v1/adapter/user/account-context?include=user,plan,quota,page,data_sharing
 * - GET /api/v1/adapter/user/wallets
 * - GET /api/v1/adapter/biz/settings/enterprise/quota (enterprise accounts only)
 */
import type { DataPolicyMode, DataPolicyState, WalletBreakdown } from '../../shared/contracts.js';
import { type SiteId } from '../../shared/sites.js';
import { type FetchLike } from '../request.js';
export declare const ACCOUNT_CONTEXT_PATH = "/api/v1/adapter/user/account-context?include=user,plan,quota,page,data_sharing";
export declare const ACCOUNT_SETTINGS_PATH = "/api/v1/adapter/user/account-settings";
export declare const USER_WALLETS_PATH = "/api/v1/adapter/user/wallets";
export declare const ENTERPRISE_SETTINGS_PATH = "/api/v1/adapter/biz/settings/enterprise";
export declare const ENTERPRISE_QUOTA_PATH = "/api/v1/adapter/biz/settings/enterprise/quota";
export declare const ENTERPRISE_DATA_SHARING_MODULE = "data-sharing-mode";
export interface AccountIdentitySnapshot {
    readonly isBiz: boolean;
    readonly organizationId: string | null;
    readonly teamId: string | null;
}
export interface AccountOverview {
    readonly user: {
        readonly id: string | null;
        readonly name: string | null;
        readonly username: string | null;
        readonly email: string | null;
        readonly isBiz: boolean;
        readonly organizationId: string | null;
        readonly organizationName: string | null;
        readonly teamId: string | null;
    };
    readonly plan: {
        readonly pid: string | null;
        readonly name: string | null;
        readonly isPersonalVersion: boolean;
        readonly nextDueDate: string | null;
    };
    readonly quota: {
        readonly remaining: number | null;
        readonly total: number | null;
        readonly used: number | null;
        readonly usedPercentage: number | null;
        readonly nextResetAt: string | null;
    };
    readonly wallets: WalletBreakdown;
    readonly dataSharingMode?: DataPolicyMode;
}
interface AccountRequestOptions {
    readonly siteId: SiteId;
    readonly endpoint: string;
    readonly token: string;
    readonly fetchImpl: FetchLike;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
}
export declare function parseWalletsPayload(payload: unknown): WalletBreakdown;
export declare function parseAccountIdentityPayload(contextPayload: unknown): AccountIdentitySnapshot;
export declare function parseAccountContextPayload(contextPayload: unknown, wallets: WalletBreakdown, nextResetAt?: string | null): AccountOverview;
export declare function fetchEnterpriseDataPolicy(options: AccountRequestOptions): Promise<DataPolicyState | null>;
export declare function updateDataPolicySetting(options: AccountRequestOptions & {
    readonly mode: DataPolicyMode;
}): Promise<DataPolicyState>;
export declare function fetchAccountIdentity(options: AccountRequestOptions): Promise<AccountIdentitySnapshot>;
export declare function fetchAccountOverview(options: AccountRequestOptions): Promise<AccountOverview>;
export {};
//# sourceMappingURL=account-api.d.ts.map