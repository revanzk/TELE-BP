import { create } from 'zustand';
import { TeleBpMqttClient } from '@/lib/mqtt/client';
import { validateTelemetryPayload } from '@/lib/mqtt/validator';
import {
  DEFAULT_SKALA_MMHG,
  PRESSURE_ACTIVE_MIN_MMHG,
  PRESSURE_LIMIT_MMHG,
  type ConnectionStatus,
  type CyberArmVisualState,
  type DeviceState,
  type DiagnosticCategory,
  type DiagnosticLevel,
  type DiagnosticLog,
  type Esp32Zone,
  type TelemetryReading,
} from '@/lib/types/telemetry';

export interface RollingPoint {
  t: number; // epoch seconds for uPlot
  p: number; // pressure in mmHg (or calibrated trim)
  osc?: number; // AC arterial oscillation x10 from ESP32
  limit: boolean;
}

const MAX_LOG_ENTRIES = 500;
const ROLLING_WINDOW_SECONDS = 60;
const OFFLINE_TIMEOUT_MS = 3000;

const defaultBrokerUrl =
  typeof window !== 'undefined' && window.location.protocol === 'https:'
    ? 'wss://broker.emqx.io:8084/mqtt'
    : 'ws://broker.emqx.io:8083/mqtt';

const mqttClient = new TeleBpMqttClient();

// Frame-batched queue so 4 Hz (or bursts) never trigger redundant React renders
let pendingReadings: TelemetryReading[] = [];
let rafHandle: number | null = null;
let watchdogTimer: ReturnType<typeof setInterval> | null = null;
let simTimer: ReturnType<typeof setInterval> | null = null;
let simPhase = 0;
let simSeq = 1;
let manualPumpTarget: number | null = null;

interface TelemetryStoreState {
  device: DeviceState;
  latestReading: TelemetryReading | null;
  rollingPoints: RollingPoint[];
  messageRateHz: number;
  lostPacketCount: number;
  malformedPacketCount: number;
  lastSeq: number | null;
  logs: DiagnosticLog[];
  simulationActive: boolean;
  simManualMode: boolean;
  simManualPressure: number;
  visualState: CyberArmVisualState;

  // Actions
  connectMqtt: (brokerUrl?: string, deviceId?: string) => void;
  disconnectMqtt: () => void;
  startSimulation: () => void;
  stopSimulation: () => void;
  setManualSimPressure: (pressure: number | null) => void;
  triggerSimLimitPulse: () => void;
  ingestRawPayload: (rawText: string) => void;
  clearLogs: () => void;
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
    reading.zona === 'sensor_error' ||
    reading.zona === 'artefak_otot'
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

