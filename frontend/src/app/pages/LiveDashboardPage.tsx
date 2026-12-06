import { useMemo, useState } from 'react';
import {
  Activity,
  Droplets,
  Gauge,
  Heart,
  Play,
  PlugZap,
  Plus,
  Radio,
  Send,
  Sparkles,
  Square,
  Wind,
} from 'lucide-react';
import {
  DEFAULT_SKALA_MMHG,
  PRESSURE_ACTIVE_MIN_MMHG,
  PRESSURE_LIMIT_MMHG,
} from '@/lib/types/telemetry';
import { CyberArmViewport } from '@/components/cyber-arm-3d/CyberArmViewport';
import { LiveReadout } from '@/components/telemetry/LiveReadout';
import { PressureChart } from '@/components/telemetry/PressureChart';
import { RawSerialConsole } from '@/components/telemetry/RawSerialConsole';
import { useTelemetryStore } from '@/stores/telemetryStore';
import { useSessionStore } from '@/stores/sessionStore';

interface LiveDashboardPageProps {
  onStartSessionTab: () => void;
  onAskAssistant: (prompt: string) => void;
}

function MiniSparkline({
  values,
  stroke,
}: {
  values: number[];
  stroke: string;
}) {
  const safe = values.length >= 2 ? values : [4, 7, 5, 9, 6, 8, 7];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = Math.max(1, max - min);
  const pts = safe
    .slice(-18)
    .map((v, i, arr) => {
      const x = (i / Math.max(1, arr.length - 1)) * 96 + 2;
      const y = 26 - ((v - min) / span) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 100 30" className="h-7 w-20 shrink-0 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

function formatAhaStatus(status: string): { label: string; className: string } {
  switch (status) {
    case 'NORMAL':
      return { label: 'Normal (AHA)', className: 'bg-[#DFF5EC] text-[#0E8A5F]' };
    case 'ELEVATED':
      return { label: 'Elevated', className: 'bg-[#FEF2DC] text-[#B36B00]' };
    case 'HYPERTENSION_STAGE_1':
      return { label: 'Hipertensi Stg 1', className: 'bg-[#FEF2DC] text-[#B36B00]' };
    case 'HYPERTENSION_STAGE_2':
      return { label: 'Hipertensi Stg 2', className: 'bg-[#FFE4EC] text-[#D4174E]' };
    case 'HYPERTENSIVE_CRISIS':
      return { label: 'Krisis Hipertensi', className: 'bg-[#FFE4EC] text-[#D4174E]' };
    case 'INVALID_ARTIFACT':
      return { label: 'Invalid · Otot Tegang', className: 'bg-[#FFE4EC] text-[#D4174E]' };
    case 'INVALID_FAST_DEFLATION':
      return { label: 'Invalid · Turun Cepat', className: 'bg-[#FEF2DC] text-[#B36B00]' };
    default:
      return { label: status, className: 'bg-[#EEF3F9] text-[#60768D]' };
  }
}

export function LiveDashboardPage({
  onStartSessionTab,
  onAskAssistant,
}: LiveDashboardPageProps) {
  const {
    device,
    latestReading,
    latestFinalResult,
    rollingPoints,
    messageRateHz,
    checkupStatus,
    simulationActive,
    visualState,
    connectMqtt,
    disconnectMqtt,
    startCheckup,
    stopCheckup,
    startSimulation,
    stopSimulation,
    triggerSimLimitPulse,
  } = useTelemetryStore();
  const { history } = useSessionStore();
  const [quickPrompt, setQuickPrompt] = useState('');

  const stats = useMemo(() => {
    if (rollingPoints.length === 0) {
      return {
        peak: latestReading?.tekanan ?? 0,
        avg: latestReading?.tekanan ?? 0,
        series: [12, 48, 86, 124, 156, 142, 98, 64],
        oscSeries: [0.2, 2.4, -4.1, 6.8, -5.2, 3.6, -1.8, 0.5],
      };
    }
    let peak = 0;
    let sum = 0;
    const series: number[] = [];
    const oscSeries: number[] = [];
    for (const pt of rollingPoints) {
      if (pt.p > peak) peak = pt.p;
      sum += pt.p;
      series.push(pt.p);
      oscSeries.push(pt.osc ?? 0);
    }
    return {
      peak,
      avg: sum / rollingPoints.length,
      series,
      oscSeries,
    };
  }, [rollingPoints, latestReading]);

  const isOnline = device.deviceOnline || simulationActive;
  const isTriggered = visualState === 'triggered_limit';
  const currentPressure = latestReading?.tekanan ?? 0;
  const isFastDeflation = Boolean(
    latestReading?.fast_deflation || latestReading?.zona === 'deflasi_cepat',
  );
  const activeSkala = latestReading?.skala_mmhg ?? DEFAULT_SKALA_MMHG;
  const unitShort = device.isCalibrated ? 'mmHg' : 'unit';
  const ahaBadge = latestFinalResult ? formatAhaStatus(latestFinalResult.status) : null;

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickPrompt.trim();
    if (!cleaned) {
      onAskAssistant('Apa arti hasil pengukuran tekanan manset terakhir saya?');
      return;
    }
    setQuickPrompt('');
    onAskAssistant(cleaned);
  };

  return (
    <div className="space-y-3">
      {/* Clean Hero Header Row (matching webdesign_clean.webp) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#111E2E] sm:text-[22px]">
            Tele-BP Checkup Dashboard
          </h2>
          <p className="text-xs text-[#60768D]">
            Monitor tekanan manset realtime &amp; hologram 3D interaktif ·{' '}
            {checkupStatus === 'completed'
              ? 'Pengetesan selesai & berhenti otomatis — klik tombol "Test" untuk mengukur lagi'
              : checkupStatus === 'stopped'
                ? 'Pengetesan dihentikan — klik tombol "Test" untuk memulai ulang'
                : checkupStatus === 'running'
                  ? simulationActive
                    ? 'Simulasi pengetesan 4 Hz berjalan (otomatis berhenti setelah selesai)'
                    : 'Pengetesan aktif — pompa manset hingga 170 mmHg lalu biarkan mengempis'
                  : device.connectionStatus === 'connected'
                    ? `Broker MQTT terhubung · Siaga ESP32 (${device.deviceId}) — pompa manset atau klik "Test"`
                    : 'Klik "Hubungkan MQTT" atau "Test" untuk mulai menerima data ESP32'}
          </p>
        </div>

        {/* Action Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={startCheckup}
            className="pill-blue-active inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white transition-all hover:scale-[1.01]"
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {checkupStatus === 'running' && !simulationActive ? 'Test (Aktif)' : 'Test'}
            </span>
          </button>

          <button
            type="button"
            onClick={stopCheckup}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#F8BBD0] bg-[#FFF0F5] px-3.5 py-1.5 text-xs font-semibold text-[#D4174E] transition-all hover:bg-[#FFE3EC]"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Stop</span>
          </button>

          {!simulationActive ? (
            <button
              type="button"
              onClick={startSimulation}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/90 bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-[#186EC8] shadow-[0_4px_14px_rgba(24,78,136,0.08)] transition-all hover:bg-white"
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Simulasi 4 Hz</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopSimulation}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#F5D293] bg-[#FFF5E2] px-3.5 py-1.5 text-xs font-semibold text-[#B36B00] transition-all hover:bg-[#FEEBC8]"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Stop Simulasi</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (
                !simulationActive &&
                (device.connectionStatus === 'connected' ||
                  device.connectionStatus === 'connecting' ||
                  device.connectionStatus === 'reconnecting')
              ) {
                disconnectMqtt();
              } else {
                connectMqtt();
              }
            }}
            title={
              !simulationActive && device.connectionStatus === 'connected'
                ? `Terhubung ke ${device.brokerUrl} (klik untuk putuskan)`
                : `Hubungkan ke ${device.brokerUrl}`
            }
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-[0_4px_14px_rgba(24,78,136,0.06)] transition-all ${
              !simulationActive && device.connectionStatus === 'connected'
                ? 'border-[#A7E6CE] bg-[#E8FAF3] text-[#0E8A5F] hover:bg-[#D6F5E9]'
                : !simulationActive &&
                    (device.connectionStatus === 'connecting' ||
                      device.connectionStatus === 'reconnecting')
                  ? 'border-[#BBDDFB] bg-[#EAF3FD] text-[#146FD1] hover:bg-[#DCEBFA]'
                  : 'border-white/90 bg-white/80 text-[#3C5269] hover:bg-white hover:text-[#111E2E]'
            }`}
          >
            <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {!simulationActive && device.connectionStatus === 'connected'
                ? 'MQTT Terhubung'
                : !simulationActive &&
                    (device.connectionStatus === 'connecting' ||
                      device.connectionStatus === 'reconnecting')
                  ? 'Menghubungkan MQTT...'
                  : 'Hubungkan MQTT'}
            </span>
          </button>

          <button
            type="button"
            onClick={onStartSessionTab}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/90 bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-[#186EC8] shadow-[0_4px_14px_rgba(24,78,136,0.08)] transition-all hover:bg-white"
          >
            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sesi Ukur</span>
          </button>
        </div>
      </div>

      {/* Main 12-Column Clean Clinical Bento Stage (Left: Metrics & Chart, Right: Tall 3D Hologram + AI Bar) */}
      <div className="grid items-stretch gap-3.5 lg:grid-cols-12">
        {/* LEFT COLUMN (7 cols): Score/Pressure Card + Stacked Sparkline Cards + 3 Pastel Bottom Summary Cards */}
        <div className="flex flex-col gap-3 lg:col-span-7">
          {/* Upper 2-sub-column bento */}
          <div className="grid flex-1 gap-3 md:grid-cols-12">
            {/* Signature Tall Cobalt-Blue Live Pressure Gauge Card */}
            <div className="md:col-span-5">
              <LiveReadout
                reading={latestReading}
                isCalibrated={device.isCalibrated}
                calibrationFactor={device.calibrationFactor}
                visualState={visualState}
                messageRateHz={messageRateHz}
                deviceOnline={isOnline}
                onOpenSession={onStartSessionTab}
              />
            </div>

            {/* Right Sub-Column: Compact Sparkline Metric Cards + Live 60s Waveform */}
            <div className="flex flex-col gap-2.5 md:col-span-7">
              {/* Card 1: Peak Pressure (Coral Heart Accent) */}
              <div className="glass-card flex items-center justify-between gap-2.5 rounded-[18px] px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFE7EE] text-[#E6396A]">
                    <Heart className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-[#60768D]">Puncak Tekanan</p>
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono-tabular text-base font-bold text-[#111E2E]">
                        {stats.peak.toFixed(1)}
                      </span>
                      <span className="text-[10.5px] font-medium text-[#7A90A6]">{unitShort}</span>
                      <span
                        className={`ml-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          stats.peak >= PRESSURE_LIMIT_MMHG
                            ? 'bg-[#FFE4EC] text-[#D4174E]'
                            : 'bg-[#DFF5EC] text-[#0E8A5F]'
                        }`}
                      >
                        {stats.peak >= PRESSURE_LIMIT_MMHG ? 'Melewati 170' : 'Normal'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-end">
                  <MiniSparkline values={stats.series} stroke="#E6396A" />
                  <span className="text-[10px] text-[#7A90A6]">Jendela 60 dtk</span>
                </div>
              </div>

              {/* Card 2: Oscillometric Pulse AC Signal (Violet Wave Accent) */}
              <div className="glass-card flex items-center justify-between gap-2.5 rounded-[18px] px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EFE9FF] text-[#7B4CE2]">
                    <Wind className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-[#60768D]">Osilasi Nadi (AC)</p>
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono-tabular text-base font-bold text-[#111E2E]">
                        {(latestReading?.osilasi ?? 0).toFixed(2)}
                      </span>
                      <span className="text-[10.5px] font-medium text-[#7A90A6]">mmHg</span>
                      <span
                        className={`ml-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          latestReading?.artefak_otot || isFastDeflation
                            ? 'bg-[#FEF2DC] text-[#B36B00]'
                            : isOnline
                              ? 'bg-[#DFF5EC] text-[#0E8A5F]'
                              : 'bg-[#EEF3F9] text-[#60768D]'
                        }`}
                      >
                        {latestReading?.artefak_otot
                          ? 'Otot Tegang'
                          : isFastDeflation
                            ? 'Turun Cepat'
                            : isOnline
                              ? 'Stabil'
                              : 'Standby'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-end">
                  <MiniSparkline values={stats.oscSeries} stroke="#8B5CF6" />
                  <span className="text-[10px] text-[#7A90A6]">{messageRateHz.toFixed(1)} Hz · ESP32</span>
                </div>
              </div>

              {/* Card 3: Cuff Pressure & Active Zone (Sky-Blue Droplet Accent) */}
              <div className="glass-card flex items-center justify-between gap-2.5 rounded-[18px] px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E2F1FF] text-[#1D82EB]">
                    <Droplets className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-[#60768D]">Tekanan Manset</p>
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono-tabular text-base font-bold text-[#111E2E]">
                        {currentPressure.toFixed(1)}
                      </span>
                      <span className="text-[10.5px] font-medium text-[#7A90A6]">/ 170 {unitShort}</span>
                      <span
                        className={`ml-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          latestReading?.sensor_error ||
                          latestReading?.artefak_otot ||
                          isFastDeflation
                            ? 'bg-[#FEF2DC] text-[#B36B00]'
                            : isTriggered || currentPressure >= PRESSURE_LIMIT_MMHG
                              ? 'bg-[#FFE4EC] text-[#D4174E]'
                              : currentPressure >= PRESSURE_ACTIVE_MIN_MMHG
                                ? 'bg-[#E2F1FF] text-[#146FD1]'
                                : 'bg-[#DFF5EC] text-[#0E8A5F]'
                        }`}
                      >
                        {latestReading?.sensor_error
                          ? 'Error Sensor'
                          : latestReading?.artefak_otot
                            ? 'Otot Tegang'
                            : isFastDeflation
                              ? 'Turun Cepat'
                              : isTriggered || currentPressure >= PRESSURE_LIMIT_MMHG
                                ? 'Batas ≥170'
                                : currentPressure >= PRESSURE_ACTIVE_MIN_MMHG
                                  ? 'Aktif 40-169'
                                  : 'Standby <40'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-end">
                  <MiniSparkline values={stats.series} stroke="#1F82EB" />
                  <span className="text-[10px] text-[#7A90A6]">
                    HX710B · {(activeSkala / 1000).toFixed(1)}k
                  </span>
                </div>
              </div>

              {/* Card 4: Live 60s Waveform Chart */}
              <div className="flex-1">
                <PressureChart points={rollingPoints} isCalibrated={device.isCalibrated} />
              </div>
            </div>
          </div>

          {/* Bottom 3 Pastel-Washed Final Result Summary Cards (telemedicine/tensimeter/final_result) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="glass-card relative overflow-hidden rounded-[18px] p-2.5">
              <div
                className="pointer-events-none absolute -bottom-8 -right-8 h-24 w-24 rounded-full bg-[#68C8FF]/25 blur-2xl"
                aria-hidden="true"
              />
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#DCEEFF] text-[#1A78DB]">
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <span className="text-[11px] font-semibold text-[#3C5269]">Tekanan Darah</span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono-tabular text-lg font-bold text-[#111E2E]">
                  {latestFinalResult
                    ? `${Math.round(latestFinalResult.systolic_mmHg)} / ${Math.round(latestFinalResult.diastolic_mmHg)}`
                    : '-- / --'}
                </span>
                <span className="text-[11px] text-[#6B8096]">mmHg</span>
              </div>
              <span
                className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                  ahaBadge ? ahaBadge.className : 'bg-[#EEF3F9] text-[#60768D]'
                }`}
              >
                {ahaBadge ? ahaBadge.label : 'Siaga Ukur'}
              </span>
            </div>

            <div className="glass-card relative overflow-hidden rounded-[18px] p-2.5">
              <div
                className="pointer-events-none absolute -bottom-8 -right-8 h-24 w-24 rounded-full bg-[#FF7EA5]/25 blur-2xl"
                aria-hidden="true"
              />
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#FFE4EC] text-[#D92D63]">
                  <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <span className="text-[11px] font-semibold text-[#3C5269]">Detak Jantung</span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono-tabular text-lg font-bold text-[#111E2E]">
                  {latestFinalResult ? Math.round(latestFinalResult.heart_rate_bpm) : '--'}
                </span>
                <span className="text-[11px] text-[#6B8096]">BPM</span>
              </div>
              <span
                className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                  latestFinalResult
                    ? 'bg-[#DFF5EC] text-[#0E8A5F]'
                    : isTriggered || currentPressure >= PRESSURE_LIMIT_MMHG
                      ? 'bg-[#FFE4EC] text-[#D4174E]'
                      : 'bg-[#EEF3F9] text-[#60768D]'
                }`}
              >
                {latestFinalResult
                  ? `MAP ${Math.round(latestFinalResult.map_mmHg)} mmHg`
                  : isTriggered || currentPressure >= PRESSURE_LIMIT_MMHG
                    ? 'Terpicu ≥170!'
                    : 'Batas 170 mmHg'}
              </span>
            </div>

            <div className="glass-card relative overflow-hidden rounded-[18px] p-2.5">
              <div
                className="pointer-events-none absolute -bottom-8 -right-8 h-24 w-24 rounded-full bg-[#A88BFF]/25 blur-2xl"
                aria-hidden="true"
              />
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#ECE6FF] text-[#6E45D8]">
                  <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <span className="text-[11px] font-semibold text-[#3C5269]">
                  {latestFinalResult ? 'Laju Deflasi' : 'Riwayat Sesi'}
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono-tabular text-lg font-bold text-[#111E2E]">
                  {latestFinalResult
                    ? latestFinalResult.deflation_rate_mmHg_s.toFixed(1)
                    : history.length}
                </span>
                <span className="text-[11px] text-[#6B8096]">
                  {latestFinalResult ? 'mmHg/s' : 'sesi lokal'}
                </span>
              </div>
              <span
                className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                  latestFinalResult
                    ? latestFinalResult.fast_deflation
                      ? 'bg-[#FFE4EC] text-[#D4174E]'
                      : 'bg-[#DFF5EC] text-[#0E8A5F]'
                    : 'bg-[#DFF5EC] text-[#0E8A5F]'
                }`}
              >
                {latestFinalResult
                  ? `${latestFinalResult.fast_deflation ? 'Terlalu Cepat' : 'Aman'} · ${history.length} sesi`
                  : 'Tersimpan'}
              </span>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (5 cols): Tall Vertical 3D Hologram Stage + Floating AI Assistant Quick Bar */}
        <div className="flex flex-col gap-3 lg:col-span-5">
          <div className="flex-1">
            <CyberArmViewport
              pressure={latestReading?.tekanan ?? 0}
              visualState={visualState}
              isTesting={simulationActive}
              onTriggerDemoPulse={triggerSimLimitPulse}
            />
          </div>

          {/* Floating Clean AI Health Assistant Prompt Bar */}
          <form
            onSubmit={handlePromptSubmit}
            className="glass-card rounded-[20px] px-3.5 py-2.5"
          >
            <input
              type="text"
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder='Tanya sesuatu seperti "Apa arti hasil pengukuran terakhir saya?"'
              className="w-full bg-transparent text-xs text-[#111E2E] placeholder:text-[#7A90A6] focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setQuickPrompt('Bagaimana posisi duduk dan pemasangan manset yang benar?')
                  }
                  title="Isi pertanyaan panduan manset"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-[#EDF4FC] text-[#4E647B] transition-colors hover:bg-[#DCEBFA] hover:text-[#186EC8]"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                </button>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDF4FC] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#3C5672]">
                  <Sparkles className="h-3 w-3 text-[#2B8EF8]" aria-hidden="true" />
                  <span>Asisten AI Tele-BP</span>
                </span>
              </div>

              <button
                type="submit"
                className="pill-blue-active inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold text-white transition-transform hover:scale-[1.02]"
              >
                <Send className="h-3 w-3" aria-hidden="true" />
                <span>Tanya</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Bottom Raw Data Serial Monitor & Multi-File CSV Comparison Archive */}
      <RawSerialConsole />
    </div>
  );
}
