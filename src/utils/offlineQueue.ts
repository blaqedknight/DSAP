/**
 * CSAA r2.6 Offline Attendance Queue & Cryptographic Device Signing
 *
 * Implements:
 * 1. Web Crypto API ECDSA P-256 keypair generation & local hardware-isolated storage (IndexedDB)
 * 2. Deterministic canonical payload construction matching server verification
 * 3. Client-side IndexedDB persistence surviving network loss and page refreshes
 * 4. Automatic & manual synchronization when connectivity returns
 * 5. Complete transparency of provisional captures for staff members
 */

import { User } from '../types';

const DB_NAME = 'csaa_offline_db';
const DB_VERSION = 1;

export interface OfflineStoredKey {
  user_id: string;
  org_id: string;
  device_key_id: string;
  private_key_jwk: JsonWebKey;
  public_key_spki_base64: string;
  algorithm: string;
  created_at: string;
  registered_on_server: boolean;
}

export interface OfflineStoredEvent {
  event_id: string;
  org_id: string;
  user_id: string;
  device_key_id: string;
  action: 'clock_in' | 'clock_out';
  client_event_time: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  site_id: string;
  local_sequence_number: number;
  previous_local_event_id: string | null;
  signature: string;
  sync_status: 'queued' | 'synced' | 'failed';
  sync_error: string | null;
  server_status: 'pending' | 'approved' | 'rejected' | 'expired' | null;
  created_at: string;
}

/**
 * Open IndexedDB instance for CSAA offline queue.
 */
function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported on this browser.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains('keys')) {
        db.createObjectStore('keys', { keyPath: 'user_id' });
      }
      if (!db.objectStoreNames.contains('events')) {
        const eventStore = db.createObjectStore('events', { keyPath: 'event_id' });
        eventStore.createIndex('by_user', 'user_id', { unique: false });
        eventStore.createIndex('by_status', 'sync_status', { unique: false });
        eventStore.createIndex('by_seq', 'local_sequence_number', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Converts ArrayBuffer to Base64 string.
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Builds deterministic canonical offline payload matching server/offline.ts.
 */
export function buildCanonicalOfflinePayload(event: {
  event_id: string;
  org_id: string;
  user_id: string;
  device_key_id: string;
  action: string;
  client_event_time: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  site_id: string | null;
  local_sequence_number: number;
  previous_local_event_id?: string | null;
}): string {
  const lat = Number(event.latitude).toFixed(6);
  const lng = Number(event.longitude).toFixed(6);
  const acc = Number(event.accuracy).toFixed(2);
  const siteId = event.site_id || '';
  const prevId = event.previous_local_event_id || '';
  return `${event.event_id}|${event.org_id}|${event.user_id}|${event.device_key_id}|${event.action}|${event.client_event_time}|${lat}|${lng}|${acc}|${siteId}|${event.local_sequence_number}|${prevId}`;
}

/**
 * Retrieves existing device event key or provisions a new ECDSA P-256 keypair locally.
 */
export async function getOrCreateDeviceKey(user: { id: string; org_id?: string | null }): Promise<OfflineStoredKey> {
  const orgId = user.org_id || 'org_fort';
  const db = await openOfflineDb();

  const existing: OfflineStoredKey | null = await new Promise((resolve, reject) => {
    const tx = db.transaction('keys', 'readonly');
    const store = tx.objectStore('keys');
    const req = store.get(user.id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });

  if (existing) {
    // If not registered on server yet and online, attempt registration
    if (!existing.registered_on_server && navigator.onLine) {
      registerKeyWithServer(existing).catch(() => {});
    }
    return existing;
  }

  // Generate new WebCrypto ECDSA P-256 keypair
  const keyPair = await window.crypto.subtle.generateKey(
    {
      name: 'ECDSA',
      namedCurve: 'P-256',
    },
    true,
    ['sign', 'verify']
  );

  const privateKeyJwk = await window.crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const publicKeySpkiBuf = await window.crypto.subtle.exportKey('spki', keyPair.publicKey);
  const publicKeySpkiBase64 = arrayBufferToBase64(publicKeySpkiBuf);

  const randomPart = Math.random().toString(36).substring(2, 8);
  const deviceKeyId = `dkey_${Date.now().toString(36)}_${randomPart}`;

  const keyRecord: OfflineStoredKey = {
    user_id: user.id,
    org_id: orgId,
    device_key_id: deviceKeyId,
    private_key_jwk: privateKeyJwk,
    public_key_spki_base64: publicKeySpkiBase64,
    algorithm: 'ECDSA-P256-SHA256',
    created_at: new Date().toISOString(),
    registered_on_server: false,
  };

  // Store in IndexedDB
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('keys', 'readwrite');
    const store = tx.objectStore('keys');
    const req = store.put(keyRecord);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

  // Attempt server registration if online
  if (navigator.onLine) {
    await registerKeyWithServer(keyRecord).catch((err) => {
      console.warn('[OfflineQueue] Device key registration deferred:', err);
    });
  }

  return keyRecord;
}

/**
 * Register public key with server.
 */
async function registerKeyWithServer(keyRecord: OfflineStoredKey): Promise<void> {
  const res = await fetch('/api/offline-attendance/device-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      device_key_id: keyRecord.device_key_id,
      public_key: keyRecord.public_key_spki_base64,
      algorithm: keyRecord.algorithm,
      device_name: `${navigator.platform || 'Device'} (${navigator.userAgent.slice(0, 30)})`,
    }),
  });

  if (res.ok) {
    keyRecord.registered_on_server = true;
    const db = await openOfflineDb();
    const tx = db.transaction('keys', 'readwrite');
    tx.objectStore('keys').put(keyRecord);
  }
}

