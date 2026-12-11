import { useEffect, useRef, useState } from 'react';
import type { RemoteSessionController } from '../hooks/useRemoteSession';
import DisplayGrid from './DisplayGrid';
import Trackpad from './Trackpad';
import ModifierBar from './ModifierBar';
import Keyboard from './Keyboard';

export default function RemoteScreen({
  session,
}: {
  session: RemoteSessionController;
}) {
  const [muted, setMuted] = useState(true);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (audioRef.current) audioRef.current.srcObject = session.remoteStream;
  }, [session.remoteStream]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = muted;
  }, [muted]);

  return (
    <div className="remote">
      <header className="remote-top">
        <span className="status-dot" />
        <span className="grow">Connected</span>
        <button onClick={() => setMuted((m) => !m)}>{muted ? 'Unmute' : 'Mute'}</button>
        <button onClick={() => setKeyboardOpen((k) => !k)}>⌨</button>
        <button onClick={session.disconnect}>Disconnect</button>
      </header>

      <div className="video-wrap">
        <DisplayGrid
          stream={session.remoteStream!}
          tracks={session.videoTracks}
          layout={session.layout}
        />
        <audio ref={audioRef} autoPlay playsInline />
        <Trackpad sendInput={session.sendInput} />
      </div>

      <div className="controls">
        {keyboardOpen && <Keyboard sendInput={session.sendInput} />}
        <ModifierBar sendInput={session.sendInput} />
      </div>
    </div>
  );
}
