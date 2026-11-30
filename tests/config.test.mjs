import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('../app.json', import.meta.url), 'utf8')).expo;

test('mobile branding and platform identifiers are configured', () => {
  assert.equal(config.name, 'Tasklets by: GoDesk');
  assert.equal(config.ios.bundleIdentifier, 'ai.tasklet.godesk.mobile');
  assert.equal(config.android.package, 'ai.tasklet.godesk.mobile.client');
  assert.equal(config.orientation, 'default');
  assert.ok(config.icon && config.web.favicon);
  assert.ok(config.plugins.some((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-secure-store'));
  assert.equal(config.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen')[1].backgroundColor, '#0E1B2A');
});

test('sensitive capabilities stay narrow and OS mediated', () => {
  const blocked = new Set(config.android.blockedPermissions);
  for (const permission of [
    'android.permission.READ_SMS', 'android.permission.SEND_SMS',
    'android.permission.READ_CALL_LOG', 'android.permission.WRITE_CONTACTS',
    'android.permission.QUERY_ALL_PACKAGES', 'android.permission.MANAGE_EXTERNAL_STORAGE',
    'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE',
  ]) assert.ok(blocked.has(permission), `${permission} should remain blocked`);
  assert.equal(config.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-camera')[1].recordAudioAndroid, false);
  assert.equal(config.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-audio')[1].enableBackgroundRecording, false);
});

test('Tasklet screens are native and do not embed the hosted dashboard', async () => {
  const appSource = await readFile(new URL('../App.tsx', import.meta.url), 'utf8');
  const nativeScreen = await readFile(new URL('../src/NativeDashboard.tsx', import.meta.url), 'utf8');
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(appSource, /<NativeDashboard/);
  assert.doesNotMatch(appSource, /react-native-webview|tasklet\.ai\/login/);
  assert.equal('react-native-webview' in packageJson.dependencies, false);
  assert.match(nativeScreen, /connectTaskletAccount/);
  assert.match(nativeScreen, /Confirm Tasklet action/);
  assert.match(nativeScreen, /onAudit/);
  assert.match(appSource, /openPermissionSettings/);
  assert.match(appSource, /StorageAccessFramework/);
  assert.match(appSource, /15_000/);
  assert.ok(packageJson.dependencies['expo-secure-store']);
  assert.ok(packageJson.dependencies['@modelcontextprotocol/client']);
});

test('local device controls and activity live under Settings, with a clear hosted-dashboard path', async () => {
  const appSource = await readFile(new URL('../App.tsx', import.meta.url), 'utf8');
  const nativeScreen = await readFile(new URL('../src/NativeDashboard.tsx', import.meta.url), 'utf8');
  assert.match(appSource, /type Tab = 'dashboard' \| 'settings'/);
  assert.match(appSource, /sidebarNav/);
  assert.match(appSource, /settingsPage === 'access' && <DeviceAccess/);
  assert.match(appSource, /settingsPage === 'activity'/);
  assert.match(nativeScreen, /Open full Tasklet dashboard in browser/);
  assert.match(nativeScreen, /Linking\.openURL\('https:\/\/tasklet\.ai\/login'\)/);
  assert.match(nativeScreen, /wideCards && styles\.toolGrid/);
  for (const area of ['New thread', 'Channels', 'Automations', 'Knowledge', 'Connections', 'More', 'PINNED', 'Browse your threads']) assert.ok(nativeScreen.includes(area), `dashboard should include ${area}`);
  assert.match(nativeScreen, /tbg:pinned-threads:v1:/);
});
