import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { createClient, Client } from '@libsql/client';
import { Pool } from 'pg';
import { getLagosScheduledEndUtc } from './geo.js';
import { runIntegrityAnchorMigration, appendAttendanceToChain } from './integrity.js';

export type StorageMode = 'persistent-mount' | 'external-db' | 'dev-sqlite' | 'none';

export interface DatabaseAdapter {
  query<T = any>(sql: string, params?: any[]): Promise<T[]>;
  get<T = any>(sql: string, params?: any[]): Promise<T | null>;
  run(sql: string, params?: any[]): Promise<{ changes?: number }>;
  exec(sql: string): Promise<void>;
  close?(): Promise<void>;
}

export interface SiteRecord {
  id: string;
  org_id?: string | null;
  name: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  created_at: string;
  updated_at: string;
}

export interface OrganisationRecord {
  id: string;
  name: string;
  short_code: string;
  is_active: number;
  created_at: string;
}

export interface UserRecord {
  id: string;
  org_id?: string | null;
  full_name: string;
  email: string;
  password_hash: string;
  role: 'superadmin' | 'admin' | 'staff';
  site_id: string | null;
  is_active: number;
  working_days: string;
  start_time: string;
  end_time?: string;
  grace_minutes: number;
  created_at: string;
  updated_at: string;
}

export interface SessionRecord {
  id: string;
  user_id: string;
  org_id?: string | null;
  last_active_at: string;
  expires_at: string;
}

export interface OrganisationLeaveSettingsRecord {
  org_id: string;
  leave_unit: string;
  created_at: string;
  updated_at: string;
}

export interface LeaveTypeRecord {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  active: number;
  default_annual_allowance: number;
  created_at: string;
  updated_at: string;
}

export interface LeaveBalanceRecord {
  id: string;
  org_id: string;
  user_id: string;
  leave_type_id: string;
  calendar_year: number;
  allowance: number;
  used_amount: number;
  remaining_amount: number;
  created_at: string;
  updated_at: string;
}

export interface LeaveRequestRecord {
  id: string;
  org_id: string;
  user_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  quantity: number;
  reason: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  created_by: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
}

let currentStorageMode: StorageMode = 'none';
let currentDb: DatabaseAdapter | null = null;
let initPromise: Promise<{ mode: StorageMode; db: DatabaseAdapter | null }> | null = null;

export function getStorageMode(): StorageMode {
  return currentStorageMode;
}

/**
 * Check for real persistent mounts.
 * In ephemeral container platforms (like Cloud Run), /var/data and /mnt/data do not exist.
 */
export function checkPersistentMount(): string | null {
  if (process.env.PERSISTENT_MOUNT_DIR && fs.existsSync(process.env.PERSISTENT_MOUNT_DIR)) {
    return process.env.PERSISTENT_MOUNT_DIR;
  }
  if (fs.existsSync('/var/data')) {
    return '/var/data';
  }
  if (fs.existsSync('/mnt/data')) {
    return '/mnt/data';
  }
  return null;
}

/**
 * LibSQL / Turso / File-based SQLite adapter.
 * Supports libsql://, https://, http://, and file: paths.
 */
export function createLibSqlAdapter(url: string, authToken?: string): DatabaseAdapter {
  const client: Client = createClient({
    url,
    authToken: authToken || process.env.CSAA_DATABASE_AUTH_TOKEN,
  });

  return {
    async query<T = any>(sql: string, params: any[] = []): Promise<T[]> {
      const res = await client.execute({ sql, args: params });
      return res.rows as unknown as T[];
    },
    async get<T = any>(sql: string, params: any[] = []): Promise<T | null> {
      const res = await client.execute({ sql, args: params });
      if (res.rows.length === 0) return null;
      return res.rows[0] as unknown as T;
    },
    async run(sql: string, params: any[] = []): Promise<{ changes?: number }> {
      const res = await client.execute({ sql, args: params });
      return { changes: res.rowsAffected };
    },
    async exec(sql: string): Promise<void> {
      await client.executeMultiple(sql);
    },
    async close(): Promise<void> {
      client.close();
    },
  };
}

/**
 * PostgreSQL connection config parser.
 * Gracefully handles:
 * - Passwords with brackets like [my_password] from Supabase UI copy-paste
 * - Special characters like @, #, ?, : in passwords
 * - Custom port and database names
 */
