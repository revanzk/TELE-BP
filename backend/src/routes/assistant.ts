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

interface AiProviderCandidate {
  profile: 'flash' | 'thinking';
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
}

function extractOpenAiDeltaText(rawJson: string): string | null {
  try {
    const parsed = JSON.parse(rawJson) as {
      choices?: Array<{
        delta?: { content?: unknown };
        text?: unknown;
      }>;
    };
    const choice = parsed.choices?.[0];
    if (typeof choice?.delta?.content === 'string' && choice.delta.content.length > 0) {
      return choice.delta.content;
    }
    if (typeof choice?.text === 'string' && choice.text.length > 0) {
      return choice.text;
    }
    return null;
  } catch {
    return null;
  }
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

  c.header('X-Accel-Buffering', 'no');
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

    const flashConfig: AiProviderCandidate = {
      profile: 'flash',
      apiKey: (process.env.AI_API_KEY ?? '').trim(),
      baseUrl: (process.env.AI_BASE_URL?.trim() || 'https://tokenharbor.ai/v1').replace(/\/+$/, ''),
      model: process.env.AI_MODEL?.trim() || 'deepseek-v4.1-flash:free',
      maxTokens: 600,
    };

    const thinkingConfig: AiProviderCandidate = {
      profile: 'thinking',
      apiKey: (process.env.AI_THINKING_API_KEY ?? '').trim(),
      baseUrl: (
        process.env.AI_THINKING_BASE_URL?.trim() || 'https://api.apinex.bond/v1'
      ).replace(/\/+$/, ''),
      model: process.env.AI_THINKING_MODEL?.trim() || 'free/glm-5.3',
      maxTokens: 1400,
    };

    const requestedMode = reqData.modelMode ?? 'flash';
    const orderedProviders = (
      requestedMode === 'thinking'
        ? [thinkingConfig, flashConfig]
        : [flashConfig, thinkingConfig]
    ).filter((p) => p.apiKey.length > 0);

    // Primary: OpenAI-compatible endpoints (Flash / Thinking) with automatic failover
    for (let idx = 0; idx < orderedProviders.length; idx++) {
      const provider = orderedProviders[idx];
      const fallbackUsed = idx > 0;
      try {
        const resp = await fetch(`${provider.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
            Authorization: `Bearer ${provider.apiKey}`,
          },
          body: JSON.stringify({
            model: provider.model,
            max_tokens: provider.maxTokens,
            temperature: 0.4,
            stream: true,
            messages: [
              { role: 'system', content: INDONESIAN_SYSTEM_PROMPT },
              { role: 'user', content: userPrompt },
            ],
          }),
        });

        if (resp.ok) {
          const contentType = (resp.headers.get('content-type') ?? '').toLowerCase();

          if (resp.body && !contentType.includes('application/json')) {
            const reader = resp.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let metaSent = false;
            let emittedAnyText = false;
            let doneSeen = false;

            try {
              while (!doneSeen) {
                if (stream.aborted) {
                  await reader.cancel().catch(() => {});
                  return;
                }

                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop() ?? '';

                for (const line of lines) {
                  const trimmed = line.trim();
                  if (!trimmed.startsWith('data:')) continue;
                  const dataStr = trimmed.slice(5).trim();
                  if (!dataStr) continue;
                  if (dataStr === '[DONE]') {
                    doneSeen = true;
                    break;
                  }
                  const deltaText = extractOpenAiDeltaText(dataStr);
                  if (deltaText) {
                    if (!metaSent) {
                      await stream.writeSSE({
                        event: 'meta',
                        data: JSON.stringify({
                          safetyFlag: 'none',
                          mode: 'openai-compatible',
                          model: provider.model,
                          profile: provider.profile,
                          fallbackUsed,
                          streamed: true,
                        }),
                      });
                      metaSent = true;
                    }
                    await stream.writeSSE({
                      event: 'delta',
                      data: JSON.stringify({ text: deltaText }),
                    });
                    emittedAnyText = true;
                  }
                }
              }

              if (!doneSeen) {
                const tail = buffer + decoder.decode();
                for (const line of tail.split(/\r?\n/)) {
                  const trimmed = line.trim();
                  if (!trimmed.startsWith('data:')) continue;
                  const dataStr = trimmed.slice(5).trim();
                  if (!dataStr || dataStr === '[DONE]') continue;
                  const deltaText = extractOpenAiDeltaText(dataStr);
                  if (deltaText) {
                    if (!metaSent) {
                      await stream.writeSSE({
                        event: 'meta',
                        data: JSON.stringify({
                          safetyFlag: 'none',
                          mode: 'openai-compatible',
                          model: provider.model,
                          profile: provider.profile,
                          fallbackUsed,
                          streamed: true,
                        }),
                      });
                      metaSent = true;
                    }
                    await stream.writeSSE({
                      event: 'delta',
                      data: JSON.stringify({ text: deltaText }),
                    });
                    emittedAnyText = true;
                  }
                }
              }

              if (emittedAnyText) {
                await stream.writeSSE({ event: 'done', data: '{}' });
                return;
              }
            } finally {
              void reader.cancel().catch(() => {});
            }
          } else {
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
                  model: provider.model,
                  profile: provider.profile,
                  fallbackUsed,
                  streamed: false,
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
        }
      } catch {
        // Try next provider / fallback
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
