# Software Requirements Specification (SRS) — CHGPS

*(Aligned with IEEE Std 830 / ISO/IEC/IEEE 29148 Structure)*

## 1. Introduction

### 1.1 Purpose
This Software Requirements Specification (SRS) defines the complete functional, non-functional, interface, and constraint requirements for the **College Hostel Gate Pass Application (CHGPS)**. It serves as the authoritative contract for system design, backend and Android client implementation, security auditing, and acceptance testing.

### 1.2 Scope
CHGPS is an Android-first digital hostel gate pass management system supporting four distinct roles (**Admin**, **Student**, **Warden**, **Security Guard**). It automates hostel infrastructure management, rule-governed pass requests, warden approvals, cryptographic QR issuance, atomic exit/entry verification, overdue detection, real-time dashboards, push notifications, and immutable audit logging.

### 1.3 Definitions, Acronyms, and Abbreviations

| Term | Definition |
| :--- | :--- |
| **CHGPS** | College Hostel Gate Pass Application |
| **RBAC** | Role-Based Access Control |
| **JWT** | JSON Web Token (Access Token + Rotating Refresh Token) |
| **QR** | Quick Response 2D matrix barcode carrying signed pass verification payload |
| **JTI** | JWT ID / unique cryptographic nonce bound to a pass QR phase |
| **FCM** | Firebase Cloud Messaging (used via Expo Push Notifications on Android) |
| **Outing Pass** | Short-duration local pass (typically same-day return before curfew) |
| **Leave Pass** | Multi-day or overnight pass (e.g., weekend home visit) |
| **Emergency Pass** | High-priority pass for urgent medical/family situations with fast-track alerts |

### 1.4 References
- `docs/REQUIREMENTS.md` — Granular traced requirements catalog (`FR-*`, `NFR-*`).
- `docs/SYSTEM_ARCHITECTURE.md` — Component topology and DFDs.
- `docs/GATE_PASS_WORKFLOW.md` — 8-state FSM, transition guards, and sequence flows.
- `docs/RBAC_MATRIX.md` — Role & hostel-scoped permission matrix.
- `docs/API_SPECIFICATION.md` — REST & Socket.IO contracts.

---

## 2. Overall Description

### 2.1 Product Perspective
CHGPS is a greenfield, standalone client-server mobile platform designed for residential colleges. It consists of:
1. **CHGPS Android Application**: Unified React Native + Expo Router mobile app adapting its navigation and features dynamically to the authenticated user's role.
2. **CHGPS Backend Service**: Stateless Node.js + Express 5 REST API paired with a stateful Socket.IO gateway and scheduled background workers.
3. **CHGPS Database**: MongoDB 8 document store managed via Mongoose.

### 2.2 User Characteristics & Use-Case Diagram

```mermaid
flowchart LR
    Admin(["Admin"])
    Student(["Student"])
    Warden(["Warden"])
    Guard(["Security Guard"])

    subgraph CHGPS["CHGPS System Boundary"]
        UC1["Manage Hostels, Blocks, Rooms"]
        UC2["Manage Users, Allocations & Warden Assignments"]
        UC3["Configure Gate Pass Rules"]
        UC4["Monitor Reports & Audit Logs"]

        UC5["Submit Outing / Leave / Emergency Pass"]
        UC6["View Pass Status & History"]
        UC7["Display Signed Digital QR Pass"]
        UC8["Cancel Pending / Unused Approved Pass"]

        UC9["Review Hostel-Scoped Requests"]
        UC10["Approve / Reject with Reason"]
        UC11["Monitor Outside & Overdue Students"]

        UC12["Scan & Verify QR Pass at Gate"]
        UC13["Record Atomic Exit / Return Timestamp"]
        UC14["Detect Expired / Duplicate / Invalid Passes"]
        UC15["View Authorized Movement Records"]
    end

    Admin --> UC1
    Admin --> UC2
    Admin --> UC3
    Admin --> UC4

    Student --> UC5
    Student --> UC6
    Student --> UC7
    Student --> UC8

    Warden --> UC9
    Warden --> UC10
    Warden --> UC11

    Guard --> UC12
    Guard --> UC13
    Guard --> UC14
    Guard --> UC15
```

