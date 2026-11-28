import crypto from 'crypto';
import { DatabaseAdapter } from './db.js';

export interface ColourPreset {
  id: string;
  name: string;
  primary: string;
  primary_contrast: string;
  accent: string;
  accent_contrast: string;
  page_bg: string;
  card_bg: string;
  card_border: string;
  body_text: string;
  muted_text: string;
  success: string;
  warning: string;
  error: string;
}

/**
 * 4 Tested, Contrast-Safe Colour Presets
 * Each preset satisfies WCAG AA contrast standards (>= 4.5:1 for body and button text).
 */
export const COLOUR_PRESETS: Record<string, ColourPreset> = {
  fort_green_gold: {
    id: 'fort_green_gold',
    name: 'Fort Green and Gold',
    primary: '#072d31',
    primary_contrast: '#f3e5ab',
    accent: '#d4af37',
    accent_contrast: '#041a1c',
    page_bg: '#041a1c',
    card_bg: '#072d31',
    card_border: '#124e54',
    body_text: '#f7fbfb',
    muted_text: '#8da8a9',
    success: '#10b981',
    warning: '#f59e0b',
    error: '#fb7185',
  },
  navy_sky: {
    id: 'navy_sky',
    name: 'Navy and Sky',
    primary: '#0369a1',
    primary_contrast: '#ffffff',
    accent: '#38bdf8',
    accent_contrast: '#082f49',
    page_bg: '#0b132b',
    card_bg: '#1c2541',
    card_border: '#3a506b',
    body_text: '#f8fafc',
    muted_text: '#94a3b8',
    success: '#10b981',
    warning: '#f59e0b',
    error: '#fb7185',
  },
  burgundy_cream: {
    id: 'burgundy_cream',
    name: 'Burgundy and Cream',
    primary: '#881337',
    primary_contrast: '#ffffff',
    accent: '#fde047',
    accent_contrast: '#4c0519',
    page_bg: '#1c0509',
    card_bg: '#2e0811',
    card_border: '#4c0519',
    body_text: '#fff1f2',
    muted_text: '#fecdd3',
    success: '#10b981',
    warning: '#f59e0b',
    error: '#fb7185',
  },
  slate_teal: {
    id: 'slate_teal',
    name: 'Slate and Teal',
    primary: '#0f766e',
    primary_contrast: '#ffffff',
    accent: '#2dd4bf',
    accent_contrast: '#042f2e',
    page_bg: '#0f172a',
    card_bg: '#1e293b',
    card_border: '#334155',
    body_text: '#f0fdfa',
    muted_text: '#94a3b8',
    success: '#10b981',
    warning: '#f59e0b',
    error: '#fb7185',
  },
};

/**
 * Calculates relative luminance according to WCAG 2.1 specifications.
 */
export function getRelativeLuminance(hex: string): number {
  const cleanHex = hex.replace('#', '');
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255;

  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

  const rL = toLinear(r);
  const gL = toLinear(g);
  const bL = toLinear(b);

  return 0.2126 * rL + 0.7152 * gL + 0.0722 * bL;
}

/**
 * Calculates WCAG contrast ratio between two hex colors.
 */
