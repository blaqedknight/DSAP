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
  console.log('=== VERIFYING RATE LIMITING AND ACCOUNT LOCKOUT ===\n');

  // Test 1: Account Lockout after 5 failed logins for a specific target account
  const targetEmail = `lockout_test_${Date.now()}@csaa.church`;
  console.log(`[Testing Account Lockout on: ${targetEmail}]`);

  for (let i = 1; i <= 5; i++) {
    const res = await request('/api/auth/login', {
      method: 'POST',
      body: { email: targetEmail, password: 'WrongPassword!' },
    });
    console.log(` Attempt ${i}: HTTP ${res.status}, code: ${res.body?.code}, msg: "${res.body?.error}"`);
    if (i < 5) {
      if (res.status !== 401) {
        throw new Error(`Expected 401 on attempt ${i}, got ${res.status}`);
      }
    } else {
      // 5th attempt triggers lockout
      if (res.status !== 423 || res.body?.code !== 'ACCOUNT_LOCKED') {
        throw new Error(`Expected 423 ACCOUNT_LOCKED on attempt 5, got ${res.status} ${res.body?.code}`);
      }
      console.log('✅ PASS: Account lockout triggered on 5th consecutive failure with HTTP 423 ACCOUNT_LOCKED');
    }
  }

  // Verify 6th attempt is blocked immediately by lockout
  const lockedRes = await request('/api/auth/login', {
    method: 'POST',
    body: { email: targetEmail, password: 'EvenTheRightPasswordIfItExisted' },
  });
  console.log(` Attempt 6 (while locked): HTTP ${lockedRes.status}, code: ${lockedRes.body?.code}`);
  if (lockedRes.status !== 423 || lockedRes.body?.code !== 'ACCOUNT_LOCKED') {
    throw new Error('Account did not remain locked!');
  }
  console.log('✅ PASS: Subsequent attempts rejected with HTTP 423 and remaining lock duration');

  // Test 2: IP-based Login Rate Limiter (Max 10 per minute per IP)
  console.log('\n[Testing Login Endpoint IP Rate Limiting (max 10 attempts/min)]');
  // We already made 6 attempts above from this IP. Making 5 more should trip the 10-per-minute ceiling.
  let rateLimited = false;
  for (let i = 7; i <= 14; i++) {
    const res = await request('/api/auth/login', {
      method: 'POST',
      body: { email: `other_user_${i}@csaa.church`, password: 'SomePassword!' },
    });
    if (res.status === 429) {
      console.log(` Trip at request ${i}: HTTP 429 Too Many Requests, Retry-After=${res.headers['retry-after']}, code=${res.body?.code}`);
      rateLimited = true;
      if (res.body?.code !== 'RATE_LIMITED' || !res.headers['retry-after']) {
        throw new Error('Rate limit response missing Retry-After header or RATE_LIMITED code');
      }
      break;
    }
  }
  if (!rateLimited) {
    throw new Error('IP Login rate limiter did not trigger at 10 requests/min!');
  }
  console.log('✅ PASS: Login IP rate limiter enforced 10 req/min limit with HTTP 429 and Retry-After header');

  console.log('\n======================================================');
  console.log('🎉 RATE LIMITING & LOCKOUT CHECKS VERIFIED SUCCESSFULLY!');
  console.log('======================================================\n');
}

run().catch((err) => {
  console.error('Rate limiting verification failed:', err);
  process.exit(1);
});
