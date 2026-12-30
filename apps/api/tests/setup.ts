import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { assertSafeTestDatabaseUri } from '../src/utils/dbTransaction';

export function getTestMongoUri(): string {
  const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017/chgps_test';
  assertSafeTestDatabaseUri(uri);
  return uri;
}

export async function connectIsolatedTestDb(): Promise<void> {
  const uri = getTestMongoUri();
  await connectDatabase(uri);
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
}

export async function clearTestCollections(): Promise<void> {
  if (mongoose.connection.readyState !== 1) {
    return;
  }
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

export async function disconnectIsolatedTestDb(): Promise<void> {
  await disconnectDatabase();
}
