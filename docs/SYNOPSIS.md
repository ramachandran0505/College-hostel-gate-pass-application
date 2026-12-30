# Project Synopsis — College Hostel Gate Pass Application (CHGPS)

## 1. Title of the Project

**College Hostel Gate Pass Application (CHGPS)** — A Secure, Real-Time, Role-Based Android Gate Pass and Student Movement Management System.

## 2. Problem Statement

College hostels are responsible for the safety, discipline, and attendance accountability of resident students. In most institutions, the gate pass process remains manual or semi-digital (paper slips, physical logbooks, or ad-hoc messaging apps). This creates major institutional risks:

1. **Forged or Altered Paper Passes**: Handwritten signatures and physical slips are easily duplicated or altered.
2. **Zero Real-Time Visibility**: Wardens cannot instantly determine how many or which students are currently outside the hostel, or who has crossed their permitted return time.
3. **Slow Approval & Gate Congestion**: Students wait in queues for physical signatures and manual register entries during peak outing hours and holidays.
4. **Lack of Auditability & Accountability**: Manual logs have illegible handwriting, missing timestamps, and no immutable record of who approved a pass or which guard verified an exit/entry.
5. **Emergency Bottlenecks**: Urgent medical or family departures cannot be fast-tracked or tracked reliably without structured escalation.

## 3. Objectives

The primary objective of CHGPS is to design, build, test, and document a reliable, secure, Android-first digital gate pass platform that achieves:

- **End-to-End Digital Workflow**: Replace paper registers with an 8-state deterministic gate pass lifecycle (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `CHECKED_OUT`, `COMPLETED`, `EXPIRED`, `OVERDUE`).
- **Cryptographic Gate Verification**: Issue signed, expiring, replay-resistant QR passes verified atomically at the hostel gate by Security Guards.
- **Strict Role & Hostel Isolation**: Enforce server-side RBAC and hostel-level scoping across Admins, Students, Wardens, and Security Guards.
- **Real-Time Awareness & Alerts**: Deliver instant status updates via Socket.IO and push notifications via Expo Push Notifications for approvals, checkouts, returns, and overdue breaches.
- **Operational Resilience**: Handle concurrent gate scans, duplicate requests, late returns, network drops, and emergency overrides gracefully with full audit trails.

## 4. Scope of the Project

### In Scope
- Android mobile application (single unified Expo app with role-adaptive navigation for Admin, Student, Warden, and Security Guard).
- RESTful + WebSocket backend API in Node.js + Express + TypeScript with OpenAPI/Swagger documentation.
- MongoDB persistence with Mongoose ODM, compound indexes, atomic conditional updates, and immutable audit logs.
- Configurable hostel rules (curfew windows, max outing duration, blackout dates, concurrent pass limits, late-return grace periods).
- Automated testing pyramid: Jest unit tests, Supertest API/integration tests, and Maestro Android E2E UI flows.

### Explicitly Out of Scope
- Separate web admin portal or desktop client.
- iOS-specific native code, Apple Push Notification service (APNs) setup, or App Store deployment.
- Biometric hardware turnstile/RFID gate integration (system uses mobile camera QR scanning).
- Fee/mess billing or academic attendance modules unrelated to hostel gate passes.

## 5. Proposed System Overview

CHGPS operates as a client-server mobile system:

- **Mobile Client (Android)**: Built with React Native, Expo SDK 58, Expo Router, and TypeScript. Authenticates users, stores refresh tokens in Android Keystore (`expo-secure-store`), renders role-specific dashboards, displays signed QR passes (cached securely for offline presentation at the gate), scans QR passes using `expo-camera`, and receives real-time Socket.IO events and push notifications.
- **Backend Server**: Built with Node.js, Express 5, and TypeScript. Validates all incoming requests with Zod schemas, enforces JWT authentication and RBAC middleware, manages gate pass state transitions via atomic MongoDB operations, runs scheduled jobs for pass expiration and overdue detection, and writes tamper-evident audit logs.
- **Database**: MongoDB 8 with Mongoose schemas for Users, Hostels, Blocks, Rooms, StudentAllocations, WardenAssignments, GatePassRules, GatePasses, RefreshTokens, Notifications, and AuditLogs.

## 6. Technology Stack Summary

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Mobile App** | React Native, Expo SDK 58, Expo Router, TypeScript | Android-first cross-role mobile client |
| **Mobile Storage & Hardware** | `expo-secure-store`, `expo-camera`, `expo-notifications` | Keystore token storage, QR scan, FCM v1 push |
| **Backend Runtime & API** | Node.js v24, Express.js v5, TypeScript | REST API, middleware pipeline, async error handling |
| **Validation & Docs** | Zod, Swagger / OpenAPI 3.1 | Schema validation and interactive API docs |
| **Database & ODM** | MongoDB v8, Mongoose | Document persistence, indexing, atomic transitions |
| **Real-Time** | Socket.IO | Live status updates and warden/guard dashboards |
| **Authentication & Security** | JWT (Access + Rotating Refresh), Argon2id/bcrypt, Helmet, Rate Limiter | Stateless auth, revocation, brute-force defense |
| **Testing & QA** | Jest, Supertest, Maestro | Unit, API integration, and Android E2E testing |

## 7. Hardware & Software Requirements

### Development & Server Environment
- **Workstation OS**: macOS / Linux / Windows (development verified on macOS arm64).
- **Runtime**: Node.js >= 22.13.x (verified locally: v24.22.1), npm >= 10.
- **Database**: MongoDB Community Server 8.x (verified locally: v8.3.7) or MongoDB Atlas.
- **Android Build & Test**: Android SDK (API 34/37), ADB, JDK 17 or 21 (required for Gradle & Maestro), Android Emulator or physical Android device (Android 8.0 / API 26+).

### End-User Minimum Requirements
- **Device**: Android Smartphone (Android 8.0 Oreo / API 26 or higher), minimum 2 GB RAM, rear autofocus camera (mandatory for Security Guard role), internet connectivity (4G/Wi-Fi).

## 8. Expected Outcomes & Deliverables

1. Complete Phase 0 academic, architectural, security, UI/UX, and project management documentation (`docs/`).
2. Modular TypeScript monorepo (`apps/mobile`, `apps/api`, `packages/shared`) with clean separation of concerns.
3. Fully verified REST API with Swagger/OpenAPI specification and automated Jest + Supertest coverage.
4. Accessible, theme-aware (Light/Dark) Android application verified via Maestro E2E flows.
5. Comprehensive security audit report, test execution evidence, and deployment readiness guide.
