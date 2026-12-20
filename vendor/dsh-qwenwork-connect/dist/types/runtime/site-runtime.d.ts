/** Public per-site facade. Owns login transitions and the lifetime of identity-bound state. */
import type { AccountOverview } from '../protocol/account/account-api.js';
import { type CredentialStore, type StoredCredential } from '../protocol/auth/credentials.js';
import type { SwitchIdentityTarget } from '../protocol/auth/identities.js';
import type { FetchLike } from '../protocol/request.js';
import type { WebSearchResponse } from '../protocol/tools/web-search.js';
import type { ModelCatalogEntry, ModelCatalogSnapshot } from '../shared/catalog.js';
import type { DataPolicyMode, DataPolicyState, IdentityItem, LoginStartResponse, LoginStatusResponse, PerfSummary, PingResponse, SiteStatusResponse } from '../shared/contracts.js';
import type { LoggerLike } from '../shared/logger.js';
import { type SiteId, type SitePreset } from '../shared/sites.js';
import { type ResolvedPluginConfig } from './config.js';
import { type OpenModelStreamOptions, type OpenModelStreamResult, type WebSearchOptions } from './model-gateway.js';
import { type PerfSample } from './performance.js';
export type { OpenModelStreamOptions, OpenModelStreamResult, PerfSample };
export interface SiteRuntimeOptions {
    readonly siteId: SiteId;
    readonly store: CredentialStore;
    /** Plain config object or reactive accessor (e.g. Host Schemastery unwrapper). */
    readonly rawConfig: unknown | (() => unknown);
    readonly logger?: LoggerLike;
    readonly fetchImpl?: FetchLike;
    readonly machineIdPath?: string;
    readonly requestTimeoutMs?: number;
    readonly onCatalogChanged?: (siteId: SiteId) => void;
}
export declare class SiteRuntime {
    private readonly options;
    readonly siteId: SiteId;
    readonly site: SitePreset;
    private readonly transport;
    private readonly credentials;
    private readonly gateway;
    private readonly catalog;
    private readonly performance;
    private account;
    private login;
    private loginController?;
    private identityWrites;
    private disposed;
    constructor(options: SiteRuntimeOptions);
    private resolveRawConfig;
    config(): ResolvedPluginConfig;
    disabledModels(): string[];
    allModels(): readonly ModelCatalogEntry[];
    catalogMetadata(): ModelCatalogSnapshot | null;
    visibleModels(): ModelCatalogEntry[];
    findModel(modelId: string): ModelCatalogEntry | undefined;
    subtaskRoute(purpose: string): import("../shared/catalog.js").SubtaskRouteEntry | undefined;
    hasCatalogLoaded(): boolean;
    hasCredential(): Promise<boolean>;
    getValidCredential(opts?: {
        forceRefresh?: boolean;
        now?: number;
    }): Promise<StoredCredential>;
    startBackgroundCatalogSync(): void;
    onCredentialsReady(): void;
    refreshCatalog(force?: boolean): Promise<readonly ModelCatalogEntry[]>;
    openModelStream(options: OpenModelStreamOptions): Promise<OpenModelStreamResult>;
    runWebSearch(params: WebSearchOptions): Promise<WebSearchResponse>;
    ping(signal?: AbortSignal): Promise<PingResponse>;
    recordPerf(modelId: string, sample: PerfSample): void;
    perfSummary(modelId?: string): PerfSummary | undefined;
    fetchAccountOverviewCached(force?: boolean): Promise<AccountOverview>;
    updateDataPolicy(mode: DataPolicyMode, signal?: AbortSignal): Promise<DataPolicyState>;
    buildStatusResponse(force?: boolean, signal?: AbortSignal): Promise<SiteStatusResponse>;
    listIdentities(signal?: AbortSignal): Promise<IdentityItem[]>;
    switchIdentity(target: SwitchIdentityTarget, signal?: AbortSignal): Promise<StoredCredential>;
    loginWithPat(personalToken: string, signal?: AbortSignal): Promise<StoredCredential>;
    /**
     * Synchronous-await device-flow login for CLI / headless callers, sharing the
     * exact same VPC transport, credential store serialization, and enterprise
     * `teamId` backfill as browser-initiated login.
     */
    loginWithDeviceFlow(opts?: {
        readonly onUrl?: (url: string) => void;
        readonly signal?: AbortSignal;
    }): Promise<{
        readonly url: string;
        readonly credential: StoredCredential;
    }>;
    startLogin(): Promise<LoginStartResponse>;
    getLoginStatus(): LoginStatusResponse;
    logout(): Promise<boolean>;
    invalidateCaches(): void;
    dispose(): void;
    private resetIdentity;
    private cancelLogin;
    private beginLogin;
    private changeIdentity;
    private commitLogin;
}
//# sourceMappingURL=site-runtime.d.ts.map