import OpenAI from 'openai';

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `缺少环境变量 ${name}。请在 server/a2ui-playground-server/.env 中配置（参考 .env.example）`,
    );
  }
  return value;
}

/** 从环境变量创建 OpenAI 兼容客户端（支持官方 / 百炼 compatible-mode） */
export function createOpenAIClient(): OpenAI {
  const apiKey = requiredEnv('OPENAI_API_KEY');
  const baseURL = process.env.OPENAI_BASE_URL?.trim() || undefined;
  return new OpenAI({ apiKey, baseURL });
}

export function getChatModel(): string {
  return process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
}

/**
 * A2UI PromptAgent 用模型。
 * - 纯文本：OPENAI_MODEL
 * - 带图：优先 OPENAI_VISION_MODEL，否则回退 OPENAI_MODEL（需模型本身支持多模态）
 */
export function getAgentModel(opts: { vision?: boolean } = {}): string {
  if (opts.vision) {
    return (
      process.env.OPENAI_VISION_MODEL?.trim() ||
      process.env.OPENAI_MODEL?.trim() ||
      'qwen-vl-max'
    );
  }
  return getChatModel();
}

/** 一次性非流式对话，仅用于验证模型连通性 */
export async function chatOnce(messages: ChatMessage[]): Promise<{
  reply: string;
  model: string;
}> {
  const client = createOpenAIClient();
  const model = getChatModel();
  const completion = await client.chat.completions.create({
    model,
    messages,
  });
  const reply = completion.choices[0]?.message?.content?.trim() ?? '';
  if (!reply) {
    throw new Error('模型返回空内容');
  }
  return { reply, model };
}

export type ChatStreamHandlers = {
  onStatus?: (status: 'connecting' | 'generating' | 'done') => void;
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
};

/** 流式对话：先发 connecting/generating 中间态，再推 delta */
export async function chatStream(
  messages: ChatMessage[],
  handlers: ChatStreamHandlers = {},
): Promise<{ reply: string; model: string }> {
  const client = createOpenAIClient();
  const model = getChatModel();
  handlers.onStatus?.('connecting');

  const stream = await client.chat.completions.create({
    model,
    messages,
    stream: true,
  });

  handlers.onStatus?.('generating');
  let reply = '';
  for await (const chunk of stream) {
    if (handlers.signal?.aborted) break;
    const text = chunk.choices[0]?.delta?.content ?? '';
    if (!text) continue;
    reply += text;
    handlers.onDelta?.(text);
  }

  const trimmed = reply.trim();
  if (!trimmed && !handlers.signal?.aborted) {
    throw new Error('模型返回空内容');
  }
  return { reply: trimmed, model };
}
