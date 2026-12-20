import { type DriverRequestInput, type DriverStreamEvent } from '../protocol/drivers/index.js';
import { type WebSearchResponse, type WebSearchTimeRange } from '../protocol/tools/web-search.js';
import type { ApiProtocol } from '../shared/catalog.js';
import type { PingResponse } from '../shared/contracts.js';
import type { SiteCredentials } from './site-credentials.js';
import { type SiteTransport } from './transport.js';
export interface OpenModelStreamOptions {
    readonly protocol: ApiProtocol;
    readonly input: DriverRequestInput;
    readonly sessionId: string;
    readonly requestId?: string;
    readonly taskType?: string;
    readonly signal?: AbortSignal;
    readonly headerTimeoutMs?: number;
    readonly firstContentTimeoutMs?: number;
    readonly idleTimeoutMs?: number;
    readonly extraHeaders?: Readonly<Record<string, string>>;
    readonly onHeaders?: (info: {
        readonly status: number;
        readonly requestId?: string;
        readonly contentType: string | null;
        readonly maasBaseUrl: string;
        readonly path: string;
    }) => void;
}
export interface OpenModelStreamResult {
    readonly response: Response;
    readonly requestId?: string;
    readonly maasBaseUrl: string;
    readonly events: AsyncIterable<DriverStreamEvent>;
}
export interface WebSearchOptions {
    readonly query: string;
    readonly maxResults?: number;
    readonly timeRange?: WebSearchTimeRange;
    readonly sessionId?: string;
    readonly signal?: AbortSignal;
}
export declare class ModelGateway {
    private readonly credentials;
    private readonly transport;
    private readonly requestTimeoutMs?;
    private readonly sessionBroker;
    constructor(credentials: SiteCredentials, transport: SiteTransport, requestTimeoutMs?: number | undefined);
    clear(): void;
    get lastBaseUrl(): string | undefined;
    openModelStream(options: OpenModelStreamOptions): Promise<OpenModelStreamResult>;
    runWebSearch(params: WebSearchOptions): Promise<WebSearchResponse>;
    ping(signal?: AbortSignal): Promise<PingResponse>;
}
//# sourceMappingURL=model-gateway.d.ts.map