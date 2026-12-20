/**
 * Auto-continue at the DSH 0.3 `agent/turn-stopping` boundary, using only
 * committed session events folded through `ctx.sessionProjections`.
 */
import { z } from 'zod';
import type { HostContext, LoggerLike } from './dsh-services.js';
declare const STALL_STEER_SOURCE_KIND = "qwenwork-stall-continue";
declare module '@deepseek-ai/dsh-llm' {
    interface MessageSourceMap {
        [STALL_STEER_SOURCE_KIND]: {
            kind: typeof STALL_STEER_SOURCE_KIND;
        };
    }
}
declare const StallProjectionStateSchema: z.ZodObject<{
    turn: z.ZodNullable<z.ZodNumber>;
    continues: z.ZodNumber;
    stalledProvider: z.ZodNullable<z.ZodString>;
}, z.core.$strip>;
export type StallProjectionState = Readonly<z.infer<typeof StallProjectionStateSchema>>;
export declare function installStallGuard(ctx: HostContext, options: {
    readonly rawConfig: unknown;
    readonly providers: readonly string[];
    readonly logger?: LoggerLike;
}): () => void;
export {};
//# sourceMappingURL=stall-guard.d.ts.map