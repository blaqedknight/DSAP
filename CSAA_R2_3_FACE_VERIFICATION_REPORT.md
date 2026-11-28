# CSAA ROUND r2.3 — ON-DEVICE FACE VERIFICATION EVIDENCE REPORT

**Build Identifier**: r2.3-2026-10-02  
**Round**: r2.3-20  
**Service Worker Cache**: `csaa-r2.3-v1`  
**Storage Mode**: `external-db` (PostgreSQL)  
**Primary Tenant**: Fort Church (`FORT`, `org_fort`)  
**Production URL**: https://csaalive.ai.studio  
**Verification Suite**: `scripts/verify-r23.ts` (27/27 Tests Passed)  
**Timestamp**: 2026-10-03T06:19:04.331Z  

---

## 1. Executive Summary & Verification Metrics

CSAA Round r2.3 introduces **On-Device Face Verification, Disabled Until Church Activation**. The architecture enforces absolute biometric privacy: all camera frames, face detection, and template matching occur strictly on the staff member's local device browser. The church server, cloud PostgreSQL database, backups, reports, and logs never receive, store, or process face images, embeddings, or biometric templates.

The feature is deployed **disabled by default** (`face_enabled = 0`, `face_accountable_person_name = null`). It cannot be enabled until the church organisation names an accountable church administrator, confirms the explicit staff opt-in consent policy, and establishes the voluntary refusal alternative (password + geofence + spot checks).

| Requirement / Scope Item | Contract Target | Production State Verified | Status |
|---|---|---|---|
| **Build & Round** | `r2.3-2026-10-02` / `r2.3-20` | `/api/health` returns `build: "r2.3-2026-10-02"`, `round: "r2.3-20"` | ✅ PASS |
| **Service Worker Cache** | `csaa-r2.3-v1` | `/sw.js` registers `csaa-r2.3-v1` with legacy cache purging | ✅ PASS |
| **Storage Engine** | `external-db` | PostgreSQL via `CSAA_DATABASE_URL` | ✅ PASS |
| **Default Production State** | Disabled by default | `face_enabled: false`, `face_accountable_person_name: null` | ✅ PASS |
| **Activation Gate** | Accountable name required | Cannot activate with empty, whitespace, or generic placeholders | ✅ PASS |
| **Biometric Shield** | Strict device-only | Payloads with biometric fields rejected with HTTP 400 `BIOMETRICS_PROHIBITED` | ✅ PASS |
| **Device Key Architecture**| ECDSA P-256 SPKI | Server stores public key & device key ID only; private key non-exportable on device | ✅ PASS |
| **Challenge Nonce** | 90s single-use | Server challenge nonce signed locally; replay attacks rejected | ✅ PASS |
| **Refusal Alternative** | Password + Geofence | Staff who decline face verification clock in with `verification_method: password_geofence` | ✅ PASS |
| **Geofence Priority** | Geofence never bypassed | Face match outside church boundary rejected with HTTP 403 `OUTSIDE_GEOFENCE` | ✅ PASS |
| **Staff Controls** | Revoke & Re-enrol | Staff can delete local template and revoke server device key at any time | ✅ PASS |
| **Admin Controls** | Audit & Revoke | Admins view non-biometric enrolment metadata and can revoke staff device keys | ✅ PASS |
| **Deactivation Hook** | Key auto-revocation | Deactivating staff account automatically revokes all enrolled device keys | ✅ PASS |
| **Superadmin Shield** | Zero metadata access | Platform superadmin barred from reading tenant staff face credentials (403) | ✅ PASS |
| **Data Preservation** | Zero data loss | 41 global users, 39 Fort Church users, 23 historical attendance rows intact | ✅ PASS |
| **Span Markers** | Intact | User `qx3e0ceecf8c@csaa.church` and attendance `att_e9724b74` identical | ✅ PASS |
| **Binary Icon Guard** | 5 icons unchanged | Exact byte sizes and golden SHA-256 checksums verified | ✅ PASS |

---

## 2. Health Endpoint & Service Worker

### Health Endpoint (`GET /api/health`)
```json
{
  "app": "CSAA",
  "round": "r2.3-20",
  "build": "r2.3-2026-10-02",
  "timestamp": "2026-10-03T06:19:04.331Z",
  "db": "ok",
  "storage_mode": "external-db"
}
```

### Status Endpoint (`GET /api/face/status`)
```json
{
  "ok": true,
  "face_enabled": false,
  "face_accountable_person_name": null,
  "face_policy_version": "v1.0",
  "face_refusal_method": "password_geofence_spot_checks",
  "face_template_location": "device_only",
  "notice": "Face verification is currently disabled. An accountable church administrator must be named before this feature can be activated."
}
```

---

## 3. Strict Binary Asset Guard (5 Golden Icons)

