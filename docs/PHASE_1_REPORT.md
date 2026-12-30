# Phase 1 Verification Report — CHGPS

**Date**: 2026-12-30  
**Phase**: Phase 1 — Monorepo Foundation, Tooling & Environment Setup  
**Status**: **COMPLETE & VERIFIED**

---

## 1. Environment & Tooling Verification

| Component | Verified Version / Path | Status |
| :--- | :--- | :---: |
| Node.js | `v24.22.1` | Verified |
| npm | `11.19.1` | Verified |
| Java JDK (`JAVA_HOME`) | Azul Zulu `17.0.20.1` (`/Library/Java/JavaVirtualMachines/zulu-17.jdk/Contents/Home`, exported in `~/.zshrc`) | Verified |
| Maestro CLI | `2.14.0` (`~/.maestro/bin/maestro`, added to `PATH`) | Verified |
| MongoDB | `mongod v8.3.7` / `mongosh 2.9.2` | Verified |
| Android Emulator | `iqoo` (`android-37.2`, `sdk_gphone16k_arm64`, `hw.gpu.enabled=yes`) | Verified |
| Physical Android Device | None attached during Phase 1 (`adb devices -l` showed emulator only) | Pending Phase 4/5 |

---

## 2. Implemented Deliverables

1. **Monorepo & Tooling**:
   - Root npm workspaces (`packages/*`, `apps/*`) in `package.json` with `overrides` pinning `react@19.3.0`, `react-native@0.88.2`, and `react-native-worklets@0.13.3`.
   - Strict TypeScript base config (`tsconfig.base.json`), ESLint 9 flat config (`eslint.config.mjs`), Prettier (`.prettierrc`, `.prettierignore`), and safe `.env.example` templates at root, `apps/api/.env.example`, and `apps/mobile/.env.example`.
2. **`@chgps/shared` (`packages/shared`)**:
   - `enums.ts`: `USER_ROLES`, `USER_STATUSES`, `HOSTEL_GENDER_POLICIES`, `PASS_TYPES`, `PASS_STATUSES`, `SCAN_TYPES`, `VERIFICATION_METHODS`, `AUDIT_ACTIONS`.
   - `fsm.ts`: 8-state deterministic Gate Pass FSM (`GATE_PASS_TRANSITIONS`, `canTransitionPassStatus`, `assertPassTransition`).
   - `errors.ts`: 27 canonical `ERROR_CODES` and uniform `ApiSuccessResponse` / `ApiErrorResponse` interfaces.
   - `timezone.ts`: UTC-to-IST (`Asia/Kolkata`) formatting and curfew/date-key helpers.
   - `schemas.ts`: Strict Zod v4 request/query validation contracts.
   - Dual conditional `exports` (`"node": "./dist/index.js"`, `"default": "./src/index.ts"`).
3. **`@chgps/api` (`apps/api`)**:
   - Express 5 + TypeScript skeleton (`src/app.ts`, `src/server.ts`), Zod env loader (`src/config/env.ts`), Mongoose 9 connection & health probe (`src/config/database.ts`), OpenAPI 3.1 spec + Swagger UI (`/api/docs`, `/api/docs.json`), request correlation ID middleware, and centralized error handler.
   - `GET /health` returns `200 OK` when connected to MongoDB (`503` degraded when disconnected) and includes `displayTimezone: "Asia/Kolkata"`.
4. **`@chgps/mobile` (`apps/mobile`)**:
   - Android-first Expo SDK 58 (`~58.1.5`) + `expo-router` (`~58.1.2`) + `expo-dev-client` (`~58.0.23`) skeleton (`com.chgps.app`).
   - **Campus Slate & Emerald Trust** Light/Dark theme system (`src/theme/tokens.ts`, `src/theme/ThemeContext.tsx`) with WCAG-verified button contrast.
   - Foundation screen (`app/index.tsx`) consuming `@chgps/shared` contracts and executing live `GET /health` checks with explicit Loading, Connected (`200 OK`), API Unavailable, and Retry recovery states, plus Stack navigation to `app/system.tsx` (`System & Contracts`).

---

## 3. Observed Verification Results

