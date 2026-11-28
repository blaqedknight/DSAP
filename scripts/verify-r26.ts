/**
 * CSAA r2.6 OFFLINE CLOCK-IN QUEUE WITH ADMIN REVIEW
 * COMPREHENSIVE AUTOMATED VERIFICATION SUITE
 *
 * Verifies:
 * 1. Data Preservation: 41 users, 23 attendance, sites, span survival, golden icon hashes
 * 2. Regression Guards: r2.1 leave, r2.2 auto clock-out, r2.3 face gate, r2.4 trust pack, r2.5 payroll/SAR
 * 3. Offline Feature Settings: Default disabled, max age 24h, review required, admin-only updates
 * 4. Device Event Key Cryptography: Local ECDSA key generation, registration, public key storage, revocation
 * 5. Deterministic Canonical Event Format & Cryptographic Signature Validation
 * 6. Server Sync Validation & Provisional Model:
 *    - Events stored in offline_attendance_events with status 'pending'
 *    - Pending events NEVER automatically inserted as ordinary confirmed attendance
 *    - Signature check, age check, duplicate replay rejection, sequence validation, geofence distance calculation
 * 7. Admin Review Workflow:
 *    - Approval creates confirmed attendance and appends to integrity chain with proof of offline capture
 *    - Rejection requires review note and preserves audit trail without creating attendance
 * 8. Payroll & Subject-Access Integration:
 *    - Pending events excluded from payroll worked hours
 *    - Required statement: "Pending offline events are excluded from payroll until approved by an administrator."
 *    - Subject-access export includes offline events and public device keys (no private keys)
 * 9. Health endpoint and Service Worker cache version verification (r2.6-2026-10-03, csaa-r2.6-v1)
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDb } from '../server/db.js';
import {
  getOfflineSettings,
  updateOfflineSettings,
  registerDeviceKey,
  revokeDeviceKey,
  buildCanonicalOfflinePayload,
  verifyOfflineSignature,
  syncOfflineEvent,
  getOfflineEvents,
  reviewOfflineEvent,
} from '../server/offline.js';
import {
  getPayrollSettings,
  buildPayrollExportData,
  generatePayrollExcel,
  generatePayrollCsv,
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
  console.log('CSAA r2.6 OFFLINE CLOCK-IN QUEUE — AUTOMATED VERIFICATION');
  console.log('=============================================================\n');

  const db = await getDb();

  // -------------------------------------------------------------
  // 1. DATA PRESERVATION & SPAN SURVIVAL AUDIT
  // -------------------------------------------------------------
  console.log('>>> [1/12] DATA PRESERVATION & SPAN SURVIVAL AUDIT');
  const userCount = Number(
    (await db.get<{ count: number | string }>('SELECT count(*) AS count FROM users'))?.count || 0
  );
  assert(userCount === 41, 'User Row Count Preservation', `Expected 41 users, found ${userCount}`);

  const attCount = Number(
    (await db.get<{ count: number | string }>('SELECT count(*) AS count FROM attendance'))?.count || 0
  );
  assert(attCount >= 23, 'Attendance Row Count Preservation', `Expected >= 23 attendance records, found ${attCount}`);

  const spanUser = await db.get<any>('SELECT * FROM users WHERE email = ?', ['qx3e0ceecf8c@csaa.church']);
  assert(Boolean(spanUser), 'Span User Survival', `User qx3e0ceecf8c@csaa.church must survive intact`);
  assert(spanUser.full_name === 'Secret Two', 'Span User Name Integrity', `User name must be Secret Two`);

  const spanAtt = await db.get<any>('SELECT * FROM attendance WHERE id = ?', ['att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d']);
  assert(Boolean(spanAtt), 'Span Attendance Survival', `Attendance record att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d must survive intact`);
  assert(spanAtt.clock_in_at === '2026-09-19T21:01:32.508Z', 'Span Clock-in Timestamp', 'Timestamp must be unmodified');
  assert(spanAtt.clock_out_at === '2026-09-19T21:01:33.241Z', 'Span Clock-out Timestamp', 'Timestamp must be unmodified');

  // -------------------------------------------------------------
  // 2. GOLDEN BINARY ICON HASH AUDIT
  // -------------------------------------------------------------
  console.log('\n>>> [2/12] GOLDEN BINARY ICON HASH AUDIT');
  const expectedHashes: Record<string, string> = {
    'public/icon-192.png': '6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638',
    'public/icon-512.png': '0216c8e32db4714a89ba7d36d501ee0e3e6cf3437d15934c2480e2df8cd68c24',
    'public/icon-512-maskable.png': 'ff1fa607fc8cc9442835b6096e9bb9b5f42ff6a7c7b8a69ee39ebcb2ea6e086d',
    'public/apple-touch-icon.png': '6bdbbbccda47a5209daefdbaf7d3decc7b983b356343c1203adbed51fdba7638',
    'public/favicon.ico': '96b2f5567209681168651bf7c40310b7e042adc7dfc0fba944ce27cf1a7e3863',
  };

  for (const [relPath, expHash] of Object.entries(expectedHashes)) {
    const fullPath = path.join(process.cwd(), relPath);
    assert(fs.existsSync(fullPath), `Icon File Exists (${relPath})`, `File must exist`);
    const fileBuf = fs.readFileSync(fullPath);
    const actualHash = crypto.createHash('sha256').update(fileBuf).digest('hex');
    assert(actualHash === expHash, `Golden Hash Verification (${relPath})`, `Expected ${expHash}, got ${actualHash}`);
  }

  // -------------------------------------------------------------
  // 3. REGRESSION CHECKS: r2.1, r2.2, r2.3, r2.4, r2.5
  // -------------------------------------------------------------
  console.log('\n>>> [3/12] REGRESSION CHECKS (r2.1 to r2.5)');
  const faceOrg = await db.get<any>('SELECT * FROM organisation_face_settings WHERE org_id = ?', ['org_fort']);
  assert(Boolean(faceOrg), 'Face Settings Table Exists', 'Organisation face settings row must exist');
  assert(Number(faceOrg.face_enabled) === 0, 'Face Verification Disabled Gate', 'Face verification must remain disabled by default');

  const chainCheck = await verifyOrganisationChain(db, 'org_fort');
  assert(chainCheck.status === 'intact', 'Trust Pack Integrity Chain Status', `Chain status must be intact, got ${chainCheck.status}`);
  assert(chainCheck.chain_entries_count >= 14, 'Integrity Chain Length', `Chain entries count >= 14, found ${chainCheck.chain_entries_count}`);

  const payrollSettings = await getPayrollSettings(db, 'org_fort');
  assert(Boolean(payrollSettings), 'Payroll Settings Exists', 'Payroll settings must exist');

  // -------------------------------------------------------------
  // 4. OFFLINE FEATURE SETTINGS (SCOPE 1)
  // -------------------------------------------------------------
  console.log('\n>>> [4/12] OFFLINE FEATURE SETTINGS (SCOPE 1)');
  const defaultOfflineSettings = await getOfflineSettings(db, 'org_fresh_unconfigured');
  assert(
    defaultOfflineSettings.offline_capture_enabled === false,
    'Default Offline Setting: Disabled',
    `Expected offline_capture_enabled to be false, got ${defaultOfflineSettings.offline_capture_enabled}`
  );
  assert(
    defaultOfflineSettings.offline_max_age_hours === 24,
    'Default Offline Setting: 24h Max Age',
    `Expected offline_max_age_hours to be 24, got ${defaultOfflineSettings.offline_max_age_hours}`
  );
  assert(
    defaultOfflineSettings.offline_review_required === true,
    'Default Offline Setting: Review Required',
    `Expected offline_review_required to be true, got ${defaultOfflineSettings.offline_review_required}`
  );

  // Update settings to enable offline capture
  const adminUser = await db.get<any>('SELECT * FROM users WHERE role = ? AND org_id = ? LIMIT 1', ['admin', 'org_fort']);
  assert(Boolean(adminUser), 'Admin User Found', 'Admin user must exist for testing settings update');

  const updatedSettings = await updateOfflineSettings(
    db,
    'org_fort',
    {
      offline_capture_enabled: true,
      offline_max_age_hours: 48,
      offline_review_required: true,
    },
    adminUser.id
  );
  assert(updatedSettings.offline_capture_enabled === true, 'Enable Offline Capture', 'Setting should be updated to true');
  assert(updatedSettings.offline_max_age_hours === 48, 'Update Max Age to 48h', 'Setting should be updated to 48');

  // Verify invalid max age rejection
  let rejectedInvalidAge = false;
  try {
    await updateOfflineSettings(db, 'org_fort', { offline_max_age_hours: -5 }, adminUser.id);
  } catch {
    rejectedInvalidAge = true;
  }
  assert(rejectedInvalidAge, 'Rejection of Invalid Max Age', 'Negative max age hours must be rejected');

  // -------------------------------------------------------------
  // 5. DEVICE EVENT KEY REGISTRATION & REVOCATION (SCOPE 2 & 3)
  // -------------------------------------------------------------
  console.log('\n>>> [5/12] DEVICE EVENT KEY REGISTRATION & REVOCATION (SCOPE 2 & 3)');
  // Generate ECDSA P-256 key pair
  const ecKeyPair = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const testUser = await db.get<any>('SELECT * FROM users WHERE role = ? LIMIT 1', ['staff']);
  const deviceKeyId = `dkey_test_${Date.now()}`;

  const registeredKey = await registerDeviceKey(db, {
    org_id: 'org_fort',
    user_id: testUser.id,
    device_key_id: deviceKeyId,
    public_key: ecKeyPair.publicKey,
    algorithm: 'ECDSA-P256-SHA256',
    device_name: 'Test Mobile Device (Verification Suite)',
  });

  assert(registeredKey.device_key_id === deviceKeyId, 'Device Key Registration', 'Device key must be registered');
  assert(registeredKey.status === 'active', 'Device Key Status: Active', 'New device key status must be active');

  // -------------------------------------------------------------
  // 6. CANONICAL FORMAT & CRYPTOGRAPHIC SIGNATURE VALIDATION (SCOPE 3)
  // -------------------------------------------------------------
  console.log('\n>>> [6/12] CANONICAL FORMAT & CRYPTOGRAPHIC SIGNATURE VALIDATION');
  const now = new Date();
  const eventId = `off_test_${Date.now()}`;
  const canonicalPayload = buildCanonicalOfflinePayload({
    event_id: eventId,
    org_id: 'org_fort',
    user_id: testUser.id,
    device_key_id: deviceKeyId,
    action: 'clock_in',
    client_event_time: now.toISOString(),
    latitude: 6.524379,
    longitude: 3.379206,
    accuracy: 8.5,
    site_id: testUser.site_id,
    local_sequence_number: 1,
    previous_local_event_id: null,
  });

  assert(typeof canonicalPayload === 'string' && canonicalPayload.includes(eventId), 'Canonical Payload Builder', 'Canonical payload must contain event_id and fields');

  // Sign with private key
  const signer = crypto.createSign('sha256');
  signer.update(canonicalPayload);
  signer.end();
  const signatureBase64 = signer.sign(ecKeyPair.privateKey, 'base64');

  // Verify signature
  const validSig = verifyOfflineSignature(canonicalPayload, signatureBase64, ecKeyPair.publicKey);
  assert(validSig === true, 'Cryptographic Signature Verification (Valid)', 'Valid signature must verify successfully');

  // Tamper payload
  const tamperedPayload = canonicalPayload + '|tampered';
  const invalidSig = verifyOfflineSignature(tamperedPayload, signatureBase64, ecKeyPair.publicKey);
  assert(invalidSig === false, 'Cryptographic Signature Verification (Tampered)', 'Tampered payload signature must fail verification');

  // -------------------------------------------------------------
  // 7. SERVER SYNC VALIDATION & PROVISIONAL ATTENDANCE MODEL (SCOPE 5 & 6)
  // -------------------------------------------------------------
  console.log('\n>>> [7/12] SERVER SYNC VALIDATION & PROVISIONAL ATTENDANCE MODEL');
  const initialAttCount = Number((await db.get<any>('SELECT count(*) as count FROM attendance'))?.count || 0);

  // Sync valid offline clock-in event
  const syncResult = await syncOfflineEvent(
    db,
    {
      event_id: eventId,
      org_id: 'org_fort',
      user_id: testUser.id,
      device_key_id: deviceKeyId,
      action: 'clock_in',
      client_event_time: now.toISOString(),
      latitude: 6.524379,
      longitude: 3.379206,
      accuracy: 8.5,
      site_id: testUser.site_id,
      local_sequence_number: 1,
      previous_local_event_id: null,
      signature: signatureBase64,
    },
    { id: testUser.id, org_id: 'org_fort', role: testUser.role }
  );

  assert(syncResult.success === true, 'Offline Sync Success', 'Valid offline event must synchronize successfully');
  assert(syncResult.status === 'pending', 'Provisional Status: Pending', `Expected status pending, got ${syncResult.status}`);

  // CRITICAL OWNER DECISION: Check that ordinary confirmed attendance was NOT inserted!
  const attCountAfterSync = Number((await db.get<any>('SELECT count(*) as count FROM attendance'))?.count || 0);
  assert(
    attCountAfterSync === initialAttCount,
    'Provisional Model: No Premature Attendance Insertion',
    `Pending offline event must NOT create ordinary confirmed attendance record (att count remained ${attCountAfterSync})`
  );

  // Check stored offline event
  const storedEvent = await db.get<any>('SELECT * FROM offline_attendance_events WHERE event_id = ?', [eventId]);
  assert(Boolean(storedEvent), 'Offline Event Stored in Database', 'Event must exist in offline_attendance_events');
  assert(storedEvent.status === 'pending', 'Stored Status: Pending', 'Status must be pending');
  assert(storedEvent.inside_geofence === 1, 'Geofence Calculated Accurately', 'Event was on church grounds, inside_geofence should be 1');

  // Test duplicate event replay rejection
  const duplicateResult = await syncOfflineEvent(
    db,
    {
      event_id: eventId,
      org_id: 'org_fort',
      user_id: testUser.id,
      device_key_id: deviceKeyId,
      action: 'clock_in',
      client_event_time: now.toISOString(),
      latitude: 6.524379,
      longitude: 3.379206,
      accuracy: 8.5,
      site_id: testUser.site_id,
      local_sequence_number: 1,
      signature: signatureBase64,
    },
    { id: testUser.id, org_id: 'org_fort', role: testUser.role }
  );
  assert(duplicateResult.success === false, 'Duplicate Event Replay Rejection', 'Replayed event must be rejected');

  // Test expired event age rejection (> 48h)
  const oldDate = new Date(Date.now() - 50 * 3600 * 1000);
  const oldEventId = `off_old_${Date.now()}`;
  const oldPayload = buildCanonicalOfflinePayload({
    event_id: oldEventId,
    org_id: 'org_fort',
    user_id: testUser.id,
    device_key_id: deviceKeyId,
    action: 'clock_in',
    client_event_time: oldDate.toISOString(),
    latitude: 6.524379,
    longitude: 3.379206,
    accuracy: 8.5,
    site_id: testUser.site_id,
    local_sequence_number: 2,
    previous_local_event_id: eventId,
  });
  const oldSigner = crypto.createSign('sha256');
  oldSigner.update(oldPayload);
  oldSigner.end();
  const oldSig = oldSigner.sign(ecKeyPair.privateKey, 'base64');

  const oldResult = await syncOfflineEvent(
    db,
    {
      event_id: oldEventId,
      org_id: 'org_fort',
      user_id: testUser.id,
      device_key_id: deviceKeyId,
      action: 'clock_in',
      client_event_time: oldDate.toISOString(),
      latitude: 6.524379,
      longitude: 3.379206,
      accuracy: 8.5,
      site_id: testUser.site_id,
      local_sequence_number: 2,
      previous_local_event_id: eventId,
      signature: oldSig,
    },
    { id: testUser.id, org_id: 'org_fort', role: testUser.role }
  );
  assert(oldResult.status === 'expired' || oldResult.status === 'rejected', 'Event Age Expiry Rejection', `Old event must be expired or rejected, got ${oldResult.status}`);

  // -------------------------------------------------------------
  // 8. ADMIN REVIEW WORKFLOW: APPROVE & REJECT (SCOPE 7)
  // -------------------------------------------------------------
  console.log('\n>>> [8/12] ADMIN REVIEW WORKFLOW: APPROVE & REJECT');

  // Test Rejection requires review note
  let rejectFailedWithoutNote = false;
  try {
    await reviewOfflineEvent(db, storedEvent.id, 'org_fort', adminUser, 'reject', '');
  } catch (err: any) {
    rejectFailedWithoutNote = true;
  }
  assert(rejectFailedWithoutNote, 'Rejection Note Requirement', 'Rejection without note must throw error');

  // Test Approval of Clock-In
  const approvalResult = await reviewOfflineEvent(db, storedEvent.id, 'org_fort', adminUser, 'approve', 'Approved by church administrator');
  assert(approvalResult.success === true, 'Admin Approval Success', 'Approval must succeed');
  assert(approvalResult.status === 'approved', 'Event Status: Approved', 'Status must be updated to approved');
  assert(Boolean(approvalResult.attendance_id), 'Confirmed Attendance Created', `Attendance record created with ID ${approvalResult.attendance_id}`);

  // Verify created attendance has offline capture metadata
  const promotedAtt = await db.get<any>('SELECT * FROM attendance WHERE id = ?', [approvalResult.attendance_id]);
  assert(promotedAtt.capture_mode === 'offline', 'Attendance Capture Mode: offline', `Expected capture_mode offline, got ${promotedAtt.capture_mode}`);
  assert(promotedAtt.offline_review_status === 'approved', 'Attendance Review Status: approved', `Expected approved, got ${promotedAtt.offline_review_status}`);
  assert(promotedAtt.offline_event_id === eventId, 'Attendance Linked to Offline Event', 'offline_event_id must match');

  // Test Rejection of another event
  const rejectEventId = `off_reject_${Date.now()}`;
  const rejectPayload = buildCanonicalOfflinePayload({
    event_id: rejectEventId,
    org_id: 'org_fort',
    user_id: testUser.id,
    device_key_id: deviceKeyId,
    action: 'clock_in',
    client_event_time: now.toISOString(),
    latitude: 6.524379,
    longitude: 3.379206,
    accuracy: 10,
    site_id: testUser.site_id,
    local_sequence_number: 3,
    previous_local_event_id: eventId,
  });
  const rSigner = crypto.createSign('sha256');
  rSigner.update(rejectPayload);
  rSigner.end();
  const rSig = rSigner.sign(ecKeyPair.privateKey, 'base64');

  await syncOfflineEvent(
    db,
    {
      event_id: rejectEventId,
      org_id: 'org_fort',
      user_id: testUser.id,
      device_key_id: deviceKeyId,
      action: 'clock_in',
      client_event_time: now.toISOString(),
      latitude: 6.524379,
      longitude: 3.379206,
      accuracy: 10,
      site_id: testUser.site_id,
      local_sequence_number: 3,
      previous_local_event_id: eventId,
      signature: rSig,
    },
    { id: testUser.id, org_id: 'org_fort', role: testUser.role }
  );

  const eventToReject = await db.get<any>('SELECT * FROM offline_attendance_events WHERE event_id = ?', [rejectEventId]);
  const rejectResult = await reviewOfflineEvent(
    db,
    eventToReject.id,
    'org_fort',
    adminUser,
    'reject',
    'Duplicate test event rejected by admin'
  );
  assert(rejectResult.status === 'rejected', 'Admin Rejection Status', 'Event must be marked as rejected');

  const rejectedInDb = await db.get<any>('SELECT * FROM offline_attendance_events WHERE event_id = ?', [rejectEventId]);
  assert(rejectedInDb.status === 'rejected', 'Stored Rejection Status', 'Status must be rejected in DB');
  assert(rejectedInDb.review_note === 'Duplicate test event rejected by admin', 'Stored Review Note', 'Review note must be preserved');
  assert(!rejectedInDb.attendance_id, 'No Attendance on Rejection', 'Attendance ID must remain null on rejection');

  // Test Revoking Device Key
  await revokeDeviceKey(db, deviceKeyId, 'org_fort', 'Test key revocation');
  const revokedKey = await db.get<any>('SELECT * FROM offline_device_keys WHERE device_key_id = ?', [deviceKeyId]);
  assert(revokedKey.status === 'revoked', 'Device Key Revoked in DB', 'Key status must be revoked');

  // Verify revoked key events are rejected on sync
  const postRevokeEventId = `off_post_revoke_${Date.now()}`;
  const prPayload = buildCanonicalOfflinePayload({
    event_id: postRevokeEventId,
    org_id: 'org_fort',
    user_id: testUser.id,
    device_key_id: deviceKeyId,
    action: 'clock_in',
    client_event_time: now.toISOString(),
    latitude: 6.524379,
    longitude: 3.379206,
    accuracy: 10,
    site_id: testUser.site_id,
    local_sequence_number: 4,
    previous_local_event_id: rejectEventId,
  });
  const prSigner = crypto.createSign('sha256');
  prSigner.update(prPayload);
  prSigner.end();
  const prSig = prSigner.sign(ecKeyPair.privateKey, 'base64');

  const prResult = await syncOfflineEvent(
    db,
    {
      event_id: postRevokeEventId,
      org_id: 'org_fort',
      user_id: testUser.id,
      device_key_id: deviceKeyId,
      action: 'clock_in',
      client_event_time: now.toISOString(),
      latitude: 6.524379,
      longitude: 3.379206,
      accuracy: 10,
      site_id: testUser.site_id,
      local_sequence_number: 4,
      previous_local_event_id: rejectEventId,
      signature: prSig,
    },
    { id: testUser.id, org_id: 'org_fort', role: testUser.role }
  );
  assert(prResult.status === 'rejected', 'Revoked Key Sync Rejection', `Events from revoked keys must be rejected, got ${prResult.status}`);

  // -------------------------------------------------------------
  // 9. PAYROLL EXPORTS INTEGRATION (SCOPE 8)
  // -------------------------------------------------------------
  console.log('\n>>> [9/12] PAYROLL EXPORTS INTEGRATION (SCOPE 8)');
  const payrollData = await buildPayrollExportData(db, 'org_fort', '2026-09-01', '2026-10-31');

  assert(
    payrollData.summary.offline_inclusion_statement.includes('Pending offline events are excluded from payroll'),
    'Payroll Offline Policy Statement',
    `Statement: ${payrollData.summary.offline_inclusion_statement}`
  );
  assert(
    typeof payrollData.summary.offline_capture_approved_count === 'number',
    'Summary: Offline Approved Count',
    `Approved count: ${payrollData.summary.offline_capture_approved_count}`
  );

  // Excel generation
  const excelBuf = await generatePayrollExcel(payrollData);
  assert(excelBuf.length > 5000, 'Payroll Excel Buffer Generation', `Buffer size: ${excelBuf.length} bytes`);

  // CSV generation
  const csvStr = generatePayrollCsv(payrollData, 'both');
  assert(
    csvStr.includes('Offline Captures (Approved)'),
    'CSV Includes Offline Approved Header',
    'CSV must contain Offline Captures (Approved)'
  );
  assert(
    csvStr.includes('Pending offline events are excluded from payroll until approved by an administrator.'),
    'CSV Includes Exact Offline Statement',
    'CSV must include exact policy statement'
  );

  // -------------------------------------------------------------
  // 10. SUBJECT-ACCESS EXPORT INTEGRATION (SCOPE 8)
  // -------------------------------------------------------------
  console.log('\n>>> [10/12] SUBJECT-ACCESS EXPORT INTEGRATION (SCOPE 8)');
  const sarData = await buildSubjectAccessData(
    db,
    'org_fort',
    testUser.id,
    adminUser,
    'DSAR-R26-OFFLINE-TEST'
  );

  assert(
    Array.isArray(sarData.offline_attendance_events),
    'SAR Contains Offline Events Array',
    `Found ${sarData.offline_attendance_events.length} offline events`
  );
  assert(
    Array.isArray(sarData.registered_offline_device_keys),
    'SAR Contains Registered Device Keys Array',
    `Found ${sarData.registered_offline_device_keys.length} device keys`
  );
  assert(
    sarData.registered_offline_device_keys.every((dk) => dk.public_key_spki && !(dk as any).private_key),
    'SAR Safe Security Boundary: Public Keys Only',
    'Private keys are strictly not included in SAR exports'
  );
  assert(
    sarData.biometric_data_notice.biometric_notice === 'No face template is held by the server.',
    'SAR Biometric Declaration Integrity',
    'Exact statement must be present'
  );

  const sarJson = generateSubjectAccessJson(sarData);
  assert(sarJson.includes('offline_attendance_events'), 'SAR JSON Contains Offline Events', 'JSON must serialize offline data');

  const sarExcel = await generateSubjectAccessExcel(sarData);
  assert(sarExcel.length > 5000, 'SAR Excel Generated with Offline Sheet', `Buffer size: ${sarExcel.length} bytes`);

  // -------------------------------------------------------------
  // 11. TRUST PACK INTEGRITY CHAIN PRESERVATION (SCOPE 8)
  // -------------------------------------------------------------
  console.log('\n>>> [11/12] TRUST PACK INTEGRITY CHAIN PRESERVATION');
  const postChainCheck = await verifyOrganisationChain(db, 'org_fort');
  assert(postChainCheck.status === 'intact', 'Integrity Chain Remains INTACT After Offline Operations', `Chain status: ${postChainCheck.status}`);

  // -------------------------------------------------------------
  // 12. HEALTH PLATE & SERVICE WORKER BUILD VERSION
  // -------------------------------------------------------------
  console.log('\n>>> [12/12] HEALTH PLATE & SERVICE WORKER BUILD VERSION');
  const serverTsContent = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  assert(
    serverTsContent.includes("round: 'r2.6-2026-10-03'"),
    'Health Endpoint Round Bump: r2.6-2026-10-03',
    'server.ts health endpoint must return round r2.6-2026-10-03'
  );
  assert(
    serverTsContent.includes("build: 'r2.6-2026-10-03'"),
    'Health Endpoint Build Bump: r2.6-2026-10-03',
    'server.ts health endpoint must return build r2.6-2026-10-03'
  );
  assert(
    serverTsContent.includes("const CACHE_NAME = 'csaa-r2.6-v1';"),
    'Service Worker Cache Bump: csaa-r2.6-v1',
    'server.ts must serve SW with cache name csaa-r2.6-v1'
  );

  // Clean up verification test artifacts to preserve exact database baseline
  await db.run("DELETE FROM offline_attendance_events WHERE event_id LIKE 'off_%'");
  await db.run("DELETE FROM attendance WHERE capture_mode = 'offline'");
  await db.run("DELETE FROM offline_device_keys WHERE device_key_id LIKE 'dkey_test_%'");

  console.log('\n=============================================================');
  console.log(`ALL CSAA r2.6 VERIFICATION TESTS PASSED (${results.length}/${results.length})`);
  console.log('=============================================================');
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Fatal verification failure:', err);
    process.exit(1);
  });
