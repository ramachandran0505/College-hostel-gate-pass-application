# Existing and Proposed System — CHGPS

## 1. Existing System Analysis

### 1.1 Overview of Traditional Hostel Gate Pass Operations
In a typical college hostel today, student exit and entry permissions are managed through a combination of physical registers, pre-printed paper gate pass slips, and informal phone or messaging approvals:

1. **Application**: A student visits the hostel warden's office in person during fixed hours and fills out a paper slip or register entry stating destination, reason, departure time, and expected return time.
2. **Approval**: The warden manually checks whether the student is eligible (e.g., no curfew violation or blackout period), signs the slip, and retains a carbon copy or register stub.
3. **Exit Verification**: At the main gate, the student shows the signed paper slip to the security guard, who copies the student's name, room number, and time into a bound logbook.
4. **Return Verification**: Upon return, the student signs back into the same or a separate return register.
5. **Monitoring & Auditing**: At curfew time, wardens or hostel clerks physically flip through pages to identify students who have not returned.

### 1.2 Limitations of the Existing System

| Limitation Area | Operational Impact | Risk Level |
| :--- | :--- | :--- |
| **Pass Forgery & Tampering** | Handwritten signatures and paper slips can be forged, photocopied, or altered after signing (e.g., changing return date/time). | Critical |
| **No Real-Time Headcount** | Wardens cannot view an instant, accurate list of students currently outside campus during curfew checks or campus emergencies. | High |
| **Delayed Overdue Detection** | Late returns are discovered hours later (or the next day) only during manual register reconciliation. | High |
| **Approval Bottlenecks** | Students must wait physically outside the warden's office; emergency requests after hours require phone calls with no written proof. | High |
| **Inaccurate Timestamps** | Students or guards can write approximate or backdated exit/return times in paper registers. | Medium |
| **Zero Audit Trail** | Registers can be lost, damaged, or torn; impossible to reliably query historical movements by student, hostel, or date range. | High |
| **Poor Data Privacy** | Open paper registers at the gate expose student names, phone numbers, destinations, and personal leave reasons to anyone standing nearby. | Medium |

---

## 2. Proposed System (CHGPS)

### 2.1 System Concept
The **College Hostel Gate Pass Application (CHGPS)** replaces paper workflows with an integrated, Android-first mobile platform backed by a centralized TypeScript/Express API and MongoDB database. Every action—submission, approval, cancellation, QR generation, exit scan, return scan, and overdue escalation—is authenticated, authorized by role and hostel scope, validated on the server, and permanently logged.

### 2.2 Key Architectural Improvements

1. **Deterministic 8-State Lifecycle**: Passes follow strict server-enforced state transitions (`PENDING` → `APPROVED` → `CHECKED_OUT` → `COMPLETED`, plus `REJECTED`, `CANCELLED`, `EXPIRED`, `OVERDUE`). Invalid transitions (e.g., checking out an expired or already checked-out pass) are atomically rejected.
2. **Cryptographic QR Passes**: Upon approval, the backend issues a signed, time-bounded QR payload containing a pass identifier, cryptographic nonce (`jti`), and HMAC/signature. Screenshots or copied QR codes cannot be used twice or used after expiration.
3. **Atomic Gate Operations**: Exit and entry scans execute conditional `findOneAndUpdate` operations in MongoDB with idempotency keys, guaranteeing that concurrent scans at two guard phones or flaky retries never double-consume or corrupt a pass.
4. **Hostel-Scoped RBAC & Privacy**: Wardens only see students in hostels assigned to them; Guards see only identity verification fields (name, photo, roll number, hostel/room, valid window) and never private leave reasons.
5. **Real-Time Telemetry & Push Alerts**: Socket.IO updates warden and guard dashboards live when passes change state, while Expo Push Notifications alert students on approval/rejection and notify wardens on overdue or emergency events.
6. **Offline-Aware Student QR & Guard Resilience**: Students can present an already-fetched approved QR pass even with weak gate Wi-Fi, while guards get clear network status feedback and an audited fallback verification flow if a student's phone battery dies.

---

## 3. Comparative Analysis: Existing vs. Proposed System

| Dimension | Existing Manual System | Proposed Digital System (CHGPS) |
| :--- | :--- | :--- |
| **Request Submission** | In-person paper form during office hours | 24/7 digital submission via Android app (Outing, Leave, Emergency) |
| **Rule Enforcement** | Manual memory by warden | Automated rule engine (curfew, blackout dates, max active passes, duration caps) |
| **Approval Turnaround** | Minutes to hours of physical waiting | Real-time push notification to warden; one-tap approve/reject with reason |
| **Gate Verification** | Visual check of handwritten slip + manual register entry | Camera scan of cryptographically signed QR + server-verified atomic timestamp |
| **Duplicate / Replay Prevention** | None (slips can be reused or photocopied) | Single-use phase nonces + atomic DB transitions + `409 Conflict` duplicate detection |
| **Outside Student Tracking** | Manual page-by-page register count | Live real-time `CHECKED_OUT` and `OVERDUE` dashboard per hostel |
| **Overdue Detection** | Discovered manually after curfew | Automated scheduler marks `OVERDUE` and triggers push/Socket.IO alerts |
| **Privacy Protection** | Personal reasons visible in open gate logbook | Field-level API projection; Guards see verification fields only |
| **Audit & Compliance** | Physical books (easily damaged/altered) | Immutable `AuditLog` collection with actor, role, IP/device, timestamp, and diff |
| **Reporting & Search** | Manual compilation in spreadsheets | Indexed MongoDB queries by hostel, date range, status, and student |

---

## 4. High-Level Process Comparison Diagram

```mermaid
flowchart LR
    subgraph Existing["Existing Manual Workflow"]
        E1["Student fills paper slip"] --> E2["Waits for Warden signature"]
        E2 --> E3["Shows paper slip at Gate"]
        E3 --> E4["Guard writes in logbook"]
        E4 --> E5["Manual curfew reconciliation"]
    end

    subgraph Proposed["Proposed CHGPS Workflow"]
        P1["Student submits request in App"] --> P2["Server validates rules & notifies Warden"]
        P2 --> P3["Warden approves; signed QR issued"]
        P3 --> P4["Guard scans QR; atomic CHECKED_OUT"]
        P4 --> P5["Live occupancy & auto OVERDUE alerts"]
        P5 --> P6["Guard scans return QR; COMPLETED + AuditLog"]
    end
```
