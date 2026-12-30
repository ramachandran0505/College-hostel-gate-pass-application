import mongoose, { type ClientSession } from 'mongoose';

export async function isReplicaSetConnected(): Promise<boolean> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    return Boolean(hello.setName);
  } catch {
    return false;
  }
}

export interface TransactionOptions {
  requireReplicaSet?: boolean;
}

/**
 * Executes `work` inside a MongoDB multi-document ACID transaction when connected to a Replica Set.
 * If `requireReplicaSet` is false and MongoDB is standalone, falls back to running without a session.
 */
export async function runInTransaction<T>(
  work: (session: ClientSession | null) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const hasReplicaSet = await isReplicaSetConnected();
  if (!hasReplicaSet) {
    if (options.requireReplicaSet) {
      throw new Error('MongoDB Replica Set is required for multi-document ACID transaction');
    }
    return work(null);
  }

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/**
 * Guards test suites from accidentally connecting to development or production databases.
 */
export function assertSafeTestDatabaseUri(uri: string): void {
  const dbNameMatch = uri.match(/\/([^/?]+)(?:\?|$)/);
  const dbName = dbNameMatch?.[1] ?? '';
  if (!dbName || !/(^chgps_test|[_-]test)/i.test(dbName) || /prod|dev/i.test(dbName)) {
    throw new Error(
      `Refusing to run tests against non-test MongoDB database "${dbName || uri}". Database name must target an isolated *_test database.`,
    );
  }
}
