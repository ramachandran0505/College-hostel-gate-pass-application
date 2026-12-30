# Feasibility Study — College Hostel Gate Pass Application (CHGPS)

## 1. Purpose

This feasibility study evaluates the **College Hostel Gate Pass Application (CHGPS)** across five institutional and engineering dimensions—Technical, Operational, Economic, Legal/Compliance, and Schedule feasibility—prior to committing to implementation in Phase 1.

---

## 2. Technical Feasibility

### 2.1 Technology Maturity & Compatibility
All core components selected for CHGPS are mature, open-source, TypeScript-capable technologies verified against current documentation:

- **Mobile Client**: React Native + Expo SDK 58 + Expo Router provide a unified Android-first codebase with native camera QR scanning (`expo-camera`), hardware-backed token storage (`expo-secure-store`), and FCM v1 notifications (`expo-notifications` via Expo Development Build).
- **Backend & Database**: Node.js (v24.22.1 installed locally), Express.js v5, TypeScript, Zod, Socket.IO, and MongoDB v8 (v8.3.7 installed locally) with Mongoose `^8.7.0` / `^9.0.0` provide strong typing, native async error handling, and atomic document updates.
- **Concurrency & Reliability**: MongoDB's single-document write atomicity (`findOneAndUpdate`) prevents duplicate exit/entry race conditions without requiring a multi-node replica set during local development, while remaining replica-set ready for production.

### 2.2 Local Environment Readiness (Verified)
- **Available**: Node.js `v24.22.1`, npm `11.19.1`, Git `2.54.0`, MongoDB `v8.3.7`, `mongosh` `2.9.2`, Android SDK (`adb`, `emulator`, `cmdline-tools`, `build-tools`), Watchman, EAS CLI `23.0.0`.
- **Gaps Identified**: `JAVA_HOME` is not yet exported in the shell (though Azul Zulu JDK `17.0.20.1` and Oracle JDK `26.0.2` are already installed, and AVDs `blink_pixel` & `iqoo` already exist), and **Maestro CLI** is not yet installed. Exporting `JAVA_HOME` to Zulu 17 and installing Maestro CLI are straightforward prerequisites before Phase 1 Android native builds (`npx expo run:android`) and Phase 5 Maestro E2E execution.

**Verdict**: **Technically Feasible** — stack is proven, compatible, and present locally; only `JAVA_HOME` configuration and Maestro CLI installation remain.

---

## 3. Operational Feasibility

### 3.1 Stakeholder Fit
- **Students**: Already own Android smartphones and are accustomed to QR-based workflows (UPI payments, metro/event tickets). Self-service pass submission eliminates waiting at warden offices.
- **Wardens**: Benefit from mobile push notifications, rule-filtered queues, and instant visibility into students currently outside their assigned hostels.
- **Security Guards**: Operate a dedicated, high-contrast, low-friction QR scanner screen with clear green/red audio-visual feedback, minimizing training overhead.
- **Administrators**: Gain centralized hostel/block/room/allocation configuration, rule tuning, and searchable audit logs.

### 3.2 Edge-Case Resilience
Real-world hostel constraints are explicitly engineered into the design:
- **Student Offline at Gate**: Approved QR tokens are cached securely on the student's device for offline display.
- **Student Phone Battery Dead**: Security Guard can execute an audited manual lookup & entry/exit verification workflow using Student Roll Number + profile photo match.
- **Guard Network Outage**: Guard UI clearly indicates connectivity state and blocks unverified offline checkouts to prevent pass-sharing/double-exit fraud, while providing an audited emergency escalation flow.

**Verdict**: **Operationally Feasible** — aligns with actual campus gate workflows and addresses real-world physical edge cases.

---

## 4. Economic Feasibility

### 4.1 Cost Breakdown (Academic / Campus Pilot Scale)

| Cost Item | Development / Academic Pilot | Production Campus Deployment (Est.) |
| :--- | :--- | :--- |
| **Software Licenses & Frameworks** | \$0 (Open Source: Expo, React Native, Express, MongoDB Community, Jest, Maestro) | \$0 (MIT / Apache-2.0 / SSPL self-hosted) |
| **Development Tooling** | \$0 (VS Code, Android Studio Emulator, local MongoDB) | \$0 |
| **Push Notifications** | \$0 (Expo Push Service + Firebase Cloud Messaging free tier) | \$0 (FCM is free) |
| **Backend Hosting** | \$0 (Localhost / Free academic cloud tier) | Low (single campus VM or managed PaaS + MongoDB Atlas) |
| **Paper, Printing & Register Savings** | Eliminates recurring paper slip printing and physical register costs | Net positive ROI within one semester |

**Verdict**: **Economically Feasible** — zero licensing cost using open-source stack; eliminates ongoing stationery and manual reconciliation overhead.

---

## 5. Legal, Privacy & Security Feasibility

- **Data Minimization**: CHGPS collects only essential hostel operational data (name, roll number, college email, phone, hostel/room, emergency contact, pass timestamps) and avoids storing financial or unrelated biometric data.
- **Role-Based Data Isolation**: Security Guards cannot access personal leave reasons or medical notes; Wardens are restricted strictly to assigned hostels.
- **Consent & Auditability**: Push notifications and camera permissions use explicit Android runtime permission prompts; all sensitive state changes create immutable audit records.
- **Credential Hygiene**: Zero hardcoded secrets; environment variables and Android Keystore (`expo-secure-store`) protect tokens.

**Verdict**: **Legally & Security Feasible** — designed with privacy-by-default and least-privilege principles.

---

## 6. Schedule Feasibility

The project is structured into **7 sequential, gated phases** (Phase 0 through Phase 6) in `DEVELOPMENT_ROADMAP.md`, where each phase has verifiable exit criteria:
- **Phase 0**: Requirements & Architecture (Current Phase)
- **Phase 1**: Monorepo Foundation, Tooling & Environment Setup
- **Phase 2**: Backend Core (Auth, RBAC, Hostel/Admin Domain, Audit Trail)
- **Phase 3**: Gate Pass Engine (Workflow, QR Security, Socket.IO, Push, Scheduler)
- **Phase 4**: Android Mobile Application (All 4 Role Experiences, Offline & Theme Support)
- **Phase 5**: Comprehensive QA (Jest, Supertest, Maestro E2E, Security Audit, Performance)
- **Phase 6**: Hardening, Release Readiness & Academic Handover

**Verdict**: **Schedule Feasible** — phased incremental delivery ensures a working, tested vertical slice early and prevents late-stage integration surprises.

---

## 7. Overall Feasibility Conclusion

CHGPS is **feasible across all five dimensions** and is recommended to proceed to Phase 1 upon formal approval of Phase 0 architecture, requirements, and UI/UX recommendations.
