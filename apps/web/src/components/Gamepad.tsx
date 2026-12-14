import { useEffect, useRef, useState } from 'react';
import type { GamepadButton, InputEvent } from '@shared/protocol';

function PadButton({
  label,
  button,
  className,
  sendInput,
}: {
  label: string;
  button: GamepadButton;
  className?: string;
  sendInput: (e: InputEvent) => void;
}) {
  return (
    <button
      className={`pad-btn ${className ?? ''}`}
      onPointerDown={(e) => {
        e.preventDefault();
        sendInput({ kind: 'gamepad', action: 'down', button });
      }}
      onPointerUp={() => sendInput({ kind: 'gamepad', action: 'up', button })}
      onPointerCancel={() => sendInput({ kind: 'gamepad', action: 'up', button })}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );
}

/**
 * Virtual gamepad: touch buttons + optional gyroscope (tilt left/right = steer,
 * quick tilt up = jump). Laid out for thumbs on a landscape phone screen.
 */
export default function Gamepad({ sendInput }: { sendInput: (e: InputEvent) => void }) {
  const [tiltEnabled, setTiltEnabled] = useState(false);
  const betaRef = useRef<number | null>(null);
  const lastJumpAt = useRef(0);

  // Release everything when leaving gamepad mode.
  useEffect(() => {
    return () => sendInput({ kind: 'reset' });
  }, [sendInput]);

  const enableTilt = async () => {
    try {
      const D = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<string>;
      };
      if (typeof D.requestPermission === 'function') {
        const res = await D.requestPermission();
        if (res !== 'granted') return;
      }
    } catch {
      /* non-iOS or already granted */
    }
    setTiltEnabled(true);
  };

  useEffect(() => {
    if (!tiltEnabled) return;
    const onOrientation = (e: DeviceOrientationEvent) => {
      const gamma = e.gamma ?? 0; // roll: -90..90
      const beta = e.beta ?? 0; // pitch: -180..180

      // Steering: roll maps to the left stick X axis.
      const x = Math.max(-1, Math.min(1, gamma / 40));
      sendInput({ kind: 'stick', x, y: 0 });

      // Jump: a quick upward pitch (top of the phone tilting up).
      if (betaRef.current !== null) {
        const delta = beta - betaRef.current;
        const now = Date.now();
        if (delta > 18 && now - lastJumpAt.current > 600) {
          lastJumpAt.current = now;
          sendInput({ kind: 'gamepad', action: 'down', button: 'a' });
          sendInput({ kind: 'gamepad', action: 'up', button: 'a' });
        }
      }
      betaRef.current = beta;
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, [tiltEnabled, sendInput]);

  return (
    <div className="gamepad">
      <div className="gp-bumpers">
        <PadButton label="LB" button="lb" className="bumper bumper-left" sendInput={sendInput} />
        <PadButton label="RB" button="rb" className="bumper bumper-right" sendInput={sendInput} />
      </div>

      <div className="gp-middle">
        <PadButton label="Back" button="back" className="pill" sendInput={sendInput} />
        <button className={`pad-btn pill tilt ${tiltEnabled ? 'on' : ''}`} onClick={() => void enableTilt()}>
          {tiltEnabled ? 'Tilt on' : 'Tilt'}
        </button>
        <PadButton label="Start" button="start" className="pill" sendInput={sendInput} />
      </div>

      <div className="gp-dpad">
        <PadButton label="▲" button="up" className="dpad dpad-up" sendInput={sendInput} />
        <PadButton label="◀" button="left" className="dpad dpad-left" sendInput={sendInput} />
        <PadButton label="▼" button="down" className="dpad dpad-down" sendInput={sendInput} />
        <PadButton label="▶" button="right" className="dpad dpad-right" sendInput={sendInput} />
      </div>

      <div className="gp-abxy">
        <PadButton label="Y" button="y" className="face face-y" sendInput={sendInput} />
        <PadButton label="X" button="x" className="face face-x" sendInput={sendInput} />
        <PadButton label="B" button="b" className="face face-b" sendInput={sendInput} />
        <PadButton label="A" button="a" className="face face-a" sendInput={sendInput} />
      </div>
    </div>
  );
}
