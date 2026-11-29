import { app, desktopCapturer, dialog } from 'electron';
import { lookup } from 'node:dns/promises';
import { readdir, realpath } from 'node:fs/promises';
import net from 'node:net';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface NetworkGrant { host: string; port: number; addedAt: string }
export interface LocalSettings { folders: string[]; network: NetworkGrant[]; screenCaptureEnabled: boolean }
export interface AuditEntry { at: string; action: string; outcome: 'allowed' | 'denied' | 'completed' | 'failed'; detail: string }

const settingsPath = () => `${app.getPath('userData')}/local-access.json`;
const auditPath = () => `${app.getPath('userData')}/local-audit.json`;
let current: LocalSettings = { folders: [], network: [], screenCaptureEnabled: false };

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(path, 'utf8')) as T; } catch { return fallback; }
}

async function atomicJson(path: string, data: unknown) {
  const tmp = `${path}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await rename(tmp, path);
}

export async function initLocalAccess() {
  current = await readJson(settingsPath(), current);
  current.folders = Array.isArray(current.folders) ? current.folders : [];
  current.network = Array.isArray(current.network) ? current.network : [];
  current.screenCaptureEnabled = current.screenCaptureEnabled === true;
}

export function getLocalSettings(): LocalSettings { return structuredClone(current); }

async function audit(action: string, outcome: AuditEntry['outcome'], detail: string) {
  const entries = await readJson<AuditEntry[]>(auditPath(), []);
  entries.unshift({ at: new Date().toISOString(), action, outcome, detail: detail.slice(0, 180) });
  await atomicJson(auditPath(), entries.slice(0, 250));
}

export async function getAuditLog(): Promise<AuditEntry[]> { return readJson(auditPath(), []); }

export async function chooseFolder(): Promise<LocalSettings> {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'], title: 'Choose a folder this app may access' });
  if (result.canceled || !result.filePaths[0]) return getLocalSettings();
  const folder = await realpath(result.filePaths[0]);
  if (!current.folders.includes(folder)) current.folders.push(folder);
  await atomicJson(settingsPath(), current);
  await audit('Folder access granted', 'allowed', basename(folder));
  return getLocalSettings();
}

export async function removeFolderGrant(folder: string): Promise<LocalSettings> {
  current.folders = current.folders.filter((item) => item !== folder);
  await atomicJson(settingsPath(), current);
  await audit('Folder access removed', 'denied', basename(folder));
  return getLocalSettings();
}

function withinRoot(target: string, root: string) {
  const rel = relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

export async function listGrantedFolder(target = '') {
  const candidate = target ? resolve(target) : (current.folders[0] || app.getPath('home'));
  let actual: string;
  try { actual = await realpath(candidate); } catch { throw new Error('That folder is unavailable.'); }
  const root = current.folders.find((folder) => withinRoot(actual, folder));
  if (!root) {
    await audit('File listing blocked', 'denied', 'Path outside the selected folders');
    throw new Error('Choose a folder first; this path is outside your approved folders.');
  }
  const entries = await readdir(actual, { withFileTypes: true });
  const items = entries.slice(0, 250).map((entry) => ({
    name: entry.name,
    kind: entry.isDirectory() ? 'folder' as const : entry.isFile() ? 'file' as const : 'other' as const,
    path: resolve(actual, entry.name),
  }));
  await audit('Folder listed', 'completed', basename(actual));
  return { currentPath: actual, root, items };
}

function validateHost(host: string) {
  const value = host.trim().replace(/\.$/, '');
  if (!value || value.length > 253 || /[\s/\\@?#]/.test(value) || value.includes('*')) throw new Error('Enter one exact hostname or IP address (wildcards are not allowed).');
  if (net.isIP(value)) return value;
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i.test(value)) throw new Error('Enter a valid hostname or IP address.');
  return value.toLowerCase();
}

export async function addNetworkGrant(host: string, port: number) {
  const exactHost = validateHost(host);
  const safePort = Number(port);
  if (!Number.isInteger(safePort) || safePort < 1 || safePort > 65535) throw new Error('Choose a port between 1 and 65535.');
  const exists = current.network.some((entry) => entry.host === exactHost && entry.port === safePort);
  if (!exists) current.network.push({ host: exactHost, port: safePort, addedAt: new Date().toISOString() });
  await atomicJson(settingsPath(), current);
  await audit('Network destination allowed', 'allowed', `${exactHost}:${safePort}`);
  return getLocalSettings();
}

export async function removeNetworkGrant(host: string, port: number) {
  current.network = current.network.filter((entry) => !(entry.host === host && entry.port === Number(port)));
  await atomicJson(settingsPath(), current);
  await audit('Network destination removed', 'denied', `${host}:${port}`);
  return getLocalSettings();
}

export async function testNetworkTarget(host: string, port: number) {
  const exactHost = validateHost(host);
  if (!current.network.some((entry) => entry.host === exactHost && entry.port === Number(port))) {
    await audit('Network connection blocked', 'denied', 'Destination was not approved');
    throw new Error('Add this exact host and port to the approved list first.');
  }
  const results = await lookup(exactHost, { all: true, verbatim: true });
  const address = results[0]?.address;
  if (!address) throw new Error('The hostname did not resolve.');
  const started = Date.now();
  await new Promise<void>((resolveConnect, reject) => {
    const socket = net.createConnection({ host: address, port: Number(port), timeout: 3000 });
    socket.once('connect', () => { socket.destroy(); resolveConnect(); });
    socket.once('timeout', () => { socket.destroy(); reject(new Error('Connection timed out.')); });
    socket.once('error', reject);
  }).catch(async (error: unknown) => {
    await audit('Network test', 'failed', `${exactHost}:${port}`);
    throw error;
  });
  await audit('Network test', 'completed', `${exactHost}:${port}`);
  return { host: exactHost, port: Number(port), latencyMs: Date.now() - started, address };
}

export async function setScreenCaptureEnabled(enabled: boolean) {
  current.screenCaptureEnabled = Boolean(enabled);
  await atomicJson(settingsPath(), current);
  await audit(enabled ? 'Screen capture enabled' : 'Screen capture disabled', enabled ? 'allowed' : 'denied', 'Local app only');
  return getLocalSettings();
}

export async function getScreenSources() {
  if (!current.screenCaptureEnabled) throw new Error('Enable screen capture first.');
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 240, height: 150 }, fetchWindowIcons: false });
    await audit('Screen sources requested', 'completed', 'No image saved or sent');
    return sources.map((source) => ({ id: source.id, name: source.name, thumbnail: source.thumbnail.toDataURL() }));
  } catch {
    await audit('Screen capture', 'failed', 'OS permission may be required');
    throw new Error('Screen capture is unavailable. Check your operating system’s screen-recording permission.');
  }
}

export async function captureScreen(sourceId: string) {
  if (!current.screenCaptureEnabled) throw new Error('Enable screen capture first.');
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1600, height: 1000 }, fetchWindowIcons: false });
  const source = sources.find((item) => item.id === sourceId);
  if (!source) throw new Error('That screen is no longer available. Choose it again.');
  await audit('Screen captured', 'completed', 'Preview only; not saved or sent');
  return source.thumbnail.toDataURL();
}
