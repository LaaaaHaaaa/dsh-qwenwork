import type { ApiProtocol } from '../../shared/catalog.js';
import type { DriverContentPart, DriverRequestInput } from './types.js';
export declare function toNonNegInt(value: unknown): number | undefined;
/** Stream frames and serialized tool inputs accept JSON objects only. */
export declare function parseJsonRecord(text: string): Record<string, unknown> | null;
/** Accept either the DSH replay envelope or a direct protocol payload. */
export declare function replayPayload(state: unknown, protocol: ApiProtocol): Record<string, unknown> | null;
export declare function joinText(parts: readonly DriverContentPart[]): string;
/** Start with model defaults; protocol-owned fields are supplied only by the encoder. */
export declare function modelDefaults(params: DriverRequestInput['modelParams'], protectedKeys: ReadonlySet<string>): Record<string, unknown>;
//# sourceMappingURL=common.d.ts.map