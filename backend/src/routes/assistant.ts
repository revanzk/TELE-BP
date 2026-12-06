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

    const contextSummary = JSON.stringify({
      latestMeasurement: reqData.latestMeasurement ?? null,
      sessionContext: reqData.sessionContext ?? null,
      recentHistory: reqData.recentHistory,
    });
    const userPrompt = `Konteks pengukuran & sesi (JSON):\n${contextSummary}\n\nPertanyaan pengguna:\n${reqData.message}`;

    const aiApiKey = (process.env.AI_API_KEY ?? '').trim();
    const aiBaseUrl = (process.env.AI_BASE_URL?.trim() || 'https://tokenharbor.ai/v1').replace(/\/+$/, '');
    const aiModel = process.env.AI_MODEL?.trim() || 'deepseek-v4.1-flash:free';

    // Primary: OpenAI-compatible TokenHarbor / DeepSeek endpoint
    if (aiApiKey) {
      try {
        const resp = await fetch(`${aiBaseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${aiApiKey}`,
          },
          body: JSON.stringify({
            model: aiModel,
            max_tokens: 600,
            temperature: 0.4,
            messages: [
              { role: 'system', content: INDONESIAN_SYSTEM_PROMPT },
              { role: 'user', content: userPrompt },
            ],
          }),
        });

        if (resp.ok) {
          const data = (await resp.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const replyText = data.choices?.[0]?.message?.content?.trim();
          if (replyText) {
            await stream.writeSSE({
              event: 'meta',
              data: JSON.stringify({
                safetyFlag: 'none',
                mode: 'openai-compatible',
                model: aiModel,
              }),
            });
            await stream.writeSSE({
              event: 'delta',
              data: JSON.stringify({ text: replyText }),
            });
            await stream.writeSSE({ event: 'done', data: '{}' });
            return;
          }
        }
      } catch {
        // Fall through to Anthropic / local fallback
      }
    }

    // Secondary: Anthropic Claude if configured
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (anthropicKey) {
      try {
        const anthropic = new Anthropic({ apiKey: anthropicKey });
        const responseStream = anthropic.messages.stream({
          model: process.env.CLAUDE_MODEL ?? 'claude-3-5-sonnet-latest',
          max_tokens: 512,
          system: INDONESIAN_SYSTEM_PROMPT,
          messages: [{ role: 'user', content: userPrompt }],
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
        return;
      } catch {
        // Fall through to local safe fallback
      }
    }

    const fallback = buildLocalSafeFallbackReply(reqData);
    await stream.writeSSE({
      event: 'meta',
      data: JSON.stringify({ safetyFlag: 'none', mode: 'local-safe-fallback' }),
    });
    await stream.writeSSE({
      event: 'delta',
      data: JSON.stringify({ text: fallback }),
    });
    await stream.writeSSE({ event: 'done', data: '{}' });
  });
});
