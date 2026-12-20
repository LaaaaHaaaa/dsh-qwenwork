/**
 * Bounded async JSONL diagnostic request tracer (disabled by default).
 */
export interface DebugTraceConfig {
    readonly enabled: boolean;
    readonly logPath: string;
}
export declare class DebugTracer {
    private readonly getConfig;
    private readonly ensuredDirs;
    private queue;
    private pending;
    constructor(getConfig: () => DebugTraceConfig);
    record(event: string, data: Record<string, unknown>): void;
}
//# sourceMappingURL=trace.d.ts.map