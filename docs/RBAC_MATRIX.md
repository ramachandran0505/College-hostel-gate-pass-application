# Role-Based Access Control (RBAC) Matrix — CHGPS

## 1. Security Enforcement Principle

Authorization in CHGPS is **deny-by-default** and enforced strictly **server-side** using two layered checks:
1. **Role Check (`requireRole`)**: Verifies `req.user.role` is permitted for the endpoint.
2. **Scope / Ownership Check (`requireScope`)**:
   - `STUDENT`: Resource `studentId === req.user.id`.
   - `WARDEN`: Resource `hostelId` is in `req.user.assignedHostelIds` (queried live or validated against active `WardenAssignment`).
   - `GUARD`: Restricted to gate verification endpoints and **privacy-masked field projections** (cannot view `reason` or student medical notes, cannot approve/reject/cancel passes, cannot edit rules).
   - `ADMIN`: Campus-wide operational management; **cannot forge student pass requests or act as a guard/warden bypass** unless using explicitly audited admin actions.

---

## 2. Role Permission Matrix

Legend: **Y** = Permitted, **S** = Scoped (Own / Assigned Hostel), **M** = Masked Projection Only, **—** = Denied (`403 Forbidden`)

| Capability / Resource Action | Admin | Student | Warden | Security Guard |
| :--- | :---: | :---: | :---: | :---: |
| **Authentication & Self** | | | | |
| Login / Refresh / Logout / Logout-All | Y | Y | Y | Y |
| View own profile & allocation/assignments | Y | Y | Y | Y |
| Update permitted self-contact fields | Y | Y | Y | Y |
| View & manage own notifications | Y | Y | Y | Y |
| **Hostel Infrastructure & Rules** | | | | |
| Create / Update / Deactivate Hostels, Blocks, Rooms | Y | — | — | — |
| View Hostels & Blocks list | Y | — | S (Assigned) | Y (Read-only gate context) |
| Manage Users (Create / Suspend / Update role) | Y | — | — | — |
| Allocate / Release Student Room | Y | — | — | — |
| Assign / Unassign Warden to Hostel | Y | — | — | — |
| Configure Gate Pass Rules & Blackout Dates | Y | — | — | — |
| View Applicable Gate Pass Rules | Y | Y (Read-only) | S (Read-only) | — |
| **Gate Pass Lifecycle** | | | | |
| Submit Outing / Leave / Emergency Request | — | S (Own) | — | — |
| View Own Pass History & Status | — | S (Own) | — | — |
| View Approved Signed QR Code | — | S (Own) | — | — |
| Cancel `PENDING` or `APPROVED` Pass (before exit) | — | S (Own) | — | — |
| View Warden Approval Queue | Y (Read-only) | — | S (Assigned Hostel) | — |
| Approve `PENDING` Pass | — | — | S (Assigned Hostel) | — |
| Reject `PENDING` Pass (with reason) | — | — | S (Assigned Hostel) | — |
| Extend Return Time (`APPROVED`/`CHECKED_OUT`/`OVERDUE`) | — | — | S (Assigned Hostel) | — |
| Monitor Currently Outside & Overdue Students | Y | — | S (Assigned Hostel) | M (Expected/Active count) |
| Verify QR Exit / Entry Scan (`verify-scan`) | — | — | — | Y |
| Manual Fallback Lookup & Verify (`manual-verify`) | — | — | — | Y (Audited) |
| View Authorized Gate Movement Records | Y | — | S (Assigned Hostel) | M (No private `reason`) |
| **Governance & Audit** | | | | |
| View Aggregated Reports & Analytics | Y | — | S (Assigned Hostel) | — |
| View Immutable Audit Logs | Y | — | — | — |

---

## 3. Data Privacy & Field-Level Projection Rules

| Field Group | Admin | Student (Own) | Warden (Assigned) | Guard |
| :--- | :---: | :---: | :---: | :---: |
| Identity (`fullName`, `institutionalId`, `profilePhotoUrl`) | Visible | Visible | Visible | Visible |
| Hostel Location (`hostel`, `block`, `roomNumber`) | Visible | Visible | Visible | Visible |
| Pass Schedule (`passType`, `status`, `plannedOutAt`, `plannedReturnAt`, `actualOutAt`, `actualInAt`) | Visible | Visible | Visible | Visible |
| Leave `destination` & personal `reason` | Visible | Visible | Visible | **Hidden / Redacted** |
| Emergency Contact (`emergencyContactPhone`) | Visible | Visible | Visible | **Visible only if `OVERDUE` or `EMERGENCY`** |
| Internal Auth/Crypto (`passwordHash`, `qr.exitJti`, `qr.entryJti`) | **Never Returned** | Only signed `qrToken` string | **Never Returned** | **Never Returned** |

---

## 4. Authorization Edge Cases Enforced Server-Side

1. **Cross-Hostel Warden Access**: If Warden A manages `Hostel-1` and requests `POST /gate-passes/{idFromHostel2}/approve`, the server returns `403 FORBIDDEN_HOSTEL_SCOPE` and writes an `UNAUTHORIZED_SCOPE_ATTEMPT` audit record.
2. **Self-Approval Prevention**: Even if a user account were misconfigured, a student's `studentId` can never match `reviewedBy` or `exitGuardId`/`entryGuardId` (`403 SELF_ACTION_FORBIDDEN`).
3. **Unallocated Student**: A student without an active `StudentAllocation` cannot submit a pass (`422 NO_ACTIVE_ALLOCATION`).
4. **Mid-Session Suspension**: If an Admin sets a user's `status` to `SUSPENDED`, `requireAuth` checks user status (cached briefly or queried) and immediately blocks subsequent API calls and Socket.IO actions.
