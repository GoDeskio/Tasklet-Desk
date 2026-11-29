import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import { autoUpdater } from 'electron-updater';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  addNetworkGrant,
  captureScreen,
  chooseFolder,
  getAuditLog,
  getLocalSettings,
  getScreenSources,
  initLocalAccess,
  listGrantedFolder,
  removeFolderGrant,
  removeNetworkGrant,
  setScreenCaptureEnabled,
  testNetworkTarget,
} from './local-access';
import { callTaskletTool, closeTaskletConnection, connectTasklet, disconnectTasklet, listTaskletTools } from './tasklet-client';
import { createWorkspace, getActiveWorkspaceId, initializeWorkspaceStore, listWorkspaces, removeWorkspace, renameWorkspace, secureStorageMode, setActiveWorkspace } from './secure-store';

const here = fileURLToPath(new URL('.', import.meta.url));
const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
const DEV_ORIGIN = process.env.ELECTRON_RENDERER_URL ? new URL(process.env.ELECTRON_RENDERER_URL).origin : '';
const rendererPath = join(here, '../renderer/index.html');
const rendererUrl = pathToFileURL(rendererPath).href;
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
const dashboardWindows = new Map<string, BrowserWindow>();
let switchingWindows = false;
type UpdateState = { status: 'checking' | 'available' | 'downloading' | 'downloaded' | 'current' | 'error' | 'manual' | 'disabled'; version?: string; percent?: number; message: string };
let updateState: UpdateState = { status: 'checking', message: 'Checking for updates…' };
const latestReleaseUrl = 'https://github.com/GoDeskio/Tasklet-Desk/releases/latest';
const DASHBOARD_HOSTS = new Set([
  'tasklet.ai', 'www.tasklet.ai', 'app.tasklet.ai', 'accounts.google.com',
  'github.com', 'login.microsoftonline.com', 'login.live.com', 'appleid.apple.com',
]);

function isTrustedDashboardUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && DASHBOARD_HOSTS.has(url.hostname.toLowerCase());
  } catch { return false; }
}

function setUpdateState(next: UpdateState) {
  updateState = next;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:update-state', updateState);
}

function configureUpdates() {
  if (!app.isPackaged) { setUpdateState({ status: 'disabled', message: 'Updates are checked in packaged builds.' }); return; }
  if (process.platform === 'darwin') {
    setUpdateState({ status: 'manual', message: 'Download the latest macOS installer. Automatic installation requires code signing and notarization.' });
    return;
  }
  if (process.platform === 'linux' && !process.env.APPIMAGE) {
    setUpdateState({ status: 'manual', message: 'For .deb installs, update through your package manager. AppImage installs can update automatically.' });
    return;
  }
  // Keep updates explicitly user-initiated: downloading and installing can
  // consume metered data or interrupt an active session.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('checking-for-update', () => setUpdateState({ status: 'checking', message: 'Checking for updates…' }));
  autoUpdater.on('update-available', (info) => setUpdateState({ status: 'available', version: info.version, message: `Version ${info.version} is ready to download.` }));
  autoUpdater.on('update-not-available', () => setUpdateState({ status: 'current', message: 'You’re up to date.' }));
  autoUpdater.on('download-progress', (progress) => setUpdateState({ status: 'downloading', percent: Math.round(progress.percent), message: `Downloading update · ${Math.round(progress.percent)}%` }));
  autoUpdater.on('update-downloaded', (info) => setUpdateState({ status: 'downloaded', version: info.version, message: `Version ${info.version} is ready to install.` }));
  autoUpdater.on('error', (error) => setUpdateState({ status: 'error', message: error.message.slice(0, 180) || 'Could not check for updates.' }));
  void autoUpdater.checkForUpdates().catch((error: unknown) => setUpdateState({ status: 'error', message: error instanceof Error ? error.message.slice(0, 180) : 'Could not check for updates.' }));
}

