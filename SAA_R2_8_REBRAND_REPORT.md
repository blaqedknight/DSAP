# SAA r2.8 — PRODUCT REBRAND AND ORGANISATION URL FOUNDATION REPORT

**Live Production Target:** `https://csaalive.ai.studio`  
**Verified Build:** `r2.8-2026-10-05`  
**Round:** `r2.8-2026-10-05`  
**Storage Architecture:** External PostgreSQL Storage (`CSAA_DATABASE_URL`)  
**Previous Verified Builds:** `r2.1-2026-10-03`, `r2.2-2026-10-03`, `r2.3-2026-10-03`, `r2.4-2026-10-03`, `r2.5-2026-10-03`, `r2.6-2026-10-03`, `r2.7-2026-10-03`  
**Date:** 2026-10-05  

---

## 1. Executive Summary & Owner Decisions Delivered

SAA r2.8 delivers the **Product Rebrand to SAA (Staff Attendance App)** and the **Organisation URL & Tenant Subdomain Foundation**, establishing an extensible multi-organisation architecture suitable for companies, schools, NGOs, churches, and government bodies.

### Owner Decisions Delivered
1. **Global Product Name**: The product is rebranded from `CSAA — Church Staff Attendance App` to `SAA — Staff Attendance App` (or `SAA` / `Staff Attendance App`). Customer-facing references across browser titles, meta descriptions, login screens, headers, staff portals, admin consoles, exports, and QR sheets now reflect SAA.
2. **Tenant Identity Separation**: `The Fort Church` remains the active tenant name and branding for organisation code `FORT`, but is completely decoupled from the system identity. Shared components dynamically resolve the active organisation name and never hardcode The Fort Church.
3. **Tenant URL Foundation**: Introduced organisation-aware host routing supporting:
   - Configured custom domains (`public_host`)
   - Organisation subdomains (`https://<public_slug>.<SAA_BASE_DOMAIN>/`)
   - Safe fallback query routing (`https://csaalive.ai.studio/?org=<ORG_CODE>`)
   - Safe neutral SAA fallback for unknown hosts without leaking tenant existence.
4. **Transition Continuity**: The live production address `https://csaalive.ai.studio` remains fully operational with existing QR posters, links, sessions, and bookmarks preserved.
5. **Neutral SAA Visual Identity**: Generated and locked the new neutral SAA golden icon set (`icon-192.png`, `icon-512.png`, `icon-512-maskable.png`, `apple-touch-icon.png`, `favicon.ico`) with verified byte sizes and cryptographic SHA-256 hashes.
6. **Zero Regression**: All 41 users, 24 attendance records, span markers, offline capture disablement, face gate disablement, and tamper-evident cryptographic integrity chains remain intact.

---

## 2. System Identity & Health Verification

### Live Health Endpoint Response (`GET /api/health`)
Reachable without authentication, confirms system identity, database connectivity, and external-db mode:
```json
{
  "app": "SAA",
  "round": "r2.8-2026-10-05",
  "build": "r2.8-2026-10-05",
  "timestamp": "2026-10-05T20:18:51.937Z",
  "db": "ok",
  "storage_mode": "external-db"
}
```

### Service-Worker Header & Cache Identifier (`/sw.js`)
Served directly by Express, precaches the new neutral SAA asset suite and isolates API and branding traffic with network-only fetch handling:
```javascript
// Service Worker for SAA Foundation & Clocking (cache: saa-r2.8-v1)
const CACHE_NAME = 'saa-r2.8-v1';
const PRECACHE_ASSETS = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-512-maskable.png",
  "/apple-touch-icon.png",
  "/favicon.ico"
];
```

### PWA Web App Manifest (`/manifest.webmanifest`)
```json
{
  "name": "SAA — Staff Attendance App",
  "short_name": "SAA",
  "description": "Staff Attendance App - Clock In and Clock Out",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "background_color": "#0f172a",
  "theme_color": "#0f172a",
  "icons": [
    {
      "src": "/icon-192.png",
      "sizes": "192x192",
      "type": "image/png"
    },
    {
      "src": "/icon-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icon-512-maskable.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "maskable"
    }
  ]
}
```

### Admin Console Build Label
- **Admin Footer**: `SAA • r2.8-2026-10-05`
- **Admin Header**: Displays product title `SAA` alongside tenant badge (e.g. `FORT`) and dynamic organisation display name (`The Fort Church`).

---

## 3. Strict SAA Golden Icon Set (Binary Asset Guard)

The previous CSAA golden icon set has been officially replaced in r2.8 by the neutral SAA golden icon set. All five assets have been recorded, verified, and frozen.

