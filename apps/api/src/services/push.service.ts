import type { ExpoPushMessage, ExpoPushTicket } from 'expo-server-sdk';
import { DeviceTokenModel } from '../models';

export interface PushSendResult {
  attempted: number;
  sent: number;
  deactivatedTokens: number;
  failed: number;
}

export type PushChunkSender = (messages: ExpoPushMessage[]) => Promise<ExpoPushTicket[]>;

const EXPO_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9._-]+\]$/;

function isValidExpoPushToken(token: string): boolean {
  return EXPO_TOKEN_REGEX.test(token);
}

function chunkMessages<T>(items: T[], size = 100): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

let cachedExpoClient: {
  sendPushNotificationsAsync: (chunk: ExpoPushMessage[]) => Promise<ExpoPushTicket[]>;
} | null = null;

async function getLiveExpoClient() {
  if (!cachedExpoClient) {
    // Load ESM expo-server-sdk dynamically so CommonJS build & Jest stay compatible cleanly.
    const loadEsm = new Function('specifier', 'return import(specifier)') as (
      specifier: string,
    ) => Promise<typeof import('expo-server-sdk')>;
    const mod = await loadEsm('expo-server-sdk');
    cachedExpoClient = new mod.Expo();
  }
  return cachedExpoClient;
}

const defaultChunkSender: PushChunkSender = async (messages) => {
  if (process.env.NODE_ENV === 'test') {
    return messages.map((_m, idx) => ({ status: 'ok', id: `synthetic-ticket-${idx}` }));
  }
  const client = await getLiveExpoClient();
  return client.sendPushNotificationsAsync(messages);
};

let activePushSender: PushChunkSender = defaultChunkSender;
let retryBaseDelayMs = 200;

export function setPushTransportForTests(
  sender: PushChunkSender | null,
  options?: { retryDelayMs?: number },
): void {
  activePushSender = sender ?? defaultChunkSender;
  retryBaseDelayMs = options?.retryDelayMs ?? (process.env.NODE_ENV === 'test' ? 5 : 200);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Dispatches privacy-safe push messages to active registered Android devices for `userIds`,
 * applying bounded retry/backoff on transient transport failures and pruning invalid tokens.
 */
export async function sendPushToUsers(input: {
  userIds: string[];
  title: string;
  body: string;
  data: Record<string, string>;
  priority?: 'default' | 'high';
  maxRetries?: number;
}): Promise<PushSendResult> {
  if (input.userIds.length === 0) {
    return { attempted: 0, sent: 0, deactivatedTokens: 0, failed: 0 };
  }

  const tokens = await DeviceTokenModel.find({
    userId: { $in: input.userIds },
    isActive: true,
  })
    .select('expoPushToken')
    .lean();

  if (tokens.length === 0) {
    return { attempted: 0, sent: 0, deactivatedTokens: 0, failed: 0 };
  }

  const messages: ExpoPushMessage[] = [];
  const invalidFormatTokens: string[] = [];

  for (const row of tokens) {
    if (isValidExpoPushToken(row.expoPushToken)) {
      messages.push({
        to: row.expoPushToken,
        title: input.title,
        body: input.body,
        data: input.data,
        priority: input.priority ?? 'high',
        sound: 'default',
      });
    } else {
      invalidFormatTokens.push(row.expoPushToken);
    }
  }

  let deactivatedTokens = 0;
  if (invalidFormatTokens.length > 0) {
    await DeviceTokenModel.updateMany(
      { expoPushToken: { $in: invalidFormatTokens } },
      { $set: { isActive: false } },
    );
    deactivatedTokens += invalidFormatTokens.length;
  }

  let sent = 0;
  let failed = 0;
  const maxRetries = input.maxRetries ?? 3;
  const chunks = chunkMessages(messages, 100);

  for (const chunk of chunks) {
    let tickets: ExpoPushTicket[] | null = null;
    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        tickets = await activePushSender(chunk);
        break;
      } catch {
        if (attempt < maxRetries) {
          await sleep(retryBaseDelayMs * attempt);
        }
      }
    }

    if (!tickets) {
      failed += chunk.length;
      continue;
    }

    const deadTokens: string[] = [];
    tickets.forEach((ticket, index) => {
      if (ticket.status === 'ok') {
        sent += 1;
        return;
      }
      failed += 1;
      const errCode = ticket.details?.error;
      if (errCode === 'DeviceNotRegistered') {
        const msgToken = chunk[index]?.to;
        if (typeof msgToken === 'string') {
          deadTokens.push(msgToken);
        }
      }
    });

    if (deadTokens.length > 0) {
      await DeviceTokenModel.updateMany(
        { expoPushToken: { $in: deadTokens } },
        { $set: { isActive: false } },
      );
      deactivatedTokens += deadTokens.length;
    }
  }

  return {
    attempted: messages.length,
    sent,
    deactivatedTokens,
    failed,
  };
}
