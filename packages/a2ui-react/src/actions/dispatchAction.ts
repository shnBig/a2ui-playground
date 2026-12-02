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

function isAddNoteAction(name: string | undefined): boolean {
  if (!name) return false;
  const normalized = name.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return normalized === 'add_note';
}

function nextMessageKey(messages: DataModel): string {
  const indexes = Object.keys(messages)
    .map((key) => Number(key))
    .filter((n) => Number.isInteger(n) && n >= 0);
  const next = indexes.length === 0 ? 0 : Math.max(...indexes) + 1;
  return String(next);
}

function readListTemplate(
  props: Record<string, unknown>,
): { dataBinding: string; componentId: string } | null {
  const children = props.children;
  if (!children || typeof children !== 'object' || Array.isArray(children)) return null;
  const template = (children as Record<string, unknown>).template;
  if (!template || typeof template !== 'object' || Array.isArray(template)) return null;
  const record = template as Record<string, unknown>;
  if (typeof record.componentId !== 'string' || typeof record.dataBinding !== 'string') return null;
  return { componentId: record.componentId, dataBinding: record.dataBinding };
}

function relativeTextPath(props: Record<string, unknown>): string | undefined {
  const text = props.text;
  if (!text || typeof text !== 'object' || Array.isArray(text)) return undefined;
  const path = (text as Record<string, unknown>).path;
  if (typeof path !== 'string' || !path || path.startsWith('/')) return undefined;
  return path;
}

/** 笔记按钮写入列表模板绑定的集合，字段用模板里的相对 path（这里是 body） */
function noteAppendTarget(surfaceId: string): { binding: string; field: string } {
  const nodes = getStore().getState().hydrateNodeMap[surfaceId] ?? {};
  let fallback: { binding: string; field: string } | null = null;
  for (const node of Object.values(nodes)) {
    if (node.componentType !== 'List') continue;
    const template = readListTemplate(node.props);
    if (!template) continue;
    const item = nodes[template.componentId];
    const field = item ? relativeTextPath(item.props) : undefined;
    if (template.dataBinding === '/notes' || template.dataBinding.endsWith('/notes')) {
      return { binding: template.dataBinding, field: field ?? 'body' };
    }
    if (!fallback && field) fallback = { binding: template.dataBinding, field };
  }
  return fallback ?? { binding: '/notes', field: 'body' };
}

function appendToCollection(model: DataModel, binding: string, item: DataModel): DataModel {
  const segments = binding.split('/').filter(Boolean);
  let cursor: DataValue | undefined = model;
  for (const segment of segments) {
    if (Array.isArray(cursor)) cursor = cursor[Number(segment)];
    else if (isDataModel(cursor)) cursor = cursor[segment];
    else {
      cursor = undefined;
      break;
    }
  }
  if (Array.isArray(cursor)) {
    return setValueAtPath(model, binding, [...cursor, item] as DataValue[]);
  }
  const map = isDataModel(cursor) ? cursor : {};
  const key = nextMessageKey(map);
  const path = binding.endsWith('/') ? `${binding}${key}` : `${binding}/${key}`;
  return setValueAtPath(model, path, item);
}

/** 把当前 /draft 追加到 /messages，避免发送按钮只清输入却丢掉正文 */
function appendDraftMessage(model: DataModel): DataModel {
  const draft = typeof model.draft === 'string' ? model.draft.trim() : '';
  if (!draft) return model;

  const item: DataModel = { name: '我', text: draft };
  return appendToCollection(model, '/messages', item);
}

/** 把当前 /draft 追加到笔记列表，并保留已有 notes */
function appendDraftNote(model: DataModel, surfaceId: string): DataModel {
  const draft = typeof model.draft === 'string' ? model.draft.trim() : '';
  if (!draft) return model;
  const target = noteAppendTarget(surfaceId);
  return appendToCollection(model, target.binding, { [target.field]: draft });
}

/**
 * 处理组件触发的 action。
 * - localUpdate：合并写入（省略 path 时不整棵替换）
 *   send / send_message 把 /draft 追加进 /messages
 *   add_note 把 /draft 追加进笔记列表（模板 path，默认 /notes 的 body）
 * - server / 缺省：本阶段 no-op
 */
export function dispatchAction({ surfaceId, action }: DispatchActionInput): void {
  if (!action || typeof action !== 'object') return;
  if (action.type !== 'localUpdate') return;

  const state = getStore().getState();
  let model: DataModel = { ...(state.dataModelMap[surfaceId] ?? {}) };

  if (isSendAction(action.name)) {
    model = appendDraftMessage(model);
  } else if (isAddNoteAction(action.name)) {
    model = appendDraftNote(model, surfaceId);
  }

  const update = action.dataModelUpdate;
  if (update && Array.isArray(update.contents)) {
    const path = update.path;
    const replacesRoot = path === undefined || path === '' || path === '/';
    model = replacesRoot
      ? mergeContents(model, undefined, update.contents)
      : mergeContents(model, path, update.contents);
  } else if (isSendAction(action.name) || isAddNoteAction(action.name)) {
    model = setValueAtPath(model, '/draft', '');
  }

  state.setSurfaceDataModel(surfaceId, model);
}
