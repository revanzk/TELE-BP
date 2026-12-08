interface Env {
  AI_API_KEY?: string;
  AI_BASE_URL?: string;
  AI_MODEL?: string;
  AI_THINKING_API_KEY?: string;
  AI_THINKING_BASE_URL?: string;
  AI_THINKING_MODEL?: string;
}

interface AiProviderCandidate {
  profile: 'flash' | 'thinking';
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
}

interface ChatRequestBody {
  message?: string;
  modelMode?: 'flash' | 'thinking';
  sessionContext?: {
    sessionId?: string;
    peakPressure?: number;
    durationMs?: number;
    limitReached?: boolean;
    isCalibrated?: boolean;
    signalQuality?: 'good' | 'degraded' | 'invalid';
  } | null;
  latestMeasurement?: {
    systolic_mmHg: number;
    diastolic_mmHg: number;
    heart_rate_bpm: number;
    map_mmHg: number;
    deflation_rate_mmHg_s?: number;
    muscle_contraction?: boolean;
    fast_deflation?: boolean;
    status: string;
  } | null;
  recentHistory?: Array<{
    startedAt: number;
    peakPressure: number;
    signalQuality: string;
  }>;
}

const RED_FLAG_PATTERNS: RegExp[] = [
  /nyeri\s+(di\s+)?dada/i,
  /sakit\s+(di\s+)?dada/i,
  /dada\s+(saya\s+|kiri\s+|kanan\s+)?(terasa\s+)?(nyeri|sakit|sesak|tertekan|berat)/i,
  /sesak\s+napas/i,
  /sulit\s+bernapas/i,
  /lemah\s+(satu\s+sisi|sebelah)/i,
  /mati\s+rasa\s+(sebelah|wajah|lengan)/i,
  /bicara\s+pelo/i,
  /pingsan/i,
  /tidak\s+sadarkan\s+diri/i,
  /sakit\s+kepala\s+(hebat|sangat\s+parah|mendadak)/i,
  /chest\s+pain/i,
  /shortness\s+of\s+breath/i,
];

const INDONESIAN_SYSTEM_PROMPT = `Anda adalah Asisten Kesehatan Edukatif Tele-BP berbahasa Indonesia.
Aturan keselamatan WAJIB (tidak boleh dilanggar):
1. Jangan pernah mendiagnosis penyakit (seperti hipertensi/hipotensi), jangan meresepkan obat, jangan menyarankan perubahan dosis obat, dan jangan menyatakan kondisi pengguna "aman" atau "tidak aman" secara pasti.
2. Selalu ingatkan secara ringkas bahwa Tele-BP adalah prototipe edukasi/penelitian dan angkanya belum terkalibrasi klinis sepenuhnya.
3. Fokus pada penjelasan bahasa awam tentang hasil tekanan darah (SBP/DBP/MAP/HR), kurva tekanan manset, teknik pengukuran yang benar (posisi duduk, manset sejajar jantung, memompa hingga batas lalu menurunkan perlahan), dan anjurkan konsultasi tenaga kesehatan bila ada kekhawatiran.
4. Jika pengguna menyebut gejala darurat (nyeri dada, sesak napas, lemah satu sisi, pingsan, sakit kepala hebat mendadak), segera arahkan ke IGD/119.`;

const SSE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
};

