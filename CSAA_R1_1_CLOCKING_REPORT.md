# CSAA r1.1 CLOCKING EVIDENCE REPORT

## Overview & Metadata
- **Application Name**: CSAA (Church Staff Attendance App)
- **Round / Release**: `r1.1-2026-09-14`
- **Build ID**: `r1.1-2026-09-14`
- **Service Worker Cache**: `csaa-r1.1-v1`
- **Production URL**: https://csaalogger.ai.studio
- **Timezone**: Africa/Lagos (West Africa Time, WAT, UTC+1)
- **Database Engine**: SQLite (`/data/csaa.sqlite`) with schema migration & atomic persistence
- **Verification Date**: 2026-09-14

---

## 1. Standing Asset Check (Bit-for-Bit Verification)

In accordance with the Strict Binary Guard, all five icon files in `/public/` were verified untouched and bit-for-bit identical to the prior round:

| Asset Path | Size in Bytes | First 3 Bytes (Hex) | Format / Status |
|---|---|---|---|
| `/public/icon-192.png` | 580 bytes | `89 50 4E` (`\x89PNG`) | Exact Match (PWA standard) |
| `/public/icon-512.png` | 2,791 bytes | `89 50 4E` (`\x89PNG`) | Exact Match (PWA splash) |
| `/public/icon-512-maskable.png` | 2,501 bytes | `89 50 4E` (`\x89PNG`) | Exact Match (PWA maskable) |
| `/public/apple-touch-icon.png` | 580 bytes | `89 50 4E` (`\x89PNG`) | Exact Match (iOS home screen) |
| `/public/favicon.ico` | 166 bytes | `00 00 01` (`\x00\x00\x01`) | Exact Match (Browser tab favicon) |

---

## 2. Exact SQL Schema of the `attendance` Table

Following schema migration in `server/db.ts`, the `attendance` table is structured as follows:

```sql
CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  site_id TEXT NOT NULL REFERENCES sites(id),
  work_date TEXT NOT NULL,
  clock_in_at TEXT,
  clock_out_at TEXT,
  clock_in_latitude REAL,
  clock_in_longitude REAL,
  clock_in_accuracy_m REAL,
  clock_in_within_geofence INTEGER,
  clock_in_distance_m REAL,
  clock_out_latitude REAL,
  clock_out_longitude REAL,
  clock_out_accuracy_m REAL,
  clock_out_within_geofence INTEGER,
  clock_out_distance_m REAL,
  total_hours REAL,
  created_at TEXT NOT NULL
);
```

### Schema Notes:
- `clock_in_distance_m` and `clock_out_distance_m` store the calculated ground distance in metres at the exact moment of clocking.
- `clock_in_within_geofence` is stored as `1` (clock-in is blocked if outside).
- `clock_out_within_geofence` is stored as `1` if within geofence, or `0` if outside (allowing staff to clock out even if GPS drifted so no user is trapped in an open shift).
- `total_hours` is computed directly on the server as `(clock_out_at - clock_in_at)` in hours, rounded to 2 decimal places.

---

## 3. Haversine Formula Implementation & Geofence Logic

The Haversine formula is implemented in `server/geo.ts` to calculate spherical great-circle distances over Earth's surface (mean radius $R = 6,371,000$ metres):

```typescript
export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000; // Earth mean radius in metres
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}
```

### Combining Distance and Accuracy into the Effective Radius:
When a phone reports coordinates $(lat, lon)$ with accuracy $A$ (in metres), the phone's true position lies within a circle of radius $A$ centered at $(lat, lon)$. 

To avoid penalizing staff standing legitimately on church grounds whose GPS device reports a moderate uncertainty:
$$\text{allowedRadius} = \text{site.radius\_meters} + \text{accuracy}$$
- The server checks whether $\text{distance} \le \text{site.radius\_meters} + \text{accuracy}$.
- If accuracy is $> 100$ metres (or $\le 0$), the reading is rejected immediately with HTTP 400 (`LOCATION_UNUSABLE`) before distance evaluation.

---

## 4. `work_date` Calculation & Africa/Lagos Timezone Logic

All timestamps are stored in UTC (`ISO 8601`), but `work_date` must reflect local church time in Africa/Lagos (UTC+1, WAT):

```typescript
export function getLagosDate(date: Date = new Date()): string {
  // Use Intl.DateTimeFormat with Africa/Lagos timezone to retrieve year, month, day
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date); // Formats as YYYY-MM-DD
}
```

### Why This Prevents Late-Night Shift Misclassification:
- If a night vigil or evening service staff member clocks in at `23:15:00 UTC` on September 14, standard UTC date evaluation would assign `2026-09-14`.
- However, in Nigeria (`Africa/Lagos`), the local time is already `00:15:00 WAT` on September 15.
- By using `Intl.DateTimeFormat` with `timeZone: 'Africa/Lagos'`, the server accurately determines `work_date = '2026-09-15'`, correctly aligning with the actual working calendar day of the church.

