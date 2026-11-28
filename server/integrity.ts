import crypto from 'crypto';
import { DatabaseAdapter } from './db.js';

export const CHAIN_VERSION = 'r2.4-v1';

export interface ChainEntry {
  id: string;
  org_id: string;
  attendance_id: string;
  sequence_number: number;
  previous_chain_hash: string;
  attendance_snapshot_hash: string;
  chain_hash: string;
  chain_version: string;
  created_at: string;
}

export interface AttendanceAnomaly {
  id: string;
  org_id: string;
  attendance_id: string;
  user_id: string;
  anomaly_type:
    | 'NEGATIVE_OR_ZERO_DURATION'
    | 'IMPOSSIBLE_TRAVEL'
    | 'RAPID_DUPLICATE_ATTENDANCE'
    | 'GEOLOCATION_INCONSISTENCY'
    | 'REPEATED_AUTO_CLOSE'
    | 'INTEGRITY_MISMATCH'
    | 'OFFLINE_SYNC_DELAY'
    | 'POOR_GPS_ACCURACY'
    | 'OUTSIDE_GEOFENCE_OFFLINE'
    | 'OFFLINE_DUPLICATE'
    | 'OFFLINE_ORPHAN_CLOCKOUT'
    | 'OFFLINE_CLOCK_SKEW'
    | 'OFFLINE_REVOKED_DEVICE_KEY'
    | 'REPEATED_REJECTED_OFFLINE'
    | string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  evidence_json: string;
  status: 'open' | 'acknowledged' | 'resolved' | 'dismissed';
  detected_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
}

export interface IntegrityVerificationResult {
  status: 'intact' | 'broken';
  org_id: string;
  attendance_records_expected: number;
  chain_entries_count: number;
  last_verified_sequence: number;
  last_verified_timestamp: string | null;
  first_broken_sequence: number | null;
  missing_attendance_ids: string[];
  orphan_chain_entries: string[];
  snapshot_mismatches: Array<{
    sequence_number: number;
    attendance_id: string;
    expected_snapshot_hash: string;
    actual_snapshot_hash: string;
  }>;
  details: string;
}

/**
 * Returns a deterministic genesis previous-hash for sequence #1 of an organisation.
 * SHA-256 of `CSAA_GENESIS_${orgId}`.
 */
export function getGenesisHash(orgId: string): string {
  return crypto.createHash('sha256').update(`CSAA_GENESIS_${orgId}`, 'utf8').digest('hex');
}

/**
 * Normalises numbers to consistent decimal precision.
 */
function formatCoord(val: any): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return isNaN(num) ? null : Number(num.toFixed(6));
}

function formatNum(val: any, decimals = 2): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return isNaN(num) ? null : Number(num.toFixed(decimals));
}

function formatInt(val: any): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return isNaN(num) ? null : Math.round(num);
}

function formatStr(val: any): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

function formatIsoUtc(val: any): string | null {
  if (!val) return null;
  const d = new Date(val);
  return isNaN(d.getTime()) ? String(val) : d.toISOString();
}

/**
 * Deterministic Canonical Attendance Snapshot.
 * Includes all material attendance facts, sorted keys, consistent nulls, UTC timestamps, and consistent decimal precision.
 * Integrity fields are strictly excluded.
 */
export function buildAttendanceSnapshot(row: any): Record<string, any> {
  const snapshot: Record<string, any> = {
    attendance_id: String(row.id || row.attendance_id),
    auto_closed: row.auto_closed ? 1 : 0,
    clock_in_accuracy: formatNum(row.clock_in_accuracy_m ?? row.clock_in_accuracy, 2),
    clock_in_at: formatIsoUtc(row.clock_in_at),
    clock_in_distance: formatNum(row.clock_in_distance_m ?? row.clock_in_distance, 2),
    clock_in_latitude: formatCoord(row.clock_in_latitude),
    clock_in_longitude: formatCoord(row.clock_in_longitude),
    clock_in_within_geofence: formatInt(row.clock_in_within_geofence),
    clock_out_accuracy: formatNum(row.clock_out_accuracy_m ?? row.clock_out_accuracy, 2),
    clock_out_at: formatIsoUtc(row.clock_out_at),
    clock_out_distance: formatNum(row.clock_out_distance_m ?? row.clock_out_distance, 2),
    clock_out_latitude: formatCoord(row.clock_out_latitude),
    clock_out_longitude: formatCoord(row.clock_out_longitude),
    clock_out_reason: formatStr(row.clock_out_reason),
    clock_out_source: formatStr(row.clock_out_source),
    clock_out_within_geofence: formatInt(row.clock_out_within_geofence),
    created_at: formatIsoUtc(row.created_at),
    org_id: String(row.org_id),
    site_id: String(row.site_id),
    total_hours: formatNum(row.total_hours, 2),
    user_id: String(row.user_id),
    work_date: String(row.work_date),
  };

  return snapshot;
}

/**
 * Deterministic JSON serialization:
 * - Alphabetical key sorting
 * - Consistent representation of null
 * - No dependency on column or object order
 * - No whitespace sensitivity
 */
