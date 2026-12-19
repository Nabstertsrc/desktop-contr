import { DurableObject } from 'cloudflare:workers';
import type { ClientMessage, Role, ServerMessage } from '../../../packages/shared/src/protocol';
import { verifySession } from '../../../packages/shared/src/pairing';

export interface Env {
  ROOMS: DurableObjectNamespace<RoomDO>;
  ASSETS?: Fetcher;
  PAIRING_SECRET?: string;
}

interface PeerMeta {
  id: string;
  role: Role;
  sessionId: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

function sendMsg(ws: WebSocket, msg: ServerMessage): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    /* socket already closed */
  }
}

export class RoomDO extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  private getMeta(ws: WebSocket): PeerMeta | null {
    return (ws.deserializeAttachment() as PeerMeta | null) ?? null;
  }

  private findPeers(sessionId: string): { host?: WebSocket; client?: WebSocket } {
    const out: { host?: WebSocket; client?: WebSocket } = {};
    for (const sock of this.ctx.getWebSockets()) {
      const m = this.getMeta(sock);
      if (!m || m.sessionId !== sessionId) continue;
      if (m.role === 'host') out.host = sock;
      else out.client = sock;
    }
    return out;
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string') return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'register') {
      const sessionId = String(msg.sessionId ?? '').trim();
      if (!/^[A-Za-z0-9]{4,32}$/.test(sessionId)) {
        sendMsg(ws, { type: 'error', code: 'bad-session', message: 'Invalid session id' });
        ws.close(1008, 'Invalid session id');
        return;
      }

      const secret = this.env.PAIRING_SECRET ?? '';
      if (secret.length > 0) {
        const ok = await verifySession(sessionId, msg.token ?? '', secret);
        if (!ok) {
          sendMsg(ws, { type: 'error', code: 'unauthorized', message: 'Invalid token' });
          ws.close(1008, 'Invalid token');
          return;
        }
      }

      const role: Role = msg.role === 'host' ? 'host' : 'client';
      const peers = this.findPeers(sessionId);
      const existing = role === 'host' ? peers.host : peers.client;
      const other = role === 'host' ? peers.client : peers.host;

      if (existing && existing !== ws) {
        const oldMeta = this.getMeta(existing);
        sendMsg(existing, { type: 'error', code: 'replaced', message: 'Replaced by a newer connection' });
        try {
          existing.serializeAttachment(null);
          existing.close(1000, 'Replaced');
        } catch {
          /* ignore */
        }
        if (other && oldMeta) sendMsg(other, { type: 'peer-left', peerId: oldMeta.id });
      }

      const meta: PeerMeta = { id: crypto.randomUUID(), role, sessionId };
      ws.serializeAttachment(meta);
      sendMsg(ws, { type: 'ready', peerId: meta.id });

      if (other) {
        const otherMeta = this.getMeta(other);
        sendMsg(other, { type: 'peer-joined', peerId: meta.id });
        if (otherMeta) sendMsg(ws, { type: 'peer-joined', peerId: otherMeta.id });
      }
      return;
    }

    if (msg.type === 'signal') {
      const meta = this.getMeta(ws);
      if (!meta) return;
      const peers = this.findPeers(meta.sessionId);
      const other = meta.role === 'host' ? peers.client : peers.host;
      if (other) sendMsg(other, { type: 'signal', from: meta.id, data: msg.data });
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const meta = this.getMeta(ws);
    if (!meta) return;
    ws.serializeAttachment(null);
    const peers = this.findPeers(meta.sessionId);
    const other = meta.role === 'host' ? peers.client : peers.host;
    if (other) sendMsg(other, { type: 'peer-left', peerId: meta.id });
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return jsonResponse(200, {
        ok: true,
        service: 'desktop-contr-signaling-worker',
        time: new Date().toISOString(),
      });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const sessionKey = url.searchParams.get('sessionId') || 'lobby';
      const id = env.ROOMS.idFromName(sessionKey);
      return env.ROOMS.get(id).fetch(request);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse(404, { error: 'not found' });
  },
};
