import type { A2uiMessage } from '../../agui/events.js';

const A2UI_KEYS = new Set([
  'beginRendering',
  'surfaceUpdate',
  'dataModelUpdate',
  'deleteSurface',
]);

/** 去掉模型偶发的 markdown fence / 前后噪声 */
export function stripModelNoise(text: string): string {
  return text
    .replace(/```(?:json|jsonl|NDJSON)?\s*/gi, '')
    .replace(/```/g, '');
}

function isA2uiMessage(value: unknown): value is A2uiMessage {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value);
  if (keys.length !== 1) return false;
  return A2UI_KEYS.has(keys[0]!);
}

/**
 * 流式提取完整 JSON 对象（支持 pretty-print 多行）。
 * 模型常把大型 surfaceUpdate 拆成多行；按行 JSON.parse 会丢失，端上就只剩
 * beginRendering + dataModelUpdate，预览区空白。
 */
export class JsonlMessageBuffer {
  private buffer = '';

  push(chunk: string): A2uiMessage[] {
    this.buffer += stripModelNoise(chunk);
    return this.drain(false);
  }

  flush(): A2uiMessage[] {
    const out = this.drain(true);
    this.buffer = '';
    return out;
  }

  private drain(eof: boolean): A2uiMessage[] {
    const out: A2uiMessage[] = [];

    while (true) {
      const start = this.buffer.indexOf('{');
      if (start < 0) {
        if (eof) this.buffer = '';
        else if (this.buffer.length > 256) this.buffer = this.buffer.slice(-64);
        break;
      }
      if (start > 0) this.buffer = this.buffer.slice(start);

      const end = findMatchingBraceEnd(this.buffer);
      if (end < 0) {
        // 对象未闭合：等后续 chunk；eof 则放弃残留
        if (eof) this.buffer = '';
        break;
      }

      const raw = this.buffer.slice(0, end + 1);
      this.buffer = this.buffer.slice(end + 1);
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isA2uiMessage(parsed)) out.push(parsed);
      } catch {
        // 坏对象：跳过开头 `{`，继续扫描
        this.buffer = this.buffer.slice(1);
      }
    }

    return out;
  }
}

/** 返回与 buffer[0]==='{' 匹配的闭合 `}` 下标；未闭合返回 -1 */
function findMatchingBraceEnd(text: string): number {
  if (!text.startsWith('{')) return -1;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\') {
        escape = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}
