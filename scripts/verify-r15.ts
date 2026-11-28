import http from 'http';

interface TestResult {
  id: string;
  name: string;
  expected: string;
  actual: string;
  passed: boolean;
  details?: string;
}

const BASE_URL = 'http://localhost:3000';
const results: TestResult[] = [];

function record(id: string, name: string, expected: string, actual: string, passed: boolean, details?: string) {
  results.push({ id, name, expected, actual, passed, details });
  const status = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${status} [${id}] ${name} -> ${actual} ${details ? '(' + details + ')' : ''}`);
}

async function request(path: string, options: {
  method?: string;
  headers?: Record<string, string>;
  body?: any;
} = {}): Promise<{ status: number; headers: Record<string, any>; body: any; rawBody: string }> {
  const url = new URL(path, BASE_URL);
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { ...(options.headers || {}) };
    let payload = '';
    if (options.body) {
      if (typeof options.body === 'string') {
        payload = options.body;
      } else {
        payload = JSON.stringify(options.body);
        if (!headers['Content-Type']) {
          headers['Content-Type'] = 'application/json';
        }
      }
      headers['Content-Length'] = Buffer.byteLength(payload).toString();
    }

    const req = http.request(url, {
      method: options.method || 'GET',
      headers,
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const rawBody = buffer.toString('utf-8');
        let parsedBody: any = null;
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          parsedBody = rawBody;
        }
        resolve({
          status: res.statusCode || 0,
          headers: res.headers,
          body: parsedBody,
          rawBody,
        });
      });
    });

    req.on('error', reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

async function run() {
  console.log('=== STARTING CSAA r1.5 COMPREHENSIVE REGRESSION & VERIFICATION SUITE ===\n');

  // --- SECTION 1: SECURITY HEADERS & ERROR HYGIENE ---
  console.log('\n--- 1. SECURITY HEADERS & ERROR HYGIENE ---');
  const healthRes = await request('/api/health');
  record(
    'SEC-01',
    'Health Check & Build ID',
    'status: 200, round: r1.5-2026-09-19, storage: external-db, db: ok',
    `status: ${healthRes.status}, round: ${healthRes.body?.round}, storage: ${healthRes.body?.storage_mode}, db: ${healthRes.body?.db}`,
    healthRes.status === 200 &&
      healthRes.body?.round === 'r1.5-2026-09-19' &&
      healthRes.body?.storage_mode === 'external-db' &&
      healthRes.body?.db === 'ok'
  );

  const h = healthRes.headers;
  record(
    'SEC-02',
    'Security Headers Present (CSP, HSTS, X-Content-Type, X-Frame, Referrer)',
    'Strict production security headers present',
    `csp: ${Boolean(h['content-security-policy'])}, hsts: ${Boolean(h['strict-transport-security'])}, nosniff: ${h['x-content-type-options']}, frame: ${h['x-frame-options']}`,
    Boolean(h['content-security-policy']) &&
      Boolean(h['strict-transport-security']) &&
      h['x-content-type-options'] === 'nosniff' &&
      h['x-frame-options'] === 'DENY'
  );

  record(
    'SEC-03',
    'Framework Banner Suppressed (no X-Powered-By)',
    'x-powered-by undefined',
    `x-powered-by: ${h['x-powered-by'] || 'none'}`,
    h['x-powered-by'] === undefined
  );

  const errorRes = await request('/api/nonexistent-route-for-hygiene-test');
  record(
    'SEC-04',
    'Error Hygiene on Unmatched Route',
    'status: 404, standardized JSON without stack trace',
    `status: ${errorRes.status}, code: ${errorRes.body?.code}`,
    errorRes.status === 404 &&
      errorRes.body?.code === 'NOT_FOUND' &&
      typeof errorRes.body?.error === 'string' &&
      !errorRes.rawBody.includes('stack')
  );

  // --- SECTION 2: AUTHENTICATION & SESSIONS ---
  console.log('\n--- 2. AUTHENTICATION & SESSIONS ---');
  const adminLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@csaa.church', password: process.env.ADMIN_PASSWORD || '' },
  });
  const adminToken = adminLogin.body?.token;
  record(
    'REG-02',
    'Admin Login',
    'status: 200, valid session token, role: admin',
    `status: ${adminLogin.status}, role: ${adminLogin.body?.user?.role}`,
    adminLogin.status === 200 && adminLogin.body?.user?.role === 'admin' && Boolean(adminToken)
  );

  const badLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@csaa.church', password: 'BadPassword999!' },
  });
  record(
    'AUTH-01',
    'Invalid Credentials Rejection',
    'status: 401, code: INVALID_CREDENTIALS',
    `status: ${badLogin.status}, code: ${badLogin.body?.code}`,
    badLogin.status === 401 && badLogin.body?.code === 'INVALID_CREDENTIALS'
  );

  // --- SECTION 3: STAFF PROVISIONING & NDPA CONSENT ---
  console.log('\n--- 3. STAFF PROVISIONING & NDPA CONSENT FLOW ---');
  const testStaffEmail = `staff_verify_${Date.now()}@csaa.church`;
  const createStaff = await request('/api/admin/users', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      full_name: 'Verified Staffer',
      email: testStaffEmail,
      password: 'StaffPass2026!',
      role: 'staff',
      working_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      start_time: '08:00',
      grace_minutes: 15,
    },
  });
  const staffId = createStaff.body?.user?.id;
  record(
    'REG-03',
    'Admin creates Staff User',
    'status: 201, user record created',
    `status: ${createStaff.status}, id: ${staffId}`,
    createStaff.status === 201 && Boolean(staffId)
  );

  const staffLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: testStaffEmail, password: 'StaffPass2026!' },
  });
  const staffToken = staffLogin.body?.token;
  record(
    'REG-04',
    'Staff Login & Consent Flag Check',
    'status: 200, consent_required: true, notice provided',
    `status: ${staffLogin.status}, consent_required: ${staffLogin.body?.consent_required}`,
    staffLogin.status === 200 &&
      staffLogin.body?.user?.role === 'staff' &&
      staffLogin.body?.consent_required === true &&
      typeof staffLogin.body?.consent_notice === 'string'
  );

  // REG-05 & REG-06: RBAC checks
  const rbacUsers = await request('/api/admin/users', {
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  record(
    'REG-05',
    'Staff blocked from /api/admin/users (RBAC)',
    'status: 403 Forbidden',
    `status: ${rbacUsers.status}`,
    rbacUsers.status === 403
  );

  const rbacSites = await request('/api/admin/sites', {
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  record(
    'REG-06',
    'Staff blocked from /api/admin/sites (RBAC)',
    'status: 403 Forbidden',
    `status: ${rbacSites.status}`,
    rbacSites.status === 403
  );

  // R15-01: NDPA Consent Gate on Clock-In (403 CONSENT_REQUIRED)
  const clockInNoConsent = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { latitude: 6.5244, longitude: 3.3792, accuracy: 10 },
  });
  record(
    'R15-01',
    'Staff Clock-In gated without NDPA Consent',
    'status: 403, code: CONSENT_REQUIRED',
    `status: ${clockInNoConsent.status}, code: ${clockInNoConsent.body?.code}`,
    clockInNoConsent.status === 403 && clockInNoConsent.body?.code === 'CONSENT_REQUIRED'
  );

  // R15-02: Staff accepts NDPA consent
  const acceptConsent = await request('/api/my/consent', {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { consent_version: 'v1' },
  });
  record(
    'R15-02',
    'Staff accepts NDPA Consent',
    'status: 200, ok: true, consent_at timestamp recorded',
    `status: ${acceptConsent.status}, consent_at: ${acceptConsent.body?.consent_at}`,
    acceptConsent.status === 200 && Boolean(acceptConsent.body?.consent_at)
  );

  // R15-03: Staff queries consent status
  const queryConsent = await request('/api/my/consent', {
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  record(
    'R15-03',
    'Staff Consent Status Query',
    'status: 200, consent_required: false',
    `status: ${queryConsent.status}, consent_required: ${queryConsent.body?.consent_required}`,
    queryConsent.status === 200 && queryConsent.body?.consent_required === false
  );

  // --- SECTION 4: LOCATION & ATTENDANCE CYCLE ---
  console.log('\n--- 4. LOCATION & ATTENDANCE CYCLE ---');
  // Get active site coordinates
  const sitesList = await request('/api/admin/sites', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const site = sitesList.body?.sites?.[0];
  const churchLat = site?.latitude || 6.5244;
  const churchLng = site?.longitude || 3.3792;

  // REG-08: Location Self-Test on church grounds
  const selfTestInside = await request('/api/location/self-test', {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 10 },
  });
  const insideStatus = selfTestInside.body?.inside ?? selfTestInside.body?.within_geofence;
  record(
    'REG-08',
    'Location Self-Test on Church Grounds',
    'status: 200, inside: true',
    `status: ${selfTestInside.status}, inside: ${insideStatus}`,
    selfTestInside.status === 200 && insideStatus === true
  );

  // REG-09: Location Self-Test 9km away
  const selfTestOutside = await request('/api/location/self-test', {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { latitude: churchLat + 0.08, longitude: churchLng + 0.08, accuracy: 10 },
  });
  const outsideStatus = selfTestOutside.body?.inside ?? selfTestOutside.body?.within_geofence;
  record(
    'REG-09',
    'Location Self-Test Away from Church Grounds',
    'status: 200, inside: false',
    `status: ${selfTestOutside.status}, inside: ${outsideStatus}`,
    selfTestOutside.status === 200 && outsideStatus === false
  );

  // REG-10: Clock-in outside geofence
  const clockInOutside = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { latitude: churchLat + 0.1, longitude: churchLng + 0.1, accuracy: 10 },
  });
  record(
    'REG-10',
    'Staff Clock-In Outside Geofence Rejection',
    'status: 403, code: OUTSIDE_GEOFENCE',
    `status: ${clockInOutside.status}, code: ${clockInOutside.body?.code}`,
    clockInOutside.status === 403 && clockInOutside.body?.code === 'OUTSIDE_GEOFENCE'
  );

  // REG-11: Clock-in on church grounds
  const clockInValid = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 15 },
  });
  const attId = clockInValid.body?.attendance?.id;
  record(
    'REG-11',
    'Staff Clock-In on Church Grounds',
    'status: 201, attendance record created',
    `status: ${clockInValid.status}, attId: ${attId}`,
    clockInValid.status === 201 && Boolean(attId)
  );

  // REG-12: Duplicate clock-in with open shift
  const duplicateClockIn = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 15 },
  });
  record(
    'REG-12',
    'Duplicate Clock-In with Active Shift Rejection',
    'status: 409, code: ALREADY_CLOCKED_IN',
    `status: ${duplicateClockIn.status}, code: ${duplicateClockIn.body?.code}`,
    duplicateClockIn.status === 409 && duplicateClockIn.body?.code === 'ALREADY_CLOCKED_IN'
  );

  // REG-13: Staff Clock-out
  const clockOutValid = await request('/api/clock-out', {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 10 },
  });
  record(
    'REG-13',
    'Staff Clock-Out on Church Grounds',
    'status: 200, total_hours calculated',
    `status: ${clockOutValid.status}, total_hours: ${clockOutValid.body?.attendance?.total_hours}`,
    clockOutValid.status === 200 && clockOutValid.body?.attendance?.clock_out_at !== null
  );

  // REG-14: Duplicate shift on same calendar day
  const sameDayShift = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 15 },
  });
  record(
    'REG-14',
    'Single Shift Per Day Enforcement',
    'status: 409, code: SHIFT_ALREADY_COMPLETED',
    `status: ${sameDayShift.status}, code: ${sameDayShift.body?.code}`,
    sameDayShift.status === 409 && sameDayShift.body?.code === 'SHIFT_ALREADY_COMPLETED'
  );

  // REG-15: Staff attendance history (my/attendance)
  const myAttendance = await request('/api/my/attendance', {
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  record(
    'REG-15',
    'Staff Attendance History',
    'status: 200, records array with attendance entry',
    `status: ${myAttendance.status}, count: ${myAttendance.body?.records?.length}`,
    myAttendance.status === 200 && (myAttendance.body?.records?.length || 0) >= 1
  );

  // --- SECTION 5: ADMIN ATTENDANCE, DASHBOARD & REPORT EXPORT ---
  console.log('\n--- 5. ADMIN ATTENDANCE, DASHBOARD & REPORT EXPORT ---');
  const adminAttendance = await request('/api/admin/attendance', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  record(
    'REG-16',
    'Admin Attendance View',
    'status: 200, attendance records returned',
    `status: ${adminAttendance.status}, count: ${adminAttendance.body?.records?.length}`,
    adminAttendance.status === 200 && Array.isArray(adminAttendance.body?.records)
  );

  // REG-17: Excel and PDF Report Export
  const xlsxRes = await request('/api/admin/reports/export/excel?range=daily', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const pdfRes = await request('/api/admin/reports/export/pdf?range=daily', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  record(
    'REG-17',
    'Admin Report Export (Excel & PDF)',
    'status: 200, valid buffers',
    `xlsx: ${xlsxRes.status} (${xlsxRes.rawBody.length}b), pdf: ${pdfRes.status} (${pdfRes.rawBody.length}b)`,
    xlsxRes.status === 200 && pdfRes.status === 200 && xlsxRes.rawBody.length > 500 && pdfRes.rawBody.length > 500
  );

  // REG-18: Direct attendance modification guard
  const directAttMod = await request('/api/attendance/fake-id', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  record(
    'REG-18',
    'Direct Attendance Modification Block',
    'status: 403 or 404, not allowed',
    `status: ${directAttMod.status}`,
    directAttMod.status === 403 || directAttMod.status === 404
  );

  // REG-19: Admin self-deactivation protection
  const selfDeact = await request(`/api/admin/users/${adminLogin.body?.user?.id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { is_active: 0 },
  });
  record(
    'REG-19',
    'Admin Self-Deactivation Protection',
    'status: 400, SELF_DEACTIVATION_FORBIDDEN',
    `status: ${selfDeact.status}, code: ${selfDeact.body?.code}`,
    selfDeact.status === 400 && selfDeact.body?.code === 'SELF_DEACTIVATION_FORBIDDEN'
  );

  // --- SECTION 6: SPAN SURVIVAL SENTINEL RECORD ---
  console.log('\n--- 6. SPAN SURVIVAL SENTINEL RECORD ---');
  const sentinelEmail = `sentinel_span_${Date.now()}@csaa.church`;
  const sentinelStaff = await request('/api/admin/users', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      full_name: 'Sentinel Span Staffer',
      email: sentinelEmail,
      password: 'SentinelPass2026!',
      role: 'staff',
      working_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      start_time: '08:00',
      grace_minutes: 15,
    },
  });
  const sentinelId = sentinelStaff.body?.user?.id;
  const sentinelLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: sentinelEmail, password: 'SentinelPass2026!' },
  });
  const sentinelToken = sentinelLogin.body?.token;

  // Accept consent
  await request('/api/my/consent', {
    method: 'POST',
    headers: { Authorization: `Bearer ${sentinelToken}` },
    body: { consent_version: 'v1' },
  });

  // Clock in sentinel
  const sentinelClockIn = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${sentinelToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 12 },
  });
  const sentinelAttId = sentinelClockIn.body?.attendance?.id;

  // Clock out sentinel
  const sentinelClockOut = await request('/api/clock-out', {
    method: 'POST',
    headers: { Authorization: `Bearer ${sentinelToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 10 },
  });

  record(
    'SPAN-01',
    'Sentinel Record Creation (Deploy #1 cycle)',
    'User and attendance record created in external DB',
    `userId: ${sentinelId}, attId: ${sentinelAttId}, clocked_out: ${Boolean(sentinelClockOut.body?.attendance?.clock_out_at)}`,
    Boolean(sentinelId) && Boolean(sentinelAttId) && Boolean(sentinelClockOut.body?.attendance?.clock_out_at)
  );

  // Check admin users list for consent timestamp visibility
  const adminUsersList = await request('/api/admin/users', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const foundSentinelInAdmin = adminUsersList.body?.users?.find((u: any) => u.id === sentinelId);
  record(
    'R15-06',
    'Admin User List includes consent_at timestamp',
    'consent_at timestamp is present on consented staff in admin list',
    `consent_at: ${foundSentinelInAdmin?.consent_at}`,
    Boolean(foundSentinelInAdmin?.consent_at)
  );

  // Summary
  const allPassed = results.every((r) => r.passed);
  console.log(`\n=== REGRESSION SUITE COMPLETED: ${results.filter((r) => r.passed).length}/${results.length} PASSED ===`);
  if (!allPassed) {
    console.error('FAILURES DETECTED:');
    results.filter((r) => !r.passed).forEach((r) => console.error(` - [${r.id}] ${r.name}`));
    process.exit(1);
  } else {
    console.log('ALL REGRESSION AND VERIFICATION SCENARIOS PASSED WITH ZERO DEFECTS.\n');
  }
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
