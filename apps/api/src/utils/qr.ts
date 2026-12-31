import { ERROR_CODES, type ScanType } from '@chgps/shared';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { env } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import { nowUtc } from './clock';

export interface QrTokenClaims {
  v: 1;
  kid: string;
  pid: string;
  pur: ScanType;
  jti: string;
  exp: number | null;
}

export interface QrKeyRing {
  activeKid: string;
  activeSecret: string;
  keysById: Record<string, string>;
}

/**
 * Parses active signing key and optional previous rotated keys (`kid:secret,kid2:secret2`).
 */
export function buildQrKeyRing(overrides?: {
  activeKid?: string;
  activeSecret?: string;
  previousSecretsRaw?: string;
}): QrKeyRing {
  const activeKid = (overrides?.activeKid ?? env.QR_SIGNING_KEY_ID).trim();
  const activeSecret = overrides?.activeSecret ?? env.QR_SIGNING_SECRET;
  const previousRaw = overrides?.previousSecretsRaw ?? env.QR_SIGNING_PREVIOUS_SECRETS;

  if (!activeKid || activeSecret.length < 16) {
    throw new Error('QR signing key configuration is invalid');
  }

  const keysById: Record<string, string> = {
    [activeKid]: activeSecret,
  };

  if (previousRaw.trim().length > 0) {
    for (const pair of previousRaw.split(',')) {
      const idx = pair.indexOf(':');
      if (idx <= 0) continue;
      const kid = pair.slice(0, idx).trim();
      const secret = pair.slice(idx + 1).trim();
      if (kid && secret.length >= 16 && !(kid in keysById)) {
        keysById[kid] = secret;
      }
    }
  }

  return { activeKid, activeSecret, keysById };
}

function computeHmac(signingInput: string, secret: string): Buffer {
  return crypto.createHmac('sha256', secret).update(signingInput).digest();
}

/**
 * Signs a zero-PII, purpose-bound Gate Pass QR payload (`EXIT` or `ENTRY`).
 */
export function signQrToken(
  input: {
    passId: string;
    purpose: ScanType;
    jti: string;
    expiresAt?: Date | null;
  },
  keyRing: QrKeyRing = buildQrKeyRing(),
): string {
  const claims: QrTokenClaims = {
    v: 1,
    kid: keyRing.activeKid,
    pid: input.passId,
    pur: input.purpose,
    jti: input.jti,
    exp: input.expiresAt ? Math.floor(input.expiresAt.getTime() / 1000) : null,
  };

  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const signingInput = `chgps.v1.${payloadB64}`;
  const sigB64 = computeHmac(signingInput, keyRing.activeSecret).toString('base64url');
  return `${signingInput}.${sigB64}`;
}

/**
 * Constant-time HMAC verification against active and rotated QR signing keys.
 * Does NOT reject expired `exp` automatically here so caller can apply phase-aware expiry (`EXIT` vs `ENTRY`).
 */
export function verifyQrTokenSignature(
  token: string,
  keyRing: QrKeyRing = buildQrKeyRing(),
): QrTokenClaims {
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'chgps' || parts[1] !== 'v1') {
    throw new AppError(400, ERROR_CODES.MALFORMED_QR_PAYLOAD, 'Malformed QR pass token format');
  }

  const payloadB64 = parts[2] ?? '';
  const sigB64 = parts[3] ?? '';
  if (!payloadB64 || !sigB64) {
    throw new AppError(400, ERROR_CODES.MALFORMED_QR_PAYLOAD, 'Malformed QR pass token segments');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new AppError(400, ERROR_CODES.MALFORMED_QR_PAYLOAD, 'Invalid QR pass payload encoding');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as { v?: unknown }).v !== 1 ||
    typeof (parsed as { kid?: unknown }).kid !== 'string' ||
    typeof (parsed as { pid?: unknown }).pid !== 'string' ||
    !mongoose.Types.ObjectId.isValid((parsed as { pid: string }).pid) ||
    ((parsed as { pur?: unknown }).pur !== 'EXIT' &&
      (parsed as { pur?: unknown }).pur !== 'ENTRY') ||
    typeof (parsed as { jti?: unknown }).jti !== 'string' ||
    (parsed as { jti: string }).jti.length < 8
  ) {
    throw new AppError(400, ERROR_CODES.MALFORMED_QR_PAYLOAD, 'Invalid QR pass claim structure');
  }

  const claims = parsed as QrTokenClaims;
  const secret = keyRing.keysById[claims.kid];
  if (!secret) {
    throw new AppError(400, ERROR_CODES.INVALID_QR_SIGNATURE, 'Unknown QR signing key identifier');
  }

  const expectedSig = computeHmac(`chgps.v1.${payloadB64}`, secret);
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    throw new AppError(400, ERROR_CODES.MALFORMED_QR_PAYLOAD, 'Invalid QR signature encoding');
  }

  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    throw new AppError(400, ERROR_CODES.INVALID_QR_SIGNATURE, 'Invalid QR pass signature');
  }

  return claims;
}

export function isExitTokenExpired(claims: QrTokenClaims, now: Date = nowUtc()): boolean {
  if (claims.exp === null) {
    return false;
  }
  return Math.floor(now.getTime() / 1000) > claims.exp;
}
