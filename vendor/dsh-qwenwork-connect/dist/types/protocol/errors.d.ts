/**
 * Structured QwenWork error taxonomy, secret redaction, and upstream
 * multi-protocol error classification mapped directly to DSH 0.3 LlmFailure codes.
 */
import type { StatusErrorPayload } from '../shared/contracts.js';
/** Canonical DSH 0.3 built-in `LlmError` failure codes emitted by this plugin. */
export type DshFailureCode = 'AUTH' | 'QUOTA' | 'RATE_LIMIT' | 'SERVER' | 'CONTEXT_WINDOW_EXCEEDED' | 'INVALID_REQUEST' | 'CONTENT_REFUSED' | 'STREAM_CLOSED';
export declare const QwenErrorCode: Readonly<{
    readonly CREDENTIALS_MISSING: "CREDENTIALS_MISSING";
    readonly TOKEN_EXPIRED_NO_REFRESH: "TOKEN_EXPIRED_NO_REFRESH";
    readonly REFRESH_REJECTED: "REFRESH_REJECTED";
    readonly REFRESH_NETWORK: "REFRESH_NETWORK";
    readonly MAAS_MINT_FAILED: "MAAS_MINT_FAILED";
    readonly MAAS_EXCHANGE_FAILED: "MAAS_EXCHANGE_FAILED";
    readonly PAT_INVALID: "PAT_INVALID";
    readonly API_UNAUTHORIZED: "API_UNAUTHORIZED";
    readonly API_ERROR: "API_ERROR";
    readonly CATALOG_SCHEMA_INVALID: "CATALOG_SCHEMA_INVALID";
    readonly SCHEMA_INVALID: "SCHEMA_INVALID";
    readonly TLS_CERTIFICATE: "TLS_CERTIFICATE";
    readonly SSE_OVERFLOW: "SSE_OVERFLOW";
    readonly LOGIN_TIMEOUT: "LOGIN_TIMEOUT";
}>;
export type QwenErrorCodeValue = (typeof QwenErrorCode)[keyof typeof QwenErrorCode];
export interface QwenErrorOptions {
    readonly status?: number;
    readonly cause?: unknown;
    readonly retryable?: boolean;
    readonly recovery?: string;
}
export declare class QwenError extends Error {
    readonly code: QwenErrorCodeValue;
    readonly status?: number;
    readonly retryable: boolean;
    readonly recovery: string;
    constructor(code: QwenErrorCodeValue, message: string, options?: QwenErrorOptions);
    toJSON(): StatusErrorPayload;
}
export declare function isQwenError(error: unknown): error is QwenError;
export declare function isAuthQwenError(error: unknown): boolean;
export declare function isTlsCertError(error: unknown): boolean;
/**
 * Unwrap an Error's `.cause` chain (and AggregateError members) so wrappers like
 * undici's `TypeError: fetch failed` preserve their root cause in diagnostics.
 */
export declare function formatErrorChain(input: unknown, maxDepth?: number): string;
export declare function redactSecrets(input: unknown, maxLength?: number): string;
export interface ParsedUpstreamFailure {
    readonly status?: number;
    readonly code?: string;
    readonly type?: string;
    readonly message: string;
    readonly retryAfterMs?: number;
}
export interface ClassifiedUpstreamFailure {
    readonly llmCode: DshFailureCode;
    readonly message: string;
    readonly status?: number;
    readonly retryAfterMs?: number;
}
export declare function parseRetryAfterHeader(value: string | null): number | undefined;
/**
 * Parse standard OpenAI, Anthropic, or Gemini JSON error envelopes.
 */
export declare function parseUpstreamErrorText(text: string): ParsedUpstreamFailure;
export declare function classifyUpstreamFailure(failure: ParsedUpstreamFailure, opts?: {
    readonly afterOutput?: boolean;
}): ClassifiedUpstreamFailure;
//# sourceMappingURL=errors.d.ts.map