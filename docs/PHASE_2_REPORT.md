# Phase 2 Verification Report — CHGPS

**Date**: 2026-12-31  
**Phase**: Phase 2 — Database, Authentication & Authorization (RBAC)  
**Baseline Commit**: `fc7601af781b39ec6f276f5c08e01649c7e82e60`  
**Status**: **COMPLETE & VERIFIED**

---

## 1. Scope & Architecture Alignment

Phase 2 implemented the database integrity, authentication, RBAC, and mobile authentication foundation strictly within approved Phase 2 boundaries:

- No public registration endpoints (`/register`, `/signup`, `/auth/register` return `404` and are intentionally absent); all accounts are admin-provisioned.
- Canonical 4-role model (`ADMIN`, `STUDENT`, `WARDEN`, `SECURITY_GUARD`) enforced uniformly across `@chgps/shared`, `@chgps/api`, and `@chgps/mobile`.
- UTC timestamps persisted in MongoDB; IST (`Asia/Kolkata`) formatting applied in mobile UI session diagnostics.
- Phase 3/4 capabilities (Admin CRUD routes, Gate Pass workflows, QR issuance/scanning, push notifications, Socket.IO business events, full role dashboards) remain unimplemented by design.

---

## 2. Database Models, Indexes & Data Integrity

Implemented in `apps/api/src/models/`:

