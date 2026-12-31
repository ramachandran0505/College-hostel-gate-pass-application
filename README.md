# College Hostel Gate Pass Application (CHGPS)

An Android-first, role-based digital hostel gate pass management system built with **React Native (Expo SDK 58)**, **Node.js (Express 5 + TypeScript)**, and **MongoDB 8 (Mongoose 9)**.

> **Current Phase**: Phase 3 Complete & Verified (3A Admin Backend Prerequisites, 3B Gate Pass Engine & QR Crypto, 3C Realtime Socket.IO, Push & Scheduler).

---

## Monorepo Structure

```text
CHGPS/
├── apps/
│   ├── api/            # Express 5 + TypeScript + Mongoose 9 + OpenAPI 3.1 (/health, /api/docs)
│   └── mobile/         # Expo SDK 58 + Expo Router + TypeScript (Android-first)
├── packages/
│   └── shared/         # Shared Zod schemas, enums, 8-state FSM, error codes, UTC/IST helpers
├── docs/               # Phase 0, 0.1 & Phase 1 architecture, security & QA docs
├── .env.example        # Safe environment template (no real secrets)
├── eslint.config.mjs   # ESLint 9 flat config
└── tsconfig.base.json  # Strict shared TypeScript configuration
```

---

## Workstation Prerequisites

- **Node.js**: `>= 22.13` (verified on `v24.22.1`) and **npm** `11.x`
- **MongoDB**: `v8.x` (`mongod v8.3.7`, `mongosh 2.9.2`)
- **Java JDK**: **JDK 17** (`JAVA_HOME=/Library/Java/JavaVirtualMachines/zulu-17.jdk/Contents/Home`)
- **Android SDK & Emulator**: Android SDK (`adb`, `emulator`) with AVD `iqoo` (`android-37.2`, `hw.gpu.enabled=yes`)
- **Maestro CLI**: `2.14.0` (for Phase 5 E2E tests)

---

## Setup & Configuration

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment templates** (never commit real `.env` files):
   ```bash
   cp apps/api/.env.example apps/api/.env
   cp apps/mobile/.env.example apps/mobile/.env
   ```
3. **Build shared contracts**:
   ```bash
   npm run build --workspace=@chgps/shared
   ```

---

## Build, Test & Verification Commands

| Check                | Command                                                                                                                   |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| Build Shared & API   | `npm run build --workspace=@chgps/shared && npm run build --workspace=@chgps/api`                                         |
| Workspace TypeScript | `npm run typecheck`                                                                                                       |
| ESLint               | `npm run lint`                                                                                                            |
| Prettier Check       | `npm run format:check`                                                                                                    |
| Shared Unit Tests    | `npm run test:shared`                                                                                                     |
| Mobile Unit Tests    | `npm run test:mobile`                                                                                                     |
| API Supertest Suite  | `MONGODB_TEST_URI="mongodb://127.0.0.1:27027/chgps_test?replicaSet=rs_chgps_test" npm run test:api`                       |
| Bootstrap Admin CLI  | `npm run api:bootstrap-admin` (requires `BOOTSTRAP_ADMIN_*` env vars)                                                     |
| Synthetic Dev Seed   | `DEV_SEED_PASSWORD="<min-12-char-pass>" npm run api:seed-dev`                                                             |
| Expo Doctor          | `cd apps/mobile && npx expo-doctor@latest`                                                                                |
| Android Debug APK    | `cd apps/mobile/android && JAVA_HOME=/Library/Java/JavaVirtualMachines/zulu-17.jdk/Contents/Home ./gradlew assembleDebug` |

---

## Running Locally (Phase 4 Mobile App & Backend Engine)

1. **Start MongoDB as a Replica Set (required for fail-closed ACID multi-document transactions), seed synthetic data, and run API**:
   ```bash
   mkdir -p /tmp/chgps_mongo
   mongod --dbpath /tmp/chgps_mongo --port 27017 --bind_ip 127.0.0.1 --replSet rs_chgps_dev
   mongosh --port 27017 --eval "rs.initiate({_id:'rs_chgps_dev',members:[{_id:0,host:'127.0.0.1:27017'}]})"
   MONGODB_URI="mongodb://127.0.0.1:27017/chgps_dev?replicaSet=rs_chgps_dev" DEV_SEED_PASSWORD="SyntheticDevPass2026!" npm run api:seed-dev
   MONGODB_URI="mongodb://127.0.0.1:27017/chgps_dev?replicaSet=rs_chgps_dev" npm run api:dev
   ```
   Verify `GET http://localhost:4000/health` (`200 OK`), Swagger UI at `http://localhost:4000/api/docs/` (OpenAPI `3.1.0`, `0.3.0`), plus Admin, Gate Pass, and Me/Notification routes + Socket.IO realtime events.
2. **Build & Run the Full Android Development App**:
   ```bash
   cd apps/mobile/android && JAVA_HOME=/Library/Java/JavaVirtualMachines/zulu-17.jdk/Contents/Home ./gradlew assembleDebug
   emulator -avd iqoo -no-snapshot-load -no-audio -gpu auto
   adb install -r -d apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
   adb reverse tcp:8081 tcp:8081 && adb reverse tcp:4000 tcp:4000
   npm run mobile:start
   ```

---

## Known Limitations (Phase 4)

- **Physical Camera & Live Remote FCM Push**: Verified on the `iqoo` Android emulator (`android-37.2`); physical rear-camera QR autofocus scanning (`VerifyScan` optical decode) and live Firebase FCM v1 token issuance remain **blocked pending physical Android device attachment and Firebase `google-services.json` / EAS `projectId` provisioning** (mobile app honestly surfaces `fcm_unavailable` while preserving local notification channels & Socket.IO realtime).
- **Institutional Emergency Paper SOP**: Campus-specific offline physical emergency register procedure remains **pending explicit institutional sign-off** (software enforces identical server FSM rules on manual fallback and never fabricates offline Guard approvals).
- **Dependency Audit Note**: `npm audit --omit=dev` continues to report 3 existing moderate transitive `minimatch` advisories inside `@expo/fingerprint` (build-time Expo dep; upstream `--force` downgrades to `expo@52` and is intentionally not applied).
- **Phase 5 Scope**: Automated Maestro YAML regression suites, formal security penetration/fuzz checks, and API/mobile performance benchmarks are scheduled for Phase 5.
