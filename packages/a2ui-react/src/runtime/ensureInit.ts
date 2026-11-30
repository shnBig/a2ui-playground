import { getStore, init } from '@a2ui/core';
import { attachChildren, renderMap } from '../renderMap.js';

let ready = false;

/**
 * 保证 React 渲染表已注入 core。可重复调用，只 init 一次。
 * 业务侧一般不用直接调，useA2UI / A2UIView 会自动确保。
 */
export function ensureA2uiInit(): void {
  if (ready) return;
  try {
    // 已有 store 且已带 renderMap 时不再覆盖（例如测试里手动 init 过）
    const existing = getStore().getState().renderMap;
    if (existing && Object.keys(existing).length > 0) {
      ready = true;
      return;
    }
  } catch {
    // getStore 在未 init 时会抛错，走下面 init
  }
  init({ renderMap, attachChildren });
  ready = true;
}
