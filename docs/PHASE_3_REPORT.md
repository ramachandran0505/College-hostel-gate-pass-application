# Phase 3 Verification Report — CHGPS

**Date**: 2026-12-31  
**Phase**: Phase 3 — Admin Backend Prerequisites (3A), Gate Pass Engine (3B) & Realtime/Push/Scheduler (3C)  
**Baseline Commit**: `507335c72ed1d2d8e5f39392f330483176ea44f0`  
**Status**: **COMPLETE & VERIFIED**

---

## 1. Roadmap Alignment & Phase Sequencing

Phase 3 completed the full backend execution plane cleanly in three verified checkpoints while preserving Expo SDK 58 (`@chgps/mobile`) and all existing auth functionality:

- **3A — Admin Backend Prerequisites**: Implemented documented `/api/v1/admin/*` CRUD, allocation/reassignment/release, warden soft-unassignment, rule configuration, summary reports, and redacted audit log queries with **fail-closed MongoDB Replica Set ACID transactions** (`503 REPLICA_SET_REQUIRED` when unavailable) and **last active ADMIN lockout protection** (`409 LAST_ADMIN_LOCKOUT`).
- **3B — Gate Pass Engine & Crypto**: Implemented `GatePass` model/indexes, immutable allocation snapshot, 8-state FSM, IST (`Asia/Kolkata`) midnight-crossing curfew & blackout engine, `User.passCreationSeq` concurrency guard for parallel submissions, purpose-bound HMAC-SHA256 `EXIT`/`ENTRY` QR signing with `kid` key rotation & constant-time verification, atomic `verify-scan`, audited `manual-verify`, and privacy-masked Guard lookup/movement views.
- **3C — Realtime, Push & Scheduler**: Implemented `DeviceToken`, `Notification`, and `SchedulerLock` models, `/api/v1/me/*` profile/device/inbox endpoints, authenticated Socket.IO rooms + unauthorized join rejection + immediate revocation disconnect, `expo-server-sdk` adapter with retry/backoff & `DeviceNotRegistered` cleanup (using mock transport in tests), and distributed-lock 60s expiry/overdue sweeps + lazy guards.
- Full Android feature UI remains **Phase 4**.

---

## 2. Implemented Deliverables Summary

### 2.1 Admin API Routes (`/api/v1/admin/*`, `ADMIN` role enforced)
- **Hostels / Blocks / Rooms**: `POST`/`GET /hostels`, `PATCH /hostels/:id`, `POST`/`GET /hostels/:hostelId/blocks`, `PATCH /blocks/:id`, `POST`/`GET /blocks/:blockId/rooms`, `PATCH /rooms/:id` (enforcing `capacity >= currentOccupancy` and blocking deactivation of occupied infrastructure with `409 DEACTIVATION_BLOCKED`).
- **Users & Accounts**: `POST`/`GET /users`, `PATCH /users/:id` (strict Zod validation rejecting mass assignment, Argon2id hashing, last active `ADMIN` lockout check, atomic `tokenVersion` + `RefreshToken` + `DeviceToken` + Socket.IO revocation on deactivation/role change).
- **Allocations & Wardens**: `POST /allocations`, `POST /allocations/reassign`, `POST /allocations/:id/release` (blocked `409 STUDENT_CURRENTLY_OUTSIDE` if `CHECKED_OUT`/`OVERDUE`; preserves historical allocations), `GET`/`POST /warden-assignments`, `DELETE /warden-assignments/:id` (soft deactivation).
- **Policy & Governance**: `GET`/`PUT /rules` (global `hostelId: null` + hostel-specific policies), `GET /reports/summary` (occupancy, active counts, status/type counts, late returns), `GET /audit-logs` (paginated, filterable, sanitized).

### 2.2 Gate Pass Routes (`/api/v1/gate-passes/*`)
- **Student**: `POST /`, `GET /my`, `GET /:id`, `POST /:id/cancel` (un-exited `PENDING`/`APPROVED` only; revokes QR nonces).
- **Warden**: `GET /warden/queue` (`EMERGENCY` prioritized), `GET /warden/outside` (`WARDEN` scoped + `ADMIN`), `POST /:id/approve`, `POST /:id/reject` (`reason >= 5` chars), `POST /:id/extend`.
- **Security Guard (`SECURITY_GUARD`)**: `POST /verify-scan`, `GET /guard/lookup`, `GET /guard/movements`, `POST /:id/manual-verify` (`gateIdSchema` `^[A-Z0-9_]+$`, UUID `idempotencyKey`).
- **Return & Overdue Rules**: Departure `EXIT` checks active student (`403 USER_INACTIVE`), `exitWindowEnd`, `APPROVED` state, and single-use `exitJti`. Return `ENTRY` is strictly valid only in outside state (`CHECKED_OUT` / `OVERDUE`), consumes `entryJti` once, and **remains permitted even after planned return / overdue deadlines or mid-trip account deactivation** while preserving `isLateReturn`, `lateByMinutes`, and `markedOverdueAt`.

