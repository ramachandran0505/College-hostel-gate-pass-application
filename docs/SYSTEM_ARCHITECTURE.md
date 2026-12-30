# System Architecture — CHGPS

## 1. Architectural Style & Monorepo Topology

CHGPS adopts a **modular layered client-server architecture** organized inside a single TypeScript monorepo to guarantee shared contracts (`packages/shared`) between the Android client (`apps/mobile`) and the backend server (`apps/api`):

```text
Major-Project/
├── apps/
│   ├── api/                  # Node.js + Express 5 + TypeScript + Mongoose + Socket.IO
│   │   ├── src/
│   │   │   ├── config/       # Env validation (Zod), DB, Logger, Swagger
│   │   │   ├── middleware/   # Auth JWT, RBAC, Hostel Scope, Zod Validate, Rate Limit, Error Handler
│   │   │   ├── modules/      # auth, users, hostels, rules, gate-passes, notifications, audit, reports
│   │   │   ├── jobs/         # Pass expiry & overdue detection scheduler
│   │   │   ├── realtime/     # Socket.IO auth & room broadcaster
│   │   │   └── utils/        # Crypto/QR signer, idempotency, pagination, server clock
│   │   └── tests/            # Jest unit + Supertest integration tests
│   └── mobile/               # React Native + Expo SDK 58 + Expo Router + TypeScript (Android-only)
│       ├── app/              # File-based Expo Router routes grouped by role
│       ├── src/
│       │   ├── api/          # Typed HTTP client, JWT auto-refresh interceptor, Socket.IO hook
│       │   ├── auth/         # AuthContext + expo-secure-store Keystore adapter
│       │   ├── components/   # Theme-aware design system primitives & role cards
│       │   ├── features/     # Student QR cache, Guard CameraView scanner, Warden queue, Admin forms
│       │   └── theme/        # Light/Dark tokens, typography, spacing
│       └── maestro/          # Maestro YAML Android E2E test flows
├── packages/
│   └── shared/               # Shared Zod schemas, TypeScript DTOs, FSM state transitions, error codes
└── docs/                     # Phase 0–6 documentation
```

---

## 2. High-Level System Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Android Mobile App (Expo SDK 58 + Expo Router)"]
        UI["Role-Adaptive UI (Admin / Student / Warden / Guard)"]
        SecStore["expo-secure-store (Android Keystore)"]
        Cam["expo-camera (QR Scanner)"]
        QRCache["Encrypted/Scoped Offline QR Cache"]
        SockClient["Socket.IO Client"]
        PushClient["expo-notifications (FCM v1)"]
    end

    subgraph Backend["CHGPS Backend (Node.js + Express 5 + TypeScript)"]
        Gateway["API Middleware Pipeline (Helmet, CORS, Rate Limit, Zod, JWT, RBAC)"]
        Modules["Domain Services (Auth, Hostel, Rules, GatePass FSM, QR Crypto, Audit)"]
        SockSrv["Socket.IO Server (Role & Hostel Rooms)"]
        Jobs["Background Scheduler (Expiry & Overdue Sweep)"]
        PushSvc["Expo Push Dispatcher"]
    end

    subgraph Data["Persistence & External Services"]
        Mongo[("MongoDB 8.x (Mongoose ODM)")]
        ExpoPush["Expo Push Service / FCM v1"]
    end

    UI -->|"HTTPS REST JSON (/api/v1)"| Gateway
    UI <--> SecStore
    UI --> Cam
    UI <--> QRCache
    SockClient <-->|"WSS / Socket.IO (JWT Auth)"| SockSrv
    ExpoPush -->|"Android Push"| PushClient

    Gateway --> Modules
    Modules -->|"Atomic Ops & Indexed Queries"| Mongo
    Modules --> SockSrv
    Modules --> PushSvc
    PushSvc -->|"HTTPS Batch Push"| ExpoPush
    Jobs -->|"Periodic Sweeps"| Modules
```

---

## 3. Data Flow Diagrams (DFD)

### 3.1 Context Diagram (DFD Level 0)

```mermaid
flowchart LR
    Admin["Admin"]
    Student["Student"]
    Warden["Warden"]
    Guard["Security Guard"]
    FCM["Expo Push / FCM v1"]

    CHGPS(("0. CHGPS System"))

    Admin -->|"Hostels, Blocks, Rooms, Users, Rules"| CHGPS
    CHGPS -->|"Reports, Audit Logs"| Admin

    Student -->|"Pass Requests, Cancellations"| CHGPS
    CHGPS -->|"Pass Status, Signed QR, Alerts"| Student

    Warden -->|"Approve / Reject / Overdue Actions"| CHGPS
    CHGPS -->|"Hostel Request Queue, Outside List, Alerts"| Warden

    Guard -->|"Scanned QR Payload / Fallback Lookup"| CHGPS
    CHGPS -->|"Verification Verdict, Safe Student Profile"| Guard

    CHGPS -->|"Push Payloads"| FCM
    FCM -->|"Device Notifications"| Student
    FCM -->|"Emergency / Overdue Alerts"| Warden