| Check | Command | Outcome | Counts / Evidence |
| :--- | :--- | :---: | :--- |
| Build Shared & API | `npm run build --workspace=@chgps/shared && npm run build --workspace=@chgps/api` | **PASS** | 0 errors |
| TypeScript Check | `npm run typecheck` | **PASS** | 0 errors across `@chgps/shared`, `@chgps/api`, `@chgps/mobile` |
| ESLint | `npm run lint` | **PASS** | 0 errors, 0 warnings |
| Prettier | `npm run format:check` | **PASS** | All matched files formatted |
| Shared Unit Tests | `npm run test:shared` | **PASS** | **3 suites, 11 tests passed, 0 failed, 0 skipped** |
| API Supertest Suite | `npm run test:api` | **PASS** | **1 suite, 4 tests passed, 0 failed, 0 skipped** |
| Expo Doctor | `npx -y expo-doctor@latest` | **PASS** | **20/20 checks passed**, 0 issues |
| Live MongoDB + API | `mongod` v8.3.7 + `dist/server.js` | **PASS** | `GET /health` `200 OK`, `/api/docs/` `200 OK`, `/api/docs.json` OpenAPI `3.1.0` |
| Android Gradle Build | `JAVA_HOME=...zulu-17.jdk... ./gradlew assembleDebug` | **PASS** | `BUILD SUCCESSFUL`, generated `202M` `app-debug.apk` |
| Android Runtime & Metro | `iqoo` emulator + Metro (`localhost:8081`) | **PASS** | Installed & launched `com.chgps.app`, Light/Dark theme toggle, Stack + Back nav, `API Unavailable` → `Connected` recovery verified, 0 JS errors/crashes |
| Dependency Audit | `npm audit --omit=dev` | **PASS (With Note)** | 0 critical, 0 high; 3 moderate transitive `minimatch` advisories in `@expo/fingerprint` (build-time Expo dep; fix suggests downgrading to `expo@52`, intentionally not applied) |

---

## 4. Bugs Identified & Resolved During Phase 1

1. **Node 24 Extensionless TS Import Failure (`ERR_MODULE_NOT_FOUND`)**: `@chgps/shared` initially exported `./src/index.ts` as `"default"`, causing Node 24's native loader to fail on extensionless relative imports when running `apps/api/dist/server.js`. **Fix**: Added `"node": "./dist/index.js"` conditional export in `packages/shared/package.json`.
2. **Monorepo Duplicate Native Modules (`react` / `react-native`)**: `expo-doctor` flagged duplicate `react` (`19.3.0` vs `19.3.1`) and `react-native` (`0.88.2` vs `0.89.1`). **Fix**: Added root `overrides` in `package.json` and performed clean workspace install (`20/20` `expo-doctor` checks passing).
3. **`react-native-worklets@0.15.0` Native C++ Compile Error (`WORKLETS_STABLE_API_TARGET`)**: Optional peer resolution pulled `react-native-worklets@0.15.0`, breaking `expo-modules-core` CMake compilation. **Fix**: Pinned `react-native-worklets@0.13.3` in root `overrides` and cleaned unused optional peer installs; `./gradlew assembleDebug` succeeded cleanly.
4. **Mobile Dark-Mode Primary Button Contrast**: Initial Dark Mode button used `#FFFFFF` text on `#60A5FA` (~2.64:1 contrast). **Fix**: Added `onBrandPrimary: '#0B1117'` in `DARK_PALETTE` (`> 8:1` contrast).
5. **Secondary Navigation Button Hit-Target Height**: `expo-router` `<Link asChild>` constrained `open-system-btn` height (`55px` / ~21dp). **Fix**: Switched to direct `onPress={() => router.push('/system')}` on `<Pressable>`, restoring full `48dp` (`126px`) height.

---

## 5. Known Limitations & Phase 2 Readiness

- **Known Limitations**:
  - `blink_pixel` AVD has `hw.gpu.enabled=no` and stalled during boot; `iqoo` AVD (`hw.gpu.enabled=yes`) booted reliably and is the verified emulator target.
  - Physical Android device testing and Maestro YAML E2E execution (`blink_pixel`/`iqoo` API 37 vs API 34 AVD check) remain scheduled for Phases 4 and 5.
  - Domain models, authentication, RBAC middleware, and Gate Pass endpoints are not yet implemented (Phase 2/3 scope).
- **Phase 2 Readiness**: **Ready**. Proceed to Phase 2 (Mongoose models, Auth/JWT/Refresh rotation, RBAC + Hostel scoping, Admin CRUD, and AuditLog) upon user authorization.
