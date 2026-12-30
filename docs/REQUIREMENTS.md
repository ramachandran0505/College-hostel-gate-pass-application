# Requirements Catalog — CHGPS

All requirements below are uniquely identified, testable, and mapped to Acceptance Criteria in `docs/ACCEPTANCE_CRITERIA.md`.

---

## 1. Functional Requirements

### 1.1 Authentication & Session Management (`FR-AUTH`)

| ID | Requirement | Actor(s) | Priority |
| :--- | :--- | :--- | :--- |
| **FR-AUTH-01** | Users shall authenticate via institutional identifier (email or college roll/staff ID) and password, receiving a short-lived JWT access token and a rotating refresh token. | All | Must |
| **FR-AUTH-02** | Passwords shall be hashed using Argon2id (or bcrypt with cost >= 12) and never stored or returned in plaintext. | System | Must |
| **FR-AUTH-03** | Mobile clients shall persist refresh tokens exclusively in Android Keystore via `expo-secure-store`, keeping access tokens in memory. | Mobile | Must |
| **FR-AUTH-04** | Refresh tokens shall rotate on every `/auth/refresh` call; presenting a previously revoked token shall revoke the entire token family and trigger a security audit alert. | System | Must |
| **FR-AUTH-05** | Users shall be able to log out (revoking current device refresh token) or log out of all devices (incrementing `tokenVersion` / revoking all active token families). | All | Must |
| **FR-AUTH-06** | Suspended or deactivated users (`status !== ACTIVE`) shall immediately fail authentication and refresh requests (`403 USER_INACTIVE`). | System | Must |
| **FR-AUTH-07** | Users shall be able to change their password after verifying their current password, which revokes existing refresh sessions on other devices. | All | Should |

---

### 1.2 Admin Operations (`FR-ADMIN`)

| ID | Requirement | Actor(s) | Priority |
| :--- | :--- | :--- | :--- |
| **FR-ADMIN-01** | Admin shall create, view, update, and deactivate **Hostels** (e.g., name, code, gender policy, gate count, status). | Admin | Must |
| **FR-ADMIN-02** | Admin shall create, view, update, and deactivate **Blocks** belonging to a hostel, and **Rooms** belonging to a block with bed capacity validation. | Admin | Must |
| **FR-ADMIN-03** | Admin shall create, view, update, suspend, and reactivate **Users** across roles (`ADMIN`, `STUDENT`, `WARDEN`, `GUARD`), enforcing unique email and roll/employee IDs. | Admin | Must |
| **FR-ADMIN-04** | Admin shall allocate a **Student** to an available hostel/block/room (`StudentAllocation`) without exceeding room capacity and preventing duplicate active allocations. | Admin | Must |
| **FR-ADMIN-05** | Admin shall assign and unassign **Wardens** to one or more **Hostels** (`WardenAssignment`), supporting primary and relieving wardens. | Admin | Must |
| **FR-ADMIN-06** | Admin shall configure **Gate Pass Rules** per hostel (or global default): curfew start/end times, max outing hours, max leave days, max active passes per student, grace period before `OVERDUE`, QR exit validity window, and blackout dates. | Admin | Must |
| **FR-ADMIN-07** | Admin shall view system-wide analytics/reports (pass counts by status/hostel, overdue rates, emergency counts, peak gate hours) with date and hostel filters. | Admin | Must |
| **FR-ADMIN-08** | Admin shall inspect paginated, filterable **Audit Logs** covering auth anomalies, role/rule changes, approvals, rejections, overrides, and gate scan events. | Admin | Must |

---

### 1.3 Student Operations (`FR-STU`)

