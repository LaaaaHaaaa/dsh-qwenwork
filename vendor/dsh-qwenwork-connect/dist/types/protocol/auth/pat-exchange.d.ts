/**
 * Headless Personal Access Token (PAT) exchange for QwenWork:
 * POST /api/v1/jobToken/exchange { personal_token }
 */
import { type SiteId } from '../../shared/sites.js';
import { type FetchLike } from '../request.js';
import { type StoredCredential } from './credentials.js';
export declare const PAT_EXCHANGE_PATH = "/api/v1/jobToken/exchange";
export interface ExchangePatOptions {
    readonly siteId: SiteId;
    readonly personalToken: string;
    readonly gatewayOrigin?: string;
    readonly machineId?: string;
    readonly fetchImpl?: FetchLike;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly now?: number;
}
export declare function exchangePersonalAccessToken(options: ExchangePatOptions): Promise<StoredCredential>;
//# sourceMappingURL=pat-exchange.d.ts.map