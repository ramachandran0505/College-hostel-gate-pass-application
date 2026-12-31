# Security Plan & Threat Model — CHGPS

## 1. Security Objectives

CHGPS safeguards student physical safety, institutional accountability, and personal data privacy. Every security control operates under **Zero Trust at the Client Boundary**: the Android app is treated as an untrusted client, and all authentication, RBAC, rule enforcement, timestamps, and state transitions are verified on the backend server.

---

## 2. STRIDE Threat Model & Mitigations

| Threat | Target / Vector | Mitigation in CHGPS |
| :--- | :--- | :--- |
| **Spoofing** | Forged login, stolen JWT, forged QR screenshot | Argon2id/bcrypt password hashes; short-lived JWTs (15m); HMAC-SHA256 signed QR payload bound to `passId`, `jti`, `phase`, `exp`. |
| **Tampering** | Modifying QR payload dates/roll no, editing request params | QR payload includes HMAC-SHA256 signature verified with `crypto.timingSafeEqual`; Zod strict schemas strip unknown fields. |
| **Repudiation** | Warden or Guard denying an approval or gate scan | Append-only `AuditLog` records `actorId`, `actorRole`, `action`, `entityId`, `hostelId`, IP, and server timestamp for every critical mutation. |
| **Information Disclosure** | Guard viewing private leave reasons; tokens leaked in `AsyncStorage` or logs | Field-level Mongoose projections redact `reason`/`destination` from Guards; mobile stores refresh tokens in Android Keystore (`expo-secure-store`); logger redacts secrets/tokens. |
| **Denial of Service** | Login brute force, QR verification flooding | Tiered Express rate limiting (`authLimiter`, `scanLimiter`, `apiLimiter`), 100 KB JSON body cap, indexed MongoDB queries. |
| **Elevation of Privilege** | Student calling `/approve`; Warden approving another hostel | `requireRole` + `requireHostelScope` middleware enforced on every route; self-approval checks; `USER_INACTIVE` check on every request. |

---

## 3. Authentication & Token Lifecycle Security

### 3.1 Dual-Token Architecture
- **Access Token (JWT)**:
  - Algorithm: `HS256` (or `RS256`) with 256-bit+ server secret (`JWT_ACCESS_SECRET`).
  - TTL: **15 minutes**.
  - Claims: `{ sub: userId, role, tokenVersion, jti, iat, exp }`.
  - Mobile Storage: **In-memory only** (never written to `AsyncStorage` or unencrypted disk).
- **Refresh Token**:
  - Format: 256-bit cryptographically random opaque token (`crypto.randomBytes(32).toString('base64url')`).
  - TTL: **7 days** (configurable via env).
  - Server Storage: SHA-256 hash stored in `RefreshToken` collection with `familyId`, `deviceId`, `expiresAt` (TTL index).
  - Mobile Storage: **Android Keystore-backed `expo-secure-store`** (`keychainAccessible` / Android Keystore encryption).

### 3.2 Refresh Token Rotation, Concurrency & Reuse Detection

- **Mobile Single-Flight Concurrency**: If multiple API requests fail with `401` simultaneously when the 15m access token expires, the mobile HTTP client coalesces them behind a single in-flight `/auth/refresh` promise (mutex) so the same `refreshToken` is never submitted twice in parallel.
- **Server Atomic Rotation**: `POST /auth/refresh` executes an atomic `findOneAndUpdate({ tokenHash, revokedAt: null, expiresAt: { $gt: now } }, { $set: { revokedAt: now, revokedReason: 'ROTATED', replacedByTokenHash } })`.
- **Session Revocation & Account Deactivation**:
  - `logout` revokes only the current `RefreshToken` and unregisters the device's `DeviceToken`.
  - `logout-all` and `change-password` increment `User.tokenVersion` (immediately invalidating active JWTs on next `requireAuth` check) and revoke all active `RefreshToken` families.
  - Suspending/deactivating a user (`SUSPENDED` / `INACTIVE`) immediately revokes all `RefreshToken`s, increments `tokenVersion`, disconnects active Socket.IO sockets for `user:{userId}`, and deactivates `DeviceToken`s. Any pending/approved passes for a deactivated student are blocked at `EXIT` (`403 USER_INACTIVE`), while an already `CHECKED_OUT`/`OVERDUE` student is still permitted `ENTRY` to return safely to campus (with a Warden alert).

