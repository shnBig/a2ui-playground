import type { Context } from 'koa';
import type { BaseEvent, RunAgentInput } from '@ag-ui/core';
import { a2uiCustomEvent, runError, runFinished, runStarted } from '../agui/events.js';
import { openSse } from '../agui/sse.js';
import { parseClientCapabilities, resolveCatalog } from '../agent/catalog/resolveCatalog.js';
import type { ResolvedCatalog } from '../agent/catalog/resolveCatalog.js';
import type { Agent, AgentImage } from '../agent/types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isImageUrl(value: string): boolean {
  return (
    /^https?:\/\//i.test(value) ||
    /^data:image\/[a-z0-9.+-]+;base64,/i.test(value)
  );
}

function readImagesFromContent(content: unknown): AgentImage[] {
  const images: AgentImage[] = [];
  if (!Array.isArray(content)) return images;
  for (const part of content) {
    if (!isRecord(part)) continue;
    if (part.type === 'image_url' && isRecord(part.image_url)) {
      const url = part.image_url.url;
      if (typeof url === 'string' && isImageUrl(url)) {
        images.push({ url });
      }
    }
    if (part.type === 'image' && typeof part.url === 'string' && isImageUrl(part.url)) {
      images.push({ url: part.url });
    }
  }
  return images;
}

function readUserPayload(messages: unknown):
  | { text: string; images: AgentImage[] }
  | undefined {
  if (!Array.isArray(messages)) return undefined;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!isRecord(msg) || msg.role !== 'user') continue;

    let text = '';
    const images: AgentImage[] = [];

    if (typeof msg.content === 'string') {
      text = msg.content;
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (!isRecord(part)) continue;
        if (part.type === 'text' && typeof part.text === 'string') {
          text += (text ? '\n' : '') + part.text;
        }
      }
      images.push(...readImagesFromContent(msg.content));
    }

    if (Array.isArray(msg.images)) {
      for (const item of msg.images) {
        if (typeof item === 'string' && isImageUrl(item)) {
          images.push({ url: item });
        } else if (isRecord(item) && typeof item.url === 'string' && isImageUrl(item.url)) {
          images.push({
            url: item.url,
            mimeType: typeof item.mimeType === 'string' ? item.mimeType : undefined,
          });
        }
      }
    }

    if (text.trim() || images.length > 0) {
      return { text: text.trim(), images };
    }
  }
  return undefined;
}

function parseRunInput(body: unknown):
  | {
      ok: true;
      input: Pick<RunAgentInput, 'threadId' | 'runId' | 'messages'>;
      userText: string;
      images: AgentImage[];
      catalog: ResolvedCatalog;
    }
  | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: 'body must be a JSON object' };
  const { threadId, runId, messages } = body;
  if (typeof threadId !== 'string' || threadId.length === 0) {
    return { ok: false, error: 'threadId is required' };
  }
  if (typeof runId !== 'string' || runId.length === 0) {
    return { ok: false, error: 'runId is required' };
  }
  if (!Array.isArray(messages)) {
    return { ok: false, error: 'messages must be an array' };
  }
  const payload = readUserPayload(messages);
  if (!payload) {
    return {
      ok: false,
      error: 'messages must include a user message with text and/or images',
    };
  }

  const capabilities = parseClientCapabilities(
    body.a2uiClientCapabilities ??
      (isRecord(body.metadata) ? body.metadata.a2uiClientCapabilities : undefined),
  );
  const resolved = resolveCatalog(capabilities);
  if (!resolved.ok) return { ok: false, error: resolved.error };

  return {
    ok: true,
    input: {
      threadId,
      runId,
      messages: messages as RunAgentInput['messages'],
    },
    userText: payload.text,
    images: payload.images,
    catalog: resolved.catalog,
  };
}

/**
 * query `sse`：是否使用 SSE。
 * - 缺省 / true / 1 / on → SSE（默认）
 * - false / 0 / off → 一次性 JSON：`{ events: BaseEvent[] }`
 */
function wantsSse(ctx: Context): boolean {
  const raw = ctx.query.sse;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || value === '') return true;
  const normalized = String(value).trim().toLowerCase();
  return !(normalized === '0' || normalized === 'false' || normalized === 'off');
}

async function collectAgentEvents(
  agent: Agent,
  args: {
    threadId: string;
    runId: string;
    userText: string;
    images?: AgentImage[];
    catalog: ResolvedCatalog;
    signal?: AbortSignal;
  },
): Promise<BaseEvent[]> {
  const events: BaseEvent[] = [runStarted(args.threadId, args.runId)];
  try {
    for await (const message of agent.run({
      threadId: args.threadId,
      runId: args.runId,
      userText: args.userText,
      images: args.images,
      catalog: args.catalog,
      signal: args.signal,
    })) {
      events.push(a2uiCustomEvent(message));
    }
    events.push(runFinished(args.threadId, args.runId));
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return events;
    }
    const message = err instanceof Error ? err.message : String(err);
    events.push(runError(message, 'AGENT_ERROR'));
  }
  return events;
}

/**
 * POST /agent：A2UI Agent（内置 A2UI system prompt）
 * AG-UI RunAgentInput → SSE 或 JSON（?sse=false）
 */
export function createAgentHandler(agent: Agent) {
  return async (ctx: Context) => {
    const parsed = parseRunInput(ctx.request.body);
    if (!parsed.ok) {
      ctx.status = 400;
      ctx.body = { error: parsed.error };
      return;
    }

    const { threadId, runId } = parsed.input;
    const useSse = wantsSse(ctx);

    if (!useSse) {
      const events = await collectAgentEvents(agent, {
        threadId,
        runId,
        userText: parsed.userText,
        images: parsed.images,
        catalog: parsed.catalog,
      });
      ctx.status = 200;
      ctx.body = { sse: false, agent: 'a2ui', events };
      return;
    }

    const sse = openSse(ctx);
    const ac = new AbortController();
    const onClose = () => ac.abort();
    ctx.req.on('close', onClose);

    try {
      sse.writeEvent(runStarted(threadId, runId));

      for await (const message of agent.run({
        threadId,
        runId,
        userText: parsed.userText,
        images: parsed.images,
        catalog: parsed.catalog,
        signal: ac.signal,
      })) {
        if (sse.isClosed()) break;
        sse.writeEvent(a2uiCustomEvent(message));
      }

      if (!sse.isClosed()) {
        sse.writeEvent(runFinished(threadId, runId));
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        // 客户端断开，不再写事件
      } else if (!sse.isClosed()) {
        const message = err instanceof Error ? err.message : String(err);
        sse.writeEvent(runError(message, 'AGENT_ERROR'));
      }
    } finally {
      ctx.req.off('close', onClose);
      sse.end();
    }
  };
}
