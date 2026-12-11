import type { IncomingMessage, ServerResponse } from 'node:http';
import { generatePairingCode, signSession } from '../../packages/shared/src/pairing';

/**
 * Optional serverless pairing endpoint (deploys to Vercel as a function).
 * Mints a random session id and an HMAC-signed token so the client can join
 * without sharing the PAIRING_SECRET. Gate it with an ADMIN_SECRET bearer.
 *
 * Note: keep this in a Vercel project whose root can resolve `../../packages`,
 * or inline the HMAC helpers for a standalone `api/` deployment.
 */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const send = (code: number, body: unknown): void => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body));
  };

  if (req.method !== 'POST') {
    send(405, { error: 'method not allowed' });
    return;
  }

  const auth = req.headers.authorization ?? '';
  const adminSecret = process.env.ADMIN_SECRET;
  if (!adminSecret || auth !== `Bearer ${adminSecret}`) {
    send(401, { error: 'unauthorized' });
    return;
  }

  const sessionId = generatePairingCode();
  const token = process.env.PAIRING_SECRET
    ? await signSession(sessionId, process.env.PAIRING_SECRET)
    : undefined;

  send(200, { sessionId, token, signalingUrl: process.env.SIGNALING_URL });
}
