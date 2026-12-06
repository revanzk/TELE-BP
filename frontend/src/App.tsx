import { useEffect, useState } from 'react';
import { AppShell, type NavTab } from '@/app/AppShell';
import { LiveDashboardPage } from '@/app/pages/LiveDashboardPage';
import { SessionView } from '@/components/session/SessionView';
import { HistoryView } from '@/components/history/HistoryView';
import { AssistantView } from '@/components/assistant/AssistantView';
import { DiagnosticsView } from '@/components/diagnostics/DiagnosticsView';
import { useTelemetryStore } from '@/stores/telemetryStore';
import { useSessionStore } from '@/stores/sessionStore';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('live');
  const [queuedPrompt, setQueuedPrompt] = useState<string | null>(null);
  const { device, latestReading, simulationActive, connectMqtt } = useTelemetryStore();
  const { activeSession, loadHistory, recordSample, markOfflineDropout } = useSessionStore();

  useEffect(() => {
    void loadHistory();
    // Auto-connect ke broker HiveMQ WSS saat web dibuka agar ESP32 langsung terbaca
    connectMqtt();
  }, [loadHistory, connectMqtt]);

  // Pipe live 4 Hz telemetry into active session recorder
  useEffect(() => {
    if (!activeSession || !latestReading) return;
    recordSample(
      latestReading.tekanan,
      latestReading.batas_tercapai,
      latestReading.receivedAt,
    );
  }, [latestReading, activeSession !== null, recordSample]);

  // Mark session degraded if device drops offline mid-session
  useEffect(() => {
    if (!activeSession) return;
    if (!device.deviceOnline && !simulationActive) {
      markOfflineDropout();
    }
  }, [activeSession !== null, device.deviceOnline, simulationActive, markOfflineDropout]);

  const handleAskAssistantFromHome = (prompt: string) => {
    setQueuedPrompt(prompt);
    setActiveTab('assistant');
  };

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      connectionStatus={device.connectionStatus}
      deviceOnline={device.deviceOnline}
      deviceId={device.deviceId}
      simulationActive={simulationActive}
    >
      {activeTab === 'live' && (
        <LiveDashboardPage
          onStartSessionTab={() => setActiveTab('session')}
          onAskAssistant={handleAskAssistantFromHome}
        />
      )}
      {activeTab === 'session' && (
        <SessionView onOpenAssistant={() => setActiveTab('assistant')} />
      )}
      {activeTab === 'history' && <HistoryView />}
      {activeTab === 'assistant' && (
        <AssistantView
          initialPrompt={queuedPrompt}
          onConsumeInitialPrompt={() => setQueuedPrompt(null)}
        />
      )}
      {activeTab === 'diagnostics' && <DiagnosticsView />}
    </AppShell>
  );
}
