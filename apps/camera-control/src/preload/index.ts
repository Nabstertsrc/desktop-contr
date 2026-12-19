import { contextBridge, ipcRenderer } from 'electron';
import type { InputEvent } from '@shared/protocol';

contextBridge.exposeInMainWorld('camControl', {
  inject: (evt: InputEvent): void => ipcRenderer.send('input:inject', evt),
  setAlwaysOnTop: (on: boolean): void => ipcRenderer.send('window:always-on-top', on),
  setMini: (mini: boolean): void => ipcRenderer.send('window:mini', mini),
  keepAwake: (active: boolean): void => ipcRenderer.send('power:keep-awake', active),
  onTogglePause: (cb: () => void): (() => void) => {
    const handler = () => cb();
    ipcRenderer.on('hotkey:toggle-pause', handler);
    return () => ipcRenderer.removeListener('hotkey:toggle-pause', handler);
  },
});
