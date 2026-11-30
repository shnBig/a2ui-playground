import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  Badge,
  Button,
  Empty,
  List,
  Modal,
  Select,
  Switch,
  Tag,
  message,
} from 'antd';
import type { JsonlStreamParser } from '@a2ui/core';
import simpleTextJsonl from '@a2ui/core/mock/simple-text.jsonl?raw';
import columnTextsJsonl from '@a2ui/core/mock/column-texts.jsonl?raw';
import cardDemoJsonl from '@a2ui/core/mock/card-demo.jsonl?raw';
import bindingDemoJsonl from '@a2ui/core/mock/binding-demo.jsonl?raw';
import bindingCheckJsonl from '@a2ui/core/mock/binding-check.jsonl?raw';
import shoppingCartJsonl from '@a2ui/core/mock/shopping-cart.jsonl?raw';
import localUpdateJsonl from '@a2ui/core/mock/local-update.jsonl?raw';
import { A2UIView, useA2UI } from '@a2ui/react';
import './App.css';

const FULL_JSONL = `${simpleTextJsonl}\n${columnTextsJsonl}\n${cardDemoJsonl}\n${bindingDemoJsonl}`;
const CHUNK_SIZE = 24;
const CHUNK_INTERVAL = 40;
const AGENT_URL = '/agent';
const CHAT_URL = '/chat';

const SCENARIOS = {
  local: { label: '本地更新', mode: 'local' as const, jsonl: localUpdateJsonl },
  cart: { label: '购物车', mode: 'local' as const, jsonl: shoppingCartJsonl },
  binding: { label: '数据绑定', mode: 'local' as const, jsonl: bindingCheckJsonl },
  full: { label: '完整流', mode: 'local' as const, jsonl: FULL_JSONL },
  agent: { label: '服务端 Agent (SSE)', mode: 'agent' as const, jsonl: '' },
} as const;

type ScenarioId = keyof typeof SCENARIOS;

type ChatRole = 'user' | 'agent';

type ChatStreamStatus = 'connecting' | 'generating' | 'done' | 'error';

type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  status?: ChatStreamStatus;
  streaming?: boolean;
};

type ChatSseEvent =
  | { type: 'status'; status: ChatStreamStatus; model?: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; reply: string; model: string }
  | { type: 'error'; error: string };

const CHAT_STATUS_LABEL: Record<ChatStreamStatus, string> = {
  connecting: '连接模型中…',
  generating: '生成中…',
  done: '完成',
  error: '失败',
};

type AguiEvent = {
  type?: string;
  name?: string;
  value?: unknown;
};

function buildAgentBody(userText: string) {
  return {
    threadId: `thread-${Date.now()}`,
    runId: `run-${Date.now()}`,
    messages: [{ id: `msg-${Date.now()}`, role: 'user', content: userText }],
  };
}

function a2uiJsonlFromEvents(events: AguiEvent[]): string {
  return events
    .filter((event) => event.type === 'CUSTOM' && event.name === 'a2ui' && event.value)
    .map((event) => JSON.stringify(event.value))
    .join('\n');
}

function countA2uiMessages(jsonl: string): number {
  return jsonl
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean).length;
}

function summarizeLocalRun(scenarioId: ScenarioId, jsonl: string) {
  const lines = jsonl.split(/\r?\n/).filter((line) => line.trim());
  return {
    mock: scenarioId,
    a2uiMessageCount: lines.length,
    protocolChunkCount: Math.ceil(jsonl.length / CHUNK_SIZE),
    jsonlBytes: new TextEncoder().encode(jsonl).length,
    streamMode: 'jsonl-chunks',
  };
}

function summarizeAgentRun(events: AguiEvent[], jsonl: string) {
  return {
    mock: 'agent-server',
    a2uiMessageCount: countA2uiMessages(jsonl),
    protocolChunkCount: events.length,
    jsonlBytes: new TextEncoder().encode(jsonl).length,
    streamMode: 'agui-sse',
  };
}

