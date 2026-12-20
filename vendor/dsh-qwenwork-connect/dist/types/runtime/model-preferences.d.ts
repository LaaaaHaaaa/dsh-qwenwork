/**
 * Per-site model visibility preferences and UI card projections.
 */
import { type ModelCatalogEntry } from '../shared/catalog.js';
import type { CardModelItem } from '../shared/contracts.js';
import type { SiteId } from '../shared/sites.js';
export declare function disabledForSite(rawConfig: unknown, siteId: SiteId): string[];
export declare function filterEnabledModels(catalog: readonly ModelCatalogEntry[], disabled: readonly string[]): ModelCatalogEntry[];
export declare function catalogForCard(catalog: readonly ModelCatalogEntry[], disabled: readonly string[], contextWindowTier?: number): CardModelItem[];
export declare function nextRawConfig(current: Record<string, unknown>, siteId: SiteId, modelId: string, enabled: boolean): Record<string, unknown>;
//# sourceMappingURL=model-preferences.d.ts.map