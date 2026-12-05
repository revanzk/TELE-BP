import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import Anthropic from '@anthropic-ai/sdk';
import {
  AssistantChatRequestSchema,
  INDONESIAN_SYSTEM_PROMPT,
  buildLocalSafeFallbackReply,
  evaluateGuardrails,
} from '../guardrails/safety.js';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const rateBucket = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const entry = rateBucket.get(clientKey);
  if (!entry || now > entry.resetAt) {
    rateBucket.set(clientKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_MAX_REQUESTS) return false;
  entry.count += 1;
  return true;
}

export const assistantRoutes = new Hono();

assistantRoutes.post('/chat', async (c) => {
  const clientIp = c.req.header('x-forwarded-for') ?? 'local-client';
  if (!checkRateLimit(clientIp)) {
    return c.json(
      { error: 'Terlalu banyak permintaan. Coba kembali dalam 1 menit.' },
      429,
    );
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Body JSON tidak valid' }, 400);
  }

  const parsed = AssistantChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Permintaan tidak sesuai skema', issues: parsed.error.issues }, 400);
  }

  const reqData = parsed.data;
  const guardrail = evaluateGuardrails(reqData);

  return streamSSE(c, async (stream) => {
    if (guardrail.blocked && guardrail.cannedResponse) {
      await stream.writeSSE({
        event: 'meta',
        data: JSON.stringify({ safetyFlag: guardrail.safetyFlag }),
      });
      await stream.writeSSE({
        event: 'delta',
        data: JSON.stringify({ text: guardrail.cannedResponse }),
      });
      await stream.writeSSE({ event: 'done', data: '{}' });
      return;
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      const localReply = buildLocalSafeFallbackReply(reqData);
      await stream.writeSSE({
        event: 'meta',
        data: JSON.stringify({ safetyFlag: 'none', mode: 'local-safe-fallback' }),
      });
      await stream.writeSSE({
        event: 'delta',
        data: JSON.stringify({ text: localReply }),
      });
      await stream.writeSSE({ event: 'done', data: '{}' });
      return;
    }

    try {
      const anthropic = new Anthropic({ apiKey });
      const contextSummary = JSON.stringify({
        sessionContext: reqData.sessionContext ?? null,
        recentHistory: reqData.recentHistory,
      });

      const responseStream = anthropic.messages.stream({
        model: process.env.CLAUDE_MODEL ?? 'claude-3-5-sonnet-latest',
        max_tokens: 512,
        system: INDONESIAN_SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: `Konteks sesi (JSON):\n${contextSummary}\n\nPertanyaan pengguna:\n${reqData.message}`,
          },
        ],
      });

      await stream.writeSSE({
        event: 'meta',
        data: JSON.stringify({ safetyFlag: 'none', mode: 'claude-api' }),
      });

      for await (const event of responseStream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          await stream.writeSSE({
            event: 'delta',
            data: JSON.stringify({ text: event.delta.text }),
          });
        }
      }
      await stream.writeSSE({ event: 'done', data: '{}' });
    } catch {
      const fallback = buildLocalSafeFallbackReply(reqData);
      await stream.writeSSE({
        event: 'delta',
        data: JSON.stringify({ text: fallback }),
      });
      await stream.writeSSE({ event: 'done', data: '{}' });
    }
  });
});
