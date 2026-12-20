/**
 * Unified bounded HTTP text/JSON request helpers with consistent QwenError mapping.
 */
import { type QwenErrorCodeValue } from './errors.js';
import { type RequestDeadline } from './request-timeout.js';
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
/** Keep the deadline active while reading the body, not just until headers arrive. */
export declare function requestText(options: RequestDeadline & {
    readonly maxBytes?: number;
}, send: (signal: AbortSignal) => Promise<Response>): Promise<{
    response: Response;
    text: string;
}>;
export interface JsonRequestOptions {
    readonly label: string;
    readonly operation: string;
    readonly url: string;
    readonly init: Omit<RequestInit, 'signal'>;
    readonly fetchImpl?: FetchLike;
    readonly timeoutMs?: number;
    readonly maxBytes?: number;
    readonly signal?: AbortSignal;
    /** Error code thrown when network/transport/timeout fails. Defaults to `API_ERROR`. */
    readonly networkErrorCode?: QwenErrorCodeValue;
    /** Error code thrown on HTTP 401/403 (when `clientErrorCode` is unset). Defaults to `API_UNAUTHORIZED`. */
    readonly unauthorizedCode?: QwenErrorCodeValue;
    /** Optional override for HTTP 4xx status codes (e.g. `PAT_INVALID`, `REFRESH_REJECTED`). */
    readonly clientErrorCode?: QwenErrorCodeValue;
    /** Specific HTTP 4xx statuses routed to `clientErrorCode`; defaults to all 400..499. */
    readonly clientErrorStatuses?: readonly number[];
    /** Error code thrown for non-OK responses not matched above. Defaults to `API_ERROR`. */
    readonly httpErrorCode?: QwenErrorCodeValue;
    /** Error code thrown when response body is invalid JSON. Defaults to `SCHEMA_INVALID`. */
    readonly schemaErrorCode?: QwenErrorCodeValue;
}
export declare function requestJson(options: JsonRequestOptions): Promise<{
    readonly response: Response;
    readonly data: unknown;
}>;
//# sourceMappingURL=request.d.ts.map