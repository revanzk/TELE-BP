import type { MeasurementSession } from '@/lib/types/telemetry';

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatSessionsCsv(sessions: MeasurementSession[]): string {
  const headers = [
    'id',
    'device_id',
    'waktu_mulai',
    'durasi_detik',
    'puncak_tekanan',
    'batas_tercapai',
    'terkalibrasi',
    'kualitas_sinyal',
    'jumlah_sampel',
    'catatan',
  ];

  const rows = sessions.map((s) => [
    s.id,
    s.deviceId,
    new Date(s.startedAt).toISOString(),
    (s.durationMs / 1000).toFixed(1),
    s.peakPressure.toFixed(2),
    s.limitReached ? 'ya' : 'tidak',
    s.isCalibrated ? 'ya' : 'belum',
    s.signalQuality,
    s.samples.length,
    s.notes,
  ]);

  return [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\r\n');
}

export function downloadCsvFile(csvText: string, filename: string): void {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
