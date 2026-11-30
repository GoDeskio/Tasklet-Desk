/** Validate the app-link leg before passing OAuth parameters to the MCP SDK. */
export function validateNativeOAuthCallback(callbackRaw, redirectUri, expectedState) {
  let callback;
  let expected;
  try {
    callback = new URL(callbackRaw);
    expected = new URL(redirectUri);
  } catch {
    throw new Error('Tasklet returned an invalid sign-in response.');
  }
  if (callback.protocol !== expected.protocol || callback.host !== expected.host || callback.pathname !== expected.pathname) {
    throw new Error('Tasklet returned to an unexpected app address.');
  }
  if (!expectedState || callback.searchParams.get('state') !== expectedState) {
    throw new Error('Sign-in verification failed. Start again.');
  }
  if (callback.searchParams.has('error')) {
    throw new Error('Tasklet sign-in was declined or could not be completed.');
  }
  if (!callback.searchParams.get('code')) {
    throw new Error('Tasklet did not return a sign-in code. Start again.');
  }
  return callback.searchParams;
}

/**
 * Validate the raw HTTP request received by the temporary OAuth loopback listener.
 * This deliberately accepts only the exact callback authority/path and the state
 * generated for the current sign-in attempt.
 */
export function inspectLoopbackOAuthRequest(requestText, redirectUri, expectedState) {
  if (typeof requestText !== 'string' || requestText.length > 16_384) {
    return { kind: 'reject', status: 431 };
  }
  const boundary = requestText.indexOf('\r\n\r\n');
  if (boundary < 0) return { kind: 'incomplete' };
  let expected;
  try { expected = new URL(redirectUri); } catch { return { kind: 'reject', status: 400 }; }
  if (expected.protocol !== 'http:' || expected.hostname !== '127.0.0.1' || expected.pathname !== '/oauth/callback' || !expected.port) {
    return { kind: 'reject', status: 400 };
  }

  const lines = requestText.slice(0, boundary).split('\r\n');
  const requestLine = /^(GET|HEAD) ([^ ]+) HTTP\/1\.[01]$/.exec(lines[0] ?? '');
  if (!requestLine) return { kind: 'reject', status: 400 };
  if (requestLine[1] !== 'GET') return { kind: 'reject', status: 405 };
  const hosts = lines.slice(1).filter((line) => /^host\s*:/i.test(line));
  if (hosts.length !== 1) return { kind: 'reject', status: 400 };
  const host = hosts[0].slice(hosts[0].indexOf(':') + 1).trim();
  if (host.toLowerCase() !== expected.host.toLowerCase()) return { kind: 'reject', status: 400 };

  let callback;
  try {
    const target = requestLine[2];
    if (!target.startsWith('/') || target.startsWith('//')) return { kind: 'reject', status: 400 };
    callback = new URL(target, expected);
  } catch { return { kind: 'reject', status: 400 }; }
  if (callback.origin !== expected.origin || callback.pathname !== expected.pathname) return { kind: 'reject', status: 404 };
  const states = callback.searchParams.getAll('state');
  if (!expectedState || states.length !== 1 || states[0] !== expectedState) return { kind: 'reject', status: 400 };
  return { kind: 'callback', callbackUrl: callback.toString() };
}

/** Produce a non-empty, path-safe local credential namespace per account profile. */
export function credentialNamespace(workspaceId) {
  if (typeof workspaceId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(workspaceId)) return '';
  return workspaceId;
}
