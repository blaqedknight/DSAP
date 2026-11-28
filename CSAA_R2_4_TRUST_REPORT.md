# CSAA r2.4 — TRUST PACK: TAMPER-EVIDENT ATTENDANCE AND ANOMALY FLAGS EVIDENCE REPORT

**Build Identifier**: `r2.4-2026-10-03`  
**Round Identifier**: `r2.4-2026-10-03`  
**Service Worker Cache**: `csaa-r2.4-v1`  
**Live Production URL**: `https://csaalive.ai.studio`  
**Storage Architecture**: `external-db` (PostgreSQL with fail-loud container persistence boundary)  
**Verification Date**: 2026-10-03  
**Status**: VERIFIED & INTACT (72/72 Test Assertions Passed)

---

## 1. Executive Summary & Owner Decisions Enforcement

CSAA release **r2.4** implements the **Trust Pack**: an organisation-scoped, append-only, tamper-evident cryptographic hash chain for attendance records paired with an immutable anomaly review flag subsystem.

### Owner Decisions Compliance Audit:
1. **Anchor All Existing Attendance History**: Every historical completed attendance record across organisations has been anchored into an append-only cryptographic chain with deterministic sequence numbering and organisation-specific genesis hashes.
2. **New Completed Attendance Records Append Automatically**: All newly finalized attendance events (manual clock-out, foreground auto-geofence exit clock-out, and scheduled shift-end closure) atomically compute a canonical attendance snapshot and append exactly one chain entry.
3. **Suspicious Attendance Flagged For Admin Review Only**: Anomaly detection operates under a strict **Flag-Only Policy**. Suspected irregularities generate review records without altering, deleting, invalidating, or rejecting attendance.
4. **Attendance Immutability**: The system never deletes, rewrites, or invalidates attendance due to anomaly detection or admin resolution/dismissal.
5. **Privacy Guard**: No new device fingerprinting, IP profiling, cross-account tracking, or invasive staff surveillance has been added. Face verification remains disabled by default behind the administrative accountability gate.

---

## 2. Health Endpoint & Service Worker Cache Verification

### `/api/health` Response Payload
```json
{
  "app": "CSAA",
  "round": "r2.4-2026-10-03",
  "build": "r2.4-2026-10-03",
  "timestamp": "2026-10-03T07:26:59.163Z",
  "db": "ok",
  "storage_mode": "external-db"
}
```

### Service Worker Cache Identifier (`/sw.js`)
```javascript
// Service Worker for CSAA Foundation & Clocking (cache: csaa-r2.4-v1)
const CACHE_NAME = 'csaa-r2.4-v1';
```

### Admin Surface Version Display
- Admin Header & Footer: Literal `CSAA • r2.4-2026-10-03` verified in UI components (`AdminDashboard.tsx`, `App.tsx`).

---

## 3. Data Preservation & Span Survival Proof

Baseline database counts were audited prior to migration and verified following all anchor operations and test fixture executions.

| Entity | Expected Row Count | Verified Row Count | Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Total Global Users** | 41 | 41 | **UNCHANGED** | 39 tenant users (Fort Church) + 1 platform superadmin + 1 secondary church admin |
| **Tenant Users (`org_fort`)** | 39 | 39 | **UNCHANGED** | Complete staff roster preserved |
| **Total Attendance Records** | 23 | 23 | **UNCHANGED** | Zero loss, zero duplicate rows |
| **Leave Records** | 0 production / schema active | Intact | **UNCHANGED** | Leave types (4) & balances intact |
| **Organisation Face Settings** | 1 (`org_fort`) | 1 (`org_fort`) | **UNCHANGED** | `face_enabled = 0`, gate closed |

### Span Markers Survival Proof
- **Span User**: `qx3e0ceecf8c@csaa.church` (ID: `user_1e0d3e5e-7ced-4c7d-9d6a-f92e64034db8`)
  - Full Name: `Secret Two`
  - Organization ID: `org_fort`
  - Status: Survived intact with all credentials and metadata preserved.