function checkSender(event: Electron.IpcMainInvokeEvent) {
  const url = event.senderFrame?.url ?? '';
  const isMainFrame = event.senderFrame === event.sender.mainFrame;
  const trusted = isDev
    ? (() => { try { return new URL(url).origin === DEV_ORIGIN; } catch { return false; } })()
    : (() => { try { return fileURLToPath(new URL(url)) === rendererPath; } catch { return false; } })();
  if (!isMainFrame || !trusted) throw new Error('This app window is not authorized to make that request.');
}

function registerHandler<T extends unknown[], R>(name: string, fn: (...args: T) => R | Promise<R>) {
  ipcMain.handle(name, (event, ...args: T) => {
    checkSender(event);
    return fn(...args);
  });
}

function createLocalWindow() {
  const iconRoot = app.isPackaged ? join(process.resourcesPath, 'assets', 'icons') : join(here, '../../assets/icons');
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 850,
    minHeight: 620,
    title: 'Tasklets by: GoDesk — Local Access',
    backgroundColor: '#f4f7f5',
    show: false,
    autoHideMenuBar: true,
    icon: join(iconRoot, 'icon.png'),
    webPreferences: {
      preload: join(here, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' && ['tasklet.ai', 'www.tasklet.ai', 'app.tasklet.ai'].includes(parsed.hostname)) void shell.openExternal(url);
    } catch { /* refuse malformed URLs */ }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isDev && url.startsWith(DEV_ORIGIN)) return;
    if (!isDev && url.startsWith('file://')) return;
    event.preventDefault();
  });
  if (isDev) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL!);
  else void mainWindow.loadFile(rendererPath);
  mainWindow.on('closed', () => { mainWindow = null; });
}

function showWindow() {
  if (!mainWindow) createLocalWindow();
  else {
    mainWindow.show();
    mainWindow.focus();
  }
}

function dashboardPartition(workspaceId: string) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(workspaceId)) throw new Error('Invalid workspace.');
  return `persist:tasklet-workspace-${workspaceId}`;
}

function openWorkspaceDashboard(workspaceId = getActiveWorkspaceId()) {
  const workspace = listWorkspaces().find((item) => item.id === workspaceId);
  if (!workspace) throw new Error('That workspace no longer exists.');
  const existing = dashboardWindows.get(workspaceId);
  if (existing && !existing.isDestroyed()) { existing.show(); existing.focus(); return existing; }
  const iconRoot = app.isPackaged ? join(process.resourcesPath, 'assets', 'icons') : join(here, '../../assets/icons');
  const partition = dashboardPartition(workspaceId);
  const dashboard = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 640,
    title: `Tasklets by: GoDesk — ${workspace.name}`,
    backgroundColor: '#ffffff',
    show: false,
    autoHideMenuBar: false,
    icon: join(iconRoot, 'icon.png'),
    webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
  });
  const secureDashboardWebContents = (contents: Electron.WebContents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (isTrustedDashboardUrl(url)) return { action: 'allow', overrideBrowserWindowOptions: { title: 'Tasklet', autoHideMenuBar: true, webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true } } };
      if (url.startsWith('https://')) void shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (!isTrustedDashboardUrl(url)) {
        event.preventDefault();
        if (url.startsWith('https://')) void shell.openExternal(url);
      }
    });
    contents.on('will-redirect', (event, url) => {
      if (!isTrustedDashboardUrl(url)) {
        event.preventDefault();
        if (url.startsWith('https://')) void shell.openExternal(url);
      }
    });
  };
  secureDashboardWebContents(dashboard.webContents);
  dashboard.webContents.on('did-create-window', (child) => secureDashboardWebContents(child.webContents));
  dashboard.once('ready-to-show', () => dashboard.show());
  dashboard.on('closed', () => {
    if (dashboardWindows.get(workspaceId) === dashboard) dashboardWindows.delete(workspaceId);
  });
  dashboardWindows.set(workspaceId, dashboard);
  void dashboard.loadURL('https://tasklet.ai/login');
  return dashboard;
}

