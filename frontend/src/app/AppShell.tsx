import type { ReactNode } from 'react';
import {
  Activity,
  Bot,
  HeartPulse,
  History,
  Home,
  Radio,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { ConnectionStatus } from '@/lib/types/telemetry';

export type NavTab = 'live' | 'session' | 'history' | 'assistant' | 'diagnostics';

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  connectionStatus: ConnectionStatus;
  deviceOnline: boolean;
  deviceId: string;
  simulationActive: boolean;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
  { id: 'live', label: 'Beranda', icon: Home },
  { id: 'session', label: 'Sesi Ukur', icon: Radio },
  { id: 'history', label: 'Riwayat', icon: History },
  { id: 'assistant', label: 'Asisten AI', icon: Bot },
  { id: 'diagnostics', label: 'Diagnostik', icon: Terminal },
];

export function AppShell({
  activeTab,
  onSelectTab,
  connectionStatus,
  deviceOnline,
  deviceId,
  simulationActive,
  children,
}: AppShellProps) {
  const statusLabel = simulationActive
    ? 'Simulasi 4 Hz'
    : connectionStatus === 'reconnecting'
      ? 'Menyambung...'
      : connectionStatus === 'connected'
        ? deviceOnline
          ? 'Alat Online'
          : 'MQTT Siaga'
        : connectionStatus === 'connecting'
          ? 'Menghubungkan...'
          : 'Terputus';

  const statusTone = simulationActive
    ? 'bg-[#E3F2FF] text-[#146FD1] border-[#BBDDFB]'
    : connectionStatus === 'connected' && deviceOnline
      ? 'bg-[#DFF6EC] text-[#0C885E] border-[#B6E8D4]'
      : connectionStatus === 'connected'
        ? 'bg-[#E8F3FF] text-[#146FD1] border-[#C5E0FC]'
        : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
          ? 'bg-[#FEF3DD] text-[#B36B00] border-[#F8DCA4]'
          : 'bg-white/80 text-[#5C728A] border-[#D8E5F2]';

  return (
    <div className="min-h-screen px-2 py-2 sm:px-4 sm:py-3 lg:px-5 lg:py-3.5">
      {/* Main Frosted Glass Application Shell (matching webdesign_clean.webp) */}
      <div className="glass-shell mx-auto flex min-h-[calc(100vh-1.75rem)] w-full max-w-[1440px] flex-col rounded-[24px] sm:rounded-[30px]">
        {/* Top Clean Navigation Header */}
        <header className="flex flex-wrap items-center justify-between gap-2.5 px-4 pb-2 pt-3 sm:px-6 sm:pt-3.5">
          {/* Left: Clean Brand Identity */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-[#3798FF] to-[#1A73E8] text-white shadow-[0_6px_16px_rgba(26,115,232,0.28)]">
              <HeartPulse className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="flex items-baseline gap-2">
              <h1 className="text-base font-bold tracking-tight text-[#111E2E]">Tele-BP</h1>
              <span className="hidden rounded-full bg-white/80 px-2 py-0.5 font-mono-tabular text-[11px] font-medium text-[#60768D] sm:inline-block">
                {deviceId}
              </span>
            </div>
          </div>

          {/* Center: Floating Pill Navigation Bar */}
          <nav
            aria-label="Navigasi utama"
            className="order-3 flex w-full items-center gap-1.5 overflow-x-auto pb-1 lg:order-2 lg:w-auto lg:pb-0"
          >
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all focus-visible:outline-2 focus-visible:outline-[#1F82EB] ${
                    active
                      ? 'pill-blue-active text-white'
                      : 'bg-white/75 text-[#495E75] hover:bg-white hover:text-[#111E2E]'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Frosted Live Connection Status Pill */}
          <div className="order-2 flex items-center gap-2 lg:order-3">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold ${statusTone}`}
              role="status"
              aria-live="polite"
            >
              {connectionStatus === 'reconnecting' ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : deviceOnline || simulationActive || connectionStatus === 'connected' ? (
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{statusLabel}</span>
            </div>
          </div>
        </header>

        {/* Main Content Canvas */}
        <main className="flex-1 px-4 pb-3 pt-1 sm:px-6 sm:pb-4">{children}</main>

        {/* Subtle Non-Intrusive Prototype Safety Footer Strip */}
        <footer
          role="note"
          className="mx-4 mb-3 flex items-center gap-2 rounded-2xl border border-[#F5D69C]/70 bg-[#FFF9EC]/80 px-3.5 py-1.5 text-[10.5px] text-[#7A5212] sm:mx-6 sm:mb-3.5"
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#D98200]" aria-hidden="true" />
          <p className="leading-snug">
            <strong className="font-semibold text-[#5C3B08]">Prototipe Edukasi &amp; Penelitian:</strong>{' '}
            Tele-BP bukan alat medis tersertifikasi. Pembacaan tekanan belum terkalibrasi klinis dan tidak boleh
            dijadikan dasar diagnosis atau perubahan obat.
          </p>
        </footer>
      </div>
    </div>
  );
}