| File Path | Golden Byte Size | Verified Size | Golden SHA-256 Hash | Status |
|---|---|---|---|---|
| `public/icon-192.png` | 580 bytes | 580 bytes | `6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638` | ✅ PASS |
| `public/icon-512.png` | 2791 bytes | 2791 bytes | `0216c8e32db4714a89ba7d36d501ee0e3e6cf3437d15934c2480e2df8cd68c24` | ✅ PASS |
| `public/icon-512-maskable.png` | 2501 bytes | 2501 bytes | `ff1fa607fc8cc9442835b6096e9bb9b5f42ff6a7c7b8a69ee39ebcb2ea6e086d` | ✅ PASS |
| `public/apple-touch-icon.png` | 580 bytes | 580 bytes | `6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638` | ✅ PASS |
| `public/favicon.ico` | 166 bytes | 166 bytes | `96b2f5567209681168651bf7c40310b7e042adc7dfc0fba944ce27cf1a7e3863` | ✅ PASS |

---

## 4. Church Activation Gate & Owner Policy Architecture

### Policy Governance Rules
1. **Disabled By Default**: On deployment, `face_enabled = 0`. No camera prompt appears during normal clock-in.
2. **Accountable Person Mandate**: The activation gate refuses activation unless a real, non-placeholder accountable administrator's name is entered (e.g. "Pastor Daniel Akinwunmi"). Placeholders such as "placeholder", "test", "admin", "n/a" are strictly rejected by `isPlaceholderName()`.
3. **Explicit Opt-In**: Staff must voluntarily enrol on their own personal device.
4. **Refusal Alternative**: Staff who choose not to enrol or cannot use face verification continue clocking in using password and geofence verification with zero penalty.
5. **Device-Only Biometrics**: Face templates are stored exclusively in device IndexedDB using Web Crypto encryption. The church server never receives camera frames or templates.

---

## 5. Verification Suite Results (27/27 PASS)

Executed via `scripts/verify-r23.ts` against the live production external database:

