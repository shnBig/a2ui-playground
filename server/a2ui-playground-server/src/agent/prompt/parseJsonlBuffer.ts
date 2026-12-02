import type { A2uiMessage } from '../../agui/events.js';

const A2UI_KEYS = new Set([
  'beginRendering',
  'surfaceUpdate',
  'dataModelUpdate',
  'deleteSurface',
]);

/** 流式补全时允许提前闭合的文案字段，避免把写到一半的 id 当成完整值 */
const PARTIAL_STRING_KEYS = new Set(['literalString', 'valueString']);

/** 去掉模型偶发的 markdown fence / 前后噪声 */
export function stripModelNoise(text: string): string {
  return text
    .replace(/```(?:json|jsonl|NDJSON)?\s*/gi, '')
    .replace(/```/g, '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isA2uiMessage(value: unknown): value is A2uiMessage {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 1) return false;
  return A2UI_KEYS.has(keys[0]!);
}

/**
 * 流式提取 JSON 对象（支持 pretty-print 多行）。
 * 对象还没写完时，尝试补上未闭合的引号和括号；能 parse 成 A2UI 消息就先下发，
 * 后续 chunk 只补发有变化的部分。
 */
export class JsonlMessageBuffer {
  private buffer = '';
  /** 当前未完成对象里，已经下发过的组件 id → JSON */
  private emittedComponentJson = new Map<string, string>();
  /** 当前未完成的 beginRendering / dataModelUpdate / deleteSurface */
  private emittedEnvelope: string | null = null;

  push(chunk: string): A2uiMessage[] {
    this.buffer += stripModelNoise(chunk);
    return this.drain(false);
  }

  flush(): A2uiMessage[] {
    const out = this.drain(true);
    this.buffer = '';
    this.resetPartial();
    return out;
  }

  private resetPartial(): void {
    this.emittedComponentJson.clear();
    this.emittedEnvelope = null;
  }

  private drain(eof: boolean): A2uiMessage[] {
    const out: A2uiMessage[] = [];

    while (true) {
      const start = this.buffer.indexOf('{');
      if (start < 0) {
        if (eof) this.buffer = '';
        else if (this.buffer.length > 256) this.buffer = this.buffer.slice(-64);
        this.resetPartial();
        break;
      }
      if (start > 0) {
        this.buffer = this.buffer.slice(start);
        this.resetPartial();
      }

      const end = findMatchingBraceEnd(this.buffer);
      if (end < 0) {
        out.push(...this.emitRepaired());
        if (eof) {
          this.buffer = '';
          this.resetPartial();
        }
        break;
      }

      const raw = this.buffer.slice(0, end + 1);
      this.buffer = this.buffer.slice(end + 1);
      try {
        out.push(...this.diffParsed(JSON.parse(raw) as unknown));
      } catch {
        // 花括号配平但不是合法 JSON：丢掉开头的 `{`，继续扫后面的内容
        this.buffer = raw.slice(1) + this.buffer;
      }
      this.resetPartial();
    }

    return out;
  }

  /** 未闭合对象补括号后，下发相对上次有变化的消息 */
  private emitRepaired(): A2uiMessage[] {
    const closed = closePartialJson(this.buffer);
    if (!closed) return [];
    try {
      return this.diffParsed(JSON.parse(closed) as unknown);
    } catch {
      return [];
    }
  }

  private diffParsed(parsed: unknown): A2uiMessage[] {
    if (!isA2uiMessage(parsed)) return [];

    const update = parsed.surfaceUpdate;
    if (update !== undefined) {
      if (!isRecord(update)) return [];
      const surfaceId = update.surfaceId;
      if (typeof surfaceId !== 'string' || surfaceId.length === 0) return [];
      if (!Array.isArray(update.components)) return [];

      const fresh: A2uiMessage[] = [];
      for (const component of update.components) {
        if (!isComponent(component)) continue;
        const json = JSON.stringify(component);
        if (this.emittedComponentJson.get(component.id) === json) continue;
        this.emittedComponentJson.set(component.id, json);
        fresh.push({
          surfaceUpdate: {
            surfaceId,
            components: [component],
          },
        });
      }
      return fresh;
    }

    if (!isReadyEnvelope(parsed)) return [];
    const json = JSON.stringify(parsed);
    if (json === this.emittedEnvelope) return [];
    this.emittedEnvelope = json;
    return [parsed];
  }
}

function isReadyEnvelope(message: A2uiMessage): boolean {
  const begin = message.beginRendering;
  if (begin !== undefined) {
    return (
      isRecord(begin) &&
      typeof begin.surfaceId === 'string' &&
      begin.surfaceId.length > 0 &&
      typeof begin.root === 'string' &&
      begin.root.length > 0
    );
  }
  const data = message.dataModelUpdate;
  if (data !== undefined) {
    return (
      isRecord(data) &&
      typeof data.surfaceId === 'string' &&
      data.surfaceId.length > 0 &&
      Array.isArray(data.contents) &&
      data.contents.length > 0
    );
  }
  const deleted = message.deleteSurface;
  if (deleted !== undefined) {
    return isRecord(deleted) && typeof deleted.surfaceId === 'string' && deleted.surfaceId.length > 0;
  }
  return false;
}

function isComponent(value: unknown): value is { id: string; component: Record<string, unknown> } {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.length === 0) return false;
  if (!isRecord(value.component)) return false;
  const keys = Object.keys(value.component);
  if (keys.length !== 1) return false;
  const body = value.component[keys[0]!];
  return isRecord(body);
}

