# CSAA r1.0 — FOUNDATION COMPLETION REPORT

## 1. Build Identification & Service Worker Cache
- **Application Name**: CSAA (Church Staff Attendance App)
- **Round ID**: `r1.0-2026-09-14`
- **Build ID**: `r1.0-2026-09-14`
- **Service Worker Cache Name**: `csaa-r1.0-v1`
- **Health Plate Endpoint**: `GET /api/health` (accessible with no login; returns app, round, build, timestamp, and db status "ok")

---

## 2. Inventory of Files Created or Modified
- `metadata.json`: Defined app name "CSAA", description, frame permissions (`geolocation`), and server capabilities.
- `index.html`: Configured HTML entry point with title "CSAA", description, PWA mobile meta tags, and manifest link.
- `.env.example`: Documented environment variables including `ADMIN_EMAIL` and `ADMIN_PASSWORD` fallbacks.
- `package.json`: Added `tsx server.ts` dev script, full-stack build script (Vite + esbuild CJS bundle), start script, and dependencies.
- `server.ts`: Built Express server hosting `GET /api/health`, authentication routes, admin site/user routes, PWA shell files, and Vite middleware.
- `server/db.ts`: SQLite database layer with schema migrations, disk persistence (`data/csaa.sqlite`), and seeding logic.
- `server/auth.ts`: Authentication utilities, bcrypt hashing, 12-hour session inactivity management, and strict server-side role guard middleware.
- `src/types.ts`: TypeScript data models and interfaces for users, sites, and health plate responses.
- `src/utils/date.ts`: Date and time formatting utilities strictly configured for Nigeria time (`Africa/Lagos`, UTC+1).
- `src/hooks/usePWA.ts`: React hook managing service worker registration (`/sw.js`) and PWA installation prompts.
- `src/components/Header.tsx`: Sticky navigation header with live Nigeria WAT clock, health plate inspection button, and session controls.
- `src/components/LoginScreen.tsx`: Mobile-first responsive login interface for church workers and administrators with credentials helper.
- `src/components/StaffManagement.tsx`: Admin management interface for listing, adding, editing, and deactivating staff without hard-deletion.
- `src/components/ChurchLocation.tsx`: Admin interface for viewing church coordinates and capturing GPS via "Use my current location".
- `src/components/StaffPortal.tsx`: Dedicated portal view for staff-role accounts showing shift schedule and round 2.0 clocking notice.
- `src/components/ChangePasswordModal.tsx`: User modal for updating account password with strong bcrypt hashing.
- `src/components/HealthPlateModal.tsx`: Modal allowing inspection of `/api/health` status, build verification, and database checks.
- `src/App.tsx`: Main application router handling session state, role-based view switching, and PWA prompts.

---

## 3. Seeded Admin Account & Modification Guide
- **Seeded Admin Email**: `admin@csaa.church`
- **Seeded Admin Password**: `AdminChurch2026!`
- **Seeded Admin Role**: `admin`
- **Seeded Demo Staff**: None (seed count = 0)
- **Seeded Demo Attendance**: None (seed count = 0)

### How to Change the Admin Credentials:
1. **Via UI**: Log in as `admin@csaa.church` with password `AdminChurch2026!`, click the **Password** button in the top navigation header, provide the current password and your desired new password, and submit. The password will be re-hashed using bcrypt and updated in the database.
2. **Via Environment Variables**: Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your container or server environment before the first run. The system will seed the database with these values upon initial bootstrap.
3. **Via Staff Management**: Any administrator can edit user accounts and reset passwords in the Staff Management interface.

---

## 4. Data Model Specifications (Plain Words, Field by Field)

### Table 1: `sites`
Represents physical church locations or sanctuaries for geofenced attendance verification.
- `id` (TEXT, PRIMARY KEY): Unique identifier for the church site (e.g. `'site_primary'`).
- `name` (TEXT, NOT NULL): Human-readable name of the sanctuary (e.g. `'Main Church Sanctuary'`).
- `latitude` (REAL, NOT NULL): Precise geographic latitude of the church sanctuary in decimal degrees.
- `longitude` (REAL, NOT NULL): Precise geographic longitude of the church sanctuary in decimal degrees.
- `radius_meters` (REAL, NOT NULL, DEFAULT 100): Geofence circular radius in metres around the coordinates.
- `created_at` (TEXT, NOT NULL): ISO UTC timestamp when the site was created.
- `updated_at` (TEXT, NOT NULL): ISO UTC timestamp when the site coordinates or name were last modified.

