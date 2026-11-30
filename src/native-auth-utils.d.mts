export function validateNativeOAuthCallback(callbackRaw: string, redirectUri: string, expectedState?: string): URLSearchParams;
export function inspectLoopbackOAuthRequest(requestText: string, redirectUri: string, expectedState?: string):
  | { kind: 'incomplete' }
  | { kind: 'reject'; status: number }
  | { kind: 'callback'; callbackUrl: string };
export function credentialNamespace(workspaceId: string): string;
