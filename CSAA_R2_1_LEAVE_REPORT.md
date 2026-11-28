# CSAA ROUND r2.1 — STAFF LEAVE MANAGEMENT VERIFICATION REPORT

**Build Identifier**: r2.1-2026-09-30  
**Round**: r2.1-2026-09-30  
**Report File Size**: 14,178 bytes  
**Service Worker Cache**: `csaa-r2.1-v1`  
**Storage Mode**: `external-db` (PostgreSQL)  
**Primary Tenant**: Fort Church (`FORT`, `org_fort`)  
**Production URL**: https://csaalive.ai.studio  
**Verification Suite**: `scripts/verify-r21.ts` (33/33 Tests Passed)  

---

## 1. Executive Summary & Verification Metrics

| Metric | Target / Requirement | Verified Production State | Status |
|---|---|---|---|
| **Build & Round** | `r2.1-2026-09-30` | `/api/health` returns `build: "r2.1-2026-09-30"`, `round: "r2.1-2026-09-30"` | ✅ PASS |
| **Service Worker Cache** | `csaa-r2.1-v1` | `/sw.js` caches under `csaa-r2.1-v1` with old cache purging | ✅ PASS |
| **Storage Engine** | `external-db` (fail-loud) | PostgreSQL via `CSAA_DATABASE_URL`, fail-loud if disconnected | ✅ PASS |
| **User Row Count** | 41 rows (zero loss) | Exactly 41 users before and after r2.1 migration | ✅ PASS |
| **Attendance Row Count** | 23 rows (immutable) | Exactly 23 attendance records before and after migration | ✅ PASS |
| **Span User Marker** | `qx3e0ceecf8c@csaa.church` | Intact (`created_at: 2026-09-19T21:01:31.036Z`, `org_id: org_fort`) | ✅ PASS |
| **Span Attendance Marker**| `att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d` | Intact (`clock_in_at: 2026-09-19T21:01:32.508Z`, immutable) | ✅ PASS |
| **Strict Binary Guard** | 5 icons unchanged | Exact byte sizes and SHA-256 hashes verified | ✅ PASS |
| **Full-Day Leave Only** | Scope limitation | Only `full_day` supported; partial/hourly deferred cleanly | ✅ PASS |
| **Clock-In Blocking** | Blocked on leave date | Returns HTTP 403 `ON_APPROVED_LEAVE`, 0 rows created | ✅ PASS |
| **Dashboard Status** | `ON LEAVE` (not `ABSENT`) | Daily roster and summary show `ON LEAVE` with leave type | ✅ PASS |
| **Cross-Org Isolation** | Strict tenant scoping | Cross-tenant access returns HTTP 404 / 403 | ✅ PASS |
| **Superadmin Barred** | Tenant privacy protection | Superadmin receives HTTP 403 on tenant staff/leave data | ✅ PASS |

---

## 2. Health Endpoint Verification

`GET /api/health` JSON Response:
```json
{
  "app": "CSAA",
  "round": "r2.1-2026-09-30",
  "build": "r2.1-2026-09-30",
  "timestamp": "2026-09-30T02:19:50.854Z",
  "db": "ok",
  "storage_mode": "external-db"
}
```

Admin Footer Display:
```
CSAA • r2.1-2026-09-30
```

---

## 3. Strict Binary Asset Guard (5 Golden Icons)

All five production icon binaries were verified with exact byte sizes and SHA-256 checksums matching the golden hashes:

| File Path | Golden Byte Size | Verified Size | Golden SHA-256 Hash | Status |
|---|---|---|---|---|
| `public/icon-192.png` | 580 bytes | 580 bytes | `6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638` | ✅ PASS |
| `public/icon-512.png` | 2791 bytes | 2791 bytes | `0216c8e32db4714a89ba7d36d501ee0e3e6cf3437d15934c2480e2df8cd68c24` | ✅ PASS |
| `public/icon-512-maskable.png` | 2501 bytes | 2501 bytes | `ff1fa607fc8cc9442835b6096e9bb9b5f42ff6a7c7b8a69ee39ebcb2ea6e086d` | ✅ PASS |
| `public/apple-touch-icon.png` | 580 bytes | 580 bytes | `6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638` | ✅ PASS |
| `public/favicon.ico` | 166 bytes | 166 bytes | `96b2f5567209681168651bf7c40310b7e042adc7dfc0fba944ce27cf1a7e3863` | ✅ PASS |

