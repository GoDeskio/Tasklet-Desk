import { contextBridge, ipcRenderer } from 'electron';

const desktopApi = {
  connectTasklet: () => ipcRenderer.invoke('tasklet:connect'),
  disconnectTasklet: () => ipcRenderer.invoke('tasklet:disconnect'),
  listTaskletTools: () => ipcRenderer.invoke('tasklet:list-tools'),
  callTaskletTool: (name: string, args: Record<string, unknown>) => ipcRenderer.invoke('tasklet:call-tool', name, args),
  openTaskletDashboard: () => ipcRenderer.invoke('tasklet:open-dashboard'),
  getAppInfo: () => ipcRenderer.invoke('app:version'),
  listWorkspaces: () => ipcRenderer.invoke('workspace:list'),
  createWorkspace: (name: string) => ipcRenderer.invoke('workspace:create', name),
  renameWorkspace: (id: string, name: string) => ipcRenderer.invoke('workspace:rename', id, name),
  activateWorkspace: (id: string) => ipcRenderer.invoke('workspace:activate', id),
  removeWorkspace: (id: string) => ipcRenderer.invoke('workspace:remove', id),
  getUpdateState: () => ipcRenderer.invoke('app:update-state'),
  checkForUpdates: () => ipcRenderer.invoke('app:check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('app:download-update'),
  installUpdate: () => ipcRenderer.invoke('app:install-update'),
  onUpdateState: (callback: (state: DesktopUpdateState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: DesktopUpdateState) => callback(state);
    ipcRenderer.on('app:update-state', listener);
    return () => ipcRenderer.removeListener('app:update-state', listener);
  },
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
