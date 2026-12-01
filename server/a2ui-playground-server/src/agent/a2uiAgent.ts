import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { createOpenAIClient, getAgentModel } from '../llm/openaiClient.js';
import type { A2uiMessage } from '../agui/events.js';
import type { Agent, AgentRunInput } from './types.js';
import { JsonlMessageBuffer } from './prompt/parseJsonlBuffer.js';
import { buildA2uiSystemPrompt } from './prompt/systemPrompt.js';

function buildUserContent(
  userText: string,
  images: AgentRunInput['images'],
): ChatCompletionMessageParam {
  const text =
    userText.trim() ||
    (images?.length
      ? '请根据参考图片生成对应的 A2UI 界面。'
      : '请生成一个简单的欢迎界面。');

  if (!images?.length) {
    return { role: 'user', content: text };
  }

  return {
    role: 'user',
    content: [
      { type: 'text', text },
      ...images.map((img) => ({
        type: 'image_url' as const,
        image_url: { url: img.url },
      })),
    ],
  };
}

/**
 * A2UI Agent：在 /agent 内应用 A2UI system prompt，
 * 自然语言（+ 可选图片）→ JSONL → 流式 yield。
 */
export class A2uiAgent implements Agent {
  async *run(input: AgentRunInput): AsyncIterable<A2uiMessage> {
    const client = createOpenAIClient();
    const hasImages = Boolean(input.images?.length);
    const model = getAgentModel({ vision: hasImages });
    const buffer = new JsonlMessageBuffer();
    let sawSurfaceUpdate = false;
    let messageCount = 0;

    try {
      const stream = await client.chat.completions.create({
        model,
        stream: true,
        temperature: 0.2,
        messages: [
          { role: 'system', content: buildA2uiSystemPrompt(input.catalog) },
          buildUserContent(input.userText, input.images),
        ],
      });

      for await (const chunk of stream) {
        if (input.signal?.aborted) return;
        const delta = chunk.choices[0]?.delta?.content ?? '';
        if (!delta) continue;
        for (const message of buffer.push(delta)) {
          if (input.signal?.aborted) return;
          messageCount += 1;
          if ('surfaceUpdate' in message) sawSurfaceUpdate = true;
          yield message;
        }
      }

      for (const message of buffer.flush()) {
        if (input.signal?.aborted) return;
        messageCount += 1;
        if ('surfaceUpdate' in message) sawSurfaceUpdate = true;
        yield message;
      }

      if (!input.signal?.aborted && messageCount > 0 && !sawSurfaceUpdate) {
        throw new Error(
          '模型未产出 surfaceUpdate（缺少可渲染组件）。请重试，或简化需求描述。',
        );
      }
      if (!input.signal?.aborted && messageCount === 0) {
        throw new Error('模型未产出任何 A2UI JSONL 消息');
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.includes('surfaceUpdate') || raw.includes('未产出')) throw err;
      throw new Error(
        `A2UI Agent 调用模型失败 (model=${model}${hasImages ? ', multimodal' : ''}): ${raw}`,
      );
    }
  }
}

export const a2uiAgent = new A2uiAgent();
