import type { InputEvent } from '@shared/protocol';

type Send = (e: InputEvent) => void;

/** Windows virtual-key codes used by gesture actions. */
const VK = {
  BACK: 8,
  TAB: 9,
  ENTER: 13,
  SHIFT: 16,
  CTRL: 17,
  ALT: 18,
  ESC: 27,
  LEFT: 37,
  UP: 38,
  RIGHT: 39,
  DOWN: 40,
  A: 65,
  C: 67,
  D: 68,
  S: 83,
  T: 84,
  V: 86,
  W: 87,
  X: 88,
  Y: 89,
  Z: 90,
  F5: 116,
  WIN: 91,
  F4: 115,
  F11: 122,
  VOL_MUTE: 173,
  VOL_DOWN: 174,
  VOL_UP: 175,
  MEDIA_NEXT: 176,
  MEDIA_PREV: 177,
  MEDIA_PLAY: 179,
  PLUS: 187,
  MINUS: 189,
} as const;

/** Press a chord: key-downs in order, key-ups in reverse. */
function chord(send: Send, ...codes: number[]): void {
  for (const c of codes) send({ kind: 'key', action: 'down', key: String(c), keyCode: c });
  for (const c of [...codes].reverse()) send({ kind: 'key', action: 'up', key: String(c), keyCode: c });
}

function click(send: Send, button = 0): void {
  send({ kind: 'mouse', action: 'down', button });
  send({ kind: 'mouse', action: 'up', button });
}

export interface ActionDef {
  label: string;
  run: (send: Send) => void;
  /** Can fire repeatedly while the gesture continues (e.g. zoom steps). */
  repeatable?: boolean;
  /** Shown with a warning in settings. */
  danger?: string;
}

export const ACTIONS = {
  none: { label: 'Do nothing', run: () => {} },
  maximize: { label: 'Maximize window (Win+↑)', run: (s) => chord(s, VK.WIN, VK.UP) },
  minimize: { label: 'Minimize window (Win+↓)', run: (s) => chord(s, VK.WIN, VK.DOWN) },
  closeWindow: {
    label: 'Close window (Alt+F4)',
    run: (s) => chord(s, VK.ALT, VK.F4),
    danger: 'With nothing focused, Alt+F4 opens the Windows shut-down dialog.',
  },
  closeTab: { label: 'Close tab (Ctrl+W)', run: (s) => chord(s, VK.CTRL, VK.W) },
  zoomIn: { label: 'Zoom in (Ctrl +)', run: (s) => chord(s, VK.CTRL, VK.PLUS), repeatable: true },
  zoomOut: { label: 'Zoom out (Ctrl −)', run: (s) => chord(s, VK.CTRL, VK.MINUS), repeatable: true },
  fullscreen: { label: 'Toggle fullscreen (F11)', run: (s) => chord(s, VK.F11) },
  showDesktop: { label: 'Show desktop (Win+D)', run: (s) => chord(s, VK.WIN, VK.D) },
  taskView: { label: 'Task view (Win+Tab)', run: (s) => chord(s, VK.WIN, VK.TAB) },
  switchApp: { label: 'Switch app (Alt+Tab)', run: (s) => chord(s, VK.ALT, VK.TAB) },
  back: { label: 'Back (Alt+←)', run: (s) => chord(s, VK.ALT, VK.LEFT) },
  forward: { label: 'Forward (Alt+→)', run: (s) => chord(s, VK.ALT, VK.RIGHT) },
  prevDesktop: { label: 'Previous desktop (Ctrl+Win+←)', run: (s) => chord(s, VK.CTRL, VK.WIN, VK.LEFT) },
  nextDesktop: { label: 'Next desktop (Ctrl+Win+→)', run: (s) => chord(s, VK.CTRL, VK.WIN, VK.RIGHT) },
  playPause: { label: 'Play / pause media', run: (s) => chord(s, VK.MEDIA_PLAY) },
  nextTrack: { label: 'Next track', run: (s) => chord(s, VK.MEDIA_NEXT) },
  prevTrack: { label: 'Previous track', run: (s) => chord(s, VK.MEDIA_PREV) },
  volumeUp: { label: 'Volume up', run: (s) => chord(s, VK.VOL_UP), repeatable: true },
  volumeDown: { label: 'Volume down', run: (s) => chord(s, VK.VOL_DOWN), repeatable: true },
  mute: { label: 'Mute / unmute', run: (s) => chord(s, VK.VOL_MUTE) },
  enter: { label: 'Enter', run: (s) => chord(s, VK.ENTER) },
  backspace: { label: 'Backspace', run: (s) => chord(s, VK.BACK) },
  tab: { label: 'Tab', run: (s) => chord(s, VK.TAB) },
  copy: { label: 'Copy (Ctrl+C)', run: (s) => chord(s, VK.CTRL, VK.C) },
  paste: { label: 'Paste (Ctrl+V)', run: (s) => chord(s, VK.CTRL, VK.V) },
  cut: { label: 'Cut (Ctrl+X)', run: (s) => chord(s, VK.CTRL, VK.X) },
  undo: { label: 'Undo (Ctrl+Z)', run: (s) => chord(s, VK.CTRL, VK.Z) },
  redo: { label: 'Redo (Ctrl+Y)', run: (s) => chord(s, VK.CTRL, VK.Y) },
  selectAll: { label: 'Select all (Ctrl+A)', run: (s) => chord(s, VK.CTRL, VK.A) },
  save: { label: 'Save (Ctrl+S)', run: (s) => chord(s, VK.CTRL, VK.S) },
  refresh: { label: 'Refresh (F5)', run: (s) => chord(s, VK.F5) },
  newTab: { label: 'New tab (Ctrl+T)', run: (s) => chord(s, VK.CTRL, VK.T) },
  nextTab: { label: 'Next tab (Ctrl+Tab)', run: (s) => chord(s, VK.CTRL, VK.TAB) },
  screenshot: { label: 'Screenshot (Win+Shift+S)', run: (s) => chord(s, VK.WIN, VK.SHIFT, VK.S) },
  startMenu: { label: 'Start menu (Win)', run: (s) => chord(s, VK.WIN) },
  scrollUp: {
    label: 'Scroll up',
    run: (s) => s({ kind: 'mouse', action: 'scroll', dy: 6 }),
    repeatable: true,
  },
  scrollDown: {
    label: 'Scroll down',
    run: (s) => s({ kind: 'mouse', action: 'scroll', dy: -6 }),
    repeatable: true,
  },
  escape: { label: 'Escape', run: (s) => chord(s, VK.ESC) },
  leftClick: { label: 'Left click', run: (s) => click(s, 0) },
  doubleClick: { label: 'Double click', run: (s) => { click(s, 0); click(s, 0); } },
  rightClick: { label: 'Right click', run: (s) => click(s, 2) },
} satisfies Record<string, ActionDef>;

export type ActionId = keyof typeof ACTIONS;

export function runAction(id: ActionId, send: Send): void {
  (ACTIONS[id] as ActionDef).run(send);
}

export function actionLabel(id: ActionId): string {
  return ACTIONS[id].label;
}

export function isRepeatable(id: ActionId): boolean {
  return Boolean((ACTIONS[id] as ActionDef).repeatable);
}
