import type { Context } from 'koa';
import { chatOnce, chatStream, type ChatMessage } from '../llm/openaiClient.js';

export type ChatSseEvent =
  | { type: 'status'; status: 'connecting' | 'generating' | 'done'; model?: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; reply: string; model: string }
  | { type: 'error'; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseMessages(body: unknown): ChatMessage[] | { error: string } {
  if (!isRecord(body)) return { error: 'body must be a JSON object' };

  // 支持 { message: "..." } 或 { messages: [{ role, content }] }
  if (typeof body.message === 'string' && body.message.trim()) {
    return [{ role: 'user', content: body.message.trim() }];
  }

  if (!Array.isArray(body.messages)) {
    return { error: 'provide message: string or messages: array' };
  }

  const messages: ChatMessage[] = [];
  for (const item of body.messages) {
    if (!isRecord(item)) continue;
    const role = item.role;
    const content = item.content;
    if (
      (role === 'system' || role === 'user' || role === 'assistant') &&
      typeof content === 'string' &&
      content.trim()
    ) {
      messages.push({ role, content: content.trim() });
    }
  }

  if (messages.length === 0) {
    return { error: 'messages must include at least one valid chat message' };
  }
  return messages;
}

function wantsStream(ctx: Context): boolean {
  const accept = ctx.get('Accept') || '';
  if (accept.includes('text/event-stream')) return true;
  const q = ctx.query.stream;
  return q === '1' || q === 'true';
}

function openChatSse(ctx: Context): {
  write: (event: ChatSseEvent) => void;
  end: () => void;
  isClosed: () => boolean;
} {
  ctx.status = 200;
  ctx.set('Content-Type', 'text/event-stream; charset=utf-8');
  ctx.set('Cache-Control', 'no-cache, no-transform');
  ctx.set('Connection', 'keep-alive');
  ctx.set('X-Accel-Buffering', 'no');
  ctx.respond = false;

  const res = ctx.res;
  res.flushHeaders?.();

  let closed = false;
  const markClosed = () => {
    closed = true;
  };
  ctx.req.on('close', markClosed);
  res.on('close', markClosed);

  return {
    write(event) {
      if (closed || res.writableEnded) return;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    },
    end() {
      if (closed || res.writableEnded) return;
      closed = true;
      res.end();
    },
    isClosed: () => closed || res.writableEnded,
  };
}

/** POST /chat：纯模型对话（不产出 A2UI）；Accept: text/event-stream 时流式推中间态 */
export async function chatHandler(ctx: Context) {
  const parsed = parseMessages(ctx.request.body);
  if ('error' in parsed) {
    ctx.status = 400;
    ctx.body = { error: parsed.error };
    return;
  }

  if (!wantsStream(ctx)) {
    try {
      const result = await chatOnce(parsed);
      ctx.status = 200;
      ctx.body = {
        ok: true,
        model: result.model,
        reply: result.reply,
      };
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      ctx.status = 500;
      ctx.body = { error: text };
    }
    return;
  }

  const sse = openChatSse(ctx);
  const ac = new AbortController();
  ctx.req.on('close', () => ac.abort());

  try {
    const result = await chatStream(parsed, {
      signal: ac.signal,
      onStatus(status) {
        sse.write({ type: 'status', status });
      },
      onDelta(text) {
        sse.write({ type: 'delta', text });
      },
    });
    if (!sse.isClosed()) {
      sse.write({ type: 'done', reply: result.reply, model: result.model });
      sse.write({ type: 'status', status: 'done', model: result.model });
    }
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    if (!sse.isClosed()) {
      sse.write({ type: 'error', error: text });
    }
  } finally {
    sse.end();
  }
}