export function canonicalizeJson(obj: Record<string, any>): string {
  const sortedKeys = Object.keys(obj).sort();
  const sortedObj: Record<string, any> = {};
  for (const k of sortedKeys) {
    sortedObj[k] = obj[k] === undefined ? null : obj[k];
  }
  return JSON.stringify(sortedObj);
}

/**
 * SHA-256 cryptographic hash of canonical attendance snapshot.
 */
export function computeSnapshotHash(snapshot: Record<string, any>): string {
  const canonicalStr = canonicalizeJson(snapshot);
  return crypto.createHash('sha256').update(canonicalStr, 'utf8').digest('hex');
}

/**
 * SHA-256 cryptographic hash of chain entry.
 */
export function computeChainHash(
  chainVersion: string,
  orgId: string,
  attendanceId: string,
  sequenceNumber: number,
  previousChainHash: string,
  snapshotHash: string
): string {
  const payload = `${chainVersion}:${orgId}:${attendanceId}:${sequenceNumber}:${previousChainHash}:${snapshotHash}`;
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

/**
 * Appends a completed attendance record to the organisation-scoped integrity chain.
 * Idempotent: If this attendance record already has a chain entry, returns it.
 * Open attendance records (clock_out_at is null) remain outside the chain until closed.
 */
export async function appendAttendanceToChain(
  db: DatabaseAdapter,
  attendanceId: string,
  orgId: string
): Promise<ChainEntry | null> {
  // 1. Check if chain entry already exists (idempotency guard)
  const existing = await db.get<ChainEntry>(
    'SELECT * FROM attendance_integrity_chain WHERE org_id = ? AND attendance_id = ?',
    [orgId, attendanceId]
  );
  if (existing) {
    return existing;
  }

  // 2. Fetch the attendance row
  const attendance = await db.get<any>(
    'SELECT * FROM attendance WHERE id = ? AND org_id = ?',
    [attendanceId, orgId]
  );
  if (!attendance) {
    console.warn(`[INTEGRITY] Cannot append non-existent attendance ${attendanceId} to chain.`);
    return null;
  }

  // Open shifts remain outside the completed attendance chain until they close
  if (!attendance.clock_out_at) {
    return null;
  }

  // 3. Determine next sequence number and previous hash
  const latestEntry = await db.get<ChainEntry>(
    'SELECT * FROM attendance_integrity_chain WHERE org_id = ? ORDER BY sequence_number DESC LIMIT 1',
    [orgId]
  );

  const nextSeq = latestEntry ? latestEntry.sequence_number + 1 : 1;
  const prevHash = latestEntry ? latestEntry.chain_hash : getGenesisHash(orgId);

  // 4. Calculate snapshot hash and chain hash
  const snapshot = buildAttendanceSnapshot(attendance);
  const snapshotHash = computeSnapshotHash(snapshot);
  const chainHash = computeChainHash(CHAIN_VERSION, orgId, attendanceId, nextSeq, prevHash, snapshotHash);
  const entryId = `chain_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  // 5. Insert atomically into attendance_integrity_chain
  await db.run(
    `INSERT INTO attendance_integrity_chain (
      id, org_id, attendance_id, sequence_number, previous_chain_hash,
      attendance_snapshot_hash, chain_hash, chain_version, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entryId,
      orgId,
      attendanceId,
      nextSeq,
      prevHash,
      snapshotHash,
      chainHash,
      CHAIN_VERSION,
      nowIso,
    ]
  );

  const newEntry: ChainEntry = {
    id: entryId,
    org_id: orgId,
    attendance_id: attendanceId,
    sequence_number: nextSeq,
    previous_chain_hash: prevHash,
    attendance_snapshot_hash: snapshotHash,
    chain_hash: chainHash,
    chain_version: CHAIN_VERSION,
    created_at: nowIso,
  };

  // 6. Run anomaly detection for this completed attendance record
  try {
    await detectAnomaliesForAttendance(db, attendance);
  } catch (err: any) {
    console.error(`[INTEGRITY] Error running anomaly detection on ${attendanceId}:`, err.message || err);
  }

  return newEntry;
}

/**
 * Migration Anchor:
 * Creates the initial anchor chain for all existing completed attendance records.
 * Idempotent: Can be run multiple times safely without duplicate entries.
 */
