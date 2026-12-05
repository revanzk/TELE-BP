import { describe, expect, it } from 'vitest';
import { evaluateSignalQuality } from '@/lib/storage/sessionRepo';
import { formatSessionsCsv } from '@/lib/storage/csvExport';
import type { MeasurementSession } from '@/lib/types/telemetry';

describe('evaluateSignalQuality', () => {
  it('returns good for steady 4 Hz samples without dropouts', () => {
    const samples = Array.from({ length: 20 }, (_, i) => ({
      t: i * 250,
      p: 5 + i * 0.6,
      limit: i >= 18,
    }));
    expect(evaluateSignalQuality(samples, 5000, false)).toBe('good');
  });

  it('returns degraded when gap exceeds 3000 ms or device drops offline', () => {
    const samples = [
      { t: 0, p: 4, limit: false },
      { t: 250, p: 8, limit: false },
      { t: 4000, p: 15, limit: false },
      { t: 4250, p: 14, limit: false },
    ];
    expect(evaluateSignalQuality(samples, 4500, false)).toBe('degraded');
    expect(evaluateSignalQuality(samples, 4500, true)).toBe('degraded');
  });

  it('returns invalid when samples are too short or implausible', () => {
    expect(evaluateSignalQuality([{ t: 0, p: 10, limit: false }], 1000, false)).toBe('invalid');
    expect(
      evaluateSignalQuality(
        [
          { t: 0, p: 10, limit: false },
          { t: 250, p: 999, limit: true },
          { t: 500, p: 12, limit: false },
          { t: 750, p: 11, limit: false },
        ],
        3000,
        false,
      ),
    ).toBe('invalid');
  });
});

describe('formatSessionsCsv', () => {
  it('formats and escapes commas and quotes according to RFC 4180', () => {
    const sampleSession: MeasurementSession = {
      id: 'sess-1',
      deviceId: 'tim01',
      startedAt: Date.UTC(2026, 11, 2, 6, 0, 0),
      endedAt: Date.UTC(2026, 11, 2, 6, 0, 30),
      durationMs: 30000,
      peakPressure: 19.4,
      limitReached: true,
      isCalibrated: false,
      signalQuality: 'good',
      samples: [{ t: 0, p: 19.4, limit: true }],
      notes: 'Posisi duduk, "tenang"',
    };

    const csv = formatSessionsCsv([sampleSession]);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('puncak_tekanan');
    expect(lines[1]).toContain('"Posisi duduk, ""tenang"""');
  });
});
