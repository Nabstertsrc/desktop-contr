import { Capacitor } from '@capacitor/core';

/**
 * Signaling-server URL. Resolution order:
 *   1. a URL saved by the user on the connect screen,
 *   2. VITE_SIGNALING_URL baked in at build time,
 *   3. same origin `/ws` when served over HTTPS (e.g. Cloudflare Worker deploy),
 *   4. ws://localhost:8787 during local `vite dev`,
 *   5. the default public signaling server (matches the Windows host agent).
 */
const KEY = 'desktop-contr.signaling-url';
const FALLBACK_PUBLIC_URL = 'wss://desktop-contr-signaling.onrender.com';

function builtInDefault(): string {
  const env = import.meta.env.VITE_SIGNALING_URL as string | undefined;
  if (env) return env;
  if (!Capacitor.isNativePlatform()) {
    const { protocol, hostname, host } = window.location;
    if (protocol === 'https:' && hostname !== 'localhost') return `wss://${host}/ws`;
    if (import.meta.env.DEV) return 'ws://localhost:8787';
  }
  return FALLBACK_PUBLIC_URL;
}

export const DEFAULT_SIGNALING_URL = builtInDefault();

export function getSignalingUrl(): string {
  try {
    const saved = localStorage.getItem(KEY);
    // Ignore stale localhost URLs on a native phone build.
    if (saved && Capacitor.isNativePlatform() && /^wss?:\/\/localhost\b/i.test(saved)) {
      localStorage.removeItem(KEY);
      return DEFAULT_SIGNALING_URL;
    }
    return saved || DEFAULT_SIGNALING_URL;
  } catch {
    return DEFAULT_SIGNALING_URL;
  }
}

/** Normalises and saves a custom URL; pass an empty string to reset. */
export function setSignalingUrl(url: string): string {
  let u = url.trim();
  if (u && !/^wss?:\/\//i.test(u)) {
    u = u.replace(/^https?:\/\//i, '');
    u = `wss://${u}`;
  }
  try {
    if (u && u !== DEFAULT_SIGNALING_URL) localStorage.setItem(KEY, u);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
  return getSignalingUrl();
}

/** HTTP(S) origin of the signaling server (for /wake, /health). */
export function signalingHttpBase(): string {
  return getSignalingUrl()
    .replace(/^ws:/, 'http:')
    .replace(/^wss:/, 'https:')
    .replace(/\/ws\/?$/, '');
}
