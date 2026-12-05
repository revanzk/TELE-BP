import {
  DEFAULT_SKALA_MMHG,
  Esp32RawPressureSchema,
  FinalResultPayloadSchema,
  PRESSURE_ACTIVE_MIN_MMHG,
  PRESSURE_LIMIT_MMHG,
  RawTelemetryPayloadSchema,
  type Esp32Zone,
  type FinalMeasurementResult,
  type TelemetryReading,
} from '@/lib/types/telemetry';

export interface ValidationSuccess {
  ok: true;
  reading: TelemetryReading;
  lostPackets: number;
}

export interface ValidationFailure {
  ok: false;
  error: string;
  rawText: string;
}

export type TelemetryValidationResult = ValidationSuccess | ValidationFailure;

export type FinalResultValidationResult =
  | {
      ok: true;
      result: FinalMeasurementResult;
    }
  | ValidationFailure;

/**
 * Validates raw JSON MQTT message from either:
 * 1) ESP32 HiveMQ `telemedicine/tensimeter/raw_pressure` ({ device_id, mmHg, osc, muscle_contraction, fast_deflation })
 * 2) Legacy `telebp/{id}/tekanan` ({ tekanan, selisih_raw, batas_tercapai, ... })
 */
export function validateTelemetryPayload(
  rawText: string,
  lastSeq: number | null,
  now: number = Date.now(),
): TelemetryValidationResult {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      error: `JSON tidak valid: ${err instanceof Error ? err.message : 'parse error'}`,
      rawText,
    };
  }

  // 1. Check new ESP32 raw_pressure format first (when `mmHg` is present)
  const rawEspParsed = Esp32RawPressureSchema.safeParse(parsedJson);
  if (rawEspParsed.success) {
    const data = rawEspParsed.data;
    const batasTercapai = data.mmHg >= PRESSURE_LIMIT_MMHG;
    const artefakOtot = Boolean(data.muscle_contraction);
    const fastDeflation = Boolean(data.fast_deflation);

    const zona: Esp32Zone = batasTercapai
      ? 'batas_maks'
      : artefakOtot
        ? 'artefak_otot'
        : fastDeflation
          ? 'deflasi_cepat'
          : data.mmHg >= PRESSURE_ACTIVE_MIN_MMHG
            ? 'aktif'
            : 'standby';

    const ledH1 = !batasTercapai;
    const ledH2 =
      !batasTercapai && !artefakOtot && !fastDeflation && data.mmHg >= PRESSURE_ACTIVE_MIN_MMHG;
    const ledM = batasTercapai || artefakOtot || fastDeflation;

    return {
      ok: true,
      reading: {
        device_id: data.device_id,
        tekanan: data.mmHg,
        selisih_raw: Math.round(data.mmHg * DEFAULT_SKALA_MMHG),
        osilasi: data.osc ?? 0,
        batas_tercapai: batasTercapai,
        artefak_otot: artefakOtot,
        fast_deflation: fastDeflation,
        sensor_error: false,
        zona,
        led_h1: ledH1,
        led_h2: ledH2,
        led_m: ledM,
        skala_mmhg: DEFAULT_SKALA_MMHG,
        receivedAt: now,
      },
      lostPackets: 0,
    };
  }

  // 2. Fallback to legacy telemetry schema
  const parsed = RawTelemetryPayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    const issueSummary = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
      .join('; ');
    return {
      ok: false,
      error: `Skema payload tidak sesuai (${issueSummary})`,
      rawText,
    };
  }

  let lostPackets = 0;
  if (typeof parsed.data.seq === 'number' && lastSeq !== null) {
    if (parsed.data.seq > lastSeq + 1) {
      lostPackets = parsed.data.seq - lastSeq - 1;
    }
  }

  return {
    ok: true,
    reading: {
      ...parsed.data,
      receivedAt: now,
    },
    lostPackets,
  };
}

/**
 * Validates final oscillometric BP result published on `telemedicine/tensimeter/final_result`.
 */
export function validateFinalResultPayload(
  rawText: string,
  now: number = Date.now(),
): FinalResultValidationResult {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      error: `JSON hasil akhir tidak valid: ${err instanceof Error ? err.message : 'parse error'}`,
      rawText,
    };
  }

  const parsed = FinalResultPayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    const issueSummary = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
      .join('; ');
    return {
      ok: false,
      error: `Skema final_result tidak sesuai (${issueSummary})`,
      rawText,
    };
  }

  return {
    ok: true,
    result: {
      ...parsed.data,
      receivedAt: now,
    },
  };
}
