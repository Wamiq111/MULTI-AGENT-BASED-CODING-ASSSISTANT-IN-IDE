/**
 * Sign-in policy shared by the browser (login/signup forms, route guards) and the
 * server (API routes). Defaults to Gmail only; override with
 * NEXT_PUBLIC_ALLOWED_EMAIL_DOMAINS="gmail.com,googlemail.com,yourcompany.com".
 */
const RAW = process.env.NEXT_PUBLIC_ALLOWED_EMAIL_DOMAINS || 'gmail.com,googlemail.com';

export const ALLOWED_EMAIL_DOMAINS = RAW.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

export function emailDomain(email) {
  const parts = String(email || '').trim().toLowerCase().split('@');
  return parts.length === 2 ? parts[1] : '';
}

/** Returns null when the address is allowed, otherwise a user-facing reason. */
export function validateEmail(email) {
  const value = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Enter a valid email address.';
  const domain = emailDomain(value);
  if (!ALLOWED_EMAIL_DOMAINS.includes(domain)) {
    return ALLOWED_EMAIL_DOMAINS.every(d => GMAIL_DOMAINS.has(d))
      ? 'Only Gmail accounts (@gmail.com) can sign in.'
      : `Only these email domains can sign in: ${ALLOWED_EMAIL_DOMAINS.join(', ')}.`;
  }
  if (GMAIL_DOMAINS.has(domain)) {
    // Gmail usernames: 6–30 chars, letters, digits and dots (plus-aliases allowed)
    const local = value.split('@')[0].split('+')[0];
    if (!/^[a-z0-9.]{6,30}$/.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
      return 'Enter a valid Gmail address.';
    }
  }
  return null;
}

export const isAllowedEmail = (email) => validateEmail(email) === null;
