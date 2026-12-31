# Gate Pass Workflow & State Machine — CHGPS

## 1. Gate Pass States (8-State Deterministic FSM) & Overdue Separation

- **Lifecycle State (`status`)**: Tracks where the pass is in the gate workflow (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `CHECKED_OUT`, `OVERDUE`, `COMPLETED`, `EXPIRED`).
- **Overdue / Late-Return Indicators**: `markedOverdueAt`, `isLateReturn`, and `lateByMinutes` are **separated from `status`** so that when an `OVERDUE` student returns and `status` transitions to `COMPLETED`, the late-return/overdue indicators remain permanently preserved for analytics, Warden history, and UI `Late Return (+Xm)` badges.

| State | Meaning | Terminal? |
| :--- | :--- | :---: |
| **`PENDING`** | Submitted by Student; awaiting Warden review. | No |
| **`APPROVED`** | Approved by Warden; signed QR pass issued, awaiting gate exit within `exitWindowEnd`. | No |
| **`REJECTED`** | Declined by Warden with mandatory reason. | Yes |
| **`CANCELLED`** | Withdrawn by Student while `PENDING` or `APPROVED` (before checkout). | Yes |
| **`CHECKED_OUT`** | Exit verified at gate by Security Guard; student is physically outside campus. | No |
| **`COMPLETED`** | Return verified at gate by Security Guard (`actualInAt` recorded); pass closed. | Yes |
| **`EXPIRED`** | `APPROVED` pass never checked out before `exitWindowEnd` (`plannedOutAt + exitGraceMinutes`). | Yes |
| **`OVERDUE`** | Student is `CHECKED_OUT` and server time exceeded `overdueAt` (`plannedReturnAt + returnGraceMinutes`). | No (transitions to `COMPLETED` on return) |

---

## 2. State Transition Diagram

```mermaid
stateDiagram-v2
    [*] --> PENDING : Student submits request

    PENDING --> APPROVED : Warden approves (QR issued)
    PENDING --> REJECTED : Warden rejects (reason required)
    PENDING --> CANCELLED : Student cancels

    APPROVED --> CANCELLED : Student cancels before exit
    APPROVED --> EXPIRED : exitWindowEnd elapsed (Scheduler / Lazy)
    APPROVED --> CHECKED_OUT : Guard verifies EXIT (Atomic)

    CHECKED_OUT --> COMPLETED : Guard verifies ENTRY on time (Atomic)
    CHECKED_OUT --> OVERDUE : overdueAt elapsed (Scheduler / Lazy)

    OVERDUE --> COMPLETED : Guard verifies late ENTRY (isLateReturn=true)

    REJECTED --> [*]
    CANCELLED --> [*]
    EXPIRED --> [*]
    COMPLETED --> [*]
```

---

## 3. End-to-End Activity Flow Diagram

```mermaid
flowchart TD
    A["Student fills Outing / Leave / Emergency request"] --> B{"Valid allocation, timestamps & rules?"}
    B -- No --> C["Return 422 validation/rule error"]
    B -- Yes --> D["Create Pass: PENDING + Notify Hostel Wardens"]
    D --> E{"Warden Decision"}
    E -- Reject --> F["Status = REJECTED + Notify Student"]
    E -- Approve --> G["Generate exitJti & entryJti + Signed QR"]
    G --> H["Status = APPROVED + Cache QR on Student App"]
    H --> I{"Exited before exitWindowEnd?"}
    I -- No --> J["Status = EXPIRED"]
    I -- Yes --> K["Guard scans QR (EXIT) -> Atomic CHECKED_OUT"]
    K --> L{"Returned before overdueAt?"}
    L -- No --> M["Status = OVERDUE + Alert Student & Warden"]
    M --> N["Guard scans QR (ENTRY) -> COMPLETED (isLateReturn=true)"]
    L -- Yes --> O["Guard scans QR (ENTRY) -> COMPLETED (isLateReturn=false)"]
```

---

## 4. Transition Rules & Role Guards

