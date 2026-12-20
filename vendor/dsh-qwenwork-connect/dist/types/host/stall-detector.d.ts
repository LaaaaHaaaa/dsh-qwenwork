/**
 * Pure stall detector for "announced next step without executing any tool calls".
 */
export interface StallDetectionResult {
    readonly stalled: boolean;
    readonly reason?: string;
}
export declare function detectStall(text: string, toolCallCount: number): StallDetectionResult;
//# sourceMappingURL=stall-detector.d.ts.map