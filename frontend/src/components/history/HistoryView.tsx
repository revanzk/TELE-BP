import { useMemo, useState } from 'react';
import { Calendar, Download, Eye, Trash2, X } from 'lucide-react';
import { useSessionStore } from '@/stores/sessionStore';
import { downloadCsvFile, formatSessionsCsv } from '@/lib/storage/csvExport';
import type { MeasurementSession } from '@/lib/types/telemetry';

export function HistoryView() {
  const { history, removeSession } = useSessionStore();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selected, setSelected] = useState<MeasurementSession | null>(null);

  const filtered = useMemo(() => {
    return history.filter((item) => {
      const d = new Date(item.startedAt);
      if (fromDate) {
        const start = new Date(`${fromDate}T00:00:00`);
        if (d < start) return false;
      }
      if (toDate) {
        const end = new Date(`${toDate}T23:59:59`);
        if (d > end) return false;
      }
      return true;
    });
  }, [history, fromDate, toDate]);

  const handleExport = () => {
    if (filtered.length === 0) return;
    const csv = formatSessionsCsv(filtered);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(csv, `telebp-riwayat-${stamp}.csv`);
  };

  return (
    <div className="space-y-4">
      <div className="glass-card flex flex-wrap items-end justify-between gap-3 rounded-[24px] p-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs">
            <span className="flex items-center gap-1 font-medium text-[#566B82]">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              Dari tanggal
            </span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="mt-1 rounded-xl border border-[#D3E2F2] bg-white px-3 py-1.5 font-mono-tabular text-xs text-[#111E2E] focus:border-[#1F82EB] focus:outline-none"
            />
          </label>
          <label className="text-xs">
            <span className="font-medium text-[#566B82]">Sampai tanggal</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="mt-1 block rounded-xl border border-[#D3E2F2] bg-white px-3 py-1.5 font-mono-tabular text-xs text-[#111E2E] focus:border-[#1F82EB] focus:outline-none"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={filtered.length === 0}
          className="pill-blue-active inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Ekspor CSV ({filtered.length})</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="glass-card rounded-[24px] p-10 text-center text-sm text-[#60768D]">
          Belum ada riwayat pengukuran yang tersimpan pada rentang tanggal ini. Mulai sesi di tab{' '}
          <strong className="font-semibold text-[#111E2E]">Sesi Ukur</strong> untuk merekam data.
        </div>
      ) : (
        <div className="glass-card overflow-x-auto rounded-[24px]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#DCE8F4] bg-[#EEF5FC]/80 text-[#566B82]">
              <tr>
                <th className="px-4 py-3 font-semibold">Waktu</th>
                <th className="px-4 py-3 font-semibold">Puncak Tekanan</th>
                <th className="px-4 py-3 font-semibold">Durasi</th>
                <th className="px-4 py-3 font-semibold">Kualitas Sinyal</th>
                <th className="px-4 py-3 font-semibold">Catatan</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EEF8]">
              {filtered.map((session) => (
                <tr key={session.id} className="transition-colors hover:bg-white/70">
                  <td className="px-4 py-3 font-mono-tabular text-[#111E2E]">
                    {new Date(session.startedAt).toLocaleString('id-ID')}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular font-bold text-[#186EC8]">
                    {session.peakPressure.toFixed(1)}{' '}
                    <span className="font-normal text-[#7A90A6]">
                      {session.isCalibrated ? 'mmHg' : '(mentah)'}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-[#3C5269]">
                    {(session.durationMs / 1000).toFixed(1)} dtk
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        session.signalQuality === 'good'
                          ? 'bg-[#DFF5EC] text-[#0E8A5F]'
                          : session.signalQuality === 'degraded'
                            ? 'bg-[#FEF2DC] text-[#B36B00]'
                            : 'bg-[#FFE4EC] text-[#D4174E]'
                      }`}
                    >
                      {session.signalQuality === 'good'
                        ? 'Baik'
                        : session.signalQuality === 'degraded'
                          ? 'Terganggu'
                          : 'Tidak valid'}
                    </span>
                  </td>
                  <td className="max-w-xs truncate px-4 py-3 text-[#60768D]">
                    {session.notes || '—'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelected(session)}
                        className="rounded-full bg-[#EAF3FD] p-1.5 text-[#186EC8] hover:bg-[#D5E9FC]"
                        aria-label="Lihat detail sesi"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSession(session.id)}
                        className="rounded-full bg-[#F4F7FB] p-1.5 text-[#60768D] hover:bg-[#FFE4EC] hover:text-[#D4174E]"
                        aria-label="Hapus sesi"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Detail Modal */}
      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detail sesi pengukuran"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F243D]/35 p-4 backdrop-blur-sm"
        >
          <div className="glass-card w-full max-w-xl rounded-[28px] bg-white/95 p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-[#111E2E]">Detail Sesi Pengukuran</h3>
                <p className="font-mono-tabular text-xs text-[#60768D]">
                  {new Date(selected.startedAt).toLocaleString('id-ID')} · {selected.samples.length} sampel
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-full bg-[#EFF5FB] p-1.5 text-[#566B82] hover:bg-[#DCEAF7] hover:text-[#111E2E]"
                aria-label="Tutup detail"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 rounded-2xl border border-[#DCE8F4] bg-[#F5F9FD] p-3">
              {selected.samples.length >= 2 ? (
                <svg viewBox="0 0 400 130" className="h-32 w-full">
                  <polyline
                    fill="none"
                    stroke="#1F82EB"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={selected.samples
                      .map((s, idx) => {
                        const x = (idx / Math.max(1, selected.samples.length - 1)) * 390 + 5;
                        const maxP = Math.max(220, selected.peakPressure + 15);
                        const y = 120 - (Math.max(0, s.p) / maxP) * 110;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ')}
                  />
                </svg>
              ) : (
                <p className="py-8 text-center text-xs text-[#7A90A6]">
                  Sampel terlalu sedikit untuk menampilkan kurva.
                </p>
              )}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-2xl bg-[#EEF5FC] p-3">
                <span className="text-[#60768D]">Puncak Tekanan</span>
                <p className="mt-0.5 font-mono-tabular text-base font-bold text-[#186EC8]">
                  {selected.peakPressure.toFixed(1)} mmHg
                </p>
              </div>
              <div className="rounded-2xl bg-[#EEF5FC] p-3">
                <span className="text-[#60768D]">Batas Tercapai</span>
                <p className="mt-0.5 text-base font-bold text-[#111E2E]">
                  {selected.limitReached ? 'Ya' : 'Tidak'}
                </p>
              </div>
              <div className="rounded-2xl bg-[#EEF5FC] p-3">
                <span className="text-[#60768D]">Kualitas Sinyal</span>
                <p className="mt-0.5 text-base font-bold capitalize text-[#111E2E]">
                  {selected.signalQuality}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
