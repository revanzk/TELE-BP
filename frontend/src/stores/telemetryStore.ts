import { create } from 'zustand';
import {
  buildMeasurementCsv,
  buildRawSnapshotCsv,
  downloadCsvFile,
  saveCsvToBackend,
  type RawStreamEntry,
  type SavedCsvExport,
} from '@/lib/export/csv';
import { TeleBpMqttClient } from '@/lib/mqtt/client';
import {
  validateFinalResultPayload,
  validateTelemetryPayload,
} from '@/lib/mqtt/validator';
import {
  DEFAULT_DEVICE_ID,
  PRESSURE_ACTIVE_MIN_MMHG,
  PRESSURE_LIMIT_MMHG,
  type ConnectionStatus,
  type CyberArmVisualState,
  type DeviceState,
  type DiagnosticCategory,
  type DiagnosticLevel,
  type DiagnosticLog,
  type FinalMeasurementResult,
  type TelemetryReading,
} from '@/lib/types/telemetry';

export interface RollingPoint {
  t: number; // epoch seconds for uPlot
  p: number; // pressure in mmHg (or calibrated trim)
  osc?: number; // AC arterial oscillation x10 from ESP32
  limit: boolean;
}

const MAX_LOG_ENTRIES = 500;
const MAX_RAW_STREAM_ENTRIES = 400;
const MAX_CSV_EXPORTS = 50;
const CSV_STORAGE_KEY = 'telebp_csv_exports_v1';
const ROLLING_WINDOW_SECONDS = 60;
const OFFLINE_TIMEOUT_MS = 3000;

function loadSavedCsvExports(): SavedCsvExport[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CSV_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedCsvExport[]).slice(0, MAX_CSV_EXPORTS) : [];
  } catch {
    return [];
  }
}

function persistSavedCsvExports(items: SavedCsvExport[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CSV_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_CSV_EXPORTS)));
  } catch {
    // Ignore quota / storage access errors
  }
}

const defaultBrokerUrl = 'wss://broker.emqx.io:8084/mqtt';

const mqttClient = new TeleBpMqttClient();

// Frame-batched queue so 4 Hz (or bursts) never trigger redundant React renders
let pendingReadings: TelemetryReading[] = [];
let rafHandle: number | null = null;
let watchdogTimer: ReturnType<typeof setInterval> | null = null;
let simTimer: ReturnType<typeof setInterval> | null = null;
let simPhase = 0;
let simSeq = 1;
let manualPumpTarget: number | null = null;
let fallbackResultTimer: ReturnType<typeof setTimeout> | null = null;
let runPeakPressure = 0;

interface TelemetryStoreState {
  device: DeviceState;
  latestReading: TelemetryReading | null;
  latestFinalResult: FinalMeasurementResult | null;
  rollingPoints: RollingPoint[];
  messageRateHz: number;
  lostPacketCount: number;
  malformedPacketCount: number;
  lastSeq: number | null;
  logs: DiagnosticLog[];
  rawStreamEntries: RawStreamEntry[];
  activeRunSamples: RawStreamEntry[];
  csvExports: SavedCsvExport[];
  autoDownloadCsv: boolean;
  checkupStatus: 'idle' | 'running' | 'completed' | 'stopped';
  pausedPacketCount: number;
  mqttStatusDetail: string;
  simulationActive: boolean;
  simManualMode: boolean;
  simManualPressure: number;
  visualState: CyberArmVisualState;

  // Actions
  connectMqtt: (brokerUrl?: string, deviceId?: string) => void;
  disconnectMqtt: () => void;
  startCheckup: () => void;
  stopCheckup: () => void;
  startSimulation: () => void;
  stopSimulation: () => void;
  setManualSimPressure: (pressure: number | null) => void;
  triggerSimLimitPulse: () => void;
  ingestRawPayload: (rawText: string) => void;
  ingestFinalResultRaw: (rawText: string) => void;
  clearLogs: () => void;
  clearRawStream: () => void;
  setAutoDownloadCsv: (enabled: boolean) => void;
  deleteCsvExport: (id: string) => void;
  clearCsvExports: () => void;
  exportCurrentRawSnapshot: () => void;
  setCalibration: (factor: number, isCalibrated: boolean) => void;
  sendZeroCommand: () => void;
}

function makeLog(
  level: DiagnosticLevel,
  category: DiagnosticCategory,
  message: string,
  rawPayload?: string,
): DiagnosticLog {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
    level,
    category,
    message,
    rawPayload,
  };
}