export function getContrastRatio(hex1: string, hex2: string): number {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/**
 * Verifies that a colour preset satisfies contrast accessibility requirements.
 * Checks: body text, buttons, links, status badges, form labels, error and warning text,
 * and text over logos or coloured backgrounds.
 */
export function verifyPresetContrast(preset: ColourPreset): {
  valid: boolean;
  checks: Record<string, { ratio: number; passes: boolean }>;
} {
  const checks = {
    body_on_page: {
      ratio: getContrastRatio(preset.body_text, preset.page_bg),
      passes: getContrastRatio(preset.body_text, preset.page_bg) >= 4.5,
    },
    body_on_card: {
      ratio: getContrastRatio(preset.body_text, preset.card_bg),
      passes: getContrastRatio(preset.body_text, preset.card_bg) >= 4.5,
    },
    button_primary: {
      ratio: getContrastRatio(preset.primary_contrast, preset.primary),
      passes: getContrastRatio(preset.primary_contrast, preset.primary) >= 4.5,
    },
    button_accent: {
      ratio: getContrastRatio(preset.accent_contrast, preset.accent),
      passes: getContrastRatio(preset.accent_contrast, preset.accent) >= 4.5,
    },
    link_text: {
      ratio: getContrastRatio(preset.accent, preset.page_bg),
      passes: getContrastRatio(preset.accent, preset.page_bg) >= 4.5,
    },
    form_labels: {
      ratio: getContrastRatio(preset.muted_text, preset.card_bg),
      passes: getContrastRatio(preset.muted_text, preset.card_bg) >= 4.5,
    },
    status_badge_success: {
      ratio: getContrastRatio(preset.success, preset.card_bg),
      passes: getContrastRatio(preset.success, preset.card_bg) >= 4.5,
    },
    warning_text: {
      ratio: getContrastRatio(preset.warning, preset.card_bg),
      passes: getContrastRatio(preset.warning, preset.card_bg) >= 4.5,
    },
    error_text: {
      ratio: getContrastRatio(preset.error, preset.card_bg),
      passes: getContrastRatio(preset.error, preset.card_bg) >= 4.5,
    },
    text_over_coloured_bg: {
      ratio: getContrastRatio(preset.primary_contrast, preset.primary),
      passes: getContrastRatio(preset.primary_contrast, preset.primary) >= 4.5,
    },
  };

  const valid = Object.values(checks).every((c) => c.passes);
  return { valid, checks };
}

export interface ImageInspectionResult {
  valid: boolean;
  mime: 'image/png' | 'image/jpeg' | null;
  width: number;
  height: number;
  sizeBytes: number;
  error?: string;
}

/**
 * Validates and inspects uploaded logo files strictly.
 * - Enforces magic bytes for PNG and JPEG
 * - Reads width and height from image headers
 * - Maximum dimensions: 1600 x 1600
 * - Maximum file size: 2 MB (2,097,152 bytes)
 * - Rejects malformed images, SVG, HTML, scripts
 */
export function inspectImageBuffer(buffer: Buffer): ImageInspectionResult {
  const MAX_SIZE = 2 * 1024 * 1024; // 2 MB
  const MAX_DIM = 1600;

  if (!buffer || buffer.length === 0) {
    return { valid: false, mime: null, width: 0, height: 0, sizeBytes: 0, error: 'Empty file payload' };
  }

  if (buffer.length > MAX_SIZE) {
    return {
      valid: false,
      mime: null,
      width: 0,
      height: 0,
      sizeBytes: buffer.length,
      error: `File size exceeds 2 MB limit (${(buffer.length / (1024 * 1024)).toFixed(2)} MB)`,
    };
  }

  // 1. Check PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    // IHDR chunk is located at byte 12 (length at 8-11 is usually 00 00 00 0D)
    // Width is at offset 16 (4 bytes big-endian)
    // Height is at offset 20 (4 bytes big-endian)
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);

    if (width <= 0 || height <= 0) {
      return { valid: false, mime: 'image/png', width, height, sizeBytes: buffer.length, error: 'Malformed PNG dimensions' };
    }

    if (width > MAX_DIM || height > MAX_DIM) {
      return {
        valid: false,
        mime: 'image/png',
        width,
        height,
        sizeBytes: buffer.length,
        error: `Image dimensions (${width}x${height}) exceed maximum allowed (${MAX_DIM}x${MAX_DIM})`,
      };
    }

    return {
      valid: true,
      mime: 'image/png',
      width,
      height,
      sizeBytes: buffer.length,
    };
  }

  // 2. Check JPEG magic bytes: FF D8 FF
  if (buffer.length >= 10 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    let offset = 2;
    let width = 0;
    let height = 0;
    let foundSof = false;

    while (offset < buffer.length - 8) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }

      const marker = buffer[offset + 1];

      // SOF0 (0xC0) or SOF2 (0xC2) markers contain dimensions
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
        // Offset + 2 and + 3 are length
        // Offset + 4 is data precision
        height = buffer.readUInt16BE(offset + 5);
        width = buffer.readUInt16BE(offset + 7);
        foundSof = true;
        break;
      } else if (marker === 0xd9 || marker === 0xda) {
        // EOI or SOS marker reached without finding SOF
        break;
      } else {
        // Skip marker segment
        const length = buffer.readUInt16BE(offset + 2);
        if (length <= 0) break;
        offset += 2 + length;
      }
    }

    if (!foundSof || width <= 0 || height <= 0) {
      return { valid: false, mime: 'image/jpeg', width, height, sizeBytes: buffer.length, error: 'Malformed JPEG headers' };
    }

    if (width > MAX_DIM || height > MAX_DIM) {
      return {
        valid: false,
        mime: 'image/jpeg',
        width,
        height,
        sizeBytes: buffer.length,
        error: `Image dimensions (${width}x${height}) exceed maximum allowed (${MAX_DIM}x${MAX_DIM})`,
      };
    }

    return {
      valid: true,
      mime: 'image/jpeg',
      width,
      height,
      sizeBytes: buffer.length,
    };
  }

  return {
    valid: false,
    mime: null,
    width: 0,
    height: 0,
    sizeBytes: buffer.length,
    error: 'Unsupported image format. Only PNG and JPEG files are permitted.',
  };
}