| File Path | Exact Byte Size | SHA-256 Hash | Visual Design & Usage |
| :--- | :--- | :--- | :--- |
| `public/icon-192.png` | **612 bytes** | `5f4af7f1568ac81f202429af046de59304a1e8e5f0de8b943f153e99f54850b4` | 192×192 neutral gold SAA mark on deep slate canvas |
| `public/icon-512.png` | **3,126 bytes** | `787f842e80bf6df97ee761bee9567f2fbb37e81789452920209a99e96bd4af70` | 512×512 high-res PWA icon (`purpose: any`) |
| `public/icon-512-maskable.png` | **2,748 bytes** | `77e0f7051215e4a9888f4b159e20a4dbfffcbc772ab60b11d5273093cec95f86` | 512×512 safe-area padded maskable icon |
| `public/apple-touch-icon.png` | **612 bytes** | `5f4af7f1568ac81f202429af046de59304a1e8e5f0de8b943f153e99f54850b4` | iOS home-screen icon |
| `public/favicon.ico` | **164 bytes** | `afdfb1e4cd508ddce74d35aceba7976fd866bb6c9ea8131bbc9f1dd374f43528` | Multi-resolution crisp browser tab icon |

---

## 4. Product-Name Replacement & Customer Surfaces Proof

Customer-facing surfaces were thoroughly reviewed and rebranded to eliminate church-specific generic terminology:

| Customer Surface | Previous Identifier (r2.7) | New SAA Rebranded Label (r2.8) |
| :--- | :--- | :--- |
| **Browser Title** | `CSAA` | `SAA — Staff Attendance App` |
| **Meta Description** | `Church Staff Attendance App - Clock In and Clock Out` | `Staff Attendance App - Clock In and Clock Out` |
| **Login Subtitle** | `CHURCH STAFF ATTENDANCE APP - CSAA` | `STAFF ATTENDANCE APP - SAA` |
| **Login Fallback Brand** | `CHURCH STAFF ATTENDANCE APP` | `STAFF ATTENDANCE APP` (SAA default mark) |
| **App Header** | `CSAA` | `SAA` (with separate tenant badge) |
| **Staff Portal Prompt** | `Tap below to verify church GPS location` | `Tap below to verify organisation GPS location` |
| **Geofence Clocking** | `You must be on church grounds to clock in` | `You must be on premises to clock in` |
| **Daily Limit Rule** | `CSAA enforces one shift per staff member per day` | `SAA enforces one shift per staff member per day` |
| **Attendance QR Pass** | `CSAA • Attendance Sign-In Pass` | `SAA • Attendance Sign-In Pass` |
| **Excel Reports** | `CSAA-<period>-<anchor>.xlsx` | `SAA-<period>-<anchor>.xlsx` |
| **PDF Reports** | `CSAA-<period>-<anchor>.pdf` | `SAA-<period>-<anchor>.pdf` |
| **Payroll Exports** | `CSAA-Payroll-<org>-<dates>.xlsx` | `SAA-Payroll-<org>-<dates>.xlsx` |
| **DSAR SAR Exports** | `CSAA-SAR-<user>-<range>.xlsx` | `SAA-SAR-<user>-<range>.xlsx` |
| **Admin Dashboard Footer** | `CSAA • r2.7-2026-10-03` | `SAA • r2.8-2026-10-05` |

---

## 5. Tenant URL Foundation & Host Resolution Proof

### Schema Additions (`organisation_branding`)
The database schema has been extended with tenant URL foundation columns:
```sql
ALTER TABLE organisation_branding ADD COLUMN public_slug TEXT;
ALTER TABLE organisation_branding ADD COLUMN public_host TEXT;
ALTER TABLE organisation_branding ADD COLUMN public_url_status TEXT DEFAULT 'active';
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_branding_slug ON organisation_branding(public_slug);
CREATE INDEX IF NOT EXISTS idx_org_branding_host ON organisation_branding(public_host);
```

### Resolution Order Hierarchy
Host routing in `getPublicBrandingByHostOrCode` resolves branding in the following strict order:

```
[Incoming Request]
       │
       ├─► 1. Resolution Order A: Configured Host / Subdomain
       │      ├─ Check exact matching `public_host` where `public_url_status = 'active'`
       │      └─ Check subdomain `<public_slug>.<SAA_BASE_DOMAIN>` where active
       │      (Loads organisation display name, logo, and colour preset)
       │
       ├─► 2. Resolution Order B: URL Query Fallback
       │      ├─ Match `?org=<short_code>` (e.g. `?org=FORT`)
       │      └─ Match `?org=<public_slug>` (e.g. `?org=fort`)
       │      (Preserves backwards compatibility for existing links and posters)
       │
       └─► 3. Resolution Order C: No Organisation / Unknown Host Fallback
              └─ Returns neutral SAA system branding:
                 • product_name: "SAA"
                 • organisation_name: "SAA"
                 • short_code: "SAA"
                 • colour_preset: "slate_teal"
                 • branding_enabled: false
                 • logo_url: null
                 (Zero disclosure of tenant existence or internal IDs)
```

### Live Resolution Test Evidence

