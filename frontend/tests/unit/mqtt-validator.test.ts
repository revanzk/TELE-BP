import { describe, expect, it } from 'vitest';
import {
  validateFinalResultPayload,
  validateTelemetryPayload,
} from '@/lib/mqtt/validator';

describe('validateTelemetryPayload', () => {
  it('accepts baseline Phase 0 firmware JSON payload', () => {
    const raw = JSON.stringify({
      tekanan: 12.3,
      selisih_raw: 43050,
      batas_tercapai: false,
    });
    const res = validateTelemetryPayload(raw, null, 1700000000000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.reading.tekanan).toBe(12.3);
      expect(res.reading.batas_tercapai).toBe(false);
      expect(res.lostPackets).toBe(0);
    }
  });

  it('tracks missing packets when seq jumps forward', () => {
    const raw = JSON.stringify({
      tekanan: 18.5,
      selisih_raw: 64750,
      batas_tercapai: true,
      ts: 1700000000250,
      seq: 15,
      fw: '0.2.0',
    });
    const res = validateTelemetryPayload(raw, 10, 1700000000300);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.lostPackets).toBe(4);
      expect(res.reading.fw).toBe('0.2.0');
    }
  });

  it('rejects malformed JSON safely without throwing', () => {
    const res = validateTelemetryPayload('{broken json', null);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('JSON tidak valid');
    }
  });

  it('rejects payload with missing required fields or invalid types', () => {
    const res = validateTelemetryPayload(
      JSON.stringify({ tekanan: 'tinggi', batas_tercapai: 'ya' }),
      null,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('Skema payload tidak sesuai');
    }
  });

  it('accepts full ESP32 HX710B mmHg + LED + oscillation JSON payload', () => {
    const raw = JSON.stringify({
      tekanan: 142.5,
      selisih_raw: 2208750,
      osilasi: 11.4,
      batas_tercapai: false,
      artefak_otot: false,
      sensor_error: false,
      zona: 'aktif',
      led_h1: true,
      led_h2: true,
      led_m: false,
      skala_mmhg: 15500.0,
      ts: 123456,
      seq: 42,
      fw: '1.0.0-esp32',
    });
    const res = validateTelemetryPayload(raw, 41, 1700000001000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.lostPackets).toBe(0);
      expect(res.reading.tekanan).toBe(142.5);
      expect(res.reading.osilasi).toBe(11.4);
      expect(res.reading.zona).toBe('aktif');
      expect(res.reading.led_h1).toBe(true);
      expect(res.reading.led_h2).toBe(true);
      expect(res.reading.led_m).toBe(false);
      expect(res.reading.skala_mmhg).toBe(15500.0);
    }
  });

  it('accepts ESP32 HiveMQ raw_pressure payload and maps fast_deflation/muscle_contraction', () => {
    const raw = JSON.stringify({
      device_id: 'ESP32_TELEBP_01',
      mmHg: 142.3,
      osc: 1.24,
      muscle_contraction: false,
      fast_deflation: true,
    });
    const res = validateTelemetryPayload(raw, null, 1700000002000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.reading.device_id).toBe('ESP32_TELEBP_01');
      expect(res.reading.tekanan).toBe(142.3);
      expect(res.reading.osilasi).toBe(1.24);
      expect(res.reading.fast_deflation).toBe(true);
      expect(res.reading.zona).toBe('deflasi_cepat');
      expect(res.reading.led_m).toBe(true);
      expect(res.reading.skala_mmhg).toBe(23800.0);
    }
  });

  it('flags batas_tercapai and batas_maks at 170 mmHg pump limit', () => {
    const raw = JSON.stringify({
      device_id: 'ESP32_TELEBP_01',
      mmHg: 170.2,
      osc: 0.41,
      muscle_contraction: false,
      fast_deflation: false,
    });
    const res = validateTelemetryPayload(raw, null, 1700000002500);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.reading.batas_tercapai).toBe(true);
      expect(res.reading.zona).toBe('batas_maks');
      expect(res.reading.led_m).toBe(true);
      expect(res.reading.led_h1).toBe(false);
    }
  });
});

describe('validateFinalResultPayload', () => {
  it('accepts valid ESP32 HiveMQ final_result payload with AHA status', () => {
    const raw = JSON.stringify({
      device_id: 'ESP32_TELEBP_01',
      systolic_mmHg: 118,
      diastolic_mmHg: 78,
      heart_rate_bpm: 74,
      map_mmHg: 91,
      muscle_contraction: false,
      fast_deflation: false,
      deflation_rate_mmHg_s: 2.5,
      status: 'NORMAL',
    });
    const res = validateFinalResultPayload(raw, 1700000003000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.result.systolic_mmHg).toBe(118);
      expect(res.result.diastolic_mmHg).toBe(78);
      expect(res.result.heart_rate_bpm).toBe(74);
      expect(res.result.map_mmHg).toBe(91);
      expect(res.result.deflation_rate_mmHg_s).toBe(2.5);
      expect(res.result.status).toBe('NORMAL');
      expect(res.result.receivedAt).toBe(1700000003000);
    }
  });

  it('rejects malformed JSON or incomplete final_result payload', () => {
    const badJson = validateFinalResultPayload('{broken');
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.error).toContain('JSON hasil akhir tidak valid');
    }

    const incomplete = validateFinalResultPayload(
      JSON.stringify({ device_id: 'ESP32_TELEBP_01', systolic_mmHg: 120 }),
    );
    expect(incomplete.ok).toBe(false);
    if (!incomplete.ok) {
      expect(incomplete.error).toContain('Skema final_result tidak sesuai');
    }
  });
});