```

### 3.2 DFD Level 1 — Gate Pass Lifecycle & Data Stores

```mermaid
flowchart TB
    Student(["Student"])
    Warden(["Warden"])
    Guard(["Security Guard"])

    P1["1.0 Auth & RBAC"]
    P2["2.0 Pass Request & Rule Check"]
    P3["3.0 Warden Decision & QR Signer"]
    P4["4.0 Atomic Gate Verification"]
    P5["5.0 Expiry & Overdue Scheduler"]
    P6["6.0 Notification & Audit Dispatcher"]

    DS1[("D1: Users & Allocations")]
    DS2[("D2: GatePassRules")]
    DS3[("D3: GatePasses")]
    DS4[("D4: AuditLogs")]
    DS5[("D5: Notifications")]

    Student -->|"Credentials"| P1
    P1 <--> DS1
    Student -->|"Request Data"| P2
    P2 <--> DS1
    P2 <--> DS2
    P2 -->|"Create PENDING"| DS3
    P2 --> P6

    Warden -->|"Approve / Reject"| P3
    P3 <--> DS3
    P3 -->|"Write Signed QR / Status"| DS3
    P3 --> P6

    Guard -->|"QR Token + IdempotencyKey"| P4
    P4 <--> DS3
    P4 -->|"Atomic CHECKED_OUT / COMPLETED"| DS3
    P4 --> P6

    P5 <--> DS3
    P5 -->|"Mark EXPIRED / OVERDUE"| DS3
    P5 --> P6

    P6 --> DS4
    P6 --> DS5
```

---

## 4. Backend Layering & Request Lifecycle

Every HTTP request passes through a deterministic middleware chain:

1. **Ingress & Security Headers**: `helmet()`, strict CORS policy, `express.json({ limit: '100kb' })`, request correlation ID (`X-Request-Id`).
2. **Rate Limiting**: Tiered limiters (`authLimiter`, `scanLimiter`, `apiLimiter`).
3. **Authentication (`requireAuth`)**: Verifies JWT access token signature, expiration, and checks user `status === 'ACTIVE'` and `tokenVersion`.
4. **Input Validation (`validate(zodSchema)`)**: Validates `req.body`, `req.query`, and `req.params` using `packages/shared` Zod schemas; strips unknown fields.
5. **Authorization (`requireRole(...)` + `requireHostelScope(...)`)**: Enforces role permissions and verifies the actor owns the resource or manages the target hostel.
6. **Controller → Service → Model**:
   - Controllers remain thin (HTTP extraction + status code mapping).
   - Services implement business rules, atomic Mongoose operations, Socket.IO emission, push dispatch, and `AuditLog` persistence.
7. **Centralized Error Handler**: Maps `ZodError`, `AppError`, Mongoose validation/duplicate key errors (`11000`), and unexpected errors into a uniform JSON error envelope.

---

## 5. Real-Time & Push Notification Architecture

### 5.1 Socket.IO Room Topology
Upon Socket.IO connection, clients authenticate via JWT in `socket.handshake.auth.token`. The server joins the socket into strictly authorized rooms:
- `user:{userId}` — personal pass updates and notifications for any authenticated user.
- `hostel:{hostelId}:wardens` — joined only by Wardens assigned to `hostelId` (plus Admins if subscribed).
- `gates:active` — joined only by active Security Guards and Admins for real-time movement feed updates.

### 5.2 Dual-Channel Delivery Strategy
- **Foreground / Connected**: Socket.IO delivers instant UI state updates (`pass:created`, `pass:approved`, `pass:rejected`, `pass:checked_out`, `pass:completed`, `pass:overdue`).
- **Background / Killed App**: Backend dispatches Expo Push Notifications (via `expo-server-sdk`) using registered Android FCM v1 Expo Push Tokens stored per device, with invalid tokens (`DeviceNotRegistered`) automatically pruned.

---

## 6. Background Scheduler Design

A resilient in-process interval worker (with distributed-lock readiness via MongoDB lease document for multi-instance scaling) runs every **60 seconds**:
1. **Expiration Sweep**: Finds `status: 'APPROVED'` where `exitWindowEnd < now`, atomically updates to `EXPIRED`, emits socket/notification events, and logs `PASS_EXPIRED`.
2. **Overdue Sweep**: Finds `status: 'CHECKED_OUT'` where `overdueAt < now` (`plannedReturnAt + gracePeriodMinutes`), atomically updates to `OVERDUE`, notifies student + assigned warden(s), and logs `PASS_MARKED_OVERDUE`.
3. **Lazy Enforcement**: In addition to the 60-second sweep, `verify-scan` and pass retrieval evaluate `now > exitWindowEnd` / `now > overdueAt` synchronously so a 59-second scheduler lag never allows a stale pass to check out!