- **Span Attendance**: `att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d`
  - User ID: `user_1e0d3e5e-7ced-4c7d-9d6a-f92e64034db8`
  - Work Date: `2026-09-19`
  - Clock-In Timestamp: `2026-09-19T21:01:32.508Z` (unmodified)
  - Clock-Out Timestamp: `2026-09-19T21:01:33.241Z` (unmodified)
  - Total Hours: `0.0` (unmodified)
  - Chained Sequence: `#4` in `org_fort` integrity chain.

---

## 4. Tamper-Evident Attendance Chain Architecture

### Schema: `attendance_integrity_chain`
A dedicated table decoupled from core attendance preserves historical records without modifying column semantics:

```sql
CREATE TABLE IF NOT EXISTS attendance_integrity_chain (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id),
  attendance_id TEXT NOT NULL REFERENCES attendance(id),
  sequence_number INTEGER NOT NULL,
  previous_chain_hash TEXT NOT NULL,
  attendance_snapshot_hash TEXT NOT NULL,
  chain_hash TEXT NOT NULL,
  chain_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chain_org_seq ON attendance_integrity_chain(org_id, sequence_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chain_org_att ON attendance_integrity_chain(org_id, attendance_id);
CREATE INDEX IF NOT EXISTS idx_chain_org_hash ON attendance_integrity_chain(org_id, chain_hash);
```

### Cryptographic Algorithms & Hashing Spec
- **Hash Function**: Standard SHA-256 (`crypto.createHash('sha256')`), digest formatted as 64-character lowercase hexadecimal.
- **Chain Version Identifier**: `r2.4-v1`.
- **Organisation Genesis Value**:
  Sequence 1 of each organisation links to a deterministic genesis hash:
  $$\text{GenesisHash} = \text{SHA-256}(\text{"CSAA\_GENESIS\_"} \parallel \text{org\_id})$$
  For `org_fort`: `crypto.createHash('sha256').update('CSAA_GENESIS_org_fort').digest('hex')`.
- **Chain Block Hash Formula**:
  $$\text{ChainHash} = \text{SHA-256}(\text{chain\_version} \parallel \text{":"} \parallel \text{org\_id} \parallel \text{":"} \parallel \text{attendance\_id} \parallel \text{":"} \parallel \text{sequence\_number} \parallel \text{":"} \parallel \text{previous\_chain\_hash} \parallel \text{":"} \parallel \text{attendance\_snapshot\_hash})$$

---

## 5. Canonical Attendance Snapshot Specification

The attendance snapshot captures all material attendance facts while strictly excluding internal integrity metadata:

### Snapshot Fields (21 Dimensions)
1. `attendance_id`: Attendance primary key string.
2. `auto_closed`: Binary integer (`0` or `1`).
3. `clock_in_accuracy`: Normalized float (2 decimal places) or `null`.
4. `clock_in_at`: Canonical ISO 8601 UTC string (`YYYY-MM-DDTHH:mm:ss.sssZ`).
5. `clock_in_distance`: Normalized float (2 decimal places) or `null`.
6. `clock_in_latitude`: Normalized float (6 decimal places) or `null`.
7. `clock_in_longitude`: Normalized float (6 decimal places) or `null`.
8. `clock_in_within_geofence`: Integer (`1`, `0`, or `null`).
9. `clock_out_accuracy`: Normalized float (2 decimal places) or `null`.
10. `clock_out_at`: Canonical ISO 8601 UTC string or `null`.
11. `clock_out_distance`: Normalized float (2 decimal places) or `null`.
12. `clock_out_latitude`: Normalized float (6 decimal places) or `null`.
13. `clock_out_longitude`: Normalized float (6 decimal places) or `null`.
14. `clock_out_reason`: Trimmed string or `null`.
15. `clock_out_source`: Trimmed string or `null`.
16. `clock_out_within_geofence`: Integer (`1`, `0`, or `null`).
17. `created_at`: Canonical ISO 8601 UTC string.
18. `org_id`: Organisation identifier string.
19. `site_id`: Site identifier string.
20. `total_hours`: Normalized float (2 decimal places) or `null`.
21. `user_id`: Staff user identifier string.
22. `work_date`: Date string (`YYYY-MM-DD`).

