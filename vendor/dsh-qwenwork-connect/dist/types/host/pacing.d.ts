/**
 * Per-site, per-target-bucket client request pacing & 429 cooldown tracker.
 *
 * Keeps concurrent bursts (e.g. session-title + first user prompt or rapid tool
 * loops) spaced according to configured per-target intervals, and freezes only
 * the rate-limited bucket for `Retry-After + cooldownBufferMs` on HTTP/SSE 429.
 */
import type { ResolvedPluginConfig } from '../runtime/config.js';
import type { SiteId } from '../shared/sites.js';
export type PacingConfig = ResolvedPluginConfig['pacing'];
export declare class RequestPacer {
    private readonly buckets;
    private readonly now;
    constructor(now?: () => number);
    private resolveBucket;
    private resolveIntervalMs;
    private stateFor;
    /**
     * Wait until the target bucket's minimum interval and any active 429 cooldown
     * have elapsed. Re-reads config each slice so `.volatile()` edits apply live.
     */
    wait(siteId: SiteId, model: string, getConfig: () => PacingConfig, signal?: AbortSignal): Promise<void>;
    /**
     * Freeze only the rate-limited target bucket after a 429 / RATE_LIMIT failure.
     * No-op when pacing is disabled.
     */
    recordRateLimit(siteId: SiteId, model: string, retryAfterMs: number | undefined, getConfig: () => PacingConfig): void;
}
//# sourceMappingURL=pacing.d.ts.map