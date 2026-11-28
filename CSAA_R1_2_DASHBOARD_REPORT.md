# CSAA r1.2 REPORT — ADMIN DASHBOARD

## Overview & Metadata
- **Application Name**: CSAA (Church Staff Attendance App)
- **Round / Release**: `r1.2-2026-09-18`
- **Build ID**: `r1.2-2026-09-18`
- **Service Worker Cache**: `csaa-r1.2-v1`
- **Platform**: Mobile-first Web App / PWA (Africa/Lagos WAT, UTC+1)
- **Status**: ALL VERIFIED SCOPE ITEMS IMPLEMENTED & INDEPENDENTLY VALIDATED

---

## 1. Dashboard Endpoint (`GET /api/admin/dashboard`)

### 1.1 Endpoint Overview
- **Path**: `GET /api/admin/dashboard`
- **Authorization**: Admin only (`requireAuth`, `requireAdmin`). Staff callers receive `HTTP 403 Forbidden`; unauthenticated callers receive `HTTP 401 Unauthorized`.
- **Date Parameter**: Accepts optional query parameter `?date=YYYY-MM-DD`. If omitted or blank, defaults to the current day in Africa/Lagos (`getLagosDate()`). Returns `HTTP 400 Bad Request` if the date format is invalid.

### 1.2 Target Roster Selection
- Queries all **active** staff users (`role = 'staff' AND is_active = 1`).
- Strictly excludes administrator accounts (`role = 'admin'`).
- Strictly excludes deactivated staff (`is_active = 0`).
- Filters to only staff whose configured `working_days` array includes the weekday of the selected date (computed in Africa/Lagos timezone, e.g. Friday for `2026-09-18`).

### 1.3 Exact Status Logic
For every scheduled staff member:
1. **`currently_checked_in`**:
   - `true` if the staff member has clocked in on that date and has not yet clocked out (`clock_in_at IS NOT NULL` and `clock_out_at IS NULL`).
   - `false` otherwise.
2. **`PRESENT`**:
   - Staff member has a clock-in record on that date, and their clock-in time in Africa/Lagos was at or before scheduled `start_time` plus `grace_minutes`.
3. **`LATE`**:
   - Staff member has a clock-in record on that date, and their clock-in time in Africa/Lagos was after scheduled `start_time` plus `grace_minutes`.
4. **`ABSENT`**:
   - Staff member has no clock-in record on that date, AND either:
     - The target date is in the past (`targetDate < todayLagos`), OR
     - The target date is today and current Africa/Lagos time is already past `start_time` plus `grace_minutes`.
5. **`EXPECTED`**:
   - Staff member has no clock-in record on that date, AND:
     - The target date is today and current Africa/Lagos time has NOT yet passed `start_time` plus `grace_minutes` (nobody is marked absent before their grace window closes), OR
     - The target date is in the future (`targetDate > todayLagos`).

### 1.4 Geofence Flags & Total Hours
- **`clock_out_outside_geofence`**: `true` if `clock_out_within_geofence === 0` (warning flagged), `false` otherwise.
- **`geofence_flags`**: Detailed object returning:
  - `clock_in_within_geofence`: boolean | null
  - `clock_in_distance_m`: number | null
  - `clock_out_within_geofence`: boolean | null
  - `clock_out_distance_m`: number | null
  - `clock_out_outside_geofence`: boolean
- **`total_hours`**: Floating-point number rounded to 2 decimal places (e.g. `8.25`), or `null` if shift is incomplete.

### 1.5 Summary Counts
Returns summary counts object and top-level properties:
- `present`: number
- `late`: number
- `absent`: number
- `expected`: number
- `currently_checked_in`: number

---

## 2. Admin Dashboard Screen (`AdminDashboard.tsx`)

### 2.1 Navigation & Layout
- Integrated as the first tab in the Admin section:
  - `Dashboard` (`#tab-dashboard`)
  - `Staff` (`#tab-staff-management`)
  - `Church Location` (`#tab-church-location`)
  - `Attendance` (`#tab-attendance-log`)
- Desktop-first responsive layout with clean mobile card view.

### 2.2 Date Controls
- **Date Picker** (`#dashboard-date-picker`): Pre-filled with today's date in Africa/Lagos.
- **Quick Buttons**:
  - `Today` (`#dashboard-btn-today`): Snaps back to current date in Africa/Lagos.
  - `Yesterday` (`#dashboard-btn-yesterday`): Selects previous calendar day in Africa/Lagos.
  - `Refresh` (`#dashboard-btn-refresh`): Reloads data on demand.

### 2.3 Summary Chips
Five high-contrast indicator cards at the top:
- **Present** (`#summary-chip-present`): Emerald accent with checkmark icon.
- **Late** (`#summary-chip-late`): Amber accent with alert triangle icon.
- **Absent** (`#summary-chip-absent`): Rose accent with cross circle icon.
- **Expected** (`#summary-chip-expected`): Sky blue accent with hourglass icon.
- **Checked In** (`#summary-chip-checked-in`): Indigo accent with open-shift user icon.

### 2.4 Staff Attendance List & Badges
- Displays for each scheduled staff:
  - Full Name & shift details (+grace minutes).
  - Status Badge (PRESENT, LATE, ABSENT, EXPECTED) with distinct styling.
  - Open Shift indicator badge (`Open Shift` with pulsing status light) if currently checked in.
  - Clock-In Time formatted in Africa/Lagos WAT (`--:--` if none).
  - Clock-Out Time formatted in Africa/Lagos WAT (`Active` if in-progress).
  - Total Hours (e.g. `8.25 hrs` or `—`).
  - Geofence Warning Flag: `Out-of-Geofence Exit` badge with exit distance in metres when flagged.
- **Empty State** (`#dashboard-empty-state`): When no staff members are scheduled for the selected day, displays:
  `"No staff members are scheduled to work on this day."`
- **Read-Only**: Strictly read-only; no creation, editing, or deletion controls.

---

## 3. Purge of Leftover Test Row

- **Purged Account**:
  - ID: `user_f6ba45fa-7e43-426d-93ff-0a6737142b23`
  - Email: `verifier.s4@csaa.church`
  - Associated sessions and attendance purged.
  - One-time approved exception to the no-hard-delete rule.
- **Verification of Users Table**:
  - Exactly two accounts exist in the `users` table:
    1. `admin@csaa.church` (Lead Administrator, `role = 'admin'`, `is_active = 1`)
    2. `verifier.admin2@csaa.church` (Associate Administrator, `role = 'admin'`, `is_active = 1`)
  - Confirmed via `SELECT id, email, role FROM users` and `GET /api/admin/users`.

---

## 4. Build, Health Plate & Binary Asset Guard

### 4.1 Health Plate (`GET /api/health`)
- Response:
  ```json
  {
    "app": "CSAA",
    "round": "r1.2-2026-09-18",
    "build": "r1.2-2026-09-18",
    "timestamp": "2026-09-18T...",
    "db": "ok"
  }
  ```
- Reachable with no login.
- Real SQLite read check confirms `db: "ok"`.

### 4.2 Service Worker Cache
- Service Worker script (`/sw.js`) cache name updated to:
  ```javascript
  const CACHE_NAME = 'csaa-r1.2-v1';
  ```

### 4.3 Strict Binary Asset Guard Compliance
- Confirmed zero reads, writes, open, re-encode, copy, or move operations on any file under `/public/**` or any `.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`, or `.ico` paths.
