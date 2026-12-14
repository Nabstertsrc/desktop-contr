import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('agent', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  getDisplays: () => ipcRenderer.invoke('capture:get-displays'),
  inject: (evt: unknown) => ipcRenderer.send('input:inject', evt),
  minimize: () => ipcRenderer.send('window:minimize'),
  keepAwake: (on: boolean) => ipcRenderer.send('power:keep-awake', on),
  onFocusChanged: (cb: (editing: boolean) => void) => {
    ipcRenderer.on('focus:changed', (_event, editing: boolean) => cb(editing));
  },
  onGameChanged: (cb: (active: boolean) => void) => {
    ipcRenderer.on('game:changed', (_event, active: boolean) => cb(active));
  },
});