| ID | Requirement | Actor(s) | Priority |
| :--- | :--- | :--- | :--- |
| **FR-STU-01** | Student shall view their profile (name, roll number, department, phone, emergency contact, current hostel/block/room allocation) and update permitted contact fields (emergency contact / personal phone if allowed by policy). | Student | Must |
| **FR-STU-02** | Student shall submit a gate pass request specifying pass type (`OUTING`, `LEAVE`, `EMERGENCY`), destination, reason, `plannedOutAt`, and `plannedReturnAt`. | Student | Must |
| **FR-STU-03** | Server shall reject invalid requests: `plannedReturnAt <= plannedOutAt`, past timestamps beyond clock-skew tolerance, missing hostel allocation, exceeding max active pass limit, overlapping time windows, or blackout date conflicts (unless `EMERGENCY`). | System | Must |
| **FR-STU-04** | Student shall view real-time status of current and historical passes (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `CHECKED_OUT`, `COMPLETED`, `EXPIRED`, `OVERDUE`). | Student | Must |
| **FR-STU-05** | Student shall cancel their own pass while it is in `PENDING` or `APPROVED` (before checkout) with an optional cancellation note. | Student | Must |
| **FR-STU-06** | Student shall view and display an **Approved Digital QR Pass** containing pass summary, countdown/validity window, and a securely cached signed QR payload for offline presentation at the gate. | Student | Must |
| **FR-STU-07** | Student shall receive in-app notifications, Socket.IO live updates, and Android push notifications on approval, rejection, checkout, return completion, expiry warning, and overdue status. | Student | Must |

---

### 1.4 Warden Operations (`FR-WRD`)

| ID | Requirement | Actor(s) | Priority |
| :--- | :--- | :--- | :--- |
| **FR-WRD-01** | Warden shall view a prioritized queue of gate pass requests restricted strictly to their `assignedHostelIds`, with `EMERGENCY` requests pinned/highlighted at the top. | Warden | Must |
| **FR-WRD-02** | Warden shall **Approve** a `PENDING` request for an assigned hostel, optionally adjusting the permitted return timestamp or adding approval remarks, which triggers signed QR pass generation. | Warden | Must |
| **FR-WRD-03** | Warden shall **Reject** a `PENDING` request for an assigned hostel with a mandatory non-empty rejection reason (`min 5 chars`). | Warden | Must |
| **FR-WRD-04** | Warden shall monitor a live list of students currently outside (`CHECKED_OUT` and `OVERDUE`) within their assigned hostels, including elapsed outside duration and contact details. | Warden | Must |
| **FR-WRD-05** | Warden shall manage `OVERDUE` and `EMERGENCY` cases (record follow-up notes, extend approved return time with audit trail, or mark emergency escalation resolved). | Warden | Must |
| **FR-WRD-06** | Warden shall view historical pass logs and daily movement summary metrics for their assigned hostels only. | Warden | Should |

---

### 1.5 Security Guard Operations (`FR-GRD`)

| ID | Requirement | Actor(s) | Priority |
| :--- | :--- | :--- | :--- |
| **FR-GRD-01** | Security Guard shall scan a student's QR code using the Android rear camera (`expo-camera`) with torch toggle and haptic/audio scan feedback. | Guard | Must |
| **FR-GRD-02** | Server shall verify QR cryptographic signature, pass ownership, hostel/gate validity, expiration window, and state eligibility (`APPROVED` for `EXIT`; `CHECKED_OUT` or `OVERDUE` for `ENTRY`). | System | Must |
| **FR-GRD-03** | Exit and entry verifications shall execute atomically with an idempotency key, recording server-authoritative `actualOutAt` / `actualInAt`, `exitGuardId` / `entryGuardId`, and gate identifier. | System | Must |
| **FR-GRD-04** | Guard UI shall clearly distinguish **Valid Exit**, **Valid Return**, **Late Return (`OVERDUE` → `COMPLETED`)**, **Expired Pass**, **Invalid/Tampered QR**, and **Duplicate/Already Scanned Pass (`409`)**. | Guard | Must |
| **FR-GRD-05** | Guard shall support an audited **Fallback Lookup Verification** (search active `APPROVED` / `CHECKED_OUT` / `OVERDUE` pass by student Roll Number + verify profile photo + mandatory fallback reason) when a student's phone battery is dead or screen is damaged. | Guard | Must |
| **FR-GRD-06** | Guard shall view authorized movement records (recent verified exits/entries and currently expected returns) displaying **only verification-safe fields** (name, roll number, photo, hostel/block/room, pass type, status, validity window—no private leave reasons). | Guard | Must |