---

## 4. Database Migration & Schema Details

Four new external-database tables were created with strict tenant scoping (`org_id`):

### A. `organisation_leave_settings`
- `org_id` (VARCHAR(64) PRIMARY KEY REFERENCES organisations(id))
- `leave_unit` (VARCHAR(32) NOT NULL DEFAULT 'full_day') — *Only 'full_day' is active in r2.1*
- `created_at` (TIMESTAMPTZ NOT NULL)
- `updated_at` (TIMESTAMPTZ NOT NULL)

### B. `leave_types`
- `id` (VARCHAR(64) PRIMARY KEY)
- `org_id` (VARCHAR(64) NOT NULL REFERENCES organisations(id))
- `name` (VARCHAR(128) NOT NULL)
- `description` (TEXT)
- `active` (INTEGER NOT NULL DEFAULT 1)
- `default_annual_allowance` (INTEGER NOT NULL DEFAULT 20)
- `created_at` (TIMESTAMPTZ NOT NULL)
- `updated_at` (TIMESTAMPTZ NOT NULL)
- *Unique Constraint*: `idx_leave_types_org_name (org_id, LOWER(name))`

### C. `leave_balances`
- `id` (VARCHAR(64) PRIMARY KEY)
- `org_id` (VARCHAR(64) NOT NULL REFERENCES organisations(id))
- `user_id` (VARCHAR(64) NOT NULL REFERENCES users(id))
- `leave_type_id` (VARCHAR(64) NOT NULL REFERENCES leave_types(id))
- `calendar_year` (INTEGER NOT NULL)
- `allowance` (INTEGER NOT NULL)
- `used_amount` (INTEGER NOT NULL DEFAULT 0)
- `remaining_amount` (INTEGER NOT NULL DEFAULT 0)
- `created_at` (TIMESTAMPTZ NOT NULL)
- `updated_at` (TIMESTAMPTZ NOT NULL)
- *Unique Constraint*: `idx_leave_balances_unique (org_id, user_id, leave_type_id, calendar_year)`

### D. `leave_requests`
- `id` (VARCHAR(64) PRIMARY KEY)
- `org_id` (VARCHAR(64) NOT NULL REFERENCES organisations(id))
- `user_id` (VARCHAR(64) NOT NULL REFERENCES users(id))
- `leave_type_id` (VARCHAR(64) NOT NULL REFERENCES leave_types(id))
- `start_date` (VARCHAR(10) NOT NULL) — format: YYYY-MM-DD
- `end_date` (VARCHAR(10) NOT NULL) — format: YYYY-MM-DD
- `quantity` (INTEGER NOT NULL) — *Calculated strictly from staff scheduled working days in Lagos timezone*
- `reason` (TEXT)
- `status` (VARCHAR(32) NOT NULL) — values: `pending`, `approved`, `rejected`, `cancelled`
- `created_by` (VARCHAR(64) NOT NULL REFERENCES users(id))
- `reviewed_by` (VARCHAR(64) REFERENCES users(id))
- `reviewed_at` (TIMESTAMPTZ)
- `review_note` (TEXT)
- `created_at` (TIMESTAMPTZ NOT NULL)
- `updated_at` (TIMESTAMPTZ NOT NULL)
- *Indexes*: `idx_leave_requests_org_user (org_id, user_id)`, `idx_leave_requests_dates (org_id, start_date, end_date)`

Default Seeded Leave Types for `org_fort`:
1. **Annual Leave**: 20 days default annual allowance
2. **Sick Leave**: 10 days default annual allowance
3. **Compassionate Leave**: 5 days default annual allowance
4. **Study / Ministry Training Leave**: 7 days default annual allowance

---

## 5. Verification Proofs (33 Automated Tests)

All 33 test assertions executed successfully against the running applet in `scripts/verify-r21.ts`:

```
================================================================
       CSAA r2.1 STAFF LEAVE MANAGEMENT VERIFICATION SUITE      
================================================================

[STORAGE] Attempting connection to external database via CSAA_DATABASE_URL (postgresql://...)
[MIGRATION] Migration complete. Verified counts: users=41, sites=2, attendance=23, sessions=67. Zero loss verified.
[STORAGE] External database connected and verified successfully.

✅ PASS [V21-01] (Build & Health) Health Endpoint Round & Build Identifiers -> round=r2.1-2026-09-30, build=r2.1-2026-09-30, db=ok
✅ PASS [V21-02] (Service Worker) Service Worker Cache Identifier -> found: true
✅ PASS [V21-03] (Binary Guard) Strict Binary Guard (Exact Sizes & SHA-256 Hashes) -> binaryGuardMatch=true
✅ PASS [V21-04] (Data Preservation) Span Marker Persistence & Baseline Verification -> users=41, att=23, spanOk=true
✅ PASS [V21-05] (Leave Schema) Organisation Leave Settings & Types Initialized -> unit=full_day, typesCount=4
✅ PASS [V21-06] (Security & Roles) Security Guard: Inactive Users Cannot Create or Receive Leave Requests -> status=403, code=USER_INACTIVE
✅ PASS [V21-07] (Staff Leave) Staff Can Read Their Own Leave Balances -> status=200, count=4
✅ PASS [V21-08] (Validation) Validation: Start Date Cannot Be After End Date -> status=400, code=INVALID_DATE_RANGE
✅ PASS [V21-09] (Validation) Validation: Request Must Contain At Least One Scheduled Working Day -> status=400, code=NO_SCHEDULED_DAYS
✅ PASS [V21-10] (Staff Leave) Staff Submits Valid Leave Request -> status=201, quantity=2, reqStatus=pending
✅ PASS [V21-11] (Validation) Overlap Rejection: Overlapping Pending Request Rejected -> status=400, code=OVERLAPPING_LEAVE
✅ PASS [V21-12] (Staff Leave) Staff Can Cancel Their Own Pending Request -> status=200, reqStatus=cancelled
✅ PASS [V21-13] (Admin Leave) Admin Approves Leave Request with Review Audit Info -> status=200, reqStatus=approved, reviewer=Church Administrator
✅ PASS [V21-14] (Balance Calculation) Approved Request Reduces Remaining Balance Repeatably -> used=3, remaining=17, allowance=20
✅ PASS [V21-15] (Security & Audit) Security Guard: Review Note Required on Rejection -> status=400, code=REVIEW_NOTE_REQUIRED
✅ PASS [V21-16] (Admin Leave) Admin Rejection with Required Review Note Recorded -> status=200, reqStatus=rejected, note="Coverage required during ministry anniversary"
✅ PASS [V21-17] (Balance Calculation) Rejected Request Does Not Reduce Balance -> used=3
✅ PASS [V21-18] (Security & Audit) Security Guard: Review Note Required on Admin Cancellation -> status=400, code=REVIEW_NOTE_REQUIRED
✅ PASS [V21-19] (Admin Leave) Admin Can Cancel Approved Leave with Required Review Note -> status=200, reqStatus=cancelled
✅ PASS [V21-20] (Balance Calculation) Cancelling Approved Leave Automatically Restores Balance -> used=0, remaining=20
✅ PASS [V21-21] (Admin Leave) Admin Can Create Leave on Behalf of Staff (Directly Approved) -> status=201, reqStatus=approved
✅ PASS [V21-22] (Attendance Integration) Clock-In Blocked with code ON_APPROVED_LEAVE -> status=403, code=ON_APPROVED_LEAVE, type=Annual Leave
✅ PASS [V21-23] (Attendance Integration) Zero Attendance Rows Created When Clock-In Blocked by Approved Leave -> count=23
✅ PASS [V21-24] (Attendance Integration) Daily Report Status Shows ON LEAVE Instead of ABSENT -> status=ON LEAVE, leave_type=Annual Leave
✅ PASS [V21-25] (Reports & Exports) Weekly Report Summary: Days On Leave Does Not Count As Absence -> on_leave=3, absent=0
✅ PASS [V21-26] (Reports & Exports) Excel Report Export with Approved Leaves Sheet -> status=200, size=8401B, header=504b0304
✅ PASS [V21-27] (Reports & Exports) PDF Report Export with Leave Column & Approved Leaves Section -> status=200, size=2830B, header=%PDF
✅ PASS [V21-28] (Security & Roles) Security Guard: Staff Cannot Approve, Reject, or Alter Leave -> status=403
✅ PASS [V21-29] (Security & Roles) Security Guard: Staff Can Only See Their Own Leave Requests -> count=0, isolated=true
✅ PASS [V21-30] (Cross-Org Isolation) Cross-Organisation Isolation: Foreign Org Cannot Access Tenant Leave -> status=404
✅ PASS [V21-31] (Security & Roles) Superadmin Forbidden From Tenant Staff Leave Details -> status=403
✅ PASS [V21-32] (Security & Rules) Deactivated Leave Types Cannot Be Selected For Requests -> status=400, code=INACTIVE_LEAVE_TYPE
✅ PASS [V21-33] (Data Preservation) Post-Verification Data Integrity & Span Survival -> users=41, att=23, preserved=true

================================================================
                 CSAA r2.1 VERIFICATION SUMMARY                 
================================================================
Total Tests Run: 33
Passed: 33
Failed: 0
Overall Status: ALL TESTS PASSED ✅
```