```mermaid
sequenceDiagram
    participant App as Android Client
    participant API as Auth Service
    participant DB as RefreshToken Collection

    App->>API: POST /auth/refresh {refreshToken, deviceId}
    API->>DB: Find by SHA256(refreshToken)
    alt Token valid & unrevoked
        API->>DB: Mark old token revoked + replacedBy=newHash
        API->>DB: Insert new token in same familyId
        API-->>App: 200 OK {newAccessToken, newRefreshToken}
    else Token already revoked (REUSE DETECTED!)
        API->>DB: Revoke ALL tokens in familyId
        API->>DB: Write AuditLog (TOKEN_REUSE_DETECTED)
        API-->>App: 401 REFRESH_TOKEN_REUSED (Force re-login)
    end
```

---

## 4. Cryptographic QR Pass Design & Anti-Replay Controls *(Implemented in Phase 3B)*

1. **Token Format**: `chgps.v1.<base64url(JSON)>.<base64url(HMAC-SHA256)>`
2. **Signed Zero-PII, Purpose-Bound Claims**:
   ```json
   {
     "v": 1,
     "kid": "k1",
     "pid": "6770...",
     "pur": "EXIT",
     "jti": "nonce_uuid_v4",
     "exp": 1798550400
   }
   ```
   - **Zero PII & Zero Secrets**: Never embeds student name, roll number, phone, leave reason, or destination.
   - **Key Rotation (`kid`)**: `buildQrKeyRing()` reads active `QR_SIGNING_SECRET` (`QR_SIGNING_KEY_ID`, default `k1`) and comma-separated previous keys (`QR_SIGNING_PREVIOUS_SECRETS`), rejecting unknown `kid`s and verifying HMAC-SHA256 with `crypto.timingSafeEqual`.
   - **Separate Purpose-Bound Credentials**: `EXIT` token (`pur: "EXIT"`, `qr.exitJti`, `exp: exitWindowEnd`) is issued while `APPROVED`; `ENTRY` token (`pur: "ENTRY"`, `qr.entryJti`, `exp: null`) is returned only in outside states (`CHECKED_OUT` / `OVERDUE`) and consumed at most once.
3. **Verification Checklist on `POST /gate-passes/verify-scan`**:
   - Step 1: Parse `chgps.v1.` format (`MALFORMED_QR_PAYLOAD`) and verify HMAC-SHA256 + `kid` using `crypto.timingSafeEqual` (`INVALID_QR_SIGNATURE`).
   - Step 2: **Purpose & Phase-Aware Expiry Check**:
     - Reject cross-purpose tokens (`claims.pur !== scanType` → `409 INVALID_SCAN_PHASE`).
     - If `scanType === 'EXIT'`: enforce active student account (`403 USER_INACTIVE`), `claims.exp >= serverNow`, and `exitWindowEnd >= serverNow` (`410 PASS_EXPIRED`).
     - If `scanType === 'ENTRY'`: **do NOT reject on `exp`, `overdueAt`, or deactivated student account** — returning `CHECKED_OUT`/`OVERDUE` students are ALWAYS permitted safe check-in while enforcing HMAC signature, `status ∈ {CHECKED_OUT, OVERDUE}`, and single-use `qr.entryJti`.
   - Step 3: Execute **atomic `findOneAndUpdate`** inside a fail-closed Replica Set transaction:
     - `EXIT`: `{ _id: pid, status: 'APPROVED', 'qr.exitJti': jti, 'qr.exitConsumedAt': null, 'qr.revokedAt': null, exitWindowEnd: { $gte: now } }`.
     - `ENTRY`: `{ _id: pid, status: { $in: ['CHECKED_OUT', 'OVERDUE'] }, 'qr.entryJti': jti, 'qr.entryConsumedAt': null, 'qr.revokedAt': null }`.
   - Step 4: If `findOneAndUpdate` returns `null`, inspect current pass document to return deterministic `200` (`idempotentReplay: true` when phase `idempotencyKey` matches), `410 PASS_EXPIRED` (expired `EXIT`), or `409 Conflict` + `AuditLog(QR_DUPLICATE_ATTEMPT)`.