---

### 1.6 System Automation, Notifications & Audit (`FR-SYS`)

| ID | Requirement | Actor(s) | Priority |
| :--- | :--- | :--- | :--- |
| **FR-SYS-01** | Background scheduler shall transition `APPROVED` passes whose exit validity window (`exitWindowEnd`) has elapsed without checkout to `EXPIRED`, plus enforce lazy expiry on read/scan. | System | Must |
| **FR-SYS-02** | Background scheduler shall transition `CHECKED_OUT` passes past `plannedReturnAt + gracePeriodMinutes` to `OVERDUE` and notify the student and assigned hostel warden(s). | System | Must |
| **FR-SYS-03** | All critical actions (login failure spikes, token reuse, pass creation, approve, reject, cancel, exit scan, entry scan, manual fallback, rule change, allocation change, overdue marking) shall write an immutable `AuditLog` record. | System | Must |
| **FR-SYS-04** | Real-time Socket.IO rooms (`user:{id}`, `hostel:{id}:wardens`, `gates:active`) shall push state-transition events to connected authorized clients. | System | Must |
| **FR-SYS-05** | Expo Push Notification service shall deliver targeted notifications and persist an in-app `Notification` inbox with unread counts and mark-read endpoints. | System | Must |
| **FR-SYS-06** | Backend shall expose OpenAPI 3.1 / Swagger UI documentation reflecting validated Zod schemas and error codes. | System | Must |

---

## 2. Non-Functional Requirements (`NFR`)

| ID | Category | Requirement & Measurable Target |
| :--- | :--- | :--- |
| **NFR-SEC-01** | Security | Every protected endpoint must verify JWT signature, user `ACTIVE` status, role permission, and resource/hostel ownership server-side. |
| **NFR-SEC-02** | Security | QR tokens must use HMAC-SHA256 (or Ed25519) signatures with unique phase nonces (`exitJti`, `entryJti`) so replaying or altering any field fails verification. |
| **NFR-SEC-03** | Security | Rate limiting shall throttle auth endpoints (e.g., max 10 requests / 15 min per IP+account) and scan endpoints against brute-force abuse. |
| **NFR-SEC-04** | Security | Zero secrets in source code, git history, mobile bundle, or logs; sensitive fields (`passwordHash`, `refreshTokenHash`, `qrSecret`) stripped from API responses. |
| **NFR-PERF-01** | Performance | QR scan verification (`POST /gate-passes/verify-scan`) P95 latency `< 300 ms` under 50 concurrent gate requests on local/campus test hardware. |
| **NFR-PERF-02** | Performance | Standard list/detail endpoints P95 latency `< 250 ms` using indexed Mongoose queries and lean projections. |
| **NFR-PERF-03** | Performance | Mobile cold start to interactive dashboard `< 3.0 s` on mid-range Android device; 60 fps list scrolling with virtualized `FlashList`/`FlatList`. |
| **NFR-REL-01** | Reliability | Concurrent duplicate scans of the same QR pass shall result in exactly 1 state transition and `409 Conflict` (or idempotent `200` for identical `idempotencyKey`). |
| **NFR-REL-02** | Reliability | Mobile client handles offline/timeout gracefully with clear status banners, retry actions, and cached read-only pass QR display. |
| **NFR-USA-01** | Usability | Android-first Material-ergonomic UI supporting Light & Dark themes, WCAG 2.1 AA contrast (`>= 4.5:1` body text, `>= 3:1` UI components), and `>= 48dp` touch targets. |
| **NFR-MAINT-01** | Maintainability | Strict TypeScript (`strict: true`), zero `any` in shared contracts, shared Zod schemas between API and Mobile, modular Controller → Service → Repository/Model layering. |
| **NFR-COMP-01** | Compatibility | Android 8.0 (API 26) to Android 16+ (`compileSdk 37`, `targetSdk 36`); Node.js >= 22.13; MongoDB 8.x with Mongoose `^8.7.0` / `^9.0.0`. |
