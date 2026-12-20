/**
 * QwenWork `chat-modes-v2` model catalog client and strict parser:
 * GET {gateway}/api/desktop/chat-modes
 */
import { type ModelCatalogSnapshot } from '../../shared/catalog.js';
import { type SiteId } from '../../shared/sites.js';
import { type FetchLike } from '../request.js';
export declare const CHAT_MODES_V2_PATH = "/api/desktop/chat-modes";
export declare const CHAT_MODES_V2_SCHEMA_VERSION = 2;
export declare function parseChatModesV2Payload(payload: unknown, opts?: {
    readonly fetchedAt?: number;
    readonly etag?: string;
}): ModelCatalogSnapshot;
export declare function fetchChatModesV2(options: {
    readonly siteId: SiteId;
    readonly endpoint: string;
    readonly token: string;
    readonly fetchImpl: FetchLike;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
}): Promise<ModelCatalogSnapshot>;
//# sourceMappingURL=chat-modes-v2.d.ts.map