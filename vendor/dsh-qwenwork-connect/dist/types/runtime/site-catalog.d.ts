import type { ModelCatalogEntry, ModelCatalogSnapshot } from '../shared/catalog.js';
import type { LoggerLike } from '../shared/logger.js';
import type { SiteId } from '../shared/sites.js';
import type { SiteCredentials } from './site-credentials.js';
/** One snapshot and one in-flight refresh per active identity, never across identities. */
export declare class SiteCatalog {
    private readonly credentials;
    private readonly onChanged?;
    private readonly logger?;
    private current;
    private inflight;
    private timer?;
    private scope;
    private authenticated;
    constructor(credentials: SiteCredentials, onChanged?: ((siteId: SiteId) => void) | undefined, logger?: LoggerLike | undefined);
    get snapshot(): ModelCatalogSnapshot | null;
    get models(): readonly ModelCatalogEntry[];
    start(): void;
    reset(): void;
    dispose(): void;
    refresh(force?: boolean): Promise<readonly ModelCatalogEntry[]>;
    private load;
    private signedOut;
}
//# sourceMappingURL=site-catalog.d.ts.map