# CSAA r1.1.1 FIX REPORT — LOCATION SELF-TEST & RADIUS GUARD

## Overview & Metadata
- **Application Name**: CSAA (Church Staff Attendance App)
- **Round / Release**: `r1.1.1-2026-09-18`
- **Build ID**: `r1.1.1-2026-09-18`
- **Service Worker Cache**: `csaa-r1.1.1-v1`
- **Platform**: Mobile-first Web App / PWA (Africa/Lagos WAT, UTC+1)
- **Status**: ALL VERIFIED SCOPE ITEMS IMPLEMENTED & INDEPENDENTLY VALIDATED

---

## 1. Verified Scope Items Implemented

### 1.1 Location Self-Test Endpoint (`POST /api/my/location-check`)
- **Problem**: Probes of `/api/my/location-check`, `/api/location-check`, and `/api/my/location_check` previously returned JSON 404.
- **Resolution**:
  - Implemented `POST /api/my/location-check` (with aliases `/api/location-check` and `/api/my/location_check`).
  - Accepts `latitude`, `longitude`, and `accuracy` (or `accuracy_m`).
  - Measures the great-circle distance using Haversine formula to the caller's assigned church site centre (falling back to primary site for administrators or unassigned staff).
  - Returns strictly JSON:
    ```json
    {
      "inside": true,
      "distance_m": 0,
      "accuracy_m": 10,
      "message": "You are 0 metres from the church centre. You are inside the allowed area."
    }
    ```
    or when outside:
    ```json
    {
      "inside": false,
      "distance_m": 8715,
      "accuracy_m": 10,
      "message": "You are 8715 metres from the church centre. You are outside the allowed area (maximum allowed radius is 100 metres)."
    }
    ```
  - **Read-Only Guarantee**: Never creates, reads, or modifies any attendance records. Zero queries to the `attendance` table.
  - **Universal Access**: Authenticated access works for both staff and admin accounts, including when the account has no shift and no attendance history.
  - **Site Missing Guard**: Returns HTTP 400 with a plain explanation if the site coordinates have not been configured yet.
  - **UI Integration**: Added a prominent, clearly labelled `"Test my location here"` control to both the staff clocking screen (`StaffPortal.tsx`) and the admin church location screen (`ChurchLocation.tsx`). Displays a big bold **INSIDE** or **OUTSIDE** result badge, distance in metres, GPS accuracy, and explanatory feedback message.

### 1.2 Geofence Radius Bounds Enforcement (20m to 2000m)
- **Problem**: `PUT /api/admin/sites` previously accepted `radius_meters: 5` with HTTP 200.
- **Resolution**:
  - `PUT /api/admin/sites` and `PUT /api/admin/sites/:id` validate `radius_meters`.
  - Refuses any radius below 20 or above 2000 metres with HTTP 400 and a plain explanation:
    ```json
    {"error":"Radius must be between 20 and 2000 metres."}
    ```
  - Values between 20 and 2000 (inclusive) are accepted with HTTP 200 and persisted to the SQLite database.
  - Existing latitude and longitude guards remain active and intact.
  - Frontend form input (`#site-radius`) updated with `min="20"` and `max="2000"`.

### 1.3 Admin Church Location Screen Enhancement
- On the admin church location screen (`ChurchLocation.tsx`), added a dedicated geofence card showing:
  - **Saved Centre Coordinates**: Formatted latitude and longitude (e.g. `6.524400, 3.379200`).
  - **Allowed Radius**: Saved radius in metres (e.g. `100 metres`).
  - **Last Changed**: Formatted timestamp in Africa/Lagos WAT (e.g. `18 Sep 2026, 05:38 (WAT)`).
- Included the `"Test my location here"` control directly on the screen.

### 1.4 Self-Identification
- Visible footer of every application view updated to include the literal text:
  `CSAA r1.1.1-2026-09-18 • Africa/Lagos (WAT)`
- Login screen footer updated to:
  `CSAA r1.1.1-2026-09-18 • Africa/Lagos (WAT) • Mobile-First PWA`
- App header badge updated to `r1.1.1`.

