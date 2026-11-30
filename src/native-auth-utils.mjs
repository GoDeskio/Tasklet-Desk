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

/** Produce a non-empty, path-safe local credential namespace per account profile. */
export function credentialNamespace(workspaceId) {
  if (typeof workspaceId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(workspaceId)) return '';
  return workspaceId;
}
