import { useState } from 'react';
import type { RemoteSessionController } from '../hooks/useRemoteSession';

const SIGNALING_URL = import.meta.env.VITE_SIGNALING_URL ?? 'ws://localhost:8787';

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
        <h1>Reconnecting…</h1>
        <p>
          Attempt {session.reconnectAttempt} · code {session.sessionId ?? ''}
        </p>
        <div className="spinner" aria-hidden="true" />
        <button onClick={session.disconnect}>Cancel</button>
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
      <h1>Desktop Control</h1>
      <p>Enter the pairing code shown on your Windows PC.</p>
      {session.recentSessionId && session.state === 'idle' && (
        <button
          className="recent"
          onClick={() => void session.connect(session.recentSessionId!)}
        >
          Reconnect to {session.recentSessionId}
        </button>
      )}
      <input
        inputMode="numeric"
        autoComplete="one-time-code"
        value={code}
        placeholder="000000"
        autoFocus
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        onKeyDown={(e) => e.key === 'Enter' && connect()}
      />
      <button disabled={code.length < 4 || session.state === 'connecting'} onClick={connect}>
        {session.state === 'connecting' ? 'Connecting…' : 'Connect'}
      </button>
      <button className="wake" onClick={() => void wake()}>
        Wake PC
      </button>
      {wakeStatus && <p className="wake-status">{wakeStatus}</p>}
      {session.error && <p className="error">{session.error}</p>}
    </div>
  );
}
