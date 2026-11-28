import QRCode from 'qrcode';

/**
 * Constructs the canonical per-staff QR code URL.
 * When a custom tenant domain or subdomain is configured, uses that canonical address.
 * Otherwise, falls back to the transition URL: https://csaalive.ai.studio/?org=<short_code>&email=<their email>.
 * No credentials, tokens, or session data are ever encoded.
 */
export function getStaffQRUrl(
  email: string,
  orgShortCode = 'FORT',
  canonicalBaseUrl?: string | null
): string {
  const sanitized = email.trim();
  const org = (orgShortCode || 'FORT').trim().toUpperCase();

  if (canonicalBaseUrl && !canonicalBaseUrl.includes('?org=')) {
    const base = canonicalBaseUrl.endsWith('/') ? canonicalBaseUrl : canonicalBaseUrl + '/';
    return `${base}?email=${encodeURIComponent(sanitized)}`;
  }

  return `https://csaalive.ai.studio/?org=${encodeURIComponent(org)}&email=${encodeURIComponent(sanitized)}`;
}

/**
 * Validates a simple email pattern for query parameter pre-fill.
 * Accepts: user@domain.tld without whitespace.
 */
export function isValidEmailPattern(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(trimmed);
}

/**
 * Generates a high-resolution QR code PNG Data URL client-side.
 * Completely offline and self-contained; makes zero external network calls.
 */
export async function generateStaffQRCode(
  email: string,
  orgShortCodeOrWidth: string | number = 'FORT',
  width = 240,
  canonicalBaseUrl?: string | null
): Promise<string> {
  let org = 'FORT';
  let w = width;
  if (typeof orgShortCodeOrWidth === 'number') {
    w = orgShortCodeOrWidth;
    org = 'FORT';
  } else if (typeof orgShortCodeOrWidth === 'string') {
    org = orgShortCodeOrWidth;
  }

  const url = getStaffQRUrl(email, org, canonicalBaseUrl);
  return await QRCode.toDataURL(url, {
    width: w,
    margin: 2,
    color: {
      dark: '#0f172a', // Neutral deep slate dark for maximum universal scan contrast
      light: '#ffffff', // Clean white background for contrast & scanning
    },
    errorCorrectionLevel: 'M',
  });
}
