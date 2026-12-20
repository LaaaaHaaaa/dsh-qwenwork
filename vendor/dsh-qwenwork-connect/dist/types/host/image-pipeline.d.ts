/**
 * DSH message & attachment (image + file) serialization pipeline.
 * Projects durable file blocks and offloaded images, enforces per-image /
 * total-bytes / max-count budgets (throwing DSH `IMAGE_OFFLOAD_REQUIRED` when
 * exceeded), and produces protocol-neutral `DriverMessage[]` for MaaS drivers.
 */
import { type GenerateOptions, type LlmImageRequestPricing, type ToolSchema } from '@deepseek-ai/dsh-llm';
import type { DriverMessage, DriverToolSpec } from '../protocol/drivers/types.js';
import type { ImageAttachmentRef, ImageRequestTarget, OptionalAttachmentsService, OptionalFsService } from './dsh-services.js';
export interface ImageBudgetConfig {
    readonly maxTotalBytes: number;
    readonly maxPerImageBytes: number;
    readonly maxImages: number;
    readonly pixelBudget: number;
}
export declare function fitPixelBudget(width: number, height: number, maxPixels: number, maxDimension?: number): {
    width: number;
    height: number;
};
export declare function buildImageRequestTarget(image: ImageAttachmentRef, budget: ImageBudgetConfig): ImageRequestTarget;
/**
 * Estimate provider visual tokens for a retained image at its request-target dimensions
 * (~750 pixels/token, matching Anthropic / Qwen-VL / Gemini patch budgets).
 */
export declare function estimateImageVisualTokens(width: number, height: number): number;
interface AttachmentContext {
    readonly isVl: boolean;
    readonly budget: ImageBudgetConfig;
    readonly attachments?: OptionalAttachmentsService;
    readonly fsService?: OptionalFsService;
}
/** Synchronous request-image pricing for DSH TokenMeter; performs zero I/O. */
export declare function createImageRequestPricing(params: AttachmentContext): LlmImageRequestPricing;
export declare function serializeRequestMessages(params: AttachmentContext & {
    readonly options: GenerateOptions;
}): Promise<DriverMessage[]>;
export declare function serializeToolSchemas(tools: readonly ToolSchema[] | undefined): DriverToolSpec[];
export {};
//# sourceMappingURL=image-pipeline.d.ts.map