4. **Manual Fallback Security Parity & Physical Emergency Policy**:
   - `POST /gate-passes/:id/manual-verify` enforces the **exact same FSM preconditions** as `verify-scan`, shares `qr.exitIdempotencyKey`/`entryIdempotencyKey` race protection, requires validated `gateId` and mandatory `reason`, logs `MANUAL_FALLBACK_*`, and notifies Student + Warden(s).
   - **Live FCM Note**: Phase 3C tested Expo Push delivery using synthetic devices and mock chunk transport; real device FCM v1 delivery remains pending Phase 4 hardware/dev-client verification.

---

## 5. API & Infrastructure Hardening

- **Validation**: Every `body`, `query`, and `params` validated by Zod schemas (`strict()` mode) before reaching controllers.
- **NoSQL Injection Defense**: Zod type coercion + explicit string/ObjectId validation (`mongoose.Types.ObjectId.isValid`) + disabling Mongo `$` query operator injection from raw inputs.
- **HTTP Headers & Transport**: `helmet()` configured; HTTPS enforced in staging/production (`trust proxy` + HSTS); CORS restricted to allowed origins.
- **Rate Limiting**:
  - `POST /auth/login`: 10 attempts / 15 minutes per IP + identifier.
  - `POST /auth/refresh`: 30 requests / 15 minutes per IP.
  - `POST /gate-passes/verify-scan`: 120 requests / minute per guard/IP (allows fast gate queue scanning while blocking scraping).
- **Secret Management**:
  - `.env.example` documents required variables (`MONGODB_URI`, `JWT_ACCESS_SECRET`, `QR_SIGNING_SECRET`, `EXPO_ACCESS_TOKEN`, `SEED_ADMIN_PASSWORD` for dev CLI only).
  - `.env` is gitignored; startup Zod config validator aborts boot if any required secret is missing or weak (`< 32` chars in production).

---

## 7. Data Privacy & Retention Policy

1. **Minimal PII & Redaction**:
   - Push notifications (lock-screen previews) and Guard projections never include private `reason` or `destination` text.
   - Structured application logs redact `password`, `accessToken`, `refreshToken`, `qrToken`, `reason`, and `phone`.
2. **Retention Schedule**:
   - `RefreshToken`: Auto-purged via MongoDB TTL index on `expiresAt` (7 days; revoked tokens retained up to 30 days for reuse forensics).
   - `Notification`: Retained 90 days (TTL / archival sweep).
   - `DeviceToken`: Inactive tokens pruned after 60 days of `lastSeenAt` inactivity.
   - `GatePass` & `AuditLog`: Retained for institutional compliance (minimum 1–3 academic years); `AuditLog` is append-only with no delete/update endpoints.
   - `User`: Soft-deactivated (`INACTIVE`) upon graduation/departure to preserve historical pass/allocation integrity.

1. **Secure Storage**: Refresh tokens and cached QR tokens stored in `expo-secure-store` (encrypted via Android Keystore).
2. **Screen Capture Hygiene**: Optional `FLAG_SECURE` / `expo-screen-capture` warning on Student QR pass screen (note: evaluated with usability trade-offs in `DECISION_LOG.md`, since static QR photography defense is already guaranteed server-side by single-use atomic `jti` consumption!).
3. **Clearance on Logout**: Logout immediately clears in-memory access token, deletes `SecureStore` keys, disconnects Socket.IO, and unregisters `expoPushToken`.
4. **No Hardcoded Credentials**: Login screens ship empty; demo/test accounts exist only in isolated local seed scripts for dev/QA.