function buildApplicationMenu() {
  const workspaces = listWorkspaces();
  const template: Electron.MenuItemConstructorOptions[] = [
    { label: 'Tasklets by: GoDesk', submenu: [
      { label: 'Open Tasklet Dashboard', click: () => { try { openWorkspaceDashboard(); } catch { /* no workspace yet */ } } },
      { label: 'Local permissions & settings', click: showWindow },
      { type: 'separator' },
      { role: 'quit' },
    ] },
    { label: 'Workspaces', submenu: [
      ...workspaces.map((workspace) => ({ label: workspace.name, type: 'radio' as const, checked: workspace.active, click: () => {
        try { setActiveWorkspace(workspace.id); refreshWorkspaceMenus(); openWorkspaceDashboard(workspace.id); } catch { /* workspace was removed */ }
      } })),
      { type: 'separator' },
      { label: 'Manage workspaces…', click: showWindow },
    ] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  const trayIconPath = app.isPackaged ? join(process.resourcesPath, 'assets', 'icons', 'tray.png') : join(here, '../../assets/icons/tray.png');
  const image = nativeImage.createFromPath(trayIconPath);
  if (image.isEmpty()) return;
  tray = new Tray(image);
  tray.setToolTip('Tasklets by: GoDesk');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Tasklet Dashboard', click: () => { try { openWorkspaceDashboard(); } catch { showWindow(); } } },
    { label: 'Local permissions & settings', click: showWindow },
    { type: 'separator' },
    { label: 'Switch workspace', submenu: listWorkspaces().map((workspace) => ({ label: workspace.name, type: 'radio' as const, checked: workspace.active, click: () => { try { setActiveWorkspace(workspace.id); refreshWorkspaceMenus(); openWorkspaceDashboard(workspace.id); } catch { showWindow(); } } })) },
    { label: 'Manage workspaces…', click: showWindow },
    { type: 'separator' },
    { role: 'quit' },
  ]));
  tray.on('double-click', () => { try { openWorkspaceDashboard(); } catch { showWindow(); } });
}

function refreshWorkspaceMenus() {
  buildApplicationMenu();
  if (tray) { tray.destroy(); tray = null; createTray(); }
}

