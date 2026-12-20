/** Convert protocol-neutral driver events to DSH 0.3 blocks; no runtime or I/O dependencies. */
import { LlmError, type StreamChunk } from '@deepseek-ai/dsh-llm';
import type { DriverStreamEvent } from '../protocol/drivers/types.js';
import { type ClassifiedUpstreamFailure } from '../protocol/errors.js';
export declare function upstreamLlmError(failure: ClassifiedUpstreamFailure, upstreamRequestId: string | undefined): LlmError;
interface StreamSummary {
    readonly outputChars: number;
    readonly thinkingChars: number;
    readonly toolCalls: number;
    readonly finish: Extract<StreamChunk, {
        type: 'finish';
    }>;
}
export declare function assembleStream(events: AsyncIterable<DriverStreamEvent>, upstreamRequestId: string | undefined, onFirstContent: () => void): AsyncGenerator<StreamChunk, StreamSummary>;
export {};
//# sourceMappingURL=stream-assembly.d.ts.map