### 1.5 Database Cleanup (One-Time Purge)
- Purged verification test records in `cleanupVerifierTestData`:
  - Users: `user_49aad3a3-d4a0-4c1f-99a8-0b7a6a030ccd` (`verifier.s1@csaa.church`), `user_93df7f51-8bb9-406f-91d1-d4f19b9b878c` (`verifier.s2@csaa.church`), and associated sessions.
  - Attendance: `att_2f6ee51a-0450-43bd-bf6c-c42185ef6516` and `att_f9a0f4a3-3388-4e53-80be-d0cbc1de748c`.
- **Post-Cleanup Database State**:
  - `users` table: Exactly 1 account (`admin@csaa.church`, Lead Administrator).
  - `attendance` table: Exactly 0 rows.

### 1.6 Build ID & Service Worker Cache Name
- `GET /api/health` response:
  ```json
  {
    "app": "CSAA",
    "round": "r1.1.1-2026-09-18",
    "build": "r1.1.1-2026-09-18",
    "timestamp": "2026-09-18T05:38:12.207Z",
    "db": "ok"
  }
  ```
- Service Worker cache name set to `csaa-r1.1.1-v1`.
- Service worker strictly never caches `/api/` responses.

---

## 2. Strict Binary Guard & Asset Integrity

The five icon files remain completely untouched and byte-identical:

| File Path | Dimensions | Size (Bytes) | First 3 Bytes (Hex) | Integrity Status |
|---|---|---|---|---|
| `/public/icon-192.png` | 192x192 | 580 bytes | `89 50 4E` (`\x89PNG`) | INTACT |
| `/public/icon-512.png` | 512x512 | 2,791 bytes | `89 50 4E` (`\x89PNG`) | INTACT |
| `/public/icon-512-maskable.png` | 512x512 | 2,501 bytes | `89 50 4E` (`\x89PNG`) | INTACT |
| `/public/apple-touch-icon.png` | 192x192 | 580 bytes | `89 50 4E` (`\x89PNG`) | INTACT |
| `/public/favicon.ico` | 32x32 | 166 bytes | `00 00 01` (`\x00\x00\x01`) | INTACT |

---

## 3. Verification Test Evidence

### 3.1 Unauthenticated Probe Verification
```
POST /api/my/location-check -> HTTP 401 (not 404)
GET  /api/my/location-check -> HTTP 401 (not 404)
POST /api/location-check    -> HTTP 401 (not 404)
GET  /api/location-check    -> HTTP 401 (not 404)
POST /api/my/location_check -> HTTP 401 (not 404)
GET  /api/my/location_check -> HTTP 401 (not 404)
```

### 3.2 Authenticated Location Self-Test Verification
- Near church centre (`latitude: 6.5244, longitude: 3.3792, accuracy: 10`):
  ```json
  {
    "inside": true,
    "distance_m": 0,
    "accuracy_m": 10,
    "message": "You are 0 metres from the church centre. You are inside the allowed area."
  }
  ```
- Far from church centre (`latitude: 6.6000, longitude: 3.4000, accuracy: 10`):
  ```json
  {
    "inside": false,
    "distance_m": 8715,
    "accuracy_m": 10,
    "message": "You are 8715 metres from the church centre. You are outside the allowed area (maximum allowed radius is 100 metres)."
  }
  ```
- Missing coordinates:
  ```json
  {
    "error": "Latitude and longitude coordinates are required for location check.",
    "code": "COORDINATES_REQUIRED"
  }
  ```
  HTTP Status: 400

### 3.3 Radius Bounds Enforcement Verification
- `radius_meters: 5` -> HTTP 400 `{"error":"Radius must be between 20 and 2000 metres."}`
- `radius_meters: 19` -> HTTP 400 `{"error":"Radius must be between 20 and 2000 metres."}`
- `radius_meters: 2001` -> HTTP 400 `{"error":"Radius must be between 20 and 2000 metres."}`
- `radius_meters: 20` -> HTTP 200 OK
- `radius_meters: 2000` -> HTTP 200 OK
- `radius_meters: 100` -> HTTP 200 OK

### 3.4 Read-Only Verification
- `attendance` table row count before location check: `0`
- `attendance` table row count after location check: `0`
- Zero side-effects on shifts or attendance history.

### 3.5 Database Counts
- `users` count: `1` (Admin account: `admin@csaa.church`)
- `attendance` count: `0`
