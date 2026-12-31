# UI/UX Design Plan & Recommendations — CHGPS

> [!IMPORTANT]
> **Approval Gate Notice**: Per project requirements, branding, color palettes, typography, and final UI screen layouts are **NOT finalized** in Phase 0. This document presents structured **UI/UX Recommendations** for stakeholder/mentor review and approval before Phase 4 mobile implementation begins.

---

## 1. Design Philosophy & Android-First Ergonomics

1. **Role-Clarity First**: One unified Android app (`Expo Router`) that dynamically switches tab bars and home dashboards based on the authenticated user's role (`Admin`, `Student`, `Warden`, `Security Guard`).
2. **Thumb-Zone Ergonomics**: Primary actions (Submit Pass, Show QR, Approve/Reject, Scan QR) sit in the lower 40% of the screen or prominent floating action buttons (`>= 48dp × 48dp` touch targets).
3. **Status-at-a-Glance & Overdue Separation**: All 8 gate pass states use distinct **semantic color + icon + text label** (never color alone). When an `OVERDUE` pass returns and becomes `COMPLETED`, the UI renders both the `COMPLETED` lifecycle badge and a separate `Late Return (+Xm)` semantic indicator badge. All UTC timestamps from the API are formatted in **IST (`Asia/Kolkata`, `UTC+05:30`)**.
4. **Theme Parity**: Full **Light** and **Dark** theme support (`useColorScheme()` + manual user override), meeting **WCAG 2.1 AA** contrast (`>= 4.5:1` normal text, `>= 3:1` UI borders/icons).
5. **Motion & Accessibility**: Respect `AccessibilityInfo.isReduceMotionEnabled()` and provide `accessibilityLabel` / `accessibilityRole` / `testID` (for Maestro E2E).

---

## 2. Proposed Visual Direction & Palette Options (For Approval)

### Option A (Recommended): **"Campus Slate & Emerald Trust"**
*Calm academic authority paired with high-visibility gate-pass verification accents.*

| Token | Light Theme | Dark Theme | Purpose |
| :--- | :--- | :--- | :--- |
| `bg.canvas` | `#F6F8FA` | `#0B1117` | App background |
| `bg.surface` | `#FFFFFF` | `#151D26` | Cards & bottom sheets |
| `bg.elevated` | `#EDF2F7` | `#1E2936` | Subtle containers / inputs |
| `text.primary` | `#0F172A` | `#F1F5F9` | Primary headings & body (`> 12:1` contrast) |
| `text.secondary` | `#475569` | `#94A3B8` | Metadata & timestamps (`> 5.5:1` contrast) |
| `brand.primary` | `#1E40AF` (Deep Indigo-Blue) | `#60A5FA` | Primary CTAs, active tabs |
| `status.approved` | `#047857` (Emerald) | `#34D399` | Approved & Valid QR pass |
| `status.pending` | `#B45309` (Amber) | `#FBBF24` | Pending review / Late warning |
| `status.danger` | `#B91C1C` (Crimson) | `#F87171` | Rejected, Overdue, Emergency, Invalid QR |
| `status.out` | `#0369A1` (Cerulean) | `#38BDF8` | Checked Out / Outside campus |

### Option B: **"Modern Warm Terracotta & Navy"**
*Distinctive collegiate warmth—Deep Navy `#162447` primary with Terracotta `#C2410C` urgent accents and Forest Green `#15803D` gate pass states.*

### Option C: **"High-Contrast Civic Teal"**
*Ultra-clean institutional look—Teal `#0F766E` primary, Cool Charcoal surfaces, optimized for outdoor sunlight readability at hostel gates.*

### Typography Pairing Recommendation
- **UI Font**: `Inter` (or Android system `Roboto` / `Plus Jakarta Sans` for display headers) + **Monospace** (`JetBrains Mono` / system `monospace`) for Pass Codes (`GP-2026-000142`), countdown timers, and timestamps (`tabular-nums`).

> **Decision Requested (Recommended: Option A)**: **Campus Slate & Emerald Trust (Option A)** is proposed as the recommended visual direction; please confirm **Option A**, **Option B**, or **Option C** before Phase 4 UI coding.

---

## 3. Role-Specific Navigation Architecture (Expo Router)