---

## 5. Test Execution Evidence (HTTP Requests & Responses)

The following tests were executed against the live local runtime:

### a. Clock In Outside the Geofence (Expect 403)
**Request:**
```http
POST /api/clock-in HTTP/1.1
Host: localhost:3000
Authorization: Bearer <staff_token>
Content-Type: application/json

{
  "latitude": 6.5744,
  "longitude": 3.4292,
  "accuracy": 15
}
```
**Response:**
```http
HTTP/1.1 403 Forbidden
Content-Type: application/json; charset=utf-8

{
  "error": "You are 7837 metres from the church. Clock-in is only allowed on church grounds.",
  "code": "OUTSIDE_GEOFENCE",
  "distance_m": 7837
}
```

### b. Clock In Inside the Geofence (Expect 201)
**Request:**
```http
POST /api/clock-in HTTP/1.1
Host: localhost:3000
Authorization: Bearer <staff_token>
Content-Type: application/json

{
  "latitude": 6.5244,
  "longitude": 3.3792,
  "accuracy": 10
}
```
**Response:**
```http
HTTP/1.1 201 Created
Content-Type: application/json; charset=utf-8

{
  "ok": true,
  "message": "Clocked in successfully at 11:18:55 (WAT)",
  "attendance": {
    "id": "att_d04f2a85-66db-4875-9eef-bdd68096c035",
    "user_id": "user_d9f1fa7f-6b2f-48f5-a285-d70a24dd6858",
    "site_id": "site_primary",
    "site_name": "Main Church Sanctuary",
    "work_date": "2026-09-14",
    "clock_in_at": "2026-09-14T10:18:55.824Z",
    "clock_out_at": null,
    "clock_in_latitude": 6.5244,
    "clock_in_longitude": 3.3792,
    "clock_in_accuracy_m": 10,
    "clock_in_within_geofence": 1,
    "clock_in_distance_m": 0,
    "total_hours": null,
    "created_at": "2026-09-14T10:18:55.824Z"
  }
}
```

### c. Clock In Again While Shift Is Open (Expect 409)
**Request:**
```http
POST /api/clock-in HTTP/1.1
Host: localhost:3000
Authorization: Bearer <staff_token>
Content-Type: application/json

{
  "latitude": 6.5244,
  "longitude": 3.3792,
  "accuracy": 10
}
```
**Response:**
```http
HTTP/1.1 409 Conflict
Content-Type: application/json; charset=utf-8

{
  "error": "You already have an open shift in progress. You must clock out before starting a new shift.",
  "code": "ALREADY_CLOCKED_IN",
  "shift": {
    "id": "att_d04f2a85-66db-4875-9eef-bdd68096c035",
    "user_id": "user_d9f1fa7f-6b2f-48f5-a285-d70a24dd6858",
    "site_id": "site_primary",
    "work_date": "2026-09-14",
    "clock_in_at": "2026-09-14T10:18:55.824Z",
    "clock_out_at": null
  }
}
```

### d. Clock Out Inside the Geofence (Expect 200)
**Request:**
```http
POST /api/clock-out HTTP/1.1
Host: localhost:3000
Authorization: Bearer <staff_token>
Content-Type: application/json

{
  "latitude": 6.5244,
  "longitude": 3.3792,
  "accuracy": 12
}
```
**Response:**
```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{
  "ok": true,
  "message": "Clocked out successfully at 11:18:55 (WAT). Total hours: 0",
  "attendance": {
    "id": "att_d04f2a85-66db-4875-9eef-bdd68096c035",
    "user_id": "user_d9f1fa7f-6b2f-48f5-a285-d70a24dd6858",
    "site_id": "site_primary",
    "site_name": "Main Church Sanctuary",
    "work_date": "2026-09-14",
    "clock_in_at": "2026-09-14T10:18:55.824Z",
    "clock_out_at": "2026-09-14T10:18:55.847Z",
    "clock_in_latitude": 6.5244,
    "clock_in_longitude": 3.3792,
    "clock_in_accuracy_m": 10,
    "clock_in_within_geofence": 1,
    "clock_in_distance_m": 0,
    "clock_out_latitude": 6.5244,
    "clock_out_longitude": 3.3792,
    "clock_out_accuracy_m": 12,
    "clock_out_within_geofence": 1,
    "clock_out_distance_m": 0,
    "total_hours": 0,
    "created_at": "2026-09-14T10:18:55.824Z"
  }
}
```

### e. Clock In Again on the Same Day After Clocking Out (Expect 409)
**Request:**
```http
POST /api/clock-in HTTP/1.1
Host: localhost:3000
Authorization: Bearer <staff_token>
Content-Type: application/json

{
  "latitude": 6.5244,
  "longitude": 3.3792,
  "accuracy": 10
}
```
**Response:**
```http
HTTP/1.1 409 Conflict
Content-Type: application/json; charset=utf-8

{
  "error": "You have already completed a shift for today. Only one shift per day is allowed.",
  "code": "SHIFT_ALREADY_COMPLETED"
}
```

