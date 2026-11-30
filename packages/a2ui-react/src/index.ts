// 基于 React 的 A2UI 渲染引擎
export * from './components/index.js';
export { renderMap, attachChildren } from './renderMap.js';
export { dispatchAction } from './actions/dispatchAction.js';
export type { A2uiAction, DispatchActionInput } from './actions/dispatchAction.js';
export {
  ensureA2uiInit,
  useA2UI,
  A2UIView,
} from './runtime/index.js';
export type { UseA2UIResult, A2UIViewProps } from './runtime/index.js';