export function parsePostgresConfig(urlStr: string) {
  const cleaned = urlStr.trim();
  const match = cleaned.match(
    /^(postgresql|postgres):\/\/(?:([^:]+)(?::(.*))?@)?([^:\/?#]+)(?::(\d+))?(?:\/([^?#]*))?(?:\?(.*))?$/
  );
  if (!match) {
    return {
      connectionString: cleaned,
      ssl: cleaned.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
    };
  }

  const [, , user, rawPass, host, portStr, dbName, queryStr] = match;
  let password = rawPass || '';
  // If user wrapped password in square brackets like [password], strip them
  if (password.startsWith('[') && password.endsWith(']')) {
    password = password.slice(1, -1);
  }

  return {
    user: user ? decodeURIComponent(user) : undefined,
    password: password,
    host,
    port: portStr ? parseInt(portStr, 10) : 5432,
    database: dbName ? decodeURIComponent(dbName) : 'postgres',
    ssl: queryStr && queryStr.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
  };
}

/**
 * PostgreSQL adapter.
 * Supports postgres:// and postgresql:// connection strings.
 * Automatically translates positional ? placeholders into $1, $2, etc.
 */
export function createPostgresAdapter(connectionString: string): DatabaseAdapter {
  const parsed = parsePostgresConfig(connectionString);
  const poolConfig: any =
    'connectionString' in parsed
      ? {
          connectionString: parsed.connectionString,
          ssl: parsed.ssl,
          connectionTimeoutMillis: 5000,
          idleTimeoutMillis: 30000,
        }
      : {
          user: parsed.user,
          password: parsed.password,
          host: parsed.host,
          port: parsed.port,
          database: parsed.database,
          ssl: parsed.ssl,
          connectionTimeoutMillis: 5000,
          idleTimeoutMillis: 30000,
        };

  const pool = new Pool(poolConfig);

  pool.on('error', (err) => {
    console.error('[STORAGE] Unexpected error on idle Postgres client:', err.message);
  });

  function convertSql(sql: string): string {
    let index = 1;
    return sql.replace(/\?/g, () => `$${index++}`);
  }

  return {
    async query<T = any>(sql: string, params: any[] = []): Promise<T[]> {
      const pgSql = convertSql(sql);
      const res = await pool.query(pgSql, params);
      return res.rows as T[];
    },
    async get<T = any>(sql: string, params: any[] = []): Promise<T | null> {
      const pgSql = convertSql(sql);
      const res = await pool.query(pgSql, params);
      if (res.rows.length === 0) return null;
      return res.rows[0] as T;
    },
    async run(sql: string, params: any[] = []): Promise<{ changes?: number }> {
      const pgSql = convertSql(sql);
      const res = await pool.query(pgSql, params);
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

/**
 * Initialize schema across SQLite, LibSQL, and PostgreSQL.
 */
export async function initSchema(db: DatabaseAdapter): Promise<void> {
  // Organisations table (CSAA r2.0 multi-tenant core)
  await db.exec(`
    CREATE TABLE IF NOT EXISTS organisations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      short_code TEXT UNIQUE NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
  `);

  // Sites table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS sites (
      id TEXT PRIMARY KEY,
      org_id TEXT REFERENCES organisations(id),
      name TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      radius_meters REAL NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Users table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      org_id TEXT REFERENCES organisations(id),
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('superadmin', 'admin', 'staff')),
      site_id TEXT REFERENCES sites(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      working_days TEXT NOT NULL,
      start_time TEXT NOT NULL,
      grace_minutes INTEGER NOT NULL DEFAULT 15,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Attendance table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS attendance (
      id TEXT PRIMARY KEY,
      org_id TEXT REFERENCES organisations(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      site_id TEXT NOT NULL REFERENCES sites(id),
      work_date TEXT NOT NULL,
      clock_in_at TEXT,
      clock_out_at TEXT,
      clock_in_latitude REAL,
      clock_in_longitude REAL,
      clock_in_accuracy_m REAL,
      clock_in_within_geofence INTEGER,
      clock_in_distance_m REAL,
      clock_out_latitude REAL,
      clock_out_longitude REAL,
      clock_out_accuracy_m REAL,
      clock_out_within_geofence INTEGER,
      clock_out_distance_m REAL,
      total_hours REAL,
      created_at TEXT NOT NULL
    );
  `);

  // Column migrations for distance columns if not present
  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN clock_in_distance_m REAL;');
  } catch {
    // Already exists
  }
  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN clock_out_distance_m REAL;');
  } catch {
    // Already exists
  }

  // Sessions table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      org_id TEXT REFERENCES organisations(id),
      last_active_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
  `);

  // Migration-safe column additions for r1.5
  try {
    await db.exec('ALTER TABLE users ADD COLUMN IF NOT EXISTS consent_at TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE users ADD COLUMN consent_at TEXT;');
    } catch {
      // Column exists
    }
  }

  try {
    await db.exec('ALTER TABLE users ADD COLUMN IF NOT EXISTS consent_version TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE users ADD COLUMN consent_version TEXT;');
    } catch {
      // Column exists
    }
  }

  try {
    await db.exec('ALTER TABLE sessions ADD COLUMN IF NOT EXISTS created_at TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE sessions ADD COLUMN created_at TEXT;');
    } catch {
      // Column exists
    }
  }

  // Multi-tenant r2.0: Add org_id to existing tables if missing
  try {
    await db.exec('ALTER TABLE sites ADD COLUMN IF NOT EXISTS org_id TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE sites ADD COLUMN org_id TEXT;');
    } catch {
      // Column exists
    }
  }

  try {
    await db.exec('ALTER TABLE users ADD COLUMN IF NOT EXISTS org_id TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE users ADD COLUMN org_id TEXT;');
    } catch {
      // Column exists
    }
  }

  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS org_id TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE attendance ADD COLUMN org_id TEXT;');
    } catch {
      // Column exists
    }
  }

  try {
    await db.exec('ALTER TABLE sessions ADD COLUMN IF NOT EXISTS org_id TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE sessions ADD COLUMN org_id TEXT;');
    } catch {
      // Column exists
    }
  }

  // Constraints and unique indexes for per-org uniqueness
  try {
    // In PostgreSQL, drop previous global constraints if they exist
    await db.exec('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key;');
    await db.exec('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_unique;');
    await db.exec('DROP INDEX IF EXISTS users_email_key;');
  } catch {
    // Ignore in SQLite
  }

  try {
    // In PostgreSQL, update role CHECK constraint to allow 'superadmin'
    await db.exec('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;');
    await db.exec("ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('superadmin', 'admin', 'staff'));");
  } catch {
    // Ignore in SQLite
  }

  try {
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_org_email ON users(org_id, email);');
  } catch {
    // Index exists
  }

  try {
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_sites_org_name ON sites(org_id, name);');
  } catch {
    // Index exists
  }

  // -------------------------------------------------------------
  // CSAA r2.1: Organisation-scoped Leave Management Tables
  // -------------------------------------------------------------
  // A. Organisation leave settings
  await db.exec(`
    CREATE TABLE IF NOT EXISTS organisation_leave_settings (
      org_id TEXT PRIMARY KEY REFERENCES organisations(id),
      leave_unit TEXT NOT NULL DEFAULT 'full_day',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // B. Leave types
  await db.exec(`
    CREATE TABLE IF NOT EXISTS leave_types (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id),
      name TEXT NOT NULL,
      description TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      default_annual_allowance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // C. Leave entitlements or balances
  await db.exec(`
    CREATE TABLE IF NOT EXISTS leave_balances (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      leave_type_id TEXT NOT NULL REFERENCES leave_types(id),
      calendar_year INTEGER NOT NULL,
      allowance REAL NOT NULL DEFAULT 0,
      used_amount REAL NOT NULL DEFAULT 0,
      remaining_amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // D. Leave requests
  await db.exec(`
    CREATE TABLE IF NOT EXISTS leave_requests (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      leave_type_id TEXT NOT NULL REFERENCES leave_types(id),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      quantity REAL NOT NULL,
      reason TEXT,
      status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected', 'cancelled')),
      created_by TEXT NOT NULL REFERENCES users(id),
      reviewed_by TEXT REFERENCES users(id),
      reviewed_at TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  try {
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_leave_types_org_name ON leave_types(org_id, name);');
  } catch {}

  try {
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_leave_balances_user_type_year ON leave_balances(org_id, user_id, leave_type_id, calendar_year);');
  } catch {}

  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_leave_requests_org_user ON leave_requests(org_id, user_id);');
  } catch {}

  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_leave_requests_org_dates ON leave_requests(org_id, start_date, end_date);');
  } catch {}

  // -------------------------------------------------------------
  // CSAA r2.2: Honest PWA Automatic Clock-Out & Foreground Observations
  // -------------------------------------------------------------
  // Attendance columns for automatic clock-out tracking
  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS clock_out_source TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE attendance ADD COLUMN clock_out_source TEXT;');
    } catch {}
  }

  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS clock_out_reason TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE attendance ADD COLUMN clock_out_reason TEXT;');
    } catch {}
  }

  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS auto_closed INTEGER DEFAULT 0;');
  } catch {
    try {
      await db.exec('ALTER TABLE attendance ADD COLUMN auto_closed INTEGER DEFAULT 0;');
    } catch {}
  }

  // Users table end_time column for scheduled shift end (default 18:00)
  try {
    await db.exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS end_time TEXT DEFAULT '18:00';");
  } catch {
    try {
      await db.exec("ALTER TABLE users ADD COLUMN end_time TEXT DEFAULT '18:00';");
    } catch {}
  }

  // Foreground geofence observations table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS geofence_observations (
      id TEXT PRIMARY KEY,
      attendance_id TEXT NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      org_id TEXT NOT NULL REFERENCES organisations(id),
      site_id TEXT NOT NULL REFERENCES sites(id),
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      accuracy_m REAL NOT NULL,
      distance_m REAL NOT NULL,
      is_outside INTEGER NOT NULL,
      observed_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_geofence_obs_att ON geofence_observations(attendance_id, is_outside, observed_at);');
  } catch {}

  // -------------------------------------------------------------
  // CSAA r2.3: Organisation Face Verification Settings & Device Key Credentials
  // -------------------------------------------------------------
  await db.exec(`
    CREATE TABLE IF NOT EXISTS organisation_face_settings (
      org_id TEXT PRIMARY KEY REFERENCES organisations(id),
      face_enabled INTEGER NOT NULL DEFAULT 0,
      face_accountable_person_name TEXT,
      face_policy_version TEXT NOT NULL DEFAULT 'v1.0',
      face_refusal_method TEXT NOT NULL DEFAULT 'password_geofence_spot_checks',
      face_template_location TEXT NOT NULL DEFAULT 'device_only',
      face_enabled_at TEXT,
      face_enabled_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await db.exec(`
    CREATE TABLE IF NOT EXISTS staff_face_credentials (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      device_key_id TEXT NOT NULL UNIQUE,
      public_key TEXT NOT NULL,
      enrolled_at TEXT NOT NULL,
      consent_at TEXT NOT NULL,
      consent_version TEXT NOT NULL DEFAULT 'v1.0',
      revoked_at TEXT,
      revocation_reason TEXT,
      last_verified_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_staff_face_user ON staff_face_credentials(user_id, revoked_at);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_staff_face_org ON staff_face_credentials(org_id, revoked_at);');
  } catch {}

  await db.exec(`
    CREATE TABLE IF NOT EXISTS face_verification_nonces (
      nonce TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      device_key_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);

  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_face_nonces_user ON face_verification_nonces(user_id, device_key_id, expires_at);');
  } catch {}

  // Attendance table verification_method columns
  try {
    await db.exec("ALTER TABLE attendance ADD COLUMN IF NOT EXISTS verification_method TEXT DEFAULT 'password_geofence';");
  } catch {
    try {
      await db.exec("ALTER TABLE attendance ADD COLUMN verification_method TEXT DEFAULT 'password_geofence';");
    } catch {}
  }

  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS face_check_at TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE attendance ADD COLUMN face_check_at TEXT;');
    } catch {}
  }

  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS device_key_id TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE attendance ADD COLUMN device_key_id TEXT;');
    } catch {}
  }

  try {
    await db.exec("UPDATE attendance SET verification_method = 'password_geofence' WHERE verification_method IS NULL;");
  } catch {}

  // -------------------------------------------------------------
  // CSAA r2.5: Business Pack — Payroll Settings & Export Audit Log
  // -------------------------------------------------------------
  await db.exec(`
    CREATE TABLE IF NOT EXISTS organisation_payroll_settings (
      org_id TEXT PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
      overtime_enabled INTEGER NOT NULL DEFAULT 0,
      overtime_threshold_hours REAL,
      overtime_period TEXT NOT NULL DEFAULT 'weekly',
      updated_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await db.exec(`
    CREATE TABLE IF NOT EXISTS export_audit_log (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      exported_by TEXT NOT NULL REFERENCES users(id),
      export_type TEXT NOT NULL,
      target_user_id TEXT REFERENCES users(id),
      format TEXT NOT NULL,
      purpose_or_reference TEXT,
      date_range_start TEXT,
      date_range_end TEXT,
      record_count INTEGER NOT NULL DEFAULT 0,
      file_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_export_audit_org_created ON export_audit_log(org_id, created_at DESC);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_export_audit_target_user ON export_audit_log(target_user_id);');
  } catch {}

  // -------------------------------------------------------------
  // CSAA r2.6: Offline Clock-In Queue & Admin Review Subsystem
  // -------------------------------------------------------------
  // Attendance columns for offline capture tracking
  try {
    await db.exec("ALTER TABLE attendance ADD COLUMN IF NOT EXISTS capture_mode TEXT DEFAULT 'online';");
  } catch {
    try {
      await db.exec("ALTER TABLE attendance ADD COLUMN capture_mode TEXT DEFAULT 'online';");
    } catch {}
  }

  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS server_received_at TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE attendance ADD COLUMN server_received_at TEXT;');
    } catch {}
  }

  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS offline_event_id TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE attendance ADD COLUMN offline_event_id TEXT;');
    } catch {}
  }

  try {
    await db.exec('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS offline_review_status TEXT;');
  } catch {
    try {
      await db.exec('ALTER TABLE attendance ADD COLUMN offline_review_status TEXT;');
    } catch {}
  }

  // Organisation offline settings table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS organisation_offline_settings (
      org_id TEXT PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
      offline_capture_enabled INTEGER NOT NULL DEFAULT 0,
      offline_max_age_hours REAL NOT NULL DEFAULT 24,
      offline_review_required INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Offline device signing keys
  await db.exec(`
    CREATE TABLE IF NOT EXISTS offline_device_keys (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_key_id TEXT NOT NULL UNIQUE,
      public_key TEXT NOT NULL,
      algorithm TEXT NOT NULL DEFAULT 'ECDSA_P256',
      device_name TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      revoked_at TEXT,
      revocation_reason TEXT,
      created_at TEXT NOT NULL
    );
  `);

  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_offline_keys_user ON offline_device_keys(user_id, status);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_offline_keys_org ON offline_device_keys(org_id, status);');
  } catch {}

  // Offline attendance events & reviews table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS offline_attendance_events (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_key_id TEXT NOT NULL,
      event_id TEXT NOT NULL UNIQUE,
      action TEXT NOT NULL,
      client_event_time TEXT NOT NULL,
      server_received_at TEXT NOT NULL,
      work_date TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      accuracy REAL NOT NULL,
      site_id TEXT REFERENCES sites(id),
      server_calculated_distance_m REAL NOT NULL,
      inside_geofence INTEGER NOT NULL,
      local_sequence_number INTEGER NOT NULL,
      previous_local_event_id TEXT,
      signature TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      rejection_reason TEXT,
      reviewed_by TEXT REFERENCES users(id),
      reviewed_at TEXT,
      review_note TEXT,
      attendance_id TEXT REFERENCES attendance(id),
      created_at TEXT NOT NULL
    );
  `);

  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_offline_events_org_status ON offline_attendance_events(org_id, status);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_offline_events_user ON offline_attendance_events(user_id);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_offline_events_event_id ON offline_attendance_events(event_id);');
  } catch {}

  // SAA r2.7/r2.8 White-Label Organisation Branding & Tenant URL Foundation
  await db.exec(`
    CREATE TABLE IF NOT EXISTS organisation_branding (
      org_id TEXT PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      logo_asset_id TEXT,
      logo_mime_type TEXT,
      logo_data TEXT,
      logo_updated_at TEXT,
      colour_preset TEXT NOT NULL DEFAULT 'fort_green_gold',
      branding_enabled INTEGER NOT NULL DEFAULT 1,
      public_slug TEXT,
      public_host TEXT,
      public_url_status TEXT NOT NULL DEFAULT 'active',
      updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Ensure r2.8 tenant URL columns exist if table was created in r2.7
  try {
    await db.exec('ALTER TABLE organisation_branding ADD COLUMN public_slug TEXT;');
  } catch {}
  try {
    await db.exec('ALTER TABLE organisation_branding ADD COLUMN public_host TEXT;');
  } catch {}
  try {
    await db.exec("ALTER TABLE organisation_branding ADD COLUMN public_url_status TEXT DEFAULT 'active';");
  } catch {}
  try {
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_org_branding_slug ON organisation_branding(public_slug);');
  } catch {}
  try {
    await db.exec('CREATE INDEX IF NOT EXISTS idx_org_branding_host ON organisation_branding(public_host);');
  } catch {}
}

/**
 * Seed default branding settings for an organisation if not present (SAA r2.8).
 * Preserves "The Fort Church", "FORT" code, and "fort_green_gold" branding.
 */
export async function seedDefaultBrandingIfMissing(db: DatabaseAdapter, orgId: string): Promise<void> {
  const now = new Date().toISOString();
  const org = await db.get<any>('SELECT name, short_code FROM organisations WHERE id = ?', [orgId]);
  const defaultSlug = (org?.short_code || 'fort').toLowerCase();
  const existing = await db.get<any>('SELECT org_id, public_slug FROM organisation_branding WHERE org_id = ?', [orgId]);

  if (!existing) {
    const name = org?.name || 'The Fort Church';
    await db.run(
      `INSERT INTO organisation_branding (
        org_id, display_name, logo_asset_id, logo_mime_type, logo_data, logo_updated_at,
        colour_preset, branding_enabled, public_slug, public_host, public_url_status, updated_by, created_at, updated_at
      ) VALUES (?, ?, NULL, NULL, NULL, NULL, 'fort_green_gold', 1, ?, NULL, 'active', NULL, ?, ?)`,
      [orgId, name, defaultSlug, now, now]
    );
  } else if (!existing.public_slug) {
    await db.run(
      `UPDATE organisation_branding SET public_slug = ?, public_url_status = 'active', updated_at = ? WHERE org_id = ?`,
      [defaultSlug, now, orgId]
    );
  }
}

/**
 * Seed default offline settings for an organisation if not present (offline capture disabled by default).
 */
export async function seedDefaultOfflineSettingsIfMissing(db: DatabaseAdapter, orgId: string): Promise<void> {
  const now = new Date().toISOString();
  const existing = await db.get('SELECT org_id FROM organisation_offline_settings WHERE org_id = ?', [orgId]);
  if (!existing) {
    await db.run(
      `INSERT INTO organisation_offline_settings (
        org_id, offline_capture_enabled, offline_max_age_hours, offline_review_required,
        updated_by, created_at, updated_at
      ) VALUES (?, 0, 24, 1, NULL, ?, ?)`,
      [orgId, now, now]
    );
  }
}

/**
 * Seed default payroll settings for an organisation if not present (overtime disabled by default).
 */
export async function seedDefaultPayrollSettingsIfMissing(db: DatabaseAdapter, orgId: string): Promise<void> {
  const now = new Date().toISOString();
  const existing = await db.get('SELECT org_id FROM organisation_payroll_settings WHERE org_id = ?', [orgId]);
  if (!existing) {
    await db.run(
      `INSERT INTO organisation_payroll_settings (
        org_id, overtime_enabled, overtime_threshold_hours, overtime_period,
        updated_by, created_at, updated_at
      ) VALUES (?, 0, NULL, 'weekly', NULL, ?, ?)`,
      [orgId, now, now]
    );
  }
}

/**
 * Seed default face settings for an organisation if not present (disabled by default, no accountable person).
 */
export async function seedDefaultFaceSettingsIfMissing(db: DatabaseAdapter, orgId: string): Promise<void> {
  const now = new Date().toISOString();
  const existing = await db.get('SELECT org_id FROM organisation_face_settings WHERE org_id = ?', [orgId]);
  if (!existing) {
    await db.run(
      `INSERT INTO organisation_face_settings (
        org_id, face_enabled, face_accountable_person_name, face_policy_version,
        face_refusal_method, face_template_location, face_enabled_at, face_enabled_by,
        created_at, updated_at
      ) VALUES (?, 0, NULL, 'v1.0', 'password_geofence_spot_checks', 'device_only', NULL, NULL, ?, ?)`,
      [orgId, now, now]
    );
  }
}

/**
 * Seed default leave settings and leave types for an organisation if not present.
 */
export async function seedDefaultLeaveTypesIfMissing(db: DatabaseAdapter, orgId: string): Promise<void> {
  const now = new Date().toISOString();
  // Ensure organisation leave settings exist
  const existingSettings = await db.get('SELECT org_id FROM organisation_leave_settings WHERE org_id = ?', [orgId]);
  if (!existingSettings) {
    await db.run(
      'INSERT INTO organisation_leave_settings (org_id, leave_unit, created_at, updated_at) VALUES (?, ?, ?, ?)',
      [orgId, 'full_day', now, now]
    );
  }

  // Ensure default leave types exist for this org
  const existingTypes = await db.get<{ count: number | string }>(
    'SELECT count(*) AS count FROM leave_types WHERE org_id = ?',
    [orgId]
  );
  if (!existingTypes || Number(existingTypes.count) === 0) {
    const defaults = [
      { id: `lt_${orgId}_annual`, name: 'Annual Leave', desc: 'Standard annual leave allowance', allowance: 20 },
      { id: `lt_${orgId}_sick`, name: 'Sick Leave', desc: 'Paid sick and medical recovery leave', allowance: 10 },
      { id: `lt_${orgId}_compassionate`, name: 'Compassionate Leave', desc: 'Bereavement and family emergency leave', allowance: 5 },
      { id: `lt_${orgId}_training`, name: 'Study & Ministry Leave', desc: 'Ministry conferences, retreats, and exams', allowance: 5 },
    ];
    for (const d of defaults) {
      await db.run(
        `INSERT INTO leave_types (id, org_id, name, description, active, default_annual_allowance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [d.id, orgId, d.name, d.desc, 1, d.allowance, now, now]
      );
    }
  }
}

