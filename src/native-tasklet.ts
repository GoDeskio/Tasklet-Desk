import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Platform } from 'react-native';
import type {
  OAuthClientInformationContext,
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthClientProvider,
  OAuthDiscoveryState,
  OAuthTokens,
} from '@modelcontextprotocol/client';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { credentialNamespace, validateNativeOAuthCallback } from './native-auth-utils.mjs';
import { startLoopbackOAuthCallback, type LoopbackCallbackListener } from './native-loopback';

export const TASKLET_MCP_URL = 'https://api.tasklet.ai/mcp';

export type NativeTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export type NativeTaskletSession = {
  tools: NativeTool[];
  callTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  refreshTools: () => Promise<NativeTool[]>;
  close: () => Promise<void>;
};

type OAuthState = {
  clients: Record<string, OAuthClientInformationMixed>;
  tokens?: OAuthTokens;
  verifier?: string;
  discovery?: OAuthDiscoveryState;
  state?: string;
};

type StoredField = keyof OAuthState;
const FIELD_NAMES: StoredField[] = ['clients', 'tokens', 'verifier', 'discovery', 'state'];
const CHUNK_SIZE = 1600;
const safeId = credentialNamespace;
const keyFor = (id: string, field: string, part = '') => `tbg.auth.${safeId(id)}.${field}${part ? `.${part}` : ''}`;
const activeSessions = new Map<string, () => Promise<void>>();

async function closeActiveSession(workspaceId: string) {
  const close = activeSessions.get(workspaceId);
  if (!close) return;
  await close();
}

async function readSecureState(workspaceId: string): Promise<OAuthState> {
  const id = safeId(workspaceId);
  if (!id) throw new Error('This account workspace is invalid.');
  const manifestRaw = await SecureStore.getItemAsync(keyFor(id, 'manifest'));
  const manifest = manifestRaw ? JSON.parse(manifestRaw) as Partial<Record<StoredField, number>> : {};
  const state: OAuthState = { clients: {} };
  for (const field of FIELD_NAMES) {
    const count = manifest[field];
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 80) continue;
    let value = '';
    for (let part = 0; part < count; part++) {
      value += await SecureStore.getItemAsync(keyFor(id, field, String(part))) ?? '';
    }
    try { (state as unknown as Record<string, unknown>)[field] = JSON.parse(value); } catch { /* ignore incomplete/corrupt optional entry */ }
  }
  if (!state.clients || typeof state.clients !== 'object' || Array.isArray(state.clients)) state.clients = {};
  return state;
}

