/**
 * Host-only Schemastery bindings and `.volatile()` reference unwrapping.
 * Core and CLI use the pure `src/runtime/config.ts` helpers directly.
 */
import z from '@deepseek-ai/schemastery';
import { defaultSettingsSnapshot, nextSettingsRawConfig, type ResolvedPluginConfig, SETTINGS_BOUNDS, validateSettingsPatch } from '../runtime/config.js';
import type { PluginSettingsSnapshot } from '../shared/contracts.js';
export type { ResolvedPluginConfig };
export { defaultSettingsSnapshot, nextSettingsRawConfig, SETTINGS_BOUNDS, validateSettingsPatch };
/**
 * Resolve one level of Schemastery `.volatile()` `{ get() }` wrappers into a
 * plain record suitable for host-independent `runtime/config` helpers.
 */
export declare function unwrapVolatileConfig(raw: unknown): Record<string, unknown>;
export declare function readPluginConfig(raw: unknown): ResolvedPluginConfig;
export declare function settingsSnapshotOf(raw: unknown): PluginSettingsSnapshot;
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    enabledSites: z<("cn" | "intl")[], ("cn" | "intl")[], "defined">;
    disabledModels: z<NoInfer<import("@deepseek-ai/cosmokit").Dict<string[], string>>, NoInfer<import("@deepseek-ai/cosmokit").Dict<string[], string>>, "volatile-defined">;
    generation: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        maxOutputTokens: z<number, number, "defined">;
        contextWindowTier: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        maxOutputTokens: z<number, number, "defined">;
        contextWindowTier: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    images: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        maxTotalBytes: z<number, number, "defined">;
        maxPerImageBytes: z<number, number, "defined">;
        maxImages: z<number, number, "defined">;
        pixelBudget: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        maxTotalBytes: z<number, number, "defined">;
        maxPerImageBytes: z<number, number, "defined">;
        maxImages: z<number, number, "defined">;
        pixelBudget: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    timeouts: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        headerMs: z<number, number, "defined">;
        firstContentMs: z<number, number, "defined">;
        idleMs: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        headerMs: z<number, number, "defined">;
        firstContentMs: z<number, number, "defined">;
        idleMs: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    vpc: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        caCertPath: z<string, string, "defined">;
        insecureTls: z<boolean, boolean, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        caCertPath: z<string, string, "defined">;
        insecureTls: z<boolean, boolean, "defined">;
    }>>>, "volatile-defined">;
    stallGuard: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        maxContinues: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        maxContinues: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    retry: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        maxDelayMs: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        maxDelayMs: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    pacing: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        minIntervalMs: z<number, number, "defined">;
        cooldownBufferMs: z<number, number, "defined">;
        targetIntervalsMs: z<import("@deepseek-ai/cosmokit").Dict<number, string>, import("@deepseek-ai/cosmokit").Dict<number, string>, "defined">;
        targetAliases: z<import("@deepseek-ai/cosmokit").Dict<string, string>, import("@deepseek-ai/cosmokit").Dict<string, string>, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        minIntervalMs: z<number, number, "defined">;
        cooldownBufferMs: z<number, number, "defined">;
        targetIntervalsMs: z<import("@deepseek-ai/cosmokit").Dict<number, string>, import("@deepseek-ai/cosmokit").Dict<number, string>, "defined">;
        targetAliases: z<import("@deepseek-ai/cosmokit").Dict<string, string>, import("@deepseek-ai/cosmokit").Dict<string, string>, "defined">;
    }>>>, "volatile-defined">;
    debugTrace: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        logPath: z<string, string, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        logPath: z<string, string, "defined">;
    }>>>, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    enabledSites: z<("cn" | "intl")[], ("cn" | "intl")[], "defined">;
    disabledModels: z<NoInfer<import("@deepseek-ai/cosmokit").Dict<string[], string>>, NoInfer<import("@deepseek-ai/cosmokit").Dict<string[], string>>, "volatile-defined">;
    generation: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        maxOutputTokens: z<number, number, "defined">;
        contextWindowTier: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        maxOutputTokens: z<number, number, "defined">;
        contextWindowTier: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    images: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        maxTotalBytes: z<number, number, "defined">;
        maxPerImageBytes: z<number, number, "defined">;
        maxImages: z<number, number, "defined">;
        pixelBudget: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        maxTotalBytes: z<number, number, "defined">;
        maxPerImageBytes: z<number, number, "defined">;
        maxImages: z<number, number, "defined">;
        pixelBudget: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    timeouts: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        headerMs: z<number, number, "defined">;
        firstContentMs: z<number, number, "defined">;
        idleMs: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        headerMs: z<number, number, "defined">;
        firstContentMs: z<number, number, "defined">;
        idleMs: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    vpc: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        caCertPath: z<string, string, "defined">;
        insecureTls: z<boolean, boolean, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        caCertPath: z<string, string, "defined">;
        insecureTls: z<boolean, boolean, "defined">;
    }>>>, "volatile-defined">;
    stallGuard: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        maxContinues: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        maxContinues: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    retry: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        maxDelayMs: z<number, number, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        maxDelayMs: z<number, number, "defined">;
    }>>>, "volatile-defined">;
    pacing: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        minIntervalMs: z<number, number, "defined">;
        cooldownBufferMs: z<number, number, "defined">;
        targetIntervalsMs: z<import("@deepseek-ai/cosmokit").Dict<number, string>, import("@deepseek-ai/cosmokit").Dict<number, string>, "defined">;
        targetAliases: z<import("@deepseek-ai/cosmokit").Dict<string, string>, import("@deepseek-ai/cosmokit").Dict<string, string>, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        minIntervalMs: z<number, number, "defined">;
        cooldownBufferMs: z<number, number, "defined">;
        targetIntervalsMs: z<import("@deepseek-ai/cosmokit").Dict<number, string>, import("@deepseek-ai/cosmokit").Dict<number, string>, "defined">;
        targetAliases: z<import("@deepseek-ai/cosmokit").Dict<string, string>, import("@deepseek-ai/cosmokit").Dict<string, string>, "defined">;
    }>>>, "volatile-defined">;
    debugTrace: z<NoInfer<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        logPath: z<string, string, "defined">;
    }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        logPath: z<string, string, "defined">;
    }>>>, "volatile-defined">;
}>>, "plain">;
//# sourceMappingURL=config.d.ts.map