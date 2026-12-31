# Database Design — CHGPS (MongoDB + Mongoose)

## 1. Design Principles

1. **Normalized Core + Controlled Snapshots**: Operational entities (`Hostel`, `Block`, `Room`, `User`, `StudentAllocation`, `WardenAssignment`) are normalized via `ObjectId` references, while `GatePass` embeds an immutable **point-in-time allocation snapshot** (`hostelId`, `blockId`, `roomId`, `hostelCode`, `blockCode`, `roomNumber`, `studentRollNumber`) so historical pass records stay accurate even if a student later changes rooms or graduates.
2. **Atomic Concurrency & Crash Consistency**: Multi-document operations (allocations, reassignments, releases, user deactivation cascades, pass creation/approval/verification + audit writes) execute inside real MongoDB Replica Set ACID transactions (`runInTransaction` failing closed with `503 REPLICA_SET_REQUIRED` when unavailable). Critical gate transitions additionally condition `findOneAndUpdate` on exact state and unconsumed nonce flags, and concurrent student pass creation serializes safely via `User.passCreationSeq`. Failed standalone audit writes retry synchronously (3x) and spill safely to `AUDIT_FALLBACK_LOG_PATH`.
3. **UTC Storage & IST Evaluation**: All `Date` fields are stored in UTC; curfew `HH:mm` windows, blackout dates, and daily report boundaries are evaluated in `Asia/Kolkata` (`IST`, `UTC+05:30`).
4. **Index-Driven Queries**: All high-frequency queries (student pass history, warden hostel queue, outside students list, guard QR verification, audit filters) are backed by compound indexes.
5. **Least-Privilege Projections**: Sensitive fields (`passwordHash`, `tokenHash`, `qr.secretHash`) have `select: false` at the Mongoose schema level.

---

