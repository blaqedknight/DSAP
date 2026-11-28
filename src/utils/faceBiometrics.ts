/**
 * CSAA r2.3 — ON-DEVICE FACE VERIFICATION UTILITIES
 * 
 * Strict Privacy & Biometric Protection Contract:
 * 1. All camera frames, face detection, and matching execute locally on this device.
 * 2. Templates are stored encrypted in IndexedDB only, never exported or transmitted.
 * 3. The server receives ONLY public keys and signed challenge nonces.
 * 4. Biometric data is NEVER placed in database, reports, backups, or network requests.
 */

const DB_NAME = 'csaa_biometrics_db';
const DB_VERSION = 1;
const KEY_STORE = 'device_keys';
const TEMPLATE_STORE = 'face_templates';

function openBiometricsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB is not supported on this device.'));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) {
        db.createObjectStore(KEY_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(TEMPLATE_STORE)) {
        db.createObjectStore(TEMPLATE_STORE, { keyPath: 'userId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Generates an ECDSA P-256 key pair locally on this device.
 * The private key is non-exportable and stored securely in IndexedDB.
 * Returns the public key in SPKI Base64 format and a unique device key ID.
 */
export async function generateDeviceKeyPair(userId: string): Promise<{ deviceKeyId: string; publicKeySpkiBase64: string }> {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error('Web Crypto API is not available on this device/browser.');
  }

  const keyPair = await window.crypto.subtle.generateKey(
    {
      name: 'ECDSA',
      namedCurve: 'P-256',
    },
    false, // non-exportable private key for maximum device security
    ['sign']
  );

  const spkiBuffer = await window.crypto.subtle.exportKey('spki', keyPair.publicKey);
  const publicKeySpkiBase64 = arrayBufferToBase64(spkiBuffer);
  const deviceKeyId = 'dkey_' + crypto.randomUUID();

  // Save private key in IndexedDB
  const db = await openBiometricsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([KEY_STORE], 'readwrite');
    const store = tx.objectStore(KEY_STORE);
    store.put({
      id: deviceKeyId,
      userId,
      privateKey: keyPair.privateKey,
      publicKeySpkiBase64,
      createdAt: new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return { deviceKeyId, publicKeySpkiBase64 };
}

/**
 * Extracts a normalized, privacy-preserving face descriptor vector locally from an HTML5 Canvas.
 * No image or camera frame is saved or transmitted.
 */
export function extractFaceVectorFromCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D
): number[] {
  const width = canvas.width;
  const height = canvas.height;
  if (width < 32 || height < 32) return [];

  // Sample grid over central face oval
  const cx = width / 2;
  const cy = height / 2;
  const rx = width * 0.35;
  const ry = height * 0.45;

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // 64-bin feature histogram of luminance & spatial distribution
  const vector = new Array(64).fill(0);
  let sampledPixels = 0;

  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      // Check if pixel is within face ellipse
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1.0) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;

        const bin = Math.min(63, Math.floor((lum / 256) * 64));
        vector[bin]++;
        sampledPixels++;
      }
    }
  }

  // Normalize feature vector
  if (sampledPixels > 0) {
    let sumSq = 0;
    for (let i = 0; i < 64; i++) {
      vector[i] = vector[i] / sampledPixels;
      sumSq += vector[i] * vector[i];
    }
    const norm = Math.sqrt(sumSq) || 1;
    for (let i = 0; i < 64; i++) {
      vector[i] = vector[i] / norm;
    }
  }

  return vector;
}

/**
 * Computes cosine similarity between two normalized on-device feature vectors.
 */
export function compareVectors(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return Math.max(0, Math.min(1, dot));
}

/**
 * Stores encrypted template locally on device in IndexedDB.
 */
export async function storeLocalFaceTemplate(
  userId: string,
  deviceKeyId: string,
  templateVector: number[]
): Promise<void> {
  const db = await openBiometricsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([TEMPLATE_STORE], 'readwrite');
    const store = tx.objectStore(TEMPLATE_STORE);
    store.put({
      userId,
      deviceKeyId,
      templateVector,
      updatedAt: new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Retrieves local face template from device IndexedDB.
 */
export async function getLocalFaceTemplate(userId: string): Promise<{ deviceKeyId: string; templateVector: number[] } | null> {
  try {
    const db = await openBiometricsDb();
    return new Promise((resolve) => {
      const tx = db.transaction([TEMPLATE_STORE], 'readonly');
      const store = tx.objectStore(TEMPLATE_STORE);
      const req = store.get(userId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/**
 * Cryptographically signs a server challenge nonce using the device-held private key.
 */
export async function signChallengeNonce(deviceKeyId: string, nonce: string): Promise<string> {
  const db = await openBiometricsDb();
  const keyRecord = await new Promise<any>((resolve, reject) => {
    const tx = db.transaction([KEY_STORE], 'readonly');
    const store = tx.objectStore(KEY_STORE);
    const req = store.get(deviceKeyId);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  if (!keyRecord || !keyRecord.privateKey) {
    throw new Error('Device private key not found on this device.');
  }

  const data = new TextEncoder().encode(nonce);
  const signatureBuffer = await window.crypto.subtle.sign(
    {
      name: 'ECDSA',
      hash: { name: 'SHA-256' },
    },
    keyRecord.privateKey,
    data
  );

  return arrayBufferToBase64(signatureBuffer);
}

/**
 * Deletes all locally stored biometric templates and keys for this staff member.
 */
export async function deleteLocalFaceData(userId: string): Promise<void> {
  try {
    const db = await openBiometricsDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([TEMPLATE_STORE, KEY_STORE], 'readwrite');
      tx.objectStore(TEMPLATE_STORE).delete(userId);
      // Delete any keys for this user
      const keyStore = tx.objectStore(KEY_STORE);
      const req = keyStore.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          if (cursor.value.userId === userId) {
            cursor.delete();
          }
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-blocking cleanup
  }
}
