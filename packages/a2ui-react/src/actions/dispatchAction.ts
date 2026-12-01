import { getStore, isDataModel, mergeContents, setValueAtPath } from '@a2ui/core';
import type { DataEntry, DataModel, DataValue } from '@a2ui/core';

/** Button.action 的运行时形状（含 react catalog 的 localUpdate 扩展） */
export interface A2uiAction {
  name?: string;
  type?: string;
  context?: unknown;
  dataModelUpdate?: {
    path?: string;
    contents?: DataEntry[];
  };
}

export interface DispatchActionInput {
  surfaceId: string;
  componentId: string;
  action: A2uiAction | undefined;
}

function isSendAction(name: string | undefined): boolean {
  if (!name) return false;
  const normalized = name.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return normalized === 'send' || normalized === 'send_message';
}

function nextMessageKey(messages: DataModel): string {
  const indexes = Object.keys(messages)
    .map((key) => Number(key))
    .filter((n) => Number.isInteger(n) && n >= 0);
  const next = indexes.length === 0 ? 0 : Math.max(...indexes) + 1;
  return String(next);
}

/** 把当前 /draft 追加到 /messages，避免发送按钮只清输入却丢掉正文 */
function appendDraftMessage(model: DataModel): DataModel {
  const draft = typeof model.draft === 'string' ? model.draft.trim() : '';
  if (!draft) return model;

  const item: DataModel = { name: '我', text: draft };
  const messages = model.messages;
  if (Array.isArray(messages)) {
    return setValueAtPath(model, '/messages', [...messages, item] as DataValue[]);
  }
  const map = isDataModel(messages) ? messages : {};
  return setValueAtPath(model, `/messages/${nextMessageKey(map)}`, item);
}

/**
 * 处理组件触发的 action。
 * - localUpdate：合并写入（省略 path 时不整棵替换），name 为 send / send_message 时先把 /draft 追加进 /messages
 * - server / 缺省：本阶段 no-op
 */
export function dispatchAction({ surfaceId, action }: DispatchActionInput): void {
  if (!action || typeof action !== 'object') return;
  if (action.type !== 'localUpdate') return;

  const state = getStore().getState();
  let model: DataModel = { ...(state.dataModelMap[surfaceId] ?? {}) };

  if (isSendAction(action.name)) {
    model = appendDraftMessage(model);
  }

  const update = action.dataModelUpdate;
  if (update && Array.isArray(update.contents)) {
    const path = update.path;
    const replacesRoot = path === undefined || path === '' || path === '/';
    model = replacesRoot
      ? mergeContents(model, undefined, update.contents)
      : mergeContents(model, path, update.contents);
  } else if (isSendAction(action.name)) {
    model = setValueAtPath(model, '/draft', '');
  }

  state.setSurfaceDataModel(surfaceId, model);
}