async function writeSecureState(workspaceId: string, state: OAuthState) {
  const id = safeId(workspaceId);
  if (!id) throw new Error('This account workspace is invalid.');
  if (!(await SecureStore.isAvailableAsync())) throw new Error('Secure device storage is unavailable; sign-in was not saved.');
  const oldRaw = await SecureStore.getItemAsync(keyFor(id, 'manifest'));
  let old: Partial<Record<StoredField, number>> = {};
  try { if (oldRaw) old = JSON.parse(oldRaw); } catch { /* replace corrupt index */ }
  const next: Partial<Record<StoredField, number>> = {};
  for (const field of FIELD_NAMES) {
    const value = state[field];
    if (value === undefined) continue;
    const serialized = JSON.stringify(value);
    const chunks = serialized.match(new RegExp(`.{1,${CHUNK_SIZE}}`, 'gs')) ?? [''];
    next[field] = chunks.length;
    for (let part = 0; part < chunks.length; part++) {
      await SecureStore.setItemAsync(keyFor(id, field, String(part)), chunks[part], { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    }
  }
  await SecureStore.setItemAsync(keyFor(id, 'manifest'), JSON.stringify(next), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  for (const field of FIELD_NAMES) {
    const extra = (old[field] ?? 0) - (next[field] ?? 0);
    for (let part = 0; part < extra; part++) await SecureStore.deleteItemAsync(keyFor(id, field, String((next[field] ?? 0) + part)));
  }
}

export async function hasSavedTaskletSession(workspaceId: string): Promise<boolean> {
  return Boolean((await readSecureState(workspaceId)).tokens);
}

export async function clearSavedTaskletSession(workspaceId: string): Promise<void> {
  const id = safeId(workspaceId);
  if (!id) return;
  await closeActiveSession(workspaceId);
  const oldRaw = await SecureStore.getItemAsync(keyFor(id, 'manifest'));
  let old: Partial<Record<StoredField, number>> = {};
  try { if (oldRaw) old = JSON.parse(oldRaw); } catch { /* best effort cleanup */ }
  for (const field of FIELD_NAMES) {
    const count = Math.min(80, Math.max(0, old[field] ?? 0));
    for (let part = 0; part < count; part++) await SecureStore.deleteItemAsync(keyFor(id, field, String(part)));
  }
  await SecureStore.deleteItemAsync(keyFor(id, 'manifest'));
}

export async function removeSavedTaskletWorkspace(workspaceId: string) {
  await clearSavedTaskletSession(workspaceId);
}

class NativeOAuthProvider implements OAuthClientProvider {
  private stateData: OAuthState;
  private pendingWrite: Promise<void> = Promise.resolve();
  private lastCallbackUrl?: string;
  lastState?: string;

  constructor(
    private readonly workspaceId: string,
    private readonly redirectUri: string,
    private readonly callbackListener: LoopbackCallbackListener,
    private readonly attemptState: string,
    initialState: OAuthState,
  ) {
    this.stateData = initialState;
  }

  get redirectUrl(): string { return this.redirectUri; }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Tasklets by: GoDesk',
      redirect_uris: [this.redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      application_type: 'native',
    };
  }

  clientInformation(context?: OAuthClientInformationContext): OAuthClientInformationMixed | undefined {
    return context ? this.stateData.clients[context.issuer] : undefined;
  }

  saveClientInformation(info: OAuthClientInformationMixed, context?: OAuthClientInformationContext): void {
    if (!context) return;
    this.stateData = { ...this.stateData, clients: { ...this.stateData.clients, [context.issuer]: info } };
    this.persist();
  }

  tokens(): OAuthTokens | undefined { return this.stateData.tokens; }
  saveTokens(tokens: OAuthTokens): void { this.stateData = { ...this.stateData, tokens }; this.persist(); }
  state(): string {
    const state = this.attemptState;
    this.lastState = state;
    this.stateData = { ...this.stateData, state };
    this.persist();
    return state;
  }
  saveCodeVerifier(verifier: string): void { this.stateData = { ...this.stateData, verifier }; this.persist(); }
  codeVerifier(): string {
    if (!this.stateData.verifier) throw new Error('Sign-in verification data is missing. Start sign-in again.');
    return this.stateData.verifier;
  }
  saveDiscoveryState(discovery: OAuthDiscoveryState): void { this.stateData = { ...this.stateData, discovery }; this.persist(); }
  discoveryState(): OAuthDiscoveryState | undefined { return this.stateData.discovery; }

  async redirectToAuthorization(url: URL): Promise<void> {
    if (url.protocol !== 'https:' || !url.hostname) throw new Error('Tasklet returned an unsafe sign-in address.');
    await this.flush();
    const browserPromise = WebBrowser.openBrowserAsync(url.toString(), { showTitle: true });
    let callbackUrl: URL;
    if (Platform.OS === 'ios') {
      const outcome = await Promise.race([
        this.callbackListener.result.then((received) => ({ kind: 'callback' as const, received })),
        browserPromise.then((browserResult) => ({ kind: 'browser' as const, browserResult })),
      ]);
      if (outcome.kind === 'browser' && outcome.browserResult.type !== 'opened') {
        throw new Error('Sign-in was cancelled.');
      }
      callbackUrl = outcome.kind === 'callback' ? outcome.received : await this.callbackListener.result;
    } else {
      const opened = await browserPromise;
      if (opened.type !== 'opened') throw new Error('Could not open the sign-in page on this device.');
      callbackUrl = await this.callbackListener.result;
    }
    this.lastCallbackUrl = callbackUrl.toString();
    if (Platform.OS === 'ios') {
      try { await WebBrowser.dismissBrowser(); } catch { /* Browser already closed or unavailable. */ }
    }
  }

  callbackUrl() { return this.lastCallbackUrl; }
  async flush() { await this.pendingWrite; }
  private persist() {
    const snapshot = JSON.parse(JSON.stringify(this.stateData)) as OAuthState;
    const write = this.pendingWrite.catch(() => undefined).then(() => writeSecureState(this.workspaceId, snapshot));
    this.pendingWrite = write;
    void write.catch(() => undefined);
  }
}

function createStateToken(): string {
  return Crypto.randomUUID();
}

function isUnauthorized(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: string; cause?: unknown; data?: { cause?: unknown } };
  return candidate.name === 'UnauthorizedError' || (candidate.cause ? isUnauthorized(candidate.cause) : false) || (candidate.data?.cause ? isUnauthorized(candidate.data.cause) : false);
}

async function createConnection(provider: NativeOAuthProvider) {
  const client = new Client({ name: 'tasklets-by-godesk-mobile', version: '1.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(TASKLET_MCP_URL), { authProvider: provider });
  try { await client.connect(transport); }
  catch (error) { if (error && typeof error === 'object') Object.assign(error, { taskletNativeTransport: transport }); throw error; }
  return { client, transport };
}

export async function connectTaskletAccount(workspaceId: string): Promise<NativeTaskletSession> {
  await closeActiveSession(workspaceId);
  const attemptState = createStateToken();
  const callbackListener = startLoopbackOAuthCallback(attemptState);
  try {
    const redirectUri = await callbackListener.ready;
    const provider = new NativeOAuthProvider(workspaceId, redirectUri, callbackListener, attemptState, await readSecureState(workspaceId));
    let connected: Awaited<ReturnType<typeof createConnection>>;
    try {
      connected = await createConnection(provider);
    } catch (error) {
      if (!isUnauthorized(error)) throw error;
      const callback = provider.callbackUrl();
      if (!callback) throw new Error('The sign-in page did not return to Tasklets by: GoDesk.');
      const params = validateNativeOAuthCallback(callback, redirectUri, provider.lastState);
      const authTransport = (error as Error & { taskletNativeTransport?: StreamableHTTPClientTransport }).taskletNativeTransport;
      if (!authTransport) throw new Error('The sign-in session expired. Start again.');
      await authTransport.finishAuth(params);
      await provider.flush();
      connected = await createConnection(provider);
    }

    await provider.flush();
    let tools = (await connected.client.listTools()).tools as NativeTool[];
    let names = new Set(tools.map((tool) => tool.name));
    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      await connected.transport.close().catch(() => undefined);
      await provider.flush().catch(() => undefined);
      if (activeSessions.get(workspaceId) === close) activeSessions.delete(workspaceId);
    };
    activeSessions.set(workspaceId, close);
    return {
      tools,
      refreshTools: async () => {
        tools = (await connected.client.listTools()).tools as NativeTool[];
        names = new Set(tools.map((tool) => tool.name));
        return tools;
      },
      callTool: async (name, args) => {
        if (!names.has(name)) throw new Error('That Tasklet action is no longer available. Refresh the action list.');
        return connected.client.callTool({ name, arguments: args });
      },
      close,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not connect to Tasklet.';
    throw new Error(message);
  } finally {
    await callbackListener.close();
  }
}