| From | To | Triggering Role / Actor | Mandatory Preconditions & Side Effects |
| :--- | :--- | :--- | :--- |
| `—` | `PENDING` | `STUDENT` | Active allocation exists; `plannedReturnAt > plannedOutAt`; active passes `< maxActivePassesPerStudent`; no overlapping pass; not in blackout dates (unless `EMERGENCY`). |
| `PENDING` | `APPROVED` | `WARDEN` (hostel-scoped) | Warden assigned to pass's `hostelId`; generates `exitJti`, `entryJti`, `exitWindowEnd`, `overdueAt`; emits Socket.IO + Push. |
| `PENDING` | `REJECTED` | `WARDEN` (hostel-scoped) | Mandatory `reviewNote` (`>= 5` chars); emits Socket.IO + Push. |
| `PENDING` / `APPROVED` | `CANCELLED` | `STUDENT` (owner) | Only if `actualOutAt == null`; invalidates QR nonces; emits Socket.IO. |
| `APPROVED` | `EXPIRED` | `SYSTEM` (Scheduler / Lazy) | `serverNow > exitWindowEnd`; invalidates QR nonces; notifies Student. |
| `APPROVED` | `CHECKED_OUT` | `GUARD` | Valid signed QR (`phase=EXIT` / `exitJti` match) AND `serverNow <= exitWindowEnd`; atomic `findOneAndUpdate`; sets `actualOutAt = serverNow`. |
| `CHECKED_OUT` | `OVERDUE` | `SYSTEM` (Scheduler / Lazy) | `serverNow > overdueAt`; sets `markedOverdueAt = serverNow`; alerts Student + Hostel Wardens. |
| `CHECKED_OUT` / `OVERDUE` | `COMPLETED` | `GUARD` | Valid signed QR (`phase=ENTRY` / `entryJti` match) or audited manual fallback; atomic `findOneAndUpdate`; computes `isLateReturn` and `lateByMinutes`. |

---

## 5. Sequence Diagrams for Critical Flows

### 5.1 Approval & Dual-Phase Signed QR Issuance

```mermaid
sequenceDiagram
    actor W as Warden
    participant API as Express API
    participant DB as MongoDB
    participant RT as Socket.IO / Push
    actor S as Student App

    W->>API: POST /gate-passes/:id/approve
    API->>API: Verify JWT + WARDEN role + hostelId scope
    API->>DB: findOneAndUpdate({_id, status:"PENDING"}, {status:"APPROVED", qr:{exitJti, entryJti}})
    DB-->>API: Updated GatePass
    API->>DB: Insert AuditLog (PASS_APPROVED) + Notification
    API->>RT: Emit pass:updated & send Expo Push
    RT-->>S: Push + Socket update
    S->>API: GET /gate-passes/:id (fetches signed qrToken)
    S->>S: Cache qrToken in SecureStore / Scoped Cache for offline display
```

### 5.2 Atomic Gate Exit & Concurrent Scan Race Protection

```mermaid
sequenceDiagram
    actor G1 as Guard 1 (Main Gate)
    actor G2 as Guard 2 (Side Gate)
    participant API as Express API
    participant DB as MongoDB

    par Concurrent Scan of Same QR
        G1->>API: POST /verify-scan (qrToken, EXIT, idempotencyKey=K1)
        G2->>API: POST /verify-scan (qrToken, EXIT, idempotencyKey=K2)
    end

    API->>API: Verify HMAC signature & extract passId + exitJti
    API->>DB: G1: findOneAndUpdate({_id, status:"APPROVED", "qr.exitJti":jti, "qr.exitConsumedAt":null}, {$set:{status:"CHECKED_OUT", actualOutAt:now, "qr.exitIdempotencyKey":K1}})
    API->>DB: G2: findOneAndUpdate({_id, status:"APPROVED", "qr.exitJti":jti, "qr.exitConsumedAt":null}, ...)
    DB-->>API: G1 succeeds -> returns CHECKED_OUT doc
    DB-->>API: G2 returns null (document lock lost)
    API->>DB: G2 reads current GatePass
    API-->>G1: 200 OK {verified:true, newStatus:"CHECKED_OUT"}
    API-->>G2: 409 Conflict {code:"PASS_ALREADY_CHECKED_OUT"} + AuditLog(QR_DUPLICATE_ATTEMPT)
```

---

