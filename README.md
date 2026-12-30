# College Hostel Gate Pass Application (CHGPS)

An Android-first, role-based digital hostel gate pass management system built with **React Native (Expo SDK 58)**, **Node.js (Express 5 + TypeScript)**, and **MongoDB 8 (Mongoose 9)**.

> **Current Phase**: Phase 1 Complete & Verified (Monorepo Foundation, Tooling, Shared Contracts, API Skeleton & Android Dev Build).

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
| API Supertest Suite  | `npm run test:api`                                                                                                        |
| Expo Doctor          | `cd apps/mobile && npx expo-doctor@latest`                                                                                |
| Android Debug APK    | `cd apps/mobile/android && JAVA_HOME=/Library/Java/JavaVirtualMachines/zulu-17.jdk/Contents/Home ./gradlew assembleDebug` |

---

## Running Locally (Phase 1 Smoke Flow)

1. **Start MongoDB & API**:
   ```bash
   mongod --dbpath /tmp/chgps_mongo --port 27017 --bind_ip 127.0.0.1
   npm run api:dev
   ```
   Verify `GET http://localhost:4000/health` (`200 OK`) and Swagger UI at `http://localhost:4000/api/docs/`.
2. **Start Android Emulator & Metro**:
   ```bash
   emulator -avd iqoo -no-snapshot-load -no-audio -gpu auto
   adb reverse tcp:8081 tcp:8081
   npm run mobile:start
   ```

---

## Known Limitations (Phase 1)

- Phase 1 includes the foundation monorepo, shared contracts, `/health` + `/api/docs` endpoints, and Android connectivity/theme shell only; authentication, RBAC middleware, Mongoose domain models, and Gate Pass APIs begin in **Phase 2**.
- `npm audit --omit=dev` reports 3 moderate transitive `minimatch` advisories inside `@expo/fingerprint` (build-time Expo package); upstream resolution via `npm audit fix --force` downgrades to `expo@52` and is intentionally not applied.
- Physical Android device testing and Maestro E2E runs are scheduled in Phases 4–5.
