import { useCallback, useEffect, useRef, useState } from 'react';
import type { RemoteSessionController } from '../hooks/useRemoteSession';
import DisplayGrid from './DisplayGrid';
import Trackpad from './Trackpad';
import ScrollBar from './ScrollBar';
import ModifierBar from './ModifierBar';
import Keyboard from './Keyboard';
import Gamepad from './Gamepad';
import HandControl from './HandControl';

function HandIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 11V6a2 2 0 0 0-4 0v5" />
      <path d="M14 10V4a2 2 0 0 0-4 0v6" />
      <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
    </svg>
  );
}

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 5 6 9H3v6h3l5 4V5z" fill={muted ? 'none' : 'currentColor'} />
      {muted ? (
        <>
          <line x1="16" y1="9" x2="22" y2="15" />
          <line x1="22" y1="9" x2="16" y2="15" />
        </>
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.5 5.5a9 9 0 0 1 0 13" />
        </>
      )}
    </svg>
  );
}

function KeyboardIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 13h6" />
    </svg>
  );
}

function FullscreenIcon({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {active ? (
        <>
          <path d="M9 4v3a2 2 0 0 1-2 2H4" />
          <path d="M15 4v3a2 2 0 0 0 2 2h3" />
          <path d="M9 20v-3a2 2 0 0 0-2-2H4" />
          <path d="M15 20v-3a2 2 0 0 1 2-2h3" />
        </>
      ) : (
        <>
          <path d="M4 9V5a1 1 0 0 1 1-1h4" />
          <path d="M20 9V5a1 1 0 0 0-1-1h-4" />
          <path d="M4 15v4a1 1 0 0 0 1 1h4" />
          <path d="M20 15v4a1 1 0 0 1-1 1h-4" />
        </>
      )}
    </svg>
  );
}

function DisconnectIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v8" />
      <path d="M6.3 6.3a8 8 0 1 0 11.4 0" />
    </svg>
  );
}

