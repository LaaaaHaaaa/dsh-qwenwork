/**
 * Native Gemini GenerateContent API driver (`/v1/contents`)
 * for QwenWork 2.8.0 MaaS models whose `chat-modes-v2` protocol/format is `gemini`.
 *
 * Aligns with QwenWork 2.8.0 managed MaaS proxy + `@ai-sdk/google`:
 * - Upstream endpoint: `POST {maasBaseUrl}/v1/contents` with `{ model, stream: true, ... }`
 * - Authentication: `Authorization: Bearer {T2}` (no `x-goog-api-key`)
 * - Preserves `thoughtSignature` across multi-turn tool calls via DSH `ReplayEnvelope`
 * - Disjoint DSH TokenUsage accounting (`promptTokenCount - cachedContentTokenCount`)
 */
import { convertJsonSchemaToGeminiOpenApiSchema } from './gemini-schema.js';
import type { ProtocolDriver } from './types.js';
export declare const GEMINI_CONTENTS_PATH = "/v1/contents";
export declare const geminiGenerateContentDriver: ProtocolDriver;
export { convertJsonSchemaToGeminiOpenApiSchema };
//# sourceMappingURL=gemini.d.ts.map