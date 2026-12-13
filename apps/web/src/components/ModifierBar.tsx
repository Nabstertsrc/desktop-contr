import { useState } from 'react';
import type { InputEvent } from '@shared/protocol';
import { charToKey } from '../lib/keymap';

interface KeyDef {
  label: string;
  keyCode: number;
}

// keyCode values here match Windows virtual-key codes for these keys.
const KEYS: KeyDef[] = [
  { label: 'Ctrl', keyCode: 17 },
  { label: 'Alt', keyCode: 18 },
  { label: 'Shift', keyCode: 16 },
  { label: 'Win', keyCode: 91 },
  { label: 'Esc', keyCode: 27 },
  { label: 'Tab', keyCode: 9 },
  { label: '←', keyCode: 37 },
  { label: '↑', keyCode: 38 },
  { label: '↓', keyCode: 40 },
  { label: '→', keyCode: 39 },
  { label: '⌫', keyCode: 8 },
  { label: '↵', keyCode: 13 },
];

export default function ModifierBar({ sendInput }: { sendInput: (e: InputEvent) => void }) {
  const [text, setText] = useState('');

  const sendKey = (k: KeyDef, action: 'down' | 'up') => {
    sendInput({ kind: 'key', action, key: k.label, keyCode: k.keyCode });
  };

  const typeKey = (vk: number, shift: boolean, key: string) => {
    if (shift) sendInput({ kind: 'key', action: 'down', key: 'Shift', keyCode: 16 });
    sendInput({ kind: 'key', action: 'down', key, keyCode: vk });
    sendInput({ kind: 'key', action: 'up', key, keyCode: vk });
    if (shift) sendInput({ kind: 'key', action: 'up', key: 'Shift', keyCode: 16 });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      typeKey(8, false, 'Backspace');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      typeKey(13, false, 'Enter');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      typeKey(9, false, 'Tab');
    } else if (e.key.length === 1) {
      const ck = charToKey(e.key);
      if (ck) {
        e.preventDefault();
        typeKey(ck.vk, ck.shift, e.key);
      }
    }
  };

  const submitText = () => {
    if (text.length === 0) return;
    sendInput({ kind: 'text', value: text });
    setText('');
  };

  return (
    <div className="controls">
      <div className="type-row">
        <input
          value={text}
          placeholder="Type live… (paste for long text)"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            e.preventDefault();
            const t = e.clipboardData.getData('text');
            if (t) {
              sendInput({ kind: 'text', value: t });
            }
          }}
        />
        <button onClick={submitText}>Send</button>
      </div>
      <div className="modifier-bar">
        {KEYS.map((k) => (
          <button
            key={k.keyCode}
            onPointerDown={(e) => {
              e.preventDefault();
              sendKey(k, 'down');
            }}
            onPointerUp={() => sendKey(k, 'up')}
            onPointerCancel={() => sendKey(k, 'up')}
            onContextMenu={(e) => e.preventDefault()}
          >
            {k.label}
          </button>
        ))}
        <button
          className="right-click"
          onPointerDown={(e) => {
            e.preventDefault();
            sendInput({ kind: 'mouse', action: 'down', button: 2 });
          }}
          onPointerUp={() => sendInput({ kind: 'mouse', action: 'up', button: 2 })}
          onPointerCancel={() => sendInput({ kind: 'mouse', action: 'up', button: 2 })}
          onContextMenu={(e) => e.preventDefault()}
        >
          R-Click
        </button>
      </div>
    </div>
  );
}