function registerIpc() {
  registerHandler('tasklet:connect', async () => connectTasklet());
  registerHandler('tasklet:disconnect', async () => disconnectTasklet());
  registerHandler('tasklet:list-tools', async () => listTaskletTools());
  registerHandler('tasklet:call-tool', async (name: unknown, args: unknown) => {
    if (typeof name !== 'string' || name.length > 120) throw new Error('Invalid action name.');
    return callTaskletTool(name, args);
  });
  registerHandler('tasklet:open-dashboard', async () => { openWorkspaceDashboard(); return { opened: true }; });
  registerHandler('app:version', () => ({ version: app.getVersion(), storageMode: secureStorageMode() }));
  registerHandler('workspace:list', () => listWorkspaces());
  registerHandler('workspace:create', async (name: unknown) => {
    if (typeof name !== 'string') throw new Error('Enter a name for this account workspace.');
    await closeTaskletConnection();
    const workspaces = createWorkspace(name);
    refreshWorkspaceMenus();
    return workspaces;
  });
  registerHandler('workspace:rename', (id: unknown, name: unknown) => {
    if (typeof id !== 'string' || typeof name !== 'string') throw new Error('Invalid workspace.');
    const workspaces = renameWorkspace(id, name);
    refreshWorkspaceMenus();
    const window = dashboardWindows.get(id);
    if (window && !window.isDestroyed()) window.setTitle(`Tasklets by: GoDesk — ${name.trim()}`);
    return workspaces;
  });
  registerHandler('workspace:activate', async (id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid workspace.');
    if (!listWorkspaces().some((workspace) => workspace.id === id)) throw new Error('That workspace no longer exists.');
    if (id !== getActiveWorkspaceId()) await closeTaskletConnection();
    const workspaces = setActiveWorkspace(id);
    refreshWorkspaceMenus();
    openWorkspaceDashboard(id);
    return workspaces;
  });
  registerHandler('workspace:remove', async (id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid workspace.');
    if (!listWorkspaces().some((workspace) => workspace.id === id)) throw new Error('That workspace no longer exists.');
    if (listWorkspaces().length < 2) throw new Error('Keep at least one workspace on this device.');
    const wasActive = id === getActiveWorkspaceId();
    if (wasActive) switchingWindows = true;
    try {
      if (wasActive) await closeTaskletConnection();
      const dashboard = dashboardWindows.get(id);
      if (dashboard && !dashboard.isDestroyed()) dashboard.close();
      await session.fromPartition(dashboardPartition(id)).clearStorageData();
      const workspaces = removeWorkspace(id);
      refreshWorkspaceMenus();
      if (wasActive) openWorkspaceDashboard(getActiveWorkspaceId());
      return workspaces;
    } finally { switchingWindows = false; }
  });
  registerHandler('app:update-state', () => updateState);
  registerHandler('app:check-updates', async () => {
    if (updateState.status === 'manual') { await shell.openExternal(latestReleaseUrl); return updateState; }
    if (updateState.status === 'disabled') return updateState;
    await autoUpdater.checkForUpdates();
    return updateState;
  });
  registerHandler('app:download-update', async () => {
    if (updateState.status !== 'available') throw new Error('No update is ready to download. Check for updates first.');
    await autoUpdater.downloadUpdate();
    return updateState;
  });
  registerHandler('app:install-update', () => {
    if (updateState.status !== 'downloaded') throw new Error('The update has not finished downloading.');
    autoUpdater.quitAndInstall(false, true);
    return { started: true };
  });

  registerHandler('local:get-settings', () => getLocalSettings());
  registerHandler('local:choose-folder', async () => chooseFolder());
  registerHandler('local:remove-folder', async (folder: unknown) => {
    if (typeof folder !== 'string') throw new Error('Invalid folder grant.');
    return removeFolderGrant(folder);
  });
  registerHandler('local:list-folder', async (path: unknown) => {
    if (typeof path !== 'string') throw new Error('Invalid folder path.');
    return listGrantedFolder(path);
  });
  registerHandler('local:add-network', async (host: unknown, port: unknown) => {
    if (typeof host !== 'string' || typeof port !== 'number') throw new Error('Enter one exact hostname/IP and a port.');
    return addNetworkGrant(host, port);
  });
  registerHandler('local:remove-network', async (host: unknown, port: unknown) => {
    if (typeof host !== 'string' || typeof port !== 'number') throw new Error('Invalid network grant.');
    return removeNetworkGrant(host, port);
  });
  registerHandler('local:test-network', async (host: unknown, port: unknown) => {
    if (typeof host !== 'string' || typeof port !== 'number') throw new Error('Enter one exact hostname/IP and a port.');
    return testNetworkTarget(host, port);
  });
  registerHandler('local:set-screen', async (enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error('Invalid screen permission.');
    return setScreenCaptureEnabled(enabled);
  });
  registerHandler('local:get-screens', async () => getScreenSources());
  registerHandler('local:capture-screen', async (id: unknown) => {
    if (typeof id !== 'string' || id.length > 300) throw new Error('Choose an available screen.');
    return captureScreen(id);
  });
  registerHandler('local:audit', async () => getAuditLog());
}

app.whenReady().then(async () => {
  initializeWorkspaceStore();
  await initLocalAccess();
  registerIpc();
  buildApplicationMenu();
  createTray();
  openWorkspaceDashboard(getActiveWorkspaceId());
  configureUpdates();
  app.on('activate', () => { try { openWorkspaceDashboard(); } catch { showWindow(); } });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !switchingWindows) app.quit(); });
app.on('before-quit', () => { tray?.destroy(); tray = null; });

process.on('unhandledRejection', (error) => {
  console.error('Unhandled desktop request error:', error instanceof Error ? error.message : 'unknown failure');
  if (mainWindow && !mainWindow.isDestroyed()) void dialog.showMessageBox(mainWindow, { type: 'error', title: 'Tasklets by: GoDesk', message: 'Something went wrong.', detail: error instanceof Error ? error.message : 'Please try again.' });
});
