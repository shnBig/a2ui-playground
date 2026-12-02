import type { ChatCompletionTool } from 'openai/resources/chat/completions';

export const LIST_ICONS_TOOL: ChatCompletionTool = {
  type: 'function',
  function: {
    name: 'list_icons',
    description:
      '返回当前组件库中 Icon.name 允许的 literalString 列表。生成带图标的界面之前调用一次，之后只能使用返回的 names。',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
};

export function listIconsResult(names: readonly string[]): string {
  return JSON.stringify({ names: [...names] });
}
