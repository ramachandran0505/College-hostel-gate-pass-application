# Development Roadmap — CHGPS

## 1. Phase Gate Policy

CHGPS follows strict **phase-gated delivery**. Work proceeds one phase at a time; a phase cannot be marked complete until every exit gate criterion is verified with evidence.

```mermaid
flowchart LR
    P0["Phase 0: Requirements & Architecture"] --> P1["Phase 1: Monorepo & Env Setup"]
    P1 --> P2["Phase 2: Backend Core, Auth & Admin"]
    P2 --> P3["Phase 3: Gate Pass Engine, QR & Realtime"]
    P3 --> P4["Phase 4: Android Mobile App"]
    P4 --> P5["Phase 5: QA, Maestro E2E & Security Audit"]
    P5 --> P6["Phase 6: Release Readiness & Handover"]
```

---

## 2. Phase Breakdown & Exit Gates

### Phase 0: Requirement Analysis & System Architecture *(Current Phase)*
- **Scope**: Environment audit, dependency compatibility check, academic docs, technical architecture, database/API/RBAC/workflow/security/UI-UX/testing specs, risk & decision logs.
- **Exit Gate**: All 19 `docs/*.md` files complete, cross-checked, and approved by user/mentor; UI/UX visual direction selected.

### Phase 1: Monorepo Foundation, Tooling & Environment Prerequisites
- **Scope**:
  - Configure workstation prerequisites: export `JAVA_HOME` to existing Zulu JDK 17 (`/Library/Java/JavaVirtualMachines/zulu-17.jdk/Contents/Home`), install Maestro CLI, and verify existing Android AVDs (`blink_pixel`, `iqoo`; add API 34 AVD only if Maestro requires).
  - Initialize Git repo, root `package.json` workspaces (`apps/api`, `apps/mobile`, `packages/shared`), strict TypeScript configs, ESLint/Prettier, `.gitignore`, `.env.example`.
  - Initialize `packages/shared` (enums, FSM transition table, Zod schemas, error codes) + Jest unit test harness.
  - Initialize `apps/api` skeleton (`/health`, Swagger/OpenAPI bootstrap, MongoDB connection check) & `apps/mobile` Expo SDK 58 Android-only skeleton with `expo-router`.
- **Exit Gate**: `tsc --noEmit`, lint, shared Jest tests pass; `/health` responds `200 OK`; Expo Android dev build compiles and launches on emulator.

### Phase 2: Backend Core — Auth, RBAC, Hostel Domain & Audit Trail
- **Scope**:
  - `User`, `RefreshToken`, `Hostel`, `Block`, `Room`, `StudentAllocation`, `WardenAssignment`, `GatePassRule`, `AuditLog` Mongoose models & indexes.
  - Auth endpoints (`login`, `refresh` with reuse detection, `logout`, `logout-all`, `change-password`, `me`).
  - Admin CRUD & allocation/assignment endpoints + aggregated reports & audit log viewer.
  - CLI seed script for isolated local dev/test environment (zero hardcoded production secrets).
- **Exit Gate**: Jest + Supertest suites for Auth, Token Reuse Detection, RBAC, Hostel Scoping, and Admin CRUD pass 100% against isolated test DB.

### Phase 3: Gate Pass Engine — FSM, QR Crypto, Socket.IO, Push & Scheduler
- **Scope**:
  - `GatePass`, `DeviceToken`, `Notification` models & compound indexes.
  - Rule validation engine (curfew, duration, blackout dates, overlap, max active passes).
  - Approval/Rejection/Cancellation + HMAC-SHA256 dual-phase QR signer.
  - Atomic & idempotent `verify-scan` + audited `manual-verify` & `guard/lookup`.
  - Socket.IO authenticated room broadcaster + Expo Push dispatcher + 60s expiry/overdue scheduler.
  - Complete Swagger/OpenAPI 3.1 documentation.
- **Exit Gate**: Full Supertest lifecycle, concurrency race-condition (`Promise.all` duplicate scan), and scheduler time-travel tests pass 100%.

### Phase 4: Android Mobile Application (Approved UI/UX)
- **Scope**:
  - Theme system (Light/Dark tokens from approved `UI_UX_PLAN.md` option), accessible reusable primitives, Loading/Empty/Error/Offline states.
  - Auth flow + `expo-secure-store` Keystore persistence + silent refresh interceptor.
  - Role-adaptive Expo Router groups: Student (request, history, offline-cached QR), Warden (priority queue, outside tracker, extend), Guard (`expo-camera` QR scanner, verdict sheet, fallback lookup, movement records), Admin (analytics, infrastructure, users, rules, audit logs).
  - Socket.IO live listeners + `expo-notifications` FCM v1 registration & deep-linking.
- **Exit Gate**: All 4 role flows verified manually on Android Emulator / physical device in Light & Dark modes; zero TypeScript/lint errors; zero actionable console errors.

### Phase 5: End-to-End QA, Security Audit & Performance Verification
- **Scope**:
  - Author & run all 5 Maestro Android E2E YAML suites on Android Emulator.
  - Execute full `ramdev-audit` security review (RBAC, QR replay, secret scan, dependency audit).
  - Run `ramdev-optimize` API latency benchmark (`verify-scan` P95 `< 300 ms`) and MongoDB `explain()` index verification.
- **Exit Gate**: Full Jest + Supertest + Maestro suite passes with no skipped assertions; zero open Critical/High security findings; performance targets met.

### Phase 6: Release Readiness & Academic Handover
- **Scope**:
  - Production build configuration (`eas.json` preview/production Android APK/AAB profile), environment runbook, backup/restore drill on disposable DB copy.
  - Finalize academic documentation & viva/presentation verification artifacts against actual implemented code.
- **Exit Gate**: `ramdev-deploy` readiness checklist verified; user approval before any repository push or release build distribution.
