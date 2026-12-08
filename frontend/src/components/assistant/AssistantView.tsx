import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bot, Brain, Send, ShieldCheck, Sparkles, User, Zap } from 'lucide-react';
import { useSessionStore } from '@/stores/sessionStore';
import { useTelemetryStore } from '@/stores/telemetryStore';
import { MarkdownText } from './MarkdownText';
import type {
  AssistantMessage,
  AssistantSafetyFlag,
  FinalMeasurementResult,
  MeasurementSession,
} from '@/lib/types/telemetry';

const RED_FLAG_CLIENT_RE =
  /(nyeri\s+(di\s+)?dada|sakit\s+(di\s+)?dada|dada\s+(saya\s+|kiri\s+|kanan\s+)?(terasa\s+)?(nyeri|sakit|sesak|tertekan|berat)|sesak\s+napas|lemah\s+(satu\s+sisi|sebelah)|pingsan|sakit\s+kepala\s+(hebat|mendadak))/i;

function buildClientSafeFallback(
  message: string,
  session: MeasurementSession | null,
  latestMeasurement: FinalMeasurementResult | null,
): { text: string; flag: AssistantSafetyFlag } {
  if (RED_FLAG_CLIENT_RE.test(message)) {
    return {
      flag: 'emergency_escalation',
      text: 'Peringatan Darurat: Gejala berat yang Anda sebutkan memerlukan pemeriksaan medis segera. Segera hubungi 119 atau menuju IGD terdekat. Tele-BP adalah prototipe edukasi dan tidak dapat menangani kondisi darurat.',
    };
  }
  if (
    session &&
    session.signalQuality !== 'good' &&
    /(arti|hasil|tekanan|analisis|aman|bahaya)/i.test(message)
  ) {
    return {
      flag: 'invalid_signal_refusal',
      text: 'Kualitas sinyal sesi terakhir tercatat terganggu atau tidak valid. Demi keselamatan, saya tidak menafsirkan angkanya — silakan ulangi pengukuran dengan manset terpasang benar dan koneksi stabil.',
    };
  }
  if (latestMeasurement) {
    return {
      flag: 'none',
      text: `Hasil ESP32 terakhir mencatat tekanan darah ${Math.round(latestMeasurement.systolic_mmHg)}/${Math.round(latestMeasurement.diastolic_mmHg)} mmHg, detak jantung ${Math.round(latestMeasurement.heart_rate_bpm)} BPM (MAP ${Math.round(latestMeasurement.map_mmHg)} mmHg, status ${latestMeasurement.status}). Catatan: server AI sedang offline, dan angka ini bersifat edukatif bukan diagnosis medis.`,
    };
  }
  if (!session) {
    return {
      flag: 'none',
      text: 'Belum ada sesi pengukuran yang tersimpan. Rekam satu sesi di Beranda atau tab Sesi Ukur terlebih dahulu agar saya bisa membantu menjelaskan hasilnya. Ingat: Tele-BP adalah prototipe edukasi.',
    };
  }
  return {
    flag: 'none',
    text: `Sesi terakhir mencatat puncak tekanan manset ${session.peakPressure.toFixed(1)} selama ${(session.durationMs / 1000).toFixed(1)} detik (${session.limitReached ? 'batas peringatan sempat aktif' : 'di bawah batas peringatan'}). Angka ini bersifat edukatif dan belum terkalibrasi medis, sehingga bukan merupakan diagnosis. Untuk penilaian klinis tekanan darah, konsultasikan dengan tenaga kesehatan.`,
  };
}

interface AssistantViewProps {
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
}

