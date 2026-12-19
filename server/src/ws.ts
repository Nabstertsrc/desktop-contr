import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { ClientMessage, Role, ServerMessage } from '../../packages/shared/src/protocol';
import { verifySession } from '../../packages/shared/src/pairing';
import { sendWakeOnLan } from './wake';

interface Peer {
  ws: WebSocket;
  id: string;
  role: Role;
  sessionId: string;
}

interface Room {
  host?: Peer;
  client?: Peer;
}

const PORT = Number(process.env.PORT ?? 8787);
const PAIRING_SECRET = process.env.PAIRING_SECRET ?? '';
const REQUIRE_TOKEN = PAIRING_SECRET.length > 0;
const WAKE_MAC = process.env.WAKE_MAC ?? '';
const WAKE_SECRET = process.env.WAKE_SECRET ?? '';

const rooms = new Map<string, Room>();

// --- HTTP endpoints (Wake-on-LAN + health) -------------------------------

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 10_000) req.destroy();
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(JSON.stringify(body));
}

async function handleWake(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    json(res, 405, { error: 'method not allowed' });
    return;
  }
  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    json(res, 400, { error: 'invalid JSON body' });
    return;
  }

  if (WAKE_SECRET) {
    const provided = typeof body.secret === 'string' ? body.secret : '';
    if (provided !== WAKE_SECRET) {
      json(res, 401, { error: 'unauthorized' });
      return;
    }
  }

  const mac = (typeof body.mac === 'string' && body.mac) || WAKE_MAC;
  if (!mac) {
    json(res, 400, { error: 'no MAC address configured (set WAKE_MAC or pass { mac })' });
    return;
  }

  try {
    await sendWakeOnLan(mac);
    json(res, 200, { ok: true, mac });
  } catch (err) {
    json(res, 500, { error: (err as Error).message });
  }
}

const httpServer = createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    // CORS preflight (the web client / APK call /wake and /health cross-origin).
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    });
    res.end();
    return;
  }
  if (req.url === '/wake') {
    void handleWake(req, res);
    return;
  }
  if (req.url === '/health') {
    json(res, 200, { ok: true, service: 'desktop-contr-signaling', time: new Date().toISOString() });
    return;
  }
  json(res, 404, { error: 'not found' });
});

const wss = new WebSocketServer({ server: httpServer });

// --- Signaling -----------------------------------------------------------

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function otherPeer(room: Room, role: Role): Peer | undefined {
  return role === 'host' ? room.client : room.host;
}

wss.on('connection', (ws) => {
  let peer: Peer | null = null;

  ws.on('message', async (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'register') {
      const sessionId = String(msg.sessionId ?? '').trim();
      if (!/^[A-Za-z0-9]{4,32}$/.test(sessionId)) {
        send(ws, { type: 'error', code: 'bad-session', message: 'Invalid session id' });
        ws.close();
        return;
      }

      if (REQUIRE_TOKEN) {
        const ok = await verifySession(sessionId, msg.token ?? '', PAIRING_SECRET);
        if (!ok) {
          send(ws, { type: 'error', code: 'unauthorized', message: 'Invalid token' });
          ws.close();
          return;
        }
      }

      let room = rooms.get(sessionId);
      if (!room) {
        room = {};
        rooms.set(sessionId, room);
      }

      const role: Role = msg.role === 'host' ? 'host' : 'client';
      const existing = role === 'host' ? room.host : room.client;
      if (existing) {
        // Newest connection wins. This handles reconnects where the new
        // registration races with the old connection's cleanup (otherwise the
        // client would be rejected with "role already connected").
        try {
          send(existing.ws, { type: 'error', code: 'replaced', message: 'Replaced by a newer connection' });
        } catch {
          /* ignore */
        }
        try {
          existing.ws.close();
        } catch {
          /* ignore */
        }
        if (role === 'host') room.host = undefined;
        else room.client = undefined;
        const other = otherPeer(room, role);
        if (other) send(other.ws, { type: 'peer-left', peerId: existing.id });
      }

      peer = { ws, id: randomUUID(), role, sessionId };
      if (role === 'host') room.host = peer;
      else room.client = peer;

      send(ws, { type: 'ready', peerId: peer.id });

      const other = otherPeer(room, role);
      if (other) {
        send(other.ws, { type: 'peer-joined', peerId: peer.id });
        send(ws, { type: 'peer-joined', peerId: other.id });
      }
      return;
    }

    if (msg.type === 'signal') {
      if (!peer) return;
      const room = rooms.get(peer.sessionId);
      if (!room) return;
      const other = otherPeer(room, peer.role);
      if (other) send(other.ws, { type: 'signal', from: peer.id, data: msg.data });
    }
  });

  ws.on('close', () => {
    if (!peer) return;
    const room = rooms.get(peer.sessionId);
    if (!room) return;

    let removed = false;
    if (peer.role === 'host') {
      if (room.host?.id === peer.id) {
        room.host = undefined;
        removed = true;
      }
    } else {
      if (room.client?.id === peer.id) {
        room.client = undefined;
        removed = true;
      }
    }

    // Only notify the other peer if this peer was actually still in the room
    // (a replaced peer's late close must not fire a spurious "peer-left").
    if (removed) {
      const other = otherPeer(room, peer.role);
      if (other) send(other.ws, { type: 'peer-left', peerId: peer.id });
    }

    if (!room.host && !room.client) rooms.delete(peer.sessionId);
  });
});

httpServer.listen(PORT, () => {
  console.log(
    `[signaling] listening on ws://0.0.0.0:${PORT}${REQUIRE_TOKEN ? ' (HMAC token required)' : ''}`,
  );
  console.log(`[signaling] HTTP: /health, /wake${WAKE_MAC ? ` (WAKE_MAC set)` : ''}`);
});
