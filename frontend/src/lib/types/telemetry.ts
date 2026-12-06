import { z } from 'zod';

/**
 * Canonical Telemetry & Device schemas matching specs/001-telebp-dashboard/data-model.md
 * and specs/001-telebp-dashboard/contracts/mqtt-telemetry.md
 */

export const ConnectionStatusSchema = z.enum([
  'disconnected',
  'connecting',
  'connected',
  'reconnecting',
  'error',
]);
export type ConnectionStatus = z.infer<typeof ConnectionStatusSchema>;

export const SignalQualitySchema = z.enum(['good', 'degraded', 'invalid']);
export type SignalQuality = z.infer<typeof SignalQualitySchema>;

export const DiagnosticLevelSchema = z.enum(['info', 'warn', 'error']);
export type DiagnosticLevel = z.infer<typeof DiagnosticLevelSchema>;

export const DiagnosticCategorySchema = z.enum(['mqtt', 'schema', 'sequence', 'device']);
export type DiagnosticCategory = z.infer<typeof DiagnosticCategorySchema>;

export const CyberArmVisualStateSchema = z.enum([
  'offline',
  'standby',
  'active_inflating',
  'triggered_limit',
  'signal_degraded',
]);
export type CyberArmVisualState = z.infer<typeof CyberArmVisualStateSchema>;

export const DEFAULT_DEVICE_ID = 'ESP32_TELEBP_01';
export const TOPIC_RAW_PRESSURE = 'telemedicine/tensimeter/raw_pressure';
export const TOPIC_FINAL_RESULT = 'telemedicine/tensimeter/final_result';

export const PRESSURE_ACTIVE_MIN_MMHG = 40.0;
export const PRESSURE_LIMIT_MMHG = 170.0;
export const PRESSURE_GAUGE_MAX_MMHG = 220.0;
export const DEFAULT_SKALA_MMHG = 23800.0;

export const Esp32ZoneSchema = z.enum([
  'standby',
  'aktif',
  'artefak_otot',
  'deflasi_cepat',
  'batas_maks',
  'sensor_error',
]);
export type Esp32Zone = z.infer<typeof Esp32ZoneSchema>;

export const RawTelemetryPayloadSchema = z.object({
  device_id: z.string().min(1).optional(),
  tekanan: z.number().finite(),
  selisih_raw: z.number().finite(),
  batas_tercapai: z.boolean(),
  osilasi: z.number().finite().optional(),
  artefak_otot: z.boolean().optional(),
  fast_deflation: z.boolean().optional(),
  sensor_error: z.boolean().optional(),
  zona: Esp32ZoneSchema.optional(),
  led_h1: z.boolean().optional(),
  led_h2: z.boolean().optional(),
  led_m: z.boolean().optional(),
  skala_mmhg: z.number().positive().optional(),
  ts: z.number().finite().optional(),
  seq: z.number().int().nonnegative().optional(),
  fw: z.string().min(1).optional(),
});

export type RawTelemetryPayload = z.infer<typeof RawTelemetryPayloadSchema>;

/**
 * ESP32 HiveMQ realtime stream payload on telemedicine/tensimeter/raw_pressure
 */
export const Esp32RawPressureSchema = z.object({
  device_id: z.string().min(1).optional(),
  mmHg: z.number().finite(),
  osc: z.number().finite().optional(),
  muscle_contraction: z.boolean().optional(),
  fast_deflation: z.boolean().optional(),
});

export type Esp32RawPressurePayload = z.infer<typeof Esp32RawPressureSchema>;

export interface TelemetryReading extends RawTelemetryPayload {
  receivedAt: number;
}

/**
 * ESP32 HiveMQ final oscillometric result on telemedicine/tensimeter/final_result
 */
export const FinalResultPayloadSchema = z.object({
  device_id: z.string().min(1).optional(),
  systolic_mmHg: z.coerce.number().finite(),
  diastolic_mmHg: z.coerce.number().finite(),
  heart_rate_bpm: z.coerce.number().finite(),
  map_mmHg: z.coerce.number().finite().optional().default(0),
  muscle_contraction: z.boolean().optional().default(false),
  fast_deflation: z.boolean().optional().default(false),
  deflation_rate_mmHg_s: z.coerce.number().finite().optional().default(0),
  status: z.string().min(1).optional().default('NORMAL'),
});

export type FinalResultPayload = z.infer<typeof FinalResultPayloadSchema>;

export interface FinalMeasurementResult extends FinalResultPayload {
  receivedAt: number;
}

export interface DeviceState {
  deviceId: string;
  brokerUrl: string;
  connectionStatus: ConnectionStatus;
  deviceOnline: boolean;
  lwtStatus: 'online' | 'offline' | 'unknown';
  lastSeenAt: number | null;
  firmwareVersion: string | null;
  isCalibrated: boolean;
  calibrationFactor: number;
}

export interface SessionSample {
  t: number;
  p: number;
  limit: boolean;
}

export interface MeasurementSession {
  id: string;
  deviceId: string;
  startedAt: number;
  endedAt: number | null;
  durationMs: number;
  peakPressure: number;
  limitReached: boolean;
  isCalibrated: boolean;
  signalQuality: SignalQuality;
  samples: SessionSample[];
  notes: string;
}

export interface DiagnosticLog {
  id: string;
  timestamp: number;
  level: DiagnosticLevel;
  category: DiagnosticCategory;
  message: string;
  rawPayload?: string;
}

export type AssistantRole = 'user' | 'assistant';
export type AssistantSafetyFlag = 'none' | 'emergency_escalation' | 'invalid_signal_refusal';

export interface AssistantMessage {
  id: string;
  sessionId: string | null;
  role: AssistantRole;
  content: string;
  createdAt: number;
  safetyFlag: AssistantSafetyFlag;
}
