/**
 * Native DSH 0.3 LlmAdapter for QwenWork (.cn & .ai).
 * Dispatches strictly via `chat-modes-v2` model format to native MaaS ProtocolDrivers
 * (`anthropic/messages`, `openai/chat-completions`, `openai/responses`, `gemini`) with T1->T2 auth.
 */
import { type GenerateOptions, LlmAdapter, type LlmImageRequestPricing, type LlmModelInfo, type LlmProviderInfo, type LlmResolvedModelInfo, type PreparedAdapterCall, type ResolvedRetryPolicy, type StreamChunk } from '@deepseek-ai/dsh-llm';
import type { SiteRuntime } from '../runtime/site-runtime.js';
import { type SiteId } from '../shared/sites.js';
import type { ImageAttachmentRef, ImageRequestTarget, OptionalAttachmentsService, OptionalFsService } from './dsh-services.js';
import type { DebugTracer } from './trace.js';
export interface QwenWorkAdapterOptions {
    readonly runtimes: ReadonlyMap<SiteId, SiteRuntime>;
    readonly getAttachments?: () => OptionalAttachmentsService | undefined;
    readonly getFs?: () => OptionalFsService | undefined;
    readonly tracer?: DebugTracer;
}
export declare class QwenWorkLlmAdapter extends LlmAdapter {
    private readonly runtimes;
    private readonly getAttachments?;
    private readonly getFs?;
    private readonly tracer?;
    private readonly pacer;
    private cachedRetryPolicy?;
    constructor(options: QwenWorkAdapterOptions);
    providerInfo(provider: string): LlmProviderInfo;
    providerRetryPolicy(provider: string): ResolvedRetryPolicy;
    listModels(provider: string): Promise<readonly LlmModelInfo[]>;
    resolveModel(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo>;
    imageRequestPricing(provider: string, model: string): LlmImageRequestPricing | undefined;
    imageRequestTarget(provider: string, _model: string, image: ImageAttachmentRef): ImageRequestTarget;
    prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall>;
    stream(options: GenerateOptions): AsyncIterable<StreamChunk>;
    private streamDirect;
    private runtimeForProvider;
    private resolveCallContext;
    private streamWithContext;
}
//# sourceMappingURL=adapter.d.ts.map