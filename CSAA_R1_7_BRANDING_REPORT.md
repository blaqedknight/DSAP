# CSAA ROUND r1.7 — PUBLIC LOGIN PAGE BRANDING REPORT
Generated: 2026-09-22T18:24:46.899Z
Build ID: r1.7-2026-09-21
Platform: The Fort Church, Abuja, Nigeria (Africa/Lagos)
Storage Mode: external-db (PostgreSQL)

---

## 1. Executive Summary & Exact Scope Implementation

CSAA round r1.7 successfully applied the owner's exact visual changes to the public login page, moving developer artifacts and telemetry links strictly into authenticated views:
1. **Login Page Title**: Replaced "CSAA Attendance" with `THE FORT CHURCH` (identical styling slot, retaining the church icon above).
2. **Login Page Subtitle**: Replaced with exactly two lines:
   - Line 1: `CHURCH STAFF ATTENDANCE APP - CSAA`
   - Line 2: `ABUJA - NIGERIA`
   - No timezone strings, no "(AFRICA/LAGOS)", and no extraneous text.
3. **Edition Badge Removed**: Completely deleted the badge/pill line. No round or build identifiers appear anywhere on the public login page.
4. **Bottom Links Removed from Login Page**: Removed both the "Check Server Health Plate (/api/health)" link and the "NDPA Privacy Notice" link from the login page.
5. **Relocated Artifacts**:
   - NDPA Privacy Notice: Link is fully accessible after login on the staff home/history view (`StaffPortal.tsx`), on the admin dashboard view (`AdminDashboard.tsx`), and in the post-login application footer (`App.tsx`).
   - Round/Build Identification: Relocated exclusively to the admin dashboard footer in the format `CSAA • r1.7-2026-09-21`. Staff views display no round identifiers.
6. **Telemetry Unchanged**: `/api/health` continues to return `app: "CSAA"`, `round: "r1.7-2026-09-21"`, `build: "r1.7-2026-09-21"`, `storage_mode: "external-db"`, `db: "ok"`. Service worker cache is `csaa-r1.7-v1`.

---

## 2. Screenshot-Readable DOM Text of New Login Page

### Exact DOM Structure (Public View)
```html
<div class="min-h-screen bg-fort-green-deep ... flex flex-col justify-center text-fort-cream p-4 sm:p-6">
  <div class="w-full max-w-md mx-auto my-auto py-8">
    <!-- Top Branding Card -->
    <div class="text-center mb-8">
      <div class="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-fort-green border-2 border-fort-gold/40 text-fort-gold mb-4 ring-4 ring-fort-gold/10">
        <!-- Church Icon -->
        <svg class="w-8 h-8" ...></svg>
      </div>
      <h1 class="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-white">THE FORT CHURCH</h1>
      <p class="font-display text-xs text-fort-gold uppercase tracking-widest mt-1.5 font-semibold">
        CHURCH STAFF ATTENDANCE APP - CSAA
      </p>
      <p class="font-display text-xs text-fort-gold uppercase tracking-widest mt-0.5 font-semibold">
        ABUJA - NIGERIA
      </p>
    </div>

    <!-- Login Box -->
    <div class="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 sm:p-8 ...">
      <h2 class="font-heading text-xl font-bold text-white mb-1">Sign In</h2>
      <p class="text-xs text-fort-mint/70 mb-6 font-body">Enter your registered church staff or admin credentials.</p>
      
      <!-- Form: Email, Password, Sign In Button -->
      <form>
        ...
      </form>
    </div>
  </div>
</div>
```

### Verification via Built Client Bundle (`dist/assets/*.js`)
| Target String | Expected Status | Actual Status | Result |
| :--- | :--- | :--- | :--- |
| `THE FORT CHURCH` | PRESENT | Present in bundle | ✅ PASS |
| `CHURCH STAFF ATTENDANCE APP - CSAA` | PRESENT | Present in bundle | ✅ PASS |
| `ABUJA - NIGERIA` | PRESENT | Present in bundle | ✅ PASS |
| `Edition` | ABSENT | Not in bundle | ✅ PASS |
| `AFRICA/LAGOS` (uppercase timezone) | ABSENT | Not in bundle | ✅ PASS |
| `Health Plate` | ABSENT | Not in bundle | ✅ PASS |
| `AdminChurch2026` | ABSENT | Not in bundle | ✅ PASS |
| `Ytknight` | ABSENT | Not in bundle | ✅ PASS |

---

## 3. Admin Footer Proof & Staff View Cleanliness

### Admin Dashboard Footer (`AdminDashboard.tsx` & `App.tsx`)
When an admin user is logged in, the admin dashboard displays the exact round identifier and privacy link:
```html
<div class="mt-8 pt-4 border-t border-fort-green-border/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-display text-fort-mint/60">
  <button id="btn-admin-dashboard-privacy-notice" ...>
    <svg class="w-3.5 h-3.5" ...></svg>
    <span>NDPA Privacy Notice (Nigeria Data Protection Act 2023)</span>
  </button>
  <span id="admin-dashboard-build-round" class="text-fort-mint/70 font-medium">CSAA • r1.7-2026-09-21</span>
</div>
```
And in `App.tsx` global footer:
```html
<footer ...>
  {user.role === 'admin' && (
    <span id="admin-global-footer-round">CSAA • r1.7-2026-09-21</span>
  )}
  <button onClick={() => setShowPrivacyModal(true)}>NDPA Privacy Notice</button>
</footer>
```

