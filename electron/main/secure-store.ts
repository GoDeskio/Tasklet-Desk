import { app, safeStorage } from 'electron';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface AuthState {
  clients: Record<string, unknown>;
  tokens?: unknown;
  verifier?: string;
  discovery?: unknown;
  state?: string;
}

let memoryState: AuthState = { clients: {} };
let volatile = false;

function authPath() { return join(app.getPath('userData'), 'tasklet-oauth.enc'); }

export function secureStorageMode(): 'os-encrypted' | 'session-only' {
  try {
    const backend = (safeStorage as typeof safeStorage & { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend?.();
    if (!safeStorage.isEncryptionAvailable() || backend === 'basic_text') {
      volatile = true;
      return 'session-only';
    }
    return 'os-encrypted';
  } catch {
    volatile = true;
    return 'session-only';
  }
}

export function loadAuthState(): AuthState {
  const mode = secureStorageMode();
  if (mode === 'session-only') return memoryState;
  try {
    const decrypted = safeStorage.decryptString(readFileSync(authPath()));
    memoryState = { ...JSON.parse(decrypted), clients: JSON.parse(decrypted).clients ?? {} } as AuthState;
  } catch {
    memoryState = { clients: {} };
  }
  return memoryState;
}

export function saveAuthState(next: AuthState): void {
  memoryState = next;
  if (secureStorageMode() === 'session-only') return;
  const dir = app.getPath('userData');
  mkdirSync(dir, { recursive: true });
  const temp = `${authPath()}.tmp`;
  const encrypted = safeStorage.encryptString(JSON.stringify(next));
  writeFileSync(temp, encrypted, { mode: 0o600 });
  renameSync(temp, authPath());
}

export function clearAuthState(): void {
  memoryState = { clients: {} };
  try { if (secureStorageMode() !== 'session-only') writeFileSync(authPath(), safeStorage.encryptString(JSON.stringify(memoryState)), { mode: 0o600 }); } catch { /* no plaintext fallback */ }
}
