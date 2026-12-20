import type { DriverImagePart, NormalizedUsage } from './types.js';
export declare function imageDataUrl(part: DriverImagePart): string;
/** Both OpenAI APIs include cached tokens in input and reasoning tokens in output. */
export declare function parseOpenAiUsage(raw: unknown, api: 'chat' | 'responses'): NormalizedUsage | null;
//# sourceMappingURL=openai-common.d.ts.map