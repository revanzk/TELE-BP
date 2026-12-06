import { useState } from 'react';
import { Play, Plug, PlugZap, RotateCcw, Sliders, Square, Trash2, Zap } from 'lucide-react';
import {
  DEFAULT_SKALA_MMHG,
  PRESSURE_GAUGE_MAX_MMHG,
  TOPIC_FINAL_RESULT,
  TOPIC_RAW_PRESSURE,
} from '@/lib/types/telemetry';
import { useTelemetryStore } from '@/stores/telemetryStore';

export function DiagnosticsView() {
  const {
    device,
    latestReading,
    latestFinalResult,
    mqttStatusDetail,
    messageRateHz,
    lostPacketCount,
    malformedPacketCount,
    logs,
    simulationActive,
    simManualMode,
    simManualPressure,
    connectMqtt,
    disconnectMqtt,
    startSimulation,
    stopSimulation,
    setManualSimPressure,
    triggerSimLimitPulse,
    clearLogs,
    setCalibration,
    sendZeroCommand,
  } = useTelemetryStore();

  const [brokerInput, setBrokerInput] = useState(device.brokerUrl);
  const [deviceIdInput, setDeviceIdInput] = useState(device.deviceId);
  const [calInput, setCalInput] = useState(device.calibrationFactor.toString());

  const handleApplyCalibration = () => {
    const val = Number(calInput);
    if (Number.isFinite(val) && val > 0) {
      setCalibration(val, true);
    }
  };

  return (
    <div className="space-y-5">
      {/* Connection & Simulator Controls */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass-card rounded-[24px] p-5">
          <h2 className="text-sm font-bold text-[#111E2E]">Koneksi MQTT WebSocket</h2>
          <p className="mt-0.5 text-xs text-[#60768D]">
            Topik aktif:{' '}
            <code className="rounded bg-[#EAF3FD] px-1.5 py-0.5 font-mono-tabular text-[#186EC8]">
              {TOPIC_RAW_PRESSURE}
            </code>{' '}
            &amp;{' '}
            <code className="rounded bg-[#EAF3FD] px-1.5 py-0.5 font-mono-tabular text-[#186EC8]">
              {TOPIC_FINAL_RESULT}
            </code>
          </p>

          <p className="mt-1.5 text-[11px] font-medium text-[#186EC8]">
            Status: {mqttStatusDetail}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {[
              { label: 'EMQX (broker.emqx.io)', url: 'wss://broker.emqx.io:8084/mqtt' },
              { label: 'HiveMQ (broker.hivemq.com)', url: 'wss://broker.hivemq.com:8884/mqtt' },
            ].map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => {
                  setBrokerInput(preset.url);
                  connectMqtt(preset.url, deviceIdInput);
                }}
                className={`rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition-colors ${
                  brokerInput === preset.url
                    ? 'border-[#1F82EB] bg-[#EAF3FD] text-[#146FD1]'
                    : 'border-[#D3E2F2] bg-white text-[#566B82] hover:bg-[#F2F7FC]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="font-medium text-[#566B82]">URL Broker (ws / wss)</span>
              <input
                type="text"
                value={brokerInput}
                onChange={(e) => setBrokerInput(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D3E2F2] bg-white px-3 py-2 font-mono-tabular text-xs text-[#111E2E] focus:border-[#1F82EB] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-[#566B82]">ID Perangkat</span>
              <input
                type="text"
                value={deviceIdInput}
                onChange={(e) => setDeviceIdInput(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D3E2F2] bg-white px-3 py-2 font-mono-tabular text-xs text-[#111E2E] focus:border-[#1F82EB] focus:outline-none"
              />
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => connectMqtt(brokerInput, deviceIdInput)}
              className="pill-blue-active inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white"
            >
              <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hubungkan Broker</span>
            </button>
            <button
              type="button"
              onClick={disconnectMqtt}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D3E2F2] bg-white px-4 py-2 text-xs font-medium text-[#566B82] hover:bg-[#F2F7FC] hover:text-[#111E2E]"
            >
              <Plug className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Putuskan</span>
            </button>
          </div>
        </section>

        {/* Built-in 4 Hz Demo Simulator & Calibration */}
        <section className="glass-card rounded-[24px] p-5">
          <h2 className="text-sm font-bold text-[#111E2E]">Simulator Telemetri 4 Hz &amp; Kalibrasi</h2>
          <p className="mt-0.5 text-xs text-[#60768D]">
            Uji reaksi hologram 3D, jantung berdenyut, grafik 60 detik, dan pemicu batas tanpa menunggu ESP32.
          </p>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {simulationActive ? (
              <button
                type="button"
                onClick={stopSimulation}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#F5D293] bg-[#FFF5E2] px-4 py-2 text-xs font-semibold text-[#B36B00]"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Hentikan Simulasi</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startSimulation}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0E9F6E] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0B875D]"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Jalankan Simulasi 4 Hz</span>
              </button>
            )}
            <button
              type="button"
              onClick={triggerSimLimitPulse}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#F8BBD0] bg-[#FFF0F5] px-4 py-2 text-xs font-semibold text-[#D4174E] hover:bg-[#FFE3EC]"
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Trigger ≥170 mmHg (3 dtk)</span>
            </button>
          </div>

          {simulationActive && (
            <div className="mt-4 border-t border-[#DCE8F4] pt-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#566B82]">
                  <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Kontrol Tekanan Manual:{' '}
                    <strong className="font-mono-tabular text-[#186EC8]">
                      {(simManualMode ? simManualPressure : latestReading?.tekanan ?? 0).toFixed(1)} mmHg
                    </strong>
                  </span>
                </span>
                {simManualMode && (
                  <button
                    type="button"
                    onClick={() => setManualSimPressure(null)}
                    className="font-semibold text-[#186EC8] underline"
                  >
                    Kembali ke siklus otomatis
                  </button>
                )}
              </div>
              <input
                type="range"
                min={0}
                max={PRESSURE_GAUGE_MAX_MMHG}
                step={1}
                value={simManualMode ? simManualPressure : latestReading?.tekanan ?? 0}
                onChange={(e) => setManualSimPressure(Number(e.target.value))}
                className="mt-2 w-full accent-[#1F82EB]"
                aria-label="Atur tekanan simulasi manual dalam mmHg"
              />
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-[#DCE8F4] pt-3.5">
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">
                <span className="font-medium text-[#566B82]">
                  Trim Kalibrasi (ESP32 SKALA {(latestReading?.skala_mmhg ?? DEFAULT_SKALA_MMHG).toFixed(0)})
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.1"
                  value={calInput}
                  onChange={(e) => setCalInput(e.target.value)}
                  className="mt-1 block w-32 rounded-xl border border-[#D3E2F2] bg-white px-3 py-1.5 font-mono-tabular text-xs text-[#111E2E]"
                />
              </label>
              <button
                type="button"
                onClick={handleApplyCalibration}
                className="rounded-full border border-[#D3E2F2] bg-white px-4 py-1.5 text-xs font-semibold text-[#186EC8] hover:bg-[#EAF3FD]"
              >
                Terapkan
              </button>
            </div>

            <button
              type="button"
              onClick={sendZeroCommand}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#BBDDFB] bg-[#EAF3FD] px-3.5 py-1.5 text-xs font-semibold text-[#146FD1] hover:bg-[#D8EBFC]"
              title="Kirim perintah zero ke ESP32 (telebp/{deviceId}/cmd)"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kalibrasi Nol ESP32 (0.0 mmHg)</span>
            </button>
          </div>
          <p className="mt-2 text-[11px] text-[#60768D]">
            ESP32 mengirim tekanan langsung dalam mmHg (
            <code className="font-mono-tabular">
              SKALA_MMHG = {(latestReading?.skala_mmhg ?? DEFAULT_SKALA_MMHG).toFixed(1)}
            </code>
            ), sehingga pengali web default adalah <code className="font-mono-tabular">1.00×</code>.
          </p>
        </section>
      </div>

      {/* Telemetry Health Counters */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="glass-card rounded-[22px] p-4">
          <div className="text-xs font-medium text-[#60768D]">Laju Pesan</div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#186EC8]">
            {messageRateHz} Hz
          </div>
        </div>
        <div className="glass-card rounded-[22px] p-4">
          <div className="text-xs font-medium text-[#60768D]">Paket Hilang (seq)</div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#D98200]">
            {lostPacketCount}
          </div>
        </div>
        <div className="glass-card rounded-[22px] p-4">
          <div className="text-xs font-medium text-[#60768D]">Payload Rusak</div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#D4174E]">
            {malformedPacketCount}
          </div>
        </div>
        <div className="glass-card rounded-[22px] p-4">
          <div className="text-xs font-medium text-[#60768D]">Versi Firmware</div>
          <div className="mt-1 font-mono-tabular text-lg font-bold text-[#111E2E]">
            {device.firmwareVersion ?? '—'}
          </div>
        </div>
      </div>

      {/* Raw Last Payload + Event Logs */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass-card rounded-[24px] p-5">
          <h3 className="text-sm font-bold text-[#111E2E]">Payload Terakhir</h3>
          <div className="mt-2.5 space-y-3">
            <div>
              <p className="mb-1 text-[11px] font-semibold text-[#566B82]">{TOPIC_RAW_PRESSURE}</p>
              <pre className="overflow-x-auto rounded-2xl border border-[#DCE8F4] bg-[#F4F8FD] p-3 font-mono-tabular text-xs text-[#155FA8]">
                {latestReading ? JSON.stringify(latestReading, null, 2) : '// Belum ada payload raw_pressure'}
              </pre>
            </div>
            <div>
              <p className="mb-1 text-[11px] font-semibold text-[#566B82]">{TOPIC_FINAL_RESULT}</p>
              <pre className="overflow-x-auto rounded-2xl border border-[#DCE8F4] bg-[#F4F8FD] p-3 font-mono-tabular text-xs text-[#155FA8]">
                {latestFinalResult
                  ? JSON.stringify(latestFinalResult, null, 2)
                  : '// Belum ada payload final_result'}
              </pre>
            </div>
          </div>
        </section>

        <section className="glass-card rounded-[24px] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#111E2E]">Log Koneksi &amp; Validasi ({logs.length})</h3>
            <button
              type="button"
              onClick={clearLogs}
              className="inline-flex items-center gap-1 rounded-full bg-[#EEF5FC] px-3 py-1 text-xs font-medium text-[#566B82] hover:bg-[#DCEAF7] hover:text-[#111E2E]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Bersihkan
            </button>
          </div>
          <div className="mt-2.5 max-h-60 space-y-1.5 overflow-y-auto rounded-2xl border border-[#DCE8F4] bg-[#F4F8FD] p-3 font-mono-tabular text-[11px]">
            {logs.length === 0 ? (
              <p className="text-[#7A90A6]">Belum ada catatan log.</p>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="border-b border-[#E3EDF7] pb-1 last:border-b-0">
                  <span className="text-[#7A90A6]">
                    [{new Date(entry.timestamp).toLocaleTimeString('id-ID')}]
                  </span>{' '}
                  <span
                    className={
                      entry.level === 'error'
                        ? 'font-semibold text-[#D4174E]'
                        : entry.level === 'warn'
                          ? 'font-semibold text-[#B36B00]'
                          : 'font-semibold text-[#186EC8]'
                    }
                  >
                    {entry.category}
                  </span>
                  : <span className="text-[#1E3147]">{entry.message}</span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
