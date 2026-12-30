# Acceptance Criteria & Traceability Matrix — CHGPS

Every requirement from `docs/REQUIREMENTS.md` maps to a concrete, testable Acceptance Criterion verified before Phase 5/6 sign-off.

---

## 1. Functional Acceptance Criteria

| AC ID | Mapped Req(s) | Acceptance Criterion (Given / When / Then) | Verification Method |
| :--- | :--- | :--- | :--- |
| **AC-01** | `FR-AUTH-01`, `02` | Valid login returns `accessToken` + `refreshToken`; invalid password returns `401`; DB never stores plaintext password. | Supertest + Jest |
| **AC-02** | `FR-AUTH-03`, `04` | Mobile stores refresh token in `expo-secure-store`; concurrent `401`s coalesce via single-flight refresh without false-positive reuse; reusing an old refresh token revokes the entire token family (`401`) and writes `TOKEN_REUSE_DETECTED`. | Supertest + Mobile Inspection |
| **AC-03** | `FR-AUTH-05`, `06`, `07` | `logout-all` & `change-password` invalidate prior sessions; `SUSPENDED` users immediately get `403 USER_INACTIVE`. | Supertest |
| **AC-04** | `FR-ADMIN-01`, `02`, `03` | Admin can CRUD hostels, blocks, rooms, and users; duplicate email/rollNo or `capacity < occupancy` returns `409`/`422`. | Supertest + Maestro |
| **AC-05** | `FR-ADMIN-04`, `05` | Student allocation enforces atomic room capacity (`currentOccupancy <= capacity`), 1 active allocation per student, blocks reassignment while `CHECKED_OUT`/`OVERDUE` (`409`), and preserves historical allocations/pass snapshots. | Supertest + DB Index |
| **AC-06** | `FR-ADMIN-06`, `07`, `08` | Admin updates rules/blackout dates, queries analytics summary, and filters paginated audit logs; non-Admins receive `403`. | Supertest + Maestro |
| **AC-07** | `FR-STU-01`, `02`, `03` | Allocated student submits `OUTING`/`LEAVE`/`EMERGENCY` pass; invalid timestamps, overlaps, active pass cap, or blackout dates (non-emergency) return `422`/`409`. | Supertest + Jest |
| **AC-08** | `FR-STU-04`, `05` | Student views pass history and cancels `PENDING` or `APPROVED` pass before checkout; cancelling `CHECKED_OUT` pass returns `409`. | Supertest + Maestro |
| **AC-09** | `FR-STU-06`, `07` | Approved pass renders signed QR code from local cache even when device network is toggled off; student receives Socket.IO & notification inbox updates. | Maestro + Dev Build |
| **AC-10** | `FR-WRD-01`, `02`, `03` | Warden sees only assigned hostel queue with `EMERGENCY` prioritized; approving generates QR tokens; rejecting without reason (`<5` chars) fails `422`; cross-hostel action returns `403`. | Supertest + Maestro |
| **AC-11** | `FR-WRD-04`, `05`, `06` | Warden views real-time outside (`CHECKED_OUT`/`OVERDUE`) students in assigned hostels and can extend return time with audit entry. | Supertest + Maestro |
| **AC-12** | `FR-GRD-01`, `02`, `03`, `04` | Guard scanning valid QR transitions `APPROVED → CHECKED_OUT` (`actualOutAt`, `gateId`) and `CHECKED_OUT/OVERDUE → COMPLETED` (`actualInAt`, `isLateReturn`, `lateByMinutes`); overdue students can ALWAYS check in even past original return/QR window; tampered/expired-exit/wrong-phase QR returns deterministic error (`400`/`410`/`409`). | Supertest + Device Test |
| **AC-13** | `FR-GRD-05`, `06` | Guard manual fallback lookup shows verification-safe fields only (no `reason` or `destination`), enforces the exact same FSM preconditions as QR scan (no bypassing `PENDING`/`EXPIRED`), requires `gateId` and non-empty reason, and logs `MANUAL_FALLBACK_*` + notifies Warden. | Supertest + Maestro |
| **AC-14** | `FR-SYS-01`, `02` | Scheduler + lazy checks transition stale `APPROVED` → `EXPIRED` and late `CHECKED_OUT` → `OVERDUE`; timestamps are stored in UTC, curfew/blackout rules evaluate in IST (`Asia/Kolkata`), and UI renders IST. | Supertest (Clock Test) |
| **AC-15** | `FR-SYS-03`, `04`, `05`, `06` | All critical actions create `AuditLog` rows (with transaction/retry consistency); overdue indicators (`isLateReturn`, `markedOverdueAt`) remain queryable after `COMPLETED`; Socket.IO rooms enforce role/hostel isolation; `/api/docs` renders valid OpenAPI 3.1 spec. | Supertest + Audit |

---

## 2. Non-Functional Acceptance Criteria

| AC ID | Mapped Req(s) | Measurable Pass Condition | Verification Method |
| :--- | :--- | :--- | :--- |
| **AC-16** | `NFR-SEC-01`..`04` | Zero secrets in repo/logs; rate limits trigger `429` after threshold; `passwordHash` and `qr.exitJti` never appear in API responses. | `ramdev-audit` + Supertest |
| **AC-17** | `NFR-REL-01` | 10 concurrent `verify-scan` requests with distinct `idempotencyKey`s yield **1× `200`** and **9× `409`**; 2 retries with same `idempotencyKey` yield **2× `200` (`idempotentReplay`)**. | Supertest Concurrency Test |
| **AC-18** | `NFR-PERF-01`, `02` | `verify-scan` P95 `< 300 ms` and list endpoints P95 `< 250 ms` under 50-concurrency local benchmark. | Benchmark Script |
| **AC-19** | `NFR-USA-01`, `NFR-REL-02` | Android UI supports Light & Dark mode, WCAG AA contrast, `>= 48dp` targets, Loading/Empty/Error/Offline states, with zero horizontal overflow. | Android Emulator + Maestro |
| **AC-20** | `NFR-MAINT-01`, `NFR-COMP-01` | `tsc --noEmit` and ESLint pass with 0 errors across all workspaces; Expo SDK 58 Android build (`compileSdk 37`, `targetSdk 36`, Zulu JDK 17) succeeds. | CLI Build & Lint |

---

## 3. Phase 0 Gate Verification

| Phase 0 Criterion | Status | Evidence |
| :--- | :---: | :--- |
| All 19 required documents created under `docs/` | **Verified** | All 5 Academic + 9 Technical + 5 PM docs created |
| Requirements complete, numbered, and mapped to ACs | **Verified** | `REQUIREMENTS.md` ↔ `ACCEPTANCE_CRITERIA.md` |
| All 4 roles & hostel scoping defined | **Verified** | `RBAC_MATRIX.md` |
| All 8 gate pass states & edge cases documented | **Verified** | `GATE_PASS_WORKFLOW.md` |
| Database schema & indexes support complete workflow | **Verified** | `DATABASE_DESIGN.md` |
| Security threats, QR crypto & token lifecycle documented | **Verified** | `SECURITY_PLAN.md` |
| UI/UX recommendations presented without premature finalization | **Verified** | `UI_UX_PLAN.md` (3 options awaiting approval) |
| Roadmap has clear phase boundaries & exit gates | **Verified** | `DEVELOPMENT_ROADMAP.md` |
