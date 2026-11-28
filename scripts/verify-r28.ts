/**
 * SAA r2.8 — PRODUCT REBRAND AND ORGANISATION URL FOUNDATION
 * COMPREHENSIVE AUTOMATED VERIFICATION SUITE
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDb } from '../server/db.js';
import {
  COLOUR_PRESETS,
  getOrganisationBranding,
  getPublicBrandingByHostOrCode,
  getPublicBrandingByCode,
  getLogoImage,
  updateOrganisationBranding,
  uploadOrganisationLogo,
  removeOrganisationLogo,
  inspectImageBuffer,
  verifyPresetContrast,
} from '../server/branding.js';
import { getOfflineSettings } from '../server/offline.js';
import { getPayrollSettings, buildPayrollExportData } from '../server/payroll.js';
import { buildSubjectAccessData } from '../server/subjectAccess.js';
import { buildReportData, generateExcelReport, generatePdfReport } from '../server/report.js';
import { verifyOrganisationChain } from '../server/integrity.js';
import { getStaffQRUrl, generateStaffQRCode } from '../src/utils/qr.js';

interface TestResult {
  name: string;
  passed: boolean;
  details: string;
}

const results: TestResult[] = [];

function assert(condition: boolean, name: string, details: string) {
  results.push({ name, passed: Boolean(condition), details });
  if (!condition) {
    console.error(`❌ FAILED: ${name} — ${details}`);
    throw new Error(`Assertion failed: ${name} — ${details}`);
  } else {
    console.log(`✅ PASSED: ${name}`);
  }
}

async function run() {
  console.log('=============================================================');
  console.log('SAA r2.8 — COMPREHENSIVE REBRAND & URL FOUNDATION VERIFICATION');
  console.log('=============================================================\n');

  const db = await getDb();

  // -------------------------------------------------------------
  // SECTION 1: GLOBAL PRODUCT NAME & SYSTEM IDENTITY
  // -------------------------------------------------------------
  console.log('--- SECTION 1: Global Product Name & System Identity ---');

  // 1.1 Index.html title, meta, og tags
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf-8');
  assert(indexHtml.includes('<title>SAA — Staff Attendance App</title>'), 'Index Title', 'Title is SAA — Staff Attendance App');
  assert(indexHtml.includes('content="Staff Attendance App - Clock In and Clock Out"'), 'Index Meta Description', 'Meta description uses Staff Attendance App');
  assert(indexHtml.includes('content="SAA — Staff Attendance App"'), 'Index OG Title', 'OG Title is SAA — Staff Attendance App');
  assert(!indexHtml.includes('CSAA'), 'Index Free of CSAA', 'Index.html contains zero customer-facing CSAA strings');

  // 1.2 Server health endpoint
  const serverCode = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  assert(serverCode.includes("app: 'SAA'"), 'Health App Value', "Health app value returns 'SAA'");
  assert(serverCode.includes("round: 'r2.8-2026-10-05'"), 'Health Round Value', "Health round value returns 'r2.8-2026-10-05'");
  assert(serverCode.includes("build: 'r2.8-2026-10-05'"), 'Health Build Value', "Health build value returns 'r2.8-2026-10-05'");

  // 1.3 Service worker cache and comments
  assert(serverCode.includes("const CACHE_NAME = 'saa-r2.8-v1';"), 'SW Cache Identifier', "Cache name is 'saa-r2.8-v1'");
  assert(serverCode.includes('// Service Worker for SAA Foundation & Clocking (cache: saa-r2.8-v1)'), 'SW Header Comment', 'Service worker header indicates SAA foundation');

  // 1.4 Manifest
  assert(serverCode.includes("name: 'SAA — Staff Attendance App'"), 'Manifest App Name', "Manifest name is 'SAA — Staff Attendance App'");
  assert(serverCode.includes("short_name: 'SAA'"), 'Manifest Short Name', "Manifest short_name is 'SAA'");

  // 1.5 Admin footer system label
  const adminDashCode = fs.readFileSync(path.join(process.cwd(), 'src/components/AdminDashboard.tsx'), 'utf-8');
  assert(adminDashCode.includes('SAA • r2.8-2026-10-05'), 'Admin Dashboard Footer', "Admin footer displays 'SAA • r2.8-2026-10-05'");

  // 1.6 Header brand separation
  const headerCode = fs.readFileSync(path.join(process.cwd(), 'src/components/Header.tsx'), 'utf-8');
  assert(headerCode.includes('>SAA</h1>'), 'Header Product Title', 'Header displays SAA product title');
  assert(headerCode.includes('id="header-org-name"'), 'Header Org Display Element', 'Header dynamically loads active org name');

  // 1.7 Login Subtitle
  const loginCode = fs.readFileSync(path.join(process.cwd(), 'src/components/LoginScreen.tsx'), 'utf-8');
  assert(loginCode.includes('STAFF ATTENDANCE APP - SAA'), 'Login Subtitle', "Generic login subtitle is 'STAFF ATTENDANCE APP - SAA'");

  // -------------------------------------------------------------
  // SECTION 2: NEW PWA ICON & FAVICON SET (STRICT SAA ASSET GUARD)
  // -------------------------------------------------------------
  console.log('\n--- SECTION 2: Neutral SAA Golden Icon Set Verification ---');

  const EXPECTED_ASSETS = [
    {
      file: 'public/icon-192.png',
      size: 612,
      hash: '5f4af7f1568ac81f202429af046de59304a1e8e5f0de8b943f153e99f54850b4',
    },
    {
      file: 'public/icon-512.png',
      size: 3126,
      hash: '787f842e80bf6df97ee761bee9567f2fbb37e81789452920209a99e96bd4af70',
    },
    {
      file: 'public/icon-512-maskable.png',
      size: 2748,
      hash: '77e0f7051215e4a9888f4b159e20a4dbfffcbc772ab60b11d5273093cec95f86',
    },
    {
      file: 'public/apple-touch-icon.png',
      size: 612,
      hash: '5f4af7f1568ac81f202429af046de59304a1e8e5f0de8b943f153e99f54850b4',
    },
    {
      file: 'public/favicon.ico',
      size: 164,
      hash: 'afdfb1e4cd508ddce74d35aceba7976fd866bb6c9ea8131bbc9f1dd374f43528',
    },
  ];

  for (const asset of EXPECTED_ASSETS) {
    const fullPath = path.join(process.cwd(), asset.file);
    assert(fs.existsSync(fullPath), `Asset Exists: ${asset.file}`, `File exists at ${asset.file}`);
    const buf = fs.readFileSync(fullPath);
    assert(buf.length === asset.size, `Asset Size: ${asset.file}`, `Size is exactly ${buf.length} bytes (expected: ${asset.size})`);
    const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
    assert(actualHash === asset.hash, `Asset Hash: ${asset.file}`, `SHA-256 matches golden: ${actualHash}`);
  }

  // -------------------------------------------------------------
  // SECTION 3: ORGANISATION DISPLAY BRANDING & TENANT IDENTITY
  // -------------------------------------------------------------
  console.log('\n--- SECTION 3: Organisation Display Branding & Tenant Isolation ---');

  const fortOrg = await db.get<any>("SELECT id, name, short_code FROM organisations WHERE short_code = 'FORT'");
  assert(Boolean(fortOrg), 'FORT Org Exists', 'FORT organisation tenant exists in DB');

  const fortBranding = await getOrganisationBranding(db, fortOrg.id);
  assert(fortBranding.display_name === 'The Fort Church', 'FORT Display Name Preserved', "Default display name is 'The Fort Church'");
  assert(fortBranding.colour_preset === 'fort_green_gold', 'FORT Preset Preserved', "Default preset is 'fort_green_gold'");
  assert(fortBranding.branding_enabled === true, 'FORT Branding Enabled', 'Branding is enabled for FORT');
  assert(fortBranding.public_slug === 'fort', 'FORT Public Slug', "Default public slug is 'fort'");

  // Verify that an organisation admin can update their display name and preset
  const adminUser = await db.get<any>("SELECT id FROM users WHERE org_id = ? AND role = 'admin' LIMIT 1", [fortOrg.id]);
  const originalName = fortBranding.display_name;

  await updateOrganisationBranding(
    db,
    fortOrg.id,
    { display_name: 'The Fort International Church', colour_preset: 'slate_teal' },
    adminUser.id
  );

  const updatedBranding = await getOrganisationBranding(db, fortOrg.id);
  assert(updatedBranding.display_name === 'The Fort International Church', 'Display Name Updated', 'Display name updated to The Fort International Church');
  assert(updatedBranding.colour_preset === 'slate_teal', 'Preset Updated', 'Colour preset updated to slate_teal');

  // Public branding returns new display name dynamically
  const publicUpdated = await getPublicBrandingByHostOrCode(db, null, 'FORT');
  assert(publicUpdated.organisation_name === 'The Fort International Church', 'Public Branding Dynamic', 'Public branding reflects updated tenant name without redeploy');

  // Revert back to original The Fort Church display name
  await updateOrganisationBranding(
    db,
    fortOrg.id,
    { display_name: originalName, colour_preset: 'fort_green_gold' },
    adminUser.id
  );
  const revertedBranding = await getOrganisationBranding(db, fortOrg.id);
  assert(revertedBranding.display_name === 'The Fort Church', 'Display Name Restored', "Restored display name to 'The Fort Church'");

  // -------------------------------------------------------------
  // SECTION 4: TENANT URL FOUNDATION & RESOLUTION ORDER
  // -------------------------------------------------------------
  console.log('\n--- SECTION 4: Tenant URL Foundation & Host Resolution Order ---');

  // 4.1 Resolution Order A: Configured Host / Subdomain
  // Test updating public_slug and public_host
  await updateOrganisationBranding(
    db,
    fortOrg.id,
    { public_slug: 'thefort', public_host: 'attendance.thefortchurch.org', public_url_status: 'active' },
    adminUser.id
  );

  // Exact host match
  const hostResolved = await getPublicBrandingByHostOrCode(db, 'attendance.thefortchurch.org', null);
  assert(hostResolved.organisation_name === 'The Fort Church', 'Resolution Order A: Host Match', 'Resolved active branding by exact host mapping');
  assert(hostResolved.short_code === 'FORT', 'Resolution Order A: Short Code', 'Short code matches FORT');

  // Subdomain match via SAA_BASE_DOMAIN
  process.env.SAA_BASE_DOMAIN = 'saa.example.com';
  const subdomainResolved = await getPublicBrandingByHostOrCode(db, 'thefort.saa.example.com', null);
  assert(subdomainResolved.organisation_name === 'The Fort Church', 'Resolution Order A: Subdomain Match', 'Resolved active branding by tenant subdomain');

  // 4.2 Resolution Order B: URL Query Fallback (?org=FORT)
  const queryResolved = await getPublicBrandingByHostOrCode(db, 'csaalive.ai.studio', 'FORT');
  assert(queryResolved.organisation_name === 'The Fort Church', 'Resolution Order B: Query Fallback', 'Resolved active branding by query param ?org=FORT');

  // Query by slug (?org=thefort)
  const slugQueryResolved = await getPublicBrandingByHostOrCode(db, 'csaalive.ai.studio', 'thefort');
  assert(slugQueryResolved.organisation_name === 'The Fort Church', 'Resolution Order B: Slug Fallback', 'Resolved active branding by query param ?org=thefort');

  // 4.3 Resolution Order C: No Organisation / Unknown Host
  const unknownHostResolved = await getPublicBrandingByHostOrCode(db, 'unknown-tenant.random-domain.com', null);
  assert(unknownHostResolved.product_name === 'SAA', 'Resolution Order C: Unknown Host Product', "Unknown host returns product_name 'SAA'");
  assert(unknownHostResolved.organisation_name === 'SAA', 'Resolution Order C: Unknown Host Org', "Unknown host returns neutral organisation_name 'SAA'");
  assert(unknownHostResolved.short_code === 'SAA', 'Resolution Order C: Unknown Host Code', "Unknown host returns neutral short_code 'SAA'");
  assert(unknownHostResolved.branding_enabled === false, 'Resolution Order C: Branding Disabled', 'Unknown host has branding_enabled: false');
  assert(unknownHostResolved.logo_url === null, 'Resolution Order C: No Logo', 'Unknown host returns null logo');

  // No host, no query
  const genericResolved = await getPublicBrandingByHostOrCode(db, null, null);
  assert(genericResolved.product_name === 'SAA', 'Resolution Order C: Generic Fallback', 'Empty parameters return generic SAA branding');
  assert(genericResolved.organisation_name === 'SAA', 'Resolution Order C: Generic Org', "Empty parameters return 'SAA' org");

  // Revert public slug back to 'fort' and clear public host
  await updateOrganisationBranding(
    db,
    fortOrg.id,
    { public_slug: 'fort', public_host: null, public_url_status: 'active' },
    adminUser.id
  );
  delete process.env.SAA_BASE_DOMAIN;

  // -------------------------------------------------------------
  // SECTION 5: PUBLIC BRANDING PRIVACY & SECURITY BOUNDARY
  // -------------------------------------------------------------
  console.log('\n--- SECTION 5: Public Branding Privacy & Security ---');

  const fortPublic = await getPublicBrandingByHostOrCode(db, null, 'FORT');
  const publicKeys = Object.keys(fortPublic);

  // Assert NO sensitive data is present in public response
  const forbiddenKeys = [
    'users', 'staff', 'password', 'password_hash', 'credentials', 'tokens',
    'face', 'face_enabled', 'biometric', 'device_key', 'device_keys', 'offline_keys',
    'attendance', 'leaves', 'reports', 'payroll', 'secret'
  ];

  for (const forbidden of forbiddenKeys) {
    assert(!publicKeys.includes(forbidden), `Privacy Boundary: No ${forbidden}`, `Public branding response contains no ${forbidden}`);
  }

  // -------------------------------------------------------------
  // SECTION 6: QR URL BEHAVIOUR & SECURITY
  // -------------------------------------------------------------
  console.log('\n--- SECTION 6: QR URL Behaviour & Security Rules ---');

  const testEmail = 'staff.john@thefortchurch.org';
  const transitionQrUrl = getStaffQRUrl(testEmail, 'FORT', null);
  assert(
    transitionQrUrl === `https://csaalive.ai.studio/?org=FORT&email=${encodeURIComponent(testEmail)}`,
    'Transition QR URL',
    'Fallback QR uses https://csaalive.ai.studio/?org=FORT&email=...'
  );

  // When custom canonical URL is supplied
  const customCanonicalUrl = 'https://thefort.saattendance.com';
  const canonicalQrUrl = getStaffQRUrl(testEmail, 'FORT', customCanonicalUrl);
  assert(
    canonicalQrUrl === `https://thefort.saattendance.com/?email=${encodeURIComponent(testEmail)}`,
    'Canonical QR URL',
    'Canonical QR uses tenant base URL without ?org='
  );

  // Security check on QR URL: zero credentials, zero tokens, zero biometrics
  assert(!transitionQrUrl.includes('token='), 'QR No Tokens', 'QR URL contains no tokens');
  assert(!transitionQrUrl.includes('pass='), 'QR No Passwords', 'QR URL contains no passwords');
  assert(!transitionQrUrl.includes('face='), 'QR No Face Data', 'QR URL contains no face data');

  // Verify client-side high-res QR generation succeeds without network calls
  const qrDataUrl = await generateStaffQRCode(testEmail, 'FORT', 240);
  assert(qrDataUrl.startsWith('data:image/png;base64,'), 'QR Generation Success', 'Self-contained QR PNG Data URL generated');

  // -------------------------------------------------------------
  // SECTION 7: REPORTS, EXCEL & PDF EXPORTS INTEGRATION
  // -------------------------------------------------------------
  console.log('\n--- SECTION 7: Reports, Excel & PDF SAA Rebrand ---');

  const todayStr = '2026-10-05';
  const reportData = await buildReportData({ period: 'daily', date: todayStr, orgId: fortOrg.id });
  assert(reportData.organisation_name === 'The Fort Church', 'Report Tenant Name', "Report tenant name is 'The Fort Church'");

  const excelBuffer = await generateExcelReport(reportData);
  assert(excelBuffer.length > 1000, 'Excel Report Generated', `Excel report generated successfully (${excelBuffer.length} bytes)`);

  const pdfBuffer = await generatePdfReport(reportData);
  assert(pdfBuffer.length > 500, 'PDF Report Generated', `PDF report generated successfully (${pdfBuffer.length} bytes)`);
  assert(pdfBuffer.toString('latin1', 0, 5) === '%PDF-', 'PDF Magic Bytes', 'PDF conforms to PDF binary signature');

  // Payroll export
  const payrollData = await buildPayrollExportData(db, fortOrg.id, '2026-10-01', '2026-10-05');
  assert(payrollData.summary.organisation_name === 'The Fort Church', 'Payroll Tenant Name', "Payroll tenant name is 'The Fort Church'");

  // SAR export
  const adminProfile = await db.get<any>("SELECT id, full_name FROM users WHERE id = ?", [adminUser.id]);
  const sarData = await buildSubjectAccessData(db, fortOrg.id, adminUser.id, adminProfile, 'DSAR Verification');
  assert(sarData.organisation_and_site.organisation_name === 'The Fort Church', 'SAR Tenant Name', "SAR tenant name is 'The Fort Church'");

  // -------------------------------------------------------------
  // SECTION 8: REGRESSION & DATA PRESERVATION
  // -------------------------------------------------------------
  console.log('\n--- SECTION 8: Regression & Data Preservation ---');

  // 8.1 User count
  const userCountRow = await db.get<any>('SELECT COUNT(*) as cnt FROM users');
  const userCount = Number(userCountRow?.cnt || 0);
  assert(userCount === 41, 'User Count Preserved', `Total users: ${userCount} (expected: 41)`);

  // 8.2 Attendance count
  const attCountRow = await db.get<any>('SELECT COUNT(*) as cnt FROM attendance');
  const attCount = Number(attCountRow?.cnt || 0);
  assert(attCount === 24, 'Attendance Count Preserved', `Total attendance records: ${attCount} (expected: 24)`);

  // 8.3 Span user survival
  const spanUser = await db.get<any>("SELECT id, email, full_name, role FROM users WHERE email = 'qx3e0ceecf8c@csaa.church'");
  assert(Boolean(spanUser), 'Span User Preserved', "Span user 'qx3e0ceecf8c@csaa.church' intact");

  // 8.4 Span attendance survival
  const spanAtt = await db.get<any>("SELECT * FROM attendance WHERE id = 'att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d'");
  assert(Boolean(spanAtt), 'Span Attendance Preserved', "Span attendance 'att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d' intact");

  // 8.5 Offline settings remains disabled for FORT
  const offlineSettings = await getOfflineSettings(db, fortOrg.id);
  assert(offlineSettings.offline_capture_enabled === false, 'Offline Capture Disabled', 'Offline capture remains strictly disabled for The Fort Church');

  // 8.6 Face gate remains disabled
  const faceSettings = await db.get<any>('SELECT face_enabled FROM organisation_face_settings WHERE org_id = ?', [fortOrg.id]);
  assert(faceSettings?.face_enabled === 0 || !faceSettings, 'Face Gate Disabled', 'Face verification remains disabled');

  // 8.7 Cryptographic integrity chain
  const chainResult = await verifyOrganisationChain(db, fortOrg.id);
  assert(chainResult.status === 'intact', 'Integrity Chain Intact', `Chain status: ${chainResult.status}, verified ${chainResult.chain_entries_count} records`);

  // -------------------------------------------------------------
  // SUMMARY
  // -------------------------------------------------------------
  console.log('\n=============================================================');
  console.log(`ALL SAA r2.8 REBRAND & URL FOUNDATION TESTS PASSED! (${results.length}/${results.length})`);
  console.log('=============================================================\n');

  process.exit(0);
}

run().catch((err) => {
  console.error('\n❌ VERIFICATION SUITE FAILED WITH ERROR:', err);
  process.exit(1);
});