      return {
        latestReading: scaledLast,
        rollingPoints: nextPoints,
        messageRateHz: recent1s,
        device: {
          ...state.device,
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
          set((s) => ({
            device: { ...s.device, deviceOnline: false },
            messageRateHz: 0,
            visualState: 'offline',
            logs: [
              makeLog('warn', 'device', 'Alat tidak mengirim data > 3 detik (status offline)'),
              ...s.logs,
            ].slice(0, MAX_LOG_ENTRIES),
          }));
        }
      }
    }, 1000);
  };

  return {
    device: {
      deviceId: 'tim01',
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
    rollingPoints: [],
    messageRateHz: 0,
    lostPacketCount: 0,
    malformedPacketCount: 0,
    lastSeq: null,
    logs: [],
    simulationActive: false,
    simManualMode: false,
    simManualPressure: 0,
    visualState: 'offline',

    connectMqtt: (brokerUrl, deviceId) => {
      const current = get().device;
      const targetBroker = brokerUrl?.trim() || current.brokerUrl;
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
            device: {
              ...s.device,
              connectionStatus: status,
              deviceOnline: status === 'connected' ? s.device.deviceOnline : false,
            },
            visualState:
              status === 'connected'
                ? computeVisualState(s.device.deviceOnline, s.latestReading, false)
                : 'offline',
          }));
          if (detail) {
            pushLog(makeLog(status === 'error' ? 'error' : 'info', 'mqtt', detail));
          }
        },
        onTelemetryRaw: (rawPayload: string) => {
          get().ingestRawPayload(rawPayload);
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
      mqttClient.disconnect();
      set((s) => ({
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

    ingestRawPayload: (rawText: string) => {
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

      pendingReadings.push(result.reading);
      if (rafHandle === null) {
        if (typeof window !== 'undefined' && window.requestAnimationFrame) {
          rafHandle = window.requestAnimationFrame(flushPendingReadings);
        } else {
          flushPendingReadings();
        }
      }
    },

    startSimulation: () => {
      if (simTimer) clearInterval(simTimer);
      mqttClient.disconnect();
      simPhase = 0;
      simSeq = 1;
      manualPumpTarget = null;

      set((s) => ({
        simulationActive: true,
        simManualMode: false,
        device: {
          ...s.device,
          connectionStatus: 'connected',
          deviceOnline: true,
          lwtStatus: 'online',
          firmwareVersion: '1.0.0-esp32-sim',
        },
      }));
      pushLog(
        makeLog(
          'info',
          'device',
          'Mode Simulasi 4 Hz diaktifkan (skala ESP32 0–205 mmHg · zona aktif 40–179 · batas 180)',
        ),
      );

      simTimer = setInterval(() => {
        let pressure: number;
        let osilasi: number;
        if (manualPumpTarget !== null) {
          // Smoothly track manual slider/button target with realistic sensor micro-oscillation
          const jitter = Math.sin(Date.now() / 120) * 1.4;
          pressure = Math.max(0, manualPumpTarget + jitter);
          osilasi =
            pressure >= PRESSURE_ACTIVE_MIN_MMHG ? Math.sin(Date.now() / 180) * 11.5 : 0.3;
        } else {
          // 16-second realistic pump-up -> 180 mmHg trigger -> slow deflation cycle at 4 Hz (64 steps)
          const cycle = simPhase % 64;
          if (cycle < 22) {
            // Manual pumping steps 0 -> 196 mmHg
            const stepBump = cycle % 3 === 0 ? 9.5 : 4.0;
            pressure = Math.min(202, (cycle / 22) * 188 + stepBump);
            osilasi = (cycle % 3 === 0 ? 12.5 : 4.2) * (cycle / 22);
          } else if (cycle < 28) {
            // Peak & batas_tercapai hold (190..198 mmHg)
            pressure = 194 + Math.sin(cycle) * 3.5;
            osilasi = Math.sin(cycle * 1.7) * 8.5;
          } else if (cycle < 56) {
            // Controlled deflation 192 -> 12 mmHg with arterial oscillometric waveform
            const progress = (cycle - 28) / 28;
            const pulse = Math.sin(cycle * 2.1) * 18.0 * Math.sin(progress * Math.PI);
            pressure = Math.max(8.0, 192.0 * (1 - progress) + pulse * 0.12);
            osilasi = pulse;
          } else {
            // Resting baseline < 2 mmHg (auto-zero zone)
            pressure = 0.4 + Math.random() * 0.8;
            osilasi = Math.sin(cycle) * 0.4;
          }
          simPhase += 1;
        }

        const clamped = Number(pressure.toFixed(1));
        const oscRounded = Number(osilasi.toFixed(1));
        const limitReached = clamped >= PRESSURE_LIMIT_MMHG;
        const artefakOtot =
          clamped > PRESSURE_ACTIVE_MIN_MMHG && Math.abs(oscRounded) > 35.0;
        const zona: Esp32Zone = limitReached
          ? 'batas_maks'
          : artefakOtot
            ? 'artefak_otot'
            : clamped >= PRESSURE_ACTIVE_MIN_MMHG
              ? 'aktif'
              : 'standby';

        const ledH1 = !limitReached;
        const ledH2 = !limitReached && !artefakOtot && clamped >= PRESSURE_ACTIVE_MIN_MMHG;
        const ledM = limitReached ? simPhase % 2 === 0 : artefakOtot;

        const payload = JSON.stringify({
          tekanan: clamped,
          selisih_raw: Math.round(clamped * DEFAULT_SKALA_MMHG),
          osilasi: oscRounded,
          batas_tercapai: limitReached,
          artefak_otot: artefakOtot,
          sensor_error: false,
          zona,
          led_h1: ledH1,
          led_h2: ledH2,
          led_m: ledM,
          skala_mmhg: DEFAULT_SKALA_MMHG,
          ts: Date.now(),
          seq: simSeq++,
          fw: '1.0.0-esp32-sim',
        });
        get().ingestRawPayload(payload);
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
      manualPumpTarget = 192.0;
      set({ simManualMode: true, simManualPressure: 192.0 });
      setTimeout(() => {
        if (manualPumpTarget === 192.0) {
          manualPumpTarget = null;
          set({ simManualMode: false });
        }
      }, 3000);
    },

    clearLogs: () => set({ logs: [] }),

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
