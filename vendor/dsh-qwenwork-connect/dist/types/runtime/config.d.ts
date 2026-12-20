/**
 * Declarative, host-independent plugin settings parsing, validation, snapshot
 * projection, and partial patch writing.
 */
import type { PluginSettingsPatch, PluginSettingsSnapshot } from '../shared/contracts.js';
import { type SiteId } from '../shared/sites.js';
export declare const PREFS_CONFIG_FIELD = "disabledModels";
/** Aligned with QwenWork 2.8.0 `MANAGED_NATIVE_IMAGE_LIMITS` (4 MiB/img, 12 MiB total, 10 imgs, <=8000px/side, <=32MP). */
export declare const DEFAULT_IMAGE_MAX_TOTAL_BYTES: number;
export declare const DEFAULT_IMAGE_MAX_PER_IMAGE_BYTES: number;
export declare const DEFAULT_IMAGE_MAX_COUNT = 10;
export declare const DEFAULT_IMAGE_MAX_DIMENSION = 8000;
export declare const DEFAULT_IMAGE_PIXEL_BUDGET = 4194304;
export declare const DEFAULT_RETRY_MAX_DELAY_MS = 60000;
export declare const DEFAULT_PACING_MIN_INTERVAL_MS = 0;
export declare const DEFAULT_PACING_COOLDOWN_BUFFER_MS = 500;
export declare const SETTINGS_BOUNDS: Readonly<{
    minOutputTokens: 256;
    maxOutputTokens: 393216;
    minContextWindowTier: 32768;
    maxContextWindowTier: 2000000;
    maxStallContinues: 10;
    minTimeoutSec: 5;
    maxTimeoutSec: 3600;
    minImageTotalMiB: 1;
    maxImageTotalMiB: 64;
    minImagePerMiB: 1;
    maxImagePerMiB: 16;
    minImageCount: 1;
    maxImageCount: 64;
    minImagePixels: 262144;
    maxImagePixels: 32000000;
    minRetryMaxDelayMs: 10000;
    maxRetryMaxDelayMs: 600000;
    maxPacingIntervalMs: 60000;
    maxPacingBufferMs: 60000;
    maxPathLength: 1024;
}>;
export interface ResolvedPluginConfig {
    readonly enabledSites: readonly SiteId[];
    readonly disabledModels: Readonly<Record<string, readonly string[]>>;
    readonly generation: {
        readonly maxOutputTokens: number;
        readonly contextWindowTier: number;
    };
    readonly images: {
        readonly maxTotalBytes: number;
        readonly maxPerImageBytes: number;
        readonly maxImages: number;
        readonly pixelBudget: number;
    };
    readonly timeouts: {
        readonly headerMs: number;
        readonly firstContentMs: number;
        readonly idleMs: number;
    };
    readonly vpc: {
        readonly caCertPath: string;
        readonly insecureTls: boolean;
    };
    readonly stallGuard: {
        readonly enabled: boolean;
        readonly maxContinues: number;
    };
    readonly retry: {
        readonly maxDelayMs: number;
    };
    readonly pacing: {
        readonly enabled: boolean;
        readonly minIntervalMs: number;
        readonly cooldownBufferMs: number;
        readonly targetIntervalsMs: Readonly<Record<string, number>>;
        readonly targetAliases: Readonly<Record<string, string>>;
    };
    readonly debugTrace: {
        readonly enabled: boolean;
        readonly logPath: string;
    };
}
export declare function unwrapVolatileRef(value: unknown): unknown;
export declare function asPlainRecord(value: unknown): Record<string, unknown>;
export declare function cleanModelIds(values: readonly unknown[]): string[];
export declare function readPluginConfig(raw: unknown): ResolvedPluginConfig;
export declare function defaultSettingsSnapshot(): PluginSettingsSnapshot;
export declare function settingsSnapshotOf(rawConfig: unknown): PluginSettingsSnapshot;
export type SettingsValidationResult = {
    readonly ok: true;
    readonly patch: PluginSettingsPatch;
} | {
    readonly ok: false;
    readonly error: string;
};
export declare function validateSettingsPatch(raw: unknown, current: PluginSettingsSnapshot): SettingsValidationResult;
export declare function nextSettingsRawConfig(current: Record<string, unknown>, patch: PluginSettingsPatch): Record<string, unknown>;
//# sourceMappingURL=config.d.ts.map