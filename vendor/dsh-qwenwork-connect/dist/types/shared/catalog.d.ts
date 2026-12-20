/**
 * Shared model catalog domain types and pure formatting helpers for QwenWork chat-modes-v2.
 */
export declare const API_PROTOCOLS: readonly ["anthropic/messages", "openai/chat-completions", "openai/responses", "gemini"];
export type ApiProtocol = (typeof API_PROTOCOLS)[number];
export declare const REASONING_EFFORTS: readonly ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
export type CatalogLocale = 'zh' | 'en';
export declare const DEFAULT_REASONING_TIERS: readonly ReasoningEffort[];
export interface ThinkingPolicy {
    readonly defaultLevel: string;
    readonly levels: Readonly<Record<string, {
        readonly effort: ReasoningEffort;
    }>>;
}
export interface PromotionMeta {
    readonly active: boolean;
    readonly badge?: string;
    readonly ruleId?: string;
    readonly windowStart?: string;
    readonly windowEnd?: string;
    readonly timezone?: string;
    readonly beforePriceFactor?: number;
}
export interface ModelCatalogEntry {
    readonly id: string;
    readonly shortName: string;
    readonly description?: string;
    readonly format: ApiProtocol;
    readonly billingRate: number | null;
    readonly originalBillingRate?: number | null;
    readonly promotion?: PromotionMeta;
    readonly supportsImages: boolean;
    readonly isReasoning: boolean;
    readonly contextWindow: number;
    readonly availableContextWindows: readonly number[];
    readonly maxTokens?: number;
    readonly thinkingPolicy?: ThinkingPolicy;
    readonly defaultReasoningEffort?: ReasoningEffort;
    readonly modelParams?: Readonly<Record<string, unknown>>;
    readonly isDefault?: boolean;
    readonly isFrontier?: boolean;
    readonly isNew?: boolean;
    readonly statelessReasoningSummary?: boolean;
    readonly responsesReasoningText?: boolean;
    readonly showZeroPriceFactor?: boolean;
    readonly tags: readonly string[];
}
export interface SubtaskRouteEntry {
    readonly key: string;
    readonly format: ApiProtocol;
    readonly requestOverrides?: Readonly<Record<string, unknown>>;
}
export interface ModelCatalogSnapshot {
    readonly schemaVersion: number;
    readonly models: readonly ModelCatalogEntry[];
    readonly subtaskRouting: Readonly<Record<string, SubtaskRouteEntry>>;
    readonly fetchedAt: number;
    readonly etag?: string;
}
export declare function isApiProtocol(value: unknown): value is ApiProtocol;
export declare function normalizeReasoningEffort(value: unknown): ReasoningEffort | undefined;
export interface ResolvedModelReasoningOptions {
    readonly efforts: readonly ReasoningEffort[];
    readonly defaultEffort: ReasoningEffort;
}
/**
 * Derive selectable reasoning efforts directly from server `thinking_policy` /
 * `thinking_config` metadata, without hardcoded model-name heuristics.
 */
export declare function resolveModelReasoningOptions(entry: Pick<ModelCatalogEntry, 'isReasoning' | 'thinkingPolicy' | 'defaultReasoningEffort'>): ResolvedModelReasoningOptions | undefined;
export declare function protocolShortLabel(format: ApiProtocol): string;
export declare function resolveModelContextWindow(entry: Pick<ModelCatalogEntry, 'contextWindow' | 'availableContextWindows'>, preferredTier: number): number;
export declare function formatContextWindow(tokens: number): string;
export declare function formatBillingRate(rate: number | null | undefined, locale?: CatalogLocale): string;
export declare function formatModelDisplayName(entry: ModelCatalogEntry, locale?: CatalogLocale): string;
export type LocalizedBadgeText = string | Readonly<{
    readonly en: string;
    readonly zh: string;
}>;
export interface ResolvedModelBadge {
    readonly text: LocalizedBadgeText;
    readonly tone: 'neutral' | 'info' | 'success' | 'warning';
}
export declare function resolveModelBadge(entry: ModelCatalogEntry): ResolvedModelBadge | undefined;
export declare function describeModel(entry: Pick<ModelCatalogEntry, 'format' | 'supportsImages' | 'contextWindow' | 'billingRate'>, contextWindowOverride?: number, locale?: CatalogLocale): string;
//# sourceMappingURL=catalog.d.ts.map