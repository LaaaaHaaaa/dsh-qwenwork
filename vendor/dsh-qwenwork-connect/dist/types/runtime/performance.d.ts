import type { PerfSummary } from '../shared/contracts.js';
export interface PerfSample {
    readonly ttftMs: number;
    readonly charsPerSec: number;
    readonly totalMs: number;
    readonly outputChars: number;
}
/** Independent rolling windows for the site and each model. */
export declare class SitePerformance {
    private readonly all;
    private readonly byModel;
    record(modelId: string, sample: PerfSample): void;
    summary(modelId?: string): PerfSummary | undefined;
}
//# sourceMappingURL=performance.d.ts.map