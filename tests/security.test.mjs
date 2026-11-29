import test from 'node:test';
import assert from 'node:assert/strict';
import { isTrustedDashboardUrl } from '../src/security.mjs';

test('allows only HTTPS Tasklet dashboard domains', () => {
  assert.equal(isTrustedDashboardUrl('https://tasklet.ai/login'), true);
  assert.equal(isTrustedDashboardUrl('https://app.tasklet.ai/'), true);
  assert.equal(isTrustedDashboardUrl('http://tasklet.ai/'), false);
  assert.equal(isTrustedDashboardUrl('https://tasklet.ai.attacker.invalid/'), false);
  assert.equal(isTrustedDashboardUrl('https://tasklet.ai:444/'), false);
  assert.equal(isTrustedDashboardUrl('javascript:alert(1)'), false);
  assert.equal(isTrustedDashboardUrl('https://user:pw@tasklet.ai/'), false);
});
