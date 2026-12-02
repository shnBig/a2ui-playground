import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import Koa from 'koa';
import cors from '@koa/cors';
import Router from '@koa/router';
import bodyParser from 'koa-bodyparser';
import { a2uiAgent } from './agent/a2uiAgent.js';
import { createAgentHandler } from './routes/agent.js';
import { chatHandler } from './routes/chat.js';
import { evalCasesHandler } from './routes/evalCases.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(__dirname, '../.env') });

const PORT = Number(process.env.PORT ?? 3100);

const app = new Koa();
const router = new Router();

app.use(
  cors({
    origin: (ctx) => ctx.get('Origin') || '*',
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Accept'],
  }),
);
// 附图 base64 可能较大
app.use(
  bodyParser({
    jsonLimit: '12mb',
    formLimit: '12mb',
  }),
);

router.get('/health', (ctx) => {
  ctx.body = {
    ok: true,
    service: '@a2ui/playground-server',
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    model: process.env.OPENAI_MODEL ?? null,
    visionModel:
      process.env.OPENAI_VISION_MODEL?.trim() ||
      process.env.OPENAI_MODEL ||
      null,
    agent: 'a2ui',
  };
});

router.post('/agent', createAgentHandler(a2uiAgent));
router.post('/chat', chatHandler);
router.get('/eval/cases', evalCasesHandler);

app.use(router.routes());
app.use(router.allowedMethods());

app.listen(PORT, () => {
  console.log(`@a2ui/playground-server listening on http://localhost:${PORT}`);
  console.log(`  POST /agent           (A2UI Agent：A2UI 提示词 → JSONL SSE)`);
  console.log(`  POST /agent?sse=false (一次性 JSON { events })`);
  console.log(`  POST /chat            (纯模型对话，OpenAI 兼容)`);
  console.log(`  GET  /eval/cases      (评测提示词列表)`);
  console.log(`  GET  /health`);
});