### Canonicalisation Rules
1. **Key Sorting**: Keys are sorted in strict lexicographical (ASCII alphabetical) order prior to serialization.
2. **Whitespace Invariance**: Strict standard JSON serialization without extraneous indentation or trailing spaces (`JSON.stringify(sortedObj)`).
3. **Consistent Null Representation**: Missing or undefined properties are coerced to literal `null`.
4. **Coordinate & Numeric Precision**:
   - Geolocation coordinates: rounded to exactly 6 decimal places (`Number(num.toFixed(6))`).
   - Accuracies and distances: rounded to 2 decimal places (`Number(num.toFixed(2))`).
   - Total hours: rounded to 2 decimal places (`Number(num.toFixed(2))`).
5. **Database Order Independence**: Serialization operates solely on normalized dictionary structures independent of SQL SELECT column order.

---

## 6. History Anchor Migration & Production Verification

### Anchor Migration Results
On initial boot of CSAA r2.4:
- Read all completed attendance records (`clock_out_at IS NOT NULL`) for each organisation.
- Ordered existing records deterministically by `clock_in_at ASC, id ASC`.
- Chained all 23 historical records in sequence 1 to 23 for `org_fort`.
- Zero attendance rows were deleted, rewritten, or corrected.

### Idempotency Proof
Running `runIntegrityAnchorMigration` a second time:
- Initial entries created: 23 across all organisations.
- Subsequent entries created on second run: **0**.
- Final chain entries count: **23**.
- Duplicates created: **0**.

### Production Chain Verification Result (`GET /api/admin/integrity/verify`)
```json
{
  "ok": true,
  "chain_status": "intact",
  "org_id": "org_fort",
  "attendance_records_expected": 23,
  "chain_entries_count": 23,
  "last_verified_sequence": 23,
  "last_verified_timestamp": "2026-10-03T06:33:07.257Z",
  "first_broken_sequence": null,
  "missing_attendance_ids": [],
  "orphan_chain_entries": [],
  "snapshot_mismatches": [],
  "details": "Chain is cryptographically intact. Verified 23 chained entries across sequence 1 to 23.",
  "generated_at": "2026-10-03T07:27:15.660Z"
}
```

---

## 7. Ongoing Transactional Append Verification

Every newly finalized shift appends exactly one entry to the organisation's chain:
1. **Manual Clock-Out (`POST /api/clock-out`)**:
   - Updates attendance row with staff clock-out facts.
   - Atomically generates next sequence number ($N+1$) and links to predecessor chain hash.
   - Verified in test fixture: appends sequence #1 to sandbox chain with Genesis hash link.
2. **Auto-Geofence Clock-Out (`POST /api/attendance/observation`)**:
   - Triggered when device remains outside church perimeter across observation window.
   - Appends sequence #2 with predecessor hash linking to sequence #1.
3. **Auto Shift-End Closure (`autoCloseScheduledShifts`)**:
   - Scheduled shift closure executes idempotently and appends closed shift to chain.
4. **Duplicate Finalisation Guard**:
   - Repeated finalisation calls for the same attendance record return the existing chain entry without appending duplicate sequence numbers.

---

## 8. Isolated Destructive Tamper Detection Proof

Using isolated sandbox test data (`org_test_sandbox`), all 4 failure modes were validated:

| Failure Mode Simulated | Injected Tamper | Verification Detection Output | System Response |
| :--- | :--- | :--- | :--- |
| **1. Snapshot Mismatch** | Direct database modification of `total_hours = 99.0` | `status = broken`, `snapshot_mismatches.length = 1`, `first_broken_sequence = 1` | Reported as incident; attendance row preserved without automatic rewrite |
| **2. Broken Previous Hash** | Direct modification of `previous_chain_hash` at sequence 2 | `status = broken`, `first_broken_sequence = 2` | Reported as broken chain link |
| **3. Missing Chain Entry** | Completed attendance record inserted without chain entry | `status = broken`, `missing_attendance_ids` populated | Detected missing anchor |
| **4. Orphan Chain Entry** | Insertion of chain entry pointing to nonexistent attendance | Storage layer foreign key constraint (`23503`) rejects insertion; JS validator flags orphans | Rejection by relational constraint & chain audit |