```text
app/
├── (auth)/
│   └── login.tsx                 # Institutional ID/Email + Password
├── (student)/
│   ├── index.tsx                 # Home: Active Pass Banner + Quick Request CTA + Rules Summary
│   ├── request.tsx               # New Outing / Leave / Emergency Form
│   ├── passes/[id].tsx           # Pass Detail + Live Status Timeline + Offline-Cached QR View
│   ├── history.tsx               # Past Passes + Filter Chips
│   └── profile.tsx               # Profile, Room Info, Theme Switch, Notifications, Logout
├── (warden)/
│   ├── index.tsx                 # Pending Queue (EMERGENCY pinned at top)
│   ├── outside.tsx               # Live Outside & OVERDUE Tracker + Extend Return
│   ├── history.tsx               # Hostel Movement History
│   └── profile.tsx               # Assigned Hostels, Notifications, Theme, Logout
├── (guard)/
│   ├── scan.tsx                  # Primary CameraView QR Scanner (EXIT/ENTRY mode + Torch + Verdict Sheet)
│   ├── movements.tsx             # Recent Verified Scans & Active Outside Count
│   ├── lookup.tsx                # Fallback Roll-No Lookup + Audited Manual Verify
│   └── profile.tsx               # Gate Info, Connectivity Indicator, Logout
└── (admin)/
    ├── index.tsx                 # Campus Analytics & Quick Actions
    ├── infrastructure.tsx        # Hostels, Blocks, Rooms & Allocations
    ├── users.tsx                 # User Directory, Warden Assignments
    ├── rules.tsx                 # Curfew, Duration Caps & Blackout Dates
    └── audit.tsx                 # Filterable Audit Log Viewer
```

---

## 4. Mandatory UI States Across Every Screen

Every data-driven screen and mutation must implement four explicit states:
1. **Loading State**: Skeleton cards (matching layout geometry) or inline button spinner with disabled double-tap guard.
2. **Empty State**: Helpful illustration/icon + clear explanation + primary next action (e.g., *"No active gate pass — Request an outing or leave pass"*).
3. **Error State**: Actionable message mapped from server error code + **Retry** button (never raw stack traces or blank screens).
4. **Offline State**: Persistent top connectivity banner (*"You are offline — showing cached QR pass"* for Student; *"Offline: Gate verification requires server connection"* for Guard).

---

## 5. Key Screen Blueprints

- **Student Digital QR Pass Screen**: High-contrast white QR container (even in Dark Mode, QR quiet zone stays `#FFFFFF` with `#000000` modules so camera scanners always read reliably!), Pass Code, Student Name & Roll No, Hostel/Room, Valid Window countdown, Status badge, and brightness boost toggle.
- **Guard Scanner Screen**: Full-height `CameraView` with centered framing reticle, `EXIT` / `ENTRY` segmented toggle, torch button, and instant full-width bottom verdict sheet (**Green Check** for Valid Exit/Return, **Amber Warning** for Late Return, **Red Alert** for Expired/Duplicate/Tampered) with haptic feedback (`expo-haptics`).
- **Warden Queue Screen**: Priority badges (`EMERGENCY` in crimson pill), student room & active pass count context, one-tap Approve modal or Reject modal requiring reason.

---

## 6. Phase 4 Implementation Verification Summary

- **Shared Design Primitives (`apps/mobile/src/components/ui/Primitives.tsx`)**: Implemented `ScreenScrollContainer` (responsive `contentMaxWidth` up to `560dp` phone / `760dp` tablet, SafeArea insets, `KeyboardAvoidingView`), `SurfaceCard`, `PrimaryButton` (`minHeight >= 48`), `ChipButton`, `FormField`, `PassStatusBadge`, `StateBanner`, `EmptyState`, `LoadingState`, and `ConfirmDialog`.
- **Theme & Accessibility (`apps/mobile/src/theme/tokens.ts`, `useResponsiveLayout.ts`)**: Verified Campus Slate & Emerald Trust Light/Dark palettes meet WCAG AA/AAA text contrast in Jest unit tests (`responsiveLayout.test.ts`), and inspected Android emulator captures across `320dp` (`font_scale=1.3`), `412dp` (`iqoo` default), `768dp` tablet (2-column Admin metrics), and landscape orientation with zero horizontal overflow.
- **Role Navigation & Shared Utilities**:
  - `(auth)/login` & `(auth)/change-password`
  - `(student)/index`, `(student)/request`, `(student)/history`, `(student)/passes/[id]`, `(student)/profile`
  - `(warden)/index`, `(warden)/outside`, `(warden)/history`, `(warden)/profile`
  - `(guard)/scan`, `(guard)/lookup`, `(guard)/movements`, `(guard)/profile`
  - `(admin)/index`, `(admin)/infrastructure`, `(admin)/users`, `(admin)/rules`, `(admin)/audit`, `(admin)/profile`
  - `inbox` (notification center + mark-read/mark-all + role-safe deep linking)
- **QR Display Invariant**: `<QrCodeMatrix />` (`apps/mobile/src/components/QrCodeMatrix.tsx`) renders crisp `#000000` modules inside a `#FFFFFF` quiet-zone container even in Dark Mode (`p4_student_qr_dark.png`).
