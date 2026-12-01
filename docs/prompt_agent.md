# A2UI Agent：`POST /agent`

原有 `/agent` 即为 A2UI Agent：在接口内应用 A2UI system prompt，把自然语言（可选参考图）生成符合 docs / react catalog 的 A2UI v0.8 JSONL，经 AG-UI SSE 推到端上渲染。

## 调用

```http
POST /agent
Content-Type: application/json
Accept: text/event-stream
```

```json
{
  "threadId": "thread-1",
  "runId": "run-1",
  "messages": [
    {
      "id": "m1",
      "role": "user",
      "content": "做一个带标题和确认按钮的欢迎卡片",
      "images": ["data:image/png;base64,..."]
    }
  ]
}
```

- 无需再传 `agent=prompt|mock`；`/agent` 固定走 A2UI 提示词 + 模型生成
- 附图：`messages[].images` 为 http(s) / data URL；或 OpenAI 风格 `content: [{type:text},{type:image_url}]`
- `?sse=false` 返回一次性 `{ events }`

## 环境变量

| 变量 | 说明 |
|------|------|
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` | 百炼 compatible-mode 等 |
| `OPENAI_MODEL` | 纯文本生成（如 `qwen-plus` / `qwen4-max`） |
| `OPENAI_VISION_MODEL` | 带图时优先（如 `qwen4-max` / `qwen3-vl-plus`） |

## 协议约束（system prompt）

- 只输出 JSONL；每行一个对象；顶层唯一 key：`beginRendering` \| `surfaceUpdate` \| `dataModelUpdate` \| `deleteSurface`
- `catalogId` 固定为 react catalog；组件白名单见 `@a2ui/react` renderMap（含 Row / Tabs / Modal）
- Button 本地更新使用 `action.type=localUpdate` + `dataModelUpdate`

Playground：场景选 **A2UI Agent · 自然语言/图片**，可上传参考图后发送。
