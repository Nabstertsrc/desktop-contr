import { useState } from 'react';
import type { RemoteSessionController } from '../hooks/useRemoteSession';

const SIGNALING_URL = import.meta.env.VITE_SIGNALING_URL ?? 'ws://localhost:8787';
const DOWNLOAD_URL =
  import.meta.env.VITE_DOWNLOAD_URL ?? 'https://github.com/Nabstertsrc/desktop-contr/releases/latest';

function httpBase(wsUrl: string): string {
  return wsUrl.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:');
}

async function wakePc(): Promise<string> {
  const body: Record<string, string | undefined> = {};
  const mac = import.meta.env.VITE_WAKE_MAC as string | undefined;
  const secret = import.meta.env.VITE_WAKE_SECRET as string | undefined;
  if (mac) body.mac = mac;
  if (secret) body.secret = secret;

  const res = await fetch(`${httpBase(SIGNALING_URL)}/wake`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Wake failed (${res.status}): ${text}`);
  }
  return 'Wake packet sent';
}

export default function ConnectScreen({
  session,
}: {
  session: RemoteSessionController;
}) {
  const [code, setCode] = useState('');
  const [wakeStatus, setWakeStatus] = useState<string | null>(null);

  const connect = () => {
    const c = code.trim();
    if (c.length >= 4) void session.connect(c);
  };

  if (session.state === 'reconnecting') {
    return (
      <div className="connect">
        <div className="connect-card">
          <div className="spinner" aria-hidden="true" />
          <h1>Reconnecting…</h1>
          <p className="subtitle">
            Attempt {session.reconnectAttempt} · code {session.sessionId ?? ''}
          </p>
          <button className="btn btn-ghost" onClick={session.disconnect}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  const wake = async () => {
    setWakeStatus('Sending wake packet…');
    try {
      setWakeStatus(await wakePc());
    } catch (e) {
      setWakeStatus((e as Error).message);
    }
  };

  return (
    <div className="connect">
      <div className="connect-card">
        <div className="logo">
          <svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#2BA6F2" />
                <stop offset="1" stopColor="#0A6FC4" />
              </linearGradient>
            </defs>
            <circle cx="256" cy="256" r="250" fill="url(#lg)" />
            <path d="M150 256 A 106 106 0 0 1 362 256" fill="none" stroke="#fff" strokeWidth="46" strokeLinecap="round" />
            <path d="M310 212 L 362 232 L 316 262 Z" fill="#fff" />
            <path d="M362 256 A 106 106 0 0 1 150 256" fill="none" stroke="#fff" strokeWidth="46" strokeLinecap="round" />
            <path d="M202 300 L 150 280 L 196 250 Z" fill="#fff" />
          </svg>
        </div>
        <h1>Desktop Control</h1>
        <p className="subtitle">Enter the pairing code shown on your PC.</p>

        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          placeholder="000000"
          autoFocus
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onKeyDown={(e) => e.key === 'Enter' && connect()}
        />

        <button
          className="btn btn-primary"
          disabled={code.length < 4 || session.state === 'connecting'}
          onClick={connect}
        >
          {session.state === 'connecting' ? 'Connecting…' : 'Connect'}
        </button>

        {session.recentSessionId && session.state === 'idle' && (
          <button className="btn btn-dashed" onClick={() => void session.connect(session.recentSessionId!)}>
            Reconnect to {session.recentSessionId}
          </button>
        )}

        <button className="btn btn-ghost" onClick={() => void wake()}>
          Wake PC
        </button>

        <a className="btn btn-download" href={DOWNLOAD_URL} target="_blank" rel="noreferrer">
          Download Windows client
        </a>

        {wakeStatus && <p className="wake-status">{wakeStatus}</p>}
        {session.error && <p className="error">{session.error}</p>}
      </div>
    </div>
  );
}
