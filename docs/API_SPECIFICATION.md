# API Specification — CHGPS

## 1. Conventions & Standards

- **Base URL**: `/api/v1` (OpenAPI 3.1 / Swagger UI served at `/api/docs`)
- **Content-Type**: `application/json; charset=utf-8`
- **Authentication**: `Authorization: Bearer <accessToken>` (15m JWT)
- **Timestamps**: Stored and transmitted as ISO-8601 UTC strings (`YYYY-MM-DDTHH:mm:ss.sssZ`); mobile client formats for display in **IST (`Asia/Kolkata`, `UTC+05:30`)**.
- **Pagination**: Cursor or page-based `?page=1&limit=20` (max `limit=100`)

### 1.1 Standard Response Envelopes

**Success**:
```json
{
  "success": true,
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 42,
    "requestId": "req_01J..."
  }
}
```

**Error**:
```json
{
  "success": false,
  "error": {
    "code": "PASS_ALREADY_CHECKED_OUT",
    "message": "This gate pass has already been used for exit at 2026-12-29T10:15:00.000Z.",
    "details": []
  },
  "meta": {
    "requestId": "req_01J..."
  }
}
```

---

## 2. REST Endpoints Inventory

### 2.1 Health & Docs *(Implemented)*
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Liveness & MongoDB readiness check |
| `GET` | `/api/v1` | Public | API v1 metadata (`version: 0.3.0`) |
| `GET` | `/api/docs` | Public (dev/staging) | Swagger UI OpenAPI 3.1 interactive documentation (`0.3.0`) |

### 2.2 Authentication (`/api/v1/auth`) — *Implemented in Phase 2*
| Method | Endpoint | Auth | Request Body / Behavior |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | Public (Rate-limited) | `{ identifier, password, deviceId }` → returns `{ user, accessToken, refreshToken }` |
| `POST` | `/auth/refresh` | Public (Token, Rate-limited) | `{ refreshToken, deviceId }` → atomic single-use rotation; detects family reuse |
| `POST` | `/auth/logout` | Authenticated | `{ refreshToken }` → revokes current session |
| `POST` | `/auth/logout-all` | Authenticated | Increments `tokenVersion` + revokes all user token families |
| `POST` | `/auth/change-password` | Authenticated | `{ currentPassword, newPassword }` (+ optional `X-Device-Id`) → updates hash, clears `mustChangePassword`, revokes prior sessions, issues fresh tokens |
| `GET` | `/auth/me` | Authenticated | Returns current user profile + active allocation or assigned hostels |

### 2.2b RBAC & Scope Verification Probes (`/api/v1/rbac`) — *Implemented in Phase 2*
| Method | Endpoint | Auth / Roles | Behavior |
| :--- | :--- | :--- | :--- |
| `GET` | `/rbac/admin-only` | `ADMIN` | Verifies admin role boundary (`403` + `UNAUTHORIZED_SCOPE_ATTEMPT` audit for other roles) |
| `GET` | `/rbac/students/:studentId/scope` | `ADMIN`, `STUDENT` (self) | Enforces ownership (`req.auth.userId === studentId`) and `ObjectId` validation |
| `GET` | `/rbac/hostels/:hostelId/warden-scope` | `ADMIN`, `WARDEN` (assigned) | Verifies active `WardenAssignment` scope (`403` + audit on cross-hostel probe) |
| `POST` | `/rbac/guard/gate-context` | `SECURITY_GUARD` | Enforces campus-wide guard authorization with validated `gateId` (`MAIN_GATE`, etc.) |

### 2.3 Profile & Push Devices (`/api/v1/me`) — *Implemented in Phase 3C*
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `PATCH` | `/me/profile` | All | Update permitted self-fields (e.g., `phone`, `emergencyContactPhone` per policy) |
| `POST` | `/me/devices` | All | Register/refresh Expo Push Token `{ expoPushToken, deviceName }` |
| `DELETE` | `/me/devices/:token` | All | Unregister Expo Push Token on logout |
| `GET` | `/me/notifications` | All | Paginated notification inbox + `unreadCount` |
| `PATCH` | `/me/notifications/:id/read` | All | Mark single notification read |
| `PATCH` | `/me/notifications/read-all` | All | Mark all notifications read |

