/**
 * Incremental RFC-compliant Server-Sent Events (SSE) parser with strict 8 MiB
 * per-event / tail UTF-8 byte ceiling.
 */
export declare const MAX_SSE_EVENT_BYTES: number;
export interface SseEvent {
    readonly event?: string;
    readonly data: string;
}
export declare class SseParser {
    private buffer;
    private eventName;
    private dataLines;
    private dataBytes;
    private readonly decoder;
    done: boolean;
    push(chunk: string | Uint8Array): SseEvent[];
    flush(): SseEvent[];
    private drain;
    private processLine;
    private dispatchEvent;
    private abortOverflow;
}
//# sourceMappingURL=sse.d.ts.map