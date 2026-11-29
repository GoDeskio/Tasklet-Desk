import { shell } from 'electron';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type {
  OAuthClientInformationContext,
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthClientProvider,
  OAuthDiscoveryState,
  OAuthTokens,
} from '@modelcontextprotocol/client';
import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { type AddressInfo } from 'node:net';
import { clearAuthState, getActiveWorkspaceId, loadAuthState, saveAuthState } from './secure-store';
import type { AuthState } from './secure-store';

export const TASKLET_MCP_URL = 'https://api.tasklet.ai/mcp';
const OAUTH_TIMEOUT_MS = 3 * 60 * 1000;
const RESULT_LIMIT = 1_500_000;

let liveClient: Client | null = null;
let liveTransport: StreamableHTTPClientTransport | null = null;
let allowedTools = new Set<string>();

class TaskletOAuthProvider implements OAuthClientProvider {
  private stored: AuthState;
  lastState?: string;

  constructor(readonly redirectUrl: string, private readonly workspaceId: string) {
    this.stored = loadAuthState(workspaceId);
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Tasklets by: GoDesk',
      redirect_uris: [this.redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      application_type: 'native',
    };
  }

  clientInformation(context?: OAuthClientInformationContext): OAuthClientInformationMixed | undefined {
    if (!context) return undefined;
    return this.stored.clients[context.issuer] as OAuthClientInformationMixed | undefined;
  }

  saveClientInformation(info: OAuthClientInformationMixed, context?: OAuthClientInformationContext): void {
    if (!context) return;
    this.stored = { ...this.stored, clients: { ...this.stored.clients, [context.issuer]: info } };
    saveAuthState(this.stored, this.workspaceId);
  }

  tokens(): OAuthTokens | undefined { return this.stored.tokens as OAuthTokens | undefined; }
  saveTokens(tokens: OAuthTokens): void { this.stored = { ...this.stored, tokens }; saveAuthState(this.stored, this.workspaceId); }
  state(): string { this.lastState = randomUUID(); this.stored = { ...this.stored, state: this.lastState }; saveAuthState(this.stored, this.workspaceId); return this.lastState; }
  saveCodeVerifier(verifier: string): void { this.stored = { ...this.stored, verifier }; saveAuthState(this.stored, this.workspaceId); }
  codeVerifier(): string { if (!this.stored.verifier) throw new Error('OAuth verification state is missing. Start sign-in again.'); return this.stored.verifier; }
  saveDiscoveryState(discovery: OAuthDiscoveryState): void { this.stored = { ...this.stored, discovery }; saveAuthState(this.stored, this.workspaceId); }
  discoveryState(): OAuthDiscoveryState | undefined { return this.stored.discovery as OAuthDiscoveryState | undefined; }

  async redirectToAuthorization(url: URL): Promise<void> {
    if (url.protocol !== 'https:') throw new Error('Tasklet sign-in must use a secure HTTPS page.');
    await shell.openExternal(url.toString());
  }
}

function startCallbackServer() {
  let resolveCallback!: (url: URL) => void;
  let rejectCallback!: (error: Error) => void;
  let settled = false;
  const result = new Promise<URL>((resolve, reject) => { resolveCallback = resolve; rejectCallback = reject; });
  const server: Server = createServer((request, response) => {
    const callback = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method !== 'GET' || callback.pathname !== '/oauth/callback') {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end('<!doctype html><title>Tasklets by: GoDesk</title><p>Sign-in response received. You can return to Tasklets by: GoDesk.</p>');
    if (!settled) { settled = true; resolveCallback(callback); }
  });
  const timeout = setTimeout(() => {
    if (!settled) { settled = true; rejectCallback(new Error('Tasklet sign-in timed out. Please try again.')); }
  }, OAUTH_TIMEOUT_MS);
  const ready = new Promise<string>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      resolve(`http://127.0.0.1:${address.port}/oauth/callback`);
    });
  });
  return {
    ready,
    result,
    close: () => { clearTimeout(timeout); server.close(); },
  };
}

