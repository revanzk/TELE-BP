import { useEffect, useRef, useState } from 'react';
import { AppShell, type NavTab } from '@/app/AppShell';
import { HomePage } from '@/app/pages/HomePage';
import { LiveDashboardPage } from '@/app/pages/LiveDashboardPage';
import { HistoryView } from '@/components/history/HistoryView';
import { AssistantView } from '@/components/assistant/AssistantView';
import { DiagnosticsView } from '@/components/diagnostics/DiagnosticsView';
import { useTelemetryStore } from '@/stores/telemetryStore';
import { useSessionStore } from '@/stores/sessionStore';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('live');
  const [queuedPrompt, setQueuedPrompt] = useState<string | null>(null);
  const {
    device,
    latestReading,
    latestFinalResult,
    checkupStatus,
    simulationActive,
    connectMqtt,
  } = useTelemetryStore();
  const {
    activeSession,
    loadHistory,
    startSession,
    recordSample,
    finishSession,
    markOfflineDropout,
  } = useSessionStore();
  const savedResultStampRef = useRef<number | null>(null);

  useEffect(() => {
    void loadHistory();
    // Auto-connect ke broker HiveMQ WSS saat web dibuka agar ESP32 langsung terbaca
    connectMqtt();
  }, [loadHistory, connectMqtt]);

  // Auto-create / finalize measurement session in Riwayat whenever a Test run starts & completes
  useEffect(() => {
    if (checkupStatus === 'running' && !activeSession) {
      startSession(device.deviceId, device.isCalibrated);
    }
  }, [checkupStatus, activeSession, device.deviceId, device.isCalibrated, startSession]);

  useEffect(() => {
    if (
      checkupStatus === 'completed' &&
      activeSession &&
      latestFinalResult &&
      savedResultStampRef.current !== latestFinalResult.receivedAt
    ) {
      savedResultStampRef.current = latestFinalResult.receivedAt;
      const summary = `${Math.round(latestFinalResult.systolic_mmHg)}/${Math.round(latestFinalResult.diastolic_mmHg)} mmHg · HR ${Math.round(latestFinalResult.heart_rate_bpm)} BPM · MAP ${Math.round(latestFinalResult.map_mmHg)} · ${latestFinalResult.status}`;
      void finishSession(summary);
    }
  }, [checkupStatus, activeSession, latestFinalResult, finishSession]);

  // Pipe live telemetry into active session recorder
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
    if (!device.deviceOnline && !simulationActive && device.connectionStatus !== 'connected') {
      markOfflineDropout();
    }
  }, [
    activeSession !== null,
    device.deviceOnline,
    device.connectionStatus,
    simulationActive,
    markOfflineDropout,
  ]);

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
        <HomePage
          onNavigate={setActiveTab}
          onStartQuickCheckup={() => setActiveTab('session')}
        />
      )}
      {activeTab === 'session' && (
        <LiveDashboardPage
          onOpenHistoryTab={() => setActiveTab('history')}
          onAskAssistant={handleAskAssistantFromHome}
        />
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
