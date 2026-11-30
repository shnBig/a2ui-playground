import { useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  createJsonlStream,
  getStore,
  parseJsonl,
  treeBuild,
} from '@a2ui/core';
import type { JsonlStreamParser, ParseOptions, SurfaceTree } from '@a2ui/core';
import { ensureA2uiInit } from './ensureInit.js';

export interface UseA2UIResult {
  /** 当前 store 快照（含 dataModelMap / errors 等） */
  state: ReturnType<ReturnType<typeof getStore>['getState']>;
  /** 已组装好的 surface 树，可直接给 A2UIView */
  trees: SurfaceTree[];
  /** 解析完整 JSONL；默认 reset=true 清空旧 surface */
  parse: (jsonl: string, options?: ParseOptions) => ReturnType<typeof parseJsonl>;
  /** 创建流式解析器，适合 SSE / chunk 推送 */
  createStream: (options?: ParseOptions) => JsonlStreamParser;
}

/**
 * React 侧使用 A2UI 的入口：自动 init + 订阅 store + 组树。
 * 业务侧通常只需 `parse` / `createStream` + `<A2UIView trees={trees} />`。
 */
export function useA2UI(): UseA2UIResult {
  ensureA2uiInit();
  const store = getStore();

  const state = useSyncExternalStore(
    store.subscribe,
    () => store.getState(),
    () => store.getState(),
  );

  const trees = useMemo(() => treeBuild(), [state]);

  const parse = useCallback(
    (jsonl: string, options?: ParseOptions) => parseJsonl(jsonl, options),
    [],
  );

  const createStream = useCallback(
    (options?: ParseOptions) => createJsonlStream(options),
    [],
  );

  return { state, trees, parse, createStream };
}
