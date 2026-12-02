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
  Spin,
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
import layoutExtrasJsonl from '@a2ui/core/mock/layout-extras.jsonl?raw';
import settingsModalJsonl from '@a2ui/core/mock/settings-modal.jsonl?raw';
import videoNotesJsonl from '@a2ui/core/mock/video-notes.jsonl?raw';

import { A2UIView, useA2UI } from '@a2ui/react';
import './App.css';

const FULL_JSONL = `${simpleTextJsonl}\n${columnTextsJsonl}\n${cardDemoJsonl}\n${bindingDemoJsonl}`;
const CHUNK_SIZE = 24;
const CHUNK_INTERVAL = 40;
const AGENT_URL = '/agent';
const CHAT_URL = '/chat';
const EVAL_CASES_URL = '/eval/cases';
const REACT_CATALOG_ID =
  'https://a2ui.org/specification/v0_8/catalogs/react/react_catalog.json';

const SCENARIOS = {
  local: { label: '本地更新', mode: 'local' as const, jsonl: localUpdateJsonl },
  layout: {
    label: 'Row / Tabs / Modal',
    mode: 'local' as const,
    jsonl: layoutExtrasJsonl,
  },
  settings: {
    label: '设置弹层',
    mode: 'local' as const,
    jsonl: settingsModalJsonl,
  },
  notes: {
    label: '课堂笔记',
    mode: 'local' as const,
    jsonl: videoNotesJsonl,
  },
  cart: { label: '购物车', mode: 'local' as const, jsonl: shoppingCartJsonl },
  binding: { label: '数据绑定', mode: 'local' as const, jsonl: bindingCheckJsonl },
  full: { label: '完整流', mode: 'local' as const, jsonl: FULL_JSONL },
  agent: {
    label: 'A2UI Agent · 自然语言/图片',
    mode: 'agent' as const,
    jsonl: '',
  },
} as const;

type ScenarioId = keyof typeof SCENARIOS;

type ChatRole = 'user' | 'agent';

type ChatStreamStatus =
  | 'connecting'
  | 'generating'
  | 'model_returning'
  | 'rendering'
  | 'done'
  | 'error';

type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  imageUrl?: string;
  status?: ChatStreamStatus;
  streaming?: boolean;
  a2uiCount?: number;
};

type ChatSseEvent =
  | { type: 'status'; status: ChatStreamStatus; model?: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; reply: string; model: string }
  | { type: 'error'; error: string };

type EvalPrompt = {
  id: string;
  prompt: string;
};

const CHAT_STATUS_LABEL: Record<ChatStreamStatus, string> = {
  connecting: '连接模型中…',
  generating: '生成中…',
  model_returning: '模型返回中…',
  rendering: '协议渲染中…',
  done: '完成',
  error: '失败',
};

type AguiEvent = {
  type?: string;
  name?: string;
  value?: unknown;
};

function buildAgentBody(userText: string, opts?: { imageUrl?: string }) {
  return {
    threadId: `thread-${Date.now()}`,
    runId: `run-${Date.now()}`,
    messages: [
      {
        id: `msg-${Date.now()}`,
        role: 'user',
        content: userText,
        ...(opts?.imageUrl ? { images: [opts.imageUrl] } : {}),
      },
    ],
    a2uiClientCapabilities: {
      supportedCatalogIds: [REACT_CATALOG_ID],
    },
  };
}

