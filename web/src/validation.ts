// Mirrors the server rules for instant feedback. The server re-validates everything.
export type FieldErrors = Partial<Record<'name' | 'email', string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[A-Za-z]{2,}$/;

export function validateName(raw: string): string | undefined {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) return 'Enter your name so the technician knows who to expect.';
  if (name.length < 2) return 'Name looks too short — enter at least 2 characters.';
  if (name.length > 80) return 'Name is too long — keep it under 80 characters.';
  if (!/\p{L}/u.test(name)) return 'Name should include at least one letter.';
  return undefined;
}

export function validateEmail(raw: string): string | undefined {
  const email = raw.trim();
  if (!email) return 'Enter your email address.';
  if (email.length > 254 || !EMAIL_RE.test(email)) return 'Enter an email like name@example.com.';
  return undefined;
}

// Common domain typos → the domain the customer almost certainly meant.
const DOMAIN_FIXES: Record<string, string> = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.cm': 'gmail.com',
  'gmail.in': 'gmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.co': 'yahoo.com',
  'yahoo.con': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmail.co': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outlook.co': 'outlook.com', 'rediffmial.com': 'rediffmail.com', 'icloud.co': 'icloud.com',
};

/** Suggests a corrected address for an obvious domain typo, e.g. "asha@gmial.com" → "asha@gmail.com". */
export function suggestEmail(raw: string): string | null {
  const email = raw.trim();
  const at = email.lastIndexOf('@');
  if (at < 1) return null;
  const fix = DOMAIN_FIXES[email.slice(at + 1).toLowerCase()];
  return fix ? `${email.slice(0, at)}@${fix}` : null;
}
