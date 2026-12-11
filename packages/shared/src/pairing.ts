/**
 * Pairing-code generation and optional HMAC-signed session tokens.
 * Uses the Web Crypto API, which is available in both browsers and
 * Node >= 19 (no Node-specific imports needed).
 */

/** Cryptographically random numeric pairing code. */
export function generatePairingCode(length = 6): string {
  const digits = '0123456789';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) out += digits[bytes[i] % 10];
  return out;
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** HMAC-SHA256 over the session id, keyed by `secret`. */
export async function signSession(sessionId: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(sessionId));
  return toHex(sig);
}

/** Constant-time comparison of a token against the expected signature. */
export async function verifySession(
  sessionId: string,
  token: string,
  secret: string,
): Promise<boolean> {
  const expected = await signSession(sessionId, secret);
  const a = token.toLowerCase();
  const b = expected.toLowerCase();
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