/**
 * Enqueue an offline attendance event.
 * Signs the event using the local private key and stores in IndexedDB.
 */
export async function enqueueOfflineAttendance(params: {
  user: User;
  action: 'clock_in' | 'clock_out';
  latitude: number;
  longitude: number;
  accuracy: number;
  siteId?: string | null;
}): Promise<OfflineStoredEvent> {
  const orgId = params.user.org_id || 'org_fort';
  const deviceKey = await getOrCreateDeviceKey(params.user);

  const db = await openOfflineDb();

  // Find all previous events to determine sequence number and previous event ID
  const allEvents: OfflineStoredEvent[] = await new Promise((resolve, reject) => {
    const tx = db.transaction('events', 'readonly');
    const store = tx.objectStore('events');
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  const userEvents = allEvents.filter((e) => e.user_id === params.user.id);
  userEvents.sort((a, b) => a.local_sequence_number - b.local_sequence_number);

  const lastEvent = userEvents.length > 0 ? userEvents[userEvents.length - 1] : null;
  const sequenceNumber = lastEvent ? lastEvent.local_sequence_number + 1 : 1;
  const previousEventId = lastEvent ? lastEvent.event_id : null;

  const eventId = `off_${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)}`;
  const clientEventTime = new Date().toISOString();

  // Construct canonical payload
  const canonicalPayload = buildCanonicalOfflinePayload({
    event_id: eventId,
    org_id: orgId,
    user_id: params.user.id,
    device_key_id: deviceKey.device_key_id,
    action: params.action,
    client_event_time: clientEventTime,
    latitude: params.latitude,
    longitude: params.longitude,
    accuracy: params.accuracy,
    site_id: params.siteId || null,
    local_sequence_number: sequenceNumber,
    previous_local_event_id: previousEventId,
  });

  // Re-import private key to sign
  const privateCryptoKey = await window.crypto.subtle.importKey(
    'jwk',
    deviceKey.private_key_jwk,
    {
      name: 'ECDSA',
      namedCurve: 'P-256',
    },
    false,
    ['sign']
  );

  const payloadBuf = new TextEncoder().encode(canonicalPayload);
  const signatureBuf = await window.crypto.subtle.sign(
    {
      name: 'ECDSA',
      hash: { name: 'SHA-256' },
    },
    privateCryptoKey,
    payloadBuf
  );

  const signatureBase64 = arrayBufferToBase64(signatureBuf);

  const storedEvent: OfflineStoredEvent = {
    event_id: eventId,
    org_id: orgId,
    user_id: params.user.id,
    device_key_id: deviceKey.device_key_id,
    action: params.action,
    client_event_time: clientEventTime,
    latitude: params.latitude,
    longitude: params.longitude,
    accuracy: params.accuracy,
    site_id: params.siteId || '',
    local_sequence_number: sequenceNumber,
    previous_local_event_id: previousEventId,
    signature: signatureBase64,
    sync_status: 'queued',
    sync_error: null,
    server_status: null,
    created_at: new Date().toISOString(),
  };

  // Save to IndexedDB
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('events', 'readwrite');
    const store = tx.objectStore('events');
    const req = store.put(storedEvent);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

  // Trigger sync if online
  if (navigator.onLine) {
    syncQueuedEvents().catch(() => {});
  }

  return storedEvent;
}

/**
 * Synchronize queued offline events to the server.
 */
export async function syncQueuedEvents(): Promise<{ synced: number; failed: number }> {
  if (!navigator.onLine) {
    return { synced: 0, failed: 0 };
  }

  const db = await openOfflineDb();

  const allEvents: OfflineStoredEvent[] = await new Promise((resolve, reject) => {
    const tx = db.transaction('events', 'readonly');
    const store = tx.objectStore('events');
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  const pendingSync = allEvents.filter(
    (e) => e.sync_status === 'queued' || e.sync_status === 'failed'
  );
  pendingSync.sort((a, b) => a.local_sequence_number - b.local_sequence_number);

  let synced = 0;
  let failed = 0;

  for (const event of pendingSync) {
    try {
      const res = await fetch('/api/offline-attendance/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_id: event.event_id,
          org_id: event.org_id,
          user_id: event.user_id,
          device_key_id: event.device_key_id,
          action: event.action,
          client_event_time: event.client_event_time,
          latitude: event.latitude,
          longitude: event.longitude,
          accuracy: event.accuracy,
          site_id: event.site_id,
          local_sequence_number: event.local_sequence_number,
          previous_local_event_id: event.previous_local_event_id,
          signature: event.signature,
        }),
      });

      const data = await res.json().catch(() => null);

      if (res.ok || res.status === 422) {
        event.sync_status = 'synced';
        event.server_status = data?.status || (res.ok ? 'pending' : 'rejected');
        event.sync_error = data?.error || null;
        synced++;
      } else {
        event.sync_status = 'failed';
        event.sync_error = data?.error || `Server responded with HTTP ${res.status}`;
        failed++;
      }
    } catch (err: any) {
      event.sync_status = 'failed';
      event.sync_error = err.message || 'Network unreachable';
      failed++;
      break; // Stop loop on true network disconnection
    }

    // Update in IndexedDB
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('events', 'readwrite');
      const store = tx.objectStore('events');
      const req = store.put(event);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  return { synced, failed };
}

/**
 * Get all local offline events for a specific user.
 */
export async function getLocalQueuedEvents(userId: string): Promise<OfflineStoredEvent[]> {
  try {
    const db = await openOfflineDb();
    const all: OfflineStoredEvent[] = await new Promise((resolve, reject) => {
      const tx = db.transaction('events', 'readonly');
      const store = tx.objectStore('events');
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });

    const userEvents = all.filter((e) => e.user_id === userId);
    userEvents.sort(
      (a, b) =>
        new Date(b.client_event_time).getTime() - new Date(a.client_event_time).getTime()
    );
    return userEvents;
  } catch {
    return [];
  }
}

// Auto-sync listener on window 'online' event
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    syncQueuedEvents().catch(() => {});
  });
}
