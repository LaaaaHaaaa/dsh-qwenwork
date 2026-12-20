/**
 * Registers QwenWork MaaS managed web search (`POST {maasBase}/v1/tools/web-search`)
 * into DSH 0.3's native `ctx.web` search-provider registry (`@deepseek-ai/dsh-web`).
 */
import type { SiteRuntime } from '../runtime/site-runtime.js';
import { type SiteId } from '../shared/sites.js';
import type { HostContext, LoggerLike, OptionalWebSearchProvider } from './dsh-services.js';
export declare const QWENWORK_WEB_SEARCH_PROVIDER_ID = "qwenwork-web-search";
export declare function createQwenWorkWebSearchProvider(runtimes: ReadonlyMap<SiteId, SiteRuntime>): OptionalWebSearchProvider;
export declare function registerQwenWorkWebSearch(webCtx: HostContext, runtimes: ReadonlyMap<SiteId, SiteRuntime>, logger?: LoggerLike): void;
//# sourceMappingURL=web-search-provider.d.ts.map