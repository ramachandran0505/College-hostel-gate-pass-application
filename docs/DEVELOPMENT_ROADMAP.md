# Development Roadmap — CHGPS

## 1. Phase Gate Policy

CHGPS follows strict **phase-gated delivery**. Work proceeds one phase at a time; a phase cannot be marked complete until every exit gate criterion is verified with evidence.

```mermaid
flowchart LR
    P0["Phase 0: Requirements & Architecture"] --> P1["Phase 1: Monorepo & Env Setup"]
    P1 --> P2["Phase 2: DB Models, Auth & RBAC Foundation"]
    P2 --> P3["Phase 3: 3A Admin, 3B Gate Pass Engine, 3C Realtime/Push"]
    P3 --> P4["Phase 4: Android Mobile App"]
    P4 --> P5["Phase 5: QA, Maestro E2E & Security Audit"]
    P5 --> P6["Phase 6: Release Readiness & Handover"]
```

---

## 2. Phase Breakdown & Exit Gates

### Phase 0: Requirement Analysis & System Architecture *(Complete)*
- **Scope**: Environment audit, dependency compatibility check, academic docs, technical architecture, database/API/RBAC/workflow/security/UI-UX/testing specs, risk & decision logs.
- **Exit Gate**: All 19 `docs/*.md` files complete, cross-checked, and approved by user/mentor; UI/UX visual direction selected.

### Phase 1: Monorepo Foundation, Tooling & Environment Prerequisites *(Complete)*
- **Scope**:
  - Configure workstation prerequisites: export `JAVA_HOME` to existing Zulu JDK 17 (`/Library/Java/JavaVirtualMachines/zulu-17.jdk/Contents/Home`), install Maestro CLI, and verify existing Android AVDs (`blink_pixel`, `iqoo`; add API 34 AVD only if Maestro requires).
  - Initialize Git repo, root `package.json` workspaces (`apps/api`, `apps/mobile`, `packages/shared`), strict TypeScript configs, ESLint/Prettier, `.gitignore`, `.env.example`.
  - Initialize `packages/shared` (enums, FSM transition table, Zod schemas, error codes) + Jest unit test harness.
  - Initialize `apps/api` skeleton (`/health`, Swagger/OpenAPI bootstrap, MongoDB connection check) & `apps/mobile` Expo SDK 58 Android-only skeleton with `expo-router`.
- **Exit Gate**: `tsc --noEmit`, lint, shared Jest tests pass; `/health` responds `200 OK`; Expo Android dev build compiles and launches on emulator.

### Phase 2: Database, Authentication & Authorization Foundation *(Complete)*
- **Scope**:
  - `User`, `RefreshToken`, `Hostel`, `Block`, `Room`, `StudentAllocation`, `WardenAssignment`, `GatePassRule`, `AuditLog` Mongoose models & indexes.
  - Auth endpoints (`login`, `refresh` with atomic rotation & reuse detection, `logout`, `logout-all`, `change-password`, `me`), fail-closed RBAC middleware + verification probes (`/api/v1/rbac/*`), transactional allocation/reassignment & audit fallback recovery services.
  - Initial Admin bootstrap CLI & idempotent synthetic dev seed CLI (zero hardcoded production credentials).
  - Android mobile auth foundation (`expo-secure-store`, single-flight refresh mutex, forced password change, role routing, Campus Slate & Emerald Light/Dark theme).
- **Exit Gate**: Jest + Supertest suites for Auth, Token Reuse Detection, RBAC, Hostel Scoping, Transactions, and Android auth runtime smoke pass 100% against isolated test DB.

### Phase 3: Admin Backend Prerequisites, Gate Pass Engine, Realtime & Scheduler *(Current Phase Complete)*
- **Scope**:
  - **3A (Admin Prerequisites)**: Full `/api/v1/admin/*` endpoints (hostel/block/room/user management, transactional allocation/reassignment/release with fail-closed Replica Set enforcement, last-admin lockout protection, warden soft-unassignment, rule configuration, reports, redacted audit log queries).
  - **3B (Gate Pass Domain)**: `GatePass` model + indexes, immutable allocation snapshot, 8-state FSM, IST (`Asia/Kolkata`) curfew/midnight-crossing/blackout/duration/overlap/active-cap validation with emergency bypass requiring Warden approval, purpose-bound HMAC-SHA256 `EXIT`/`ENTRY` QR tokens with key rotation, atomic `verify-scan` + audited `manual-verify` + privacy-masked guard lookup/movements.
  - **3C (Realtime, Push & Scheduler)**: `DeviceToken`, `Notification`, and `SchedulerLock` models, `/api/v1/me/*` profile/device/inbox endpoints, authenticated Socket.IO room broadcaster + session revocation disconnect, Expo Push adapter with retry/backoff & invalid-token deactivation, distributed-lock 60s expiry/overdue scheduler + lazy guards, OpenAPI 3.1 `v0.3.0`.
- **Exit Gate**: Full Phase 1–3 Jest + Supertest lifecycle, concurrency (`Promise.all`), QR tamper/expiry/late-return, Socket.IO room isolation, and scheduler time-travel tests pass 100% against isolated Replica Set, plus Android auth smoke regression.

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