## 2. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    USER ||--o| STUDENT_ALLOCATION : "allocated via"
    USER ||--o{ WARDEN_ASSIGNMENT : "assigned via"
    USER ||--o{ REFRESH_TOKEN : "owns"
    USER ||--o{ DEVICE_TOKEN : "registers"
    USER ||--o{ GATE_PASS : "requests as student"
    USER ||--o{ NOTIFICATION : "receives"
    USER ||--o{ AUDIT_LOG : "performs as actor"

    HOSTEL ||--o{ BLOCK : "contains"
    BLOCK ||--o{ ROOM : "contains"
    ROOM ||--o{ STUDENT_ALLOCATION : "houses"
    HOSTEL ||--o{ WARDEN_ASSIGNMENT : "managed by"
    HOSTEL ||--o| GATE_PASS_RULE : "governed by"
    HOSTEL ||--o{ GATE_PASS : "scoped to"

    GATE_PASS ||--o{ AUDIT_LOG : "tracked in"
    GATE_PASS ||--o{ NOTIFICATION : "triggers"
```

---

## 3. Collection Schemas & Indexes

### 3.1 `users`
Stores all system accounts across the 4 roles.

| Field | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `_id` | `ObjectId` | Primary Key |
| `role` | `String` | Enum: `ADMIN`, `STUDENT`, `WARDEN`, `SECURITY_GUARD`; required |
| `fullName` | `String` | Trimmed, 2–100 chars, required |
| `email` | `String` | Lowercase, unique index, required |
| `institutionalId` | `String` | Roll Number / Staff ID; uppercase, unique index, required |
| `phone` | `String` | E.164 / 10–15 digits, required |
| `emergencyContactName` | `String` | Required for `STUDENT` |
| `emergencyContactPhone` | `String` | Required for `STUDENT` |
| `department` | `String` | Optional (e.g., MCA, B.Tech) |
| `profilePhotoUrl` | `String` | Optional verified avatar URL |
| `passwordHash` | `String` | `select: false`, Argon2id hash |
| `mustChangePassword` | `Boolean` | Default `false`; `true` enforces password change on first login |
| `status` | `String` | Enum: `ACTIVE`, `SUSPENDED`, `INACTIVE`; default `ACTIVE` |
| `tokenVersion` | `Number` | Integer `>= 0`, incremented on global logout / password change / deactivation |
| `passCreationSeq` | `Number` | Internal transaction lock counter incremented to serialize parallel student pass submissions |
| `lastLoginAt` | `Date` | Optional |
| `deactivatedAt` | `Date \| null` | Optional timestamp when soft-deactivated/suspended |
| `createdAt`, `updatedAt` | `Date` | Mongoose `timestamps: true` |

**Indexes**: `{ email: 1 }` (unique), `{ institutionalId: 1 }` (unique), `{ role: 1, status: 1 }`.

---

### 3.2 `hostels`, `blocks`, `rooms`

#### `hostels` *(Implemented in Phase 2)*
- `_id`, `name` (unique), `code` (unique uppercase, e.g., `SYN_BH1`), `genderPolicy` (`BOYS`, `GIRLS`, `COED`), `gateCount` (number >= 1), `isActive` (boolean), timestamps.
- **Indexes**: `{ name: 1 }` (unique), `{ code: 1 }` (unique), `{ isActive: 1 }`.

#### `blocks` *(Implemented in Phase 2)*
- `_id`, `hostelId` (ref `Hostel`, required), `name` (e.g., `Block A`), `code` (e.g., `A`), `floors` (number), `isActive` (boolean), timestamps.
- **Indexes**: `{ hostelId: 1, code: 1 }` (unique), `{ hostelId: 1, isActive: 1 }`.

#### `rooms` & Occupancy Rules
- `_id`, `hostelId` (ref `Hostel`), `blockId` (ref `Block`), `roomNumber` (string), `floor` (number), `capacity` (number >= 1), `currentOccupancy` (number >= 0), `isActive` (boolean), timestamps.
- **Indexes**: `{ blockId: 1, roomNumber: 1 }` (unique), `{ hostelId: 1, isActive: 1 }`.
- **Occupancy Invariants**:
  - Allocation increments `currentOccupancy` atomically only when `{ isActive: true, $expr: { $lt: ['$currentOccupancy', '$capacity'] } }`.
  - Hostel bed occupancy = sum of `currentOccupancy` / sum of `capacity` across active rooms in active blocks; physical campus presence = allocated students minus active `CHECKED_OUT`/`OVERDUE` passes.
  - `capacity` cannot be lowered below `currentOccupancy` (`422`), and rooms/blocks/hostels with `currentOccupancy > 0` cannot be deactivated (`409`).

---

### 3.3 `studentallocations` & Reassignment Rules
Tracks current and historical student room assignments (never hard-deleted).
- **Reassignment**: Reassigning a student atomically releases the prior allocation (`isActive: false`, `releasedAt: now`), decrements the old room's `currentOccupancy`, creates the new active allocation, and increments the new room's `currentOccupancy`. Reassignment is **blocked (`409 STUDENT_CURRENTLY_OUTSIDE`)** while the student has an active `CHECKED_OUT` or `OVERDUE` pass.

| Field | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `_id` | `ObjectId` | PK |
| `studentId` | `ObjectId` | Ref `User`, required |
| `hostelId` | `ObjectId` | Ref `Hostel`, required |
| `blockId` | `ObjectId` | Ref `Block`, required |
| `roomId` | `ObjectId` | Ref `Room`, required |
| `isActive` | `Boolean` | Default `true` |
| `allocatedAt` | `Date` | Default `now` |
| `releasedAt` | `Date` | Nullable |
| `allocatedBy` | `ObjectId` | Ref `User` (Admin) |
| `releasedBy` | `ObjectId \| null` | Ref `User` (Admin), nullable |

**Indexes**:
- Partial unique index `{ studentId: 1 }` where `{ isActive: true }` — guarantees a student has **at most one active room allocation**.
- `{ hostelId: 1, isActive: 1 }`, `{ roomId: 1, isActive: 1 }`, `{ studentId: 1, allocatedAt: -1 }`.

> **Phase 3 Complete**: All core models (`User`, `RefreshToken`, `Hostel`, `Block`, `Room`, `StudentAllocation`, `WardenAssignment`, `GatePassRule`, `AuditLog`, `GatePass`, `DeviceToken`, `Notification`, and `SchedulerLock`) are implemented, indexed, and verified against an isolated local Replica Set.

---

### 3.4 `wardenassignments`
Maps Wardens to one or more Hostels.

| Field | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `_id` | `ObjectId` | PK |
| `wardenId` | `ObjectId` | Ref `User`, required |
| `hostelId` | `ObjectId` | Ref `Hostel`, required |
| `isPrimary` | `Boolean` | Default `false` |
| `isActive` | `Boolean` | Default `true` |
| `assignedAt` | `Date` | Default `now` |
| `assignedBy` | `ObjectId` | Ref `User` (Admin) |

**Indexes**:
- Partial unique index `{ wardenId: 1, hostelId: 1 }` where `{ isActive: true }`.
- `{ hostelId: 1, isActive: 1 }`.

---

### 3.5 `gatepassrules`
Per-hostel (or global fallback `hostelId: null`) operational policy.

| Field | Type | Default / Notes |
| :--- | :--- | :--- |
| `_id` | `ObjectId` | PK |
| `hostelId` | `ObjectId \| null` | Unique index (`null` = global default) |
| `curfewStartTime` | `String` | `"21:30"` (`HH:mm` 24h) |
| `curfewEndTime` | `String` | `"05:30"` (`HH:mm` 24h) |
| `maxOutingHours` | `Number` | e.g., `12` |
| `maxLeaveDays` | `Number` | e.g., `15` |
| `maxActivePassesPerStudent` | `Number` | Default `1` |
| `exitGraceMinutes` | `Number` | Minutes after `plannedOutAt` before `APPROVED` pass expires (e.g., `120`) |
| `returnGraceMinutes` | `Number` | Minutes after `plannedReturnAt` before `CHECKED_OUT` becomes `OVERDUE` (e.g., `15`) |
| `allowStudentEmergencyBypassCurfew` | `Boolean` | Default `true` |
| `blackoutDates` | `Array<{ startDate: Date, endDate: Date, reason: String }>` | Exam/lockdown periods |
| `updatedBy` | `ObjectId` | Ref `User` (Admin) |

---

### 3.6 `gatepasses` *(Implemented in Phase 3B)*
Core operational document storing the 8-state gate pass lifecycle.

| Field | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `_id` | `ObjectId` | PK |
| `passCode` | `String` | Human-readable unique code e.g., `GP-2026-000142` |
| `studentId` | `ObjectId` | Ref `User`, required |
| `hostelId` | `ObjectId` | Snapshot from active allocation |
| `blockId` | `ObjectId` | Snapshot |
| `roomId` | `ObjectId` | Snapshot |
| `passType` | `String` | Enum: `OUTING`, `LEAVE`, `EMERGENCY` |
| `status` | `String` | Enum: `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `CHECKED_OUT`, `COMPLETED`, `EXPIRED`, `OVERDUE` |
| `destination` | `String` | 3–200 chars, required |
| `reason` | `String` | 5–500 chars, required (hidden from `GUARD` role projection) |
| `plannedOutAt` | `Date` | Required |
| `plannedReturnAt` | `Date` | Required (`> plannedOutAt`) |
| `exitWindowEnd` | `Date` | Computed on approval (`max(plannedOutAt + exitGrace, ...)` capped by `plannedReturnAt`) |
| `overdueAt` | `Date` | Computed (`plannedReturnAt + returnGraceMinutes`) |
| `reviewedBy` | `ObjectId` | Ref `User` (Warden), nullable |
| `reviewedAt` | `Date` | Nullable |
| `reviewNote` | `String` | Mandatory when `REJECTED` |
| `cancelledAt` | `Date` | Nullable |
| `cancellationNote` | `String` | Nullable |
| `qr` | `Object` | `{ exitJti, entryJti, issuedAt, exitConsumedAt, entryConsumedAt, exitIdempotencyKey, entryIdempotencyKey }` (`exitJti`/`entryJti` stored or hashed) |
| `actualOutAt` | `Date` | Set atomically on `EXIT` verification |
| `exitGuardId` | `ObjectId` | Ref `User` (Guard) |
| `exitGate` | `String` | e.g., `"MAIN_GATE"` |
| `exitVerificationMethod` | `String` | `QR_SCAN` \| `MANUAL_FALLBACK` |
| `actualInAt` | `Date` | Set atomically on `ENTRY` verification |
| `entryGuardId` | `ObjectId` | Ref `User` (Guard) |
| `entryGate` | `String` | Gate identifier |
| `entryVerificationMethod` | `String` | `QR_SCAN` \| `MANUAL_FALLBACK` |
| `isLateReturn` | `Boolean` | Default `false` |
| `lateByMinutes` | `Number` | Default `0` |
| `markedOverdueAt` | `Date` | Nullable |
| `createdAt`, `updatedAt` | `Date` | Mongoose timestamps |

**Indexes**:
- `{ passCode: 1 }` (unique)
- `{ studentId: 1, status: 1, createdAt: -1 }` (student active check & history)
- `{ hostelId: 1, status: 1, passType: 1, createdAt: 1 }` (warden priority queue & outside dashboard)
- `{ status: 1, exitWindowEnd: 1 }` (expiry scheduler sweep)
- `{ status: 1, overdueAt: 1 }` (overdue scheduler sweep)
- `{ actualOutAt: -1 }` / `{ actualInAt: -1 }` (guard movement logs)

---

### 3.7 `refreshtokens`, `devicetokens`, `notifications`, `auditlogs`

1. **`refreshtokens`** *(Implemented in Phase 2)*: `_id`, `userId`, `tokenHash` (unique SHA-256), `familyId`, `deviceId`, `expiresAt` (TTL index `{ expiresAt: 1 }, expireAfterSeconds: 0`), `revokedAt`, `revokedReason`, `replacedByTokenHash`. Index `{ userId: 1, familyId: 1, revokedAt: 1 }`.
2. **`devicetokens`** *(Implemented in Phase 3C)*: `_id`, `userId`, `expoPushToken` (unique), `platform` (`"android"`), `deviceName`, `isActive`, `lastSeenAt`. Indexes: `{ expoPushToken: 1 }` (unique), `{ userId: 1, isActive: 1 }`, `{ isActive: 1, lastSeenAt: 1 }`.
3. **`notifications`** *(Implemented in Phase 3C)*: `_id`, `userId`, `type`, `title`, `body`, `data` (`{ passId, passCode, status }`), `dedupKey`, `isRead`, `readAt`, `pushStatus`, `pushAttempts`, `createdAt` (90-day TTL `{ createdAt: 1 }, expireAfterSeconds: 7776000`). Indexes: `{ userId: 1, isRead: 1, createdAt: -1 }`, unique partial `{ userId: 1, dedupKey: 1 }`.
4. **`schedulerlocks`** *(Implemented in Phase 3C)*: `_id`, `lockKey` (unique), `ownerId`, `lockedUntil`, `lastRunAt` — coordinates multi-instance `runGatePassSweep` execution safely.
5. **`auditlogs`** *(Implemented in Phase 2)*: `_id`, `actorId` (nullable for failed logins), `actorRole`, `action` (`AUDIT_ACTIONS`), `entityType`, `entityId`, `hostelId`, `metadata` (safe sanitized JSON; sensitive keys redacted), `ipAddress`, `userAgent`, `createdAt` (append-only; mongoose pre-hooks block `updateOne`/`findOneAndUpdate`/`deleteOne`/`deleteMany`). Indexes: `{ createdAt: -1 }`, `{ hostelId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }`, `{ entityType: 1, entityId: 1 }`. Failed DB audit writes retry synchronously (3x) and spill safely to a JSONL recovery journal (`AUDIT_FALLBACK_LOG_PATH`) replayable via `replayAuditFallbackJournal`.
