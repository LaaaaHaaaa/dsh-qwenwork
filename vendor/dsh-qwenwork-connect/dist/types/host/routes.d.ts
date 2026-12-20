/**
 * Declarative local HTTP routes for the browser settings panel & composer quota pill.
 * Delegates request authorization strictly to DSH 0.3 WebServer (`webserver/authorize` peer)
 * and requires an authenticated `owner` principal.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SiteRuntime } from '../runtime/site-runtime.js';
import type { SiteId } from '../shared/sites.js';
import type { HostContext, LoggerLike, OptionalPeerScope } from './dsh-services.js';
export interface PluginRoutesDeps {
    readonly rootCtx: HostContext;
    readonly rawConfig: unknown;
    readonly runtimes: ReadonlyMap<SiteId, SiteRuntime>;
    readonly onModelsChanged?: (siteId: SiteId) => void;
    readonly logger?: LoggerLike;
}
export declare function createPluginRoutesHandler(deps: PluginRoutesDeps): (req: IncomingMessage, res: ServerResponse, peer?: OptionalPeerScope) => Promise<void>;
export declare function registerPluginRoutes(webCtx: HostContext, deps: PluginRoutesDeps): void;
//# sourceMappingURL=routes.d.ts.map