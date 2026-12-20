/**
 * Single source of truth for QwenWork 2.8.0 site presets.
 * Shared across host, protocol, runtime, CLI, and browser client bundles.
 */
export declare const SITE_CN: "cn";
export declare const SITE_INTL: "intl";
export declare const SITE_IDS: readonly ["cn", "intl"];
export type SiteId = (typeof SITE_IDS)[number];
export declare const DEFAULT_CONTEXT_WINDOW = 1000000;
export declare const DEFAULT_MAX_OUTPUT_TOKENS = 131072;
export declare const HARD_MAX_OUTPUT_TOKENS = 393216;
export interface SitePreset {
    readonly id: SiteId;
    readonly label: string;
    readonly provider: string;
    readonly gateway: string;
    readonly clientId: string;
    readonly redirectUri: string;
    readonly appVersion: string;
    readonly appReleaseVersion: string;
    readonly appBuild: string;
    readonly appMode: string;
    readonly credentialFile: string;
    readonly envCredentialFile: string;
}
export declare const SITES: Readonly<Record<SiteId, SitePreset>>;
export declare function parseSiteId(value: unknown): SiteId | undefined;
export declare function normalizeSiteId(value: unknown, fallback?: SiteId): SiteId;
export declare function isKnownSite(value: unknown): boolean;
export declare function siteOf(siteId: SiteId): SitePreset;
export declare function siteIdOfProvider(provider: unknown): SiteId | undefined;
//# sourceMappingURL=sites.d.ts.map