function buildSseResponse(
  meta: Record<string, unknown>,
  text: string,
): Response {
  const payload =
    `event: meta\ndata: ${JSON.stringify(meta)}\n\n` +
    `event: delta\ndata: ${JSON.stringify({ text })}\n\n` +
    `event: done\ndata: {}\n\n`;

  return new Response(payload, {
    status: 200,
    headers: SSE_HEADERS,
  });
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

function buildFallbackText(req: ChatRequestBody): string {
  const meas = req.latestMeasurement;
  const ctx = req.sessionContext;
  if (meas) {
    return `Hasil pengukuran ESP32 terakhir mencatat tekanan darah ${Math.round(meas.systolic_mmHg)}/${Math.round(meas.diastolic_mmHg)} mmHg dengan detak jantung ${Math.round(meas.heart_rate_bpm)} BPM (MAP ${Math.round(meas.map_mmHg)} mmHg, status ${meas.status}). Catatan: Tele-BP adalah prototipe edukasi/penelitian, bukan alat diagnosis medis. Konsultasikan dengan tenaga kesehatan untuk evaluasi klinis.`;
  }
  if (ctx && typeof ctx.peakPressure === 'number' && typeof ctx.durationMs === 'number') {
    return `Sesi terakhir mencatat puncak tekanan manset ${ctx.peakPressure.toFixed(1)} selama ${(ctx.durationMs / 1000).toFixed(1)} detik. Tele-BP adalah prototipe edukasi dan belum terkalibrasi klinis.`;
  }
  return 'Belum ada hasil pengukuran tersimpan. Silakan lakukan pengecekan tekanan darah terlebih dahulu atau tanyakan cara pemasangan manset yang benar.';
}

export const onRequestPost = async (context: {
  request: Request;
  env: Env;
}): Promise<Response> => {
  let body: ChatRequestBody;
  try {
    body = (await context.request.json()) as ChatRequestBody;
  } catch {
    return new Response(JSON.stringify({ error: 'Body JSON tidak valid' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) {
    return new Response(JSON.stringify({ error: 'Pesan tidak boleh kosong' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (RED_FLAG_PATTERNS.some((re) => re.test(message))) {
    return buildSseResponse(
      { safetyFlag: 'emergency_escalation' },
      'Peringatan Darurat: Gejala berat seperti nyeri dada, sesak napas, lemah satu sisi tubuh, pingsan, atau sakit kepala hebat mendadak memerlukan penanganan medis segera. Segera hubungi layanan gawat darurat (119) atau pergi ke IGD terdekat. Tele-BP adalah prototipe edukasi dan tidak dapat mendiagnosis kondisi darurat.',
    );
  }

  const asksInterpretation = /(arti|hasil|tekanan|aman|bahaya|tinggi|rendah|analisis|baca)/i.test(
    message,
  );
  if (
    body.sessionContext &&
    body.sessionContext.signalQuality &&
    body.sessionContext.signalQuality !== 'good' &&
    asksInterpretation
  ) {
    return buildSseResponse(
      { safetyFlag: 'invalid_signal_refusal' },
      'Kualitas sinyal pada sesi terakhir tercatat terganggu atau tidak valid. Demi keamanan, saya tidak dapat menafsirkan angkanya — silakan ulangi pengukuran dengan manset terpasang benar.',
    );
  }

  const flashConfig: AiProviderCandidate = {
    profile: 'flash',
    apiKey: (context.env.AI_API_KEY ?? '').trim(),
    baseUrl: (context.env.AI_BASE_URL?.trim() || 'https://tokenharbor.ai/v1').replace(/\/+$/, ''),
    model: context.env.AI_MODEL?.trim() || 'deepseek-v4.1-flash:free',
    maxTokens: 600,
  };

  const thinkingConfig: AiProviderCandidate = {
    profile: 'thinking',
    apiKey: (context.env.AI_THINKING_API_KEY ?? '').trim(),
    baseUrl: (
      context.env.AI_THINKING_BASE_URL?.trim() || 'https://api.apinex.bond/v1'
    ).replace(/\/+$/, ''),
    model: context.env.AI_THINKING_MODEL?.trim() || 'free/glm-5.3',
    maxTokens: 1400,
  };

  const requestedMode = body.modelMode === 'thinking' ? 'thinking' : 'flash';
  const orderedProviders = (
    requestedMode === 'thinking'
      ? [thinkingConfig, flashConfig]
      : [flashConfig, thinkingConfig]
  ).filter((p) => p.apiKey.length > 0);

  let fallbackReason =
    orderedProviders.length === 0
      ? 'AI_API_KEY atau AI_THINKING_API_KEY belum terpasang di Cloudflare Pages (Settings → Variables and Secrets → lalu Retry deployment).'
      : '';

  const contextSummary = JSON.stringify({
    latestMeasurement: body.latestMeasurement ?? null,
    sessionContext: body.sessionContext ?? null,
    recentHistory: body.recentHistory ?? [],
  });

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
            {
              role: 'user',
              content: `Konteks pengukuran & sesi (JSON):\n${contextSummary}\n\nPertanyaan pengguna:\n${message}`,
            },
          ],
        }),
      });

      if (resp.ok) {
        const contentType = (resp.headers.get('content-type') ?? '').toLowerCase();

        if (resp.body && !contentType.includes('application/json')) {
          const reader = resp.body.getReader();
          const encoder = new TextEncoder();
          const decoder = new TextDecoder();

          const readable = new ReadableStream<Uint8Array>({
            async start(controller) {
              const enqueueSse = (event: string, data: unknown) => {
                controller.enqueue(
                  encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
                );
              };

              let emittedAnyText = false;
              let readerDone = false;

              try {
                enqueueSse('meta', {
                  safetyFlag: 'none',
                  mode: 'openai-compatible',
                  model: provider.model,
                  profile: provider.profile,
                  fallbackUsed,
                  streamed: true,
                });

                let buffer = '';
                let doneSeen = false;

                while (!doneSeen) {
                  const { done, value } = await reader.read();
                  if (done) {
                    readerDone = true;
                    break;
                  }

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
                      emittedAnyText = true;
                      enqueueSse('delta', { text: deltaText });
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
                      emittedAnyText = true;
                      enqueueSse('delta', { text: deltaText });
                    }
                  }
                }

                if (!emittedAnyText) {
                  const fallbackText = `${buildFallbackText(body)}\n\n[Info sistem: Respons AI kosong.]`;
                  enqueueSse('delta', { text: fallbackText });
                }

                enqueueSse('done', {});
              } catch {
                if (!emittedAnyText) {
                  const fallbackText = `${buildFallbackText(body)}\n\n[Info sistem: Stream AI terputus.]`;
                  enqueueSse('delta', { text: fallbackText });
                }
                try {
                  enqueueSse('done', {});
                } catch {
                  // Controller already closed
                }
              } finally {
                if (!readerDone) {
                  void reader.cancel().catch(() => {});
                }
                try {
                  controller.close();
                } catch {
                  // Already closed
                }
              }
            },
            cancel() {
              void reader.cancel().catch(() => {});
            },
          });

          return new Response(readable, {
            status: 200,
            headers: SSE_HEADERS,
          });
        }

        const data = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const replyText = data.choices?.[0]?.message?.content?.trim();
        if (replyText) {
          return buildSseResponse(
            {
              safetyFlag: 'none',
              mode: 'openai-compatible',
              model: provider.model,
              profile: provider.profile,
              fallbackUsed,
              streamed: false,
            },
            replyText,
          );
        }
        fallbackReason = `Respons ${provider.model} kosong.`;
      } else {
        fallbackReason = `${provider.model} merespons HTTP ${resp.status}.`;
      }
    } catch {
      fallbackReason = `Gagal menghubungi ${provider.model}.`;
    }
  }

  const baseFallback = buildFallbackText(body);
  const fullFallback = fallbackReason
    ? `${baseFallback}\n\n[Info sistem: ${fallbackReason}]`
    : baseFallback;

  return buildSseResponse(
    { safetyFlag: 'none', mode: 'local-safe-fallback', reason: fallbackReason },
    fullFallback,
  );
};
