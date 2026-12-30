# Testing Strategy — CHGPS

## 1. Quality Philosophy & Test Pyramid

CHGPS follows a risk-based testing pyramid combining fast deterministic unit tests, real-database API integration tests, concurrency race tests, and Android E2E UI verification:

```text
          /\
         /  \        Maestro E2E (Critical Android Role Journeys)
        /----\
       /      \      Supertest + MongoDB Integration & Concurrency Tests
      /--------\
     /          \    Jest Unit Tests (FSM, QR Crypto, Zod Schemas, Rules)
    /____________\
```

---

## 2. Test Layers & Tools

### 2.1 Unit Tests (`Jest`)
- **Scope**:
  - `packages/shared`: Zod request/response schemas, state transition validator (`canTransition(from, to)`).
  - `apps/api`: QR HMAC signer & verifier (valid, tampered, expired, wrong phase), rule evaluator (curfew, max hours, blackout dates, overlap detection), password hashing helper, error mapper.
  - `apps/mobile`: Token refresh queue helper, QR offline cache serializer, status badge mapper.
- **Target**: `>= 85%` branch/statement coverage on core domain modules (`gate-passes`, `auth`, `rules`, `qr`).

### 2.2 API & Integration Tests (`Jest + Supertest + Isolated MongoDB`)
- **Database Isolation**: Dedicated `chgps_test` database (or `mongodb-memory-server` / local `mongod` test DB dropped cleanly between suites; **never** run against development/production DBs). Suites modifying shared collections run serially (`--runInBand`) or with isolated DB names per worker.
- **Critical Integration Suites**:
  1. **Auth & Session Security**: Login, invalid credentials, `SUSPENDED`/`INACTIVE` block, access token expiry, **concurrent 401 refresh single-flight**, refresh token rotation, **refresh token reuse attack detection**, `logout-all` `tokenVersion` invalidation.
  2. **RBAC, Hostel Scoping & Manual Parity**: Matrix verification confirming 403s across all cross-role/cross-hostel boundaries, Guard field redaction, and `manual-verify` enforcing identical FSM preconditions as QR scan.
  3. **Gate Pass Lifecycle, IST Rules & Occupancy**: Outing/Leave/Emergency creation, duplicate/overlap rejection, IST (`Asia/Kolkata`) curfew/blackout boundaries, room occupancy/reassignment blocking while outside, and `OVERDUE` → `COMPLETED` preservation of `isLateReturn`/`lateByMinutes`.
  4. **Concurrency, Overdue Entry & Idempotency Race Suite**: Fire `Promise.all` parallel `verify-scan` requests with (a) identical `idempotencyKey` (expects replay `200`) and (b) distinct `idempotencyKey`s (expects **exactly one `200 CHECKED_OUT`** and remaining **`409 PASS_ALREADY_CHECKED_OUT`**); verify an **`OVERDUE` student can ALWAYS check in (`ENTRY`) even past original return/QR window**.
  5. **Scheduler & Lazy Expiry/Overdue**: Time-travel / clock-injected tests verifying `APPROVED` → `EXPIRED` and `CHECKED_OUT` → `OVERDUE` → `COMPLETED (isLateReturn: true)`.

### 2.3 Android E2E Tests (`Maestro`)
- **Environment Prerequisites**:
  - Android Emulator (existing AVDs `blink_pixel` on `android-37.1` & `iqoo` on `android-37.2`, plus optional API 34 AVD if Maestro requires) and **physical Android device** (for camera QR scan, FCM push, and outdoor contrast verification) running CHGPS Android Development Build (`npx expo run:android`).
  - **Zulu JDK 17** (`/Library/Java/JavaVirtualMachines/zulu-17.jdk/Contents/Home` — already installed; set `JAVA_HOME` in Phase 1) and **Maestro CLI** (to be installed before Phase 5).
- **Planned Maestro YAML Flows (`apps/mobile/maestro/`)**:
  1. `01_student_submit_and_view_qr.yaml`: Student logs in → submits Outing request → sees `PENDING` → (API seed/helper approves) → views QR Pass screen → verifies offline cache banner when network toggled.
  2. `02_warden_review_queue.yaml`: Warden logs in → sees `PENDING` & `EMERGENCY` passes → approves one & rejects one with reason → checks Outside Students list.
  3. `03_guard_scan_and_movement.yaml`: Guard logs in → navigates Scanner, Fallback Lookup, and Movement Records → verifies manual lookup flow & restricted field visibility.
  4. `04_admin_setup_and_audit.yaml`: Admin logs in → creates/inspects Hostel/Rule → inspects Audit Logs.
  5. `05_theme_and_logout.yaml`: Toggles Light/Dark theme → verifies logout clears session back to Login screen.

---

## 3. Non-Functional & Security Verification

- **Static Checks**: `tsc --noEmit` (strict TypeScript), ESLint, Prettier, `npm audit` / dependency check.
- **API Contract Verification**: Validate Swagger/OpenAPI spec matches Zod schemas and route responses.
- **Performance Baseline**: Scripted `verify-scan` burst benchmark (50 concurrent requests) verifying P95 `< 300 ms` against local MongoDB 8.
- **Manual Device / Emulator Checklist**: Back button behavior on Android, keyboard avoiding on forms, camera permission denial & recovery flow, push notification receipt in Android Dev Build, Light/Dark contrast check.

---

## 4. Release Gate Criteria

No phase or final release is marked complete if:
- Any unit or Supertest integration test fails or skips assertions.
- TypeScript compilation or linter fails.
- Any `CRITICAL` or `HIGH` RBAC/security audit defect remains unresolved.
- Maestro E2E flows on Android Emulator are unexecuted or failing at Phase 5 completion.