| Test ID | Category | Test Name | Expected | Actual | Result |
|---|---|---|---|---|---|
| **V23-01** | Build & Health | Health Endpoint Round, Build & Storage Identifiers | `round: "r2.3-20", build: "r2.3-2026-10-02", storage_mode: "external-db"` | `round=r2.3-20, build=r2.3-2026-10-02, db=ok, mode=external-db` | ✅ PASS |
| **V23-02** | Service Worker | Service Worker Cache Identifier (csaa-r2.3-v1) | `csaa-r2.3-v1 present in /sw.js` | `Found csaa-r2.3-v1 in /sw.js` | ✅ PASS |
| **V23-03** | Binary Guard | Strict Binary Guard (Exact Sizes & SHA-256 Hashes) | `All 5 icons match exact golden sizes and sha256 hashes` | `binaryGuardMatch=true` | ✅ PASS |
| **V23-04** | Data Preservation | Baseline Global (41) & Tenant (39) Users, Attendance (23) and Span Markers | `users=41, fortUsers=39, attendance=23, spanUser & spanAtt intact` | `users=41, fortUsers=39, att=23, spanUser=true, spanAtt=true` | ✅ PASS |
| **V23-05** | Default State | Face Verification Disabled By Default Pending Church Activation | `face_enabled: false, face_accountable_person_name: null, notice describes pending church activation` | `face_enabled=false, accountable_name=null, notice="Face verification is currently disabled. An a..."` | ✅ PASS |
| **V23-06** | Biometric Shield | Biometric Payload Shield Blocks Biometric Data Transmission (HTTP 400) | `HTTP 400, code: BIOMETRICS_PROHIBITED, error contains strictly device-only notice` | `status=400, code=BIOMETRICS_PROHIBITED, message="Biometric data must never be transmitted to the se..."` | ✅ PASS |
| **V23-07** | Activation Gate | Admin Cannot Activate Face Verification Without Accountable Person Name | `HTTP 400, code: ACCOUNTABLE_PERSON_REQUIRED` | `status=400, code=ACCOUNTABLE_PERSON_REQUIRED` | ✅ PASS |
| **V23-08** | Activation Gate | Admin Cannot Bypass Activation Gate With Generic Placeholder ("placeholder") | `HTTP 400, code: ACCOUNTABLE_PERSON_REQUIRED` | `status=400, code=ACCOUNTABLE_PERSON_REQUIRED` | ✅ PASS |
| **V23-09** | Activation Gate | Admin Must Confirm Activation Checkbox | `HTTP 400, code: ACTIVATION_CONFIRMATION_REQUIRED` | `status=400, code=ACTIVATION_CONFIRMATION_REQUIRED` | ✅ PASS |
| **V23-10** | Enrolment Gate | Staff Enrolment Blocked While Feature Disabled for Organisation (HTTP 403) | `HTTP 403, code: FACE_VERIFICATION_DISABLED` | `status=403, code=FACE_VERIFICATION_DISABLED` | ✅ PASS |
| **V23-11** | Activation Gate | Successful Church Activation with Named Accountable Administrator | `face_enabled: true, face_accountable_person_name: "Pastor Daniel Akinwunmi"` | `face_enabled=true, accountable_name="Pastor Daniel Akinwunmi"` | ✅ PASS |
| **V23-12** | Staff Consent | Explicit Staff Consent Required Before Enrolment (HTTP 400) | `HTTP 400, code: CONSENT_REQUIRED` | `status=400, code=CONSENT_REQUIRED` | ✅ PASS |
| **V23-13** | Device Enrolment | Staff Device Enrolment Registers Public Key & Device Key ID Only | `HTTP 201, ok: true, device_key_id returned` | `status=201, device_key_id=dkey_c9895171-f6f3-424d-a83f-603b48099af0` | ✅ PASS |
| **V23-14** | Re-enrolment | Re-enrolment Automatically Revokes Previous Device Key | `Previous key marked revoked_at with revocation_reason = re_enrolled` | `revoked=true, reason=re_enrolled` | ✅ PASS |
| **V23-15** | Challenge Nonce | Short-Lived Cryptographic Nonce Generation (90s Expiry) | `HTTP 200, nonce string present, expires_in_seconds: 90` | `status=200, nonceLen=64, expires_in=90s` | ✅ PASS |
| **V23-16** | Face Clock-In | Valid Device Cryptographic Signature Records verification_method = face_on_device | `HTTP 201, verification_method: face_on_device, face_check_at recorded, device_key_id recorded` | `status=201, method=face_on_device, face_check_at=2026-10-03T06:19:02.787Z` | ✅ PASS |
| **V23-17** | Replay Protection | Used Challenge Nonce Is Rejected Immediately (Replay Blocked) | `HTTP 400, code: INVALID_CHALLENGE_NONCE` | `status=400, code=INVALID_CHALLENGE_NONCE` | ✅ PASS |
| **V23-18** | Refusal Alternative | Staff Who Refuse Face Verification Clock In With verification_method = password_geofence | `HTTP 201, verification_method: password_geofence` | `status=201, method=password_geofence` | ✅ PASS |
| **V23-19** | Geofence Integrity | Face Verification Never Overrides Geofence Boundary (HTTP 403 OUTSIDE_GEOFENCE) | `HTTP 403, OUTSIDE_GEOFENCE, zero attendance row created outside` | `status=403, code=OUTSIDE_GEOFENCE` | ✅ PASS |
| **V23-20** | Staff Revocation | Staff Member Opt-Out Revokes Server Device Key Metadata | `HTTP 200, key revoked_at populated` | `status=200, revoked_at=2026-10-03T06:19:03.525Z` | ✅ PASS |
| **V23-21** | Admin Revocation | Administrator Can Revoke Staff Member Device Key | `HTTP 200, revoked_count >= 1` | `status=200, revoked_count=1` | ✅ PASS |
| **V23-22** | Deactivation Hook | Staff Account Deactivation Automatically Revokes Enrolled Device Keys | `revoked_at populated, reason: account_deactivated` | `revoked=true, reason=account_deactivated` | ✅ PASS |
| **V23-23** | Tenant Privacy | Platform Superadmin Blocked From Viewing Tenant Staff Face Credentials (HTTP 403) | `HTTP 403 Forbidden` | `status=403` | ✅ PASS |
| **V23-24** | Biometric Absence | Biometric Data Strictly Absent From Database Reports, Backups & Exports | `zero face_image, zero face_template, zero camera_frame in responses` | `noBiometricsInReport=true, noBiometricsInBackup=true` | ✅ PASS |
| **V23-25** | Leave Regression | Staff On Approved Leave Strictly Blocked From Clock-In (HTTP 403 ON_APPROVED_LEAVE) | `HTTP 403, code: ON_APPROVED_LEAVE` | `status=403, code=ON_APPROVED_LEAVE` | ✅ PASS |
| **V23-26** | Data Integrity | Post-Verification Data Parity (41 Users, 39 Tenant Users, 23 Attendance Rows, Span Markers) | `users=41, fortUsers=39, attendance=23, span markers intact` | `users=41, fortUsers=39, att=23, spanUserOk=true, spanAttOk=true` | ✅ PASS |
| **V23-27** | Production State | Default Production State Confirmed: Disabled Until Church Activation Gate | `face_enabled: false, face_accountable_person_name: null` | `face_enabled=false, accountable_name=null` | ✅ PASS |

---

## 6. Baseline Data Preservation & Span Marker Proof

### Historical Baseline Counts
- **Fort Church Primary Tenant Users**: Exactly **39 rows** intact.
- **Global Database Users**: Exactly **41 rows** intact (39 Fort Church + 1 platform superadmin + 1 secondary tenant admin).
- **Attendance Ledger**: Baseline **23 rows** intact (zero loss, zero mutation).
- **Span User Marker**: `qx3e0ceecf8c@csaa.church` (`user_1e0d3e5e-7ced-4c7d-9d6a-f92e64034db8`) verified identical.
- **Span Attendance Marker**: `att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d` verified identical.

---

## 7. Conclusion

CSAA build **r2.3-2026-10-02** (Round **r2.3-20**) successfully implements on-device face verification under strict church activation gate controls, biometric shielding, voluntary refusal alternatives, and zero biometric data transmission.
