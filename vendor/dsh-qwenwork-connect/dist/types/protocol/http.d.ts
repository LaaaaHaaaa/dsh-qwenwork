/**
 * Bounded Web Fetch response reading, timestamp/expiry helpers, and adapter envelope unwrapping.
 */
export declare const DEFAULT_MAX_RESPONSE_BYTES: number;
export interface ReadResponseTextOptions {
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
    readonly maxBytes?: number;
}
export declare function readResponseText(response: Response, options?: ReadResponseTextOptions): Promise<string>;
export declare function isRecord(value: unknown): value is Record<string, unknown>;
export declare function asNonEmptyString(value: unknown): string | null;
export declare function asFiniteNumber(value: unknown): number | null;
export declare function parsePositiveSeconds(value: unknown): number | null;
export declare function numericTimestampMs(value: unknown): number | null;
export declare function normalizeTimestampIso(value: unknown): string | null;
export declare function futureIsoOrNull(iso: string | null, now?: number): string | null;
export interface TokenExpiries {
    readonly expiresAt: string | null;
    readonly refreshTokenExpiresAt: string | null;
}
/**
 * Resolve access-token and refresh-token ISO expiry timestamps from snake/camel
 * gateway payloads plus optional JWT `exp` claim fallback.
 */
export declare function resolveTokenExpiries(sources: readonly Record<string, unknown>[], jwtExp: unknown, now?: number): TokenExpiries;
/**
 * Unwrap standard QwenWork `/api/v1/adapter/*` `{ code: "ok", data: { ... } }` envelope.
 */
export declare function unwrapAdapterData(payload: unknown, operation: string): Record<string, unknown>;
export declare function pickRequestId(headers: Headers): string | undefined;
//# sourceMappingURL=http.d.ts.map