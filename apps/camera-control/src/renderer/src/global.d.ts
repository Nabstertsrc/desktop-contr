import type { InputEvent } from '@shared/protocol';

declare global {
  interface Window {
    camControl: {
      inject: (evt: InputEvent) => void;
      setAlwaysOnTop: (on: boolean) => void;
      setMini: (mini: boolean) => void;
      keepAwake: (active: boolean) => void;
      onTogglePause: (cb: () => void) => () => void;
    };
  }
}

export {};
