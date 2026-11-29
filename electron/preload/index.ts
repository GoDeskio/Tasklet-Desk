import { contextBridge, ipcRenderer } from 'electron';

const desktopApi = {
  connectTasklet: () => ipcRenderer.invoke('tasklet:connect'),
  disconnectTasklet: () => ipcRenderer.invoke('tasklet:disconnect'),
  listTaskletTools: () => ipcRenderer.invoke('tasklet:list-tools'),
  callTaskletTool: (name: string, args: Record<string, unknown>) => ipcRenderer.invoke('tasklet:call-tool', name, args),
  openTaskletDashboard: () => ipcRenderer.invoke('tasklet:open-dashboard'),
  getAppInfo: () => ipcRenderer.invoke('app:version'),
  getLocalSettings: () => ipcRenderer.invoke('local:get-settings'),
  chooseFolder: () => ipcRenderer.invoke('local:choose-folder'),
  removeFolder: (folder: string) => ipcRenderer.invoke('local:remove-folder', folder),
  listFolder: (path: string) => ipcRenderer.invoke('local:list-folder', path),
  addNetworkGrant: (host: string, port: number) => ipcRenderer.invoke('local:add-network', host, port),
  removeNetworkGrant: (host: string, port: number) => ipcRenderer.invoke('local:remove-network', host, port),
  testNetwork: (host: string, port: number) => ipcRenderer.invoke('local:test-network', host, port),
  setScreenCaptureEnabled: (enabled: boolean) => ipcRenderer.invoke('local:set-screen', enabled),
  getScreenSources: () => ipcRenderer.invoke('local:get-screens'),
  captureScreen: (id: string) => ipcRenderer.invoke('local:capture-screen', id),
  getAuditLog: () => ipcRenderer.invoke('local:audit'),
};

contextBridge.exposeInMainWorld('taskletDesktop', desktopApi);
