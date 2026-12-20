import { type AccountOverview } from '../protocol/account/account-api.js';
import type { DataPolicyMode, DataPolicyState } from '../shared/contracts.js';
import type { SiteCredentials } from './site-credentials.js';
/** A new instance is created for each identity. No shared balances or policy fallback. */
export declare class SiteAccount {
    private readonly credentials;
    private readonly overview;
    private readonly policy;
    private readonly scope;
    private maxObservedCredits;
    constructor(credentials: SiteCredentials);
    dispose(): void;
    creditBaseline({ quota }: AccountOverview): number;
    fetchOverview(force: boolean): Promise<AccountOverview>;
    updatePolicy(mode: DataPolicyMode, signal?: AbortSignal): Promise<DataPolicyState>;
    resolvePolicy(overview: AccountOverview, force: boolean): Promise<DataPolicyState | undefined>;
}
//# sourceMappingURL=site-account.d.ts.map