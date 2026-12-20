/**
 * Native Anthropic Messages API driver (`/v1/messages`)
 * for QwenWork MaaS models whose `chat-modes-v2` format is `anthropic/messages`.
 *
 * Features:
 * - Native ephemeral prompt caching breakpoints (`cache_control`) on system, tools, and history
 * - Adaptive thinking + `output_config.effort` (or `thinking: { type: "disabled" }` for `none`)
 * - Native multimodal base64 image blocks in both user and tool_result turns
 * - Disjoint DSH TokenUsage accounting
 */
import type { ProtocolDriver } from './types.js';
export declare const ANTHROPIC_MESSAGES_PATH = "/v1/messages";
export declare const ANTHROPIC_VERSION = "2023-06-01";
export declare const anthropicMessagesDriver: ProtocolDriver;
//# sourceMappingURL=anthropic.d.ts.map