export default function RemoteScreen({
  session,
}: {
  session: RemoteSessionController;
}) {
  const [muted, setMuted] = useState(true);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [gamepadMode, setGamepadMode] = useState(false);
  const [handMode, setHandMode] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [uiVisible, setUiVisible] = useState(true);
  const audioRef = useRef<HTMLAudioElement>(null);
  const hideTimer = useRef<number | null>(null);

  useEffect(() => {
    if (audioRef.current) audioRef.current.srcObject = session.remoteStream;
  }, [session.remoteStream]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = muted;
  }, [muted]);

  function enterFullscreen() {
    const el = document.documentElement;
    if (el.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    }
    setFullscreen(true);
  }

  function exitFullscreen() {
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    setFullscreen(false);
  }

  const toggleFullscreen = () => (fullscreen ? exitFullscreen() : enterFullscreen());

  // Auto-enter fullscreen layout when the phone is tilted to landscape.
  useEffect(() => {
    const isLandscape = () => window.innerWidth > window.innerHeight;
    const onChange = () => {
      if (isLandscape()) setFullscreen(true);
      else setFullscreen(false);
    };
    onChange();
    window.addEventListener('resize', onChange);
    window.addEventListener('orientationchange', onChange);
    return () => {
      window.removeEventListener('resize', onChange);
      window.removeEventListener('orientationchange', onChange);
    };
  }, []);

  // (Keyboard is opened manually via the ⌨ button only.)

  // Auto-switch to the gamepad when the host detects a fullscreen app (game).
  useEffect(() => {
    setGamepadMode(session.pcGame);
  }, [session.pcGame]);

  // Auto-hide the overlays after a few seconds of inactivity in fullscreen.
  const poke = useCallback(() => {
    setUiVisible(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    if (fullscreen) {
      hideTimer.current = window.setTimeout(() => setUiVisible(false), 4000);
    }
  }, [fullscreen]);

  useEffect(() => {
    if (!fullscreen) setUiVisible(true);
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, [fullscreen]);

  const cls = [
    'remote',
    fullscreen ? 'fullscreen' : '',
    fullscreen && !uiVisible ? 'hide-ui' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cls}>
      {!gamepadMode && (
        <header className="remote-top">
          <span className="status-dot" />
          <span className="grow">Connected</span>
          <button className={`icon-btn ${muted ? '' : 'on'}`} onClick={() => setMuted((m) => !m)}>
            <SpeakerIcon muted={muted} />
            <span className="lbl">{muted ? 'Unmute' : 'Mute'}</span>
          </button>
          <button className={`icon-btn ${keyboardOpen ? 'on' : ''}`} onClick={() => setKeyboardOpen((k) => !k)}>
            <KeyboardIcon />
            <span className="lbl">Keyboard</span>
          </button>
          <button className={`icon-btn ${handMode ? 'on' : ''}`} onClick={() => setHandMode((h) => !h)}>
            <HandIcon />
            <span className="lbl">Hands</span>
          </button>
          <button className="icon-btn" onClick={() => setGamepadMode(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16">
              <path d="M6 11h4M8 9v4" />
              <circle cx="15.5" cy="12" r="0.5" fill="currentColor" />
              <circle cx="17.5" cy="10" r="0.5" fill="currentColor" />
              <path d="M17.3 5H6.7a4 4 0 0 0-3.9 3.2L2 13a3 3 0 0 0 3 3.5c1.2 0 2-.8 2-2v-1h10v1c0 1.2.8 2 2 2a3 3 0 0 0 3-3.5l-.8-4.8A4 4 0 0 0 17.3 5z" />
            </svg>
            <span className="lbl">Gamepad</span>
          </button>
          <button className="icon-btn" onClick={toggleFullscreen}>
            <FullscreenIcon active={fullscreen} />
          </button>
          <button className="icon-btn danger" onClick={session.disconnect}>
            <DisconnectIcon />
            <span className="lbl">End</span>
          </button>
        </header>
      )}

      <div className="video-wrap" onPointerDown={poke} onPointerMove={poke}>
        <DisplayGrid
          stream={session.remoteStream!}
          tracks={session.videoTracks}
          layout={session.layout}
        />
        <audio ref={audioRef} autoPlay playsInline />
        {gamepadMode ? (
          <Gamepad sendInput={session.sendInput} />
        ) : (
          <Trackpad sendInput={session.sendInput} />
        )}
        {!gamepadMode && <ScrollBar sendInput={session.sendInput} />}
        {handMode && !gamepadMode && (
          <HandControl sendInput={session.sendInput} onClose={() => setHandMode(false)} />
        )}
        {session.pcGame && (
          <div className="capture-paused">Capture paused — watch your PC screen</div>
        )}
      </div>

      {gamepadMode && (
        <button className="float-exit gamepad-exit" onClick={() => setGamepadMode(false)} aria-label="Exit gamepad">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20">
            <path d="M6 11h4M8 9v4" />
            <circle cx="15.5" cy="12" r="0.5" fill="currentColor" />
            <circle cx="17.5" cy="10" r="0.5" fill="currentColor" />
            <path d="M17.3 5H6.7a4 4 0 0 0-3.9 3.2L2 13a3 3 0 0 0 3 3.5c1.2 0 2-.8 2-2v-1h10v1c0 1.2.8 2 2 2a3 3 0 0 0 3-3.5l-.8-4.8A4 4 0 0 0 17.3 5z" />
          </svg>
        </button>
      )}

      {fullscreen && !gamepadMode && (
        <button className="float-exit" onClick={toggleFullscreen} aria-label="Exit fullscreen">
          <FullscreenIcon active />
        </button>
      )}

      {!gamepadMode && (
        <div className="controls">
          {keyboardOpen && <Keyboard sendInput={session.sendInput} />}
          <ModifierBar sendInput={session.sendInput} />
        </div>
      )}
    </div>
  );
}
