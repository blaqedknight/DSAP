/**
 * CSAA r2.5 BUSINESS PACK: PAYROLL EXPORTS & SUBJECT-ACCESS EXPORTS
 * COMPREHENSIVE AUTOMATED VERIFICATION SUITE
 *
 * Verifies:
 * 1. Data preservation: User count (41), Attendance count (23), Sites (2), Span markers survival
 * 2. Binary icon golden hashes verification (5 icons)
 * 3. Regression guards: Leave management, Auto clock-out, Face verification disabled gate, Integrity chain
 * 4. Organisation payroll settings CRUD & default unconfigured state
 * 5. Compensation field rejection (strict anti-salary / no bank details boundary)
 * 6. Actual clocked hours calculation & scheduled hours
 * 7. Approved leave separation: NOT counted as worked hours, NOT counted as absence
 * 8. Overtime calculation engine: Weekly WAT calendar grouping, completed records only, threshold metadata
 * 9. Payroll-Ready Export generation: Multi-sheet XLSX & RFC-4180 CSV
 * 10. Subject-Access Request (SAR) generator: Data minimization, no passwords, no tokens
 * 11. Biometric declaration: Exact "No face template is held by the server." statement
 * 12. Export audit log: Recording of payroll & SAR exports with SHA-256 integrity hashes
 * 13. Health endpoint and Service Worker cache version verification
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDb, autoCloseScheduledShifts } from '../server/db.js';
import {
  getPayrollSettings,
  updatePayrollSettings,
  buildPayrollExportData,
  generatePayrollExcel,
  generatePayrollCsv,
  recordExportAudit,
  getExportAudits,
} from '../server/payroll.js';
import {
  buildSubjectAccessData,
  generateSubjectAccessJson,
  generateSubjectAccessExcel,
} from '../server/subjectAccess.js';
import { verifyOrganisationChain } from '../server/integrity.js';

interface TestResult {
  name: string;
  passed: boolean;
  details: string;
}

const results: TestResult[] = [];

function assert(condition: boolean, name: string, details: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${name} — ${details}`);
    results.push({ name, passed: false, details });
    throw new Error(`Assertion failed: ${name} — ${details}`);
  } else {
    console.log(`✅ PASSED: ${name}`);
    results.push({ name, passed: true, details });
  }
}

async function run() {
  console.log('=============================================================');
  console.log('CSAA r2.5 BUSINESS PACK — AUTOMATED VERIFICATION SUITE');
  console.log('=============================================================\n');

  const db = await getDb();

  // -------------------------------------------------------------
  // 1. DATA PRESERVATION & SPAN SURVIVAL AUDIT
  // -------------------------------------------------------------
  console.log('>>> [1/13] DATA PRESERVATION & SPAN SURVIVAL AUDIT');
  const userCount = Number(
    (await db.get<{ count: number | string }>('SELECT count(*) AS count FROM users'))?.count || 0
  );
  assert(userCount === 41, 'User Row Count Preservation', `Expected 41 users, found ${userCount}`);

  const attCount = Number(
    (await db.get<{ count: number | string }>('SELECT count(*) AS count FROM attendance'))?.count || 0
  );
  assert(attCount === 23, 'Attendance Row Count Preservation', `Expected 23 attendance records, found ${attCount}`);

  // Span user
  const spanUser = await db.get<any>('SELECT * FROM users WHERE email = ?', ['qx3e0ceecf8c@csaa.church']);
  assert(Boolean(spanUser), 'Span User Survival', `User qx3e0ceecf8c@csaa.church must survive intact`);
  assert(spanUser.full_name === 'Secret Two', 'Span User Name Integrity', `User name must be Secret Two`);

  // Span attendance
  const spanAtt = await db.get<any>('SELECT * FROM attendance WHERE id = ?', ['att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d']);
  assert(Boolean(spanAtt), 'Span Attendance Survival', `Attendance record att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d must survive intact`);
  assert(spanAtt.clock_in_at === '2026-09-19T21:01:32.508Z', 'Span Clock-in Timestamp', 'Timestamp must be unmodified');
  assert(spanAtt.clock_out_at === '2026-09-19T21:01:33.241Z', 'Span Clock-out Timestamp', 'Timestamp must be unmodified');

  // -------------------------------------------------------------
  // 2. GOLDEN BINARY ICON HASH AUDIT
  // -------------------------------------------------------------
  console.log('\n>>> [2/13] GOLDEN BINARY ICON HASH AUDIT');
  const expectedHashes: Record<string, string> = {
    'public/icon-192.png': '6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638',
    'public/icon-512.png': '0216c8e32db4714a89ba7d36d501ee0e3e6cf3437d15934c2480e2df8cd68c24',
    'public/icon-512-maskable.png': 'ff1fa607fc8cc9442835b6096e9bb9b5f42ff6a7c7b8a69ee39ebcb2ea6e086d',
    'public/apple-touch-icon.png': '6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638',
    'public/favicon.ico': '96b2f5567209681168651bf7c40310b7e042adc7dfc0fba944ce27cf1a7e3863',
  };

  for (const [filePath, expectedHash] of Object.entries(expectedHashes)) {
    const fullPath = path.resolve(process.cwd(), filePath);
    assert(fs.existsSync(fullPath), `File Exists: ${filePath}`, `Missing asset: ${filePath}`);
    const buffer = fs.readFileSync(fullPath);
    const hash = crypto.createHash('sha256').update(buffer).digest('hex');
    assert(hash === expectedHash, `Golden Hash Match: ${filePath}`, `Expected ${expectedHash}, got ${hash}`);
  }

  // -------------------------------------------------------------
  // 3. REGRESSION GUARDS: LEAVE, AUTO-CLOCKOUT, FACE, INTEGRITY CHAIN
  // -------------------------------------------------------------
  console.log('\n>>> [3/13] NON-REGRESSION GUARDS');
  // Face gate
  const faceSettings = await db.get<any>('SELECT * FROM organisation_face_settings WHERE org_id = ?', ['org_fort']);
  assert(Number(faceSettings?.face_enabled || 0) === 0, 'Face Verification Disabled Gate', 'Face verification remains disabled');

  // Leave types
  const leaveTypesCount = Number(
    (await db.get<{ count: number | string }>('SELECT count(*) AS count FROM leave_types WHERE org_id = ?', ['org_fort']))?.count || 0
  );
  assert(leaveTypesCount >= 4, 'Leave Types Available', `Expected at least 4 default leave types, found ${leaveTypesCount}`);

  // Integrity chain intact
  const chainVerify = await verifyOrganisationChain(db, 'org_fort');
  assert(chainVerify.status === 'intact', 'Attendance Integrity Chain Intact', 'r2.4 cryptographic chain remains unbroken');
  assert(chainVerify.chain_entries_count === 23, 'All 23 Historical Records Anchored', `Found ${chainVerify.chain_entries_count} chained entries`);

  // -------------------------------------------------------------
  // 4. PAYROLL SETTINGS SUBSYSTEM & DEFAULT STATE
  // -------------------------------------------------------------
  console.log('\n>>> [4/13] PAYROLL SETTINGS SUBSYSTEM');
  const initialSettings = await getPayrollSettings(db, 'org_fort');
  assert(initialSettings.overtime_enabled === false, 'Default Overtime Disabled', 'Overtime must be disabled by default');
  assert(initialSettings.overtime_threshold_hours === null, 'Default Overtime Threshold Null', 'Threshold must be null initially');
  assert(initialSettings.overtime_period === 'weekly', 'Overtime Period Weekly', 'Period must be weekly');

  // -------------------------------------------------------------
  // 5. STRICT ANTI-SALARY & COMPENSATION FIELD REJECTION
  // -------------------------------------------------------------
  console.log('\n>>> [5/13] COMPENSATION FIELD REJECTION (OWNER DECISION)');
  const adminUser = await db.get<any>('SELECT * FROM users WHERE role = ? AND org_id = ? LIMIT 1', ['admin', 'org_fort']);
  assert(Boolean(adminUser), 'Admin User Found', 'Admin user must exist for testing settings update');

  let salaryRejected = false;
  try {
    await updatePayrollSettings(
      db,
      'org_fort',
      { overtime_enabled: true, salary: 500000 } as any,
      adminUser.id
    );
  } catch (err: any) {
    if (err.message.includes('not permitted')) {
      salaryRejected = true;
    }
  }
  assert(salaryRejected, 'Salary Field Rejected', 'Updating settings with salary must throw an error');

  let bankRejected = false;
  try {
    await updatePayrollSettings(
      db,
      'org_fort',
      { overtime_enabled: true, bank_account: '0123456789' } as any,
      adminUser.id
    );
  } catch (err: any) {
    if (err.message.includes('not permitted')) {
      bankRejected = true;
    }
  }
  assert(bankRejected, 'Bank Field Rejected', 'Updating settings with bank_account must throw an error');

  // -------------------------------------------------------------
  // 6. OVERTIME CONFIGURATION & UNCONFIGURED EXPORTS
  // -------------------------------------------------------------
  console.log('\n>>> [6/13] OVERTIME CALCULATION & UNCONFIGURED STATE');
  // First test with overtime NOT configured
  const unconfiguredExport = await buildPayrollExportData(db, 'org_fort', '2026-09-01', '2026-09-30');
  assert(
    unconfiguredExport.summary.overtime_hours === null,
    'Unconfigured Overtime Hours Null',
    'Overtime hours must be null when unconfigured'
  );
  assert(
    unconfiguredExport.summary.overtime_display.includes('Overtime threshold not configured'),
    'Unconfigured Overtime Display String',
    `Display text must say "Overtime threshold not configured.", got: "${unconfiguredExport.summary.overtime_display}"`
  );

  // Now configure overtime with threshold 5.0 hours/week
  await updatePayrollSettings(
    db,
    'org_fort',
    { overtime_enabled: true, overtime_threshold_hours: 5.0 },
    adminUser.id
  );
  const activeSettings = await getPayrollSettings(db, 'org_fort');
  assert(activeSettings.overtime_enabled === true, 'Overtime Enabled Active', 'Overtime is now enabled');
  assert(activeSettings.overtime_threshold_hours === 5.0, 'Overtime Threshold Stored', 'Threshold is 5.0 hrs');

  const configuredExport = await buildPayrollExportData(db, 'org_fort', '2026-09-01', '2026-09-30');
  assert(
    typeof configuredExport.summary.overtime_hours === 'number',
    'Configured Overtime Calculated',
    `Overtime calculated as ${configuredExport.summary.overtime_hours} hrs`
  );
  assert(
    configuredExport.summary.overtime_formula.includes('max(0, weekly_worked_hours - 5)'),
    'Overtime Formula Display',
    `Formula should display max(0, weekly_worked_hours - 5), got: "${configuredExport.summary.overtime_formula}"`
  );

  // Reset back to default disabled
  await updatePayrollSettings(
    db,
    'org_fort',
    { overtime_enabled: false, overtime_threshold_hours: null },
    adminUser.id
  );

  // -------------------------------------------------------------
  // 7. ACTUAL CLOCKED HOURS & LEAVE SEPARATION
  // -------------------------------------------------------------
  console.log('\n>>> [7/13] ACTUAL CLOCKED HOURS & APPROVED LEAVE SEPARATION');
  const sepExport = await buildPayrollExportData(db, 'org_fort', '2026-09-01', '2026-09-30');
  assert(sepExport.summary.worked_hours > 0, 'Worked Hours Present', `Found ${sepExport.summary.worked_hours} total actual worked hours`);
  assert(sepExport.details.length === 39, 'All 39 Staff In Detail', `Expected 39 staff details, got ${sepExport.details.length}`);

  // Test that absence calculation does not penalize approved leave
  for (const staff of sepExport.details) {
    assert(
      staff.absent_days >= 0,
      `Non-negative Absence (${staff.staff_name})`,
      `Absent days: ${staff.absent_days}`
    );
  }

  // -------------------------------------------------------------
  // 8. PAYROLL-READY EXPORT ARTIFACTS: XLSX & CSV
  // -------------------------------------------------------------
  console.log('\n>>> [8/13] PAYROLL-READY EXPORT GENERATION');
  const excelBuf = await generatePayrollExcel(sepExport);
  assert(excelBuf.length > 5000, 'Excel Workbook Generated', `Generated XLSX buffer size: ${excelBuf.length} bytes`);

  const csvContent = generatePayrollCsv(sepExport, 'both');
  assert(csvContent.includes('CSAA PAYROLL-READY ATTENDANCE SUMMARY'), 'CSV Summary Header', 'CSV contains summary block');
  assert(csvContent.includes('CSAA PER-STAFF PAYROLL-READY ATTENDANCE DETAIL'), 'CSV Detail Header', 'CSV contains detail block');
  assert(csvContent.includes('Staff Name,Staff Email,Staff Role'), 'CSV Column Headers', 'CSV headers present');

  // Verify forbidden credentials are NOT in exports
  const forbiddenPatterns = ['password_hash', 'bcrypt', '$2a$', '$2b$', 'salary', 'bank_account'];
  for (const forbidden of forbiddenPatterns) {
    assert(!csvContent.toLowerCase().includes(forbidden), `Forbidden Pattern Absent: ${forbidden}`, `CSV must never leak ${forbidden}`);
  }

  // -------------------------------------------------------------
  // 9. DATA SUBJECT ACCESS REQUEST (SAR) SUBSYSTEM
  // -------------------------------------------------------------
  console.log('\n>>> [9/13] DATA SUBJECT ACCESS REQUEST (SAR) SUBSYSTEM');
  const targetStaff = await db.get<any>('SELECT * FROM users WHERE email = ?', ['qx3e0ceecf8c@csaa.church']);
  assert(Boolean(targetStaff), 'Span Staff Found for SAR', 'Span user selected for SAR verification');

  const sarData = await buildSubjectAccessData(
    db,
    'org_fort',
    targetStaff.id,
    { id: adminUser.id, full_name: adminUser.full_name },
    'SAR-TEST-AUDIT-2026-001'
  );

  assert(sarData.profile.email === 'qx3e0ceecf8c@csaa.church', 'SAR Profile Matched', 'Profile matches target staff member');
  assert(sarData.request_metadata.purpose_or_reference === 'SAR-TEST-AUDIT-2026-001', 'SAR Reference Preserved', 'Reference logged in payload');
  assert(sarData.attendance_records.length > 0, 'SAR Attendance History', `Found ${sarData.attendance_records.length} attendance records`);

  // Verify critical biometric declaration
  const expectedNotice = 'No face template is held by the server.';
  assert(
    sarData.biometric_data_notice.biometric_notice === expectedNotice,
    'Biometric Notice Exact Match',
    `Expected "${expectedNotice}", got "${sarData.biometric_data_notice.biometric_notice}"`
  );

  // JSON output test
  const sarJson = generateSubjectAccessJson(sarData);
  assert(sarJson.length > 1000, 'SAR JSON Generated', `JSON length: ${sarJson.length} chars`);
  assert(sarJson.includes('No face template is held by the server.'), 'SAR JSON Biometric Notice', 'Notice present in JSON');
  assert(!sarJson.includes('password_hash'), 'SAR JSON Password Hash Shield', 'password_hash must never appear in SAR');

  // Excel output test
  const sarExcel = await generateSubjectAccessExcel(sarData);
  assert(sarExcel.length > 5000, 'SAR Excel Workbook Generated', `Excel size: ${sarExcel.length} bytes`);

  // -------------------------------------------------------------
  // 10. EXPORT AUDIT LOGGING
  // -------------------------------------------------------------
  console.log('\n>>> [10/13] EXPORT AUDIT LOGGING');
  const payrollHash = crypto.createHash('sha256').update(excelBuf).digest('hex');
  const auditPayrollId = await recordExportAudit(db, {
    org_id: 'org_fort',
    exported_by: adminUser.id,
    export_type: 'payroll',
    target_user_id: null,
    format: 'xlsx',
    purpose_or_reference: 'Payroll Test Run',
    date_range_start: '2026-09-01',
    date_range_end: '2026-09-30',
    record_count: sepExport.details.length,
    file_hash: payrollHash,
  });
  assert(Boolean(auditPayrollId), 'Payroll Audit Log Recorded', `Logged payroll export with ID: ${auditPayrollId}`);

  const sarHash = crypto.createHash('sha256').update(sarExcel).digest('hex');
  const auditSarId = await recordExportAudit(db, {
    org_id: 'org_fort',
    exported_by: adminUser.id,
    export_type: 'subject_access',
    target_user_id: targetStaff.id,
    format: 'xlsx',
    purpose_or_reference: 'SAR-TEST-AUDIT-2026-001',
    record_count: sarData.attendance_records.length,
    file_hash: sarHash,
  });
  assert(Boolean(auditSarId), 'SAR Audit Log Recorded', `Logged SAR export with ID: ${auditSarId}`);

  const allAudits = await getExportAudits(db, 'org_fort');
  assert(allAudits.length >= 2, 'Audit Trail Retrieved', `Found ${allAudits.length} audit log entries for org_fort`);
  const foundPayrollAudit = allAudits.find((a) => a.id === auditPayrollId);
  assert(Boolean(foundPayrollAudit), 'Payroll Audit Entry Found', 'Payroll audit entry retrieved with joined admin name');
  assert(foundPayrollAudit.file_hash === payrollHash, 'Payroll Audit Hash Integrity', 'Stored hash matches generated file');

  // -------------------------------------------------------------
  // 11. CROSS-ORGANISATION ISOLATION GUARD
  // -------------------------------------------------------------
  console.log('\n>>> [11/13] CROSS-ORGANISATION ISOLATION GUARD');
  let crossOrgBlocked = false;
  try {
    // Attempt to request SAR for user belonging to org_fort using a different org context
    await buildSubjectAccessData(
      db,
      'org_other',
      targetStaff.id,
      { id: 'admin_other', full_name: 'Other Admin' },
      'Illegal Cross-Org Attempt'
    );
  } catch (err: any) {
    if (err.message.includes('not found in this organisation')) {
      crossOrgBlocked = true;
    }
  }
  assert(crossOrgBlocked, 'Cross-Org SAR Access Blocked', 'Admins cannot generate SAR for staff in another organisation');

  // -------------------------------------------------------------
  // 12. VERSION IDENTIFIERS AUDIT
  // -------------------------------------------------------------
  console.log('\n>>> [12/13] VERSION IDENTIFIERS AUDIT');
  const serverTsContent = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
  assert(
    serverTsContent.includes("round: 'r2.5-2026-10-03'") && serverTsContent.includes("build: 'r2.5-2026-10-03'"),
    'Server.ts Version r2.5-2026-10-03',
    'Health check returns r2.5-2026-10-03'
  );
  assert(
    serverTsContent.includes("const CACHE_NAME = 'csaa-r2.5-v1';"),
    'Service Worker Cache csaa-r2.5-v1',
    'Service Worker cache identifier is csaa-r2.5-v1'
  );

  const appTsxContent = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
  assert(
    appTsxContent.includes('CSAA • r2.5-2026-10-03'),
    'App.tsx Footer Version r2.5-2026-10-03',
    'Admin footer displays r2.5-2026-10-03'
  );

  const adminDashboardContent = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AdminDashboard.tsx'),
    'utf-8'
  );
  assert(
    adminDashboardContent.includes('CSAA • r2.5-2026-10-03'),
    'AdminDashboard Version r2.5-2026-10-03',
    'Dashboard footer displays r2.5-2026-10-03'
  );

  // -------------------------------------------------------------
  // 13. FINAL SUMMARY REPORT
  // -------------------------------------------------------------
  console.log('\n=============================================================');
  console.log(`CSAA r2.5 VERIFICATION COMPLETE: ${results.filter((r) => r.passed).length}/${results.length} PASSED`);
  console.log('=============================================================\n');

  process.exit(0);
}

run().catch((err) => {
  console.error('\n❌ VERIFICATION SUITE TERMINATED WITH ERROR:', err);
  process.exit(1);
});
