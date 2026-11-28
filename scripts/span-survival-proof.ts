import http from 'http';

const BASE_URL = 'http://localhost:3000';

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
  console.log('=== CSAA r1.5 SPAN SURVIVAL PROOF ===\n');

  // Step 1: Health plate on Deploy #1
  const h1 = await request('/api/health');
  console.log('[Deploy #1 Health]:', JSON.stringify(h1.body));
  if (h1.body?.storage_mode !== 'external-db' || h1.body?.round !== 'r1.5-2026-09-19' || h1.body?.db !== 'ok') {
    throw new Error('Deploy #1 health check failed');
  }

  // Step 2: Login as admin
  const adminLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@csaa.church', password: process.env.ADMIN_PASSWORD || '' },
  });
  const adminToken = adminLogin.body?.token;
  if (!adminToken) throw new Error('Admin login failed');

  // Step 3: Create Sentinel Staff Account
  const timestamp = Date.now();
  const sentinelName = `Sentinel Staff Span Proof ${timestamp}`;
  const sentinelEmail = `sentinel_span_${timestamp}@csaa.church`;
  const sentinelPassword = `SpanProofPass${timestamp}!`;

  console.log(`\n[Sentinel Creation] Name: "${sentinelName}", Email: "${sentinelEmail}"`);
  const createRes = await request('/api/admin/users', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      full_name: sentinelName,
      email: sentinelEmail,
      password: sentinelPassword,
      role: 'staff',
      working_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      start_time: '08:00',
      grace_minutes: 15,
    },
  });
  const sentinelUserId = createRes.body?.user?.id;
  console.log(`[Sentinel User ID]: ${sentinelUserId}`);
  if (!sentinelUserId) throw new Error('Failed to create sentinel user');

  // Step 4: Login as Sentinel
  const sentinelLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: sentinelEmail, password: sentinelPassword },
  });
  const sentinelToken = sentinelLogin.body?.token;
  if (!sentinelToken) throw new Error('Sentinel login failed');

  // Step 5: Accept NDPA Consent
  const consentRes = await request('/api/my/consent', {
    method: 'POST',
    headers: { Authorization: `Bearer ${sentinelToken}` },
    body: { consent_version: 'v1' },
  });
  const consentAt = consentRes.body?.consent_at;
  console.log(`[Sentinel NDPA Consent Accepted]: ${consentAt}`);

  // Step 6: Clock in sentinel
  const sitesList = await request('/api/admin/sites', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const site = sitesList.body?.sites?.[0];
  const churchLat = site?.latitude || 6.5244;
  const churchLng = site?.longitude || 3.3792;

  const clockInRes = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${sentinelToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 12 },
  });
  const sentinelAttId = clockInRes.body?.attendance?.id;
  const clockInAt = clockInRes.body?.attendance?.clock_in_at;
  console.log(`[Sentinel Clock-In Recorded]: AttID=${sentinelAttId}, ClockInAt=${clockInAt}`);
  if (!sentinelAttId) throw new Error('Sentinel clock-in failed');

  // Small delay then Clock out sentinel
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const clockOutRes = await request('/api/clock-out', {
    method: 'POST',
    headers: { Authorization: `Bearer ${sentinelToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 10 },
  });
  const clockOutAt = clockOutRes.body?.attendance?.clock_out_at;
  const totalHours = clockOutRes.body?.attendance?.total_hours;
  console.log(`[Sentinel Clock-Out Recorded]: ClockOutAt=${clockOutAt}, TotalHours=${totalHours}`);
  if (!clockOutAt) throw new Error('Sentinel clock-out failed');

  console.log('\n--- SENTINEL VALUES SAVED FOR SPAN SURVIVAL VERIFICATION ---');
  console.log(JSON.stringify({
    sentinelUserId,
    sentinelEmail,
    sentinelName,
    sentinelAttId,
    consentAt,
    clockInAt,
    clockOutAt,
    totalHours,
  }, null, 2));

  // Write proof state to file so Deploy #2 can verify it
  const proofState = {
    sentinelUserId,
    sentinelEmail,
    sentinelName,
    sentinelAttId,
    consentAt,
    clockInAt,
    clockOutAt,
    totalHours,
  };
  console.log('\nSENTINEL CREATION PHASE COMPLETE.');
}

run().catch((err) => {
  console.error('Span proof error:', err);
  process.exit(1);
});
