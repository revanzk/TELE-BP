import { create } from 'zustand';
import {
  deleteSession,
  evaluateSignalQuality,
  listSessions,
  saveSession,
} from '@/lib/storage/sessionRepo';
import type { MeasurementSession, SessionSample } from '@/lib/types/telemetry';

interface ActiveSessionDraft {
  id: string;
  deviceId: string;
  startedAt: number;
  isCalibrated: boolean;
  peakPressure: number;
  limitReached: boolean;
  hadOfflineDropout: boolean;
  samples: SessionSample[];
}

interface SessionStoreState {
  activeSession: ActiveSessionDraft | null;
  lastCompletedSession: MeasurementSession | null;
  history: MeasurementSession[];
  loadingHistory: boolean;

  loadHistory: () => Promise<void>;
  startSession: (deviceId: string, isCalibrated: boolean) => void;
  recordSample: (pressure: number, limitReached: boolean, timestampMs?: number) => void;
  markOfflineDropout: () => void;
  finishSession: (notes?: string) => Promise<MeasurementSession | null>;
  cancelSession: () => void;
  removeSession: (id: string) => Promise<void>;
}

export const useSessionStore = create<SessionStoreState>((set, get) => ({
  activeSession: null,
  lastCompletedSession: null,
  history: [],
  loadingHistory: false,

  loadHistory: async () => {
    set({ loadingHistory: true });
    try {
      const items = await listSessions();
      set({ history: items, loadingHistory: false });
    } catch {
      set({ loadingHistory: false });
    }
  },

  startSession: (deviceId, isCalibrated) => {
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `sess-${Date.now()}`;
    set({
      activeSession: {
        id,
        deviceId,
        startedAt: Date.now(),
        isCalibrated,
        peakPressure: 0,
        limitReached: false,
        hadOfflineDropout: false,
        samples: [],
      },
      lastCompletedSession: null,
    });
  },

  recordSample: (pressure, limitReached, timestampMs = Date.now()) => {
    const active = get().activeSession;
    if (!active) return;

    const relT = Math.max(0, timestampMs - active.startedAt);
    const nextSamples = [...active.samples, { t: relT, p: pressure, limit: limitReached }];
    set({
      activeSession: {
        ...active,
        peakPressure: Math.max(active.peakPressure, pressure),
        limitReached: active.limitReached || limitReached,
        samples: nextSamples,
      },
    });
  },

  markOfflineDropout: () => {
    const active = get().activeSession;
    if (!active || active.hadOfflineDropout) return;
    set({
      activeSession: {
        ...active,
        hadOfflineDropout: true,
      },
    });
  },

  finishSession: async (notes = '') => {
    const active = get().activeSession;
    if (!active) return null;

    const endedAt = Date.now();
    const durationMs = Math.max(0, endedAt - active.startedAt);
    const signalQuality = evaluateSignalQuality(
      active.samples,
      durationMs,
      active.hadOfflineDropout,
    );

    const completed: MeasurementSession = {
      id: active.id,
      deviceId: active.deviceId,
      startedAt: active.startedAt,
      endedAt,
      durationMs,
      peakPressure: Number(active.peakPressure.toFixed(2)),
      limitReached: active.limitReached,
      isCalibrated: active.isCalibrated,
      signalQuality,
      samples: active.samples,
      notes: notes.trim(),
    };

    try {
      await saveSession(completed);
    } catch {
      // Fallback to in-memory history if IndexedDB unavailable
    }

    set((s) => ({
      activeSession: null,
      lastCompletedSession: completed,
      history: [completed, ...s.history],
    }));

    return completed;
  },

  cancelSession: () => set({ activeSession: null }),

  removeSession: async (id) => {
    try {
      await deleteSession(id);
    } catch {
      // Ignore storage errors
    }
    set((s) => ({
      history: s.history.filter((item) => item.id !== id),
    }));
  },
}));
