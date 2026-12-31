# Acceptance Criteria & Traceability Matrix — CHGPS

Every requirement from `docs/REQUIREMENTS.md` maps to a concrete, testable Acceptance Criterion verified before Phase 5/6 sign-off.

---

## 1. Functional Acceptance Criteria

| AC ID | Mapped Req(s) | Acceptance Criterion (Given / When / Then) | Verification Method |
| :--- | :--- | :--- | :--- |
| **AC-01** | `FR-AUTH-01`, `02` | Valid login returns `accessToken` + `refreshToken`; invalid password returns `401`; DB never stores plaintext password. | Supertest + Jest (**Verified Phase 2–3**) |
| **AC-02** | `FR-AUTH-03`, `04` | Mobile stores refresh token in `expo-secure-store`; concurrent `401`s coalesce via single-flight refresh without false-positive reuse; reusing an old refresh token revokes the entire token family (`401`) and writes `TOKEN_REUSE_DETECTED`. | Supertest + Android Smoke (**Verified Phase 2–3**) |
| **AC-03** | `FR-AUTH-05`, `06`, `07` | `logout-all` & `change-password` invalidate prior sessions; `SUSPENDED` users immediately get `403 USER_INACTIVE` and disconnect Socket.IO. | Supertest + Socket.IO (**Verified Phase 2–3**) |
| **AC-04** | `FR-ADMIN-01`, `02`, `03` | Admin can CRUD hostels, blocks, rooms, and users; duplicate email/rollNo or `capacity < occupancy` returns `409`/`422`; prevents last active `ADMIN` lockout (`409`). | Supertest (**Verified Phase 3A**) + Maestro (Phase 5) |
| **AC-05** | `FR-ADMIN-04`, `05` | Student allocation enforces atomic room capacity (`currentOccupancy <= capacity`), fail-closed Replica Set transactions (`503`), 1 active allocation per student, blocks reassignment/release while `CHECKED_OUT`/`OVERDUE` (`409`), and preserves historical allocations/pass snapshots. | Supertest + DB Index (**Verified Phase 3A/3B**) |
| **AC-06** | `FR-ADMIN-06`, `07`, `08` | Admin updates rules/blackout dates, queries analytics summary, and filters paginated redacted audit logs; non-Admins receive `403`. | Supertest (**Verified Phase 3A**) + Maestro (Phase 5) |
| **AC-07** | `FR-STU-01`, `02`, `03` | Allocated student submits `OUTING`/`LEAVE`/`EMERGENCY` pass; invalid timestamps, overlaps, active pass cap, IST midnight-crossing curfew, or blackout dates (non-emergency) return `422`/`409`. | Supertest + Jest (**Verified Phase 3B**) |
| **AC-08** | `FR-STU-04`, `05` | Student views pass history and cancels `PENDING` or `APPROVED` pass before checkout; cancelling `CHECKED_OUT` pass returns `409`. | Supertest (**Verified Phase 3B**) + Maestro (Phase 5) |
| **AC-09** | `FR-STU-06`, `07` | Approved pass returns signed QR payload via API and persists Socket.IO + Notification inbox updates (offline QR cache UI & live device FCM tested in Phase 4). | API Verified (Phase 3B/3C); Mobile/FCM **Pending Phase 4–5** |
| **AC-10** | `FR-WRD-01`, `02`, `03` | Warden sees only assigned hostel queue with `EMERGENCY` prioritized; approving generates dual-phase nonces; rejecting without reason (`<5` chars) fails `422`; cross-hostel action returns `403`. | Supertest (**Verified Phase 3B**) + Maestro (Phase 5) |
| **AC-11** | `FR-WRD-04`, `05`, `06` | Warden views outside (`CHECKED_OUT`/`OVERDUE`) students in assigned hostels and extends return time with audit entry. | Supertest (**Verified Phase 3B**) + Maestro (Phase 5) |
| **AC-12** | `FR-GRD-01`, `02`, `03`, `04` | Guard scanning valid QR transitions `APPROVED → CHECKED_OUT` (`actualOutAt`, `gateId`) and `CHECKED_OUT/OVERDUE → COMPLETED` (`actualInAt`, `isLateReturn`, `lateByMinutes`); overdue & mid-trip deactivated students can ALWAYS check in; tampered/wrong-purpose/wrong-JTI/expired-exit returns deterministic error (`400`/`409`/`410`). | Supertest (**Verified Phase 3B**); Camera UI **Pending Phase 4** |
| **AC-13** | `FR-GRD-05`, `06` | Guard manual fallback lookup shows verification-safe fields only (no `reason` or `destination`), enforces exact FSM preconditions as QR scan, requires validated `gateId` and non-empty reason, and logs `MANUAL_FALLBACK_*` + notifies Warden. Institutional physical emergency offline SOP remains **pending explicit campus confirmation**. | Supertest (**Verified Phase 3B**); Mobile UI **Pending Phase 4** |
| **AC-14** | `FR-SYS-01`, `02` | Distributed-lock scheduler + lazy checks transition stale `APPROVED` → `EXPIRED` and late `CHECKED_OUT` → `OVERDUE`; timestamps are stored in UTC, curfew/blackout evaluate in IST (`Asia/Kolkata`). | Supertest Clock + Scheduler Lock Tests (**Verified Phase 3C**) |
| **AC-15** | `FR-SYS-03`, `04`, `05`, `06` | Critical actions write immutable `AuditLog` rows (transaction + JSONL fallback); overdue indicators remain queryable after `COMPLETED`; Socket.IO rooms enforce role/hostel isolation + disconnect revoked sessions; `/api/docs.json` exposes OpenAPI 3.1 `v0.3.0`. | Supertest + Socket.IO + OpenAPI (**Verified Phase 3**) |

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
