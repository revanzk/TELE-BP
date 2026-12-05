import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Play,
  Square,
  XCircle,
} from 'lucide-react';
import { useTelemetryStore } from '@/stores/telemetryStore';
import { useSessionStore } from '@/stores/sessionStore';
import { CyberArmViewport } from '@/components/cyber-arm-3d/CyberArmViewport';

interface SessionViewProps {
  onOpenAssistant: () => void;
}

const PREP_STEPS = [
  'Duduk tegak dan tenang selama 3–5 menit, punggung bersandar, kaki rata di lantai.',
  'Pasang manset di lengan atas sejajar posisi jantung (tidak terlalu longgar).',
  'Tekan Mulai Sesi, pompa manset perlahan hingga peringatan batas muncul, lalu turunkan tekanan perlahan.',
];

export function SessionView({ onOpenAssistant }: SessionViewProps) {
  const { device, latestReading, simulationActive, visualState, startSimulation, triggerSimLimitPulse } =
    useTelemetryStore();
  const {
    activeSession,
    lastCompletedSession,
    startSession,
    finishSession,
    cancelSession,
  } = useSessionStore();

  const [notes, setNotes] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!activeSession) {
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - activeSession.startedAt) / 1000));
    }, 500);
    return () => clearInterval(timer);
  }, [activeSession]);

  const isOnline = device.deviceOnline || simulationActive;

  const handleStart = () => {
    setNotes('');
    startSession(device.deviceId, device.isCalibrated);
  };

  const handleStop = async () => {
    await finishSession(notes);
    setNotes('');
  };

  return (
    <div className="grid items-stretch gap-5 lg:grid-cols-12">
      {/* Left: Guided steps & controls */}
      <div className="space-y-4 lg:col-span-6">
        <section className="glass-card rounded-[28px] p-6">
          <h2 className="text-lg font-bold tracking-tight text-[#111E2E]">Sesi Pengukuran Terpandu</h2>
          <p className="mt-1 text-xs text-[#60768D]">
            Rekam kurva inflasi dan penurunan tekanan untuk disimpan ke riwayat lokal dan dianalisis oleh Asisten AI.
          </p>

          <ol className="mt-5 space-y-3 text-sm text-[#31455A]">
            {PREP_STEPS.map((step, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E3F2FF] font-mono-tabular text-xs font-bold text-[#1A73E8]">
                  {i + 1}
                </span>
                <span className="leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>

          {!isOnline && !activeSession && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#F5D69C] bg-[#FFF8E8] p-3.5 text-xs text-[#8A5A0F]">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#D98200]" aria-hidden="true" />
                <span>Alat sedang offline. Aktifkan alat atau gunakan simulator 4 Hz untuk uji sesi.</span>
              </div>
              <button
                type="button"
                onClick={startSimulation}
                className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#186EC8] shadow-sm hover:bg-[#EAF3FD]"
              >
                Aktifkan Simulasi
              </button>
            </div>
          )}

          {activeSession ? (
            <div className="mt-5 space-y-4 border-t border-[#DCE8F4] pt-5">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-2xl bg-[#EEF5FC] p-3">
                  <div className="text-[11px] font-medium text-[#60768D]">Durasi</div>
                  <div className="mt-0.5 font-mono-tabular text-lg font-bold text-[#1A73E8]">
                    {elapsedSec} dtk
                  </div>
                </div>
                <div className="rounded-2xl bg-[#EEF5FC] p-3">
                  <div className="text-[11px] font-medium text-[#60768D]">Puncak</div>
                  <div className="mt-0.5 font-mono-tabular text-lg font-bold text-[#111E2E]">
                    {activeSession.peakPressure.toFixed(1)}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#EEF5FC] p-3">
                  <div className="text-[11px] font-medium text-[#60768D]">Sampel</div>
                  <div className="mt-0.5 font-mono-tabular text-lg font-bold text-[#111E2E]">
                    {activeSession.samples.length}
                  </div>
                </div>
              </div>

              {activeSession.hadOfflineDropout && (
                <div className="rounded-2xl border border-[#F5D69C] bg-[#FFF8E8] px-3.5 py-2.5 text-xs text-[#8A5A0F]">
                  Koneksi alat sempat terputus di tengah sesi. Kualitas sinyal akan ditandai terganggu.
                </div>
              )}

              <label className="block text-xs">
                <span className="font-medium text-[#566B82]">Catatan sesi (opsional)</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Mis. pengukuran pagi setelah istirahat"
                  className="mt-1.5 w-full rounded-2xl border border-[#D3E2F2] bg-white/90 px-3.5 py-2.5 text-sm text-[#111E2E] placeholder:text-[#8BA0B8] focus:border-[#1F82EB] focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-2 rounded-full bg-[#0E9F6E] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(14,159,110,0.28)] transition-colors hover:bg-[#0B875D]"
                >
                  <Square className="h-4 w-4" aria-hidden="true" />
                  <span>Selesai &amp; Simpan Sesi</span>
                </button>
                <button
                  type="button"
                  onClick={cancelSession}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#D3E2F2] bg-white px-4 py-2.5 text-sm font-medium text-[#566B82] hover:bg-[#F2F7FC] hover:text-[#111E2E]"
                >
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Batalkan</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-5 border-t border-[#DCE8F4] pt-5">
              <button
                type="button"
                onClick={handleStart}
                disabled={!isOnline}
                className="pill-blue-active inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Mulai Sesi Pengukuran</span>
              </button>
            </div>
          )}
        </section>

        {/* Completed Session Summary Card */}
        {lastCompletedSession && (
          <section className="rounded-[24px] border border-[#B7EAD7] bg-[#ECFBF5]/90 p-5 shadow-sm">
            <div className="flex items-center gap-2 text-[#0B875D]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <h3 className="text-sm font-bold">Ringkasan Sesi Tersimpan</h3>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-[#4F6D63]">Puncak Tekanan</span>
                <p className="mt-0.5 font-mono-tabular text-base font-bold text-[#111E2E]">
                  {lastCompletedSession.peakPressure.toFixed(1)}
                </p>
              </div>
              <div>
                <span className="text-[#4F6D63]">Durasi</span>
                <p className="mt-0.5 font-mono-tabular text-base font-bold text-[#111E2E]">
                  {(lastCompletedSession.durationMs / 1000).toFixed(1)} dtk
                </p>
              </div>
              <div>
                <span className="text-[#4F6D63]">Kualitas Sinyal</span>
                <p className="mt-0.5 font-bold capitalize text-[#186EC8]">
                  {lastCompletedSession.signalQuality === 'good'
                    ? 'Baik'
                    : lastCompletedSession.signalQuality === 'degraded'
                      ? 'Terganggu'
                      : 'Tidak valid'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenAssistant}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#186EC8] shadow-sm hover:bg-[#EAF3FD]"
            >
              <Bot className="h-4 w-4" aria-hidden="true" />
              <span>Tanyakan Arti Hasil ke Asisten AI</span>
            </button>
          </section>
        )}
      </div>

      {/* Right: Synchronized 3D Hologram during measurement */}
      <div className="lg:col-span-6">
        <CyberArmViewport
          pressure={latestReading?.tekanan ?? 0}
          visualState={
            activeSession?.hadOfflineDropout ? 'signal_degraded' : visualState
          }
          isTesting={Boolean(activeSession) || simulationActive}
          onTriggerDemoPulse={triggerSimLimitPulse}
        />
      </div>
    </div>
  );
}