function computeVisualState(
  deviceOnline: boolean,
  reading: TelemetryReading | null,
  simulationActive: boolean,
): CyberArmVisualState {
  if (!deviceOnline && !simulationActive) return 'offline';
  if (!reading) return 'standby';
  if (
    reading.sensor_error ||
    reading.artefak_otot ||
    reading.fast_deflation ||
    reading.zona === 'sensor_error' ||
    reading.zona === 'artefak_otot' ||
    reading.zona === 'deflasi_cepat'
  ) {
    return 'signal_degraded';
  }
  if (reading.batas_tercapai || reading.tekanan >= PRESSURE_LIMIT_MMHG) {
    return 'triggered_limit';
  }
  if (reading.tekanan >= PRESSURE_ACTIVE_MIN_MMHG || reading.zona === 'aktif') {
    return 'active_inflating';
  }
  return 'standby';
}

function clearFallbackTimer(): void {
  if (fallbackResultTimer) {
    clearTimeout(fallbackResultTimer);
    fallbackResultTimer = null;
  }
}

function clearPendingRaf(): void {
  pendingReadings = [];
  if (rafHandle !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(rafHandle);
  }
  rafHandle = null;
}

function classifyAhaStatus(
  sys: number,
  dia: number,
  ototTegang: boolean,
  terlaluCepat: boolean,
): string {
  if (ototTegang) return 'INVALID_ARTIFACT';
  if (terlaluCepat) return 'INVALID_FAST_DEFLATION';
  if (sys > 180 || dia > 120) return 'HYPERTENSIVE_CRISIS';
  if (sys >= 140 || dia >= 90) return 'HYPERTENSION_STAGE_2';
  if ((sys >= 130 && sys <= 139) || (dia >= 80 && dia <= 89)) return 'HYPERTENSION_STAGE_1';
  if (sys >= 120 && sys <= 129 && dia < 80) return 'ELEVATED';
  return 'NORMAL';
}

function computeFallbackOscilloResult(
  samples: RawStreamEntry[],
  deviceId: string,
): string {
  const rawSamples = samples.filter((s) => s.topic === 'raw_pressure' && s.mmHg !== undefined);
  let peakIdx = 0;
  let peakMmHg = 0;
  for (let i = 0; i < rawSamples.length; i++) {
    const p = rawSamples[i].mmHg ?? 0;
    if (p > peakMmHg) {
      peakMmHg = p;
      peakIdx = i;
    }
  }

  const deflSamples = rawSamples.slice(peakIdx);
  const startDeflTs = deflSamples[0]?.timestamp ?? Date.now();
  const endDeflTs = deflSamples[deflSamples.length - 1]?.timestamp ?? startDeflTs;
  const durasiDetik = Math.max(0.5, (endDeflTs - startDeflTs) / 1000);
  const lajuRata = Number(((peakMmHg - 45) / durasiDetik).toFixed(1));

  const artefakCount = deflSamples.filter((s) => s.muscleContraction).length;
  const ototTegang = artefakCount >= 5;
  const terlaluCepat = durasiDetik < 22.0 || lajuRata > 5.5;

  // Detect positive oscillometric peaks matching revised ESP32 sketch (osc > 0.22, < -0.05, <= 2.8, 460 ms)
  const peaks: { p: number; amp: number; t: number }[] = [];
  let rising = false;
  let localMaxOsc = 0;
  let localMaxP = 0;
  let lastPeakT = 0;

  for (const s of deflSamples) {
    const p = s.mmHg ?? 0;
    const osc = s.osc ?? 0;
    if (s.timestamp - startDeflTs <= 1500 || s.muscleContraction) {
      rising = false;
      continue;
    }
    if (osc > 0.22) {
      if (!rising) {
        rising = true;
        localMaxOsc = osc;
        localMaxP = p;
      } else if (osc > localMaxOsc) {
        localMaxOsc = osc;
        localMaxP = p;
      }
    } else if (rising && osc < -0.05) {
      rising = false;
      if (localMaxOsc <= 2.8 && s.timestamp - lastPeakT > 460) {
        peaks.push({ p: localMaxP, amp: localMaxOsc, t: s.timestamp });
        lastPeakT = s.timestamp;
      }
    }
  }

  let sysFinal: number;
  let diaFinal: number;
  let mapVal: number;
  let bpmFinal: number;
  let finalTooFast = terlaluCepat;

  if (peaks.length < 4) {
    mapVal = Math.min(115, Math.max(75, Math.round(peakMmHg * 0.56)));
    sysFinal = mapVal + 28;
    diaFinal = mapVal - 18;
    bpmFinal = 80;
    finalTooFast = true;
  } else {
    // 1. 3-point moving average envelope smoothing (0.25 / 0.50 / 0.25)
    const smoothAmp = peaks.map((pk, i) => {
      const prevA = i > 0 ? peaks[i - 1].amp : pk.amp;
      const nextA = i < peaks.length - 1 ? peaks[i + 1].amp : pk.amp;
      return prevA * 0.25 + pk.amp * 0.5 + nextA * 0.25;
    });

    // 2. Find MAP in 75..125 mmHg (fallback 60..155 mmHg)
    let idxMax = -1;
    let maxAmp = 0;
    for (let i = 0; i < peaks.length; i++) {
      if (peaks[i].p >= 75 && peaks[i].p <= 125 && smoothAmp[i] > maxAmp) {
        maxAmp = smoothAmp[i];
        idxMax = i;
      }
    }
    if (idxMax === -1) {
      for (let i = 0; i < peaks.length; i++) {
        if (peaks[i].p >= 60 && peaks[i].p <= 155 && smoothAmp[i] > maxAmp) {
          maxAmp = smoothAmp[i];
          idxMax = i;
        }
      }
    }
    if (idxMax === -1) idxMax = Math.floor(peaks.length / 2);

    const mapPressure = peaks[idxMax].p;

    // 3. SBP (ratio 0.55 above MAP, <= 175 mmHg)
    let sysPressure = mapPressure + 28;
    for (let i = idxMax; i >= 0; i--) {
      if (peaks[i].p <= 175 && smoothAmp[i] <= maxAmp * 0.55) {
        sysPressure = peaks[i].p;
        break;
      }
    }

    // 4. DBP (ratio 0.74 below MAP, <= map - 8 mmHg)
    let diaPressure = mapPressure - 14;
    for (let i = idxMax + 1; i < peaks.length; i++) {
      if (peaks[i].p <= mapPressure - 8 && smoothAmp[i] <= maxAmp * 0.74) {
        diaPressure = peaks[i].p;
        break;
      }
    }

    sysFinal = Math.min(220, Math.max(85, Math.round(sysPressure)));
    diaFinal = Math.min(120, Math.max(50, Math.round(diaPressure)));
    if (sysFinal - diaFinal < 35) {
      diaFinal = Math.min(110, Math.max(55, sysFinal - 48));
    }
    mapVal = Math.round(mapPressure);

    let totalDt = 0;
    let countDt = 0;
    for (let i = 1; i < peaks.length; i++) {
      const dt = peaks[i].t - peaks[i - 1].t;
      if (dt >= 350 && dt <= 1400) {
        totalDt += dt;
        countDt++;
      }
    }
    bpmFinal = countDt > 0 ? Math.round(60000 / (totalDt / countDt)) : 80;
  }

  return JSON.stringify({
    device_id: deviceId,
    systolic_mmHg: sysFinal,
    diastolic_mmHg: diaFinal,
    heart_rate_bpm: bpmFinal,
    map_mmHg: mapVal,
    muscle_contraction: ototTegang,
    fast_deflation: finalTooFast,
    deflation_rate_mmHg_s: Math.max(0, lajuRata),
    status: classifyAhaStatus(sysFinal, diaFinal, ototTegang, finalTooFast),
  });
}

