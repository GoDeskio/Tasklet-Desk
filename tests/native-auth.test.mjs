import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialNamespace, inspectLoopbackOAuthRequest, validateNativeOAuthCallback } from '../src/native-auth-utils.mjs';

const redirect = 'http://127.0.0.1:43123/oauth/callback';

test('accepts a matching loopback OAuth callback and preserves all protocol parameters', () => {
  const params = validateNativeOAuthCallback(`${redirect}?code=sample-code&state=state-123&iss=https%3A%2F%2Fissuer.example`, redirect, 'state-123');
  assert.equal(params.get('code'), 'sample-code');
  assert.equal(params.get('state'), 'state-123');
  assert.equal(params.get('iss'), 'https://issuer.example');
});

test('rejects an unexpected loopback port or path', () => {
  assert.throws(() => validateNativeOAuthCallback('http://127.0.0.1:43124/oauth/callback?code=x&state=s', redirect, 's'), /unexpected app address/);
  assert.throws(() => validateNativeOAuthCallback('http://127.0.0.1:43123/not-callback?code=x&state=s', redirect, 's'), /unexpected app address/);
});

test('loopback listener accepts only an exact local callback request with matching state', () => {
  const request = `GET /oauth/callback?code=abc&state=state-123 HTTP/1.1\r\nHost: 127.0.0.1:43123\r\nConnection: close\r\n\r\n`;
  const result = inspectLoopbackOAuthRequest(request, redirect, 'state-123');
  assert.equal(result.kind, 'callback');
  assert.equal(new URL(result.callbackUrl).searchParams.get('code'), 'abc');
  assert.equal(inspectLoopbackOAuthRequest(request, redirect, 'different').kind, 'reject');
  assert.equal(inspectLoopbackOAuthRequest(request.replace('127.0.0.1:43123', '127.0.0.1:9'), redirect, 'state-123').kind, 'reject');
  assert.equal(inspectLoopbackOAuthRequest(request.replace('/oauth/callback?', '/other?'), redirect, 'state-123').status, 404);
  assert.equal(inspectLoopbackOAuthRequest(request.replace('state=state-123', 'state=state-123&state=state-123'), redirect, 'state-123').kind, 'reject');
  assert.equal(inspectLoopbackOAuthRequest('GET /oauth/callback HTTP/1.1\r\nHost:', redirect, 's').kind, 'incomplete');
});

test('rejects CSRF state mismatch, OAuth errors, and missing authorization codes', () => {
  assert.throws(() => validateNativeOAuthCallback(`${redirect}?code=x&state=wrong`, redirect, 'expected'), /verification failed/);
  assert.throws(() => validateNativeOAuthCallback(`${redirect}?error=access_denied&state=expected`, redirect, 'expected'), /declined or could not be completed/);
  assert.throws(() => validateNativeOAuthCallback(`${redirect}?state=expected`, redirect, 'expected'), /did not return a sign-in code/);
});

test('credential namespaces are distinct and reject invalid ids', () => {
  assert.notEqual(credentialNamespace('profile-a'), credentialNamespace('profile-b'));
  assert.equal(credentialNamespace('../profile'), '');
  assert.equal(credentialNamespace('profile'), 'profile');
  assert.equal(credentialNamespace('a.b'), '');
  assert.equal(credentialNamespace('!!!'), '');
});
