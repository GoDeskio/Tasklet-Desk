import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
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
import { callTaskletTool, connectTasklet, disconnectTasklet, listTaskletTools } from './tasklet-client';
import { secureStorageMode } from './secure-store';

const here = fileURLToPath(new URL('.', import.meta.url));
const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
const DEV_ORIGIN = process.env.ELECTRON_RENDERER_URL ? new URL(process.env.ELECTRON_RENDERER_URL).origin : '';
const rendererPath = join(here, '../renderer/index.html');
const rendererUrl = pathToFileURL(rendererPath).href;
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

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

function createWindow() {
  const iconRoot = app.isPackaged ? join(process.resourcesPath, 'assets', 'icons') : join(here, '../../assets/icons');
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 850,
    minHeight: 620,
    title: 'Tasklet Desktop',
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
  if (!mainWindow) createWindow();
  else {
    mainWindow.show();
    mainWindow.focus();
  }
}

function createTray() {
  const trayIconPath = app.isPackaged ? join(process.resourcesPath, 'assets', 'icons', 'tray.png') : join(here, '../../assets/icons/tray.png');
  const image = nativeImage.createFromPath(trayIconPath);
  if (image.isEmpty()) return;
  tray = new Tray(image);
  tray.setToolTip('Tasklet Desktop');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Tasklet Desktop', click: showWindow },
    { label: 'Open Tasklet in browser', click: () => void shell.openExternal('https://tasklet.ai/login') },
    { type: 'separator' },
    { role: 'quit' },
  ]));
  tray.on('double-click', showWindow);
}

function registerIpc() {
  registerHandler('tasklet:connect', async () => connectTasklet());
  registerHandler('tasklet:disconnect', async () => disconnectTasklet());
  registerHandler('tasklet:list-tools', async () => listTaskletTools());
  registerHandler('tasklet:call-tool', async (name: unknown, args: unknown) => {
    if (typeof name !== 'string' || name.length > 120) throw new Error('Invalid action name.');
    return callTaskletTool(name, args);
  });
  registerHandler('tasklet:open-dashboard', async () => { await shell.openExternal('https://tasklet.ai/login'); return { opened: true }; });
  registerHandler('app:version', () => ({ version: app.getVersion(), storageMode: secureStorageMode() }));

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
  await initLocalAccess();
  registerIpc();
  createWindow();
  createTray();
  app.on('activate', showWindow);
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { tray?.destroy(); tray = null; });

process.on('unhandledRejection', (error) => {
  console.error('Unhandled desktop request error:', error instanceof Error ? error.message : 'unknown failure');
  if (mainWindow && !mainWindow.isDestroyed()) void dialog.showMessageBox(mainWindow, { type: 'error', title: 'Tasklet Desktop', message: 'Something went wrong.', detail: error instanceof Error ? error.message : 'Please try again.' });
});