### 2.3 Profile, Push Devices, Notifications, Socket.IO & Scheduler (`/api/v1/me/*`)
- `PATCH /me/profile` (allowed self-contact fields only), `POST /me/devices`, `DELETE /me/devices/:token` (owner-checked), `GET /me/notifications`, `PATCH /me/notifications/:id/read`, `PATCH /me/notifications/read-all`.
- **Socket.IO (`apps/api/src/realtime/socketServer.ts`)**: JWT handshake verifying active account & `tokenVersion`, auto-joined `user:{id}` / `hostel:{id}:wardens` / `gates:active` rooms, explicit rejection + audit of unauthorized `room:join` / `join` requests, minimal PII-free payloads, and immediate `session:revoked` disconnect on deactivation / `logout-all` / password change.
- **Scheduler (`apps/api/src/services/scheduler.service.ts`)**: Distributed MongoDB lease (`SchedulerLock`) + atomic transitions + `dedupKey` unique partial index on `Notification` + `syncLazyPassExpiriesAndOverdue` inline guards.

---

## 3. Exact Verification Results & Test Counts

*(API tests executed against isolated local Replica Set `mongodb://127.0.0.1:27027/chgps_test?replicaSet=rs_chgps_test`)*

| Check | Command | Outcome | Observed Result |
| :--- | :--- | :---: | :--- |
| Build Shared & API | `npm run build --workspace=@chgps/shared && npm run build --workspace=@chgps/api` | **PASS** | 0 errors |
| TypeScript Check | `npm run typecheck` | **PASS** | 0 errors (`@chgps/shared`, `@chgps/api`, `@chgps/mobile`) |
| ESLint | `npm run lint` | **PASS** | 0 errors, 0 warnings |
| Prettier Format Check | `npm run format:check` | **PASS** | All matched files formatted |
| Shared Unit Tests | `npm run test:shared` | **PASS** | **3 suites, 12 passed, 0 failed, 0 skipped** (`fsm`, `schemas`, `timezone`) |
| API Supertest + Socket.IO + Replica Set Suite | `MONGODB_TEST_URI="mongodb://127.0.0.1:27027/chgps_test?replicaSet=rs_chgps_test" npm test --workspace=@chgps/api -- --verbose` | **PASS** | **7 suites (`admin`, `auth`, `database`, `gatePass`, `health`, `rbac`, `realtimeScheduler`), 34 passed, 0 failed, 0 skipped** (**46 total automated tests**) |
| OpenAPI 3.1 Verification | Verified via `GET /api/docs.json` in `tests/health.test.ts` | **PASS** | OpenAPI `3.1.0`, `info.version: 0.3.0`, Phase 3A/3B/3C routes validated |
| Android Auth Smoke Regression | `iqoo` (`android-37.2`) + live API on `rs_chgps_dev` + Metro `8081` | **PASS** | `PHASE3_ANDROID_AUTH_SMOKE_OK` (`SYN_STU_01` login, `/auth/me`, sign-out, clean Logcat; screenshot `p3_android_auth_smoke.png`) |
| Expo Doctor | `cd apps/mobile && npx -y expo-doctor@latest` | **PASS** | **20/20 checks passed**, 0 issues |
| Production Dependency Audit | `npm audit --omit=dev` | **PASS (Tracked)** | 0 critical, 0 high; 3 existing moderate transitive `minimatch` advisories in `@expo/fingerprint` (unchanged; intentionally not force-downgrading Expo) |
| Secret Scan | Recursive `grep -rnE` across workspace | **PASS** | Clean (`CLEAN_SECRET_SCAN`; zero secrets committed) |

---

## 4. Bugs Identified & Resolved During Phase 3

1. **Express 5 Getter-Only `req.query` Failure (`500 INTERNAL_ERROR`)**: Assigning `req.query = ...` in `validateQuery` threw `TypeError` on Express 5 `IncomingMessage`. **Fix**: Updated `apps/api/src/middleware/validate.ts` to populate `req.validatedQuery` and shadow `req.query` via `Object.defineProperty`.
2. **`expo-server-sdk@8.1.0` ESM Load Error Under CommonJS Jest**: Static runtime `import` failed in CommonJS Jest transform. **Fix**: Used `import type` + dynamic ESM loader for live non-test Expo delivery while preserving `setPushTransportForTests` mock transport hooks.

---

## 5. Assumptions, Pending Confirmations & Phase 4 Scope

- **Pending Confirmations & Deferred Hardware Verification**:
  - Institutional physical emergency/manual offline safety SOP confirmation remains flagged as pending campus administration approval (`GATE_PASS_WORKFLOW.md` / `RISK_REGISTER.md` `RSK-018`); software never fabricates Guard network-offline approval and never blocks physical emergency response outside software.
  - Real Android FCM v1 push delivery onto physical hardware remains pending **Phase 4** device verification (Phase 3C verified synthetic token lifecycle, retry/backoff, and `DeviceNotRegistered` cleanup using mock transport).
  - Running `@chgps/api` multi-doc mutations locally requires MongoDB initialized with `--replSet` (fail-closed `503 REPLICA_SET_REQUIRED` enforced).
- **Recommended Phase 4 Scope**:
  1. Full Campus Slate & Emerald Android UI for **Student** (submit pass, pass history, offline-cached QR display), **Warden** (prioritized queue, approve/reject/extend, outside tracker), **Security Guard** (`expo-camera` QR scanner, verdict feedback, manual fallback lookup, redacted movement log), and **Admin** (analytics, hostel/room/user management, rules, audit logs).
  2. Mobile Socket.IO live listeners + `expo-notifications` FCM v1 registration & physical device notification delivery testing.