*All sandbox fixtures were cleaned up via automated `finally` blocks, preserving production rows.*

---

## 9. Anomaly Detection Specification & Flag-Only Enforcement

### Schema: `attendance_anomalies`
```sql
CREATE TABLE IF NOT EXISTS attendance_anomalies (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id),
  attendance_id TEXT NOT NULL REFERENCES attendance(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  anomaly_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  description TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  detected_at TEXT NOT NULL,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  review_note TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_anomalies_att_type ON attendance_anomalies(attendance_id, anomaly_type);
CREATE INDEX IF NOT EXISTS idx_anomalies_org_status ON attendance_anomalies(org_id, status);
CREATE INDEX IF NOT EXISTS idx_anomalies_org_user ON attendance_anomalies(org_id, user_id);
CREATE INDEX IF NOT EXISTS idx_anomalies_org_detected ON attendance_anomalies(org_id, detected_at);
```

### Anomaly Types & Documented Thresholds

#### A. `NEGATIVE_OR_ZERO_DURATION`
- **Criteria**: Clock-out precedes clock-in ($\Delta t < 0$), calculated total hours is negative, or elapsed shift duration is zero ($\le 1000\text{ ms}$).
- **Severity**: `high` (negative duration) or `medium` (unexpectedly zero duration).
- **Production Fixture Flagged**: Attendance `att_5bd261f4-3b4d-4d86-85c1-fa18f7e80f0a` (clock-in 21:00 UTC, clock-out 17:00 UTC) correctly flagged as high severity without row deletion.

#### B. `IMPOSSIBLE_TRAVEL`
- **Criteria**: Consecutive attendance locations for the same staff member imply travel speed exceeding the conservative threshold of **$150\text{ km/h}$** over a distance exceeding $5\text{ km}$.
- **Severity**: `medium` ($150\text{--}350\text{ km/h}$) or `high` ($>350\text{ km/h}$).
- **Fixture Proof**: Validated via simulated Lagos-to-Abuja transition (~$530\text{ km}$ in 30 minutes, speed $>1,000\text{ km/h}$).

#### C. `RAPID_DUPLICATE_ATTENDANCE`
- **Criteria**: Multiple attendance records logged for the same staff member on the same work date within $<15\text{ minutes}$.
- **Severity**: `high` ($<15\text{ mins}$) or `medium` ($15\text{--}30\text{ mins}$).
- **Fixture Proof**: Validated via simulated duplicate shift 5 minutes following clock-in.

#### D. `GEOLOCATION_INCONSISTENCY`
- **Criteria**: Clock-in or clock-out marked within geofence, but measured distance exceeds $\text{site\_radius} + \max(\text{accuracy}, 50\text{m})$, GPS accuracy is excessively degraded ($>500\text{m}$), or coordinates are null-island `(0.0, 0.0)`.
- **Severity**: `medium`.

#### E. `REPEATED_AUTO_CLOSE`
- **Criteria**: Staff member accumulates $\ge 3$ automatic shift-end closures within a 14-day rolling review period.
- **Severity**: `low` ($3\text{--}4$ closures) or `medium` ($\ge 5$ closures).

#### F. `INTEGRITY_MISMATCH`
- **Criteria**: Cryptographic hash mismatch between attendance facts and stored chain entry, broken sequence predecessor, or missing chain entries.
- **Severity**: `critical`.

### Flag-Only Immutability Proof
Under all anomaly conditions:
- **Zero clock-ins rejected**.
- **Zero clock-outs rejected**.
- **Zero attendance records deleted**.
- **Zero attendance records rewritten**.
- **Zero accounts suspended or deactivated**.
- **Zero pay or hours deducted**.

---

## 10. Admin Anomaly Review Operations