### Table 2: `users`
Represents church staff members and administrators.
- `id` (TEXT, PRIMARY KEY): Unique identifier for the user account.
- `full_name` (TEXT, NOT NULL): Full legal or official name of the church worker.
- `email` (TEXT, UNIQUE, NOT NULL): Lowercase unique email address used as the login identifier.
- `password_hash` (TEXT, NOT NULL): Salted bcrypt hash of the user's password; plain passwords are never stored or logged.
- `role` (TEXT, NOT NULL): User authorization role restricted strictly to `'admin'` or `'staff'`.
- `site_id` (TEXT, REFERENCES `sites(id)`): Foreign key associating the staff member with a specific church location.
- `is_active` (INTEGER, NOT NULL, DEFAULT 1): Active flag (`1` for active, `0` for deactivated). Preserves worker history without hard-deletion.
- `working_days` (TEXT, NOT NULL): JSON array of weekday strings indicating scheduled working days (e.g. `["Monday","Wednesday","Friday"]`).
- `start_time` (TEXT, NOT NULL): Daily shift starting time in 24-hour format (`HH:MM`) in Africa/Lagos timezone (e.g. `"08:00"`).
- `grace_minutes` (INTEGER, NOT NULL, DEFAULT 15): Number of permissible minutes after `start_time` before an attendance clock-in is flagged late.
- `created_at` (TEXT, NOT NULL): ISO UTC timestamp when the user was created.
- `updated_at` (TEXT, NOT NULL): ISO UTC timestamp when the user profile or status was last updated.

### Table 3: `attendance`
Stores attendance clock-in and clock-out logs. Created in this round for future clock-in operations; no screens or endpoints write to it in r1.0.
- `id` (TEXT, PRIMARY KEY): Unique identifier for the attendance record.
- `user_id` (TEXT, NOT NULL, REFERENCES `users(id)`): Foreign key identifying the staff member.
- `site_id` (TEXT, NOT NULL, REFERENCES `sites(id)`): Foreign key identifying the church site.
- `work_date` (TEXT, NOT NULL): Calendar date of the work shift (`YYYY-MM-DD`).
- `clock_in_at` (TEXT): ISO UTC timestamp of the clock-in event.
- `clock_out_at` (TEXT): ISO UTC timestamp of the clock-out event.
- `clock_in_latitude` (REAL): Phone GPS latitude recorded at clock-in.
- `clock_in_longitude` (REAL): Phone GPS longitude recorded at clock-in.
- `clock_in_accuracy_m` (REAL): Phone GPS horizontal accuracy in metres at clock-in.
- `clock_in_within_geofence` (INTEGER): Integer boolean (`1` or `0`) verifying whether clock-in was within church geofence radius.
- `clock_out_latitude` (REAL): Phone GPS latitude recorded at clock-out.
- `clock_out_longitude` (REAL): Phone GPS longitude recorded at clock-out.
- `clock_out_accuracy_m` (REAL): Phone GPS horizontal accuracy in metres at clock-out.
- `clock_out_within_geofence` (INTEGER): Integer boolean (`1` or `0`) verifying whether clock-out was within church geofence radius.
- `total_hours` (REAL): Computed total work hours for the shift.
- `created_at` (TEXT, NOT NULL): ISO UTC timestamp when the attendance record was logged.

---

## 5. Server-Side Role Guard Verification Evidence
To prove that server-side role guarding refuses non-admin callers, the following verification test was executed:
1. An administrator session token was acquired by logging in with `admin@csaa.church`.
2. A temporary staff user (`emeka.staff@csaa.church`, role: `staff`) was created via `POST /api/admin/users`.
3. The staff user authenticated via `POST /api/auth/login` and received a valid bearer session token (`f4aad22e-59ea-4d3d-96e7-9eb37cbc2380`).
4. The staff caller attempted to access the admin endpoint `GET /api/admin/users`.
   - **HTTP Status Code Received**: `403 Forbidden`
   - **Response Payload**:
     ```json
     {
       "error": "Forbidden: Admin role required",
       "code": "ADMIN_ROLE_REQUIRED"
     }
     ```
5. The staff caller attempted to modify the primary church location via `PUT /api/admin/sites/site_primary`.
   - **HTTP Status Code Received**: `403 Forbidden`
   - **Response Payload**:
     ```json
     {
       "error": "Forbidden: Admin role required",
       "code": "ADMIN_ROLE_REQUIRED"
     }
     ```
6. The temporary staff user was removed from the database to restore the exact requirement of having exclusively ONE seeded admin user.

---

## 6. Asset Inventory (Strict Binary Guard Compliant)
- **Inspection Command**: `find . -type f \( -name "*.png" -o -name "*.jpg" -o -name "*.jpeg" -o -name "*.webp" -o -name "*.svg" -o -name "*.ico" \) -not -path "*/node_modules/*" -not -path "*/dist/*"`
- **Total Image / Icon Files Found in Repository**: `0`
- **Files Under `/public/**` Read, Written, or Modified**: `0` (untouched; strictly guarded)
- All UI icons are rendered dynamically via code using `lucide-react` vector components. No binary raster or vector files were added, read, or transformed.