export default function App() {
  const { state, trees, createStream } = useA2UI();
  const [scenarioId, setScenarioId] = useState<ScenarioId>('local');
  const [chatOnly, setChatOnly] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [lastJsonl, setLastJsonl] = useState('');
  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [errorModalOpen, setErrorModalOpen] = useState(false);
  const [jsonModalOpen, setJsonModalOpen] = useState(false);

  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<JsonlStreamParser | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    },
    [],
  );

  const appendMessage = useCallback((role: ChatRole, content: string) => {
    const id = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setMessages((prev) => [...prev, { id, role, content }]);
    return id;
  }, []);

  const patchMessage = useCallback(
    (id: string, patch: Partial<ChatMessage> | ((prev: ChatMessage) => ChatMessage)) => {
      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.id !== id) return msg;
          return typeof patch === 'function' ? patch(msg) : { ...msg, ...patch };
        }),
      );
    },
    [],
  );

  const streamLocalJsonl = useCallback(
    (jsonl: string) =>
      new Promise<void>((resolve) => {
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        const stream = createStream({ reset: true });
        streamRef.current = stream;
        setIsStreaming(true);
        setLastJsonl(jsonl);

        let offset = 0;
        const step = () => {
          if (streamRef.current !== stream) return;
          if (offset >= jsonl.length) {
            stream.flush();
            setIsStreaming(false);
            timerRef.current = null;
            resolve();
            return;
          }
          stream.push(jsonl.slice(offset, offset + CHUNK_SIZE));
          offset += CHUNK_SIZE;
          timerRef.current = window.setTimeout(step, CHUNK_INTERVAL);
        };
        step();
      }),
    [createStream],
  );

  const runModelChat = useCallback(
    async (userText: string, assistantId: string) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setIsStreaming(true);
      patchMessage(assistantId, {
        content: '',
        status: 'connecting',
        streaming: true,
      });

      try {
        const history = messages
          .filter((msg) => msg.role === 'user' || msg.role === 'agent')
          .filter((msg) => msg.id !== assistantId)
          .filter((msg) => !msg.streaming && msg.status !== 'error')
          .slice(-12)
          .map((msg) => ({
            role: (msg.role === 'user' ? 'user' : 'assistant') as
              | 'user'
              | 'assistant',
            content: msg.content,
          }));

        const res = await fetch(CHAT_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({
            messages: [...history, { role: 'user', content: userText }],
          }),
          signal: ac.signal,
        });

        if (!res.ok) {
          const text = await res.text();
          let errMsg = `HTTP ${res.status}`;
          try {
            const data = JSON.parse(text) as { error?: string };
            if (data.error) errMsg = data.error;
          } catch {
            if (text.trim()) errMsg = text.trim();
          }
          throw new Error(errMsg);
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error('response body is empty');

        const decoder = new TextDecoder();
        let buffer = '';
        let reply = '';
        let model = '';
        let sawDone = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split('\n\n');
          buffer = chunks.pop() ?? '';

          for (const chunk of chunks) {
            const dataLine = chunk
              .split('\n')
              .map((line) => line.trim())
              .find((line) => line.startsWith('data:'));
            if (!dataLine) continue;
            const payload = dataLine.slice('data:'.length).trim();
            if (!payload) continue;

            const event = JSON.parse(payload) as ChatSseEvent;
            if (event.type === 'status') {
              patchMessage(assistantId, {
                status: event.status,
                streaming: event.status !== 'done' && event.status !== 'error',
              });
              if (event.model) model = event.model;
              continue;
            }
            if (event.type === 'delta') {
              reply += event.text;
              patchMessage(assistantId, {
                content: reply,
                status: 'generating',
                streaming: true,
              });
              continue;
            }
            if (event.type === 'done') {
              sawDone = true;
              reply = event.reply || reply;
              model = event.model || model;
              patchMessage(assistantId, {
                content: reply,
                status: 'done',
                streaming: false,
              });
              continue;
            }
            if (event.type === 'error') {
              throw new Error(event.error || '模型流式调用失败');
            }
          }
        }

        if (!sawDone) {
          const finalReply = reply.trim();
          if (!finalReply) throw new Error('模型返回空内容');
          patchMessage(assistantId, {
            content: finalReply,
            status: 'done',
            streaming: false,
          });
        }

        return { reply, model };
      } catch (err) {
        if (ac.signal.aborted) {
          patchMessage(assistantId, (prev) => ({
            ...prev,
            status: 'error',
            streaming: false,
            content: prev.content || '已取消',
          }));
          throw err;
        }
        const errText = err instanceof Error ? err.message : String(err);
        patchMessage(assistantId, {
          content: errText,
          status: 'error',
          streaming: false,
        });
        throw err;
      } finally {
        setIsStreaming(false);
      }
    },
    [messages, patchMessage],
  );

  const runAgentSse = useCallback(
    async (userText: string) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setIsStreaming(true);

      const res = await fetch(AGENT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(buildAgentBody(userText)),
        signal: ac.signal,
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text}`);
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('response body is empty');

      const decoder = new TextDecoder();
      let buffer = '';
      const events: AguiEvent[] = [];
      const stream = createStream({ reset: true });
      streamRef.current = stream;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';
        for (const chunk of chunks) {
          const dataLine = chunk
            .split('\n')
            .map((line) => line.trim())
            .find((line) => line.startsWith('data:'));
          if (!dataLine) continue;
          const payload = dataLine.slice('data:'.length).trim();
          if (!payload) continue;
          const event = JSON.parse(payload) as AguiEvent;
          events.push(event);
          if (event.type === 'CUSTOM' && event.name === 'a2ui' && event.value) {
            stream.push(`${JSON.stringify(event.value)}\n`);
          }
        }
      }
      stream.flush();
      const jsonl = a2uiJsonlFromEvents(events);
      setLastJsonl(jsonl);
      setIsStreaming(false);
      return { events, jsonl };
    },
    [createStream],
  );

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || isStreaming) return;

    setInput('');
    appendMessage('user', text);

    try {
      if (chatOnly) {
        const assistantId = appendMessage('agent', '');
        patchMessage(assistantId, {
          status: 'connecting',
          streaming: true,
        });
        await runModelChat(text, assistantId);
        return;
      }

      const scenario = SCENARIOS[scenarioId];
      if (scenario.mode === 'local') {
        await streamLocalJsonl(scenario.jsonl);
        appendMessage(
          'agent',
          `Agent 完成: ${JSON.stringify(summarizeLocalRun(scenarioId, scenario.jsonl))}`,
        );
        return;
      }

      const { events, jsonl } = await runAgentSse(text);
      appendMessage(
        'agent',
        `Agent 完成: ${JSON.stringify(summarizeAgentRun(events, jsonl))}`,
      );
    } catch (err) {
      setIsStreaming(false);
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const errText = err instanceof Error ? err.message : String(err);
      if (!chatOnly) {
        appendMessage('agent', `Agent 失败: ${errText}`);
      }
      message.error(errText);
    }
  }, [
    appendMessage,
    chatOnly,
    input,
    isStreaming,
    patchMessage,
    runAgentSse,
    runModelChat,
    scenarioId,
    streamLocalJsonl,
  ]);

  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="playground">
      <aside className="chat-pane">
        <div className="chat-header">
          <h1>Agent 对话</h1>
          <p>
            左侧模拟与 Agent 对话；右侧预览由 A2UI JSONL / AG-UI SSE 流式生成。
            开启「仅模型对话」后只走 <code>/chat</code>，不渲染 A2UI。
          </p>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 12,
            }}
          >
            <span style={{ fontSize: 13, color: '#374151' }}>仅模型对话</span>
            <Switch
              checked={chatOnly}
              onChange={setChatOnly}
              checkedChildren="开"
              unCheckedChildren="关"
            />
          </div>
          <Select
            style={{ width: '100%' }}
            value={scenarioId}
            disabled={chatOnly}
            onChange={(value) => setScenarioId(value)}
            options={Object.entries(SCENARIOS).map(([value, item]) => ({
              value,
              label: `${item.mode === 'local' ? '本地模拟流 · ' : ''}${item.label}`,
            }))}
          />
        </div>

        <div className="chat-messages">
          {messages.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="发送一条消息开始对话"
            />
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={`bubble-row ${msg.role}`}>
                <div
                  className={`bubble ${msg.role}${msg.streaming ? ' streaming' : ''}${
                    msg.status === 'error' ? ' error' : ''
                  }`}
                >
                  {msg.role === 'agent' && msg.status && msg.status !== 'done' ? (
                    <div className={`bubble-status ${msg.status}`}>
                      {CHAT_STATUS_LABEL[msg.status]}
                    </div>
                  ) : null}
                  {msg.content ? (
                    <span>
                      {msg.content}
                      {msg.streaming ? <span className="stream-cursor" /> : null}
                    </span>
                  ) : msg.streaming ? (
                    <span className="stream-placeholder">等待输出…</span>
                  ) : null}
                </div>
              </div>
            ))
          )}
          <div ref={chatEndRef} />
        </div>

        <div className="chat-composer">
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onComposerKeyDown}
            placeholder="输入消息…（Enter 发送，Shift+Enter 换行）"
            disabled={isStreaming}
          />
          <div className="composer-actions">
            <Button
              type="primary"
              loading={isStreaming}
              onClick={() => void handleSend()}
              disabled={!input.trim()}
            >
              发送
            </Button>
          </div>
        </div>
      </aside>

      <main className="preview-pane">
        <div className="preview-toolbar">
          <div className="preview-title">
            {chatOnly ? '模型对话测试' : 'A2UI Playground'}
          </div>
          {!chatOnly ? (
            <>
              <Button type="primary" onClick={() => setStoreModalOpen(true)}>
                查看 store
              </Button>
              <Badge count={state.errors.length} size="small">
                <Button
                  danger={state.errors.length > 0}
                  onClick={() => setErrorModalOpen(true)}
                >
                  查看错误
                </Button>
              </Badge>
              <Button onClick={() => setJsonModalOpen(true)} disabled={!lastJsonl}>
                查看 A2UI JSON
              </Button>
            </>
          ) : null}
          <Tag
            color={
              isStreaming
                ? 'processing'
                : chatOnly
                  ? 'blue'
                  : trees.some((t) => t.rootVnode)
                    ? 'success'
                    : 'default'
            }
          >
            {isStreaming
              ? 'streaming…'
              : chatOnly
                ? 'chat-only'
                : trees.some((t) => t.rootVnode)
                  ? 'ready'
                  : 'idle'}
          </Tag>
        </div>

        <div className="preview-canvas">
          {chatOnly ? (
            <div className="preview-empty">
              仅模型对话模式：右侧不渲染 A2UI，请在左侧直接聊天验证百炼连通性。
            </div>
          ) : trees.some((tree) => tree.rootVnode) ? (
            <A2UIView trees={trees} />
          ) : (
            <div className="preview-empty">预览区：发送对话后在这里渲染 A2UI</div>
          )}
        </div>
      </main>

      <Modal
        title="A2UI Store"
        open={storeModalOpen}
        onCancel={() => setStoreModalOpen(false)}
        footer={null}
        width={800}
      >
        <pre className="modal-pre">
          {JSON.stringify(state, serializeState, 2)}
        </pre>
      </Modal>

      <Modal
        title="A2UI JSONL"
        open={jsonModalOpen}
        onCancel={() => setJsonModalOpen(false)}
        footer={null}
        width={800}
      >
        <pre className="modal-pre">{lastJsonl || '暂无'}</pre>
      </Modal>

      <Modal
        title="A2UI Errors"
        open={errorModalOpen}
        onCancel={() => setErrorModalOpen(false)}
        footer={null}
        width={800}
      >
        {state.errors.length === 0 ? (
          <Empty description="暂无错误" />
        ) : (
          <List
            dataSource={state.errors}
            style={{ maxHeight: '60vh', overflow: 'auto' }}
            renderItem={(error) => (
              <List.Item key={error.errorId}>
                <div>
                  <Tag color="red">{error.type}</Tag>
                  <div style={{ marginTop: 4 }}>{error.content}</div>
                  <div style={{ marginTop: 4, color: '#888', fontSize: 12 }}>
                    {error.surfaceId ? `surface: ${error.surfaceId}` : null}
                    {error.surfaceId && error.componentId ? ' / ' : null}
                    {error.componentId ? `component: ${error.componentId}` : null}
                  </div>
                </div>
              </List.Item>
            )}
          />
        )}
      </Modal>

      <style>{`
        .modal-pre {
          background: #f5f5f5;
          padding: 12px;
          border-radius: 6px;
          max-height: 60vh;
          overflow: auto;
          font-size: 13px;
        }
      `}</style>
    </div>
  );
}

function serializeState(key: string, value: unknown): unknown {
  if (key === '_vnode') return value === null ? null : '[ReactElement]';
  if (key === 'renderMap') return '[renderMap]';
  return value;
}
