import { useEffect, useRef, useState } from 'react';
import { RemoteSession } from '@shared/rtc';
import type { DisplayInfo, InputEvent } from '@shared/protocol';

export type SessionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

const SIGNALING_URL = import.meta.env.VITE_SIGNALING_URL ?? 'ws://localhost:8787';
const RECENT_CODE_KEY = 'desktop-contr.recent-code';

function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  const urls = import.meta.env.VITE_TURN_URLS as string | undefined;
  const username = import.meta.env.VITE_TURN_USERNAME as string | undefined;
  const credential = import.meta.env.VITE_TURN_CREDENTIAL as string | undefined;
  if (urls) {
    servers.push({ urls, username, credential });
  }
  return servers;
}

export interface RemoteSessionController {
  state: SessionState;
  sessionId: string | null;
  recentSessionId: string | null;
  remoteStream: MediaStream | null;
  videoTracks: MediaStreamTrack[];
  layout: DisplayInfo[] | null;
  pcEditing: boolean;
  pcGame: boolean;
  error: string | null;
  reconnectAttempt: number;
  connect: (sessionId: string) => Promise<void>;
  disconnect: () => void;
  sendInput: (evt: InputEvent) => void;
}

const MAX_RECONNECT_DELAY_MS = 30_000;
const BASE_RECONNECT_DELAY_MS = 1_000;

export function useRemoteSession(): RemoteSessionController {
  const [state, setState] = useState<SessionState>('idle');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [recentSessionId, setRecentSessionId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(RECENT_CODE_KEY);
    } catch {
      return null;
    }
  });
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [videoTracks, setVideoTracks] = useState<MediaStreamTrack[]>([]);
  const [layout, setLayout] = useState<DisplayInfo[] | null>(null);
  const [pcEditing, setPcEditing] = useState(false);
  const [pcGame, setPcGame] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const sessionRef = useRef<RemoteSession | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intentional = useRef(false);
  const lastSessionId = useRef<string | null>(null);
  const attemptRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const audioRef = useRef<{ ctx: AudioContext; gain: GainNode; osc: OscillatorNode } | null>(null);

  const connected = state === 'connected';

  useEffect(() => {
    return () => {
      intentional.current = true;
      sessionRef.current?.close();
      releaseKeepAlive();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function scheduleReconnect() {
    if (intentional.current || !lastSessionId.current) return;
    if (timerRef.current !== null) return;
    const attempt = attemptRef.current++;
    const delay = Math.min(MAX_RECONNECT_DELAY_MS, BASE_RECONNECT_DELAY_MS * 2 ** attempt);
    setReconnectAttempt(attempt + 1);
    setState('reconnecting');
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void connect(lastSessionId.current!);
    }, delay);
  }

  function primeAudio() {
    if (audioRef.current) return;
    try {
      const ctx = new AudioContext();
      const gain = ctx.createGain();
      // Near-silent carrier that keeps the tab "audible", discouraging the
      // browser from freezing/throttling WebRTC when the app is backgrounded.
      gain.gain.value = 0.0001;
      const osc = ctx.createOscillator();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      void ctx.resume().catch(() => {});
      audioRef.current = { ctx, gain, osc };
    } catch {
      /* audio unavailable — best effort */
    }
  }

  function releaseKeepAlive() {
    try {
      void wakeLockRef.current?.release();
    } catch {
      /* ignore */
    }
    wakeLockRef.current = null;
    try {
      audioRef.current?.osc.stop();
      void audioRef.current?.ctx.close();
    } catch {
      /* ignore */
    }
    audioRef.current = null;
  }

  async function connect(id: string) {
    primeAudio();
    clearTimer();
    intentional.current = false;
    lastSessionId.current = id;
    setSessionId(id);
    setReconnectAttempt(0);

    sessionRef.current?.close();
    streamRef.current = null;
    setError(null);
    setRemoteStream(null);
    setVideoTracks([]);
    setLayout(null);
    setState('connecting');

    const session = new RemoteSession(
      'client',
      { signalingUrl: SIGNALING_URL, sessionId: id, iceServers: buildIceServers() },
      {
        onRemoteStream: (stream) => {
          const refresh = () => setVideoTracks(stream.getVideoTracks());
          stream.onaddtrack = refresh;
          stream.onremovetrack = refresh;
          refresh();
          streamRef.current = stream;
          setRemoteStream(stream);
          setState('connected');
          attemptRef.current = 0;
          setReconnectAttempt(0);
          try {
            localStorage.setItem(RECENT_CODE_KEY, id);
            setRecentSessionId(id);
          } catch {
            /* storage unavailable */
          }
        },
        onControl: (msg) => {
          if (msg.kind === 'layout') setLayout(msg.displays);
          else if (msg.kind === 'focus') setPcEditing(msg.editing);
          else if (msg.kind === 'game') setPcGame(msg.active);
        },
        onDisconnected: () => scheduleReconnect(),
        onSignalingClosed: () => scheduleReconnect(),
        onRejected: (code, message) => {
          intentional.current = true;
          clearTimer();
          setError(
            code === 'replaced'
              ? 'This session was taken over by another connection.'
              : message,
          );
          setState('error');
        },
        onError: () => scheduleReconnect(),
      },
    );

    sessionRef.current = session;
    try {
      await session.start();
    } catch {
      scheduleReconnect();
    }
  }

  function disconnect() {
    intentional.current = true;
    clearTimer();
    sessionRef.current?.close();
    sessionRef.current = null;
    streamRef.current = null;
    setRemoteStream(null);
    setVideoTracks([]);
    setLayout(null);
    setError(null);
    setSessionId(null);
    setPcEditing(false);
    setPcGame(false);
    attemptRef.current = 0;
    setReconnectAttempt(0);
    setState('idle');
  }

  function sendInput(evt: InputEvent) {
    sessionRef.current?.sendInput(evt);
  }

  // Keep the screen on and the tab active while connected, and recover if the
  // connection died while the app was backgrounded.
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;

    async function requestLock() {
      try {
        if ('wakeLock' in navigator && !cancelled) {
          wakeLockRef.current = await (navigator as unknown as {
            wakeLock: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
          }).wakeLock.request('screen');
        }
      } catch {
        /* wake lock unavailable or rejected */
      }
    }

    async function onVisibility() {
      if (document.visibilityState === 'visible') {
        void requestLock();
        // If the stream went stale while backgrounded, resume the session.
        const tracks = streamRef.current?.getVideoTracks() ?? [];
        if (tracks.length === 0 || !tracks.some((t) => t.readyState === 'live')) {
          scheduleReconnect();
        }
      }
    }

    void requestLock();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      try {
        void wakeLockRef.current?.release();
      } catch {
        /* ignore */
      }
      wakeLockRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  return {
    state,
    sessionId,
    recentSessionId,
    remoteStream,
    videoTracks,
    layout,
    pcEditing,
    pcGame,
    error,
    reconnectAttempt,
    connect,
    disconnect,
    sendInput,
  };
}