function isUnauthorized(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: string; cause?: unknown; data?: { cause?: unknown } };
  return candidate.name === 'UnauthorizedError'
    || (candidate.cause ? isUnauthorized(candidate.cause) : false)
    || (candidate.data?.cause ? isUnauthorized(candidate.data.cause) : false);
}

function safeResult(value: unknown): unknown {
  const text = JSON.stringify(value, (key, item) => {
    if (key === 'data' && typeof item === 'string' && item.length > 1000) return `[omitted ${item.length} characters of embedded data]`;
    return item;
  }) ?? 'null';
  if (text.length > RESULT_LIMIT) return { truncated: true, message: 'Tool response was larger than the desktop display limit.', excerpt: text.slice(0, RESULT_LIMIT) };
  return JSON.parse(text);
}

async function connectFresh(provider: TaskletOAuthProvider) {
  const client = new Client({ name: 'tasklet-desktop', version: '1.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(TASKLET_MCP_URL), { authProvider: provider });
  try {
    await client.connect(transport);
  } catch (error) {
    if (error && typeof error === 'object') Object.assign(error, { taskletAuthTransport: transport });
    throw error;
  }
  return { client, transport };
}

export async function connectTasklet(workspaceId = getActiveWorkspaceId()) {
  const callback = startCallbackServer();
  let provider: TaskletOAuthProvider | null = null;
  try {
    const redirectUrl = await callback.ready;
    provider = new TaskletOAuthProvider(redirectUrl, workspaceId);
    let connected: Awaited<ReturnType<typeof connectFresh>>;
    try {
      connected = await connectFresh(provider);
    } catch (error) {
      if (!isUnauthorized(error)) throw error;
      const callbackUrl = await callback.result;
      if (callbackUrl.searchParams.get('state') !== provider.lastState) throw new Error('Tasklet sign-in could not be verified. Start again.');
      if (callbackUrl.searchParams.has('error')) throw new Error('Tasklet sign-in was declined or could not be completed.');
      const authTransport = (error as Error & { taskletAuthTransport?: StreamableHTTPClientTransport }).taskletAuthTransport;
      if (!authTransport) throw new Error('Tasklet sign-in session expired. Start again.');
      await authTransport.finishAuth(callbackUrl.searchParams);
      connected = await connectFresh(provider);
    }

    if (liveTransport) await liveTransport.close().catch(() => undefined);
    liveClient = connected.client;
    liveTransport = connected.transport;
    const tools = (await liveClient.listTools()).tools;
    allowedTools = new Set(tools.map((tool) => tool.name));
    return { connected: true, endpoint: TASKLET_MCP_URL, tools: safeResult(tools) };
  } catch (error) {
    throw error instanceof Error ? error : new Error('Could not connect to Tasklet.');
  } finally {
    callback.close();
  }
}

export async function listTaskletTools() {
  if (!liveClient) throw new Error('Connect to Tasklet first.');
  const tools = (await liveClient.listTools()).tools;
  allowedTools = new Set(tools.map((tool) => tool.name));
  return safeResult(tools);
}

export async function callTaskletTool(name: string, args: unknown) {
  if (!liveClient || !allowedTools.has(name)) throw new Error('That Tasklet action is not currently available. Refresh the action list.');
  if (typeof args !== 'object' || args === null || Array.isArray(args)) throw new Error('Action input must be a JSON object.');
  const result = await liveClient.callTool({ name, arguments: args as Record<string, unknown> });
  return safeResult(result);
}

export async function disconnectTasklet() {
  await closeTaskletConnection();
  clearAuthState(getActiveWorkspaceId());
  return { disconnected: true };
}

export async function closeTaskletConnection() {
  if (liveTransport) await liveTransport.close().catch(() => undefined);
  liveTransport = null;
  liveClient = null;
  allowedTools = new Set();
  return { disconnected: true };
}
