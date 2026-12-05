import { describe, expect, it } from 'vitest';
import { validateTelemetryPayload } from '@/lib/mqtt/validator';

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
});
