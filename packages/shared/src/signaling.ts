import type { ClientMessage, Role, ServerMessage, SignalData } from './protocol';

/**
 * Thin browser-compatible WebSocket client for the signaling server.
 * Registers into a room (sessionId + role) and relays SDP/ICE between peers.
 */
export class SignalingClient {
  private ws: WebSocket | null = null;

  onReady: ((peerId: string) => void) | null = null;
  onPeerJoined: ((peerId: string) => void) | null = null;
  onPeerLeft: ((peerId: string) => void) | null = null;
  onSignal: ((from: string, data: SignalData) => void) | null = null;
  onError: ((err: Error) => void) | null = null;
  /** Server explicitly rejected the registration (fatal, do not retry). */
  onRejected: ((code: string, message: string) => void) | null = null;
  onClose: (() => void) | null = null;

  connect(url: string, sessionId: string, role: Role, token?: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const sep = url.includes('?') ? '&' : '?';
      const ws = new WebSocket(`${url}${sep}sessionId=${encodeURIComponent(sessionId)}`);
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        settled = true;
        ws.send(JSON.stringify({ type: 'register', sessionId, role, token } as ClientMessage));
        resolve();
      };

      ws.onmessage = (e) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(e.data as string) as ServerMessage;
        } catch {
          return;
        }
        switch (msg.type) {
          case 'ready':
            this.onReady?.(msg.peerId);
            break;
          case 'peer-joined':
            this.onPeerJoined?.(msg.peerId);
            break;
          case 'peer-left':
            this.onPeerLeft?.(msg.peerId);
            break;
          case 'signal':
            this.onSignal?.(msg.from, msg.data);
            break;
          case 'error':
            this.onRejected?.(msg.code, msg.message);
            break;
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error('Could not reach the signaling server'));
        }
        this.onError?.(new Error('Signaling connection error'));
      };

      ws.onclose = () => {
        if (!settled) {
          settled = true;
          reject(new Error('Signaling connection closed'));
        }
        this.onClose?.();
      };
    });
  }

  sendSignal(data: SignalData): void {
    this.send({ type: 'signal', data });
  }

  private send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  close(): void {
    this.ws?.close();
    this.ws = null;
  }
}