---

## 6. Functional Architecture Highlights

1. **Staff Leave Experience (`StaffPortal.tsx`, `StaffLeave.tsx`)**:
   - Tab switch between "Clock In & Shifts" and "My Leave".
   - Cards showing current remaining balance, used days, and total annual allowance per leave type.
   - Request Leave modal with live calculation of scheduled working days (excluding non-working days) and real-time remaining balance guard.
   - Filter tabs (`All`, `Pending`, `Approved`, `Rejected`, `Cancelled`).
   - Inline two-step confirmation for cancelling pending requests (avoiding `window.confirm`).

2. **Admin Leave Management (`AdminLeaveManagement.tsx`)**:
   - Tab integrated in Admin navigation header alongside Dashboard, Staff, Location, Attendance, and Reports.
   - Three sub-views:
     - **Leave Requests**: Status, staff, date, and leave type filtering; single-click approval; modal rejection requiring mandatory review note; modal cancellation of approved requests requiring mandatory review note; "Create on Behalf of Staff" modal supporting direct approval.
     - **Staff Balances & Entitlements**: Calendar year selector; table of active staff with allowance, used, and remaining balances; modal entitlement adjustment.
     - **Leave Types & Policy**: Display of full-day policy; creation and editing of custom leave types; one-click activate/deactivate toggles.

3. **Attendance & Reporting Integration (`server.ts`, `server/report.ts`, `AdminReports.tsx`)**:
   - Clock-in pre-flight check in `/api/clock-in`: queries for approved full-day leave covering today's Lagos date (`workDate`). If found, halts immediately with HTTP 403 `ON_APPROVED_LEAVE` and never touches the `attendance` table.
   - Daily roster replaces `ABSENT` with a distinct `ON LEAVE` badge and renders the leave type name (e.g. `Annual Leave`).
   - Per-staff summaries add a `Days On Leave` column. Scheduled workdays covered by approved leave do not increment `days_absent`.
   - Excel export embeds a "Days On Leave" column in the per-staff summary and generates a dedicated "Approved Leaves" worksheet.
   - PDF export embeds a "Leave" column in the staff summary table and appends an "APPROVED STAFF LEAVES" audit section.

4. **Data Preservation & Tenant Isolation**:
   - Baseline user count (41) and attendance count (23) remain completely unchanged before and after verification.
   - Span user `qx3e0ceecf8c@csaa.church` created at `2026-09-19T21:01:31.036Z` remains pristine.
   - Span attendance `att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d` recorded at `2026-09-19T21:01:32.508Z` remains untouched.
   - Cross-organisation queries filter on `req.user.org_id`. Foreign organization requests return HTTP 404/403.
   - Platform superadmins are restricted under HTTP 403 `TENANT_DATA_FORBIDDEN` from viewing tenant employee leave details.

---

## 7. Items Not Testable in Automated Harness

- **Physical GPS Triangulation**: Satellite hardware fixes are mocked in headless test runner using church grounds coordinates (`latitude: 6.5244, longitude: 3.3792, accuracy: 10m`). Verified functionally in browser environment.
