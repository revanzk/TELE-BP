import {
  RawTelemetryPayloadSchema,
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

/**
 * Validates raw JSON MQTT message against contracts/mqtt-telemetry.md
 * and computes missing sequence gaps when `seq` is present.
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
