import { useRef, useState } from 'react';
import type { InputEvent } from '@shared/protocol';

type KeyDef =
  | { kind: 'char'; label: string; char: string; vk: number; shift?: boolean }
  | { kind: 'action'; label: string; action: 'shift' | 'backspace' | 'space' | 'enter' | 'layer' };

const char = (label: string, vk: number, shift = false): KeyDef => ({
  kind: 'char',
  label,
  char: label,
  vk,
  shift,
});

const DIGIT_KEYS: KeyDef[] = '1234567890'
  .split('')
  .map((d) => char(d, 0x30 + (d.charCodeAt(0) - 0x30)));

const LETTER_KEYS = (letters: string): KeyDef[] =>
  letters.split('').map((c) => char(c, c.toUpperCase().charCodeAt(0)));

const LETTERS_LAYER: KeyDef[][] = [
  DIGIT_KEYS,
  LETTER_KEYS('qwertyuiop'),
  LETTER_KEYS('asdfghjkl'),
  [
    { kind: 'action', label: '⇧', action: 'shift' },
    ...LETTER_KEYS('zxcvbnm'),
    { kind: 'action', label: '⌫', action: 'backspace' },
  ],
  [
    { kind: 'action', label: '123', action: 'layer' },
    char(',', 0xbc),
    { kind: 'action', label: 'space', action: 'space' },
    char('.', 0xbe),
    { kind: 'action', label: '⏎', action: 'enter' },
  ],
];

const SYMBOLS_LAYER: KeyDef[][] = [
  [
    char('-', 0xbd),
    char('/', 0xbf),
    char(':', 0xba, true),
    char(';', 0xba),
    char('(', 0x39, true),
    char(')', 0x30, true),
    char('$', 0x34, true),
    char('&', 0x37, true),
    char('@', 0x32, true),
    char('"', 0xde, true),
  ],
  [
    char('=', 0xbb),
    char('+', 0xbb, true),
    char('[', 0xdb),
    char(']', 0xdd),
    char('{', 0xdb, true),
    char('}', 0xdd, true),
    char('#', 0x33, true),
    char('%', 0x35, true),
    char('^', 0x36, true),
    char('*', 0x38, true),
  ],
  [
    char('!', 0x31, true),
    char('?', 0xbf, true),
    char("'", 0xde),
    char('_', 0xbd, true),
    char('<', 0xbc, true),
    char('>', 0xbe, true),
    char('|', 0xdc, true),
    char('~', 0xc0, true),
    char('\\', 0xdc),
    { kind: 'action', label: '⌫', action: 'backspace' },
  ],
  [
    { kind: 'action', label: 'ABC', action: 'layer' },
    char(',', 0xbc),
    { kind: 'action', label: 'space', action: 'space' },
    char('.', 0xbe),
    { kind: 'action', label: '⏎', action: 'enter' },
  ],
];

export default function Keyboard({ sendInput }: { sendInput: (e: InputEvent) => void }) {
  const [layer, setLayer] = useState<'letters' | 'symbols'>('letters');
  const [shiftActive, setShiftActive] = useState(false);
  const [capsActive, setCapsActive] = useState(false);
  const lastShiftTap = useRef(0);

  const rows = layer === 'letters' ? LETTERS_LAYER : SYMBOLS_LAYER;

  const tapKey = (vk: number, withShift: boolean) => {
    if (withShift) sendInput({ kind: 'key', action: 'down', key: 'Shift', keyCode: 16 });
    sendInput({ kind: 'key', action: 'down', key: '', keyCode: vk });
    sendInput({ kind: 'key', action: 'up', key: '', keyCode: vk });
    if (withShift) sendInput({ kind: 'key', action: 'up', key: 'Shift', keyCode: 16 });
  };

  const press = (key: KeyDef) => {
    if (key.kind === 'action') {
      switch (key.action) {
        case 'shift': {
          const now = Date.now();
          if (now - lastShiftTap.current < 400) {
            setCapsActive((c) => !c);
            setShiftActive(false);
            lastShiftTap.current = 0;
          } else {
            setShiftActive((s) => !s);
            lastShiftTap.current = now;
          }
          break;
        }
        case 'backspace':
          tapKey(8, false);
          break;
        case 'space':
          tapKey(32, false);
          break;
        case 'enter':
          tapKey(13, false);
          break;
        case 'layer':
          setLayer((l) => (l === 'letters' ? 'symbols' : 'letters'));
          setShiftActive(false);
          break;
      }
      return;
    }

    const isLetter = /^[a-zA-Z]$/.test(key.char);
    const needShift = key.shift ? true : isLetter && (shiftActive || capsActive);
    tapKey(key.vk, needShift);
    if (shiftActive) setShiftActive(false);
  };

  const label = (key: KeyDef): string => {
    if (key.kind === 'action') return key.label;
    const isLetter = /^[a-zA-Z]$/.test(key.char);
    if (isLetter && layer === 'letters' && (shiftActive || capsActive)) {
      return key.label.toUpperCase();
    }
    return key.label;
  };

  const className = (key: KeyDef): string => {
    let cls = 'kb-key';
    if (key.kind === 'action') {
      cls += ' kb-action';
      if (key.action === 'space') cls += ' kb-space';
      if (key.action === 'shift' && (shiftActive || capsActive)) cls += ' kb-active';
      if (key.action === 'layer') cls += ' kb-layer';
    }
    return cls;
  };

  return (
    <div className="keyboard">
      {rows.map((row, ri) => (
        <div className="kb-row" key={ri}>
          {row.map((key, ki) => (
            <button
              key={ki}
              className={className(key)}
              onPointerDown={(e) => {
                e.preventDefault();
                press(key);
              }}
            >
              {label(key)}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