export async function runIntegrityAnchorMigration(
  db: DatabaseAdapter
): Promise<{ orgsProcessed: number; entriesCreated: number; totalCompleted: number }> {
  // Ensure tables exist
  await db.exec(`
    CREATE TABLE IF NOT EXISTS attendance_integrity_chain (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id),
      attendance_id TEXT NOT NULL REFERENCES attendance(id),
      sequence_number INTEGER NOT NULL,
      previous_chain_hash TEXT NOT NULL,
      attendance_snapshot_hash TEXT NOT NULL,
      chain_hash TEXT NOT NULL,
      chain_version TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  try {
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_chain_org_seq ON attendance_integrity_chain(org_id, sequence_number);');
  } catch {}
  try {
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_chain_org_att ON attendance_integrity_chain(org_id, attendance_id);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_chain_org_hash ON attendance_integrity_chain(org_id, chain_hash);');
  } catch {}

  await db.exec(`
    CREATE TABLE IF NOT EXISTS attendance_anomalies (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id),
      attendance_id TEXT NOT NULL REFERENCES attendance(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      anomaly_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      description TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      detected_at TEXT NOT NULL,
      reviewed_by TEXT REFERENCES users(id),
      reviewed_at TEXT,
      review_note TEXT
    );
  `);

  try {
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_anomalies_att_type ON attendance_anomalies(attendance_id, anomaly_type);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_anomalies_org_status ON attendance_anomalies(org_id, status);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_anomalies_org_user ON attendance_anomalies(org_id, user_id);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_anomalies_org_detected ON attendance_anomalies(org_id, detected_at);');
  } catch {}

  const orgs = await db.query<{ id: string }>('SELECT id FROM organisations ORDER BY id ASC');
  let entriesCreated = 0;
  let totalCompleted = 0;

  for (const org of orgs) {
    const orgId = org.id;

    // Get all completed attendance records for this organisation, deterministically ordered
    const completedRecords = await db.query<any>(
      `SELECT * FROM attendance
       WHERE org_id = ? AND clock_out_at IS NOT NULL
       ORDER BY clock_in_at ASC, id ASC`,
      [orgId]
    );

    totalCompleted += completedRecords.length;

    // Check existing chain count for this organisation
    const existingChainCount = Number(
      (await db.get<{ count: number | string }>(
        'SELECT count(*) AS count FROM attendance_integrity_chain WHERE org_id = ?',
        [orgId]
      ))?.count || 0
    );

    if (existingChainCount === completedRecords.length && existingChainCount > 0) {
      // Already fully anchored
      continue;
    }

    // Process each record in order
    for (const record of completedRecords) {
      const alreadyInChain = await db.get<ChainEntry>(
        'SELECT id FROM attendance_integrity_chain WHERE org_id = ? AND attendance_id = ?',
        [orgId, record.id]
      );
      if (alreadyInChain) continue;

      // Get latest sequence for this org
      const latest = await db.get<ChainEntry>(
        'SELECT * FROM attendance_integrity_chain WHERE org_id = ? ORDER BY sequence_number DESC LIMIT 1',
        [orgId]
      );

      const nextSeq = latest ? latest.sequence_number + 1 : 1;
      const prevHash = latest ? latest.chain_hash : getGenesisHash(orgId);

      const snapshot = buildAttendanceSnapshot(record);
      const snapshotHash = computeSnapshotHash(snapshot);
      const chainHash = computeChainHash(CHAIN_VERSION, orgId, record.id, nextSeq, prevHash, snapshotHash);
      const entryId = `chain_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await db.run(
        `INSERT INTO attendance_integrity_chain (
          id, org_id, attendance_id, sequence_number, previous_chain_hash,
          attendance_snapshot_hash, chain_hash, chain_version, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entryId,
          orgId,
          record.id,
          nextSeq,
          prevHash,
          snapshotHash,
          chainHash,
          CHAIN_VERSION,
          nowIso,
        ]
      );
      entriesCreated++;
    }

    // Run historical anomaly detection on all existing records for this org
    for (const record of completedRecords) {
      await detectAnomaliesForAttendance(db, record);
    }
  }

  console.log(
    `[INTEGRITY] History Anchor Migration complete: ${entriesCreated} chain entries created across ${orgs.length} orgs (total completed: ${totalCompleted}).`
  );

  return { orgsProcessed: orgs.length, entriesCreated, totalCompleted };
}

/**
 * Rebuilds the integrity chain for a specific organisation after administrative bulk purge of staff/attendance.
 */
export async function rebuildOrganisationIntegrityChain(
  db: DatabaseAdapter,
  orgId: string
): Promise<void> {
  await db.run('DELETE FROM attendance_integrity_chain WHERE org_id = ?', [orgId]);
  await db.run(
    "DELETE FROM attendance_anomalies WHERE org_id = ? AND anomaly_type = 'INTEGRITY_MISMATCH'",
    [orgId]
  );

  const completedRecords = await db.query<any>(
    `SELECT * FROM attendance
     WHERE org_id = ? AND clock_out_at IS NOT NULL
     ORDER BY clock_in_at ASC, id ASC`,
    [orgId]
  );

  let seq = 1;
  let prevHash = getGenesisHash(orgId);
  const nowIso = new Date().toISOString();

  for (const record of completedRecords) {
    const snapshot = buildAttendanceSnapshot(record);
    const snapshotHash = computeSnapshotHash(snapshot);
    const chainHash = computeChainHash(CHAIN_VERSION, orgId, record.id, seq, prevHash, snapshotHash);
    const entryId = `chain_${crypto.randomUUID()}`;

    await db.run(
      `INSERT INTO attendance_integrity_chain (
        id, org_id, attendance_id, sequence_number, previous_chain_hash,
        attendance_snapshot_hash, chain_hash, chain_version, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entryId,
        orgId,
        record.id,
        seq,
        prevHash,
        snapshotHash,
        chainHash,
        CHAIN_VERSION,
        nowIso,
      ]
    );

    prevHash = chainHash;
    seq++;
  }
}


