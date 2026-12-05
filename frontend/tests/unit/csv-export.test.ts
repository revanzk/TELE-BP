import { describe, expect, it } from 'vitest';
import {
  buildMeasurementCsv,
  buildRawSnapshotCsv,
  CSV_HEADER,
  type RawStreamEntry,
} from '@/lib/export/csv';
import type { FinalMeasurementResult } from '@/lib/types/telemetry';

describe('buildMeasurementCsv', () => {
  it('builds CSV containing header, all RAW rows with elapsed_s, and FINAL_RESULT row', () => {
    const t0 = Date.UTC(2026, 11, 5, 10, 0, 0);
    const samples: RawStreamEntry[] = [
      {
        id: '1',
        timestamp: t0,
        topic: 'raw_pressure',
        rawText: '{"mmHg":45.2}',
        deviceId: 'ESP32_TELEBP_01',
        mmHg: 45.2,
        osc: 0.34,
        muscleContraction: false,
        fastDeflation: false,
      },
      {
        id: '2',
        timestamp: t0 + 150,
        topic: 'raw_pressure',
        rawText: '{"mmHg":122.6}',
        deviceId: 'ESP32_TELEBP_01',
        mmHg: 122.6,
        osc: 1.48,
        muscleContraction: true,
        fastDeflation: false,
      },
    ];

    const finalResult: FinalMeasurementResult = {
      device_id: 'ESP32_TELEBP_01',
      systolic_mmHg: 124,
      diastolic_mmHg: 80,
      heart_rate_bpm: 76,
      map_mmHg: 95,
      muscle_contraction: false,
      fast_deflation: false,
      deflation_rate_mmHg_s: 2.7,
      status: 'ELEVATED',
      receivedAt: t0 + 1500,
    };

    const { filename, csvContent } = buildMeasurementCsv(samples, finalResult);

    expect(filename).toMatch(/^telebp_ESP32_TELEBP_01_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_124-80_ELEVATED\.csv$/);

    const lines = csvContent.trim().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines[1]).toContain('RAW,2026-12-05T10:00:00.000Z,0.000,ESP32_TELEBP_01,45.2,0.34,false,false');
    expect(lines[2]).toContain('RAW,2026-12-05T10:00:00.150Z,0.150,ESP32_TELEBP_01,122.6,1.48,true,false');
    expect(lines[3]).toContain(
      'FINAL_RESULT,2026-12-05T10:00:01.500Z,1.500,ESP32_TELEBP_01,,,false,false,124,80,76,95,2.7,ELEVATED',
    );
  });

  it('escapes commas/quotes and sanitizes device/status in filename', () => {
    const t0 = Date.UTC(2026, 11, 5, 11, 0, 0);
    const { filename, csvContent } = buildMeasurementCsv([], {
      device_id: 'ESP32/LAB 01',
      systolic_mmHg: 118,
      diastolic_mmHg: 78,
      heart_rate_bpm: 72,
      map_mmHg: 91,
      muscle_contraction: false,
      fast_deflation: false,
      deflation_rate_mmHg_s: 2.4,
      status: 'NORMAL,OK',
      receivedAt: t0,
    });

    expect(filename).toContain('telebp_ESP32_LAB_01_');
    expect(filename).toContain('_118-78_NORMAL_OK.csv');
    expect(csvContent).toContain('"NORMAL,OK"');
  });

  it('builds raw snapshot CSV when final_result is not yet received', () => {
    const t0 = Date.UTC(2026, 11, 5, 12, 0, 0);
    const { filename, csvContent } = buildRawSnapshotCsv(
      [
        {
          id: 's1',
          timestamp: t0,
          topic: 'raw_pressure',
          rawText: '{}',
          deviceId: 'ESP32_TELEBP_01',
          mmHg: 88.5,
          osc: 0.72,
          muscleContraction: false,
          fastDeflation: false,
        },
      ],
      'ESP32_TELEBP_01',
    );

    expect(filename).toMatch(/^telebp_ESP32_TELEBP_01_.*_SNAPSHOT_RAW\.csv$/);
    const lines = csvContent.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('RAW,2026-12-05T12:00:00.000Z,0.000,ESP32_TELEBP_01,88.5,0.72,false,false');
  });
});
