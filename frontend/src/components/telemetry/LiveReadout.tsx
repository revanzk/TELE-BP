import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  Check,
  Cpu,
  Radio,
} from 'lucide-react';
import {
  PRESSURE_ACTIVE_MIN_MMHG,
  PRESSURE_GAUGE_MAX_MMHG,
  PRESSURE_LIMIT_MMHG,
  type CyberArmVisualState,
  type TelemetryReading,
} from '@/lib/types/telemetry';

interface LiveReadoutProps {
  reading: TelemetryReading | null;
  isCalibrated: boolean;
  calibrationFactor?: number;
  visualState: CyberArmVisualState;
  messageRateHz: number;
  deviceOnline: boolean;
  onOpenSession?: () => void;
}

export function LiveReadout({
  reading,
  isCalibrated,
  calibrationFactor = 1.0,
  visualState,
  messageRateHz,
  deviceOnline,
  onOpenSession,
}: LiveReadoutProps) {
  const numericPressure = reading ? Math.max(0, reading.tekanan) : 0;
  const pressureValue = reading ? reading.tekanan.toFixed(1) : '--.-';
  const unitLabel = isCalibrated
    ? calibrationFactor !== 1
      ? 'mmHg (trim)'
      : 'mmHg'
    : 'unit sensor';
  const isTriggered = visualState === 'triggered_limit';
  const isSensorError = Boolean(reading?.sensor_error);
  const isMuscleArtifact = Boolean(reading?.artefak_otot);
  const isFastDeflation = Boolean(reading?.fast_deflation || reading?.zona === 'deflasi_cepat');

  // Map pressure [0..220 mmHg] smoothly onto the semi-circular arc gauge
  const ratio = Math.min(1, Math.max(0, numericPressure / PRESSURE_GAUGE_MAX_MMHG));
  const arcRadius = 74;
  const arcLength = Math.PI * arcRadius;
  const dashOffset = arcLength * (1 - (reading ? Math.max(0.06, ratio) : 0.12));

  const statusPillLabel = isSensorError
    ? 'Error HX710B'
    : isTriggered
      ? 'Batas ≥170'
      : isMuscleArtifact
        ? 'Otot Tegang'
        : isFastDeflation
          ? 'Turun Cepat'
          : numericPressure >= PRESSURE_ACTIVE_MIN_MMHG
            ? 'Zona Aktif'
            : deviceOnline
              ? 'Standby'
              : 'Offline';

  // Exact hardware 3-LED mirror (H1 green, H2 green, M red)
  const ledH1 = reading?.led_h1 ?? (deviceOnline && !isSensorError && !isTriggered);
  const ledH2 =
    reading?.led_h2 ??
    (deviceOnline &&
      !isSensorError &&
      !isTriggered &&
      !isMuscleArtifact &&
      !isFastDeflation &&
      numericPressure >= PRESSURE_ACTIVE_MIN_MMHG);
  const ledM =
    reading?.led_m ??
    (deviceOnline && (isSensorError || isTriggered || isMuscleArtifact || isFastDeflation));

  const statusRows = [
    {
      icon: Radio,
      label: 'Status Alat',
      value: deviceOnline ? 'Aktif' : 'Offline',
      ok: deviceOnline && !isSensorError,
    },
    {
      icon: Activity,
      label: 'Osilasi Nadi',
      value: reading ? `${(reading.osilasi ?? 0).toFixed(2)} mmHg` : '0.00 mmHg',
      ok: Boolean(reading) && !isMuscleArtifact && !isFastDeflation,
    },
    {
      icon: Cpu,
      label: 'Raw HX710B',
      value: reading ? reading.selisih_raw.toLocaleString('id-ID') : 'Siap',
      ok: Boolean(reading) && !isSensorError,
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

      {/* Synchronized ESP32 Alerts (Sensor Error / Muscle Artifact / 180 mmHg Limit) */}
      <div className="mt-1.5 space-y-1">
        {isSensorError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-white/35 bg-white/16 p-2 text-[10.5px] leading-relaxed text-white"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FFD166]" aria-hidden="true" />
            <div>
              <p className="font-semibold">Error Sensor HX710B</p>
              <p className="text-white/85">Cek kabel pin SCK 19 / OUT 18 di ESP32.</p>
            </div>
          </div>
        ) : isMuscleArtifact ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#FFD166]/45 bg-[#FFD166]/18 p-2 text-[10.5px] leading-relaxed text-white"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FFD166]" aria-hidden="true" />
            <div>
              <p className="font-semibold">Artefak Otot / Gerakan Lengan</p>
              <p className="text-white/85">Tenangkan lengan agar osilasi nadi terbaca akurat.</p>
            </div>
          </div>
        ) : isFastDeflation ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#FFD166]/45 bg-[#FFD166]/18 p-2 text-[10.5px] leading-relaxed text-white"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FFD166]" aria-hidden="true" />
            <div>
              <p className="font-semibold">Turun Terlalu Cepat (&gt; 6.5 mmHg/dtk)</p>
              <p className="text-white/85">Kencangkan sedikit katup pompa agar nadi terbaca stabil.</p>
            </div>
          </div>
        ) : isTriggered || numericPressure >= PRESSURE_LIMIT_MMHG ? (
          <div
            role="alert"
            className="rounded-xl border border-white/30 bg-white/14 p-2 text-[10.5px] leading-relaxed text-white"
          >
            <p className="font-semibold">Batas 170 mmHg Tercapai — Berhenti Memompa</p>
            <p className="mt-0.5 text-white/85">
              Selaras dengan LED merah ESP32. Buka katup perlahan (ideal 2–4 mmHg/dtk).
            </p>
          </div>
        ) : (
          <p className="text-[10px] font-medium text-white/65">
            Telemetri ESP32 · aktif 40–169 mmHg · batas 170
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

          {/* 4th row: Live 3-LED Physical Hardware Mirror (H1, H2, M) */}
          <div className="flex items-center justify-between rounded-xl bg-white/12 px-2.5 py-1 text-[11px] backdrop-blur-sm">
            <span className="text-white/90">LED ESP32</span>
            <div className="flex items-center gap-2 font-mono-tabular text-[10px] font-semibold">
              <span className="inline-flex items-center gap-1 text-white/90" title="LED Hijau 1 (Pin 22)">
                <span
                  className={`h-2 w-2 rounded-full ${
                    ledH1 ? 'bg-[#34F59C] shadow-[0_0_6px_#34F59C]' : 'bg-white/25'
                  }`}
                />
                H1
              </span>
              <span className="inline-flex items-center gap-1 text-white/90" title="LED Hijau 2 (Pin 23)">
                <span
                  className={`h-2 w-2 rounded-full ${
                    ledH2 ? 'bg-[#34F59C] shadow-[0_0_6px_#34F59C]' : 'bg-white/25'
                  }`}
                />
                H2
              </span>
              <span className="inline-flex items-center gap-1 text-white/90" title="LED Merah (Pin 21)">
                <span
                  className={`h-2 w-2 rounded-full ${
                    ledM ? 'bg-[#FF3B6B] shadow-[0_0_7px_#FF3B6B]' : 'bg-white/25'
                  }`}
                />
                M
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
