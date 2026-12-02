import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Context } from 'koa';

const casesPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../eval/cases.json',
);

export type EvalPrompt = {
  id: string;
  prompt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 只返回评测提示词，供前端列表填入输入框。 */
export function loadEvalPrompts(): EvalPrompt[] {
  const raw = JSON.parse(readFileSync(casesPath, 'utf8')) as unknown;
  if (!isRecord(raw) || !Array.isArray(raw.cases)) return [];
  const prompts: EvalPrompt[] = [];
  for (const item of raw.cases) {
    if (!isRecord(item) || typeof item.prompt !== 'string') continue;
    const prompt = item.prompt.trim();
    if (!prompt) continue;
    prompts.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : String(prompts.length + 1),
      prompt,
    });
  }
  return prompts;
}

export function evalCasesHandler(ctx: Context) {
  try {
    ctx.body = { cases: loadEvalPrompts() };
  } catch (err) {
    ctx.status = 500;
    ctx.body = { error: err instanceof Error ? err.message : String(err) };
  }
}