function scenarioModeLabel(item: (typeof SCENARIOS)[ScenarioId]): string {
  if (item.mode === 'local') return `本地模拟流 · ${item.label}`;
  return item.label;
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
    agent: 'a2ui',
    a2uiMessageCount: countA2uiMessages(jsonl),
    protocolChunkCount: events.length,
    jsonlBytes: new TextEncoder().encode(jsonl).length,
    streamMode: 'agui-sse',
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('无法读取图片'));
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const { state, trees, createStream } = useA2UI();
  const [scenarioId, setScenarioId] = useState<ScenarioId>('local');
  const [chatOnly, setChatOnly] = useState(false);
  const [input, setInput] = useState('');
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [lastJsonl, setLastJsonl] = useState('');
  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [errorModalOpen, setErrorModalOpen] = useState(false);
  const [jsonModalOpen, setJsonModalOpen] = useState(false);
  const [evalPrompts, setEvalPrompts] = useState<EvalPrompt[]>([]);
  const [activeEvalId, setActiveEvalId] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<JsonlStreamParser | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const composerCaretRef = useRef<number | null>(null);

  const activeScenario = SCENARIOS[scenarioId];
  const isAgentScenario = !chatOnly && activeScenario.mode === 'agent';
  const latestAgentStatus = [...messages]
    .reverse()
    .find((msg) => msg.role === 'agent' && msg.status)?.status;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const caret = composerCaretRef.current;
    if (caret != null) {
      composerCaretRef.current = null;
      el.selectionStart = caret;
      el.selectionEnd = caret;
    }
    const start = el.getBoundingClientRect().height;
    el.style.transition = 'none';
    el.style.overflowY = 'hidden';
    el.style.height = 'auto';
    const border = el.offsetHeight - el.clientHeight;
    const next = el.scrollHeight + border;
    const max = Number.parseFloat(getComputedStyle(el).maxHeight);
    const capped = Number.isFinite(max) && next > max;
    const target = capped ? max : next;
    el.style.height = `${start}px`;
    void el.offsetHeight;
    el.style.transition = '';
    if (Math.abs(start - target) < 1) {
      el.style.height = `${target}px`;
      el.style.overflowY = capped ? 'auto' : 'hidden';
      return;
    }
    el.style.height = `${target}px`;
    const finish = (event: TransitionEvent) => {
      if (event.propertyName !== 'height') return;
      el.style.overflowY = capped ? 'auto' : 'hidden';
    };
    el.addEventListener('transitionend', finish);
    return () => el.removeEventListener('transitionend', finish);
  }, [input]);

  useEffect(() => {
    let cancelled = false;
    void fetch(EVAL_CASES_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`评测列表 ${response.status}`);
        return response.json() as Promise<{ cases?: EvalPrompt[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        const cases = Array.isArray(data.cases) ? data.cases : [];
        setEvalPrompts(
          cases.filter(
            (item) =>
              item &&
              typeof item.id === 'string' &&
              typeof item.prompt === 'string' &&
              item.prompt.trim().length > 0,
          ),
        );
      })
      .catch(() => {
        if (!cancelled) setEvalPrompts([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    },
    [],
  );

  const applyEvalPrompt = (item: EvalPrompt) => {
    setChatOnly(false);
    setScenarioId('agent');
    setPendingImage(null);
    setActiveEvalId(item.id);
    setInput(item.prompt);
    composerRef.current?.focus();
  };

  const appendMessage = useCallback(
    (role: ChatRole, content: string, extras?: { imageUrl?: string }) => {
      const id = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setMessages((prev) => [
        ...prev,
        { id, role, content, imageUrl: extras?.imageUrl },
      ]);
      return id;
    },
    [],
  );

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
    async (
      userText: string,
      opts?: { imageUrl?: string; statusMessageId?: string },
    ) => {
      const statusId = opts?.statusMessageId;
      const setStatus = (
        status: ChatStreamStatus,
        patch?: Partial<ChatMessage>,
      ) => {
        if (!statusId) return;
        patchMessage(statusId, {
          status,
          streaming: status !== 'done' && status !== 'error',
          ...patch,
        });
      };

      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setIsStreaming(true);
      setStatus('model_returning', {
        content: '等待模型返回 A2UI 协议…',
        a2uiCount: 0,
      });

      try {
        const res = await fetch(AGENT_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          body: JSON.stringify(buildAgentBody(userText, opts)),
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
        let a2uiCount = 0;
        let phase: ChatStreamStatus = 'model_returning';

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

            if (event.type === 'RUN_ERROR') {
              const errMsg =
                typeof (event as { message?: unknown }).message === 'string'
                  ? (event as { message: string }).message
                  : 'Agent RUN_ERROR';
              throw new Error(errMsg);
            }

            if (event.type === 'CUSTOM' && event.name === 'a2ui' && event.value) {
              if (phase !== 'rendering') {
                phase = 'rendering';
              }
              a2uiCount += 1;
              stream.push(`${JSON.stringify(event.value)}\n`);
              setStatus('rendering', {
                content: `协议渲染中… 已接收 ${a2uiCount} 条 A2UI 消息`,
                a2uiCount,
              });
              await new Promise<void>((resolve) => {
                requestAnimationFrame(() => resolve());
              });
            } else if (event.type === 'RUN_STARTED' || phase === 'model_returning') {
              setStatus('model_returning', {
                content: '模型返回中…',
              });
            }
          }
        }

        setStatus('rendering', {
          content: '协议渲染中… 正在完成解析',
          a2uiCount,
        });
        stream.flush();
        const jsonl = a2uiJsonlFromEvents(events);
        setLastJsonl(jsonl);
        const summary = summarizeAgentRun(events, jsonl);
        setStatus('done', {
          content: `完成：已渲染 ${summary.a2uiMessageCount} 条 A2UI 消息`,
          a2uiCount: summary.a2uiMessageCount,
          streaming: false,
        });
        return { events, jsonl, summary };
      } catch (err) {
        if (statusId) {
          const errText = err instanceof Error ? err.message : String(err);
          setStatus('error', {
            content: errText,
            streaming: false,
          });
        }
        throw err;
      } finally {
        setIsStreaming(false);
      }
    },
    [createStream, patchMessage],
  );

  const handlePickImage = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        message.error('请选择图片文件');
        return;
      }
      if (file.size > 4 * 1024 * 1024) {
        message.error('图片请小于 4MB');
        return;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        setPendingImage(dataUrl);
      } catch (err) {
        message.error(err instanceof Error ? err.message : String(err));
      }
    },
    [],
  );

  const handleSend = useCallback(async () => {
    const text = input.trim();
    const imageUrl = pendingImage ?? undefined;
    if (isStreaming) return;
    if (!text && !(isAgentScenario && imageUrl)) return;

    setInput('');
    setPendingImage(null);
    appendMessage('user', text || '[参考图片]', { imageUrl });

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

      const statusMessageId = appendMessage('agent', '模型返回中…');
      patchMessage(statusMessageId, {
        status: 'model_returning',
        streaming: true,
        a2uiCount: 0,
      });
      await runAgentSse(text, { imageUrl, statusMessageId });
    } catch (err) {
      setIsStreaming(false);
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const errText = err instanceof Error ? err.message : String(err);
      if (!chatOnly && !isAgentScenario) {
        appendMessage('agent', `Agent 失败: ${errText}`);
      }
      message.error(errText);
    }
  }, [
    appendMessage,
    chatOnly,
    input,
    isAgentScenario,
    isStreaming,
    patchMessage,
    pendingImage,
    runAgentSse,
    runModelChat,
    scenarioId,
    streamLocalJsonl,
  ]);

  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter') return;
    if (event.altKey) {
      event.preventDefault();
      const el = event.currentTarget;
      const start = el.selectionStart ?? input.length;
      const end = el.selectionEnd ?? start;
      composerCaretRef.current = start + 1;
      setInput(`${input.slice(0, start)}\n${input.slice(end)}`);
      return;
    }
    if (event.shiftKey) return;
    event.preventDefault();
    void handleSend();
  };

  return (
    <div className="playground">
      <aside className="chat-pane">
        <div className="chat-header">
          <h1>Agent 对话</h1>
          <p>
            选 A2UI Agent 后，<code>/agent</code> 会套用 A2UI 提示词生成协议并在右侧渲染。
            「仅模型对话」走 <code>/chat</code>，不产出 A2UI。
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
            onChange={(value) => {
              setScenarioId(value);
              if (value !== 'agent') setPendingImage(null);
            }}
            options={Object.entries(SCENARIOS).map(([value, item]) => ({
              value,
              label: scenarioModeLabel(item),
            }))}
          />
        </div>

        {evalPrompts.length > 0 ? (
          <div className="eval-prompts">
            <div className="eval-prompts-title">评测提示词</div>
            <ul>
              {evalPrompts.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={item.id === activeEvalId ? 'active' : undefined}
                    title={item.prompt}
                    onClick={() => applyEvalPrompt(item)}
                  >
                    <span className="eval-prompt-id">{item.id}</span>
                    <span className="eval-prompt-text">{item.prompt}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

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
                  {msg.role === 'agent' && msg.status ? (
                    <div className={`bubble-status ${msg.status}`}>
                      {CHAT_STATUS_LABEL[msg.status]}
                      {msg.status === 'rendering' && msg.a2uiCount
                        ? ` · ${msg.a2uiCount}`
                        : null}
                    </div>
                  ) : null}
                  {msg.imageUrl ? (
                    <img
                      className="bubble-image"
                      src={msg.imageUrl}
                      alt="参考图"
                    />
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
          {isAgentScenario && pendingImage ? (
            <div className="composer-image-preview">
              <img src={pendingImage} alt="待发送参考图" />
              <Button size="small" onClick={() => setPendingImage(null)}>
                移除图片
              </Button>
            </div>
          ) : null}
          <textarea
            ref={composerRef}
            value={input}
            rows={3}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onComposerKeyDown}
            placeholder={
              isAgentScenario
                ? '描述想生成的界面…可附图（Enter 发送，Alt+Enter 换行）'
                : '输入消息…（Enter 发送，Alt+Enter 换行）'
            }
            disabled={isStreaming}
          />
          <div className="composer-actions">
            {isAgentScenario ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    void handlePickImage(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
                <Button
                  disabled={isStreaming}
                  onClick={() => fileInputRef.current?.click()}
                >
                  上传图片
                </Button>
              </>
            ) : null}
            <Button
              type="primary"
              loading={isStreaming}
              onClick={() => void handleSend()}
              disabled={!input.trim() && !(isAgentScenario && pendingImage)}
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
              <Button onClick={() => copyStore(state)}>复制 store</Button>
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
              latestAgentStatus === 'error'
                ? 'error'
                : latestAgentStatus === 'done'
                  ? 'success'
                  : isStreaming ||
                      latestAgentStatus === 'model_returning' ||
                      latestAgentStatus === 'rendering'
                    ? 'processing'
                    : chatOnly
                      ? 'blue'
                      : trees.some((t) => t.rootVnode)
                        ? 'success'
                        : 'default'
            }
          >
            {latestAgentStatus === 'model_returning'
              ? '模型返回中…'
              : latestAgentStatus === 'rendering'
                ? '协议渲染中…'
                : latestAgentStatus === 'done'
                  ? '完成'
                  : latestAgentStatus === 'error'
                    ? '失败'
                    : isStreaming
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
          ) : (
            <>
              {trees.some((tree) => tree.rootVnode) ? (
                <A2UIView trees={trees} />
              ) : (
                <div className="preview-empty">预览区：发送对话后在这里渲染 A2UI</div>
              )}
              {isAgentScenario &&
              (latestAgentStatus === 'model_returning' ||
                latestAgentStatus === 'rendering') ? (
                <div className="preview-loading" role="status">
                  <Spin size="large" />
                  <span>
                    {latestAgentStatus === 'model_returning'
                      ? '模型返回中…'
                      : '协议渲染中…'}
                  </span>
                </div>
              ) : null}
            </>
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

function copyStore(state: unknown) {
  let text = '';
  try {
    text = JSON.stringify(state, serializeState, 2);
  } catch {
    message.error('复制失败');
    return;
  }
  if (copyText(text)) {
    message.success('已复制 store');
    return;
  }
  const writeText = navigator.clipboard?.writeText?.bind(navigator.clipboard);
  if (!writeText) {
    message.error('复制失败');
    return;
  }
  void writeText(text).then(
    () => message.success('已复制 store'),
    () => message.error('复制失败'),
  );
}

function copyText(text: string) {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '-9999px';
  document.body.appendChild(area);
  area.focus();
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(area);
  return ok;
}

function serializeState(key: string, value: unknown): unknown {
  if (key === '_vnode') return value === null ? null : '[ReactElement]';
  if (key === 'renderMap') return '[renderMap]';
  return value;
}
