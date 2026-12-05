import { create } from 'zustand';
import { TeleBpMqttClient } from '@/lib/mqtt/client';
import { validateTelemetryPayload } from '@/lib/mqtt/validator';
import type {
  ConnectionStatus,
  CyberArmVisualState,
  DeviceState,
  DiagnosticCategory,
  DiagnosticLevel,
  DiagnosticLog,
  TelemetryReading,
} from '@/lib/types/telemetry';

export interface RollingPoint {
  t: number; // epoch seconds for uPlot
  p: number; // calibrated or raw pressure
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
  if (reading.batas_tercapai) return 'triggered_limit';
  if (reading.tekanan > 1.5) return 'active_inflating';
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
        limit: r.batas_tercapai,
      }));

      const nextPoints = [...state.rollingPoints, ...appended].filter((pt) => pt.t >= cutoff);
      const last = batch[batch.length - 1];
      const recent1s = nextPoints.filter((pt) => pt.t >= nowSec - 1).length;
      const deviceOnline = state.device.lwtStatus !== 'offline';

      return {
        latestReading: {
          ...last,
          tekanan: Number((last.tekanan * factor).toFixed(2)),
        },
        rollingPoints: nextPoints,
        messageRateHz: recent1s,
        device: {
          ...state.device,
          deviceOnline,
          lastSeenAt: last.receivedAt,
          firmwareVersion: last.fw ?? state.device.firmwareVersion,
        },
        visualState: computeVisualState(deviceOnline, last, state.simulationActive),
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
      isCalibrated: false,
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
          firmwareVersion: '0.2.0-sim',
        },
      }));
      pushLog(makeLog('info', 'device', 'Mode Simulasi 4 Hz diaktifkan (kurva inflasi/deflasi)'));

      simTimer = setInterval(() => {
        let pressure: number;
        if (manualPumpTarget !== null) {
          // Smoothly track manual slider/button target with realistic sensor micro-oscillation
          const jitter = Math.sin(Date.now() / 120) * 0.25;
          pressure = Math.max(0, manualPumpTarget + jitter);
        } else {
          // 16-second realistic pump-up -> trigger -> slow deflation cycle at 4 Hz (64 steps)
          const cycle = simPhase % 64;
          if (cycle < 22) {
            // Manual pumping steps
            const stepBump = cycle % 3 === 0 ? 1.1 : 0.45;
            pressure = Math.min(22, (cycle / 22) * 20.5 + stepBump);
          } else if (cycle < 28) {
            // Peak & batas_tercapai hold
            pressure = 21.2 + Math.sin(cycle) * 0.4;
          } else if (cycle < 56) {
            // Controlled deflation with subtle oscillometric pulse ripple
            const progress = (cycle - 28) / 28;
            const pulse = Math.sin(cycle * 1.9) * 0.45 * Math.sin(progress * Math.PI);
            pressure = Math.max(0.8, 21.0 * (1 - progress) + pulse);
          } else {
            // Resting baseline
            pressure = 0.6 + Math.random() * 0.2;
          }
          simPhase += 1;
        }

        const clamped = Number(pressure.toFixed(2));
        const limitReached = clamped >= 18.0;
        const payload = JSON.stringify({
          tekanan: clamped,
          selisih_raw: Math.round(clamped * 3500),
          batas_tercapai: limitReached,
          ts: Date.now(),
          seq: simSeq++,
          fw: '0.2.0-sim',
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
      manualPumpTarget = 21.5;
      set({ simManualMode: true, simManualPressure: 21.5 });
      setTimeout(() => {
        if (manualPumpTarget === 21.5) {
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
            ? `Faktor kalibrasi diterapkan (${factor.toFixed(3)}×)`
            : 'Kalibrasi direset ke nilai mentah (belum terkalibrasi)',
        ),
      );
    },
  };
});
