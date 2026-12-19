import { useState } from 'react';
import type { RemoteSessionController } from '../hooks/useRemoteSession';
import { DEFAULT_SIGNALING_URL, getSignalingUrl, setSignalingUrl, signalingHttpBase } from '../lib/config';
import { loadSettings, saveSettings, type GestureSettings } from '../gestures/settings';
import GestureSettingsPanel from './GestureSettings';

const DOWNLOAD_URL =
  import.meta.env.VITE_DOWNLOAD_URL ?? 'https://github.com/Nabstertsrc/desktop-contr/releases/latest';

async function wakePc(): Promise<string> {
  const body: Record<string, string | undefined> = {};
  const mac = import.meta.env.VITE_WAKE_MAC as string | undefined;
  const secret = import.meta.env.VITE_WAKE_SECRET as string | undefined;
  if (mac) body.mac = mac;
  if (secret) body.secret = secret;

  const res = await fetch(`${signalingHttpBase()}/wake`, {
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
  const [showServer, setShowServer] = useState(false);
  const [serverUrl, setServerUrl] = useState(getSignalingUrl);
  const [serverStatus, setServerStatus] = useState<string | null>(null);
  const [showGestures, setShowGestures] = useState(false);
  const [gestureSettings, setGestureSettings] = useState<GestureSettings>(loadSettings);

  const saveServer = async () => {
    const url = setSignalingUrl(serverUrl);
    setServerUrl(url);
    setServerStatus('Checking…');
    try {
      const res = await fetch(`${signalingHttpBase()}/health`, { cache: 'no-store' });
      setServerStatus(res.ok ? '✓ Server reachable' : `Saved (server replied ${res.status})`);
    } catch {
      setServerStatus('Saved — but the server did not respond (it may be asleep or the URL is wrong).');
    }
  };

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
          <p className="wake-status">Server: {getSignalingUrl()}</p>
          <button
            className="btn btn-ghost"
            onClick={() => {
              session.disconnect();
              setShowServer(true);
            }}
          >
            Change server
          </button>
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

        <button className="btn btn-ghost" onClick={() => setShowGestures(true)}>
          ✋ Hand gesture settings
        </button>

        <button className="btn btn-ghost" onClick={() => void wake()}>
          Wake PC
        </button>

        <a className="btn btn-download" href={DOWNLOAD_URL} target="_blank" rel="noreferrer">
          Download Windows client
        </a>

        {wakeStatus && <p className="wake-status">{wakeStatus}</p>}
        {session.error && <p className="error">{session.error}</p>}

        {showServer ? (
          <div className="server-settings">
            <input
              value={serverUrl}
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="wss://your-server.workers.dev/ws"
              onChange={(e) => setServerUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void saveServer()}
            />
            <button className="btn btn-ghost" onClick={() => void saveServer()}>
              Save server
            </button>
            <button
              className="link-btn"
              onClick={() => {
                setServerUrl(setSignalingUrl(''));
                setServerStatus('Reset to default');
              }}
            >
              Reset to default ({DEFAULT_SIGNALING_URL})
            </button>
            {serverStatus && <p className="hint">{serverStatus}</p>}
            <p className="hint">Use the same server URL as the Windows host app.</p>
          </div>
        ) : (
          <button className="link-btn" onClick={() => setShowServer(true)}>
            Server settings
          </button>
        )}
        {showGestures && (
          <GestureSettingsPanel
            settings={gestureSettings}
            onChange={(s) => {
              setGestureSettings(s);
              saveSettings(s);
            }}
            onClose={() => setShowGestures(false)}
          />
        )}
      </div>
    </div>
  );
}
