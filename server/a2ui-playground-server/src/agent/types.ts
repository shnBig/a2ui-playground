import type { A2uiMessage } from '../agui/events.js';
import type { ResolvedCatalog } from './catalog/resolveCatalog.js';

/** 用户附图：http(s) URL 或 data URL */
export type AgentImage = {
  url: string;
  /** 可选 MIME，如 image/png */
  mimeType?: string;
};

export interface AgentRunInput {
  threadId: string;
  runId: string;
  /** 最近一条用户文本 */
  userText: string;
  /** 多模态参考图（可选） */
  images?: AgentImage[];
  /** 本次客户端可渲染的组件清单，用于组装 prompt */
  catalog: ResolvedCatalog;
  /** 请求中止时停止产出 */
  signal?: AbortSignal;
}

/** A2UI Agent：用户输入 → 流式 A2UI v0.8 消息 */
export interface Agent {
  run(input: AgentRunInput): AsyncIterable<A2uiMessage>;
}