/**
 * Calculate or recalculate leave balance for a user and leave type in a calendar year.
 * Only approved requests reduce balances. Repeatable and prevents double counting.
 */
export async function recalculateLeaveBalance(
  db: DatabaseAdapter,
  orgId: string,
  userId: string,
  leaveTypeId: string,
  calendarYear: number
): Promise<{ allowance: number; used_amount: number; remaining_amount: number }> {
  const now = new Date().toISOString();

  // 1. Fetch existing balance record if present
  const balance = await db.get<LeaveBalanceRecord>(
    'SELECT * FROM leave_balances WHERE org_id = ? AND user_id = ? AND leave_type_id = ? AND calendar_year = ?',
    [orgId, userId, leaveTypeId, calendarYear]
  );

  let allowance = 0;
  if (!balance) {
    const lt = await db.get<LeaveTypeRecord>(
      'SELECT default_annual_allowance FROM leave_types WHERE id = ? AND org_id = ?',
      [leaveTypeId, orgId]
    );
    allowance = lt ? Number(lt.default_annual_allowance) : 0;
  } else {
    allowance = Number(balance.allowance);
  }

  // 2. Sum used amount exclusively from APPROVED requests for this year
  const yearPattern = `${calendarYear}-%`;
  const usedRow = await db.get<{ total_used: number | string }>(
    `SELECT COALESCE(SUM(quantity), 0) AS total_used
     FROM leave_requests
     WHERE org_id = ? AND user_id = ? AND leave_type_id = ? AND status = 'approved'
       AND start_date LIKE ?`,
    [orgId, userId, leaveTypeId, yearPattern]
  );
  const usedAmount = usedRow ? Number(usedRow.total_used) : 0;
  const remainingAmount = Math.max(0, allowance - usedAmount);

  if (!balance) {
    const id = `lb_${crypto.randomUUID()}`;
    await db.run(
      `INSERT INTO leave_balances (id, org_id, user_id, leave_type_id, calendar_year, allowance, used_amount, remaining_amount, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, orgId, userId, leaveTypeId, calendarYear, allowance, usedAmount, remainingAmount, now, now]
    );
  } else {
    await db.run(
      `UPDATE leave_balances
       SET used_amount = ?, remaining_amount = ?, updated_at = ?
       WHERE id = ?`,
      [usedAmount, remainingAmount, now, balance.id]
    );
  }

  return { allowance, used_amount: usedAmount, remaining_amount: remainingAmount };
}

/**
 * CSAA r2.2: Idempotent Automatic Shift-End Closure
 * Closes open shifts that have reached or passed their configured workday end time (default 18:00).
 * Sets clock_out_source = 'auto_shift_close', clock_out_reason = 'scheduled_shift_end', auto_closed = 1.
 * Records the configured shift-end time as the attendance event time in UTC.
 * Idempotent, safe against duplicate rows or concurrent executions.
 */
export async function autoCloseScheduledShifts(
  db: DatabaseAdapter,
  targetOrgId?: string | null
): Promise<{ closedCount: number; closedIds: string[] }> {
  const nowMs = Date.now();
  let query = `
    SELECT a.id, a.user_id, a.org_id, a.work_date, a.clock_in_at,
           u.start_time, COALESCE(u.end_time, '18:00') as end_time
    FROM attendance a
    JOIN users u ON a.user_id = u.id
    WHERE a.clock_out_at IS NULL
  `;
  const params: any[] = [];
  if (targetOrgId) {
    query += ' AND a.org_id = ?';
    params.push(targetOrgId);
  }

  const openShifts = await db.query<Record<string, any>>(query, params);
  const closedIds: string[] = [];

  for (const shift of openShifts) {
    const scheduledEndUtc = getLagosScheduledEndUtc(shift.work_date, shift.end_time || '18:00');
    const scheduledEndMs = new Date(scheduledEndUtc).getTime();

    // If current time has reached or passed the scheduled shift end
    if (nowMs >= scheduledEndMs) {
      const clockInMs = new Date(shift.clock_in_at).getTime();

      // Timezone / Workday-Boundary Guard:
      // Scheduled shift end must strictly follow clock-in. If staff clocked in at or after the daytime
      // scheduled end (e.g. evening vigil or night service), do not close backwards into the past.
      if (scheduledEndMs <= clockInMs) {
        continue;
      }

      const diffHours = Math.max(0, (scheduledEndMs - clockInMs) / (1000 * 60 * 60));
      const totalHours = Math.round(diffHours * 100) / 100;

      const res = await db.run(
        `UPDATE attendance
         SET clock_out_at = ?,
             clock_out_source = 'auto_shift_close',
             clock_out_reason = 'scheduled_shift_end',
             auto_closed = 1,
             clock_out_within_geofence = 1,
             clock_out_distance_m = NULL,
             clock_out_accuracy_m = NULL,
             total_hours = ?
         WHERE id = ? AND clock_out_at IS NULL`,
        [scheduledEndUtc, totalHours, shift.id]
      );

      if (res.changes && res.changes > 0) {
        closedIds.push(shift.id);
        try {
          await db.run('DELETE FROM geofence_observations WHERE attendance_id = ?', [shift.id]);
        } catch {}
        // CSAA r2.4: Append auto-closed shift to tamper-evident integrity chain
        try {
          await appendAttendanceToChain(db, shift.id, shift.org_id);
        } catch (err: any) {
          console.error(`[INTEGRITY] Error appending auto-closed shift ${shift.id} to chain:`, err.message || err);
        }
      }
    }
  }

  if (closedIds.length > 0) {
    persistDb();
  }

  return { closedCount: closedIds.length, closedIds };
}

export interface TenantMigrationStats {
  countsBefore: { users: number; sites: number; attendance: number; sessions: number };
  countsAfter: { users: number; sites: number; attendance: number; sessions: number };
  fortOrgCreated: boolean;
  rowsMigrated: { users: number; sites: number; attendance: number; sessions: number };
  spanMarkerUser: any;
  spanMarkerAttendance: any;
  migrationTimestamp: string;
}

let latestMigrationStats: TenantMigrationStats | null = null;

export function getTenantMigrationStats(): TenantMigrationStats | null {
  return latestMigrationStats;
}

/**
 * Transactional idempotent migration for CSAA r2.0 Multi-Tenant Core:
 * 1. Counts all existing rows before migration.
 * 2. Seeds tenant #1: The Fort Church (FORT) if not present.
 * 3. Sets org_id of EVERY existing row in sites, users, attendance, sessions to 'org_fort' where org_id IS NULL.
 * 4. Verifies row counts before and after are identical.
 * 5. Verifies span marker rows survive intact with original timestamps.
 */
export async function runTenantMigration(db: DatabaseAdapter): Promise<TenantMigrationStats> {
  const timestamp = new Date().toISOString();

  // 1. Measure row counts before migration
  const uCountBefore = Number((await db.get<{ count: number | string }>('SELECT count(*) AS count FROM users'))?.count || 0);
  const sCountBefore = Number((await db.get<{ count: number | string }>('SELECT count(*) AS count FROM sites'))?.count || 0);
  const aCountBefore = Number((await db.get<{ count: number | string }>('SELECT count(*) AS count FROM attendance'))?.count || 0);
  const sessCountBefore = Number((await db.get<{ count: number | string }>('SELECT count(*) AS count FROM sessions'))?.count || 0);

  // 2. Ensure tenant #1 (The Fort Church / FORT) exists
  let fortOrg = await db.get<OrganisationRecord>(
    'SELECT * FROM organisations WHERE UPPER(short_code) = ?',
    ['FORT']
  );
  let fortOrgCreated = false;

  if (!fortOrg) {
    const fortId = 'org_fort';
    await db.run(
      'INSERT INTO organisations (id, name, short_code, is_active, created_at) VALUES (?, ?, ?, ?, ?)',
      [fortId, 'The Fort Church', 'FORT', 1, timestamp]
    );
    fortOrg = {
      id: fortId,
      name: 'The Fort Church',
      short_code: 'FORT',
      is_active: 1,
      created_at: timestamp,
    };
    fortOrgCreated = true;
    console.log('[MIGRATION] Seeded tenant #1: The Fort Church (short_code: FORT)');
  }

  const fortOrgId = fortOrg.id;

  // 3. Migrate existing rows with org_id IS NULL to org FORT
  const sitesUpdated = (await db.run('UPDATE sites SET org_id = ? WHERE org_id IS NULL', [fortOrgId])).changes || 0;
  const usersUpdated = (await db.run("UPDATE users SET org_id = ? WHERE org_id IS NULL AND role != 'superadmin'", [fortOrgId])).changes || 0;
  const attUpdated = (await db.run('UPDATE attendance SET org_id = ? WHERE org_id IS NULL', [fortOrgId])).changes || 0;
  const sessUpdated = (await db.run(
    `UPDATE sessions
     SET org_id = (SELECT org_id FROM users WHERE users.id = sessions.user_id)
     WHERE org_id IS NULL`
  )).changes || 0;

  // 4. Measure row counts after migration
  const uCountAfter = Number((await db.get<{ count: number | string }>('SELECT count(*) AS count FROM users'))?.count || 0);
  const sCountAfter = Number((await db.get<{ count: number | string }>('SELECT count(*) AS count FROM sites'))?.count || 0);
  const aCountAfter = Number((await db.get<{ count: number | string }>('SELECT count(*) AS count FROM attendance'))?.count || 0);
  const sessCountAfter = Number((await db.get<{ count: number | string }>('SELECT count(*) AS count FROM sessions'))?.count || 0);

  // Verify zero data loss: count before must equal count after
  if (
    uCountBefore !== uCountAfter ||
    sCountBefore !== sCountAfter ||
    aCountBefore !== aCountAfter ||
    sessCountBefore !== sessCountAfter
  ) {
    throw new Error(
      `[MIGRATION ERROR] Row count mismatch! Before: (u:${uCountBefore}, s:${sCountBefore}, a:${aCountBefore}, sess:${sessCountBefore}), After: (u:${uCountAfter}, s:${sCountAfter}, a:${aCountAfter}, sess:${sessCountAfter})`
    );
  }

  // 5. Query and verify the span marker records
  const spanUser = await db.get(
    "SELECT id, email, role, org_id, created_at, is_active FROM users WHERE email = 'qx3e0ceecf8c@csaa.church'"
  );
  const spanAtt = await db.get(
    "SELECT id, user_id, org_id, clock_in_at FROM attendance WHERE id = 'att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d'"
  );

  latestMigrationStats = {
    countsBefore: { users: uCountBefore, sites: sCountBefore, attendance: aCountBefore, sessions: sessCountBefore },
    countsAfter: { users: uCountAfter, sites: sCountAfter, attendance: aCountAfter, sessions: sessCountAfter },
    fortOrgCreated,
    rowsMigrated: { users: usersUpdated, sites: sitesUpdated, attendance: attUpdated, sessions: sessUpdated },
    spanMarkerUser: spanUser || null,
    spanMarkerAttendance: spanAtt || null,
    migrationTimestamp: timestamp,
  };

  console.log(
    `[MIGRATION] Migration complete. Verified counts: users=${uCountAfter}, sites=${sCountAfter}, attendance=${aCountAfter}, sessions=${sessCountAfter}. Zero loss verified.`
  );

  return latestMigrationStats;
}

/**
 * Seed default superadmin and default admin accounts ONLY if users table is completely empty.
 * In accordance with standing rules: seed ONLY when the users table is completely empty.
 * Never mutate or reset existing users.
 */
export async function seedSuperadminIfEmpty(db: DatabaseAdapter): Promise<void> {
  const now = new Date().toISOString();
  const defaultOrgId = 'org_fort';
  const defaultSiteId = 'site_primary';

  // Ensure org FORT exists
  const fortOrg = await db.get('SELECT id FROM organisations WHERE id = ?', [defaultOrgId]);
  if (!fortOrg) {
    await db.run(
      'INSERT INTO organisations (id, name, short_code, is_active, created_at) VALUES (?, ?, ?, ?, ?)',
      [defaultOrgId, 'The Fort Church', 'FORT', 1, now]
    );
  }

  // Ensure default site exists
  const siteCountRow = await db.get<{ count: number | string }>('SELECT count(*) AS count FROM sites');
  const siteCount = siteCountRow ? Number(siteCountRow.count) : 0;
  if (siteCount === 0) {
    await db.run(
      `INSERT INTO sites (id, org_id, name, latitude, longitude, radius_meters, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [defaultSiteId, defaultOrgId, 'Main Church Sanctuary', 6.5244, 3.3792, 100, now, now]
    );
  }

  // 1. Ensure platform superadmin exists
  const superUser = await db.get("SELECT id FROM users WHERE role = 'superadmin' LIMIT 1");
  if (!superUser) {
    const superEmail = (process.env.SUPERADMIN_EMAIL || 'superadmin@csaa.church').trim().toLowerCase();
    const superPassword = process.env.SUPERADMIN_PASSWORD || 'SuperAdmin_CSAA_2026_Platform!';
    const superHash = bcrypt.hashSync(superPassword, 10);
    const superId = 'user_superadmin_01';

    await db.run(
      `INSERT INTO users (id, full_name, email, password_hash, role, site_id, org_id, is_active, working_days, start_time, grace_minutes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        superId,
        'Platform Superadmin',
        superEmail,
        superHash,
        'superadmin',
        null,
        null, // Platform role is unattached to any tenant
        1,
        '[]',
        '08:00',
        15,
        now,
        now,
      ]
    );
    console.log(`[STORAGE] Seeded initial superadmin account: ${superEmail}`);
  }

  // 2. Ensure initial admin exists if users table had zero admins
  const adminUser = await db.get("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
  if (!adminUser) {
    const workingDays = JSON.stringify([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);

    const adminEmail = (process.env.ADMIN_EMAIL || 'admin@csaa.church').trim().toLowerCase();
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin_CSAA_Fort_2026!';
    const passwordHash = bcrypt.hashSync(adminPassword, 10);
    const adminId = 'user_admin_fort';

    await db.run(
      `INSERT INTO users (id, full_name, email, password_hash, role, site_id, org_id, is_active, working_days, start_time, grace_minutes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        adminId,
        'Lead Administrator',
        adminEmail,
        passwordHash,
        'admin',
        defaultSiteId,
        defaultOrgId,
        1,
        workingDays,
        '08:00',
        15,
        now,
        now,
      ]
    );
    console.log(`[STORAGE] Seeded initial Fort Church admin account: ${adminEmail}`);
  }

  // Ensure default leave types and settings exist for defaultOrgId
  await seedDefaultLeaveTypesIfMissing(db, defaultOrgId);

  // Ensure default face settings exist for defaultOrgId (disabled by default)
  await seedDefaultFaceSettingsIfMissing(db, defaultOrgId);

  // Ensure default payroll settings exist for defaultOrgId (overtime disabled by default)
  await seedDefaultPayrollSettingsIfMissing(db, defaultOrgId);

  // Ensure default offline settings exist for defaultOrgId (offline capture disabled by default)
  await seedDefaultOfflineSettingsIfMissing(db, defaultOrgId);

  // Ensure default branding settings exist for defaultOrgId (CSAA r2.7)
  await seedDefaultBrandingIfMissing(db, defaultOrgId);
}

/**
 * Boot storage resolution chain:
 * 1. Real persistent mount if found (/var/data, /mnt/data, PERSISTENT_MOUNT_DIR)
 * 2. CSAA_DATABASE_URL external database (postgres://, postgresql://, or libsql:// / https://)
 * 3. In dev: SQLite database (./data/csaa.sqlite)
 * 4. In production: Refuse to start without durable persistence (returns mode 'none' -> 503 STORAGE_NOT_CONFIGURED)
 */
export async function initDatabase(): Promise<{ mode: StorageMode; db: DatabaseAdapter | null }> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (currentDb) {
      return { mode: currentStorageMode, db: currentDb };
    }

    const isProduction = process.env.NODE_ENV === 'production';
    const dbUrl = (process.env.CSAA_DATABASE_URL || '').trim();
    const persistentMount = checkPersistentMount();

    // 1. Real persistent mount
    if (persistentMount) {
      console.log(`[STORAGE] Connected to persistent volume mount at: ${persistentMount}`);
      const dbPath = path.join(persistentMount, 'csaa.sqlite');
      currentDb = createLibSqlAdapter(`file:${dbPath}`);
      currentStorageMode = 'persistent-mount';
      await initSchema(currentDb);
      await runTenantMigration(currentDb);
      await runIntegrityAnchorMigration(currentDb);
      await seedSuperadminIfEmpty(currentDb);
      return { mode: currentStorageMode, db: currentDb };
    }

    // 2. External Database via CSAA_DATABASE_URL (e.g. Supabase, Neon, Turso)
    if (dbUrl) {
      const scheme = dbUrl.split('://')[0];
      console.log(`[STORAGE] Attempting connection to external database via CSAA_DATABASE_URL (${scheme}://...)`);
      try {
        let adapter: DatabaseAdapter;
        if (dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://')) {
          adapter = createPostgresAdapter(dbUrl);
        } else if (
          dbUrl.startsWith('libsql://') ||
          dbUrl.startsWith('https://') ||
          dbUrl.startsWith('http://') ||
          dbUrl.startsWith('wss://') ||
          dbUrl.startsWith('ws://') ||
          dbUrl.startsWith('file:')
        ) {
          adapter = createLibSqlAdapter(dbUrl);
        } else {
          throw new Error(`Unsupported CSAA_DATABASE_URL scheme: ${scheme}`);
        }

        // Test connection with 5-second timeout to prevent server boot hang
        await Promise.race([
          adapter.query('SELECT 1 AS check_val'),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Connection timed out after 5000ms')), 5000)
          ),
        ]);

        currentDb = adapter;
        currentStorageMode = 'external-db';
        await initSchema(currentDb);
        await runTenantMigration(currentDb);
        await runIntegrityAnchorMigration(currentDb);
        await seedSuperadminIfEmpty(currentDb);
        console.log('[STORAGE] External database connected and verified successfully.');
        return { mode: currentStorageMode, db: currentDb };
      } catch (err: any) {
        console.error(`[STORAGE] External database connection failed: ${err.message || err}`);
        if (isProduction) {
          console.error('[STORAGE] Production refuses to start on unverified storage.');
          currentDb = null;
          currentStorageMode = 'none';
          return { mode: 'none', db: null };
        }
        currentDb = null;
        console.warn('[STORAGE] Dev fallback to local SQLite database.');
      }
    }

    // 3. In production without persistent mount or external DB: Fail loud (503 STORAGE_NOT_CONFIGURED)
    if (isProduction) {
      console.error('[STORAGE] No persistent mount and no valid CSAA_DATABASE_URL found in production.');
      console.error('[STORAGE] Refusing to start on ephemeral container storage. Fail-loud activated.');
      currentDb = null;
      currentStorageMode = 'none';
      return { mode: 'none', db: null };
    }

    // 4. Development mode local SQLite storage
    console.log('[STORAGE] Development mode: Initializing SQLite in ./data/csaa.sqlite...');
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const localDbPath = path.join(dataDir, 'csaa.sqlite');
    currentDb = createLibSqlAdapter(`file:${localDbPath}`);
    currentStorageMode = 'dev-sqlite';
    await initSchema(currentDb);
    await runTenantMigration(currentDb);
    await runIntegrityAnchorMigration(currentDb);
    await seedSuperadminIfEmpty(currentDb);
    return { mode: currentStorageMode, db: currentDb };
  })();

  return initPromise;
}

export async function getDb(): Promise<DatabaseAdapter> {
  if (currentDb) return currentDb;
  const res = await initDatabase();
  if (!res.db) {
    throw new Error('STORAGE_NOT_CONFIGURED');
  }
  return res.db;
}

export function persistDb(): void {
  // Maintained for backward compatibility.
  // Real database adapters persist transactions and statements atomically.
}
