import { DEFAULT_DEVICE_ID, type FinalMeasurementResult } from '@/lib/types/telemetry';

export interface RawStreamEntry {
  id: string;
  timestamp: number;
  topic: 'raw_pressure' | 'final_result';
  rawText: string;
  deviceId: string;
  mmHg?: number;
  osc?: number;
  muscleContraction?: boolean;
  fastDeflation?: boolean;
  finalResult?: FinalMeasurementResult;
}

export interface SavedCsvExport {
  id: string;
  filename: string;
  createdAt: number;
  deviceId: string;
  sampleCount: number;
  systolic: number | null;
  diastolic: number | null;
  heartRate: number | null;
  map: number | null;
  deflationRate: number | null;
  status: string;
  csvContent: string;
  savedToDisk?: boolean;
  diskPath?: string;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function sanitizeSlug(input: string): string {
  return input.trim().replace(/[^a-zA-Z0-9._-]/g, '_') || 'unknown';
}

function formatFilenameTimestamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

export const CSV_HEADER =
  'record_type,timestamp_iso,elapsed_s,device_id,mmHg,osc,muscle_contraction,fast_deflation,systolic_mmHg,diastolic_mmHg,heart_rate_bpm,map_mmHg,deflation_rate_mmHg_s,status';

function buildRawRows(rawSamples: RawStreamEntry[]): string[] {
  if (rawSamples.length === 0) return [];
  const startTs = rawSamples[0].timestamp;
  return rawSamples.map((sample) => {
    const elapsedSec = ((sample.timestamp - startTs) / 1000).toFixed(3);
    return [
      'RAW',
      new Date(sample.timestamp).toISOString(),
      elapsedSec,
      escapeCsvCell(sample.deviceId),
      sample.mmHg !== undefined ? sample.mmHg.toFixed(1) : '',
      sample.osc !== undefined ? sample.osc.toFixed(2) : '',
      sample.muscleContraction !== undefined ? String(sample.muscleContraction) : '',
      sample.fastDeflation !== undefined ? String(sample.fastDeflation) : '',
      '',
      '',
      '',
      '',
      '',
      '',
    ].join(',');
  });
}

export function buildMeasurementCsv(
  samples: RawStreamEntry[],
  finalResult: FinalMeasurementResult,
): { filename: string; csvContent: string } {
  const rawOnly = samples.filter((s) => s.topic === 'raw_pressure');
  const rows: string[] = [CSV_HEADER, ...buildRawRows(rawOnly)];

  const startTs = rawOnly.length > 0 ? rawOnly[0].timestamp : finalResult.receivedAt;
  const finalElapsed = ((finalResult.receivedAt - startTs) / 1000).toFixed(3);
  const deviceId = finalResult.device_id || (rawOnly[0]?.deviceId ?? DEFAULT_DEVICE_ID);

  rows.push(
    [
      'FINAL_RESULT',
      new Date(finalResult.receivedAt).toISOString(),
      finalElapsed,
      escapeCsvCell(deviceId),
      '',
      '',
      String(finalResult.muscle_contraction),
      String(finalResult.fast_deflation),
      String(Math.round(finalResult.systolic_mmHg)),
      String(Math.round(finalResult.diastolic_mmHg)),
      String(Math.round(finalResult.heart_rate_bpm)),
      String(Math.round(finalResult.map_mmHg)),
      finalResult.deflation_rate_mmHg_s.toFixed(1),
      escapeCsvCell(finalResult.status),
    ].join(','),
  );

  const safeDevice = sanitizeSlug(deviceId);
  const stamp = formatFilenameTimestamp(finalResult.receivedAt);
  const sys = Math.round(finalResult.systolic_mmHg);
  const dia = Math.round(finalResult.diastolic_mmHg);
  const safeStatus = sanitizeSlug(finalResult.status);

  const filename = `telebp_${safeDevice}_${stamp}_${sys}-${dia}_${safeStatus}.csv`;
  return {
    filename,
    csvContent: rows.join('\n') + '\n',
  };
}

export function buildRawSnapshotCsv(
  samples: RawStreamEntry[],
  deviceId: string = DEFAULT_DEVICE_ID,
): { filename: string; csvContent: string } {
  const rawOnly = samples.filter((s) => s.topic === 'raw_pressure');
  const rows: string[] = [CSV_HEADER, ...buildRawRows(rawOnly)];
  const now = Date.now();
  const filename = `telebp_${sanitizeSlug(deviceId)}_${formatFilenameTimestamp(now)}_SNAPSHOT_RAW.csv`;
  return {
    filename,
    csvContent: rows.join('\n') + '\n',
  };
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveCsvToBackend(
  filename: string,
  csvContent: string,
): Promise<{ ok: boolean; path?: string }> {
  if (typeof fetch === 'undefined') {
    return { ok: false };
  }
  try {
    const resp = await fetch('/api/exports/csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, csvContent }),
    });
    if (!resp.ok) {
      return { ok: false };
    }
    const data = (await resp.json()) as { ok?: boolean; path?: string };
    return { ok: Boolean(data.ok), path: data.path };
  } catch {
    return { ok: false };
  }
}