### 2.4 Admin Infrastructure & User Management (`/api/v1/admin`) — *Implemented in Phase 3A*
*(All endpoints strictly require `ADMIN` role)*

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` / `GET` | `/admin/hostels` | Create / list hostels |
| `PATCH` | `/admin/hostels/:id` | Update hostel details or `isActive` |
| `POST` / `GET` | `/admin/hostels/:hostelId/blocks` | Create / list blocks in a hostel |
| `PATCH` | `/admin/blocks/:id` | Update block |
| `POST` / `GET` | `/admin/blocks/:blockId/rooms` | Create / list rooms in a block |
| `PATCH` | `/admin/rooms/:id` | Update room capacity / active flag |
| `POST` / `GET` | `/admin/users` | Create user / search users by role, status, query |
| `PATCH` | `/admin/users/:id` | Update user details or status (`ACTIVE`/`SUSPENDED`) |
| `POST` | `/admin/allocations` | Allocate student to `{ studentId, hostelId, blockId, roomId }` (atomic occupancy check) |
| `POST` | `/admin/allocations/reassign` | Atomically release old room & allocate new room (blocked if student is `CHECKED_OUT`/`OVERDUE`) |
| `POST` | `/admin/allocations/:id/release` | Release active student allocation & decrement room occupancy |
| `GET` | `/admin/warden-assignments` | List active warden assignments (optional `?hostelId=`) |
| `POST` | `/admin/warden-assignments` | Assign warden `{ wardenId, hostelId, isPrimary }` |
| `DELETE` | `/admin/warden-assignments/:id` | Deactivate warden assignment |
| `GET` / `PUT` | `/admin/rules` | Get or upsert global / per-hostel `GatePassRule` (`?hostelId=...`) |
| `GET` | `/admin/reports/summary` | Aggregated gate pass & overdue analytics (`hostelId`, `from`, `to`) |
| `GET` | `/admin/audit-logs` | Paginated audit trail filtered by `action`, `actorId`, `hostelId`, `from`, `to` |

### 2.5 Gate Passes (`/api/v1/gate-passes`) — *Implemented in Phase 3B*

*(Canonical guard role identifier is `SECURITY_GUARD` across all schemas and RBAC checks; `gateId` is validated via `gateIdSchema` `^[A-Z0-9_]+$`.)*

| Method | Endpoint | Roles | Purpose & Rules |
| :--- | :--- | :--- | :--- |
| `POST` | `/gate-passes` | `STUDENT` | Submit new pass (`OUTING`, `LEAVE`, `EMERGENCY`); runs rule & allocation checks |
| `GET` | `/gate-passes/my` | `STUDENT` | List student's own passes (filter by `status`, paginated) |
| `GET` | `/gate-passes/:id` | `STUDENT` (own), `WARDEN` (assigned hostel), `ADMIN` | Pass details; includes signed `qrPayload` for `STUDENT` when `APPROVED` / `CHECKED_OUT` / `OVERDUE` |
| `POST` | `/gate-passes/:id/cancel` | `STUDENT` (own) | Cancel while `PENDING` or `APPROVED` (before checkout) |
| `GET` | `/gate-passes/warden/queue` | `WARDEN` | Pending queue scoped to warden's `assignedHostelIds` (`EMERGENCY` prioritized) |
| `GET` | `/gate-passes/warden/outside` | `WARDEN`, `ADMIN` | Live list of `CHECKED_OUT` & `OVERDUE` students in scope |
| `POST` | `/gate-passes/:id/approve` | `WARDEN` | Approve `PENDING` pass in assigned hostel; generates `exitJti` & `entryJti` |
| `POST` | `/gate-passes/:id/reject` | `WARDEN` | Reject `PENDING` pass with mandatory `reason` (`min 5 chars`) |
| `POST` | `/gate-passes/:id/extend` | `WARDEN` | Extend `plannedReturnAt` on `APPROVED`/`CHECKED_OUT`/`OVERDUE` pass with reason (audited) |
| `POST` | `/gate-passes/verify-scan` | `SECURITY_GUARD` | Atomic & idempotent QR verification (`EXIT` or `ENTRY`) |
| `GET` | `/gate-passes/guard/lookup` | `SECURITY_GUARD` | Fallback lookup by `institutionalId` (roll no) returning safe profile + active pass only |
| `POST` | `/gate-passes/:id/manual-verify` | `SECURITY_GUARD` | Audited manual `EXIT`/`ENTRY` when student phone unavailable; enforces same FSM preconditions as QR scan; requires `gateId`, `reason` & `idempotencyKey` |
| `GET` | `/gate-passes/guard/movements` | `SECURITY_GUARD` | Recent verified movements & active outside count (privacy-filtered projection) |

---

## 3. Critical Payload Contracts

### 3.1 `POST /api/v1/gate-passes/verify-scan`
**Request**:
```json
{
  "qrToken": "chgps.v1.<base64urlPayload>.<hmacSha256Signature>",
  "scanType": "EXIT",
  "gateId": "MAIN_GATE",
  "idempotencyKey": "550e8400-e29b-41d4-a716-446655440000"
}
```
**Responses**:
- `200 OK`: `{ verified: true, idempotentReplay: false, passCode, newStatus: "CHECKED_OUT", timestamp, student: { fullName, institutionalId, hostelCode, roomNumber, profilePhotoUrl }, isLateReturn: false }`
- `409 Conflict`: `PASS_ALREADY_CHECKED_OUT` | `PASS_ALREADY_COMPLETED` | `INVALID_SCAN_PHASE`
- `410 Gone`: `PASS_EXPIRED`
- `400 / 422`: `INVALID_QR_SIGNATURE` | `MALFORMED_QR_PAYLOAD`

---

## 4. Socket.IO Event Contract *(Implemented in Phase 3C)*

Authenticated via `io(BASE_URL, { auth: { token: accessToken } })` (rejects missing/revoked/`mustChangePassword` tokens; enforces authorized room joins and disconnects sockets on `USER_DEACTIVATED`, `ROLE_CHANGED`, `LOGOUT_ALL`, and `PASSWORD_CHANGED`).

| Event Name | Direction | Target Room(s) | Payload Summary |
| :--- | :--- | :--- | :--- |
| `pass:created` | Server → Client | `hostel:{id}:wardens` | `{ passId, passCode, passType, hostelId, plannedOutAt }` |
| `pass:updated` | Server → Client | `user:{studentId}`, `hostel:{id}:wardens`, `gates:active` | `{ passId, passCode, previousStatus, status, updatedAt }` |
| `pass:overdue` | Server → Client | `user:{studentId}`, `hostel:{id}:wardens`, `gates:active` | `{ passId, passCode, overdueMinutes }` |
| `notification:new` | Server → Client | `user:{userId}` | `{ notificationId, type, title, body, data }` |
| `session:revoked` | Server → Client | `user:{userId}` | `{ reason }` (followed by server socket disconnect) |
| `room:join` / `join` | Client → Server | Validated authorized rooms only | Server verifies scope and emits `room:error` (`FORBIDDEN`) + audit on unauthorized join attempt |