## 6. Operational Edge Cases & Handling Rules

1. **Duplicate / Overlapping Requests**:
   - Server uses a per-student transaction sequence guard (`User.passCreationSeq`) inside a fail-closed Replica Set ACID transaction so concurrent parallel pass submissions (`Promise.all`) serialize deterministically.
   - Server lazily expires stale passes first, checks count of existing passes for `studentId` in `['PENDING', 'APPROVED', 'CHECKED_OUT', 'OVERDUE']` (`>= maxActivePassesPerStudent` → `409 ACTIVE_PASS_EXISTS`), and checks temporal overlap (`409 OVERLAPPING_PASS`).
2. **Concurrent QR Scans, Purpose Binding & Network Retries**:
   - Purpose-bound credentials (`pur: "EXIT" | "ENTRY"`) with `kid` key rotation prevent cross-phase use (`409 INVALID_SCAN_PHASE`). The `ENTRY` credential is returned by `GET /gate-passes/:id` ONLY while outside (`CHECKED_OUT`/`OVERDUE`) and is consumed at most once.
   - Same guard device retrying after timeout sends the **same UUID `idempotencyKey`**: server detects `qr.exitIdempotencyKey` / `qr.entryIdempotencyKey === idempotencyKey` and returns `200 OK { idempotentReplay: true }` without duplicating movement or audit entries.
   - Different device, wrong nonce (`jti`), or scan-vs-manual race returns `409 Conflict` and records `QR_DUPLICATE_ATTEMPT` / `QR_INVALID_OR_EXPIRED_ATTEMPT`.
3. **Late Returns (`OVERDUE` → `COMPLETED`) & Deactivated Account Continuity**:
   - Returning students are NEVER locked outside campus: `ENTRY` verification succeeds on `CHECKED_OUT`/`OVERDUE` passes **regardless of `plannedReturnAt`, `overdueAt`, departure QR expiry, or mid-trip student account deactivation**, setting `status: 'COMPLETED'` while preserving `isLateReturn`, `lateByMinutes`, and `markedOverdueAt`.
   - Conversely, deactivated student accounts (`status !== 'ACTIVE'`) are strictly blocked at `EXIT` (`403 USER_INACTIVE`).
4. **Timestamps & Timezone Authority (UTC Storage / IST Evaluation & Display)**:
   - All timestamps are computed via injectable server UTC clock and displayed in `IST (Asia/Kolkata, UTC+05:30)` in mobile UI.
   - Curfew windows including midnight-crossing (`21:30–05:30` IST), blackout dates, and outing durations are evaluated in `Asia/Kolkata` (`IST`); `plannedOutAt` allows a 5-minute clock-skew grace window.
5. **Network Failures & Audited Manual Verification**:
   - **Student Offline**: Student app caches active signed `qrToken` locally when `APPROVED` / outside.
   - **Guard Offline**: Guard app never fabricates server approval offline; on transient timeout during `verify-scan`, Guard retries with the **same `idempotencyKey`**.
   - **Student Phone Dead (Manual Fallback)**: Guard uses Roll Number lookup (`GET /gate-passes/guard/lookup`), verifies student identity/photo, and triggers `POST /gate-passes/:id/manual-verify` with `gateId`, `idempotencyKey`, and mandatory `reason`. `manual-verify` enforces the exact same FSM preconditions as `verify-scan`, logs `MANUAL_FALLBACK_EXIT`/`ENTRY`, and notifies Student + Warden(s).
   - **Pending Institutional Physical Emergency SOP**: Physical campus gates must NEVER obstruct life/health emergencies due to software outage; the campus-specific paper/register offline emergency SOP remains flagged as **pending explicit institutional confirmation** before production rollout.
   - **Crash Consistency**: Gate movements and `AuditLog` entries execute inside fail-closed Replica Set ACID transactions (with 3x sync retry + JSONL fallback journal).
6. **Emergency Situations**:
   - `passType: 'EMERGENCY'` bypasses blackout dates and curfew restrictions (`allowStudentEmergencyBypassCurfew`), sets `priority: 'URGENT'`, alerts all assigned hostel wardens, and still requires Warden approval before exit QR issuance or gate exit.