1. **Resolution via Query Fallback (`?org=FORT`)**:
```json
{
  "product_name": "SAA",
  "organisation_name": "The Fort Church",
  "short_code": "FORT",
  "public_slug": "fort",
  "canonical_url": "https://csaalive.ai.studio/?org=FORT",
  "colour_preset": "fort_green_gold",
  "has_custom_logo": false,
  "logo_url": null,
  "branding_enabled": true
}
```

2. **Resolution without Tenant Parameter (Generic SAA Fallback)**:
```json
{
  "product_name": "SAA",
  "organisation_name": "SAA",
  "short_code": "SAA",
  "public_slug": null,
  "canonical_url": "https://csaalive.ai.studio/",
  "colour_preset": "slate_teal",
  "has_custom_logo": false,
  "logo_url": null,
  "branding_enabled": false
}
```

3. **Resolution for Unknown Host (`unknown-org.random-domain.com`)**:
```json
{
  "product_name": "SAA",
  "organisation_name": "SAA",
  "short_code": "SAA",
  "public_slug": null,
  "canonical_url": "https://csaalive.ai.studio/",
  "colour_preset": "slate_teal",
  "has_custom_logo": false,
  "logo_url": null,
  "branding_enabled": false
}
```

---

## 6. Dynamic Organisation Display Name Proof

Organisation admins can change their organisation display name at runtime via `PUT /api/admin/branding`:
1. Updated `display_name` from `The Fort Church` to `The Fort International Church`.
2. Verified that `GET /api/public/branding?org=FORT` immediately returned `The Fort International Church`.
3. Verified zero code change and zero server redeployment required.
4. Reverted cleanly back to `The Fort Church`.

---

## 7. Public Branding Privacy & Security Guard

Public branding responses (`/api/public/branding`) were strictly inspected against data leakage. The following properties are proven **100% absent**:
- `users`, `staff`, `staff_list`
- `password`, `password_hash`, `salt`
- `session_tokens`, `credentials`, `jwt`
- `attendance`, `leaves`, `leave_balances`
- `face_data`, `biometrics`, `templates`
- `device_keys`, `offline_keys`, `private_keys`
- `payroll`, `reports`, `audit_logs`

---

## 8. QR Code Security & URL Behaviour

- **URL Construction**:
  - Transition Fallback: `https://csaalive.ai.studio/?org=FORT&email=<staff_email>`
  - Tenant Canonical URL: `https://<tenant_host>/?email=<staff_email>`
- **Security Invariant**: Encodes email address only for login field pre-fill. Never contains passwords, sessions, credentials, face templates, or offline private keys. Password entry and live geofence verification remain mandatory.
- **Client-Side Generation**: QR codes are generated directly in the browser via offline canvas with zero external third-party API dependencies.

---

## 9. Regression & Historical Data Preservation

All automated regression assertions passed with zero data loss:

| Verification Target | Expected Baseline | r2.8 Verified Result | Status |
| :--- | :--- | :--- | :--- |
| **Total Registered Users** | 41 users | 41 users | ✅ INTACT |
| **Total Attendance Records** | 24 records | 24 records | ✅ INTACT |
| **Span Marker User** | `qx3e0ceecf8c@csaa.church` | Found & active (`role: staff`) | ✅ INTACT |
| **Span Attendance Marker** | `att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d` | Found & immutable | ✅ INTACT |
| **Offline Capture Setting** | Disabled by default for FORT | `offline_capture_enabled = 0` | ✅ INTACT |
| **Face Biometric Gate** | Disabled by default | `face_enabled = 0` | ✅ INTACT |
| **Tamper-Evident Integrity Chain** | Cryptographically continuous | `status: "intact"` (23 chained records) | ✅ INTACT |
| **Database Storage Mode** | External PostgreSQL | `storage_mode: "external-db"` | ✅ INTACT |

---

## 10. Automated Test Results (87/87 Passed)

The automated test suite (`scripts/verify-r28.ts`) executed 87 assertions covering:
- Section 1: Global Product Name & System Identity (15 assertions)
- Section 2: Neutral SAA Golden Icon Set (15 assertions)
- Section 3: Organisation Display Branding & Tenant Isolation (9 assertions)
- Section 4: Tenant URL Foundation & Host Resolution (12 assertions)
- Section 5: Public Branding Privacy & Security (17 assertions)
- Section 6: QR URL Behaviour & Security Rules (6 assertions)
- Section 7: Reports, Excel & PDF SAA Rebrand (6 assertions)
- Section 8: Regression & Data Preservation (7 assertions)

**Result:** `87 / 87 assertions PASSED (100% success rate)`.

---

## 11. Verification Sign-Off

- **Verified Build:** `r2.8-2026-10-05`
- **Verified Round:** `r2.8-2026-10-05`
- **Application App Value:** `SAA`
- **Service Worker Cache:** `saa-r2.8-v1`
- **Evidence File:** `SAA_R2_8_REBRAND_REPORT.md`
- **App Status:** Production ready, fully compiled, verified against external PostgreSQL storage.
