import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialNamespace, validateNativeOAuthCallback } from '../src/native-auth-utils.mjs';

const redirect = 'tasklets-godesk://oauth/callback';

test('accepts a matching native OAuth callback and preserves all protocol parameters', () => {
  const params = validateNativeOAuthCallback(`${redirect}?code=sample-code&state=state-123&iss=https%3A%2F%2Fissuer.example`, redirect, 'state-123');
  assert.equal(params.get('code'), 'sample-code');
  assert.equal(params.get('state'), 'state-123');
  assert.equal(params.get('iss'), 'https://issuer.example');
});

test('rejects an unexpected redirect host or path', () => {
  assert.throws(() => validateNativeOAuthCallback('tasklets-godesk://attacker/callback?code=x&state=s', redirect, 's'), /unexpected app address/);
  assert.throws(() => validateNativeOAuthCallback('tasklets-godesk://oauth/elsewhere?code=x&state=s', redirect, 's'), /unexpected app address/);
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