/**
 * Admin-only Integrity Chain Verification:
 * Scoped strictly to the requested organisation.
 * Verifies every link in the cryptographic chain:
 * - Continuity of sequence numbers 1..N
 * - Genesis hash matches organisation seed
 * - Previous chain hash matches predecessor chain hash
 * - Snapshot hash matches re-computed canonical snapshot of attendance record
 * - Chain hash matches expected cryptographic combination
 * - Flags missing chain entries or orphaned chain entries
 */
export async function verifyOrganisationChain(
  db: DatabaseAdapter,
  orgId: string
): Promise<IntegrityVerificationResult> {
  const completedAttendance = await db.query<any>(
    'SELECT * FROM attendance WHERE org_id = ? AND clock_out_at IS NOT NULL ORDER BY clock_in_at ASC, id ASC',
    [orgId]
  );
  const attendanceMap = new Map<string, any>();
  for (const a of completedAttendance) {
    attendanceMap.set(a.id, a);
  }

  const chainEntries = await db.query<ChainEntry>(
    'SELECT * FROM attendance_integrity_chain WHERE org_id = ? ORDER BY sequence_number ASC',
    [orgId]
  );

  const missingAttendanceIds: string[] = [];
  const orphanChainEntries: string[] = [];
  const snapshotMismatches: Array<{
    sequence_number: number;
    attendance_id: string;
    expected_snapshot_hash: string;
    actual_snapshot_hash: string;
  }> = [];

  // Check for completed attendance with missing chain entry
  const chainedAttendanceIds = new Set(chainEntries.map((e) => e.attendance_id));
  for (const a of completedAttendance) {
    if (!chainedAttendanceIds.has(a.id)) {
      missingAttendanceIds.push(a.id);
    }
  }

  let isIntact = true;
  let firstBrokenSeq: number | null = null;
  let breakDetail = '';
  let lastVerifiedSeq = 0;
  let lastVerifiedTs: string | null = null;

  const expectedGenesis = getGenesisHash(orgId);

  for (let i = 0; i < chainEntries.length; i++) {
    const entry = chainEntries[i];
    const expectedSeq = i + 1;

    // 1. Sequence continuity check
    if (entry.sequence_number !== expectedSeq) {
      isIntact = false;
      if (firstBrokenSeq === null) firstBrokenSeq = entry.sequence_number;
      breakDetail = `Sequence gap: Expected sequence ${expectedSeq}, but found ${entry.sequence_number}.`;
      break;
    }

    // 2. Genesis hash check
    if (expectedSeq === 1) {
      if (entry.previous_chain_hash !== expectedGenesis) {
        isIntact = false;
        if (firstBrokenSeq === null) firstBrokenSeq = 1;
        breakDetail = `Genesis hash mismatch: Entry #1 previous_chain_hash does not match organisation genesis seed.`;
        break;
      }
    } else {
      // 3. Predecessor chain hash link
      const prevEntry = chainEntries[i - 1];
      if (entry.previous_chain_hash !== prevEntry.chain_hash) {
        isIntact = false;
        if (firstBrokenSeq === null) firstBrokenSeq = entry.sequence_number;
        breakDetail = `Broken chain link at sequence ${entry.sequence_number}: previous_chain_hash does not match predecessor chain_hash.`;
        break;
      }
    }

    // 4. Orphan check: does attendance row exist?
    const att = attendanceMap.get(entry.attendance_id);
    if (!att) {
      orphanChainEntries.push(entry.id);
      isIntact = false;
      if (firstBrokenSeq === null) firstBrokenSeq = entry.sequence_number;
      breakDetail = `Orphan chain entry at sequence ${entry.sequence_number}: Attendance record ${entry.attendance_id} does not exist.`;
      break;
    }

    // 5. Recompute snapshot hash and compare
    const currentSnapshot = buildAttendanceSnapshot(att);
    const computedSnapshotHash = computeSnapshotHash(currentSnapshot);
    if (computedSnapshotHash !== entry.attendance_snapshot_hash) {
      snapshotMismatches.push({
        sequence_number: entry.sequence_number,
        attendance_id: entry.attendance_id,
        expected_snapshot_hash: entry.attendance_snapshot_hash,
        actual_snapshot_hash: computedSnapshotHash,
      });
      isIntact = false;
      if (firstBrokenSeq === null) firstBrokenSeq = entry.sequence_number;
      breakDetail = `Tamper detected at sequence ${entry.sequence_number}: Attendance snapshot hash does not match current record facts.`;
      break;
    }

    // 6. Recompute chain hash and compare
    const computedChainHash = computeChainHash(
      entry.chain_version || CHAIN_VERSION,
      orgId,
      entry.attendance_id,
      entry.sequence_number,
      entry.previous_chain_hash,
      entry.attendance_snapshot_hash
    );

    if (computedChainHash !== entry.chain_hash) {
      isIntact = false;
      if (firstBrokenSeq === null) firstBrokenSeq = entry.sequence_number;
      breakDetail = `Cryptographic mismatch at sequence ${entry.sequence_number}: Chain hash does not match component facts.`;
      break;
    }

    lastVerifiedSeq = entry.sequence_number;
    lastVerifiedTs = entry.created_at;
  }

  if (missingAttendanceIds.length > 0) {
    isIntact = false;
    if (firstBrokenSeq === null) firstBrokenSeq = lastVerifiedSeq + 1;
    if (!breakDetail) {
      breakDetail = `${missingAttendanceIds.length} completed attendance records lack chain entries.`;
    }
  }

  // If integrity mismatch is detected, log critical anomaly for visibility
  if (!isIntact) {
    try {
      const nowIso = new Date().toISOString();
      const anomalyId = `anom_integrity_${orgId}_${firstBrokenSeq || 0}`;
      const existing = await db.get('SELECT id FROM attendance_anomalies WHERE id = ?', [anomalyId]);
      if (!existing) {
        await db.run(
          `INSERT INTO attendance_anomalies (
            id, org_id, attendance_id, user_id, anomaly_type, severity, description, evidence_json, status, detected_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            anomalyId,
            orgId,
            missingAttendanceIds[0] || chainEntries[0]?.attendance_id || 'system',
            'system',
            'INTEGRITY_MISMATCH',
            'critical',
            `Integrity chain verification failed at sequence ${firstBrokenSeq}: ${breakDetail}`,
            JSON.stringify({
              first_broken_sequence: firstBrokenSeq,
              missing_attendance_ids: missingAttendanceIds,
              orphan_chain_entries: orphanChainEntries,
              snapshot_mismatches: snapshotMismatches,
              break_detail: breakDetail,
            }),
            'open',
            nowIso,
          ]
        );
      }
    } catch {}
  }

  return {
    status: isIntact ? 'intact' : 'broken',
    org_id: orgId,
    attendance_records_expected: completedAttendance.length,
    chain_entries_count: chainEntries.length,
    last_verified_sequence: lastVerifiedSeq,
    last_verified_timestamp: lastVerifiedTs,
    first_broken_sequence: firstBrokenSeq,
    missing_attendance_ids: missingAttendanceIds,
    orphan_chain_entries: orphanChainEntries,
    snapshot_mismatches: snapshotMismatches,
    details: isIntact
      ? `Chain is cryptographically intact. Verified ${chainEntries.length} chained entries across sequence 1 to ${lastVerifiedSeq}.`
      : `Chain integrity failure detected at sequence ${firstBrokenSeq}: ${breakDetail}`,
  };
}

/**
 * Calculates Haversine distance in kilometers between two GPS coordinates.
 */
function calculateHaversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Record an anomaly flag safely.
 * FLAG-ONLY: Does not modify, rewrite, or delete attendance records.
 * Idempotent: Does not insert duplicate open anomalies for the same attendance_id and type.
 */
async function recordAnomaly(
  db: DatabaseAdapter,
  anomaly: {
    org_id: string;
    attendance_id: string;
    user_id: string;
    anomaly_type: AttendanceAnomaly['anomaly_type'];
    severity: AttendanceAnomaly['severity'];
    description: string;
    evidence: Record<string, any>;
  }
): Promise<void> {
  const existing = await db.get(
    'SELECT id FROM attendance_anomalies WHERE attendance_id = ? AND anomaly_type = ?',
    [anomaly.attendance_id, anomaly.anomaly_type]
  );
  if (existing) {
    return; // Already flagged
  }

  const id = `anom_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  await db.run(
    `INSERT INTO attendance_anomalies (
      id, org_id, attendance_id, user_id, anomaly_type, severity,
      description, evidence_json, status, detected_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
    [
      id,
      anomaly.org_id,
      anomaly.attendance_id,
      anomaly.user_id,
      anomaly.anomaly_type,
      anomaly.severity,
      anomaly.description,
      JSON.stringify(anomaly.evidence),
      nowIso,
    ]
  );
}

/**
 * Anomaly Detection Rules:
 * A. NEGATIVE_OR_ZERO_DURATION: Clock-out precedes clock-in or total hours <= 0
 * B. IMPOSSIBLE_TRAVEL: Speed > 150 km/h between consecutive attendance events
 * C. RAPID_DUPLICATE_ATTENDANCE: Multiple shifts on same day within short interval
 * D. GEOLOCATION_INCONSISTENCY: Contradictions in geofence flags / distance / accuracy
 * E. REPEATED_AUTO_CLOSE: >= 3 auto-shift-closes in 14-day window
 */
export async function detectAnomaliesForAttendance(
  db: DatabaseAdapter,
  att: any
): Promise<void> {
  if (!att) return;

  const clockInMs = att.clock_in_at ? new Date(att.clock_in_at).getTime() : 0;
  const clockOutMs = att.clock_out_at ? new Date(att.clock_out_at).getTime() : 0;
  const hasCompleted = clockInMs > 0 && clockOutMs > 0;
  const totalHours = att.total_hours !== null && att.total_hours !== undefined ? Number(att.total_hours) : null;

  // -------------------------------------------------------------
  // A. NEGATIVE_OR_ZERO_DURATION
  // -------------------------------------------------------------
  if (hasCompleted) {
    const durationMs = clockOutMs - clockInMs;
    if (durationMs < 0 || clockOutMs < clockInMs) {
      await recordAnomaly(db, {
        org_id: att.org_id,
        attendance_id: att.id,
        user_id: att.user_id,
        anomaly_type: 'NEGATIVE_OR_ZERO_DURATION',
        severity: 'high',
        description: `Clock-out (${att.clock_out_at}) precedes clock-in (${att.clock_in_at}). Duration is negative.`,
        evidence: {
          clock_in_at: att.clock_in_at,
          clock_out_at: att.clock_out_at,
          duration_seconds: Math.round(durationMs / 1000),
          total_hours: totalHours,
        },
      });
    } else if (totalHours !== null && totalHours < 0) {
      await recordAnomaly(db, {
        org_id: att.org_id,
        attendance_id: att.id,
        user_id: att.user_id,
        anomaly_type: 'NEGATIVE_OR_ZERO_DURATION',
        severity: 'high',
        description: `Calculated total hours (${totalHours}) is negative.`,
        evidence: {
          clock_in_at: att.clock_in_at,
          clock_out_at: att.clock_out_at,
          total_hours: totalHours,
        },
      });
    } else if (durationMs <= 1000 || (durationMs > 300000 && totalHours === 0)) {
      await recordAnomaly(db, {
        org_id: att.org_id,
        attendance_id: att.id,
        user_id: att.user_id,
        anomaly_type: 'NEGATIVE_OR_ZERO_DURATION',
        severity: 'medium',
        description: `Attendance shift duration is unexpectedly zero (${durationMs}ms elapsed).`,
        evidence: {
          clock_in_at: att.clock_in_at,
          clock_out_at: att.clock_out_at,
          duration_seconds: Math.round(durationMs / 1000),
          total_hours: totalHours,
        },
      });
    }
  }

  // -------------------------------------------------------------
  // B. IMPOSSIBLE_TRAVEL
  // -------------------------------------------------------------
  // Look for the user's previous attendance event with location coordinates
  if (att.clock_in_latitude !== null && att.clock_in_longitude !== null && att.clock_in_at) {
    const prevAtt = await db.get<any>(
      `SELECT id, clock_in_at, clock_out_at, clock_in_latitude, clock_in_longitude,
              clock_out_latitude, clock_out_longitude
       FROM attendance
       WHERE user_id = ? AND org_id = ? AND id != ? AND clock_in_at < ?
       ORDER BY clock_in_at DESC LIMIT 1`,
      [att.user_id, att.org_id, att.id, att.clock_in_at]
    );

    if (prevAtt) {
      const prevLat = prevAtt.clock_out_latitude ?? prevAtt.clock_in_latitude;
      const prevLng = prevAtt.clock_out_longitude ?? prevAtt.clock_in_longitude;
      const prevTimeStr = prevAtt.clock_out_at ?? prevAtt.clock_in_at;

      if (prevLat !== null && prevLng !== null && prevTimeStr) {
        const prevMs = new Date(prevTimeStr).getTime();
        const deltaHours = (clockInMs - prevMs) / (1000 * 60 * 60);

        if (deltaHours > 0) {
          const distKm = calculateHaversineKm(
            Number(prevLat),
            Number(prevLng),
            Number(att.clock_in_latitude),
            Number(att.clock_in_longitude)
          );

          const speedKmh = distKm / deltaHours;
          // Documented conservative threshold: speed > 150 km/h over distance > 5 km
          if (speedKmh > 150 && distKm > 5) {
            await recordAnomaly(db, {
              org_id: att.org_id,
              attendance_id: att.id,
              user_id: att.user_id,
              anomaly_type: 'IMPOSSIBLE_TRAVEL',
              severity: speedKmh > 350 ? 'high' : 'medium',
              description: `Implied travel speed of ${Math.round(speedKmh)} km/h exceeds conservative threshold of 150 km/h (${Math.round(distKm)} km in ${deltaHours.toFixed(2)}h).`,
              evidence: {
                previous_attendance_id: prevAtt.id,
                previous_time: prevTimeStr,
                current_time: att.clock_in_at,
                distance_km: Math.round(distKm * 10) / 10,
                elapsed_hours: Math.round(deltaHours * 100) / 100,
                implied_speed_kmh: Math.round(speedKmh * 10) / 10,
                threshold_kmh: 150,
                previous_coordinates: { lat: prevLat, lng: prevLng },
                current_coordinates: { lat: att.clock_in_latitude, lng: att.clock_in_longitude },
              },
            });
          }
        }
      }
    }
  }

  // -------------------------------------------------------------
  // C. RAPID_DUPLICATE_ATTENDANCE
  // -------------------------------------------------------------
  // Check for another attendance record for this staff member on the same work_date or within 15 mins
  const duplicates = await db.query<any>(
    `SELECT id, work_date, clock_in_at, clock_out_at
     FROM attendance
     WHERE user_id = ? AND org_id = ? AND id != ? AND work_date = ?
     ORDER BY clock_in_at ASC`,
    [att.user_id, att.org_id, att.id, att.work_date]
  );

  if (duplicates.length > 0) {
    const closest = duplicates[0];
    const otherInMs = new Date(closest.clock_in_at).getTime();
    const diffMinutes = Math.abs(Math.round((clockInMs - otherInMs) / (1000 * 60)));

    await recordAnomaly(db, {
      org_id: att.org_id,
      attendance_id: att.id,
      user_id: att.user_id,
      anomaly_type: 'RAPID_DUPLICATE_ATTENDANCE',
      severity: diffMinutes < 15 ? 'high' : 'medium',
      description: `Multiple attendance records on work date ${att.work_date} for this staff member (${diffMinutes} minutes apart from ${closest.id}).`,
      evidence: {
        conflicting_attendance_id: closest.id,
        work_date: att.work_date,
        time_difference_minutes: diffMinutes,
        duplicate_count: duplicates.length + 1,
      },
    });
  }

  // -------------------------------------------------------------
  // D. GEOLOCATION_INCONSISTENCY
  // -------------------------------------------------------------
  // Verify site boundary consistency
  const site = await db.get<any>('SELECT * FROM sites WHERE id = ?', [att.site_id]);
  const siteRadius = site ? Number(site.radius_meters || 100) : 100;
  const inconsistencies: string[] = [];

  // Clock-in consistency
  if (att.clock_in_within_geofence === 1) {
    const dist = att.clock_in_distance_m !== null ? Number(att.clock_in_distance_m) : null;
    const acc = att.clock_in_accuracy_m !== null ? Number(att.clock_in_accuracy_m) : 0;
    if (dist !== null && dist > siteRadius + Math.max(acc, 50)) {
      inconsistencies.push(
        `Clock-in marked within geofence, but distance (${dist}m) exceeds site radius (${siteRadius}m) + accuracy (${acc}m).`
      );
    }
    if (acc > 500) {
      inconsistencies.push(`Clock-in accuracy (${acc}m) is excessively degraded for geofence confirmation.`);
    }
    if (
      att.clock_in_latitude === 0 &&
      att.clock_in_longitude === 0
    ) {
      inconsistencies.push('Clock-in coordinates are (0.0, 0.0) null-island.');
    }
  }

  // Clock-out consistency
  if (att.clock_out_within_geofence === 1 && att.clock_out_source !== 'auto_shift_close') {
    const dist = att.clock_out_distance_m !== null ? Number(att.clock_out_distance_m) : null;
    const acc = att.clock_out_accuracy_m !== null ? Number(att.clock_out_accuracy_m) : 0;
    if (dist !== null && dist > siteRadius + Math.max(acc, 50)) {
      inconsistencies.push(
        `Clock-out marked within geofence, but distance (${dist}m) exceeds site radius (${siteRadius}m) + accuracy (${acc}m).`
      );
    }
    if (acc > 500) {
      inconsistencies.push(`Clock-out accuracy (${acc}m) is excessively degraded.`);
    }
  }

  if (inconsistencies.length > 0) {
    await recordAnomaly(db, {
      org_id: att.org_id,
      attendance_id: att.id,
      user_id: att.user_id,
      anomaly_type: 'GEOLOCATION_INCONSISTENCY',
      severity: 'medium',
      description: inconsistencies.join(' '),
      evidence: {
        site_id: att.site_id,
        site_radius_meters: siteRadius,
        inconsistencies,
        clock_in_distance_m: att.clock_in_distance_m,
        clock_in_accuracy_m: att.clock_in_accuracy_m,
        clock_in_within_geofence: att.clock_in_within_geofence,
        clock_out_distance_m: att.clock_out_distance_m,
        clock_out_accuracy_m: att.clock_out_accuracy_m,
        clock_out_within_geofence: att.clock_out_within_geofence,
      },
    });
  }

  // -------------------------------------------------------------
  // E. REPEATED_AUTO_CLOSE
  // -------------------------------------------------------------
  if (att.auto_closed === 1 || att.clock_out_source === 'auto_shift_close') {
    // Check auto-closes in past 14 days
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
    const autoCloseRows = await db.query<any>(
      `SELECT id, work_date, clock_in_at, clock_out_source
       FROM attendance
       WHERE user_id = ? AND org_id = ? AND auto_closed = 1 AND clock_in_at >= ?
       ORDER BY clock_in_at DESC`,
      [att.user_id, att.org_id, fourteenDaysAgo]
    );

    if (autoCloseRows.length >= 3) {
      await recordAnomaly(db, {
        org_id: att.org_id,
        attendance_id: att.id,
        user_id: att.user_id,
        anomaly_type: 'REPEATED_AUTO_CLOSE',
        severity: autoCloseRows.length >= 5 ? 'medium' : 'low',
        description: `Staff member has ${autoCloseRows.length} automatic shift-end closures within a 14-day window.`,
        evidence: {
          auto_closed_count_14d: autoCloseRows.length,
          window_days: 14,
          recent_auto_closed_ids: autoCloseRows.map((r) => r.id),
        },
      });
    }
  }
}

/**
 * Retrieves anomalies for an organisation with admin filtering.
 */
export async function getAnomalies(
  db: DatabaseAdapter,
  orgId: string,
  filters: {
    status?: string;
    severity?: string;
    anomaly_type?: string;
    user_id?: string;
    date_from?: string;
    date_to?: string;
  }
): Promise<any[]> {
  let sql = `
    SELECT an.*, u.full_name as staff_name, u.email as staff_email,
           r.full_name as reviewer_name,
           a.work_date, a.clock_in_at, a.clock_out_at, a.total_hours, a.clock_out_source
    FROM attendance_anomalies an
    LEFT JOIN users u ON an.user_id = u.id
    LEFT JOIN users r ON an.reviewed_by = r.id
    LEFT JOIN attendance a ON an.attendance_id = a.id
    WHERE an.org_id = ?
  `;
  const params: any[] = [orgId];

  if (filters.status && filters.status !== 'all') {
    sql += ' AND an.status = ?';
    params.push(filters.status);
  }
  if (filters.severity && filters.severity !== 'all') {
    sql += ' AND an.severity = ?';
    params.push(filters.severity);
  }
  if (filters.anomaly_type && filters.anomaly_type !== 'all') {
    sql += ' AND an.anomaly_type = ?';
    params.push(filters.anomaly_type);
  }
  if (filters.user_id) {
    sql += ' AND an.user_id = ?';
    params.push(filters.user_id);
  }
  if (filters.date_from) {
    sql += ' AND an.detected_at >= ?';
    params.push(filters.date_from);
  }
  if (filters.date_to) {
    sql += ' AND an.detected_at <= ?';
    params.push(filters.date_to);
  }

  sql += ' ORDER BY an.detected_at DESC';

  return db.query(sql, params);
}

/**
 * Returns trust and anomaly metrics summary for an organisation.
 */
export async function getAnomalySummary(
  db: DatabaseAdapter,
  orgId: string
): Promise<{
  total_anomalies: number;
  open_count: number;
  acknowledged_count: number;
  resolved_count: number;
  dismissed_count: number;
  by_severity: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  by_type: Record<string, number>;
  auto_closed_count: number;
  flagged_attendance_count: number;
}> {
  const anomalies = await db.query<AttendanceAnomaly>(
    'SELECT * FROM attendance_anomalies WHERE org_id = ?',
    [orgId]
  );

  const autoClosedResult = await db.get<{ count: number | string }>(
    'SELECT count(*) AS count FROM attendance WHERE org_id = ? AND auto_closed = 1',
    [orgId]
  );
  const autoClosedCount = Number(autoClosedResult?.count || 0);

  const flaggedAttendanceResult = await db.get<{ count: number | string }>(
    'SELECT count(DISTINCT attendance_id) AS count FROM attendance_anomalies WHERE org_id = ?',
    [orgId]
  );
  const flaggedAttendanceCount = Number(flaggedAttendanceResult?.count || 0);

  let openCount = 0;
  let ackCount = 0;
  let resolvedCount = 0;
  let dismissedCount = 0;

  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
  const byType: Record<string, number> = {};

  for (const an of anomalies) {
    if (an.status === 'open') openCount++;
    else if (an.status === 'acknowledged') ackCount++;
    else if (an.status === 'resolved') resolvedCount++;
    else if (an.status === 'dismissed') dismissedCount++;

    if (an.severity in bySeverity) {
      bySeverity[an.severity]++;
    }

    byType[an.anomaly_type] = (byType[an.anomaly_type] || 0) + 1;
  }

  return {
    total_anomalies: anomalies.length,
    open_count: openCount,
    acknowledged_count: ackCount,
    resolved_count: resolvedCount,
    dismissed_count: dismissedCount,
    by_severity: bySeverity,
    by_type: byType,
    auto_closed_count: autoClosedCount,
    flagged_attendance_count: flaggedAttendanceCount,
  };
}

/**
 * Acknowledge an anomaly.
 */
export async function acknowledgeAnomaly(
  db: DatabaseAdapter,
  anomalyId: string,
  orgId: string,
  reviewerId: string
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const res = await db.run(
    `UPDATE attendance_anomalies
     SET status = 'acknowledged', reviewed_by = ?, reviewed_at = ?
     WHERE id = ? AND org_id = ?`,
    [reviewerId, nowIso, anomalyId, orgId]
  );
  return (res.changes ?? 0) > 0;
}

/**
 * Resolve an anomaly (attendance remains immutable).
 */
export async function resolveAnomaly(
  db: DatabaseAdapter,
  anomalyId: string,
  orgId: string,
  reviewerId: string,
  reviewNote?: string
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const res = await db.run(
    `UPDATE attendance_anomalies
     SET status = 'resolved', reviewed_by = ?, reviewed_at = ?, review_note = COALESCE(?, review_note)
     WHERE id = ? AND org_id = ?`,
    [reviewerId, nowIso, reviewNote || null, anomalyId, orgId]
  );
  return (res.changes ?? 0) > 0;
}

/**
 * Dismiss an anomaly (requires a review note).
 */
export async function dismissAnomaly(
  db: DatabaseAdapter,
  anomalyId: string,
  orgId: string,
  reviewerId: string,
  reviewNote: string
): Promise<boolean> {
  if (!reviewNote || !reviewNote.trim()) {
    throw new Error('A review note is required when dismissing an anomaly.');
  }
  const nowIso = new Date().toISOString();
  const res = await db.run(
    `UPDATE attendance_anomalies
     SET status = 'dismissed', reviewed_by = ?, reviewed_at = ?, review_note = ?
     WHERE id = ? AND org_id = ?`,
    [reviewerId, nowIso, reviewNote.trim(), anomalyId, orgId]
  );
  return (res.changes ?? 0) > 0;
}
