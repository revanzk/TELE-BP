import { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  HardDrive,
  Terminal,
  Trash2,
} from 'lucide-react';
import { downloadCsvFile } from '@/lib/export/csv';
import { useTelemetryStore } from '@/stores/telemetryStore';

function formatSerialTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

export function RawSerialConsole() {
  const {
    rawStreamEntries,
    activeRunSamples,
    csvExports,
    autoDownloadCsv,
    checkupStatus,
    pausedPacketCount,
    startCheckup,
    clearRawStream,
    setAutoDownloadCsv,
    deleteCsvExport,
    clearCsvExports,
    exportCurrentRawSnapshot,
  } = useTelemetryStore();

  const [autoScroll, setAutoScroll] = useState(true);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!autoScroll || !scrollBoxRef.current) return;
    scrollBoxRef.current.scrollTop = scrollBoxRef.current.scrollHeight;
  }, [rawStreamEntries, autoScroll]);

  const statusBadge =
    checkupStatus === 'running'
      ? { label: 'AKTIF', className: 'bg-[#134E4A] text-[#5EEAD4]' }
      : checkupStatus === 'completed'
        ? { label: 'SELESAI · Klik Test', className: 'bg-[#1E3A5F] text-[#93C5FD]' }
        : { label: 'STOP / SIAGA', className: 'bg-white/10 text-[#9FB5CC]' };

  return (
    <section
      aria-label="Serial Monitor Raw Data dan Arsip CSV"
      className="grid gap-3.5 lg:grid-cols-12"
    >
      {/* Left 7 cols: Arduino IDE style Serial Monitor */}
      <div className="flex flex-col overflow-hidden rounded-[22px] border border-[#1E334B] bg-[#0B1420] text-[#D8E7F8] shadow-[0_14px_34px_rgba(9,21,36,0.22)] lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0F1C2C] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Terminal className="h-4 w-4 text-[#4AE3C6]" aria-hidden="true" />
            <h3 className="text-xs font-bold tracking-wide text-white">
              Serial Monitor · Output ESP32 (115200)
            </h3>
            <span className="rounded-full bg-[#182B42] px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#7AD6FF]">
              {activeRunSamples.length} sampel
            </span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono-tabular text-[10px] font-semibold ${statusBadge.className}`}
            >
              {statusBadge.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {activeRunSamples.length > 0 && (
              <button
                type="button"
                onClick={exportCurrentRawSnapshot}
                className="inline-flex items-center gap-1 rounded-full bg-[#173654] px-2.5 py-1 text-[10.5px] font-semibold text-[#8FD4FF] transition-colors hover:bg-[#1E476E] hover:text-white"
                title="Simpan seluruh data raw aktif saat ini ke file CSV"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>Simpan Snapshot CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAutoScroll((v) => !v)}
              className={`rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition-colors ${
                autoScroll
                  ? 'bg-[#134E4A] text-[#5EEAD4]'
                  : 'bg-white/10 text-white/70 hover:bg-white/15'
              }`}
            >
              Auto-scroll: {autoScroll ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={clearRawStream}
              className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10.5px] font-medium text-white/80 transition-colors hover:bg-white/18 hover:text-white"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>Bersihkan</span>
            </button>
          </div>
        </div>

        <div
          ref={scrollBoxRef}
          className="h-64 space-y-1 overflow-y-auto px-4 py-3 font-mono-tabular text-[11px] leading-relaxed"
        >
          {pausedPacketCount > 0 &&
            (checkupStatus === 'completed' || checkupStatus === 'stopped') && (
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/12 px-3 py-1.5 text-[10.5px] text-[#FDE68A]">
                <span>
                  ESP32 mengirim data baru ({pausedPacketCount} paket di-pause) — klik tombol{' '}
                  <strong>&quot;Test&quot;</strong> untuk mulai pengukuran baru.
                </span>
                <button
                  type="button"
                  onClick={startCheckup}
                  className="rounded-full bg-[#1F82EB] px-2.5 py-0.5 font-sans text-[10px] font-semibold text-white hover:bg-[#146FD1]"
                >
                  Test Sekarang
                </button>
              </div>
            )}

          {rawStreamEntries.length === 0 ? (
            <div className="space-y-1 text-[#6F8AA8]">
              <p>[SIAP] Klik tombol &quot;Test&quot; di atas untuk memulai pengetesan ESP32.</p>
              <p className="text-[10.5px] opacity-80">
                // Setiap data tekanan (raw_pressure) dan HASIL AKHIR dari ESP32 akan tampil di sini seperti Serial Monitor Arduino IDE.
              </p>
            </div>
          ) : (
            rawStreamEntries.map((entry) => {
              const timeStr = formatSerialTime(entry.timestamp);
              if (entry.topic === 'final_result' && entry.finalResult) {
                const r = entry.finalResult;
                const isInvalid =
                  r.status.startsWith('INVALID_') || r.muscle_contraction || r.fast_deflation;
                return (
                  <div
                    key={entry.id}
                    className={`my-1.5 rounded-lg border px-3 py-2 whitespace-pre-wrap ${
                      isInvalid
                        ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FDE68A]'
                        : 'border-[#34D399]/35 bg-[#10B981]/12 text-[#A7F3D0]'
                    }`}
                  >
                    <div className="font-semibold">
                      [{timeStr}] ================ HASIL AKHIR ================
                    </div>
                    <div>
                      Tekanan Darah : {Math.round(r.systolic_mmHg)}/{Math.round(r.diastolic_mmHg)} mmHg
                    </div>
                    <div>Detak Jantung : {Math.round(r.heart_rate_bpm)} BPM</div>
                    <div>MAP           : {Math.round(r.map_mmHg)} mmHg</div>
                    <div>Laju Turun    : {r.deflation_rate_mmHg_s.toFixed(1)} mmHg/detik</div>
                    <div>Otot Tegang   : {r.muscle_contraction ? 'YA' : 'Tidak'}</div>
                    <div>
                      Turun Cepat   : {r.fast_deflation ? 'YA (Terlalu Cepat)' : 'Tidak (Aman)'}
                    </div>
                    <div className="font-bold">Status Akhir  : {r.status}</div>
                    <div>=============================================</div>
                    <div className="mt-1 text-[10.5px] text-[#7AD6FF]">
                      [SELESAI] Pengetesan berhenti otomatis &amp; CSV tersimpan. Klik tombol &quot;Test&quot; untuk mulai lagi.
                    </div>
                  </div>
                );
              }

              const mmHg = entry.mmHg ?? 0;
              const isLimit = mmHg >= 170;
              return (
                <div
                  key={entry.id}
                  className="border-b border-white/5 pb-0.5 text-[#C6DBF0] last:border-b-0"
                >
                  <span className="text-[#6F8AA8]">[{timeStr}]</span>{' '}
                  <span className="text-[#93C5FD]">Tekanan:</span>{' '}
                  <span className={`font-semibold ${isLimit ? 'text-[#FDA4AF]' : 'text-white'}`}>
                    {mmHg.toFixed(1)} mmHg
                  </span>{' '}
                  <span className="text-[#6F8AA8]">|</span>{' '}
                  <span className="text-[#93C5FD]">Nadi (osc):</span>{' '}
                  <span className="text-[#5EEAD4]">
                    {entry.osc !== undefined ? entry.osc.toFixed(2) : '0.00'}
                  </span>
                  {isLimit && (
                    <span className="ml-2 font-semibold text-[#FDA4AF]">
                      [STOP POMPA &gt;= 170 mmHg]
                    </span>
                  )}
                  {entry.muscleContraction && (
                    <span className="ml-2 font-semibold text-[#FCD34D]">
                      [PERINGATAN: Otot Tegang]
                    </span>
                  )}
                  {entry.fastDeflation && (
                    <span className="ml-2 font-semibold text-[#FCD34D]">
                      [PERINGATAN: TURUN TERLALU CEPAT]
                    </span>
                  )}
                  <span className="ml-2 text-[10px] text-[#607D9B]">{entry.rawText}</span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right 5 cols: Multi-file CSV Output Archive for comparison */}
      <div className="glass-card flex flex-col rounded-[22px] p-4 lg:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#DFF5EC] text-[#0E8A5F]">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-[#111E2E]">
                Arsip Output CSV ({csvExports.length})
              </h3>
              <p className="text-[10.5px] text-[#60768D]">
                Otomatis tersimpan tiap pengukuran selesai untuk komparasi
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#D3E2F2] bg-white px-2.5 py-1 text-[10.5px] font-semibold text-[#3C5269]">
              <input
                type="checkbox"
                checked={autoDownloadCsv}
                onChange={(e) => setAutoDownloadCsv(e.target.checked)}
                className="h-3 w-3 accent-[#1F82EB]"
              />
              <span>Auto-download</span>
            </label>
            {csvExports.length > 0 && (
              <button
                type="button"
                onClick={clearCsvExports}
                className="inline-flex items-center gap-1 rounded-full bg-[#FFE8EE] px-2.5 py-1 text-[10.5px] font-semibold text-[#D4174E] hover:bg-[#FFD6E1]"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Hapus</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 h-60 space-y-2 overflow-y-auto pr-1">
          {csvExports.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-[#C9DCEF] bg-white/50 p-4 text-center">
              <FileSpreadsheet className="h-6 w-6 text-[#8BA3BC]" aria-hidden="true" />
              <p className="mt-1.5 text-xs font-semibold text-[#3C5269]">
                Belum ada file CSV tersimpan
              </p>
              <p className="mt-0.5 text-[11px] text-[#60768D]">
                Saat ESP32 atau Simulasi mengirim hasil akhir, semua baris raw + hasil akhir
                otomatis dibuat menjadi 1 file CSV di sini &amp; folder{' '}
                <code className="font-mono-tabular">exports/</code>.
              </p>
            </div>
          ) : (
            csvExports.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-[#DCE8F4] bg-white/85 p-2.5 shadow-[0_2px_10px_rgba(24,78,136,0.04)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate font-mono-tabular text-[11px] font-bold text-[#111E2E]"
                      title={item.filename}
                    >
                      {item.filename}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[#60768D]">
                      {new Date(item.createdAt).toLocaleString('id-ID')} ·{' '}
                      <span className="font-semibold text-[#186EC8]">
                        {item.sampleCount} baris raw
                      </span>
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => downloadCsvFile(item.filename, item.csvContent)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#EAF3FD] px-2.5 py-1 text-[10.5px] font-semibold text-[#186EC8] hover:bg-[#D5E9FC]"
                      title="Unduh file CSV ini"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      <span>Unduh</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCsvExport(item.id)}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-[#7A90A6] hover:bg-[#FFE8EE] hover:text-[#D4174E]"
                      aria-label={`Hapus ${item.filename}`}
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                  {item.systolic !== null && item.diastolic !== null ? (
                    <span className="rounded-full bg-[#E8F2FD] px-2 py-0.5 font-mono-tabular text-[#146FD1]">
                      {item.systolic}/{item.diastolic} mmHg · HR {item.heartRate ?? '--'} · MAP{' '}
                      {item.map ?? '--'}
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#EEF3F9] px-2 py-0.5 text-[#566B82]">
                      Snapshot Raw
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2 py-0.5 ${
                      item.status.startsWith('INVALID_')
                        ? 'bg-[#FFE4EC] text-[#D4174E]'
                        : item.status === 'NORMAL'
                          ? 'bg-[#DFF5EC] text-[#0E8A5F]'
                          : 'bg-[#FEF2DC] text-[#B36B00]'
                    }`}
                  >
                    {item.status}
                  </span>
                  {item.savedToDisk && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-[#DFF5EC] px-2 py-0.5 text-[#0E8A5F]"
                      title={item.diskPath ?? 'Tersimpan di folder exports/'}
                    >
                      <HardDrive className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>exports/</span>
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
