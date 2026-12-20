/** ModelGateway times the response headers; this reader times progress in the SSE body. */
import type { DriverStreamEvent, DriverStreamParser } from '../protocol/drivers/types.js';
export declare const DEFAULT_HEADER_TIMEOUT_MS = 180000;
export declare const DEFAULT_FIRST_CONTENT_TIMEOUT_MS = 90000;
export declare const DEFAULT_IDLE_TIMEOUT_MS = 300000;
export interface StreamWatchdogOptions {
    readonly streamAbort: AbortController;
    readonly callerSignal?: AbortSignal;
    readonly firstContentTimeoutMs: number;
    readonly idleTimeoutMs: number;
}
export declare function iterateDriverEvents(response: Response, driverParser: DriverStreamParser, opts: StreamWatchdogOptions): AsyncIterable<DriverStreamEvent>;
//# sourceMappingURL=stream-watchdog.d.ts.map