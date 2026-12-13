/** Map a single character to a Windows virtual-key code + shift state. */

export interface CharKey {
  vk: number;
  shift: boolean;
}

const UNSHIFTED: Record<string, number> = {
  ' ': 0x20,
  '-': 0xbd,
  '=': 0xbb,
  '[': 0xdb,
  ']': 0xdd,
  '\\': 0xdc,
  ';': 0xba,
  "'": 0xde,
  ',': 0xbc,
  '.': 0xbe,
  '/': 0xbf,
  '`': 0xc0,
};

const SHIFTED: Record<string, number> = {
  '!': 0x31,
  '@': 0x32,
  '#': 0x33,
  '$': 0x34,
  '%': 0x35,
  '^': 0x36,
  '&': 0x37,
  '*': 0x38,
  '(': 0x39,
  ')': 0x30,
  '_': 0xbd,
  '+': 0xbb,
  '{': 0xdb,
  '}': 0xdd,
  '|': 0xdc,
  ':': 0xba,
  '"': 0xde,
  '<': 0xbc,
  '>': 0xbe,
  '?': 0xbf,
  '~': 0xc0,
};

/** Returns the VK + shift for an ASCII character, or null if unmappable. */
export function charToKey(ch: string): CharKey | null {
  if (ch.length !== 1) return null;
  const c = ch.charCodeAt(0);
  if (c >= 0x30 && c <= 0x39) return { vk: c, shift: false }; // 0-9
  if (c >= 0x61 && c <= 0x7a) return { vk: c - 0x20, shift: false }; // a-z
  if (c >= 0x41 && c <= 0x5a) return { vk: c, shift: true }; // A-Z
  if (ch in UNSHIFTED) return { vk: UNSHIFTED[ch], shift: false };
  if (ch in SHIFTED) return { vk: SHIFTED[ch], shift: true };
  return null;
}
