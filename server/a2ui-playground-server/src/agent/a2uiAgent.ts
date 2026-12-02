import type {
  ChatCompletionChunk,
  ChatCompletionMessageParam,
} from 'openai/resources/chat/completions';
import { createOpenAIClient, getAgentModel } from '../llm/openaiClient.js';
import type { A2uiMessage } from '../agui/events.js';
import type { Agent, AgentRunInput } from './types.js';
import { JsonlMessageBuffer } from './prompt/parseJsonlBuffer.js';
import { buildA2uiSystemPrompt } from './prompt/systemPrompt.js';
import { LIST_ICONS_TOOL, listIconsResult } from './tools/listIcons.js';

type PendingToolCall = { id: string; name: string; arguments: string };

function accumulateToolCall(
  pending: Map<number, PendingToolCall>,
  parts: ChatCompletionChunk.Choice.Delta.ToolCall[],
): void {
  for (const part of parts) {
    const index = part.index ?? 0;
    const current = pending.get(index) ?? { id: '', name: '', arguments: '' };
    if (part.id) current.id = part.id;
    if (part.function?.name) current.name += part.function.name;
    if (part.function?.arguments) current.arguments += part.function.arguments;
    pending.set(index, current);
  }
}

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
    let sawSurfaceUpdate = false;
    let messageCount = 0;
    const iconNames = input.catalog.iconNames;
    const messages: ChatCompletionMessageParam[] = [
      { role: 'system', content: buildA2uiSystemPrompt(input.catalog) },
      buildUserContent(input.userText, input.images),
    ];

    try {
      for (let round = 0; round < 2; round += 1) {
        const useTools = round === 0 && iconNames.length > 0;
        const stream = await client.chat.completions.create({
          model,
          stream: true,
          temperature: 0.2,
          messages,
          ...(useTools ? { tools: [LIST_ICONS_TOOL], tool_choice: 'auto' as const } : {}),
        });

        const buffer = new JsonlMessageBuffer();
        const pending = new Map<number, PendingToolCall>();
        let suppressContent = false;

        for await (const chunk of stream) {
          if (input.signal?.aborted) return;
          const delta = chunk.choices[0]?.delta;
          if (delta?.tool_calls?.length) {
            accumulateToolCall(pending, delta.tool_calls);
            if (messageCount === 0) suppressContent = true;
          }
          const text = delta?.content ?? '';
          if (!text || suppressContent) continue;
          for (const message of buffer.push(text)) {
            if (input.signal?.aborted) return;
            messageCount += 1;
            if ('surfaceUpdate' in message) sawSurfaceUpdate = true;
            yield message;
          }
        }

        if (suppressContent && useTools) {
          const calls = [...pending.values()].filter((call) => call.name.length > 0);
          if (calls.length === 0) break;
          messages.push({
            role: 'assistant',
            content: null,
            tool_calls: calls.map((call, index) => ({
              id: call.id || `list_icons_${index}`,
              type: 'function' as const,
              function: {
                name: call.name,
                arguments: call.arguments.trim() || '{}',
              },
            })),
          });
          for (const [index, call] of calls.entries()) {
            const payload =
              call.name === 'list_icons'
                ? listIconsResult(iconNames)
                : JSON.stringify({ error: `unknown tool ${call.name}` });
            messages.push({
              role: 'tool',
              tool_call_id: call.id || `list_icons_${index}`,
              content: payload,
            });
          }
          console.log(`list_icons -> ${iconNames.length} names`);
          continue;
        }

        for (const message of buffer.flush()) {
          if (input.signal?.aborted) return;
          messageCount += 1;
          if ('surfaceUpdate' in message) sawSurfaceUpdate = true;
          yield message;
        }
        break;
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