export interface OrganisationBrandingRecord {
  org_id: string;
  display_name: string;
  logo_asset_id: string | null;
  logo_mime_type: string | null;
  logo_data?: string | null; // base64 string
  logo_url: string | null;
  logo_updated_at: string | null;
  colour_preset: string;
  branding_enabled: boolean;
  public_slug: string | null;
  public_host: string | null;
  public_url_status: string;
  canonical_url: string;
  updated_by: string | null;
  updated_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SafePublicBranding {
  product_name: string; // SAA
  organisation_name: string;
  short_code: string;
  public_slug: string | null;
  canonical_url: string;
  colour_preset: string;
  preset: ColourPreset;
  has_custom_logo: boolean;
  logo_url: string | null;
  branding_enabled: boolean;
}

/**
 * Builds the canonical public URL for an organisation (SAA r2.8).
 * Uses https://<public_slug>.<SAA_BASE_DOMAIN>/ when configured,
 * otherwise falls back to https://csaalive.ai.studio/?org=<short_code>.
 */
export function buildCanonicalUrl(publicSlug: string | null, shortCode: string): string {
  const baseDomain = process.env.SAA_BASE_DOMAIN?.trim();
  if (publicSlug && baseDomain) {
    return `https://${encodeURIComponent(publicSlug.toLowerCase())}.${baseDomain}/`;
  }
  return `https://csaalive.ai.studio/?org=${encodeURIComponent((shortCode || 'FORT').toUpperCase())}`;
}

/**
 * Fetch organisation branding settings.
 * Defaults to "The Fort Church" and "fort_green_gold" preset if not customized.
 */
export async function getOrganisationBranding(
  db: DatabaseAdapter,
  orgId: string
): Promise<OrganisationBrandingRecord> {
  const row = await db.get<any>(
    'SELECT * FROM organisation_branding WHERE org_id = ?',
    [orgId]
  );

  const org = await db.get<any>('SELECT name, short_code FROM organisations WHERE id = ?', [orgId]);
  const shortCode = org?.short_code || 'FORT';
  const defaultSlug = (shortCode || 'fort').toLowerCase();

  if (row) {
    let updaterName: string | null = null;
    if (row.updated_by) {
      const u = await db.get<any>('SELECT full_name FROM users WHERE id = ?', [row.updated_by]);
      updaterName = u?.full_name || null;
    }

    const hasLogo = Boolean(row.logo_asset_id && row.branding_enabled);
    const logoUrl = hasLogo
      ? `/api/public/branding/logo?org=${encodeURIComponent(shortCode)}&v=${encodeURIComponent(row.logo_asset_id)}`
      : null;

    const slug = row.public_slug || defaultSlug;
    const canonicalUrl = buildCanonicalUrl(slug, shortCode);

    return {
      org_id: row.org_id,
      display_name: row.display_name,
      logo_asset_id: row.logo_asset_id || null,
      logo_mime_type: row.logo_mime_type || null,
      logo_url: logoUrl,
      logo_updated_at: row.logo_updated_at || null,
      colour_preset: row.colour_preset || 'fort_green_gold',
      branding_enabled: Boolean(row.branding_enabled),
      public_slug: slug,
      public_host: row.public_host || null,
      public_url_status: row.public_url_status || 'active',
      canonical_url: canonicalUrl,
      updated_by: row.updated_by || null,
      updated_by_name: updaterName,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  // Lookup organisation display name from organisations table
  const defaultName = org?.name || 'The Fort Church';
  const now = new Date().toISOString();
  const canonicalUrl = buildCanonicalUrl(defaultSlug, shortCode);

  return {
    org_id: orgId,
    display_name: defaultName,
    logo_asset_id: null,
    logo_mime_type: null,
    logo_url: null,
    logo_updated_at: null,
    colour_preset: 'fort_green_gold',
    branding_enabled: true,
    public_slug: defaultSlug,
    public_host: null,
    public_url_status: 'active',
    canonical_url: canonicalUrl,
    updated_by: null,
    updated_by_name: null,
    created_at: now,
    updated_at: now,
  };
}

/**
 * Fetch safe public branding by host mapping or organisation code/slug (SAA r2.8).
 * Resolution order:
 * A. Configured organisation subdomain or host.
 * B. URL query fallback (?org=FORT or ?org=slug).
 * C. No organisation -> Generic SAA branding fallback.
 * Strictly avoids exposing database internal IDs, credentials, or private metadata.
 */
export async function getPublicBrandingByHostOrCode(
  db: DatabaseAdapter,
  host?: string | null,
  orgCodeOrSlug?: string | null
): Promise<SafePublicBranding> {
  const genericFallback: SafePublicBranding = {
    product_name: 'SAA',
    organisation_name: 'SAA',
    short_code: 'SAA',
    public_slug: null,
    canonical_url: 'https://csaalive.ai.studio/',
    colour_preset: 'slate_teal',
    preset: COLOUR_PRESETS.slate_teal,
    has_custom_logo: false,
    logo_url: null,
    branding_enabled: false,
  };

  // 1. Resolution Order A: Configured organisation subdomain or host
  if (host && typeof host === 'string') {
    const cleanHost = host.split(':')[0].trim().toLowerCase();

    // Check exact approved public_host mapping
    const hostMatch = await db.get<any>(
      `SELECT b.*, o.name, o.short_code, o.is_active
       FROM organisation_branding b
       JOIN organisations o ON b.org_id = o.id
       WHERE LOWER(b.public_host) = ? AND b.public_url_status = 'active' AND o.is_active = 1`,
      [cleanHost]
    );

    if (hostMatch) {
      return buildSafeResponseFromRow(db, hostMatch);
    }

    // Subdomain matching
    const baseDomain = process.env.SAA_BASE_DOMAIN?.trim().toLowerCase();
    let slug: string | null = null;
    if (baseDomain && cleanHost.endsWith('.' + baseDomain)) {
      slug = cleanHost.slice(0, -(baseDomain.length + 1));
    } else {
      const parts = cleanHost.split('.');
      if (parts.length >= 3 && !['www', 'csaalive', 'ais-dev', 'ais-pre', 'localhost'].includes(parts[0])) {
        slug = parts[0];
      }
    }

    if (slug) {
      const slugMatch = await db.get<any>(
        `SELECT b.*, o.name, o.short_code, o.is_active
         FROM organisation_branding b
         JOIN organisations o ON b.org_id = o.id
         WHERE LOWER(b.public_slug) = ? AND b.public_url_status = 'active' AND o.is_active = 1`,
        [slug.toLowerCase()]
      );

      if (slugMatch) {
        return buildSafeResponseFromRow(db, slugMatch);
      }
    }
  }

  // 2. Resolution Order B: Existing URL query fallback (?org=FORT or ?org=fort)
  if (orgCodeOrSlug && typeof orgCodeOrSlug === 'string' && orgCodeOrSlug.trim()) {
    const param = orgCodeOrSlug.trim();
    const orgMatch = await db.get<any>(
      `SELECT b.*, o.name, o.short_code, o.is_active
       FROM organisations o
       LEFT JOIN organisation_branding b ON o.id = b.org_id
       WHERE (UPPER(o.short_code) = ? OR LOWER(b.public_slug) = ?) AND o.is_active = 1`,
      [param.toUpperCase(), param.toLowerCase()]
    );

    if (orgMatch) {
      return buildSafeResponseFromRow(db, orgMatch);
    }
  }

  // 3. Resolution Order C: No organisation -> Generic SAA fallback
  return genericFallback;
}

async function buildSafeResponseFromRow(db: DatabaseAdapter, row: any): Promise<SafePublicBranding> {
  const shortCode = row.short_code || 'FORT';
  const branding = await getOrganisationBranding(db, row.org_id || row.id);
  const presetKey = branding.colour_preset in COLOUR_PRESETS ? branding.colour_preset : 'fort_green_gold';
  const preset = COLOUR_PRESETS[presetKey];

  return {
    product_name: 'SAA',
    organisation_name: branding.display_name || row.name || 'The Fort Church',
    short_code: shortCode,
    public_slug: branding.public_slug,
    canonical_url: branding.canonical_url,
    colour_preset: presetKey,
    preset,
    has_custom_logo: Boolean(branding.logo_asset_id && branding.branding_enabled),
    logo_url: branding.logo_asset_id && branding.branding_enabled
      ? `/api/public/branding/logo?org=${encodeURIComponent(shortCode)}&v=${encodeURIComponent(branding.logo_asset_id)}`
      : null,
    branding_enabled: branding.branding_enabled,
  };
}

/**
 * Fetch safe public branding by organisation code (backward compatibility).
 */
export async function getPublicBrandingByCode(
  db: DatabaseAdapter,
  orgCode?: string | null
): Promise<SafePublicBranding> {
  return getPublicBrandingByHostOrCode(db, null, orgCode);
}

/**
 * Fetch raw logo image buffer for an organisation by short code or org ID.
 */
export async function getLogoImage(
  db: DatabaseAdapter,
  orgCodeOrId: string
): Promise<{ buffer: Buffer; mime: string } | null> {
  const query = orgCodeOrId.startsWith('org_')
    ? 'SELECT b.logo_data, b.logo_mime_type, b.logo_asset_id, b.branding_enabled FROM organisation_branding b WHERE b.org_id = ?'
    : 'SELECT b.logo_data, b.logo_mime_type, b.logo_asset_id, b.branding_enabled FROM organisation_branding b JOIN organisations o ON b.org_id = o.id WHERE UPPER(o.short_code) = UPPER(?)';

  const row = await db.get<any>(query, [orgCodeOrId]);
  if (!row || !row.logo_data || !row.branding_enabled) {
    return null;
  }

  const buffer = Buffer.from(row.logo_data, 'base64');
  return {
    buffer,
    mime: row.logo_mime_type || 'image/png',
  };
}

/**
 * Update organisation branding settings (Admin only).
 */
export async function updateOrganisationBranding(
  db: DatabaseAdapter,
  orgId: string,
  updates: {
    display_name?: string;
    colour_preset?: string;
    branding_enabled?: boolean;
    public_slug?: string;
    public_host?: string | null;
    public_url_status?: string;
  },
  adminUserId: string
): Promise<OrganisationBrandingRecord> {
  const current = await getOrganisationBranding(db, orgId);
  const now = new Date().toISOString();

  let displayName = current.display_name;
  if (updates.display_name !== undefined) {
    const trimmed = String(updates.display_name).trim();
    if (!trimmed) {
      throw new Error('Organisation display name cannot be empty.');
    }
    if (trimmed.length > 100) {
      throw new Error('Organisation display name exceeds maximum 100 characters.');
    }
    displayName = trimmed;
  }

  let preset = current.colour_preset;
  if (updates.colour_preset !== undefined) {
    const pKey = String(updates.colour_preset).trim();
    if (!(pKey in COLOUR_PRESETS)) {
      throw new Error(`Invalid colour preset '${pKey}'. Available presets: ${Object.keys(COLOUR_PRESETS).join(', ')}`);
    }
    const check = verifyPresetContrast(COLOUR_PRESETS[pKey]);
    if (!check.valid) {
      throw new Error(`Selected colour preset '${pKey}' does not satisfy WCAG AA contrast standards.`);
    }
    preset = pKey;
  }

  let enabled = current.branding_enabled;
  if (updates.branding_enabled !== undefined) {
    enabled = Boolean(updates.branding_enabled);
  }

  let publicSlug = current.public_slug;
  if (updates.public_slug !== undefined) {
    const rawSlug = String(updates.public_slug).trim().toLowerCase();
    if (!rawSlug) {
      throw new Error('Public slug cannot be empty.');
    }
    if (!/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(rawSlug)) {
      throw new Error('Public slug must be between 2 and 40 characters using only lowercase letters, numbers, and hyphens.');
    }
    if (['www', 'api', 'admin', 'app', 'auth', 'csaalive', 'saa'].includes(rawSlug)) {
      throw new Error(`Public slug '${rawSlug}' is reserved.`);
    }
    const slugConflict = await db.get<any>(
      'SELECT org_id FROM organisation_branding WHERE LOWER(public_slug) = ? AND org_id != ?',
      [rawSlug, orgId]
    );
    if (slugConflict) {
      throw new Error(`Public slug '${rawSlug}' is already in use by another organisation.`);
    }
    publicSlug = rawSlug;
  }

  let publicHost = current.public_host;
  if (updates.public_host !== undefined) {
    const rawHost = updates.public_host ? String(updates.public_host).trim().toLowerCase() : null;
    if (rawHost) {
      if (!/^[a-z0-9]([a-z0-9.-]{0,98}[a-z0-9])?$/.test(rawHost)) {
        throw new Error('Public host format is invalid.');
      }
      const hostConflict = await db.get<any>(
        'SELECT org_id FROM organisation_branding WHERE LOWER(public_host) = ? AND org_id != ?',
        [rawHost, orgId]
      );
      if (hostConflict) {
        throw new Error(`Public host '${rawHost}' is already configured for another organisation.`);
      }
      publicHost = rawHost;
    } else {
      publicHost = null;
    }
  }

  let publicUrlStatus = current.public_url_status;
  if (updates.public_url_status !== undefined) {
    const status = String(updates.public_url_status).trim().toLowerCase();
    if (!['active', 'pending', 'disabled'].includes(status)) {
      throw new Error("Public URL status must be 'active', 'pending', or 'disabled'.");
    }
    publicUrlStatus = status;
  }

  const exists = await db.get<any>('SELECT org_id FROM organisation_branding WHERE org_id = ?', [orgId]);
  if (exists) {
    await db.run(
      `UPDATE organisation_branding
       SET display_name = ?,
           colour_preset = ?,
           branding_enabled = ?,
           public_slug = ?,
           public_host = ?,
           public_url_status = ?,
           updated_by = ?,
           updated_at = ?
       WHERE org_id = ?`,
      [displayName, preset, enabled ? 1 : 0, publicSlug, publicHost, publicUrlStatus, adminUserId, now, orgId]
    );
  } else {
    await db.run(
      `INSERT INTO organisation_branding (
         org_id, display_name, colour_preset, branding_enabled,
         public_slug, public_host, public_url_status,
         updated_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [orgId, displayName, preset, enabled ? 1 : 0, publicSlug, publicHost, publicUrlStatus, adminUserId, now, now]
    );
  }

  return getOrganisationBranding(db, orgId);
}

/**
 * Upload and save a new organisation logo (Admin only).
 */
export async function uploadOrganisationLogo(
  db: DatabaseAdapter,
  orgId: string,
  imageBuffer: Buffer,
  adminUserId: string
): Promise<{ asset_id: string; mime: string; width: number; height: number; sizeBytes: number }> {
  const inspection = inspectImageBuffer(imageBuffer);
  if (!inspection.valid || !inspection.mime) {
    throw new Error(inspection.error || 'Invalid image upload.');
  }

  const assetId = `logo_${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const base64Data = imageBuffer.toString('base64');

  const exists = await db.get<any>('SELECT org_id FROM organisation_branding WHERE org_id = ?', [orgId]);
  if (exists) {
    await db.run(
      `UPDATE organisation_branding
       SET logo_asset_id = ?,
           logo_mime_type = ?,
           logo_data = ?,
           logo_updated_at = ?,
           updated_by = ?,
           updated_at = ?
       WHERE org_id = ?`,
      [assetId, inspection.mime, base64Data, now, adminUserId, now, orgId]
    );
  } else {
    const org = await db.get<any>('SELECT * FROM organisations WHERE id = ?', [orgId]);
    await db.run(
      `INSERT INTO organisation_branding (
         org_id, display_name, logo_asset_id, logo_mime_type, logo_data, logo_updated_at,
         colour_preset, branding_enabled, updated_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'fort_green_gold', 1, ?, ?, ?)`,
      [orgId, org?.name || 'The Fort Church', assetId, inspection.mime, base64Data, now, adminUserId, now, now]
    );
  }

  return {
    asset_id: assetId,
    mime: inspection.mime,
    width: inspection.width,
    height: inspection.height,
    sizeBytes: inspection.sizeBytes,
  };
}

/**
 * Remove an organisation logo and revert to the default CSAA logo (Admin only).
 */
export async function removeOrganisationLogo(
  db: DatabaseAdapter,
  orgId: string,
  adminUserId: string
): Promise<boolean> {
  const now = new Date().toISOString();
  const res = await db.run(
    `UPDATE organisation_branding
     SET logo_asset_id = NULL,
         logo_mime_type = NULL,
         logo_data = NULL,
         logo_updated_at = NULL,
         updated_by = ?,
         updated_at = ?
     WHERE org_id = ?`,
    [adminUserId, now, orgId]
  );

  return Boolean(res.changes && res.changes > 0);
}
