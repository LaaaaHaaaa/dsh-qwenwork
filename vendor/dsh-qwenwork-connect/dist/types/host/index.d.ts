/**
 * DSH 0.3 Host plugin entry point for dsh-qwenwork-connect.
 *
 * Registers:
 * - Per-site SiteRuntime instances (cn & intl, MaaS + chat-modes-v2)
 * - Native QwenWorkLlmAdapter (Anthropic Messages / OpenAI Chat / Responses / Gemini)
 * - Configurable provider directory entries
 * - Unified WebServer prefix routes (`/plugins/dsh-qwenwork-connect/*`)
 * - Managed MaaS web search provider (`ctx.web`)
 * - Session-projection-backed stall guard
 */
import { SiteRuntime } from '../runtime/site-runtime.js';
import { QwenWorkLlmAdapter } from './adapter.js';
import { Config } from './config.js';
import { DshCredentialStore } from './dsh-credential-store.js';
import type { HostContext } from './dsh-services.js';
import { installStallGuard } from './stall-guard.js';
export declare const name = "llm-qwenwork";
export declare const inject: readonly ["llm"];
export { Config };
export declare function apply(ctx: HostContext, config?: unknown): void;
export { defaultSettingsSnapshot, nextSettingsRawConfig, readPluginConfig, SETTINGS_BOUNDS, settingsSnapshotOf, validateSettingsPatch, } from './config.js';
export type { HostContext } from './dsh-services.js';
export { createPluginRoutesHandler } from './routes.js';
export type { StallProjectionState } from './stall-guard.js';
export { createQwenWorkWebSearchProvider, QWENWORK_WEB_SEARCH_PROVIDER_ID, } from './web-search-provider.js';
export { DshCredentialStore, installStallGuard, QwenWorkLlmAdapter, SiteRuntime };
//# sourceMappingURL=index.d.ts.map