# Abstract — College Hostel Gate Pass Application (CHGPS)

## Project Metadata

| Field | Details |
| :--- | :--- |
| **Project Title** | College Hostel Gate Pass Application (CHGPS) |
| **Academic Category** | Master of Computer Applications (MCA) — Major Project |
| **Target Platform** | Android Mobile Application (Android-first, API-driven) |
| **Phase** | Phase 0 — Requirement Analysis & System Architecture |
| **Document Version** | 1.0 |

---

## Abstract

Residential college campuses manage hundreds to thousands of hostel students whose daily outings, weekend home leaves, and medical or family emergencies must be authorized, tracked, and audited to ensure student safety and institutional accountability. Traditional campus gate pass workflows rely on paper registers, handwritten slips, phone calls, and manual Excel sheets. These manual mechanisms suffer from severe operational bottlenecks: pass forgery, slow approval turnaround, lack of real-time visibility into who is currently outside the campus, delayed detection of overdue returns, inaccurate exit/entry timestamps, and missing audit trails during emergencies.

The **College Hostel Gate Pass Application (CHGPS)** is a production-grade, Android-first digital hostel gate pass management system engineered using **React Native, Expo (SDK 58), Expo Router, and TypeScript** on the mobile client, backed by a **Node.js, Express.js (v5), TypeScript, and MongoDB (v8) with Mongoose** server architecture. The system enforces strict **Role-Based Access Control (RBAC)** across four operational roles—**Admin**, **Student**, **Warden**, and **Security Guard**—ensuring every user interacts strictly within their institutional and hostel-scoped authority.

CHGPS digitizes the complete gate pass lifecycle from request submission through warden approval, cryptographically signed QR pass issuance, atomic security-gate exit verification, real-time occupancy tracking, and idempotent entry completion. Security is built into the core architecture: passwords are hashed with Argon2id/bcrypt, short-lived JWT access tokens are paired with rotating, family-tracked refresh tokens stored in Android Keystore via `expo-secure-store`, all API payloads are validated with Zod, and QR passes embed signed nonces with server-side atomic state transitions (`findOneAndUpdate`) to prevent replay attacks, duplicate scans, and race conditions at busy hostel gates. Real-time operational updates are delivered over **Socket.IO**, complemented by **Expo Push Notifications** (via FCM v1 in Android development/production builds) for approval decisions, gate scans, and overdue alerts.

The outcome of this project is a verifiable, maintainable, auditable, and scalable campus safety platform suitable for real-world college hostel operations, accompanied by comprehensive academic, technical, security, and quality assurance documentation.

---

## Keywords

Hostel Management, Digital Gate Pass, Role-Based Access Control (RBAC), Cryptographic QR Verification, Atomic State Machine, React Native, Expo, Node.js, MongoDB, Socket.IO, Android Mobile Application.