type Container = '{' | '[';
type Slot = 'start' | 'startArray' | 'key' | 'colon' | 'value' | 'comma';

/**
 * 给未写完的 JSON 补上闭合引号和 `}` / `]`。
 * 末尾半截 token（未写完的 key、逗号、冒号）会丢掉。
 * 文案字段（literalString / valueString）写到一半也会先闭合，让文字能逐段出现。
 * 补不成合法 JSON 时返回 null。
 */
function closePartialJson(input: string): string | null {
  if (!input.startsWith('{')) return null;

  const stack: Container[] = [];
  const slot: Slot[] = [];
  const keyStack: string[] = [];
  let pendingKey = '';
  let inString = false;
  let escape = false;
  let stringRole: 'key' | 'value' = 'value';
  let stringStart = 0;

  let cut = 0;
  let cutStack: Container[] = [];

  const mark = (index: number) => {
    cut = index;
    cutStack = stack.slice();
  };

  const finishCut = (): string | null => {
    if (cut === 0) return null;
    const candidate = input.slice(0, cut) + closeStack(cutStack);
    return canParse(candidate) ? candidate : null;
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;

    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\') {
        escape = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
        if (stringRole === 'key') {
          try {
            pendingKey = JSON.parse(input.slice(stringStart, i + 1)) as string;
          } catch {
            return finishCut();
          }
          slot[slot.length - 1] = 'colon';
        } else {
          slot[slot.length - 1] = 'comma';
          mark(i + 1);
        }
      }
      continue;
    }

    if (ch === '"') {
      const expect = slot.at(-1);
      if (expect === 'start' || expect === 'key') stringRole = 'key';
      else if (expect === 'value' || expect === 'startArray') stringRole = 'value';
      else return finishCut();
      if (expect === 'startArray') slot[slot.length - 1] = 'value';
      inString = true;
      escape = false;
      stringStart = i;
      continue;
    }

    if (ch === '{' || ch === '[') {
      const expect = slot.at(-1);
      if (slot.length > 0 && expect !== 'value' && expect !== 'startArray') return finishCut();
      if (expect === 'startArray') slot[slot.length - 1] = 'value';
      stack.push(ch);
      keyStack.push(pendingKey);
      pendingKey = '';
      slot.push(ch === '{' ? 'start' : 'startArray');
      mark(i + 1);
      continue;
    }

    if (ch === '}' || ch === ']') {
      const open: Container = ch === '}' ? '{' : '[';
      if (stack.at(-1) !== open) return finishCut();
      const expect = slot.at(-1);
      const allowed =
        ch === '}'
          ? expect === 'start' || expect === 'comma'
          : expect === 'startArray' || expect === 'comma';
      if (!allowed) return finishCut();
      stack.pop();
      slot.pop();
      pendingKey = keyStack.pop() ?? '';
      if (slot.length === 0) return input.slice(0, i + 1);
      slot[slot.length - 1] = 'comma';
      mark(i + 1);
      continue;
    }

    if (ch === ':') {
      if (slot.at(-1) !== 'colon') return finishCut();
      slot[slot.length - 1] = 'value';
      continue;
    }

    if (ch === ',') {
      if (slot.at(-1) !== 'comma') return finishCut();
      slot[slot.length - 1] = stack.at(-1) === '{' ? 'key' : 'value';
      continue;
    }

    if (/\s/.test(ch)) continue;

    const expect = slot.at(-1);
    if (expect !== 'value' && expect !== 'startArray') return finishCut();
    if (expect === 'startArray') slot[slot.length - 1] = 'value';

    const rest = input.slice(i);
    const literal = matchCompleteLiteral(rest);
    if (literal) {
      i += literal.length - 1;
      slot[slot.length - 1] = 'comma';
      mark(i + 1);
      continue;
    }
    if (isPartialLiteral(rest)) break;
    return finishCut();
  }

  if (
    inString &&
    stringRole === 'value' &&
    PARTIAL_STRING_KEYS.has(pendingKey)
  ) {
    const body = escape ? input.slice(0, -1) : input;
    const candidate = `${body}"${closeStack(stack)}`;
    if (canParse(candidate)) return candidate;
  }

  return finishCut();
}

function closeStack(stack: readonly Container[]): string {
  let out = '';
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    out += stack[i] === '{' ? '}' : ']';
  }
  return out;
}

function canParse(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function isDelimiter(ch: string | undefined): boolean {
  return ch === undefined || /[\s,}\]]/.test(ch);
}

/** 读一个已经写完的 true / false / null / number；后面还粘着数字符号时不算完成 */
function matchCompleteLiteral(rest: string): string | null {
  for (const word of ['true', 'false', 'null'] as const) {
    if (rest.startsWith(word) && isDelimiter(rest[word.length])) return word;
  }
  const matched = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(rest);
  if (!matched) return null;
  if (!isDelimiter(rest[matched[0].length])) return null;
  return matched[0];
}

function isPartialLiteral(rest: string): boolean {
  if (/^(?:t(?:r(?:u(?:e)?)?)?|f(?:a(?:l(?:s(?:e)?)?)?)?|n(?:u(?:l(?:l)?)?)?)$/.test(rest)) {
    return rest !== 'true' && rest !== 'false' && rest !== 'null';
  }
  return /^-?(?:\d+\.?|\d*\.\d*)(?:[eE][+-]?\d*)?$/.test(rest);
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
