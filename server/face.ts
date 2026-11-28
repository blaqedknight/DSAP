import crypto from 'crypto';
import { DatabaseAdapter } from './db.js';

export interface OrganisationFaceSettings {
  org_id: string;
  face_enabled: number;
  face_accountable_person_name: string | null;
  face_policy_version: string;
  face_refusal_method: string;
  face_template_location: string;
  face_enabled_at: string | null;
  face_enabled_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StaffFaceCredential {
  id: string;
  org_id: string;
  user_id: string;
  device_key_id: string;
  public_key: string;
  enrolled_at: string;
  consent_at: string;
  consent_version: string;
  revoked_at: string | null;
  revocation_reason: string | null;
  last_verified_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Biometric shield: Rejects any request payload containing biometric data.
 * The CSAA contract mandates that biometric templates, embeddings, images, or camera
 * frames are strictly device-only and must NEVER be transmitted to the server.
 */
export function hasBiometricPayload(body: any): boolean {
  if (!body || typeof body !== 'object') return false;
  const prohibitedKeys = [
    'face_image',
    'face_images',
    'face_template',
    'face_templates',
    'face_embedding',
    'face_embeddings',
    'camera_frame',
    'camera_frames',
    'biometric_data',
    'biometrics',
    'feature_vector',
    'face_descriptor',
    'descriptors',
    'raw_image',
  ];
  for (const key of prohibitedKeys) {
    if (key in body && body[key] !== undefined && body[key] !== null) {
      return true;
    }
  }
  return false;
}

/**
 * Verifies a device cryptographic signature on a server challenge nonce.
 * Compatible with Web Crypto API ECDSA P-256 signatures (IEEE P1363 format) and DER.
 */
export function verifyDeviceSignature(
  spkiBase64: string,
  payload: string,
  signatureBase64: string
): boolean {
  try {
    const data = Buffer.from(payload, 'utf8');
    const keyBuf = Buffer.from(spkiBase64.trim(), 'base64');
    const sigBuf = Buffer.from(signatureBase64.trim(), 'base64');

    // Web Crypto uses IEEE P1363 (64 bytes for P-256)
    if (sigBuf.length === 64) {
      try {
        const ok = crypto.verify(
          'SHA256',
          data,
          { key: keyBuf, format: 'der', type: 'spki', dsaEncoding: 'ieee-p1363' },
          sigBuf
        );
        if (ok) return true;
      } catch {}
    }

    // Try DER format
    try {
      const okDer = crypto.verify(
        'SHA256',
        data,
        { key: keyBuf, format: 'der', type: 'spki', dsaEncoding: 'der' },
        sigBuf
      );
      if (okDer) return true;
    } catch {}

    return false;
  } catch {
    return false;
  }
}

/**
 * Generates and stores a short-lived cryptographic nonce for face clock-in.
 */
export async function createFaceNonce(
  db: DatabaseAdapter,
  orgId: string,
  userId: string,
  deviceKeyId: string
): Promise<{ nonce: string; expires_in_seconds: number }> {
  const nonce = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = new Date(now + 90 * 1000).toISOString(); // 90 seconds expiry
  const nowIso = new Date(now).toISOString();

  await db.run(
    `INSERT INTO face_verification_nonces (nonce, org_id, user_id, device_key_id, expires_at, used, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
    [nonce, orgId, userId, deviceKeyId, expiresAt, nowIso]
  );

  return { nonce, expires_in_seconds: 90 };
}

/**
 * Retrieves organisation face verification settings.
 */
export async function getOrganisationFaceSettings(
  db: DatabaseAdapter,
  orgId: string
): Promise<OrganisationFaceSettings> {
  let settings = await db.get<OrganisationFaceSettings>(
    'SELECT * FROM organisation_face_settings WHERE org_id = ?',
    [orgId]
  );
  if (!settings) {
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO organisation_face_settings (
        org_id, face_enabled, face_accountable_person_name, face_policy_version,
        face_refusal_method, face_template_location, face_enabled_at, face_enabled_by,
        created_at, updated_at
      ) VALUES (?, 0, NULL, 'v1.0', 'password_geofence_spot_checks', 'device_only', NULL, NULL, ?, ?)`,
      [orgId, now, now]
    );
    settings = await db.get<OrganisationFaceSettings>(
      'SELECT * FROM organisation_face_settings WHERE org_id = ?',
      [orgId]
    );
  }
  return settings!;
}

/**
 * Checks if a proposed accountable person name is a generic placeholder.
 */
export function isPlaceholderName(name: string | null | undefined): boolean {
  if (!name) return true;
  const trimmed = name.trim().toLowerCase();
  if (trimmed.length < 3) return true;
  const placeholders = [
    'placeholder',
    'test',
    'admin',
    'administrator',
    'n/a',
    'na',
    'none',
    'unknown',
    'someone',
    'to be named',
    'tbd',
    'pending',
    'fake',
    'dummy',
    'sample',
  ];
  return placeholders.includes(trimmed);
}

/**
 * Validates and consumes a short-lived challenge nonce.
 * Idempotently marks nonce as used to strictly prevent replay attacks.
 */
export async function validateAndConsumeNonce(
  db: DatabaseAdapter,
  orgId: string,
  userId: string,
  deviceKeyId: string,
  nonce: string
): Promise<{ valid: boolean; error?: string }> {
  if (!nonce || typeof nonce !== 'string') {
    return { valid: false, error: 'Challenge nonce is required' };
  }

  const record = await db.get<any>(
    `SELECT * FROM face_verification_nonces
     WHERE nonce = ? AND org_id = ? AND user_id = ? AND device_key_id = ?`,
    [nonce, orgId, userId, deviceKeyId]
  );

  if (!record) {
    return { valid: false, error: 'Invalid challenge nonce or device key mismatch' };
  }

  if (record.used === 1 || record.used === '1') {
    return { valid: false, error: 'Challenge nonce has already been used (replay detected)' };
  }

  const nowMs = Date.now();
  const expiresMs = new Date(record.expires_at).getTime();
  if (nowMs > expiresMs) {
    return { valid: false, error: 'Challenge nonce has expired' };
  }

  // Atomically mark used
  await db.run(
    'UPDATE face_verification_nonces SET used = 1 WHERE nonce = ?',
    [nonce]
  );

  return { valid: true };
}
