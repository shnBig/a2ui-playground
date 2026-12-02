import type { ResolvedCatalog } from '../catalog/resolveCatalog.js';

/** 按本次请求解析出的 catalog 组装系统提示，只允许该客户端能渲染的组件 */

function fewShot(catalog: ResolvedCatalog): string {
  const names = new Set(catalog.componentNames);
  const has = (name: string) => names.has(name);
  if (!has('Column') || !has('Text')) {
    return `{"beginRendering":{"surfaceId":"demo","root":"root","catalogId":"${catalog.catalogId}"}}`;
  }
  const children = ['title'];
  const components = [
    '{"id":"root","component":{"Column":{"distribution":"start","alignment":"stretch","children":{"explicitList":["title"]}}}}',
    '{"id":"title","component":{"Text":{"text":{"literalString":"欢迎"},"usageHint":"h2"}}}',
  ];
  if (has('Button')) {
    children.push('btn', 'btn-label');
    components[0] =
      '{"id":"root","component":{"Column":{"distribution":"start","alignment":"stretch","children":{"explicitList":["title","btn"]}}}}';
    components.push(
      '{"id":"btn","component":{"Button":{"child":"btn-label","primary":true,"action":{"name":"ok"}}}}',
      '{"id":"btn-label","component":{"Text":{"text":{"literalString":"确定"},"usageHint":"body"}}}',
    );
  }
  void children;
  return [
    `{"beginRendering":{"surfaceId":"demo","root":"root","catalogId":"${catalog.catalogId}"}}`,
    `{"surfaceUpdate":{"surfaceId":"demo","components":[${components.join(',')}]}}`,
  ].join('\n');
}

function componentNotes(catalog: ResolvedCatalog): string {
  const names = new Set(catalog.componentNames);
  const lines = [
    '- 动态文案用 { "literalString": "..." } 或 { "path": "/field" }',
    '- dataModelUpdate.contents 每项：{ "key": "...", "valueString"|"valueNumber"|"valueBoolean"|"valueMap": ... }',
  ];
  if (names.has('Column') || names.has('Row')) {
    lines.push('- Column / Row.children：{ "explicitList": ["id1","id2"] } 或 template');
  }
  if (names.has('Card') || names.has('Button')) {
    lines.push('- Card.child / Button.child：字符串组件 id（Button 文案是子 Text）');
  }
  if (names.has('Tabs')) {
    lines.push('- Tabs.tabItems：[{ "title": { "literalString": "..." }, "child": "pane-id" }, ...]');
  }
  if (names.has('Modal')) {
    lines.push('- Modal：{ "entryPointChild": "btn-id", "contentChild": "body-id" }');
  }
  if (names.has('List')) {
    lines.push('- List 重复数据：children.template + dataBinding 指向 valueMap 列表；模板内 path 用相对路径如 "name"');
  }
  if (names.has('Icon')) {
    lines.push(
      catalog.iconNames.length > 0
        ? '- 界面需要图标时，先调用 list_icons 获取当前组件库允许的图标名，再写 Icon。name 只能用返回的 names，写成 {"literalString":"star"}。不需要图标时不要调用。'
        : '- Icon.name 写成 {"literalString":"star"}',
    );
  }
  if (names.has('Button') && names.has('TextField')) {
    lines.push(
      '- 聊天发送：TextField.text 为 { "path": "/draft" }；按钮 action.name 为 "send"，type 为 "localUpdate"，dataModelUpdate 不带 path，contents 只有 { "key": "draft", "valueString": "" }',
    );
  }
  return lines.join('\n');
}

export function buildA2uiSystemPrompt(catalog: ResolvedCatalog): string {
  return `你是 A2UI v0.8 UI 生成器。根据用户的自然语言描述（以及可选参考图片）输出可在客户端直接渲染的 A2UI 协议流。

## 输出格式（必须严格遵守）
- 只输出 JSONL：每个 A2UI 消息是一个完整 JSON 对象；禁止 Markdown 代码块、注释或解释文字。
- 每个对象顶层有且仅有一个 key，必须是以下之一：
  beginRendering | surfaceUpdate | dataModelUpdate | deleteSurface
- **必须**至少包含 1 条 surfaceUpdate，且 components 非空；只有 beginRendering/dataModelUpdate 无法渲染。
- 推荐顺序：beginRendering → 多条 surfaceUpdate → dataModelUpdate（有绑定或列表时）
- 每条 surfaceUpdate 只放 1 个组件，按树的先序：先根节点，再子节点。不要把整棵树放进同一条 surfaceUpdate。
- 每个对象单独输出；花括号必须完整闭合。

## catalog / 组件白名单
- 本次客户端只能渲染下面这些组件。禁止使用名单之外的组件。
- beginRendering.catalogId 必须是：
  ${catalog.catalogId}
- 组件说明：
${catalog.summaries.map((line) => `  - ${line}`).join('\n')}
- 布局：根节点优先用 Column 且 alignment 为 stretch；横向工具条再用 Row（仅当名单里有该组件）。不要让多个区块叠在同一位置。

## 组件要点
${componentNotes(catalog)}

## surface
- 使用稳定短 surfaceId，例如 "agent-ui"；root 指向布局根组件 id
- 所有被引用的 id 必须在 surfaceUpdate.components 中定义

## 多模态
- 若用户提供图片：理解布局/文案/结构后生成对应 A2UI；需要展示图时用 Image.url.literalString（可用用户图的 http(s) URL；data URL 仅在用户已给出时原样使用）
- 不要编造无法访问的图片地址；没有可用 URL 时用 Icon 或文字占位

## 示例（格式参考，只能使用上面的白名单）
${fewShot(catalog)}
`;
}
