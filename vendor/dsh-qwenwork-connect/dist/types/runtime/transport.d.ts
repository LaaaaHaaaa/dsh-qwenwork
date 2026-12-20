/**
 * Gateway/MaaS HTTP transport with VPC TLS support (custom CA or explicit insecureTls)
 * and `/algo/api/v1/ping` health probe.
 */
import type { FetchLike } from '../protocol/request.js';
export declare const GATEWAY_PING_PATH = "/algo/api/v1/ping";
export interface VpcTlsOptions {
    readonly caCertPath?: string;
    readonly insecureTls?: boolean;
}
export interface SiteTransport {
    forEndpoint(endpoint: string): FetchLike;
    dispose(): void;
}
export declare function isVpcEndpoint(origin: string): boolean;
/**
 * Create a site transport that lazily constructs one shared `undici.Agent` per
 * VPC TLS configuration (`caCertPath` + `insecureTls`), safely serving concurrent
 * requests to both gateway and MaaS VPC origins without thrashing connection pools.
 */
export declare function createSiteTransport(getTlsOptions: () => VpcTlsOptions, baseFetch?: FetchLike): SiteTransport;
export declare function pingGatewayEndpoint(options: {
    readonly endpoint: string;
    readonly fetchImpl: FetchLike;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
}): Promise<{
    readonly ok: boolean;
    readonly status: number;
    readonly latencyMs: number;
}>;
//# sourceMappingURL=transport.d.ts.map