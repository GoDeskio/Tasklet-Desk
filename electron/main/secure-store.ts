import { app, safeStorage } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface AuthState {
  clients: Record<string, unknown>;
  tokens?: unknown;
  verifier?: string;
  discovery?: unknown;
  state?: string;
}

export interface WorkspaceSummary { id: string; name: string; active: boolean }
interface WorkspaceRecord { id: string; name: string }
interface WorkspaceStore { profiles: WorkspaceRecord[]; activeId: string; authById: Record<string, AuthState> }

const DEFAULT_ID = 'personal';
const MAX_WORKSPACES = 12;
const freshAuthState = (): AuthState => ({ clients: {} });
let volatileStore: WorkspaceStore = { profiles: [{ id: DEFAULT_ID, name: 'Personal' }], activeId: DEFAULT_ID, authById: { [DEFAULT_ID]: freshAuthState() } };
let initialized = false;

function storePath() { return join(app.getPath('userData'), 'tasklet-workspaces.enc'); }
function legacyAuthPath() { return join(app.getPath('userData'), 'tasklet-oauth.enc'); }

export function secureStorageMode(): 'os-encrypted' | 'session-only' {
  try {
    const backend = (safeStorage as typeof safeStorage & { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend?.();
    if (!safeStorage.isEncryptionAvailable() || backend === 'basic_text') return 'session-only';
    return 'os-encrypted';
  } catch { return 'session-only'; }
}

function normalizeAuthState(value: unknown): AuthState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return freshAuthState();
  const state = value as Partial<AuthState>;
  return { ...state, clients: state.clients && typeof state.clients === 'object' && !Array.isArray(state.clients) ? state.clients : {} } as AuthState;
}

function normalizeStore(value: unknown): WorkspaceStore | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const parsed = value as Partial<WorkspaceStore>;
  if (!Array.isArray(parsed.profiles)) return null;
  const profiles: WorkspaceRecord[] = [];
  for (const item of parsed.profiles) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<WorkspaceRecord>;
    if (typeof candidate.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(candidate.id)) continue;
    if (typeof candidate.name !== 'string' || !candidate.name.trim()) continue;
    if (profiles.some((profile) => profile.id === candidate.id)) continue;
    profiles.push({ id: candidate.id, name: candidate.name.trim().slice(0, 40) });
  }
  if (profiles.length === 0) profiles.push({ id: DEFAULT_ID, name: 'Personal' });
  const cappedProfiles = profiles.slice(0, MAX_WORKSPACES);
  const activeId = cappedProfiles.some((profile) => profile.id === parsed.activeId) ? parsed.activeId! : cappedProfiles[0].id;
  const source = parsed.authById && typeof parsed.authById === 'object' && !Array.isArray(parsed.authById) ? parsed.authById : {};
  const authById: Record<string, AuthState> = {};
  for (const profile of cappedProfiles) authById[profile.id] = normalizeAuthState(source[profile.id]);
  return { profiles: cappedProfiles, activeId, authById };
}

function readEncrypted(path: string): unknown | null {
  try { return JSON.parse(safeStorage.decryptString(readFileSync(path))); }
  catch { return null; }
}

function persistStore() {
  if (secureStorageMode() === 'session-only') return;
  const dir = app.getPath('userData');
  mkdirSync(dir, { recursive: true });
  const file = storePath();
  const temp = `${file}.tmp`;
  writeFileSync(temp, safeStorage.encryptString(JSON.stringify(volatileStore)), { mode: 0o600 });
  renameSync(temp, file);
}

export function initializeWorkspaceStore(): void {
  if (initialized) return;
  if (secureStorageMode() === 'os-encrypted') {
    const fromDisk = normalizeStore(readEncrypted(storePath()));
    if (fromDisk) volatileStore = fromDisk;
    else {
      // Migrate the single-account encrypted store from v1.0.x without ever
      // writing credentials in plaintext. Leave the encrypted legacy file intact.
      const oldAuth = readEncrypted(legacyAuthPath());
      if (oldAuth) volatileStore.authById[DEFAULT_ID] = normalizeAuthState(oldAuth);
      persistStore();
    }
  }
  initialized = true;
}

function ready() { initializeWorkspaceStore(); }

export function listWorkspaces(): WorkspaceSummary[] {
  ready();
  return volatileStore.profiles.map(({ id, name }) => ({ id, name, active: id === volatileStore.activeId }));
}

export function getActiveWorkspaceId(): string { ready(); return volatileStore.activeId; }

export function createWorkspace(name: string): WorkspaceSummary[] {
  ready();
  const cleanName = name.trim().replace(/\s+/g, ' ');
  if (!cleanName || cleanName.length > 40) throw new Error('Workspace names must be 1–40 characters.');
  if (volatileStore.profiles.length >= MAX_WORKSPACES) throw new Error(`You can add up to ${MAX_WORKSPACES} account workspaces on this device.`);
  const profile = { id: randomUUID(), name: cleanName };
  volatileStore.profiles.push(profile);
  volatileStore.authById[profile.id] = freshAuthState();
  volatileStore.activeId = profile.id;
  persistStore();
  return listWorkspaces();
}

export function renameWorkspace(id: string, name: string): WorkspaceSummary[] {
  ready();
  const cleanName = name.trim().replace(/\s+/g, ' ');
  if (!cleanName || cleanName.length > 40) throw new Error('Workspace names must be 1–40 characters.');
  const profile = volatileStore.profiles.find((item) => item.id === id);
  if (!profile) throw new Error('That workspace no longer exists.');
  profile.name = cleanName;
  persistStore();
  return listWorkspaces();
}

export function setActiveWorkspace(id: string): WorkspaceSummary[] {
  ready();
  if (!volatileStore.profiles.some((item) => item.id === id)) throw new Error('That workspace no longer exists.');
  volatileStore.activeId = id;
  persistStore();
  return listWorkspaces();
}

export function removeWorkspace(id: string): WorkspaceSummary[] {
  ready();
  if (!volatileStore.profiles.some((item) => item.id === id)) throw new Error('That workspace no longer exists.');
  if (volatileStore.profiles.length < 2) throw new Error('Keep at least one workspace on this device.');
  volatileStore.profiles = volatileStore.profiles.filter((item) => item.id !== id);
  delete volatileStore.authById[id];
  if (volatileStore.activeId === id) volatileStore.activeId = volatileStore.profiles[0].id;
  persistStore();
  return listWorkspaces();
}

export function loadAuthState(workspaceId = getActiveWorkspaceId()): AuthState {
  ready();
  if (!volatileStore.authById[workspaceId]) throw new Error('That workspace no longer exists.');
  return structuredClone(volatileStore.authById[workspaceId]);
}

export function saveAuthState(next: AuthState, workspaceId = getActiveWorkspaceId()): void {
  ready();
  if (!volatileStore.authById[workspaceId]) throw new Error('That workspace no longer exists.');
  volatileStore.authById[workspaceId] = normalizeAuthState(next);
  persistStore();
}

export function clearAuthState(workspaceId = getActiveWorkspaceId()): void {
  ready();
  if (!volatileStore.authById[workspaceId]) return;
  volatileStore.authById[workspaceId] = freshAuthState();
  persistStore();
}

export function hasSavedAuthentication(workspaceId = getActiveWorkspaceId()): boolean {
  const state = loadAuthState(workspaceId);
  return Boolean(state.tokens);
}
