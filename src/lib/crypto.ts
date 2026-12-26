import bcrypt from 'bcryptjs';

const HASH_PREFIX = 'sha256:';

async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

export function generateSalt(length = 16): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Menghasilkan hash kata sandi bersalt (`sha256:{salt}:{digest}`).
 * Menggunakan Web Crypto API tanpa ketergantungan Node di browser.
 */
export async function hashPassword(plainPassword: string, salt?: string): Promise<string> {
  const activeSalt = salt ?? generateSalt(12);
  const digest = await sha256Hex(`${activeSalt}:${plainPassword}`);
  return `${HASH_PREFIX}${activeSalt}:${digest}`;
}

export async function verifyPassword(
  plainPassword: string,
  storedHash: string
): Promise<boolean> {
  if (!plainPassword || !storedHash) return false;
  if (!storedHash.startsWith(HASH_PREFIX)) return false;

  const rest = storedHash.slice(HASH_PREFIX.length);
  const separatorIdx = rest.indexOf(':');
  if (separatorIdx <= 0) return false;

  const salt = rest.slice(0, separatorIdx);
  const expectedDigest = rest.slice(separatorIdx + 1);
  const actualDigest = await sha256Hex(`${salt}:${plainPassword}`);

  return constantTimeEqual(expectedDigest, actualDigest);
}

/**
 * Memverifikasi password akun pada tabel `users` SAGARA.
 * Mendukung format hash `sha256:{salt}:{digest}`, bcrypt (`$2a$` / `$2b$` / `$2y$`),
 * maupun pencocokan teks langsung sesuai penyimpanan SAGARA.
 */
export async function verifySagaraPassword(
  plainPassword: string,
  storedCredential: string | null | undefined
): Promise<boolean> {
  if (!plainPassword || !storedCredential) return false;

  if (storedCredential.startsWith(HASH_PREFIX)) {
    return verifyPassword(plainPassword, storedCredential);
  }

  if (/^\$2[aby]\$\d{2}\$/.test(storedCredential)) {
    try {
      return await bcrypt.compare(plainPassword, storedCredential);
    } catch {
      return false;
    }
  }

  return constantTimeEqual(plainPassword, storedCredential);
}

export function generateRandomPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
}