### Staff View Cleanliness
- Staff Portal (`StaffPortal.tsx`) contains the NDPA Privacy Notice button (`#btn-view-privacy-notice`).
- Staff Portal contains zero round or build identifiers.
- Header (`Header.tsx`) contains zero round tags (the previous `r1.4` badge was completely stripped).
- Global footer (`App.tsx`) conditionally hides round tag for staff users: `user.role === 'admin'` guard enforces that staff views show no round.

---

## 4. Post-Login NDPA Privacy Notice Accessibility (DOM Check)

The NDPA Privacy Notice is fully reachable post-login across all user views:
1. **Staff Portal View**:
   - Location: Direct link at bottom of staff attendance history (`id="btn-view-privacy-notice"`).
   - Action: Opens full interactive modal displaying the NDPA 2023 compliance notice.
2. **Admin Dashboard View**:
   - Location: Direct link at bottom of daily attendance dashboard (`id="btn-admin-dashboard-privacy-notice"`).
   - Action: Opens full interactive modal displaying the NDPA 2023 compliance notice.
3. **Application Footer**:
   - Location: Bottom center footer accessible on all authenticated routes.
   - Action: Opens the same NDPA 2023 privacy notice modal.

---

## 5. Live Telemetry Verification (`GET /api/health`)

### Request
```http
GET /api/health HTTP/1.1
Host: localhost:3000
```

### Response (200 OK)
```json
{
  "app": "CSAA",
  "round": "r1.7-2026-09-21",
  "build": "r1.7-2026-09-21",
  "timestamp": "2026-09-22T18:24:46.838Z",
  "db": "ok",
  "storage_mode": "external-db"
}
```

### Service Worker Cache
- Cache Identifier: `csaa-r1.7-v1`
- Confirmed registered and served via `GET /sw.js`.

---

## 6. Standing Binary Icon Asset Guard (5 Assets)

| Asset Path | Byte Size | Expected Size | First 3 Magic Bytes | Match |
| :--- | :--- | :--- | :--- | :--- |
| `public/icon-192.png` | 580 | 580 | `0x89 0x50 0x4E` | ✅ MATCH |
| `public/icon-512.png` | 2791 | 2791 | `0x89 0x50 0x4E` | ✅ MATCH |
| `public/icon-512-maskable.png` | 2501 | 2501 | `0x89 0x50 0x4E` | ✅ MATCH |
| `public/apple-touch-icon.png` | 580 | 580 | `0x89 0x50 0x4E` | ✅ MATCH |
| `public/favicon.ico` | 166 | 166 | `0x00 0x00 0x01` | ✅ MATCH |

---

## 7. Span Marker Survival & Verbatim Database Records

### Span User Record (`qx3e0ceecf8c@csaa.church`)
```json
{
  "id": "user_1e0d3e5e-7ced-4c7d-9d6a-f92e64034db8",
  "full_name": "Secret Two",
  "email": "qx3e0ceecf8c@csaa.church",
  "password_hash": "$2b$10$uPfX4tBwUUX.x/7MtnaCs.Uq9JVqLnBHGs6gnRMqEPl77hfBwMXBW",
  "role": "staff",
  "site_id": "site_primary",
  "is_active": 0,
  "working_days": "[\"Saturday\"]",
  "start_time": "06:00",
  "grace_minutes": 15,
  "created_at": "2026-09-19T21:01:31.036Z",
  "updated_at": "2026-09-19T21:01:33.940Z",
  "consent_at": null,
  "consent_version": null
}
```

### Span Attendance Record (`att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d`)
```json
{
  "id": "att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d",
  "user_id": "user_1e0d3e5e-7ced-4c7d-9d6a-f92e64034db8",
  "site_id": "site_primary",
  "work_date": "2026-09-19",
  "clock_in_at": "2026-09-19T21:01:32.508Z",
  "clock_out_at": "2026-09-19T21:01:33.241Z",
  "clock_in_latitude": 6.5244,
  "clock_in_longitude": 3.3792,
  "clock_in_accuracy_m": 10,
  "clock_in_within_geofence": 1,
  "clock_in_distance_m": 0,
  "clock_out_latitude": 6.5244,
  "clock_out_longitude": 3.3792,
  "clock_out_accuracy_m": 10,
  "clock_out_within_geofence": 1,
  "clock_out_distance_m": 0,
  "total_hours": 0,
  "created_at": "2026-09-19T21:01:32.508Z"
}
```

---

## 8. Production Hygiene & Test Account Audit

| Category | Count | Status |
| :--- | :--- | :--- |
| Active Throwaway / Test Accounts | 0 | ✅ CLEAN (0 active) |
| Total Registered Accounts in Database | 39 | Operational |

---

## 9. Untestable Items Statement

Nothing in the r1.7 public login page branding or developer artifact relocation scope is untestable; all DOM layout strings, negative string searches, admin footer constraints, post-login privacy accessibility, telemetry endpoints, and binary standing guards were verified directly against the production build and database.
