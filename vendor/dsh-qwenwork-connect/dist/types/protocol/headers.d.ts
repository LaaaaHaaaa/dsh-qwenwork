/**
 * QwenWork HTTP header builders for:
 * - Gateway REST APIs (X-QwenWork-*)
 * - MaaS Model & Tool APIs (x-mm-* attribution + x-session-id)
 */
import type { SitePreset } from '../shared/sites.js';
export declare const DESKTOP_CLIENT_REQUEST_SOURCE = "qwenwork_desktop";
export declare function resolveDeviceType(platform?: NodeJS.Platform): string;
export declare function buildGatewayClientHeaders(site: SitePreset, opts?: {
    readonly token?: string;
    readonly appModeId?: string;
}): Record<string, string>;
export interface MaasRequestHeaderParams {
    readonly token: string;
    readonly sessionId: string;
    readonly requestId?: string;
    readonly traceId?: string;
    readonly requestSetId?: string;
    readonly taskType?: string;
    readonly accept?: string;
    readonly userAgent?: string;
    readonly extraHeaders?: Readonly<Record<string, string>>;
}
export declare function buildMaasRequestHeaders(params: MaasRequestHeaderParams): Record<string, string>;
//# sourceMappingURL=headers.d.ts.map