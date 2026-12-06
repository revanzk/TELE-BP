import {
  Activity,
  ArrowRight,
  Bot,
  CheckCircle2,
  FileSpreadsheet,
  Heart,
  History,
  Radio,
  Sparkles,
  Terminal,
  Wifi,
} from 'lucide-react';
import type { NavTab } from '@/app/AppShell';
import { useSessionStore } from '@/stores/sessionStore';
import { useTelemetryStore } from '@/stores/telemetryStore';

interface HomePageProps {
  onNavigate: (tab: NavTab) => void;
  onStartQuickCheckup: () => void;
}

export function HomePage({ onNavigate, onStartQuickCheckup }: HomePageProps) {
  const {
    device,
    latestFinalResult,
    csvExports,
    simulationActive,
    mqttStatusDetail,
  } = useTelemetryStore();
  const { history } = useSessionStore();

  const isBrokerReady = device.connectionStatus === 'connected' || simulationActive;

  const featureCards: Array<{
    tab: NavTab;
    title: string;
    badge: string;
    description: string;
    cta: string;
    icon: typeof Radio;
    accentBg: string;
    accentText: string;
    glowClass: string;
    featured?: boolean;
  }> = [
    {
      tab: 'session',
      title: 'Sesi Ukur Realtime',
      badge: 'Fitur Utama',
      description:
        'Monitor tekanan manset 0–170 mmHg, hologram 3D + detak jantung, kalkulasi SBP/DBP/MAP/HR otomatis, Serial Monitor ESP32, dan auto-export CSV.',
      cta: 'Buka Sesi Ukur',
      icon: Radio,
      accentBg: 'bg-[#DCEEFF]',
      accentText: 'text-[#186EC8]',
      glowClass: 'bg-[#58B9FF]/25',
      featured: true,
    },
    {
      tab: 'history',
      title: 'Riwayat Pengukuran',
      badge: `${history.length} Sesi`,
      description:
        'Tinjau kembali hasil sesi sebelumnya, puncak tekanan manset, durasi deflasi, kualitas sinyal, serta catatan klasifikasi AHA.',
      cta: 'Lihat Riwayat',
      icon: History,
      accentBg: 'bg-[#ECE6FF]',
      accentText: 'text-[#6E45D8]',
      glowClass: 'bg-[#A88BFF]/25',
    },
    {
      tab: 'assistant',
      title: 'Asisten AI Tele-BP',
      badge: 'DeepSeek V4.1',
      description:
        'Konsultasi edukatif berbahasa Indonesia yang membaca hasil tekanan darah ESP32 terakhir Anda, panduan posisi duduk, dan edukasi kesehatan.',
      cta: 'Tanya Asisten AI',
      icon: Bot,
      accentBg: 'bg-[#DFF5EC]',
      accentText: 'text-[#0E8A5F]',
      glowClass: 'bg-[#5CE6B5]/25',
    },
    {
      tab: 'diagnostics',
      title: 'Diagnostik & MQTT',
      badge: isBrokerReady ? 'Terhubung' : 'Siaga',
      description:
        'Atur broker HiveMQ WSS, uji simulator 4 Hz, sesuaikan faktor kalibrasi SKALA_MMHG (23800), dan inspeksi payload JSON mentah.',
      cta: 'Buka Diagnostik',
      icon: Terminal,
      accentBg: 'bg-[#FFF0E2]',
      accentText: 'text-[#C26A0B]',
      glowClass: 'bg-[#FFB36B]/25',
    },
  ];

  const steps = [
    {
      num: '01',
      title: 'Pasang Manset & Konek',
      desc: 'Duduk tegak, kaki menapak, pasang manset 2–3 cm di atas siku sejajar jantung. Koneksi MQTT HiveMQ tersambung otomatis.',
    },
    {
      num: '02',
      title: 'Pompa Hingga 170 mmHg',
      desc: 'Buka menu Sesi Ukur, klik tombol Test, pompa sampai LED Merah berkedip (≥170 mmHg), lalu buka katup perlahan (2–4 mmHg/dtk).',
    },
    {
      num: '03',
      title: 'Hasil & CSV Otomatis',
      desc: 'Setelah turun ≤45 mmHg, SBP/DBP, Detak Jantung, MAP, status AHA, dan file .csv otomatis tersimpan lalu tes berhenti sendiri.',
    },
  ];

  return (
    <div className="space-y-4">
      {/* Top Hero Bento: Welcome CTA + Live Clinical Snapshot */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="glass-card-ocean relative overflow-hidden rounded-[26px] p-6 text-white lg:col-span-7">
          <div
            className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#6BD5FF]/25 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-16 left-10 h-44 w-44 rounded-full bg-[#4BE8C8]/20 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative flex h-full flex-col justify-between gap-5">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white/95 backdrop-blur-sm">
                <Wifi className="h-3.5 w-3.5 text-[#7BF6D3]" aria-hidden="true" />
                <span>
                  {isBrokerReady
                    ? `MQTT Aktif · ${device.deviceId}`
                    : 'Menghubungkan ke Broker HiveMQ...'}
                </span>
              </div>

              <h2 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-[28px]">
                Beranda Tele-BP Checkup
              </h2>
              <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-white/85 sm:text-sm">
                Pusat kendali pemantauan tekanan darah osilometrik berbasis ESP32 + HX710B.
                Pilih fitur di bawah untuk memulai pengukuran realtime, meninjau arsip CSV,
                atau berkonsultasi dengan Asisten AI.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onStartQuickCheckup}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-bold text-[#1465C0] shadow-[0_10px_24px_rgba(7,35,76,0.22)] transition-transform hover:scale-[1.02]"
              >
                <Radio className="h-4 w-4" aria-hidden="true" />
                <span>Mulai Sesi Ukur</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('assistant')}
                className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/25"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#7BF6D3]" aria-hidden="true" />
                <span>Tanya Asisten AI</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right 5 cols: Live Quick Snapshot */}
        <section className="glass-card flex flex-col justify-between rounded-[26px] p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#111E2E]">Ringkasan Terkini</h3>
              <p className="truncate text-[11px] text-[#60768D]" title={mqttStatusDetail}>
                {mqttStatusDetail}
              </p>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[10.5px] font-semibold ${
                isBrokerReady
                  ? 'bg-[#DFF5EC] text-[#0E8A5F]'
                  : 'bg-[#FEF2DC] text-[#B36B00]'
              }`}
            >
              {isBrokerReady ? 'Siap Ukur' : 'Menyambung'}
            </span>
          </div>

          <div className="mt-3.5 grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-[#DCE8F4] bg-white/80 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#60768D]">
                <Activity className="h-3.5 w-3.5 text-[#186EC8]" aria-hidden="true" />
                <span>Tekanan Darah</span>
              </div>
              <p className="mt-1 font-mono-tabular text-lg font-bold text-[#111E2E]">
                {latestFinalResult
                  ? `${Math.round(latestFinalResult.systolic_mmHg)}/${Math.round(latestFinalResult.diastolic_mmHg)}`
                  : '-- / --'}
                <span className="ml-1 text-[10.5px] font-normal text-[#6B8096]">mmHg</span>
              </p>
              <span className="mt-1 inline-block rounded-full bg-[#EAF3FD] px-2 py-0.5 text-[10px] font-semibold text-[#186EC8]">
                {latestFinalResult ? latestFinalResult.status : 'Belum diukur'}
              </span>
            </div>

            <div className="rounded-2xl border border-[#DCE8F4] bg-white/80 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#60768D]">
                <Heart className="h-3.5 w-3.5 text-[#D92D63]" aria-hidden="true" />
                <span>Detak Jantung</span>
              </div>
              <p className="mt-1 font-mono-tabular text-lg font-bold text-[#111E2E]">
                {latestFinalResult ? Math.round(latestFinalResult.heart_rate_bpm) : '--'}
                <span className="ml-1 text-[10.5px] font-normal text-[#6B8096]">BPM</span>
              </p>
              <span className="mt-1 inline-block rounded-full bg-[#FFE4EC] px-2 py-0.5 text-[10px] font-semibold text-[#D4174E]">
                {latestFinalResult ? `MAP ${Math.round(latestFinalResult.map_mmHg)} mmHg` : 'MAP --'}
              </span>
            </div>

            <div className="rounded-2xl border border-[#DCE8F4] bg-white/80 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#60768D]">
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#0E8A5F]" aria-hidden="true" />
                <span>Arsip CSV</span>
              </div>
              <p className="mt-1 font-mono-tabular text-lg font-bold text-[#111E2E]">
                {csvExports.length}
                <span className="ml-1 text-[10.5px] font-normal text-[#6B8096]">file</span>
              </p>
            </div>

            <div className="rounded-2xl border border-[#DCE8F4] bg-white/80 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#60768D]">
                <History className="h-3.5 w-3.5 text-[#6E45D8]" aria-hidden="true" />
                <span>Riwayat Sesi</span>
              </div>
              <p className="mt-1 font-mono-tabular text-lg font-bold text-[#111E2E]">
                {history.length}
                <span className="ml-1 text-[10.5px] font-normal text-[#6B8096]">sesi</span>
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Menu Fitur Utama (4 Clean Interactive Cards) */}
      <section aria-label="Menu fitur utama Tele-BP">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#111E2E]">Menu Fitur Utama</h3>
          <span className="text-[11px] text-[#60768D]">Klik kartu untuk membuka fitur</span>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {featureCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.tab}
                type="button"
                onClick={() => onNavigate(card.tab)}
                className={`glass-card group relative flex flex-col justify-between overflow-hidden rounded-[22px] p-4 text-left transition-all hover:-translate-y-0.5 hover:bg-white/95 ${
                  card.featured ? 'ring-1 ring-[#3594FF]/45' : ''
                }`}
              >
                <div
                  className={`pointer-events-none absolute -bottom-10 -right-10 h-28 w-28 rounded-full blur-2xl ${card.glowClass}`}
                  aria-hidden="true"
                />

                <div className="relative">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-2xl ${card.accentBg} ${card.accentText}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${card.accentBg} ${card.accentText}`}
                    >
                      {card.badge}
                    </span>
                  </div>

                  <h4 className="mt-3 text-sm font-bold text-[#111E2E]">{card.title}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-[#60768D]">{card.description}</p>
                </div>

                <div className="relative mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#186EC8] group-hover:gap-2">
                  <span>{card.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform" aria-hidden="true" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Panduan Singkat 3 Langkah */}
      <section className="glass-card rounded-[22px] p-4">
        <div className="mb-2.5 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-[#0E8A5F]" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wide text-[#3C5269]">
            Alur Pengukuran Cepat (ESP32 · Batas 170 mmHg)
          </h3>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {steps.map((step) => (
            <div
              key={step.num}
              className="rounded-2xl border border-[#DCE8F4] bg-white/75 px-3.5 py-2.5"
            >
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[#EAF3FD] px-2 py-0.5 font-mono-tabular text-[10.5px] font-bold text-[#186EC8]">
                  {step.num}
                </span>
                <span className="text-xs font-bold text-[#111E2E]">{step.title}</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#60768D]">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
