import {
  Activity,
  AlertOctagon,
  ArrowUpRight,
  Check,
  Gauge,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import type { CyberArmVisualState, TelemetryReading } from '@/lib/types/telemetry';

interface LiveReadoutProps {
  reading: TelemetryReading | null;
  isCalibrated: boolean;
  visualState: CyberArmVisualState;
  messageRateHz: number;
  deviceOnline: boolean;
  onOpenSession?: () => void;
}

export function LiveReadout({
  reading,
  isCalibrated,
  visualState,
  messageRateHz,
  deviceOnline,
  onOpenSession,
}: LiveReadoutProps) {
  const numericPressure = reading ? Math.max(0, reading.tekanan) : 0;
  const pressureValue = reading ? reading.tekanan.toFixed(1) : '--.-';
  const unitLabel = isCalibrated ? 'mmHg' : 'unit sensor';
  const isTriggered = visualState === 'triggered_limit';

  // Map pressure [0..22] smoothly onto the semi-circular arc gauge
  const ratio = Math.min(1, Math.max(0, numericPressure / 22));
  const arcRadius = 74;
  const arcLength = Math.PI * arcRadius;
  const dashOffset = arcLength * (1 - (reading ? Math.max(0.06, ratio) : 0.12));

  const statusPillLabel = isTriggered
    ? 'Batas Tercapai'
    : visualState === 'active_inflating'
      ? 'Mengembang'
      : visualState === 'signal_degraded'
        ? 'Sinyal Terganggu'
        : deviceOnline
          ? 'Siaga Aktif'
          : 'Standby';

  const statusRows = [
    {
      icon: Radio,
      label: 'Status Alat',
      value: deviceOnline ? 'Aktif' : 'Offline',
      ok: deviceOnline,
    },
    {
      icon: Activity,
      label: 'Sensor HX710B',
      value: reading ? reading.selisih_raw.toLocaleString('id-ID') : 'Siap',
      ok: Boolean(reading),
    },
    {
      icon: Gauge,
      label: 'Kalibrasi',
      value: isCalibrated ? 'Referensi' : 'Mentah',
      ok: isCalibrated,
    },
    {
      icon: ShieldCheck,
      label: 'Batas Trigger',
      value: isTriggered ? 'TERPICU' : 'Normal',
      ok: !isTriggered,
    },
  ];

  return (
    <section
      aria-label="Pembacaan tekanan manset realtime"
      className={`relative flex h-full flex-col justify-between overflow-hidden rounded-[22px] p-3.5 text-white transition-all ${
        isTriggered
          ? 'border border-[#FF8EB0]/50 bg-gradient-to-b from-[#B31B4B] via-[#8F133B] to-[#690D2B] shadow-[0_18px_42px_rgba(179,27,75,0.35)]'
          : 'glass-card-ocean'
      }`}
    >
      {/* Top Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[13px] font-semibold leading-snug text-white/95">
            Tekanan Manset
            <br />
            Realtime
          </p>
        </div>
        {onOpenSession && (
          <button
            type="button"
            onClick={onOpenSession}
            aria-label="Buka sesi pengukuran terpandu"
            title="Mulai Sesi Ukur"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/18 text-white backdrop-blur-sm transition-colors hover:bg-white/28"
          >
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Signature Semi-Circular Clinical Arc Gauge (inspired by webdesign_clean.webp) */}
      <div className="relative my-1 flex flex-col items-center">
        <svg viewBox="0 0 180 96" className="w-full max-w-[148px] overflow-visible">
          <defs>
            <linearGradient id="telebpArcGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={isTriggered ? '#FFD1DC' : '#7BF6D3'} />
              <stop offset="55%" stopColor={isTriggered ? '#FF7BA0' : '#7AECE8'} />
              <stop offset="100%" stopColor={isTriggered ? '#FF3B73' : '#58C4FF'} />
            </linearGradient>
          </defs>
          {/* Background track */}
          <path
            d="M 16 92 A 74 74 0 0 1 164 92"
            fill="none"
            stroke="rgba(255,255,255,0.18)"
            strokeWidth="10"
            strokeLinecap="round"
          />
          {/* Active progress arc */}
          <path
            d="M 16 92 A 74 74 0 0 1 164 92"
            fill="none"
            stroke="url(#telebpArcGrad)"
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={arcLength}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 220ms ease-out' }}
          />
        </svg>

        <div className="-mt-9 flex flex-col items-center text-center">
          <span
            className="font-mono-tabular text-3xl font-bold tracking-tight text-white"
            aria-live="polite"
          >
            {pressureValue}
          </span>
          <span className="mt-0.5 text-[10px] font-medium text-white/75">
            {unitLabel} · {messageRateHz} Hz
          </span>
          <span
            className={`mt-1 inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-[10.5px] font-semibold backdrop-blur-sm ${
              isTriggered
                ? 'bg-white text-[#B31B4B]'
                : 'bg-white/18 text-white'
            }`}
          >
            {isTriggered && <AlertOctagon className="h-3 w-3" aria-hidden="true" />}
            {statusPillLabel}
          </span>
        </div>
      </div>

      {/* Synchronized Stop-Pumping Alert OR Compact Status Rows */}
      <div className="mt-1.5 space-y-1">
        {isTriggered ? (
          <div
            role="alert"
            className="rounded-xl border border-white/30 bg-white/14 p-2 text-[10.5px] leading-relaxed text-white"
          >
            <p className="font-semibold">Berhenti Memompa — Batas Tercapai</p>
            <p className="mt-0.5 text-white/85">
              Selaras dengan LED alat. Lepaskan katup perlahan untuk merekam kurva penurunan.
            </p>
          </div>
        ) : (
          <p className="text-[10px] font-medium text-white/65">
            Telemetri sensor · pembaruan realtime
          </p>
        )}

        <div className="space-y-1">
          {statusRows.map(({ icon: Icon, label, value, ok }) => (
            <div
              key={label}
              className="flex items-center justify-between rounded-xl bg-white/12 px-2.5 py-1 text-[11px] backdrop-blur-sm"
            >
              <span className="inline-flex items-center gap-2 text-white/90">
                <Icon className="h-3.5 w-3.5 text-white/80" aria-hidden="true" />
                <span>{label}</span>
              </span>
              <span className="inline-flex items-center gap-1 font-mono-tabular font-semibold text-white">
                {ok && <Check className="h-3 w-3 text-[#7BF6D3]" aria-hidden="true" />}
                <span>{value}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