export const useTelemetryStore = create<TelemetryStoreState>((set, get) => {
  const pushLog = (log: DiagnosticLog) => {
    set((state) => ({
      logs: [log, ...state.logs].slice(0, MAX_LOG_ENTRIES),
    }));
  };

  const flushPendingReadings = () => {
    rafHandle = null;
    if (pendingReadings.length === 0) return;

    const batch = pendingReadings;
    pendingReadings = [];

    set((state) => {
      const factor = state.device.isCalibrated ? state.device.calibrationFactor : 1;
      const nowSec = Date.now() / 1000;
      const cutoff = nowSec - ROLLING_WINDOW_SECONDS;

      const appended: RollingPoint[] = batch.map((r) => ({
        t: r.receivedAt / 1000,
        p: Number((r.tekanan * factor).toFixed(2)),
        osc: r.osilasi ?? 0,
        limit: r.batas_tercapai,
      }));

      const nextPoints = [...state.rollingPoints, ...appended].filter((pt) => pt.t >= cutoff);
      const last = batch[batch.length - 1];
      const scaledLast: TelemetryReading = {
        ...last,
        tekanan: Number((last.tekanan * factor).toFixed(2)),
      };
      const recent1s = nextPoints.filter((pt) => pt.t >= nowSec - 1).length;
      const deviceOnline = state.device.lwtStatus !== 'offline';

      const extraLogs: DiagnosticLog[] = [];
      if (last.sensor_error && !state.latestReading?.sensor_error) {
        extraLogs.push(makeLog('error', 'device', 'ESP32 melaporkan error sensor HX710B (cek pin SCK 19 / OUT 18)'));
      }
      if (last.artefak_otot && !state.latestReading?.artefak_otot) {
        extraLogs.push(makeLog('warn', 'device', 'Terdeteksi artefak kontraksi otot / gerakan lengan'));
      }
      if (last.fast_deflation && !state.latestReading?.fast_deflation) {
        extraLogs.push(
          makeLog('warn', 'device', 'Peringatan: laju turun tekanan terlalu cepat (> 6.5 mmHg/dtk)'),
        );
      }

      return {
        latestReading: scaledLast,
        rollingPoints: nextPoints,
        messageRateHz: recent1s,
        device: {
          ...state.device,
          deviceId: last.device_id ?? state.device.deviceId,
          deviceOnline,
          lastSeenAt: last.receivedAt,
          firmwareVersion: last.fw ?? state.device.firmwareVersion,
        },
        visualState: computeVisualState(deviceOnline, scaledLast, state.simulationActive),
        logs: extraLogs.length > 0 ? [...extraLogs, ...state.logs].slice(0, MAX_LOG_ENTRIES) : state.logs,
      };
    });
  };

  const ensureWatchdog = () => {
    if (watchdogTimer) return;
    watchdogTimer = setInterval(() => {
      const state = get();
      if (state.simulationActive) return;
      if (state.device.deviceOnline && state.device.lastSeenAt !== null) {
        if (Date.now() - state.device.lastSeenAt > OFFLINE_TIMEOUT_MS) {
          const brokerConnected = state.device.connectionStatus === 'connected';
          set((s) => ({
            device: { ...s.device, deviceOnline: false },
            messageRateHz: 0,
            visualState: brokerConnected ? 'standby' : 'offline',
          }));
        }
      }
    }, 1000);
  };

  return {
    device: {
      deviceId: DEFAULT_DEVICE_ID,
      brokerUrl: defaultBrokerUrl,
      connectionStatus: 'disconnected',
      deviceOnline: false,
      lwtStatus: 'unknown',
      lastSeenAt: null,
      firmwareVersion: null,
      isCalibrated: true,
      calibrationFactor: 1.0,
    },
    latestReading: null,
    latestFinalResult: null,
    rollingPoints: [],
    messageRateHz: 0,
    lostPacketCount: 0,
    malformedPacketCount: 0,
    lastSeq: null,
    logs: [],
    rawStreamEntries: [],
    activeRunSamples: [],
    csvExports: loadSavedCsvExports(),
    autoDownloadCsv: true,
    checkupStatus: 'idle',
    pausedPacketCount: 0,
    mqttStatusDetail: 'Belum terhubung ke broker',
    simulationActive: false,
    simManualMode: false,
    simManualPressure: 0,
    visualState: 'offline',

    connectMqtt: (brokerUrl, deviceId) => {
      const current = get().device;
      const rawBroker = brokerUrl?.trim() || current.brokerUrl;
      const targetBroker =
        rawBroker === 'ws://broker.emqx.io:8083/mqtt'
          ? 'wss://broker.emqx.io:8084/mqtt'
          : rawBroker === 'ws://broker.hivemq.com:8000/mqtt'
            ? 'wss://broker.hivemq.com:8884/mqtt'
            : rawBroker;
      const targetDevice = deviceId?.trim() || current.deviceId;

      if (get().simulationActive) {
        get().stopSimulation();
      }

      ensureWatchdog();
      set((s) => ({
        device: {
          ...s.device,
          brokerUrl: targetBroker,
          deviceId: targetDevice,
          lwtStatus: 'unknown',
        },
      }));

      mqttClient.connect(targetBroker, targetDevice, {
        onStatusChange: (status: ConnectionStatus, detail?: string) => {
          set((s) => ({
            mqttStatusDetail: detail ?? s.mqttStatusDetail,
            device: {
              ...s.device,
              connectionStatus: status,
              deviceOnline: status === 'connected' ? s.device.deviceOnline : false,
            },
            visualState:
              status === 'connected'
                ? computeVisualState(true, s.latestReading, false)
                : 'offline',
          }));
          if (detail) {
            pushLog(makeLog(status === 'error' ? 'error' : 'info', 'mqtt', detail));
          }
        },
        onTelemetryRaw: (rawPayload: string) => {
          get().ingestRawPayload(rawPayload);
        },
        onFinalResultRaw: (rawPayload: string) => {
          get().ingestFinalResultRaw(rawPayload);
        },
        onLwtStatus: (lwt) => {
          set((s) => ({
            device: {
              ...s.device,
              lwtStatus: lwt,
              deviceOnline: lwt === 'online' ? s.device.deviceOnline : false,
            },
            visualState: lwt === 'offline' ? 'offline' : s.visualState,
          }));
          pushLog(
            makeLog(
              lwt === 'offline' ? 'warn' : 'info',
              'device',
              `Status LWT perangkat: ${lwt}`,
            ),
          );
        },
      });
    },

    disconnectMqtt: () => {
      clearFallbackTimer();
      runPeakPressure = 0;
      mqttClient.disconnect();
      set((s) => ({
        mqttStatusDetail: 'Koneksi MQTT diputus oleh pengguna',
        device: {
          ...s.device,
          connectionStatus: 'disconnected',
          deviceOnline: false,
        },
        messageRateHz: 0,
        visualState: s.simulationActive ? s.visualState : 'offline',
      }));
      pushLog(makeLog('info', 'mqtt', 'Koneksi MQTT diputus oleh pengguna'));
    },

    startCheckup: () => {
      clearFallbackTimer();
      runPeakPressure = 0;
      if (simTimer) {
        clearInterval(simTimer);
        simTimer = null;
      }
      manualPumpTarget = null;
      clearPendingRaf();

      const { device } = get();
      set({
        simulationActive: false,
        simManualMode: false,
        checkupStatus: 'running',
        pausedPacketCount: 0,
        activeRunSamples: [],
        rollingPoints: [],
        latestFinalResult: null,
      });

      if (
        device.connectionStatus !== 'connected' &&
        device.connectionStatus !== 'connecting' &&
        device.connectionStatus !== 'reconnecting'
      ) {
        get().connectMqtt();
      }

      pushLog(
        makeLog(
          'info',
          'device',
          'Pengecekan dimulai — silakan pompa manset hingga 170 mmHg lalu biarkan mengempis.',
        ),
      );
    },

    stopCheckup: () => {
      clearFallbackTimer();
      runPeakPressure = 0;
      const wasSim = get().simulationActive;
      if (simTimer) {
        clearInterval(simTimer);
        simTimer = null;
      }
      manualPumpTarget = null;
      clearPendingRaf();

      set((s) => ({
        simulationActive: false,
        simManualMode: false,
        checkupStatus: 'stopped',
        pausedPacketCount: 0,
        messageRateHz: 0,
        device: {
          ...s.device,
          connectionStatus: wasSim ? 'disconnected' : s.device.connectionStatus,
          deviceOnline: false,
        },
        visualState: wasSim
          ? 'offline'
          : s.device.connectionStatus === 'connected'
            ? 'standby'
            : 'offline',
      }));

      pushLog(makeLog('info', 'device', 'Pengecekan dihentikan oleh pengguna.'));
    },

    ingestRawPayload: (rawText: string) => {
      const currentStatus = get().checkupStatus;
      if (currentStatus === 'completed' || currentStatus === 'stopped') {
        set((s) => ({ pausedPacketCount: s.pausedPacketCount + 1 }));
        return;
      }
      const { lastSeq } = get();
      const result = validateTelemetryPayload(rawText, lastSeq);

      if (!result.ok) {
        set((s) => ({
          malformedPacketCount: s.malformedPacketCount + 1,
          logs: [makeLog('error', 'schema', result.error, result.rawText), ...s.logs].slice(
            0,
            MAX_LOG_ENTRIES,
          ),
        }));
        return;
      }

      if (result.lostPackets > 0) {
        set((s) => ({
          lostPacketCount: s.lostPacketCount + result.lostPackets,
          logs: [
            makeLog(
              'warn',
              'sequence',
              `Terdeteksi ${result.lostPackets} paket hilang (seq ${lastSeq} → ${result.reading.seq})`,
            ),
            ...s.logs,
          ].slice(0, MAX_LOG_ENTRIES),
        }));
      }

      if (typeof result.reading.seq === 'number') {
        set({ lastSeq: result.reading.seq });
      }

      const reading = result.reading;
      const streamEntry: RawStreamEntry = {
        id: `${reading.receivedAt}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: reading.receivedAt,
        topic: 'raw_pressure',
        rawText,
        deviceId: reading.device_id ?? get().device.deviceId,
        mmHg: reading.tekanan,
        osc: reading.osilasi ?? 0,
        muscleContraction: Boolean(reading.artefak_otot),
        fastDeflation: Boolean(reading.fast_deflation),
      };

      if (reading.tekanan > runPeakPressure) {
        runPeakPressure = reading.tekanan;
      }

      set((s) => ({
        checkupStatus: s.checkupStatus === 'idle' ? 'running' : s.checkupStatus,
        rawStreamEntries: [...s.rawStreamEntries, streamEntry].slice(-MAX_RAW_STREAM_ENTRIES),
        activeRunSamples: [...s.activeRunSamples, streamEntry],
      }));

      // Debounced 2.5s silence fallback if ESP32 exited DEFLATION (<= 45 mmHg -> STANDBY)
      // after inflating >= 145 mmHg (last raw_pressure packet is typically ~45.1..52 mmHg).
      if (!get().simulationActive && runPeakPressure >= 145 && reading.tekanan <= 52.0) {
        clearFallbackTimer();
        fallbackResultTimer = setTimeout(() => {
          fallbackResultTimer = null;
          const st = get();
          if (st.checkupStatus === 'running' && !st.simulationActive) {
            const computedJson = computeFallbackOscilloResult(
              st.activeRunSamples,
              st.device.deviceId,
            );
            st.ingestFinalResultRaw(computedJson);
          }
        }, 2500);
      } else if (reading.tekanan > 52.0) {
        clearFallbackTimer();
      }

      pendingReadings.push(reading);
      if (rafHandle === null) {
        if (typeof window !== 'undefined' && window.requestAnimationFrame) {
          rafHandle = window.requestAnimationFrame(flushPendingReadings);
        } else {
          flushPendingReadings();
        }
      }
    },

    ingestFinalResultRaw: (rawText: string) => {
      const currentStatus = get().checkupStatus;
      if (currentStatus === 'completed' || currentStatus === 'stopped') {
        set((s) => ({ pausedPacketCount: s.pausedPacketCount + 1 }));
        return;
      }
      clearFallbackTimer();
      runPeakPressure = 0;
      const res = validateFinalResultPayload(rawText);
      if (!res.ok) {
        set((s) => ({
          malformedPacketCount: s.malformedPacketCount + 1,
          logs: [makeLog('error', 'schema', res.error, res.rawText), ...s.logs].slice(
            0,
            MAX_LOG_ENTRIES,
          ),
        }));
        return;
      }

      const r = res.result;
      const isInvalid = r.status.startsWith('INVALID_') || r.muscle_contraction || r.fast_deflation;
      const logEntry = makeLog(
        isInvalid ? 'warn' : 'info',
        'device',
        `Hasil Akhir (${r.status}): ${r.systolic_mmHg}/${r.diastolic_mmHg} mmHg · HR ${r.heart_rate_bpm} BPM · MAP ${r.map_mmHg} · Turun ${r.deflation_rate_mmHg_s.toFixed(1)} mmHg/s`,
        rawText,
      );

      const finalEntry: RawStreamEntry = {
        id: `${r.receivedAt}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: r.receivedAt,
        topic: 'final_result',
        rawText,
        deviceId: r.device_id ?? get().device.deviceId,
        finalResult: r,
      };

      const currentSamples = get().activeRunSamples;
      const { filename, csvContent } = buildMeasurementCsv(currentSamples, r);
      const exportId = `csv-${r.receivedAt}-${Math.random().toString(36).slice(2, 7)}`;
      const newExport: SavedCsvExport = {
        id: exportId,
        filename,
        createdAt: r.receivedAt,
        deviceId: r.device_id ?? get().device.deviceId,
        sampleCount: currentSamples.length,
        systolic: Math.round(r.systolic_mmHg),
        diastolic: Math.round(r.diastolic_mmHg),
        heartRate: Math.round(r.heart_rate_bpm),
        map: Math.round(r.map_mmHg),
        deflationRate: Number(r.deflation_rate_mmHg_s.toFixed(1)),
        status: r.status,
        csvContent,
        savedToDisk: false,
      };

      const updatedExports = [newExport, ...get().csvExports].slice(0, MAX_CSV_EXPORTS);
      persistSavedCsvExports(updatedExports);

      const wasSim = get().simulationActive;
      if (simTimer) {
        clearInterval(simTimer);
        simTimer = null;
      }
      manualPumpTarget = null;
      clearPendingRaf();

      const standbyReading: TelemetryReading = {
        device_id: r.device_id ?? get().device.deviceId,
        tekanan: 0,
        selisih_raw: 0,
        batas_tercapai: false,
        osilasi: 0,
        artefak_otot: false,
        fast_deflation: false,
        sensor_error: false,
        zona: 'standby',
        led_h1: true,
        led_h2: false,
        led_m: false,
        receivedAt: r.receivedAt,
      };

      set((s) => ({
        latestFinalResult: r,
        latestReading: standbyReading,
        checkupStatus: 'completed',
        pausedPacketCount: 0,
        simulationActive: false,
        simManualMode: false,
        messageRateHz: 0,
        rawStreamEntries: [...s.rawStreamEntries, finalEntry].slice(-MAX_RAW_STREAM_ENTRIES),
        activeRunSamples: [],
        csvExports: updatedExports,
        device: {
          ...s.device,
          deviceId: r.device_id ?? s.device.deviceId,
          connectionStatus: wasSim ? 'disconnected' : s.device.connectionStatus,
          deviceOnline: false,
          lastSeenAt: r.receivedAt,
        },
        visualState: wasSim
          ? 'offline'
          : s.device.connectionStatus === 'connected'
            ? 'standby'
            : 'offline',
        logs: [
          makeLog(
            'info',
            'device',
            `Pengecekan selesai — CSV dibuat: ${filename} (${currentSamples.length} sampel raw + hasil akhir)`,
          ),
          logEntry,
          ...s.logs,
        ].slice(0, MAX_LOG_ENTRIES),
      }));

      if (get().autoDownloadCsv) {
        downloadCsvFile(filename, csvContent);
      }

      void saveCsvToBackend(filename, csvContent).then((diskRes) => {
        if (!diskRes.ok) return;
        set((s) => {
          const next = s.csvExports.map((item) =>
            item.id === exportId
              ? { ...item, savedToDisk: true, diskPath: diskRes.path }
              : item,
          );
          persistSavedCsvExports(next);
          return {
            csvExports: next,
            logs: [
              makeLog('info', 'device', `File CSV tersimpan di folder backend: ${filename}`),
              ...s.logs,
            ].slice(0, MAX_LOG_ENTRIES),
          };
        });
      });
    },

    startSimulation: () => {
      clearFallbackTimer();
      runPeakPressure = 0;
      if (simTimer) clearInterval(simTimer);
      mqttClient.disconnect();
      simPhase = 0;
      simSeq = 1;
      manualPumpTarget = null;

      set((s) => ({
        simulationActive: true,
        simManualMode: false,
        checkupStatus: 'running',
        pausedPacketCount: 0,
        activeRunSamples: [],
        rollingPoints: [],
        latestFinalResult: null,
        device: {
          ...s.device,
          connectionStatus: 'connected',
          deviceOnline: true,
          lwtStatus: 'online',
          firmwareVersion: 'ESP32-EMQX-Sim',
        },
      }));
      pushLog(
        makeLog(
          'info',
          'device',
          'Mode Simulasi 4 Hz diaktifkan (format EMQX raw_pressure & final_result)',
        ),
      );

      simTimer = setInterval(() => {
        let pressure: number;
        let osilasi: number;
        let emitFinalResult = false;
        if (manualPumpTarget !== null) {
          const jitter = Math.sin(Date.now() / 120) * 1.4;
          pressure = Math.max(0, manualPumpTarget + jitter);
          osilasi =
            pressure >= PRESSURE_ACTIVE_MIN_MMHG ? Math.sin(Date.now() / 180) * 1.45 : 0.05;
        } else {
          const cycle = simPhase % 64;
          if (cycle < 22) {
            const stepBump = cycle % 3 === 0 ? 9.0 : 3.5;
            pressure = Math.min(182, (cycle / 22) * 172 + stepBump);
            osilasi = (cycle % 3 === 0 ? 1.2 : 0.4) * (cycle / 22);
          } else if (cycle < 28) {
            pressure = 176 + Math.sin(cycle) * 3.0;
            osilasi = Math.sin(cycle * 1.7) * 0.85;
          } else if (cycle < 56) {
            const progress = (cycle - 28) / 28;
            const pulse = Math.sin(cycle * 2.1) * 1.9 * Math.sin(progress * Math.PI);
            pressure = Math.max(42.0, 175.0 * (1 - progress * 0.76) + pulse * 0.22);
            osilasi = pulse;
          } else {
            if (cycle === 56) {
              emitFinalResult = true;
            }
            pressure = 0.4 + Math.random() * 0.8;
            osilasi = Math.sin(cycle) * 0.04;
          }
          simPhase += 1;
        }

        const clamped = Number(pressure.toFixed(1));
        const oscRounded = Number(osilasi.toFixed(2));
        const muscleContraction =
          clamped > PRESSURE_ACTIVE_MIN_MMHG && Math.abs(oscRounded) > 4.5;

        const payload = JSON.stringify({
          device_id: get().device.deviceId || DEFAULT_DEVICE_ID,
          mmHg: clamped,
          osc: oscRounded,
          muscle_contraction: muscleContraction,
          fast_deflation: false,
        });
        simSeq += 1;
        get().ingestRawPayload(payload);

        if (emitFinalResult) {
          const sbp = 116 + Math.floor(Math.random() * 10);
          const dbp = 74 + Math.floor(Math.random() * 8);
          const hr = 70 + Math.floor(Math.random() * 10);
          const mapVal = Math.round(dbp + (sbp - dbp) / 3);
          const rate = Number((2.2 + Math.random() * 0.8).toFixed(1));
          const status = sbp >= 120 ? 'ELEVATED' : 'NORMAL';
          get().ingestFinalResultRaw(
            JSON.stringify({
              device_id: get().device.deviceId || DEFAULT_DEVICE_ID,
              systolic_mmHg: sbp,
              diastolic_mmHg: dbp,
              heart_rate_bpm: hr,
              map_mmHg: mapVal,
              muscle_contraction: false,
              fast_deflation: false,
              deflation_rate_mmHg_s: rate,
              status,
            }),
          );
        }
      }, 250);
    },

    stopSimulation: () => {
      if (simTimer) {
        clearInterval(simTimer);
        simTimer = null;
      }
      manualPumpTarget = null;
      set((s) => ({
        simulationActive: false,
        simManualMode: false,
        checkupStatus: s.checkupStatus === 'running' ? 'idle' : s.checkupStatus,
        device: {
          ...s.device,
          connectionStatus: 'disconnected',
          deviceOnline: false,
        },
        messageRateHz: 0,
        visualState: 'offline',
      }));
      pushLog(makeLog('info', 'device', 'Mode Simulasi 4 Hz dihentikan'));
    },

    setManualSimPressure: (pressure) => {
      manualPumpTarget = pressure;
      set({
        simManualMode: pressure !== null,
        simManualPressure: pressure ?? 0,
      });
    },

    triggerSimLimitPulse: () => {
      if (!get().simulationActive) {
        get().startSimulation();
      }
      manualPumpTarget = 176.0;
      set({ simManualMode: true, simManualPressure: 176.0 });
      setTimeout(() => {
        if (manualPumpTarget === 176.0) {
          manualPumpTarget = null;
          set({ simManualMode: false });
        }
      }, 3000);
    },

    clearLogs: () => set({ logs: [] }),

    clearRawStream: () => set({ rawStreamEntries: [], activeRunSamples: [] }),

    setAutoDownloadCsv: (enabled) => set({ autoDownloadCsv: enabled }),

    deleteCsvExport: (id) =>
      set((s) => {
        const next = s.csvExports.filter((item) => item.id !== id);
        persistSavedCsvExports(next);
        return { csvExports: next };
      }),

    clearCsvExports: () => {
      persistSavedCsvExports([]);
      set({ csvExports: [] });
    },

    exportCurrentRawSnapshot: () => {
      const { activeRunSamples, device, autoDownloadCsv } = get();
      if (activeRunSamples.length === 0) return;

      const { filename, csvContent } = buildRawSnapshotCsv(activeRunSamples, device.deviceId);
      const now = Date.now();
      const exportId = `csv-snap-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const newExport: SavedCsvExport = {
        id: exportId,
        filename,
        createdAt: now,
        deviceId: device.deviceId,
        sampleCount: activeRunSamples.length,
        systolic: null,
        diastolic: null,
        heartRate: null,
        map: null,
        deflationRate: null,
        status: 'SNAPSHOT_RAW',
        csvContent,
        savedToDisk: false,
      };

      const updatedExports = [newExport, ...get().csvExports].slice(0, MAX_CSV_EXPORTS);
      persistSavedCsvExports(updatedExports);
      set((s) => ({
        csvExports: updatedExports,
        logs: [
          makeLog('info', 'device', `Snapshot CSV dibuat: ${filename} (${activeRunSamples.length} sampel)`),
          ...s.logs,
        ].slice(0, MAX_LOG_ENTRIES),
      }));

      if (autoDownloadCsv) {
        downloadCsvFile(filename, csvContent);
      }

      void saveCsvToBackend(filename, csvContent).then((diskRes) => {
        if (!diskRes.ok) return;
        set((s) => {
          const next = s.csvExports.map((item) =>
            item.id === exportId
              ? { ...item, savedToDisk: true, diskPath: diskRes.path }
              : item,
          );
          persistSavedCsvExports(next);
          return { csvExports: next };
        });
      });
    },

    setCalibration: (factor, isCalibrated) => {
      set((s) => ({
        device: {
          ...s.device,
          calibrationFactor: factor,
          isCalibrated,
        },
      }));
      pushLog(
        makeLog(
          'info',
          'device',
          isCalibrated
            ? `Faktor trim kalibrasi diterapkan (${factor.toFixed(3)}×)`
            : 'Kalibrasi dikembalikan ke nilai langsung ESP32 (1.00×)',
        ),
      );
    },

    sendZeroCommand: () => {
      const { device, simulationActive } = get();
      if (simulationActive) {
        manualPumpTarget = 0;
        set({ simManualMode: false, simManualPressure: 0 });
        pushLog(makeLog('info', 'device', 'Simulasi: titik nol direset ke 0.0 mmHg'));
        return;
      }
      const sent = mqttClient.publishCommand(device.deviceId, 'zero');
      if (sent) {
        pushLog(
          makeLog(
            'info',
            'device',
            `Perintah kalibrasi nol (0.0 mmHg) dikirim ke telebp/${device.deviceId}/cmd`,
          ),
        );
      } else {
        pushLog(
          makeLog(
            'warn',
            'mqtt',
            'Gagal kirim kalibrasi nol: broker MQTT belum terhubung ke perangkat',
          ),
        );
      }
    },
  };
});