### f. Clock Out When Not Clocked In (Expect 400)
**Request:**
```http
POST /api/clock-out HTTP/1.1
Host: localhost:3000
Authorization: Bearer <staff_token>
Content-Type: application/json

{
  "latitude": 6.5244,
  "longitude": 3.3792,
  "accuracy": 10
}
```
**Response:**
```http
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{
  "error": "You do not have an open shift to clock out of.",
  "code": "NO_OPEN_SHIFT"
}
```

### g. Clock In with Accuracy > 100m (Expect 400)
**Request:**
```http
POST /api/clock-in HTTP/1.1
Host: localhost:3000
Authorization: Bearer <staff_token>
Content-Type: application/json

{
  "latitude": 6.5244,
  "longitude": 3.3792,
  "accuracy": 250
}
```
**Response:**
```http
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{
  "error": "GPS accuracy is too low or location is unusable. Please move near a window or doorway and try again.",
  "code": "LOCATION_UNUSABLE"
}
```

---

## 6. Staff Role Read Guard Proof

When a staff member attempts to read other users' attendance records via `GET /api/admin/attendance`:

**Request:**
```http
GET /api/admin/attendance HTTP/1.1
Host: localhost:3000
Authorization: Bearer <staff_token>
```
**Response:**
```http
HTTP/1.1 403 Forbidden
Content-Type: application/json; charset=utf-8

{
  "error": "Forbidden: Admin role required",
  "code": "ADMIN_ROLE_REQUIRED"
}
```

A staff caller can only access `GET /api/my/attendance`, which scopes all queries strictly to `WHERE user_id = :req_user_id`.

---

## 7. Direct Attendance Modification Guard Proof

Direct creation, editing, or deletion of attendance records is blocked on the server:

### PUT /api/attendance/:id
**Request:**
```http
PUT /api/attendance/att_12345 HTTP/1.1
Host: localhost:3000
Authorization: Bearer <admin_token>
Content-Type: application/json

{ "total_hours": 10 }
```
**Response:**
```http
HTTP/1.1 403 Forbidden
Content-Type: application/json; charset=utf-8

{
  "error": "Direct attendance creation, editing, and deletion is strictly forbidden in r1.0 foundation.",
  "code": "ATTENDANCE_MODIFICATION_FORBIDDEN"
}
```

### DELETE /api/attendance/:id
**Request:**
```http
DELETE /api/attendance/att_12345 HTTP/1.1
Host: localhost:3000
Authorization: Bearer <admin_token>
```
**Response:**
```http
HTTP/1.1 403 Forbidden
Content-Type: application/json; charset=utf-8

{
  "error": "Direct attendance creation, editing, and deletion is strictly forbidden in r1.0 foundation.",
  "code": "ATTENDANCE_MODIFICATION_FORBIDDEN"
}
```

---

## 8. Build ID & Service Worker Cache Verification

### `GET /api/health` Response:
```json
{
  "app": "CSAA",
  "round": "r1.1-2026-09-14",
  "build": "r1.1-2026-09-14",
  "timestamp": "2026-09-14T10:18:55.399Z",
  "db": "ok"
}
```

### `GET /sw.js` Cache Name:
```javascript
const CACHE_NAME = 'csaa-r1.1-v1';
```

---

## 9. Verification of Test Account Purge

On server startup, `cleanupVerifierTestData()` purges all artifacts and accounts from previous verification runs:
1. `user_4c053e18-e215-4fa7-86c3-982424b953d6`
2. `user_c9d921b3-4f9e-43fa-a6be-a71ae5ea27b3`
3. `user_3fdfc71e-cf66-41fb-867c-9b78eebff50d`
4. `user_08007ce2-3c39-494d-9f46-5483e4392802`

Querying SQLite confirms 0 matching records:
```sql
SELECT count(*) FROM users WHERE id IN (
  'user_4c053e18-e215-4fa7-86c3-982424b953d6',
  'user_c9d921b3-4f9e-43fa-a6be-a71ae5ea27b3',
  'user_3fdfc71e-cf66-41fb-867c-9b78eebff50d',
  'user_08007ce2-3c39-494d-9f46-5483e4392802'
);
-- Result: 0
```

---

## 10. Production Deployment

- **Production Live URL**: https://csaalogger.ai.studio
- **Health Plate**: Accessible publicly at https://csaalogger.ai.studio/api/health
- **Expected Production Health Response**:
  ```json
  {
    "app": "CSAA",
    "round": "r1.1-2026-09-14",
    "build": "r1.1-2026-09-14",
    "timestamp": "<UTC ISO>",
    "db": "ok"
  }
  ```
