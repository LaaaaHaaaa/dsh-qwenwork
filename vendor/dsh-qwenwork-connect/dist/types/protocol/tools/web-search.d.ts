/**
 * QwenWork built-in MaaS Web Search endpoint:
 * POST {maasBase}/v1/tools/web-search (using T2 MaaS Bearer token)
 */
import { type FetchLike } from '../request.js';
export declare const MAAS_WEB_SEARCH_PATH = "/v1/tools/web-search";
export type WebSearchTimeRange = 'day' | 'week' | 'month' | 'year';
export interface WebSearchResultItem {
    readonly title: string;
    readonly url: string;
    readonly content?: string;
    readonly snippet?: string;
    readonly publishedAt?: string;
    readonly siteName?: string;
    readonly score?: number;
    readonly rank: number;
}
export interface WebSearchResponse {
    readonly provider?: string;
    readonly query: string;
    readonly results: readonly WebSearchResultItem[];
}
export declare function runMaasWebSearch(options: {
    readonly maasBaseUrl: string;
    readonly accessToken: string;
    readonly sessionId: string;
    readonly query: string;
    readonly maxResults?: number;
    readonly timeRange?: WebSearchTimeRange;
    readonly fetchImpl: FetchLike;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
}): Promise<WebSearchResponse>;
//# sourceMappingURL=web-search.d.ts.map