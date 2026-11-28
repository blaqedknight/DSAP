# CSAA ROUND r2.0 — MULTI-TENANT CORE & SUPERADMIN VERIFICATION REPORT

**Generated**: 2026-09-27T06:43:10.743Z  
**Build ID**: r2.0-2026-09-26  
**Applet Name**: CSAA  
**Storage Mode**: external-db (PostgreSQL)  
**Status**: ALL TESTS PASSED  

---

## Verification Test Results

| ID | Test Name | Expected | Actual | Status |
|----|-----------|----------|--------|--------|
| R20-01 | Health Endpoint Round & Build Guards | round: "r2.0-2026-09-26", build: "r2.0-2026-09-26", db: "ok" | round=r2.0-2026-09-26, build=r2.0-2026-09-26, db=ok | ✅ PASS |
| R20-02 | Service Worker Cache Identifier | csaa-r2.0-v1 present in /sw.js | found: true | ✅ PASS |
| R20-03 | Strict Binary Asset Guard (5 Icons) | All 5 match exact byte sizes and headers | allMatch: true | ✅ PASS |
| R20-04 | Span Marker Persistence & Migration to FORT | User & attendance preserved and linked to FORT org | spanUser=true, spanAtt=true, userOrg=org_fort | ✅ PASS |
| R20-05 | Superadmin Login Without Org Code | status=200, role="superadmin", org_id=null | status=200, role=superadmin, org_id=null | ✅ PASS |
| R20-06 | Superadmin Barred from Tenant Data | HTTP 403 TENANT_DATA_FORBIDDEN on all tenant endpoints | allBlocked=true | ✅ PASS |
| R20-07 | Superadmin Directory: GET /api/superadmin/organisations | List contains FORT organisation with active_users_count | count=2, fortFound=true | ✅ PASS |
| R20-08 | Superadmin Create Tenant: POST /api/superadmin/organisations | HTTP 201 with short_code=SMK751 | status=201, code=SMK751 | ✅ PASS |
| R20-09 | Superadmin Provision Tenant Admin | HTTP 201 with admin email=admin@smk751.church | status=201, email=admin@smk751.church | ✅ PASS |
| R20-10 | Tenant Admin Login with Org Code | HTTP 200, role="admin", org_id=org_95dd065c-6ca4-40a9-9a04-8d7ace690074 | status=200, role=admin, org_id=org_95dd065c-6ca4-40a9-9a04-8d7ace690074 | ✅ PASS |
| R20-11 | Cross-Tenant Data Isolation (Users) | Tenant admin sees strictly own org users; zero Fort users visible | totalUsers=1, onlyOwnOrg=true, cannotSeeFortUsers=true | ✅ PASS |
| R20-12 | Cross-Tenant Attack Resistance | HTTP 404 when attempting to update other tenant user (no existence leak) | status=404 | ✅ PASS |
| R20-13 | Timing-Safe Dummy Compare / Zero Org Oracle | Status 401 INVALID_CREDENTIALS for non-existent org | status=401, code=INVALID_CREDENTIALS | ✅ PASS |
| R20-14 | Multi-Tenant QR Code URL Encoding & Client Generation | Contains ?org=FORT&email=... | url="https://csaaonline.ai.studio/?org=FORT&email=staff%40fort.church", pngOk=true | ✅ PASS |

---

## Architectural Highlights in r2.0-2026-09-26:

1. **Multi-Tenant Database Isolation**:
   - `organisations` table acts as tenant anchor with unique `short_code` (e.g. `FORT`).
   - All tenant resources (`users`, `sites`, `attendance`, `sessions`) are keyed by `org_id`.
   - Idempotent migration automatically scoped all legacy rows to `org_fort` with zero row count loss.
   - Span marker `qx3e0ceecf8c@csaa.church` and attendance `att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d` verified intact.

2. **Strict Superadmin Boundary**:
   - Superadmin platform role (`superadmin@csaa.church`) has platform-level access to provision and manage tenants.
   - Under NDPA 2023 and platform design rules, superadmin is strictly forbidden (`HTTP 403 TENANT_DATA_FORBIDDEN`) from viewing employee lists, individual attendance logs, or database backups of tenant churches.

3. **Cross-Tenant Attack Resistance**:
   - Access to another tenant's user or site returns `HTTP 404` rather than 403, preventing cross-tenant existence enumeration.
   - Non-existent organisation or wrong organisation login executes a timing-safe dummy password hash comparison, preventing timing side-channel oracle attacks.

4. **Multi-Tenant QR Code Attendance URLs**:
   - Canonical format: `https://csaaonline.ai.studio/?org=<ORG>&email=<EMAIL>`.
   - Login page pre-fills both organisation code and email, programmatically focusing password input for secure, friction-free clock-in.
