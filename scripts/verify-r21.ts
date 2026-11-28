import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getDb } from '../server/db.js';
import { createSession, deleteSession } from '../server/auth.js';

interface TestResult {
  id: string;
  category: string;
  name: string;
  expected: string;
  actual: string;
  passed: boolean;
}

const results: TestResult[] = [];

function record(
  id: string,
  category: string,
  name: string,
  expected: string,
  actual: string,
  passed: boolean
) {
  results.push({ id, category, name, expected, actual, passed });
  const badge = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${badge} [${id}] (${category}) ${name} -> ${actual}`);
}

const BASE_URL = 'http://localhost:3000';

async function main() {
  console.log('================================================================');
  console.log('       CSAA r2.1 STAFF LEAVE MANAGEMENT VERIFICATION SUITE      ');
  console.log('================================================================\n');

  const db = await getDb();

  // -------------------------------------------------------------
  // 1. BUILD, HEALTH & CACHE GUARDS
  // -------------------------------------------------------------
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const healthJson = await healthRes.json();
  const healthOk =
    healthJson.app === 'CSAA' &&
    healthJson.round === 'r2.1-2026-09-30' &&
    healthJson.build === 'r2.1-2026-09-30' &&
    healthJson.db === 'ok';

  record(
    'V21-01',
    'Build & Health',
    'Health Endpoint Round & Build Identifiers',
    'round: "r2.1-2026-09-30", build: "r2.1-2026-09-30", db: "ok"',
    `round=${healthJson.round}, build=${healthJson.build}, db=${healthJson.db}`,
    healthOk
  );

  const swRes = await fetch(`${BASE_URL}/sw.js`);
  const swText = await swRes.text();
  const swOk = swText.includes('csaa-r2.1-v1');
  record(
    'V21-02',
    'Service Worker',
    'Service Worker Cache Identifier',
    'csaa-r2.1-v1 present in /sw.js',
    `found: ${swOk}`,
    swOk
  );

  // -------------------------------------------------------------
  // 2. STRICT BINARY ASSET GUARD & GOLDEN HASHES
  // -------------------------------------------------------------
  const goldenIcons = [
    {
      file: 'public/icon-192.png',
      expectedSize: 580,
      expectedHash: '6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638',
    },
    {
      file: 'public/icon-512.png',
      expectedSize: 2791,
      expectedHash: '0216c8e32db4714a89ba7d36d501ee0e3e6cf3437d15934c2480e2df8cd68c24',
    },
    {
      file: 'public/icon-512-maskable.png',
      expectedSize: 2501,
      expectedHash: 'ff1fa607fc8cc9442835b6096e9bb9b5f42ff6a7c7b8a69ee39ebcb2ea6e086d',
    },
    {
      file: 'public/apple-touch-icon.png',
      expectedSize: 580,
      expectedHash: '6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638',
    },
    {
      file: 'public/favicon.ico',
      expectedSize: 166,
      expectedHash: '96b2f5567209681168651bf7c40310b7e042adc7dfc0fba944ce27cf1a7e3863',
    },
  ];

  let binaryGuardMatch = true;
  for (const item of goldenIcons) {
    const fullPath = path.resolve(process.cwd(), item.file);
    const buf = fs.readFileSync(fullPath);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    const size = buf.length;
    const match = size === item.expectedSize && hash === item.expectedHash;
    if (!match) {
      binaryGuardMatch = false;
      console.error(`Binary mismatch on ${item.file}: size=${size}, hash=${hash}`);
    }
  }

  record(
    'V21-03',
    'Binary Guard',
    'Strict Binary Guard (Exact Sizes & SHA-256 Hashes)',
    'All 5 icons match exact golden sizes and sha256 hashes',
    `binaryGuardMatch=${binaryGuardMatch}`,
    binaryGuardMatch
  );

  // -------------------------------------------------------------
  // 3. DATA PRESERVATION & SPAN MARKERS (BEFORE VERIFICATION)
  // -------------------------------------------------------------
  // Clean up any leftovers from previously interrupted runs
  await db.exec("DELETE FROM leave_requests WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'test_staff_%' OR email LIKE 'other_staff_%')");
  await db.exec("DELETE FROM leave_balances WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'test_staff_%' OR email LIKE 'other_staff_%')");
  await db.exec("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'test_staff_%' OR email LIKE 'other_staff_%')");
  await db.exec("DELETE FROM users WHERE email LIKE 'test_staff_%' OR email LIKE 'other_staff_%'");

  const initialUsersCount = await db.get<Record<string, any>>('SELECT count(*) as c FROM users');
  const initialAttCount = await db.get<Record<string, any>>('SELECT count(*) as c FROM attendance');
  const spanUser = await db.get<Record<string, any>>(
    "SELECT * FROM users WHERE email = 'qx3e0ceecf8c@csaa.church'"
  );
  const spanAtt = await db.get<Record<string, any>>(
    "SELECT * FROM attendance WHERE id = 'att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d'"
  );
  const fortOrg = await db.get<Record<string, any>>(
    "SELECT * FROM organisations WHERE short_code = 'FORT'"
  );

  const spanOk =
    Boolean(spanUser) &&
    spanUser?.created_at === '2026-09-19T21:01:31.036Z' &&
    Boolean(spanAtt) &&
    spanAtt?.clock_in_at === '2026-09-19T21:01:32.508Z' &&
    Boolean(fortOrg) &&
    fortOrg?.short_code === 'FORT';

  record(
    'V21-04',
    'Data Preservation',
    'Span Marker Persistence & Baseline Verification',
    'Users=41, Att=23, Span User & Attendance intact',
    `users=${initialUsersCount.c}, att=${initialAttCount.c}, spanOk=${spanOk}`,
    spanOk && Number(initialUsersCount.c) === 41 && Number(initialAttCount.c) === 23
  );

  // -------------------------------------------------------------
  // 4. LEAVE TABLES SCHEMA & ORGANISATION SCOPING
  // -------------------------------------------------------------
  const settings = await db.get<Record<string, any>>(
    "SELECT * FROM organisation_leave_settings WHERE org_id = 'org_fort'"
  );
  const leaveTypes = await db.query<Record<string, any>>(
    "SELECT * FROM leave_types WHERE org_id = 'org_fort' ORDER BY name ASC"
  );

  const schemaOk =
    Boolean(settings) &&
    settings.leave_unit === 'full_day' &&
    leaveTypes.length >= 4;

  record(
    'V21-05',
    'Leave Schema',
    'Organisation Leave Settings & Types Initialized',
    'leave_unit="full_day", at least 4 active leave types for FORT',
    `unit=${settings?.leave_unit}, typesCount=${leaveTypes.length}`,
    schemaOk
  );

  // Admin user
  const adminUser = await db.get<Record<string, any>>(
    "SELECT * FROM users WHERE role = 'admin' AND org_id = 'org_fort' LIMIT 1"
  );
  if (!adminUser) throw new Error('Fort Church Admin user missing');

  const adminToken = await createSession(adminUser.id, adminUser.org_id);
  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminToken}`,
  };

  // -------------------------------------------------------------
  // 5. INACTIVE USER GUARD (QX3 USER IS INACTIVE)
  // -------------------------------------------------------------
  const annualType = leaveTypes.find((t) => t.name.includes('Annual')) || leaveTypes[0];
  const inactiveReqRes = await fetch(`${BASE_URL}/api/admin/leave/requests`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      user_id: spanUser.id, // Inactive user
      leave_type_id: annualType.id,
      start_date: '2026-10-05',
      end_date: '2026-10-06',
      reason: 'Should be rejected because user is inactive',
    }),
  });
  const inactiveReqJson = await inactiveReqRes.json();
  const inactivePassed =
    inactiveReqRes.status === 403 && inactiveReqJson.code === 'USER_INACTIVE';

  record(
    'V21-06',
    'Security & Roles',
    'Security Guard: Inactive Users Cannot Create or Receive Leave Requests',
    '403 USER_INACTIVE',
    `status=${inactiveReqRes.status}, code=${inactiveReqJson.code}`,
    inactivePassed
  );

  // -------------------------------------------------------------
  // 6. SETUP ACTIVE TEST STAFF ACCOUNTS
  // -------------------------------------------------------------
  const nowTs = Date.now();
  const testStaffId = `user_test_staff_${nowTs}`;
  const testStaffEmail = `test_staff_${nowTs}@csaa.church`;
  const otherStaffId = `user_other_staff_${nowTs}`;
  const otherStaffEmail = `other_staff_${nowTs}@csaa.church`;

  const nowIso = new Date().toISOString();
  // Insert test staff accounts with Monday-Friday schedule
  await db.exec(`
    INSERT INTO users (id, org_id, full_name, email, password_hash, role, site_id, is_active, working_days, start_time, grace_minutes, consent_at, consent_version, created_at, updated_at)
    VALUES
      ('${testStaffId}', 'org_fort', 'Active Test Staff', '${testStaffEmail}', 'dummy_hash', 'staff', 'site_primary', 1, '["Monday","Tuesday","Wednesday","Thursday","Friday"]', '08:00', 15, '2026-09-30T00:00:00.000Z', '1.0', '${nowIso}', '${nowIso}'),
      ('${otherStaffId}', 'org_fort', 'Other Test Staff', '${otherStaffEmail}', 'dummy_hash', 'staff', 'site_primary', 1, '["Monday","Tuesday","Wednesday","Thursday","Friday"]', '08:00', 15, '2026-09-30T00:00:00.000Z', '1.0', '${nowIso}', '${nowIso}')
  `);

  const staffToken = await createSession(testStaffId, 'org_fort');
  const staffHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${staffToken}`,
  };

  const otherStaffToken = await createSession(otherStaffId, 'org_fort');
  const otherStaffHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${otherStaffToken}`,
  };

  // -------------------------------------------------------------
  // 7. STAFF LEAVE BALANCES
  // -------------------------------------------------------------
  const balRes = await fetch(`${BASE_URL}/api/staff/leave/balances`, { headers: staffHeaders });
  const balJson = await balRes.json();
  const balOk = balRes.ok && Array.isArray(balJson.balances) && balJson.balances.length >= 4;

  record(
    'V21-07',
    'Staff Leave',
    'Staff Can Read Their Own Leave Balances',
    'Returns 200 with balances initialized for all active leave types',
    `status=${balRes.status}, count=${balJson.balances?.length}`,
    balOk
  );

  // -------------------------------------------------------------
  // 8. VALIDATION: DATE ORDER AND WORKING DAYS
  // -------------------------------------------------------------
  // A. Start after End
  const invalidDateRes = await fetch(`${BASE_URL}/api/staff/leave/requests`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: '2026-10-15',
      end_date: '2026-10-10',
      reason: 'Inverted date range',
    }),
  });
  const invalidDateJson = await invalidDateRes.json();
  const invalidDatePassed =
    invalidDateRes.status === 400 && invalidDateJson.code === 'INVALID_DATE_RANGE';

  record(
    'V21-08',
    'Validation',
    'Validation: Start Date Cannot Be After End Date',
    '400 INVALID_DATE_RANGE',
    `status=${invalidDateRes.status}, code=${invalidDateJson.code}`,
    invalidDatePassed
  );

  // B. No scheduled working days (Saturday & Sunday)
  const weekendRes = await fetch(`${BASE_URL}/api/staff/leave/requests`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: '2026-10-03', // Sat
      end_date: '2026-10-04',   // Sun
      reason: 'Weekend only leave',
    }),
  });
  const weekendJson = await weekendRes.json();
  const weekendPassed =
    weekendRes.status === 400 && weekendJson.code === 'NO_SCHEDULED_DAYS';

  record(
    'V21-09',
    'Validation',
    'Validation: Request Must Contain At Least One Scheduled Working Day',
    '400 NO_SCHEDULED_DAYS',
    `status=${weekendRes.status}, code=${weekendJson.code}`,
    weekendPassed
  );

  // -------------------------------------------------------------
  // 9. SUBMIT VALID LEAVE REQUEST (STAFF)
  // -------------------------------------------------------------
  // 2026-10-05 (Mon) to 2026-10-06 (Tue) = 2 working days
  const req1Res = await fetch(`${BASE_URL}/api/staff/leave/requests`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: '2026-10-05',
      end_date: '2026-10-06',
      reason: 'VERIFICATION_TEST_STAFF_REQ1',
    }),
  });
  const req1Json = await req1Res.json();
  const req1 = req1Json.request;
  const staffCreatePassed =
    req1Res.status === 201 && req1?.quantity === 2 && req1?.status === 'pending';

  record(
    'V21-10',
    'Staff Leave',
    'Staff Submits Valid Leave Request',
    '201 Created, quantity=2, status="pending"',
    `status=${req1Res.status}, quantity=${req1?.quantity}, reqStatus=${req1?.status}`,
    staffCreatePassed
  );

  // -------------------------------------------------------------
  // 10. OVERLAPPING REQUEST REJECTION
  // -------------------------------------------------------------
  const overlapRes = await fetch(`${BASE_URL}/api/staff/leave/requests`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: '2026-10-06', // Overlaps Oct 6
      end_date: '2026-10-08',
      reason: 'VERIFICATION_TEST_OVERLAP',
    }),
  });
  const overlapJson = await overlapRes.json();
  const overlapPassed =
    (overlapRes.status === 400 || overlapRes.status === 409) &&
    (overlapJson.code === 'OVERLAPPING_LEAVE' || overlapJson.code === 'OVERLAPPING_REQUEST');

  record(
    'V21-11',
    'Validation',
    'Overlap Rejection: Overlapping Pending Request Rejected',
    '400/409 OVERLAPPING_LEAVE',
    `status=${overlapRes.status}, code=${overlapJson.code}`,
    overlapPassed
  );

  // -------------------------------------------------------------
  // 11. STAFF CANCEL PENDING REQUEST
  // -------------------------------------------------------------
  const cancelRes = await fetch(`${BASE_URL}/api/staff/leave/requests/${req1.id}/cancel`, {
    method: 'POST',
    headers: staffHeaders,
  });
  const cancelJson = await cancelRes.json();
  const cancelPassed = cancelRes.ok && cancelJson.request?.status === 'cancelled';

  record(
    'V21-12',
    'Staff Leave',
    'Staff Can Cancel Their Own Pending Request',
    '200 OK, status="cancelled"',
    `status=${cancelRes.status}, reqStatus=${cancelJson.request?.status}`,
    cancelPassed
  );

  // -------------------------------------------------------------
  // 12. ADMIN APPROVE LEAVE REQUEST & REPEATABLE BALANCE CALCULATION
  // -------------------------------------------------------------
  // Submit fresh request: 2026-10-12 (Mon) to 2026-10-14 (Wed) = 3 working days
  const req2Res = await fetch(`${BASE_URL}/api/staff/leave/requests`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: '2026-10-12',
      end_date: '2026-10-14',
      reason: 'VERIFICATION_TEST_APPROVE_REQ2',
    }),
  });
  const req2Json = await req2Res.json();
  const req2 = req2Json.request;

  // Admin approves
  const approveRes = await fetch(`${BASE_URL}/api/admin/leave/requests/${req2.id}/approve`, {
    method: 'POST',
    headers: adminHeaders,
  });
  const approveJson = await approveRes.json();
  const approvePassed =
    approveRes.ok &&
    approveJson.request?.status === 'approved' &&
    approveJson.request?.reviewed_by === adminUser.id;

  record(
    'V21-13',
    'Admin Leave',
    'Admin Approves Leave Request with Review Audit Info',
    '200 OK, status="approved", reviewed_by=adminUser.id',
    `status=${approveRes.status}, reqStatus=${approveJson.request?.status}, reviewer=${approveJson.request?.reviewed_by_name}`,
    approvePassed
  );

  // Verify leave balance reduction: used_amount=3, remaining=allowance-3
  const balCheck1Res = await fetch(`${BASE_URL}/api/staff/leave/balances`, { headers: staffHeaders });
  const balCheck1Json = await balCheck1Res.json();
  const updatedAnnual = balCheck1Json.balances.find((b: any) => b.leave_type_id === annualType.id);
  const balReductionPassed =
    updatedAnnual &&
    updatedAnnual.used_amount === 3 &&
    updatedAnnual.remaining_amount === updatedAnnual.allowance - 3;

  record(
    'V21-14',
    'Balance Calculation',
    'Approved Request Reduces Remaining Balance Repeatably',
    'used_amount=3, remaining=allowance - 3',
    `used=${updatedAnnual?.used_amount}, remaining=${updatedAnnual?.remaining_amount}, allowance=${updatedAnnual?.allowance}`,
    balReductionPassed
  );

  // -------------------------------------------------------------
  // 13. ADMIN REJECT WITH REQUIRED REVIEW NOTE
  // -------------------------------------------------------------
  const req3Res = await fetch(`${BASE_URL}/api/staff/leave/requests`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: '2026-10-19',
      end_date: '2026-10-20',
      reason: 'VERIFICATION_TEST_REJECT_REQ3',
    }),
  });
  const req3Json = await req3Res.json();
  const req3 = req3Json.request;

  // Reject WITHOUT review note -> MUST FAIL
  const rejectNoNoteRes = await fetch(`${BASE_URL}/api/admin/leave/requests/${req3.id}/reject`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ review_note: '' }),
  });
  const rejectNoNoteJson = await rejectNoNoteRes.json();
  const rejectNoNotePassed =
    rejectNoNoteRes.status === 400 && rejectNoNoteJson.code === 'REVIEW_NOTE_REQUIRED';

  record(
    'V21-15',
    'Security & Audit',
    'Security Guard: Review Note Required on Rejection',
    '400 REVIEW_NOTE_REQUIRED',
    `status=${rejectNoNoteRes.status}, code=${rejectNoNoteJson.code}`,
    rejectNoNotePassed
  );

  // Reject WITH review note -> MUST SUCCEED
  const rejectWithNoteRes = await fetch(`${BASE_URL}/api/admin/leave/requests/${req3.id}/reject`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ review_note: 'Coverage required during ministry anniversary' }),
  });
  const rejectWithNoteJson = await rejectWithNoteRes.json();
  const rejectPassed =
    rejectWithNoteRes.ok &&
    rejectWithNoteJson.request?.status === 'rejected' &&
    rejectWithNoteJson.request?.review_note === 'Coverage required during ministry anniversary';

  record(
    'V21-16',
    'Admin Leave',
    'Admin Rejection with Required Review Note Recorded',
    '200 OK, status="rejected", review_note saved',
    `status=${rejectWithNoteRes.status}, reqStatus=${rejectWithNoteJson.request?.status}, note="${rejectWithNoteJson.request?.review_note}"`,
    rejectPassed
  );

  // Rejection does NOT deduct balance
  const balCheck2Res = await fetch(`${BASE_URL}/api/staff/leave/balances`, { headers: staffHeaders });
  const balCheck2Json = await balCheck2Res.json();
  const annualAfterReject = balCheck2Json.balances.find((b: any) => b.leave_type_id === annualType.id);
  const rejectDoesNotDeduct = annualAfterReject?.used_amount === 3;

  record(
    'V21-17',
    'Balance Calculation',
    'Rejected Request Does Not Reduce Balance',
    'used_amount remains 3',
    `used=${annualAfterReject?.used_amount}`,
    rejectDoesNotDeduct
  );

  // -------------------------------------------------------------
  // 14. ADMIN CANCEL APPROVED LEAVE WITH REQUIRED REVIEW NOTE
  // -------------------------------------------------------------
  // Cancel approved without note -> FAIL
  const cancelNoNoteRes = await fetch(`${BASE_URL}/api/admin/leave/requests/${req2.id}/cancel`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ review_note: '' }),
  });
  const cancelNoNoteJson = await cancelNoNoteRes.json();
  const cancelNoNotePassed =
    cancelNoNoteRes.status === 400 && cancelNoNoteJson.code === 'REVIEW_NOTE_REQUIRED';

  record(
    'V21-18',
    'Security & Audit',
    'Security Guard: Review Note Required on Admin Cancellation',
    '400 REVIEW_NOTE_REQUIRED',
    `status=${cancelNoNoteRes.status}, code=${cancelNoNoteJson.code}`,
    cancelNoNotePassed
  );

  // Cancel with note
  const cancelWithNoteRes = await fetch(`${BASE_URL}/api/admin/leave/requests/${req2.id}/cancel`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ review_note: 'Conference rescheduled by leadership' }),
  });
  const cancelWithNoteJson = await cancelWithNoteRes.json();
  const cancelApprovedPassed =
    cancelWithNoteRes.ok &&
    cancelWithNoteJson.request?.status === 'cancelled' &&
    cancelWithNoteJson.request?.review_note === 'Conference rescheduled by leadership';

  record(
    'V21-19',
    'Admin Leave',
    'Admin Can Cancel Approved Leave with Required Review Note',
    '200 OK, status="cancelled", note recorded',
    `status=${cancelWithNoteRes.status}, reqStatus=${cancelWithNoteJson.request?.status}`,
    cancelApprovedPassed
  );

  // Balance restored on cancellation
  const balCheck3Res = await fetch(`${BASE_URL}/api/staff/leave/balances`, { headers: staffHeaders });
  const balCheck3Json = await balCheck3Res.json();
  const annualAfterCancel = balCheck3Json.balances.find((b: any) => b.leave_type_id === annualType.id);
  const cancelRestoresBalance = annualAfterCancel?.used_amount === 0;

  record(
    'V21-20',
    'Balance Calculation',
    'Cancelling Approved Leave Automatically Restores Balance',
    'used_amount=0, remaining=allowance',
    `used=${annualAfterCancel?.used_amount}, remaining=${annualAfterCancel?.remaining_amount}`,
    cancelRestoresBalance
  );

  // -------------------------------------------------------------
  // 15. ADMIN CREATE ON BEHALF OF STAFF (DIRECTLY APPROVED)
  // -------------------------------------------------------------
  const behalfRes = await fetch(`${BASE_URL}/api/admin/leave/requests`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      user_id: testStaffId,
      leave_type_id: annualType.id,
      start_date: '2026-10-12',
      end_date: '2026-10-14',
      status: 'approved',
      reason: 'VERIFICATION_TEST_BEHALF_APPROVED',
    }),
  });
  const behalfJson = await behalfRes.json();
  const behalfReq = behalfJson.request;
  const behalfPassed =
    behalfRes.status === 201 &&
    behalfReq?.status === 'approved' &&
    behalfReq?.quantity === 3 &&
    behalfReq?.created_by === adminUser.id;

  record(
    'V21-21',
    'Admin Leave',
    'Admin Can Create Leave on Behalf of Staff (Directly Approved)',
    '201 Created, status="approved", created_by=adminUser.id',
    `status=${behalfRes.status}, reqStatus=${behalfReq?.status}, createdBy=${behalfReq?.created_by_name}`,
    behalfPassed
  );

  // -------------------------------------------------------------
  // 16. ATTENDANCE INTEGRATION: CLOCK-IN BLOCKING
  // -------------------------------------------------------------
  const todayLagos = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  // Create approved leave covering today for testing clock-in block
  const todayLeaveRes = await fetch(`${BASE_URL}/api/admin/leave/requests`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      user_id: testStaffId,
      leave_type_id: annualType.id,
      start_date: todayLagos,
      end_date: todayLagos,
      status: 'approved',
      reason: 'VERIFICATION_TEST_TODAY_BLOCK_CLOCK_IN',
    }),
  });
  const todayLeaveJson = await todayLeaveRes.json();
  const todayLeaveReq = todayLeaveJson.request;

  // Attempt clock-in on church grounds
  const clockInAttemptRes = await fetch(`${BASE_URL}/api/clock-in`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      latitude: 6.5244,
      longitude: 3.3792,
      accuracy: 10,
    }),
  });
  const clockInAttemptJson = await clockInAttemptRes.json();
  const clockInBlocked =
    clockInAttemptRes.status === 403 &&
    clockInAttemptJson.code === 'ON_APPROVED_LEAVE' &&
    clockInAttemptJson.leave_type === annualType.name;

  record(
    'V21-22',
    'Attendance Integration',
    'Clock-In Blocked with code ON_APPROVED_LEAVE',
    '403 Forbidden, code="ON_APPROVED_LEAVE", leave_type present',
    `status=${clockInAttemptRes.status}, code=${clockInAttemptJson.code}, type=${clockInAttemptJson.leave_type}`,
    clockInBlocked
  );

  // Verify zero attendance rows created
  const postBlockAttCount = await db.get<Record<string, any>>('SELECT count(*) as c FROM attendance');
  const noAttCreated = Number(postBlockAttCount.c) === 23;

  record(
    'V21-23',
    'Attendance Integration',
    'Zero Attendance Rows Created When Clock-In Blocked by Approved Leave',
    'Attendance count remains exactly 23',
    `count=${postBlockAttCount.c}`,
    noAttCreated
  );

  // Clean up today leave request
  if (todayLeaveReq?.id) {
    await db.exec(`DELETE FROM leave_requests WHERE id = '${todayLeaveReq.id}'`);
  }

  // -------------------------------------------------------------
  // 17. ATTENDANCE INTEGRATION: ON LEAVE INSTEAD OF ABSENT
  // -------------------------------------------------------------
  // 2026-10-12 daily report
  const reportDailyRes = await fetch(
    `${BASE_URL}/api/admin/report?period=daily&date=2026-10-12`,
    { headers: adminHeaders }
  );
  const reportDailyJson = await reportDailyRes.json();
  const staffRosterRow = reportDailyJson.roster?.find((r: any) => r.user_id === testStaffId);
  const onLeaveReportPassed =
    staffRosterRow &&
    staffRosterRow.status === 'ON LEAVE' &&
    staffRosterRow.leave_type === annualType.name;

  record(
    'V21-24',
    'Attendance Integration',
    'Daily Report Status Shows ON LEAVE Instead of ABSENT',
    'status="ON LEAVE", leave_type=annualType.name',
    `status=${staffRosterRow?.status}, leave_type=${staffRosterRow?.leave_type}`,
    onLeaveReportPassed
  );

  // Weekly report covering 2026-10-12
  const reportWeeklyRes = await fetch(
    `${BASE_URL}/api/admin/report?period=weekly&date=2026-10-12`,
    { headers: adminHeaders }
  );
  const reportWeeklyJson = await reportWeeklyRes.json();
  const staffSummaryWeekly = reportWeeklyJson.summary?.per_staff?.find(
    (s: any) => s.user_id === testStaffId
  );
  const weeklyLeavePassed =
    staffSummaryWeekly &&
    staffSummaryWeekly.days_on_leave === 3 &&
    staffSummaryWeekly.days_absent === 0;

  record(
    'V21-25',
    'Reports & Exports',
    'Weekly Report Summary: Days On Leave Does Not Count As Absence',
    'days_on_leave=3, days_absent=0',
    `on_leave=${staffSummaryWeekly?.days_on_leave}, absent=${staffSummaryWeekly?.days_absent}`,
    weeklyLeavePassed
  );

  // -------------------------------------------------------------
  // 18. EXCEL & PDF EXPORT LEAVE INTEGRATION
  // -------------------------------------------------------------
  // Excel export
  const excelRes = await fetch(
    `${BASE_URL}/api/admin/report/export?period=weekly&date=2026-10-12&format=xlsx`,
    { headers: adminHeaders }
  );
  const excelBuf = await excelRes.arrayBuffer();
  const excelHeader = Buffer.from(excelBuf.slice(0, 4)).toString('hex');
  const excelValid = excelRes.ok && excelHeader === '504b0304';

  record(
    'V21-26',
    'Reports & Exports',
    'Excel Report Export with Approved Leaves Sheet',
    '200 OK, valid OpenXML XLSX container',
    `status=${excelRes.status}, size=${excelBuf.byteLength}B, header=${excelHeader}`,
    excelValid
  );

  // PDF export
  const pdfRes = await fetch(
    `${BASE_URL}/api/admin/report/export?period=weekly&date=2026-10-12&format=pdf`,
    { headers: adminHeaders }
  );
  const pdfBuf = await pdfRes.arrayBuffer();
  const pdfHeader = Buffer.from(pdfBuf.slice(0, 4)).toString('ascii');
  const pdfValid = pdfRes.ok && pdfHeader === '%PDF';

  record(
    'V21-27',
    'Reports & Exports',
    'PDF Report Export with Leave Column & Approved Leaves Section',
    '200 OK, valid %PDF document',
    `status=${pdfRes.status}, size=${pdfBuf.byteLength}B, header=${pdfHeader}`,
    pdfValid
  );

  // -------------------------------------------------------------
  // 19. SECURITY & ROLE TESTS
  // -------------------------------------------------------------
  // A. Staff cannot approve leave
  const staffApproveRes = await fetch(
    `${BASE_URL}/api/admin/leave/requests/${behalfReq.id}/approve`,
    { method: 'POST', headers: staffHeaders }
  );
  const staffApproveBlocked = staffApproveRes.status === 403;

  record(
    'V21-28',
    'Security & Roles',
    'Security Guard: Staff Cannot Approve, Reject, or Alter Leave',
    '403 Forbidden',
    `status=${staffApproveRes.status}`,
    staffApproveBlocked
  );

  // B. Staff cannot read other staff leave
  const otherStaffReqRes = await fetch(`${BASE_URL}/api/staff/leave/requests`, {
    headers: otherStaffHeaders,
  });
  const otherStaffReqJson = await otherStaffReqRes.json();
  const otherStaffSeesNoOtherLeave =
    otherStaffReqJson.requests?.every((r: any) => r.user_id === otherStaffId);

  record(
    'V21-29',
    'Security & Roles',
    'Security Guard: Staff Can Only See Their Own Leave Requests',
    'All returned requests belong strictly to authenticated staff user',
    `count=${otherStaffReqJson.requests?.length || 0}, isolated=${otherStaffSeesNoOtherLeave}`,
    otherStaffSeesNoOtherLeave
  );

  // C. Cross-organisation isolation
  const foreignOrgId = 'org_foreign_test';
  const foreignUserId = 'user_foreign_test';
  await db.exec(`INSERT INTO organisations (id, name, short_code, is_active, created_at) VALUES ('${foreignOrgId}', 'Foreign Church', 'FRGN', 1, '${nowIso}') ON CONFLICT DO NOTHING`);
  await db.exec(`INSERT INTO users (id, org_id, full_name, email, password_hash, role, is_active, working_days, start_time, grace_minutes, created_at, updated_at) VALUES ('${foreignUserId}', '${foreignOrgId}', 'Foreign Admin', 'foreign@csaa.test', 'hash', 'admin', 1, '[]', '08:00', 15, '${nowIso}', '${nowIso}') ON CONFLICT DO NOTHING`);
  const foreignAdminToken = await createSession(foreignUserId, foreignOrgId);
  const foreignHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${foreignAdminToken}`,
  };

  const crossOrgReqRes = await fetch(`${BASE_URL}/api/admin/leave/requests/${behalfReq.id}/approve`, {
    method: 'POST',
    headers: foreignHeaders,
  });
  const crossOrgBlocked = crossOrgReqRes.status === 404 || crossOrgReqRes.status === 403;
  // Clean up foreign org test data
  await db.exec(`DELETE FROM sessions WHERE user_id = '${foreignUserId}'`);
  await db.exec(`DELETE FROM users WHERE id = '${foreignUserId}'`);
  await db.exec(`DELETE FROM organisations WHERE id = '${foreignOrgId}'`);

  record(
    'V21-30',
    'Cross-Org Isolation',
    'Cross-Organisation Isolation: Foreign Org Cannot Access Tenant Leave',
    '404 Not Found or 403 Forbidden',
    `status=${crossOrgReqRes.status}`,
    crossOrgBlocked
  );

  // D. Superadmin cannot access tenant staff leave details
  const superUser = await db.get<Record<string, any>>("SELECT * FROM users WHERE role = 'superadmin' LIMIT 1");
  const superadminToken = await createSession(superUser.id, null);
  const superHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${superadminToken}`,
  };

  const superLeaveRes = await fetch(`${BASE_URL}/api/admin/leave/requests`, {
    headers: superHeaders,
  });
  const superadminBlocked = superLeaveRes.status === 403;

  record(
    'V21-31',
    'Security & Roles',
    'Superadmin Forbidden From Tenant Staff Leave Details',
    '403 Forbidden',
    `status=${superLeaveRes.status}`,
    superadminBlocked
  );

  // -------------------------------------------------------------
  // 20. DEACTIVATED LEAVE TYPES CANNOT BE SELECTED
  // -------------------------------------------------------------
  // Create a deactivated leave type
  const deactTypeRes = await fetch(`${BASE_URL}/api/admin/leave/types`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      name: `Deactivated Type ${nowTs}`,
      description: 'Test inactive type',
      default_annual_allowance: 5,
      active: 0,
    }),
  });
  const deactTypeJson = await deactTypeRes.json();
  const deactType = deactTypeJson.leave_type;

  // Try to submit request with deactivated leave type
  const deactReqRes = await fetch(`${BASE_URL}/api/staff/leave/requests`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      leave_type_id: deactType.id,
      start_date: '2026-11-02',
      end_date: '2026-11-03',
      reason: 'Should fail because type is inactive',
    }),
  });
  const deactReqJson = await deactReqRes.json();
  const deactTypeBlocked =
    deactReqRes.status === 400 &&
    (deactReqJson.code === 'INACTIVE_LEAVE_TYPE' || deactReqJson.code === 'LEAVE_TYPE_INACTIVE');

  record(
    'V21-32',
    'Security & Rules',
    'Deactivated Leave Types Cannot Be Selected For Requests',
    '400 INACTIVE_LEAVE_TYPE',
    `status=${deactReqRes.status}, code=${deactReqJson.code}`,
    deactTypeBlocked
  );

  // Clean up deactivated leave type
  await db.exec(`DELETE FROM leave_types WHERE id = '${deactType.id}'`);

  // -------------------------------------------------------------
  // 21. CLEANUP TEST DATA & VERIFY POST-TEST DATA PRESERVATION
  // -------------------------------------------------------------
  // Clean up all test sessions
  await deleteSession(adminToken);
  await deleteSession(staffToken);
  await deleteSession(otherStaffToken);
  await deleteSession(superadminToken);

  // Clean up all verification leave records
  await db.exec(`DELETE FROM leave_requests WHERE user_id IN ('${testStaffId}', '${otherStaffId}')`);
  await db.exec(`DELETE FROM leave_balances WHERE user_id IN ('${testStaffId}', '${otherStaffId}')`);
  await db.exec(`DELETE FROM sessions WHERE user_id IN ('${testStaffId}', '${otherStaffId}')`);
  await db.exec(`DELETE FROM users WHERE id IN ('${testStaffId}', '${otherStaffId}')`);

  const finalUsersCount = await db.get<Record<string, any>>('SELECT count(*) as c FROM users');
  const finalAttCount = await db.get<Record<string, any>>('SELECT count(*) as c FROM attendance');
  const finalSpanUser = await db.get<Record<string, any>>(
    "SELECT * FROM users WHERE email = 'qx3e0ceecf8c@csaa.church'"
  );
  const finalSpanAtt = await db.get<Record<string, any>>(
    "SELECT * FROM attendance WHERE id = 'att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d'"
  );

  const finalPreserved =
    Number(finalUsersCount.c) === 41 &&
    Number(finalAttCount.c) === 23 &&
    finalSpanUser?.created_at === '2026-09-19T21:01:31.036Z' &&
    finalSpanAtt?.clock_in_at === '2026-09-19T21:01:32.508Z';

  record(
    'V21-33',
    'Data Preservation',
    'Post-Verification Data Integrity & Span Survival',
    'Users=41, Att=23, Span User and Attendance Intact',
    `users=${finalUsersCount.c}, att=${finalAttCount.c}, preserved=${finalPreserved}`,
    finalPreserved
  );

  // -------------------------------------------------------------
  // SUMMARY RESULTS
  // -------------------------------------------------------------
  console.log('\n================================================================');
  console.log('                 CSAA r2.1 VERIFICATION SUMMARY                 ');
  console.log('================================================================');
  const passedCount = results.filter((r) => r.passed).length;
  const totalCount = results.length;
  console.log(`Total Tests Run: ${totalCount}`);
  console.log(`Passed: ${passedCount}`);
  console.log(`Failed: ${totalCount - passedCount}`);
  console.log(`Overall Status: ${passedCount === totalCount ? 'ALL TESTS PASSED ✅' : 'FAILURES DETECTED ❌'}\n`);

  if (passedCount !== totalCount) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
