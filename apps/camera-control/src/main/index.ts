import { app, BrowserWindow, globalShortcut, ipcMain, powerSaveBlocker, protocol, screen, session } from 'electron';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import type { InputEvent } from '@shared/protocol';
import { InputInjector } from './inject';

// The UI is served from a privileged app:// origin instead of file:// so that fetch()
// (WASM, hand model, speech model) and getUserMedia (camera + mic) work reliably.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
]);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.gz': 'application/gzip',
  '.task': 'application/octet-stream',
};

function registerAppProtocol(): void {
  const root = normalize(join(__dirname, '../renderer'));
  protocol.handle('app', async (request) => {
    let rel = decodeURIComponent(new URL(request.url).pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = normalize(join(root, rel));
    if (!file.startsWith(root + sep)) return new Response('Forbidden', { status: 403 });
    try {
      const data = await readFile(file);
      return new Response(data, {
        headers: { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream' },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

const injector = new InputInjector();
let mainWin: BrowserWindow | null = null;
let wakeBlockerId: number | null = null;

let virtualBounds = { minX: 0, minY: 0, width: 1920, height: 1080 };

function updateVirtualBounds(): void {
  const displays = screen.getAllDisplays();
  if (displays.length === 0) return;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const d of displays) {
    const sf = d.scaleFactor || 1;
    const x = Math.round(d.bounds.x * sf);
    const y = Math.round(d.bounds.y * sf);
    const w = Math.round(d.bounds.width * sf);
    const h = Math.round(d.bounds.height * sf);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  }
  virtualBounds = {
    minX,
    minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 460,
    height: 760,
    minWidth: 280,
    minHeight: 240,
    title: 'Camera Control',
    backgroundColor: '#0a0e14',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Keep hand tracking running smoothly even when minimized or behind other apps.
      backgroundThrottling: false,
    },
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadURL(`app://local/index.html${process.env.CAMERA_DEBUG ? '?debug' : ''}`);
  }
  if (process.env.CAMERA_DEBUG) {
    win.webContents.on('console-message', (_e, _level, message) => console.log('[renderer]', message));
  }
  return win;
}

app.whenReady().then(() => {
  registerAppProtocol();
  // Allow webcam + microphone for our own renderer only.
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media');
  });

  updateVirtualBounds();
  screen.on('display-added', updateVirtualBounds);
  screen.on('display-removed', updateVirtualBounds);
  screen.on('display-metrics-changed', updateVirtualBounds);

  const injectScript = app.isPackaged
    ? join(process.resourcesPath, 'inject.ps1')
    : join(app.getAppPath(), '..', 'agent', 'resources', 'inject.ps1');
  injector.start(injectScript);

  ipcMain.on('input:inject', (_event, evt: InputEvent) => {
    if (evt.kind === 'mouse' && evt.action === 'move') {
      if (typeof evt.dx === 'number' || typeof evt.dy === 'number') {
        injector.send(evt as unknown as Record<string, unknown>);
      } else if (typeof evt.x === 'number' && typeof evt.y === 'number') {
        const x = Math.round(virtualBounds.minX + evt.x * virtualBounds.width);
        const y = Math.round(virtualBounds.minY + evt.y * virtualBounds.height);
        injector.send({ ...evt, x, y });
      }
    } else {
      injector.send(evt as unknown as Record<string, unknown>);
    }
  });

  ipcMain.on('window:always-on-top', (_event, on: boolean) => {
    mainWin?.setAlwaysOnTop(Boolean(on), 'floating');
  });

  ipcMain.on('window:mini', (_event, mini: boolean) => {
    if (!mainWin) return;
    if (mini) {
      mainWin.setSize(300, 275);
      mainWin.setAlwaysOnTop(true, 'floating');
    } else {
      mainWin.setSize(460, 760);
    }
  });

  ipcMain.on('power:keep-awake', (_event, active: boolean) => {
    if (active) {
      if (wakeBlockerId === null) wakeBlockerId = powerSaveBlocker.start('prevent-display-sleep');
    } else if (wakeBlockerId !== null) {
      powerSaveBlocker.stop(wakeBlockerId);
      wakeBlockerId = null;
    }
  });

  mainWin = createWindow();

  // Global hotkey to pause/resume hand control from anywhere on Windows.
  globalShortcut.register('CommandOrControl+Shift+H', () => {
    mainWin?.webContents.send('hotkey:toggle-pause');
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (wakeBlockerId !== null) powerSaveBlocker.stop(wakeBlockerId);
  injector.stop();
});

app.on('window-all-closed', () => {
  app.quit();
});