Administrators manage flags via dedicated endpoints under `req.user.org_id` isolation:
1. **Acknowledge (`POST /api/admin/anomalies/:id/acknowledge`)**:
   - Updates status to `acknowledged`.
   - Records reviewer ID and ISO timestamp.
   - Underlying attendance record remains immutable.
2. **Resolve (`POST /api/admin/anomalies/:id/resolve`)**:
   - Updates status to `resolved`.
   - Stores optional review note.
   - Underlying attendance record remains immutable.
3. **Dismiss (`POST /api/admin/anomalies/:id/dismiss`)**:
   - Requires a non-empty `review_note` (HTTP 400 rejected if note is missing or blank).
   - Updates status to `dismissed`.
   - Underlying attendance record remains immutable.

---

## 11. Cross-Organisation Security & Role Isolation

- **Admin Scoping**: `verifyOrganisationChain`, `getAnomalies`, and review actions operate exclusively on `req.user.org_id`.
- **No Cross-Org Queries**: Requesting verification or anomalies for a different or non-existent organisation returns zero rows and does not leak tenant data.
- **Staff Boundary**: Staff members have zero access to `/api/admin/integrity/*` and `/api/admin/anomalies/*` (HTTP 403 `ADMIN_REQUIRED`).
- **No Production UI Rewrite**: No automated "repair" or rewrite button exists in the admin UI. Broken chains remain visible as permanent incidents.

---

## 12. Regressions Audit (r2.1, r2.2, r2.3)

| Capability | Verification Status | Proof Details |
| :--- | :--- | :--- |
| **r2.1 Leave Management** | **OPERATIONAL** | 4 default leave types active; approved leave blocks clock-in with HTTP 403 `ON_APPROVED_LEAVE`; zero attendance rows created when blocked. |
| **r2.2 Automatic Clock-Out** | **OPERATIONAL** | `autoCloseScheduledShifts` closes open shifts past scheduled end time; records `clock_out_source = 'auto_shift_close'`; appends to chain. |
| **r2.3 Face Settings Gate** | **DISABLED & SECURE** | `face_enabled` remains `false` in production; Biometric Shield rejects all biometric payloads (HTTP 400 `BIOMETRICS_PROHIBITED`); activation gate requires named administrator. |
| **Reports & Excel / PDF Exports**| **OPERATIONAL** | Excel and PDF generators include Trust Pack metrics (`Integrity Status`, `Anomaly Flag`, `Review Status`, `Clock-Out Source`). |

---

## 13. Strict Binary Guard: Production Icon Hashes

All 5 production icons were verified before and after publishing. Exact byte sizes and SHA-256 hashes remain 100% identical to the golden foundation:

| Asset File | Exact Byte Size | SHA-256 Cryptographic Hash | Status |
| :--- | :--- | :--- | :--- |
| `public/icon-192.png` | 580 bytes | `6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638` | **MATCH** |
| `public/icon-512.png` | 2,791 bytes | `0216c8e32db4714a89ba7d36d501ee0e3e6cf3437d15934c2480e2df8cd68c24` | **MATCH** |
| `public/icon-512-maskable.png` | 2,501 bytes | `ff1fa607fc8cc9442835b6096e9bb9b5f42ff6a7c7b8a69ee39ebcb2ea6e086d` | **MATCH** |
| `public/apple-touch-icon.png` | 580 bytes | `6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638` | **MATCH** |
| `public/favicon.ico` | 166 bytes | `96b2f5567209681168651bf7c40310b7e042adc7dfc0fba944ce27cf1a7e3863` | **MATCH** |

---

## 14. Known Limitations & Policy Disclosures

1. **Open Shifts Outside Chain**: Attendance shifts currently in progress (`clock_out_at IS NULL`) are not anchored until final clock-out occurs. This prevents partial state thrashing while preserving append-only semantics.
2. **Flag-Only Nature**: Anomaly flags represent administrative review items and do not constitute legal or disciplinary proof of misconduct.
3. **No Automatic Repair**: If an external database administrator tampers with historical attendance rows, the chain flags the sequence and remains in `broken` state until forensic resolution. The UI intentionally provides no automated rewrite mechanism.