export function AssistantView({
  initialPrompt,
  onConsumeInitialPrompt,
}: AssistantViewProps) {
  const { history, lastCompletedSession } = useSessionStore();
  const { latestFinalResult } = useTelemetryStore();
  const activeContextSession = lastCompletedSession ?? history[0] ?? null;

  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      sessionId: activeContextSession?.id ?? null,
      role: 'assistant',
      content:
        'Halo, saya Asisten Edukasi Tele-BP. Tanyakan arti ringkasan sesi terakhir atau cara pemasangan manset yang benar. Saya tidak memberikan diagnosis medis maupun saran obat.',
      createdAt: Date.now(),
      safetyFlag: 'none',
    },
  ]);
  const [input, setInput] = useState('');
  const [consentToLog, setConsentToLog] = useState(false);
  const [sending, setSending] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [modelMode, setModelMode] = useState<'flash' | 'thinking'>('flash');
  const [activeModelLabel, setActiveModelLabel] = useState<string>('deepseek-v4.1-flash:free');
  const consumedRef = useRef<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const forceScrollRef = useRef(false);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (forceScrollRef.current || distanceFromBottom < 180) {
      el.scrollTop = el.scrollHeight;
      forceScrollRef.current = false;
    }
  }, [messages]);

  const sendMessage = async (textOverride?: string) => {
    const query = (textOverride ?? input).trim();
    if (!query || sending) return;

    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}`,
      sessionId: activeContextSession?.id ?? null,
      role: 'user',
      content: query,
      createdAt: Date.now(),
      safetyFlag: 'none',
    };

    const assistantId = `a-${Date.now() + 1}`;
    forceScrollRef.current = true;
    setMessages((prev) => [
      ...prev,
      userMsg,
      {
        id: assistantId,
        sessionId: activeContextSession?.id ?? null,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        safetyFlag: 'none',
      },
    ]);
    setInput('');
    setSending(true);
    setStreamingMessageId(assistantId);

    let receivedDelta = false;

    const processEventBlock = (rawBlock: string) => {
      const lines = rawBlock.split('\n');
      let evType = '';
      const dataLines: string[] = [];

      for (const line of lines) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          evType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }

      if (dataLines.length === 0) return;

      let payload: { safetyFlag?: AssistantSafetyFlag; text?: string; model?: string };
      try {
        payload = JSON.parse(dataLines.join('\n')) as {
          safetyFlag?: AssistantSafetyFlag;
          text?: string;
          model?: string;
        };
      } catch {
        return;
      }

      if (evType === 'meta') {
        if (typeof payload.model === 'string' && payload.model) {
          setActiveModelLabel(payload.model);
        }
        if (payload.safetyFlag) {
          const safetyFlag = payload.safetyFlag;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, safetyFlag } : m,
            ),
          );
        }
      } else if (evType === 'delta' && typeof payload.text === 'string' && payload.text) {
        receivedDelta = true;
        const deltaText = payload.text;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: m.content + deltaText } : m,
          ),
        );
      }
    };

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: query,
          modelMode,
          sessionContext: activeContextSession
            ? {
                sessionId: activeContextSession.id,
                peakPressure: activeContextSession.peakPressure,
                durationMs: activeContextSession.durationMs,
                limitReached: activeContextSession.limitReached,
                isCalibrated: activeContextSession.isCalibrated,
                signalQuality: activeContextSession.signalQuality,
              }
            : null,
          latestMeasurement: latestFinalResult
            ? {
                systolic_mmHg: latestFinalResult.systolic_mmHg,
                diastolic_mmHg: latestFinalResult.diastolic_mmHg,
                heart_rate_bpm: latestFinalResult.heart_rate_bpm,
                map_mmHg: latestFinalResult.map_mmHg,
                deflation_rate_mmHg_s: latestFinalResult.deflation_rate_mmHg_s,
                muscle_contraction: latestFinalResult.muscle_contraction,
                fast_deflation: latestFinalResult.fast_deflation,
                status: latestFinalResult.status,
              }
            : null,
          recentHistory: history.slice(0, 5).map((h) => ({
            startedAt: h.startedAt,
            peakPressure: h.peakPressure,
            signalQuality: h.signalQuality,
          })),
          consentToLog,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error('Backend tidak tersedia');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const chunk of events) {
          if (chunk.trim()) {
            processEventBlock(chunk);
          }
        }
      }

      buffer = (buffer + decoder.decode()).replace(/\r\n/g, '\n');
      for (const chunk of buffer.split('\n\n')) {
        if (chunk.trim()) {
          processEventBlock(chunk);
        }
      }
    } catch {
      if (!receivedDelta) {
        const safe = buildClientSafeFallback(query, activeContextSession, latestFinalResult);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: safe.text, safetyFlag: safe.flag } : m,
          ),
        );
      }
    } finally {
      setStreamingMessageId(null);
      setSending(false);
    }
  };

  useEffect(() => {
    if (initialPrompt && consumedRef.current !== initialPrompt) {
      consumedRef.current = initialPrompt;
      void sendMessage(initialPrompt);
      onConsumeInitialPrompt?.();
    }
  }, [initialPrompt]);

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left: Active session context card */}
      <aside className="space-y-4 lg:col-span-4">
        <section className="glass-card rounded-[24px] p-5">
          <h2 className="text-sm font-bold text-[#111E2E]">Konteks Sesi Aktif</h2>
          {latestFinalResult ? (
            <dl className="mt-3 space-y-2.5 text-xs">
              <div className="flex justify-between rounded-xl bg-[#EFF5FC] px-3 py-2">
                <dt className="text-[#60768D]">Tekanan Darah</dt>
                <dd className="font-mono-tabular font-bold text-[#186EC8]">
                  {Math.round(latestFinalResult.systolic_mmHg)}/
                  {Math.round(latestFinalResult.diastolic_mmHg)} mmHg
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-[#EFF5FC] px-3 py-2">
                <dt className="text-[#60768D]">Detak Jantung / MAP</dt>
                <dd className="font-mono-tabular font-semibold text-[#111E2E]">
                  {Math.round(latestFinalResult.heart_rate_bpm)} BPM · MAP{' '}
                  {Math.round(latestFinalResult.map_mmHg)}
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-[#EFF5FC] px-3 py-2">
                <dt className="text-[#60768D]">Laju Deflasi</dt>
                <dd className="font-mono-tabular font-semibold text-[#111E2E]">
                  {latestFinalResult.deflation_rate_mmHg_s.toFixed(1)} mmHg/s
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-[#EFF5FC] px-3 py-2">
                <dt className="text-[#60768D]">Status AHA</dt>
                <dd className="font-bold text-[#0E8A5F]">{latestFinalResult.status}</dd>
              </div>
            </dl>
          ) : activeContextSession ? (
            <dl className="mt-3 space-y-2.5 text-xs">
              <div className="flex justify-between rounded-xl bg-[#EFF5FC] px-3 py-2">
                <dt className="text-[#60768D]">Waktu</dt>
                <dd className="font-mono-tabular font-semibold text-[#111E2E]">
                  {new Date(activeContextSession.startedAt).toLocaleTimeString('id-ID')}
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-[#EFF5FC] px-3 py-2">
                <dt className="text-[#60768D]">Puncak Tekanan</dt>
                <dd className="font-mono-tabular font-bold text-[#186EC8]">
                  {activeContextSession.peakPressure.toFixed(1)}
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-[#EFF5FC] px-3 py-2">
                <dt className="text-[#60768D]">Durasi</dt>
                <dd className="font-mono-tabular font-semibold text-[#111E2E]">
                  {(activeContextSession.durationMs / 1000).toFixed(1)} dtk
                </dd>
              </div>
              <div className="flex justify-between rounded-xl bg-[#EFF5FC] px-3 py-2">
                <dt className="text-[#60768D]">Kualitas Sinyal</dt>
                <dd className="font-bold text-[#0E8A5F]">
                  {activeContextSession.signalQuality === 'good'
                    ? 'Baik'
                    : activeContextSession.signalQuality === 'degraded'
                      ? 'Terganggu'
                      : 'Tidak valid'}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-[#60768D]">
              Belum ada sesi tersimpan. Asisten tetap dapat menjawab pertanyaan umum cara pengukuran.
            </p>
          )}
        </section>

        <section className="glass-card rounded-[24px] p-5 text-xs">
          <div className="flex items-center gap-2 font-bold text-[#0E8A5F]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Batasan Keselamatan AI</span>
          </div>
          <ul className="mt-2.5 space-y-1.5 text-[#566B82]">
            <li>• Tidak mendiagnosis atau mengubah obat.</li>
            <li>• Menolak menafsirkan sesi dengan sinyal rusak.</li>
            <li>• Mengarahkan segera ke IGD/119 bila ada gejala darurat.</li>
          </ul>
          <label className="mt-3.5 flex items-center gap-2 border-t border-[#DCE8F4] pt-3 text-[#3C5269]">
            <input
              type="checkbox"
              checked={consentToLog}
              onChange={(e) => setConsentToLog(e.target.checked)}
              className="accent-[#1F82EB]"
            />
            <span>Izinkan log percakapan anonim untuk evaluasi tim</span>
          </label>
        </section>
      </aside>

      {/* Right: Clean Frosted Chat Stream */}
      <section className="glass-card flex h-[540px] flex-col overflow-hidden rounded-[28px] lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE8F4] bg-white/60 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#1F82EB]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold leading-tight text-[#111E2E]">Asisten Edukasi Tele-BP</h2>
              <p className="font-mono-tabular text-[10px] text-[#60768D]">{activeModelLabel}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {sending && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F4FE] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#186EC8]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1F82EB]" />
                <span>Streaming...</span>
              </span>
            )}
            <div className="inline-flex items-center rounded-full border border-[#D3E2F2] bg-white/90 p-0.5">
              <button
                type="button"
                disabled={sending}
                onClick={() => {
                  setModelMode('flash');
                  setActiveModelLabel('deepseek-v4.1-flash:free');
                }}
                title="DeepSeek V4.1 Flash — Cepat"
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                  modelMode === 'flash'
                    ? 'pill-blue-active text-white'
                    : 'text-[#4A6178] hover:text-[#186EC8]'
                }`}
              >
                <Zap className="h-3 w-3" aria-hidden="true" />
                <span>Flash</span>
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => {
                  setModelMode('thinking');
                  setActiveModelLabel('free/glm-5.3');
                }}
                title="APINEX GLM-5.3 — Analisa Mendalam"
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                  modelMode === 'thinking'
                    ? 'pill-blue-active text-white'
                    : 'text-[#4A6178] hover:text-[#186EC8]'
                }`}
              >
                <Brain className="h-3 w-3" aria-hidden="true" />
                <span>GLM-5.3</span>
              </button>
            </div>
          </div>
        </div>

        <div ref={chatScrollRef} className="flex-1 space-y-3.5 overflow-y-auto p-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.role === 'assistant' && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E3F2FF] text-[#1A73E8]">
                  <Bot className="h-4 w-4" aria-hidden="true" />
                </div>
              )}
              <div
                className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'pill-blue-active text-white'
                    : msg.safetyFlag === 'emergency_escalation'
                      ? 'border border-[#F5B0C5] bg-[#FFF0F4] text-[#9E123B]'
                      : msg.safetyFlag === 'invalid_signal_refusal'
                        ? 'border border-[#F5D69C] bg-[#FFF8E8] text-[#8A5A0F]'
                        : 'border border-[#DCE8F4] bg-white text-[#1E3147] shadow-xs'
                }`}
              >
                {msg.safetyFlag === 'emergency_escalation' && (
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#D4174E]">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Eskalasi Darurat</span>
                  </div>
                )}
                {msg.role === 'assistant' ? (
                  msg.id === streamingMessageId && !msg.content ? (
                    <div className="flex items-center gap-1.5 py-0.5 text-xs font-medium text-[#567494]">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#1F82EB] [animation-delay:-0.2s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#1F82EB] [animation-delay:-0.1s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#1F82EB]" />
                      <span className="ml-1">
                        {modelMode === 'thinking' ? 'Berpikir...' : 'Mengetik...'}
                      </span>
                    </div>
                  ) : msg.id === streamingMessageId ? (
                    <div className="space-y-1">
                      <MarkdownText content={msg.content} />
                      <span
                        aria-hidden="true"
                        className="inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-[#1F82EB] align-middle"
                      />
                    </div>
                  ) : (
                    <MarkdownText content={msg.content || '...'} />
                  )
                ) : (
                  <p className="whitespace-pre-wrap">{msg.content || '...'}</p>
                )}
              </div>
              {msg.role === 'user' && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#DCEAF8] text-[#185699]">
                  <User className="h-4 w-4" aria-hidden="true" />
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Quick prompts */}
        <div className="flex flex-wrap gap-2 border-t border-[#DCE8F4] bg-white/55 px-5 py-2.5">
          {[
            'Apa arti hasil pengukuran terakhir saya?',
            'Bagaimana posisi duduk dan manset yang benar?',
          ].map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => sendMessage(prompt)}
              className="rounded-full border border-[#D3E2F2] bg-white px-3 py-1 text-xs font-medium text-[#4A6178] hover:border-[#1F82EB] hover:text-[#186EC8]"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="flex items-center gap-2 border-t border-[#DCE8F4] bg-white/75 p-3.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Tanyakan arti kurva tekanan atau cara pengukuran..."
            className="flex-1 rounded-full border border-[#D3E2F2] bg-white px-4 py-2 text-sm text-[#111E2E] placeholder:text-[#7A90A6] focus:border-[#1F82EB] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="pill-blue-active inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-sm font-semibold text-white disabled:opacity-45"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>Kirim</span>
          </button>
        </form>
      </section>
    </div>
  );
}
