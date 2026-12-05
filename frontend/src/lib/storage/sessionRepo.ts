import { openDB, type IDBPDatabase } from 'idb';
import type {
  MeasurementSession,
  SessionSample,
  SignalQuality,
} from '@/lib/types/telemetry';

const DB_NAME = 'telebp-local-db';
const DB_VERSION = 1;
const STORE_NAME = 'sessions';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('startedAt', 'startedAt');
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Evaluates measurement signal quality based on sample count, dropout gaps (> 3000 ms),
 * and implausible pressure spikes (negative or extreme values).
 */
export function evaluateSignalQuality(
  samples: SessionSample[],
  durationMs: number,
  hadOfflineDropout: boolean,
): SignalQuality {
  if (samples.length < 4 || durationMs < 2000) {
    return 'invalid';
  }

  let hasImplausible = false;
  let maxGapMs = 0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!Number.isFinite(s.p) || s.p < -2 || s.p > 400) {
      hasImplausible = true;
    }
    if (i > 0) {
      const gap = s.t - samples[i - 1].t;
      if (gap > maxGapMs) maxGapMs = gap;
    }
  }

  if (hasImplausible) return 'invalid';
  if (hadOfflineDropout || maxGapMs > 3000) return 'degraded';

  const expectedSamples = Math.max(1, (durationMs / 1000) * 4);
  const coverage = samples.length / expectedSamples;
  if (coverage < 0.45) return 'degraded';

  return 'good';
}

export async function saveSession(session: MeasurementSession): Promise<void> {
  const db = await getDb();
  await db.put(STORE_NAME, session);
}

export async function listSessions(): Promise<MeasurementSession[]> {
  const db = await getDb();
  const all = (await db.getAll(STORE_NAME)) as MeasurementSession[];
  return all.sort((a, b) => b.startedAt - a.startedAt);
}

export async function deleteSession(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE_NAME, id);
}

export async function clearAllSessions(): Promise<void> {
  const db = await getDb();
  await db.clear(STORE_NAME);
}
