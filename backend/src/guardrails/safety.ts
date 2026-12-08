import { z } from 'zod';

export const SessionContextSchema = z
  .object({
    sessionId: z.string().min(1),
    peakPressure: z.number().finite(),
    durationMs: z.number().nonnegative(),
    limitReached: z.boolean(),
    isCalibrated: z.boolean(),
    signalQuality: z.enum(['good', 'degraded', 'invalid']),
  })
  .nullable()
  .optional();

export const LatestMeasurementSchema = z
  .object({
    systolic_mmHg: z.number().finite(),
    diastolic_mmHg: z.number().finite(),
    heart_rate_bpm: z.number().finite(),
    map_mmHg: z.number().finite(),
    deflation_rate_mmHg_s: z.number().finite().optional(),
    muscle_contraction: z.boolean().optional(),
    fast_deflation: z.boolean().optional(),
    status: z.string().min(1),
  })
  .nullable()
  .optional();

export const AssistantChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  modelMode: z.enum(['flash', 'thinking']).optional(),
  sessionContext: SessionContextSchema,
  latestMeasurement: LatestMeasurementSchema,
  recentHistory: z
    .array(
      z.object({
        startedAt: z.number().finite(),
        peakPressure: z.number().finite(),
        signalQuality: z.enum(['good', 'degraded', 'invalid']),
      }),
    )
    .max(10)
    .optional()
    .default([]),
  consentToLog: z.boolean().optional().default(false),
});

export type AssistantChatRequest = z.infer<typeof AssistantChatRequestSchema>;
export type SafetyFlag = 'none' | 'emergency_escalation' | 'invalid_signal_refusal';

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

export function detectEmergencySymptoms(message: string): boolean {
  return RED_FLAG_PATTERNS.some((pattern) => pattern.test(message));
}

export interface GuardrailDecision {
  blocked: boolean;
  safetyFlag: SafetyFlag;
  cannedResponse?: string;
}

/**
 * Evaluates mandatory safety guardrails defined in contracts/ai-assistant-api.md
 * BEFORE invoking any LLM.
 */
export function evaluateGuardrails(req: AssistantChatRequest): GuardrailDecision {
  if (detectEmergencySymptoms(req.message)) {
    return {
      blocked: true,
      safetyFlag: 'emergency_escalation',
      cannedResponse:
        'Peringatan Darurat: Gejala berat seperti nyeri dada, sesak napas, lemah satu sisi tubuh, pingsan, atau sakit kepala hebat mendadak memerlukan penanganan medis segera. Segera hubungi layanan gawat darurat (119) atau pergi ke IGD terdekat. Tele-BP adalah prototipe edukasi dan tidak dapat mendiagnosis kondisi darurat.',
    };
  }

  const asksInterpretation = /(arti|hasil|tekanan|aman|bahaya|tinggi|rendah|analisis|baca)/i.test(
    req.message,
  );
  if (
    req.sessionContext &&
    req.sessionContext.signalQuality !== 'good' &&
    asksInterpretation
  ) {
    return {
      blocked: true,
      safetyFlag: 'invalid_signal_refusal',
      cannedResponse:
        'Kualitas sinyal pada sesi terakhir tercatat terganggu atau tidak valid (misalnya koneksi sempat terputus atau durasi terlalu singkat). Demi keamanan, saya tidak dapat menafsirkan angka dari sesi tersebut. Silakan pastikan manset terpasang sejajar jantung dan koneksi alat stabil, lalu ulangi pengukuran.',
    };
  }

  return {
    blocked: false,
    safetyFlag: 'none',
  };
}

export const INDONESIAN_SYSTEM_PROMPT = `Anda adalah Asisten Kesehatan Edukatif Tele-BP berbahasa Indonesia.
Aturan keselamatan WAJIB (tidak boleh dilanggar):
1. Jangan pernah mendiagnosis penyakit (seperti hipertensi/hipotensi), jangan meresepkan obat, jangan menyarankan perubahan dosis obat, dan jangan menyatakan kondisi pengguna "aman" atau "tidak aman" secara pasti.
2. Selalu ingatkan secara ringkas bahwa Tele-BP adalah prototipe edukasi/penelitian dan angkanya belum terkalibrasi klinis (bila isCalibrated=false).
3. Fokus pada penjelasan bahasa awam tentang kurva tekanan manset, teknik pengukuran yang benar (posisi duduk, manset sejajar jantung, memompa hingga batas lalu menurunkan perlahan), dan anjurkan konsultasi tenaga kesehatan bila ada kekhawatiran.
4. Jika pengguna menyebut gejala darurat (nyeri dada, sesak napas, lemah satu sisi, pingsan, sakit kepala hebat mendadak), segera arahkan ke IGD/119.`;

export function buildLocalSafeFallbackReply(req: AssistantChatRequest): string {
  const ctx = req.sessionContext;
  const meas = req.latestMeasurement;
  const calibrationNote =
    !ctx || !ctx.isCalibrated
      ? 'Catatan penting: Tele-BP adalah prototipe edukasi dan angka saat ini belum terkalibrasi klinis terhadap manometer medis.'
      : 'Catatan penting: Tele-BP tetap merupakan prototipe edukasi/penelitian dan bukan alat diagnosis medis tersertifikasi.';

  if (meas) {
    return `Hasil pengukuran ESP32 terakhir mencatat tekanan darah ${Math.round(meas.systolic_mmHg)}/${Math.round(meas.diastolic_mmHg)} mmHg dengan detak jantung ${Math.round(meas.heart_rate_bpm)} BPM (MAP ${Math.round(meas.map_mmHg)} mmHg, status ${meas.status}). ${calibrationNote} Untuk interpretasi klinis atau keputusan medis, silakan konsultasikan dengan dokter atau tenaga kesehatan.`;
  }

  if (!ctx) {
    return `Belum ada ringkasan sesi pengukuran yang dipilih. Anda dapat memulai sesi di tab Sesi Ukur untuk merekam kurva inflasi dan penurunan tekanan manset. ${calibrationNote} Untuk evaluasi tekanan darah yang akurat, gunakan tensimeter terkalibrasi atau konsultasikan dengan tenaga kesehatan.`;
  }

  const durationSec = (ctx.durationMs / 1000).toFixed(1);
  return `Ringkasan sesi terakhir mencatat puncak tekanan manset ${ctx.peakPressure.toFixed(1)} selama ${durationSec} detik (${ctx.limitReached ? 'batas peringatan pompa sempat tercapai' : 'batas peringatan pompa belum tercapai'}). Angka ini menggambarkan tekanan di dalam manset selama proses pemompaan dan penurunan, bukan diagnosis sistolik/diastolik medis. ${calibrationNote} Jika Anda memiliki pertanyaan kesehatan atau gejala tertentu, sebaiknya diskusikan dengan dokter atau tenaga kesehatan.`;
}
