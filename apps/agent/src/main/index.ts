import { app, BrowserWindow, ipcMain, desktopCapturer, screen, powerSaveBlocker, session } from 'electron';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { InputInjector } from './inject';
import { GamepadInjector } from './gamepad';
import type { DisplayInfo, InputEvent } from '@shared/protocol';

export interface CapturableDisplay extends DisplayInfo {
  id: string;
}

const injector = new InputInjector();
const gamepad = new GamepadInjector();
const virtualBounds = { minX: 0, minY: 0, width: 1920, height: 1080 };
let wakeLockId: number | null = null;
let mainWindow: BrowserWindow | null = null;
let focusProc: ReturnType<typeof spawn> | null = null;
let fullscreenProc: ReturnType<typeof spawn> | null = null;

function computeVirtualBounds(displays: DisplayInfo[]): void {
  if (displays.length === 0) return;
  virtualBounds.minX = Math.min(...displays.map((d) => d.x));
  virtualBounds.minY = Math.min(...displays.map((d) => d.y));
  const maxX = Math.max(...displays.map((d) => d.x + d.width));
  const maxY = Math.max(...displays.map((d) => d.y + d.height));
  virtualBounds.width = Math.max(1, maxX - virtualBounds.minX);
  virtualBounds.height = Math.max(1, maxY - virtualBounds.minY);
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 380,
    height: 720,
    minWidth: 320,
    minHeight: 480,
    title: 'Desktop Control',
    backgroundColor: '#0b0f14',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow = win;

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

function startFocusDetector(): void {
  const script = app.isPackaged
    ? join(process.resourcesPath, 'focus-detect.ps1')
    : join(app.getAppPath(), 'resources', 'focus-detect.ps1');
  try {
    focusProc = spawn(
      'powershell.exe',
      ['-NoProfile', '-STA', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    let buf = '';
    focusProc.stdout?.on('data', (d: Buffer) => {
      buf += d.toString();
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line.startsWith('FOCUS:')) {
          const editing = line === 'FOCUS:edit';
          mainWindow?.webContents.send('focus:changed', editing);
        }
      }
    });
    focusProc.on('exit', () => {
      focusProc = null;
    });
  } catch {
    /* focus detection unavailable */
  }
}

function startFullscreenDetector(): void {
  const script = app.isPackaged
    ? join(process.resourcesPath, 'fullscreen-detect.ps1')
    : join(app.getAppPath(), 'resources', 'fullscreen-detect.ps1');
  try {
    fullscreenProc = spawn(
      'powershell.exe',
      ['-NoProfile', '-STA', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    let buf = '';
    fullscreenProc.stdout?.on('data', (d: Buffer) => {
      buf += d.toString();
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line.startsWith('FULLSCREEN:')) {
          const active = line === 'FULLSCREEN:yes';
          mainWindow?.webContents.send('game:changed', active);
        }
      }
    });
    fullscreenProc.on('exit', () => {
      fullscreenProc = null;
    });
  } catch {
    /* fullscreen detection unavailable */
  }
}

app.whenReady().then(() => {
  // Grant media/screen-capture permissions so the renderer's getUserMedia
  // (desktop capture) isn't silently denied/hung in a packaged app.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = ['media', 'display-capture', 'desktopCapture', 'audioCapture', 'videoCapture'];
    callback(allowed.includes(permission));
  });
  session.defaultSession.setPermissionCheckHandler(() => true);

  // In dev, inject.ps1 lives in apps/agent/resources/. In a packaged app it is
  // copied (via electron-builder extraResources) next to the executable, outside
  // the asar archive, because PowerShell can't read a file inside an asar.
  const injectScript = app.isPackaged
    ? join(process.resourcesPath, 'inject.ps1')
    : join(app.getAppPath(), 'resources', 'inject.ps1');
  injector.start(injectScript);

  const vigemScript = app.isPackaged
    ? join(process.resourcesPath, 'vigem.ps1')
    : join(app.getAppPath(), 'resources', 'vigem.ps1');
  const vigemDllDir = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources');
  gamepad.start(vigemScript, vigemDllDir);

  ipcMain.handle('config:get', () => ({
    signalingUrl: process.env.SIGNALING_URL ?? 'wss://desktop-contr-signaling.onrender.com',
    turn: {
      urls: process.env.TURN_URLS,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    },
  }));

  ipcMain.handle('capture:get-displays', async (): Promise<CapturableDisplay[]> => {
    console.log('[capture] listing screen sources…');
    const sources = await Promise.race([
      desktopCapturer.getSources({ types: ['screen'] }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timed out listing screens')), 10000)),
    ]);
    console.log(`[capture] got ${sources.length} screen source(s)`);
    const displays: CapturableDisplay[] = screen
      .getAllDisplays()
      .map((d) => {
        const source = sources.find((s) => s.display_id === String(d.id));
        return {
          id: source?.id ?? '',
          x: d.bounds.x,
          y: d.bounds.y,
          width: d.bounds.width,
          height: d.bounds.height,
        };
      })
      .filter((d) => d.id !== '')
      .sort((a, b) => a.x - b.x);

    // Fallback: if display_id matching failed, use sources in their own order.
    if (displays.length === 0 && sources.length > 0) {
      console.warn('[capture] display_id matching failed; using raw sources');
      displays.push(
        ...sources.map((s) => ({
          id: s.id,
          x: 0,
          y: 0,
          width: s.thumbnail.getSize().width,
          height: s.thumbnail.getSize().height,
        })),
      );
    }

    computeVirtualBounds(displays);
    return displays;
  });

  ipcMain.on('input:inject', (_event, evt: InputEvent) => {
    // Route gamepad events to the ViGEm virtual controller, everything else
    // to the mouse/keyboard injector.
    if (evt.kind === 'gamepad' || evt.kind === 'stick' || evt.kind === 'trigger' || evt.kind === 'reset') {
      gamepad.send(evt);
      return;
    }
    if (evt.kind === 'mouse' && evt.action === 'move') {
      if (typeof evt.dx === 'number' || typeof evt.dy === 'number') {
        // Relative move — pass pixel deltas straight through.
        injector.send(evt);
      } else if (typeof evt.x === 'number' && typeof evt.y === 'number') {
        const x = Math.round(virtualBounds.minX + evt.x * virtualBounds.width);
        const y = Math.round(virtualBounds.minY + evt.y * virtualBounds.height);
        injector.send({ ...evt, x, y });
      }
    } else {
      injector.send(evt);
    }
  });

  ipcMain.on('window:minimize', () => {
    BrowserWindow.getFocusedWindow()?.minimize();
  });

  ipcMain.on('power:keep-awake', (_event, on: boolean) => {
    if (on) {
      if (wakeLockId === null || !powerSaveBlocker.isStarted(wakeLockId)) {
        wakeLockId = powerSaveBlocker.start('prevent-display-sleep');
      }
    } else if (wakeLockId !== null) {
      if (powerSaveBlocker.isStarted(wakeLockId)) powerSaveBlocker.stop(wakeLockId);
      wakeLockId = null;
    }
  });

  createWindow();
  startFocusDetector();
  startFullscreenDetector();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  injector.stop();
  gamepad.stop();
  focusProc?.kill();
  fullscreenProc?.kill();
  if (process.platform !== 'darwin') app.quit();
});