| Model | Collection | Key Indexes & Constraints |
| :--- | :--- | :--- |
| `UserModel` (`User.model.ts`) | `users` | Unique `{ email: 1 }`, unique `{ institutionalId: 1 }`, `{ role: 1, status: 1 }`; `passwordHash` has `select: false`; `mustChangePassword`, `tokenVersion`, `deactivatedAt`, student emergency contact conditionals |
| `RefreshTokenModel` (`RefreshToken.model.ts`) | `refreshtokens` | Unique `{ tokenHash: 1 }`, TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`), `{ userId: 1, familyId: 1, revokedAt: 1 }` |
| `HostelModel` (`Hostel.model.ts`) | `hostels` | Unique `{ name: 1 }`, unique `{ code: 1 }`, `{ isActive: 1 }` |
| `BlockModel` (`Block.model.ts`) | `blocks` | Unique `{ hostelId: 1, code: 1 }`, `{ hostelId: 1, isActive: 1 }` |
| `RoomModel` (`Room.model.ts`) | `rooms` | Unique `{ blockId: 1, roomNumber: 1 }`, `{ hostelId: 1, isActive: 1 }` |
| `StudentAllocationModel` (`StudentAllocation.model.ts`) | `studentallocations` | Partial unique `{ studentId: 1 }` where `{ isActive: true }`, `{ hostelId: 1, isActive: 1 }`, `{ roomId: 1, isActive: 1 }`, `{ studentId: 1, allocatedAt: -1 }` |
| `WardenAssignmentModel` (`WardenAssignment.model.ts`) | `wardenassignments` | Partial unique `{ wardenId: 1, hostelId: 1 }` where `{ isActive: true }`, `{ hostelId: 1, isActive: 1 }` |
| `GatePassRuleModel` (`GatePassRule.model.ts`) | `gatepassrules` | Unique `{ hostelId: 1 }` (`null` for global fallback policy) |
| `AuditLogModel` (`AuditLog.model.ts`) | `auditlogs` | `{ createdAt: -1 }`, `{ hostelId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }`, `{ entityType: 1, entityId: 1 }`; append-only pre-hooks forbid updates and deletes |

### Transaction, Allocation & Audit Recovery Capabilities

- **Replica Set Transactions (`apps/api/src/utils/dbTransaction.ts`)**: `runInTransaction` detects connected Replica Set topology and runs ACID sessions (`session.withTransaction`), with optional standalone fallback for single-document flows. `assertSafeTestDatabaseUri` blocks test runs against non-test URIs (requiring `*_test` and rejecting `prod` / `dev` targets).
- **Atomic Occupancy & Reassignment (`apps/api/src/services/allocation.service.ts`)**: `allocateStudent`, `reassignStudent`, `assignWardenToHostel`, `updateRoomCapacity`, `deactivateRoom`, and `computeHostelOccupancy` enforce referential integrity across `Hostel`/`Block`/`Room`, atomic `$lt: ['$currentOccupancy', '$capacity']` checks, protection against shrinking/deactivating occupied rooms, and preservation of historical released allocation records.
- **Audit Redaction & Recovery Journal (`apps/api/src/services/audit.service.ts`)**: `recordAuditEvent` redacts sensitive metadata keys (`password`, `passwordHash`, `token`, `accessToken`, `refreshToken`, `qrToken`, etc.), retries transient DB failures (3 attempts), writes unpersisted entries to an append-only JSONL recovery journal (`AUDIT_FALLBACK_LOG_PATH`), and supports idempotent recovery via `replayAuditFallbackJournal`.

---

## 3. Authentication, Endpoints & RBAC Matrix

### Implemented API Endpoints (`OpenAPI 3.1.0`, `version: 0.2.0`)

| Method | Path | Auth / Rate Limit | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Liveness and MongoDB readiness probe (`displayTimezone: Asia/Kolkata`) |
| `GET` | `/api/v1` | Public | Service metadata & active role constants |
| `GET` | `/api/docs`, `/api/docs.json` | Public (non-prod) | Interactive Swagger UI & OpenAPI 3.1 specification |
| `POST` | `/api/v1/auth/login` | Public + IP/identifier limiter | Verifies email or `institutionalId` against Argon2id hash (`memoryCost: 19456, timeCost: 2, parallelism: 1`), issues 15m `HS256` JWT + 32-byte rotating refresh token; returns generic `401 INVALID_CREDENTIALS` on unknown user, wrong password, or inactive account |
| `POST` | `/api/v1/auth/refresh` | Public + refresh limiter | Atomic single-use rotation keyed by `SHA-256(refreshToken)`; concurrent/replay reuse flags `REUSE_DETECTED` and revokes the entire `familyId` |
| `POST` | `/api/v1/auth/logout` | `requireAuth` | Revokes the matching refresh token session for the authenticated user |
| `POST` | `/api/v1/auth/logout-all` | `requireAuth` | Atomically increments `User.tokenVersion` and revokes all active refresh tokens |
| `POST` | `/api/v1/auth/change-password` | `requireAuth(allowPasswordChangeRequired)` | Verifies current password, rejects identical replacement, updates Argon2id hash, clears `mustChangePassword`, increments `tokenVersion`, revokes prior sessions, and returns fresh tokens |
| `GET` | `/api/v1/auth/me` | `requireAuth(allowPasswordChangeRequired)` | Returns current user profile plus active room allocation (`STUDENT`) or assigned hostels (`WARDEN`) |
| `GET` | `/api/v1/rbac/admin-only` | `ADMIN` | Server-side admin-only boundary probe |
| `GET` | `/api/v1/rbac/students/:studentId/scope` | `ADMIN`, self `STUDENT` | Ownership + `ObjectId` guard (`400 INVALID_OBJECT_ID` on malformed ID, `403 FORBIDDEN` on cross-user access) |
| `GET` | `/api/v1/rbac/hostels/:hostelId/warden-scope` | `ADMIN`, assigned `WARDEN` | Active `WardenAssignment` scope enforcement (`403 FORBIDDEN_HOSTEL_SCOPE` + `UNAUTHORIZED_SCOPE_ATTEMPT` audit on cross-hostel attempt) |
| `POST` | `/api/v1/rbac/guard/gate-context` | `SECURITY_GUARD` | Campus-wide guard verification with validated `gateId` (`gateIdSchema`) |

### Phase 2 Permission Matrix (Verified by `tests/rbac.test.ts`)

| Endpoint / Probe | Unauthenticated | `ADMIN` | `STUDENT` (Own) | `STUDENT` (Other) | `WARDEN` (Assigned) | `WARDEN` (Other Hostel) | `SECURITY_GUARD` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `POST /auth/logout`, `/auth/logout-all`, `/auth/change-password`, `GET /auth/me` | `401` | `200` | `200` | — | `200` | — | `200` |
| `GET /rbac/admin-only` | `401` | `200` | `403` | `403` | `403` | `403` | `403` |
| `GET /rbac/students/:studentId/scope` | `401` | `200` | `200` | `403` | `403` | `403` | `403` |
| `GET /rbac/hostels/:hostelId/warden-scope` | `401` | `200` | `403` | `403` | `200` | `403` | `403` |
| `POST /rbac/guard/gate-context` | `401` | `403` | `403` | `403` | `403` | `403` | `200` |

> Mass-assignment / privilege-escalation checks (`strict()` Zod validation rejecting unknown fields such as `role`, `status`, `tokenVersion`, and `mustChangePassword`) return `422 VALIDATION_ERROR`. Users with `mustChangePassword: true` receive `403 PASSWORD_CHANGE_REQUIRED` on standard protected endpoints until updating their password.

---

## 4. Android Mobile Auth Foundation & Theme Verification

- **Token Storage (`apps/mobile/src/auth/tokenStorage.ts`)**: Refresh tokens stored in Android Keystore via `expo-secure-store` (`~58.0.4`); short-lived JWT access tokens kept strictly in memory only.
- **Single-Flight Refresh (`apps/mobile/src/api/client.ts`)**: Concurrent `401` responses share one `refreshSessionSingleFlight()` call to prevent false-positive server reuse alerts; `USER_INACTIVE` or failed refresh clears stored tokens and routes to Sign In with a clear session banner.
- **Routes & Role Shells**: Root gate (`app/index.tsx`), `app/(auth)/login.tsx`, `app/(auth)/change-password.tsx`, `app/(admin)/index.tsx`, `app/(student)/index.tsx`, `app/(warden)/index.tsx`, `app/(guard)/index.tsx`, backed by `RoleFoundationShell.tsx` in **Campus Slate & Emerald Trust** Light and Dark palettes.
- **Android Native Build**: Built `202M` debug APK via `JAVA_HOME=/Library/Java/JavaVirtualMachines/zulu-17.jdk/Contents/Home ./gradlew assembleDebug` (`BUILD SUCCESSFUL`) after installing `expo-secure-store`; installed cleanly on `iqoo` (`android-37.2`, `emulator-5554`).

### Observed Runtime Verification on `iqoo` Emulator

- **API Unavailable & Recovery + Dark Mode**: `p2_screen_1.png` (Light Mode unreachable banner) → `p2_login_dark_online.png` (`Retry API` → `API Online (connected)` in Dark Mode).
- **Generic Auth Error**: `p2_invalid_login.png` (displays generic `Invalid credentials` banner).
- **Forced Temporary Password Update**: `p2_forced_change_password.png` (`SYN_TMP_01` routed to `FORCED PASSWORD UPDATE`, updated password, then routed to Student Home).
- **All 4 Role Shells & Active Scope**: Verified Sign In and `Verify Active Session (/auth/me)` across `SYN_ADM_01` (`p2_admin_home.png`), `SYN_WRD_01` (`p2_warden_home.png`), `SYN_GRD_01` (`p2_guard_home.png`), and `SYN_STU_01` (`p2_student_home.png`).
- **App Restart Persistence**: Force-stopped and relaunched `com.chgps.app`; session automatically restored via `SecureStore` refresh rotation + `/auth/me` (`p2_student_restored_after_restart.png`).
- **Logout All & Session Expiry/Revocation Recovery**: Verified `Sign Out All Devices` clearance and mid-session token revocation (`p2_session_expired_notice.png` displaying `"Your session expired or was revoked. Please sign in again."`), with clean Logcat/Metro logs (0 crashes/JS errors).

---

## 5. Exact Automated Checks & Security Audit Results

| Check | Command | Outcome | Observed Result |
| :--- | :--- | :---: | :--- |
| Build Shared & API | `npm run build --workspace=@chgps/shared && npm run build --workspace=@chgps/api` | **PASS** | 0 errors |
| TypeScript Check | `npm run typecheck` | **PASS** | 0 errors (`@chgps/shared`, `@chgps/api`, `@chgps/mobile`) |
| ESLint | `npm run lint` | **PASS** | 0 errors, 0 warnings |
| Prettier Format Check | `npm run format:check` | **PASS** | All matched files formatted |
| Shared Unit Tests | `npm run test:shared` | **PASS** | **3 suites, 12 passed, 0 failed, 0 skipped** (`fsm`, `timezone`, `schemas`) |
| API Supertest Suite (Isolated Replica Set `rs_chgps_test`) | `MONGODB_TEST_URI="mongodb://127.0.0.1:27027/chgps_test?replicaSet=rs_chgps_test" npm test --workspace=@chgps/api -- --verbose` | **PASS** | **4 suites (`auth`, `rbac`, `database`, `health`), 21 passed, 0 failed, 0 skipped** |
| Expo Doctor | `cd apps/mobile && npx -y expo-doctor@latest` | **PASS** | **20/20 checks passed**, 0 issues |
| Bootstrap & Dev Seed CLI | `npm run api:bootstrap-admin`, `DEV_SEED_PASSWORD=... npm run api:seed-dev` | **PASS** | Verified initial admin creation (`created: true` then no-op) and idempotent synthetic seeding on non-prod DB |
| Dependency Audit | `npm audit --omit=dev` | **PASS (Tracked)** | 0 critical, 0 high; 3 existing moderate transitive `minimatch` advisories in `@expo/fingerprint` (unchanged from Phase 1; intentionally not force-downgrading Expo) |

---

## 6. Bugs Identified & Resolved in Phase 2

1. **Mongoose 9 / MongoDB Driver 7.10.1 Metadata Error under Jest (`Missing required sub-document 'driver'`)**: Fixed in `apps/api/src/config/database.ts` by passing `runtimeAdapters: { os }` to `mongoose.connect()`.
2. **Replica Set Transaction `Promise.all` Rejection (`Only servers in a sharded cluster can start a new transaction at the active transaction number`)**: Concurrent Mongoose queries sharing one `ClientSession` fail on a single-shard Replica Set. Fixed in `apps/api/src/services/allocation.service.ts` by awaiting session-bound queries sequentially inside `runInTransaction`.
3. **Concurrent Refresh Replay Window**: Two simultaneous `/auth/refresh` requests using the same token could race if Request 2 set `REUSE_DETECTED` before Request 1 inserted `nextTokenHash`. Fixed in `apps/api/src/services/auth.service.ts` by revoking `{ familyId }` broadly and re-checking for `REUSE_DETECTED` immediately after inserting the child token.

---

## 7. Remaining Risks, Known Limitations & Phase 3 Scope

- **Remaining Risks / Limitations**:
  - Multi-document ACID transactions were verified against an isolated local single-node Replica Set (`rs_chgps_test`); local `mongod` runs without `--replSet` use the standalone non-session path (`RSK-007` remains tracked for deployment topology).
  - Physical Android hardware testing, Expo FCM v1 push tokens, and Maestro YAML E2E flows (`RSK-010`) are scheduled in Phases 4–5.
  - 3 moderate transitive `minimatch` advisories in `@expo/fingerprint` remain tracked (`RSK-017`).
- **Recommended Phase 3 Scope**:
  1. Full `/api/v1/admin/*` CRUD endpoints (hostels, blocks, rooms, users, allocations/reassignments, warden assignments, gate pass rules, audit log query, summary reports).
  2. `GatePass`, `DeviceToken`, and `Notification` Mongoose models + 8-state FSM service with dual-phase HMAC-SHA256 QR generation (`exitJti` / `entryJti`) and atomic `verify-scan` / `manual-verify`.
  3. Curfew & blackout rule engine in `Asia/Kolkata`, expiry/overdue 60s scheduler + lazy guards, Socket.IO room broadcasts, and FCM push dispatch (`expo-notifications`).
