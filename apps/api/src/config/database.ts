import mongoose from 'mongoose';
import os from 'os';

export interface DatabaseHealth {
  connected: boolean;
  readyState: number;
  stateLabel: string;
}

const READY_STATE_LABELS: Record<number, string> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export async function connectDatabase(uri: string): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  return mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    runtimeAdapters: { os },
  });
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export async function getDatabaseHealth(): Promise<DatabaseHealth> {
  const readyState = mongoose.connection.readyState;
  const stateLabel = READY_STATE_LABELS[readyState] ?? 'unknown';

  if (readyState !== 1 || !mongoose.connection.db) {
    return { connected: false, readyState, stateLabel };
  }

  try {
    await mongoose.connection.db.admin().ping();
    return { connected: true, readyState, stateLabel };
  } catch {
    return { connected: false, readyState, stateLabel };
  }
}