### 2.3 Operating Environment
- **Mobile Client**: Android 8.0 (API 26) through Android 16+, targeting Expo SDK 58 (`compileSdkVersion 37`, `targetSdkVersion 36`, `minSdkVersion 24`, AGP 9.2.x, JDK 17). Development/testing uses Android Emulator (`blink_pixel` / `iqoo`) and physical Android hardware with Google Play Services (for FCM push).
- **Backend Server**: Node.js >= 22.13.x (verified `v24.22.1`), Express.js v5 (strict route syntax, native async error forwarding), Mongoose `^9.0.0` (async `pre` hooks without `next()`).
- **Database**: MongoDB 8.x.

### 2.4 Design and Implementation Constraints
1. **Android-First Only**: No standalone web portal and no iOS-specific build targets, entitlements, or platform code.
2. **Expo Development Build Required**: Remote push notifications via `expo-notifications` on Android are unsupported in Expo Go (since SDK 53+); custom Android Development Builds (`npx expo run:android` / EAS) are mandatory.
3. **Server Authority**: All timestamps (`actualOutAt`, `actualInAt`, expiration, overdue checks), rule validations, and state transitions MUST be computed and enforced on the server, never trusted from the client clock.
4. **Atomic Concurrency**: Gate scan transitions must be atomic and idempotent to handle concurrent scans and network retries safely.

### 2.5 Assumptions and Dependencies
- Each student is allocated to at most one active hostel/block/room at a time before submitting gate pass requests.
- Security Guards have reliable mobile data or campus Wi-Fi at the hostel gate for live QR verification.
- Campus administrators seed initial Admin credentials securely via environment/bootstrap CLI (never hardcoded in source).

---

## 3. Specific Requirements Summary

### 3.1 External Interface Requirements
- **User Interfaces**: Role-adaptive Android UI supporting Light/Dark themes, WCAG AA contrast, Safe Area insets, accessible touch targets (`>= 48dp`), and explicit Loading, Empty, Error, and Offline states (details in `docs/UI_UX_PLAN.md`).
- **Hardware Interfaces**: Rear camera via `expo-camera` (`CameraView` with `barcodeScannerSettings: { barcodeTypes: ["qr"] }`) for QR scanning; Android Keystore via `expo-secure-store` for refresh token protection.
- **Software Interfaces**: REST JSON over HTTPS (`/api/v1/*`), Socket.IO WebSocket events, Expo Push API / FCM v1, Swagger/OpenAPI 3.1 docs at `/api/docs`.
- **Communications Interfaces**: TLS 1.2+ in production; JWT Bearer authentication on REST and Socket.IO handshake.

### 3.2 Functional Requirements Overview
Detailed traceable requirements are cataloged in `docs/REQUIREMENTS.md` across 6 domains:
1. Authentication & Session Security (`FR-AUTH-01` to `FR-AUTH-07`)
2. Admin Operations (`FR-ADMIN-01` to `FR-ADMIN-08`)
3. Student Operations (`FR-STU-01` to `FR-STU-07`)
4. Warden Operations (`FR-WRD-01` to `FR-WRD-06`)
5. Security Guard Operations (`FR-GRD-01` to `FR-GRD-06`)
6. System Automation, Notifications & Audit (`FR-SYS-01` to `FR-SYS-06`)

### 3.3 Non-Functional Requirements Overview
Detailed measurable targets are cataloged in `docs/REQUIREMENTS.md` across:
- **Security** (`NFR-SEC-*`): Argon2id/bcrypt password hashing, token rotation & reuse detection, HMAC/signed QR nonces, rate limiting, audit trails.
- **Performance** (`NFR-PERF-*`): P95 QR verification API `< 300 ms`, standard CRUD `< 250 ms`, real-time socket propagation `< 2 s`.
- **Reliability & Integrity** (`NFR-REL-*`): Zero duplicate checkouts under concurrent scans, atomic DB updates, deterministic error envelopes.
- **Usability & Accessibility** (`NFR-USA-*`): Android Material ergonomics, 48dp minimum touch targets, Light/Dark themes, screen-reader labels.
- **Maintainability & Testability** (`NFR-MAINT-*`): Strict TypeScript, shared Zod schemas, Jest/Supertest/Maestro automated tests.
