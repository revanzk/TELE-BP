interface Env {
  AI_API_KEY?: string;
  AI_BASE_URL?: string;
  AI_MODEL?: string;
}

interface ChatRequestBody {
  message?: string;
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
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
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

  const apiKey = (context.env.AI_API_KEY ?? '').trim();
  const baseUrl = (context.env.AI_BASE_URL?.trim() || 'https://tokenharbor.ai/v1').replace(/\/+$/, '');
  const model = context.env.AI_MODEL?.trim() || 'deepseek-v4.1-flash:free';

  let fallbackReason = !apiKey
    ? 'AI_API_KEY belum terpasang di Cloudflare Pages (Settings → Variables and Secrets → lalu Retry deployment).'
    : '';

  if (apiKey) {
    try {
      const contextSummary = JSON.stringify({
        latestMeasurement: body.latestMeasurement ?? null,
        sessionContext: body.sessionContext ?? null,
        recentHistory: body.recentHistory ?? [],
      });

      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          max_tokens: 600,
          temperature: 0.4,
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
        const data = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const replyText = data.choices?.[0]?.message?.content?.trim();
        if (replyText) {
          return buildSseResponse(
            { safetyFlag: 'none', mode: 'openai-compatible', model },
            replyText,
          );
        }
        fallbackReason = 'Respons AI kosong.';
      } else {
        fallbackReason = `TokenHarbor merespons HTTP ${resp.status}.`;
      }
    } catch {
      fallbackReason = 'Gagal menghubungi endpoint AI.';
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
