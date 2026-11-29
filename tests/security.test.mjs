import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = async (path) => readFile(new URL(path, root), 'utf8');

test('renderer has no Node.js access and preload uses isolated IPC', async () => {
  const main = await read('electron/main/index.ts');
  const preload = await read('electron/preload/index.ts');
  const viteConfig = await read('electron.vite.config.ts');
  assert.match(main, /contextIsolation:\s*true/);
  assert.match(main, /nodeIntegration:\s*false/);
  assert.match(main, /sandbox:\s*true/);
  assert.match(main, /event\.senderFrame === event\.sender\.mainFrame/);
  assert.match(main, /fileURLToPath\(new URL\(url\)\) === rendererPath/);
  assert.match(viteConfig, /input: \{ index: resolve\(root, 'index.html'\) \}/);
  assert.match(main, /function showWindow\(\)/);
  assert.match(preload, /contextBridge\.exposeInMainWorld/);
  assert.doesNotMatch(preload, /shell\.openExternal|child_process|require\(/);
});

test('Tasklet connection is pinned to its official OAuth MCP endpoint', async () => {
  const client = await read('electron/main/tasklet-client.ts');
  assert.match(client, /https:\/\/api\.tasklet\.ai\/mcp/);
  assert.match(client, /application_type:\s*'native'/);
  assert.match(client, /callbackUrl\.searchParams\.get\('state'\) !== provider\.lastState/);
  assert.match(client, /finishAuth\(callbackUrl\.searchParams\)/);
});

test('local network calls require an exact user grant and file browsing stays rooted', async () => {
  const local = await read('electron/main/local-access.ts');
  assert.match(local, /current\.network\.some\(\(entry\) => entry\.host === exactHost && entry\.port === Number\(port\)\)/);
  assert.match(local, /withinRoot\(actual, folder\)/);
  assert.match(local, /wildcards are not allowed/);
  assert.match(local, /types: \['screen'\]/);
});

test('cross-platform installer targets and favicons are configured', async () => {
  const pkg = JSON.parse(await read('package.json'));
  const html = await read('index.html');
  const workflow = await read('.github/workflows/release.yml');
  for (const script of ['dist:win', 'dist:mac', 'dist:linux']) {
    assert.match(pkg.scripts[script], /--publish never/);
  }
  assert.deepEqual(pkg.build.win.target, ['nsis']);
  assert.deepEqual(pkg.build.mac.target, ['dmg']);
  assert.ok(pkg.build.linux.target.includes('AppImage'));
  assert.equal(pkg.author.email, 'admin@godesk.io');
  assert.match(html, /assets\/icons\/favicon\.svg/);
  const workflowPlatform = workflow.match(/^name:\s*Build\s+(Windows|macOS|Linux)\b/im)?.[1]?.toLowerCase();
  const expectedRunner = {
    windows: 'windows-latest',
    macos: 'macos-latest',
    linux: 'ubuntu-latest',
  }[workflowPlatform];
  assert.ok(expectedRunner, `Unsupported or missing workflow platform: ${workflowPlatform}`);
  assert.match(workflow, new RegExp(expectedRunner));
  const icons = await readFile(new URL('assets/icons/icon.icns', root));
  assert.equal(icons.slice(0, 4).toString('ascii'), 'icns');
  assert.equal(icons.readUInt32BE(4), icons.length);
});

test('sidebar can collapse accessibly and Tasklet brand image is bundled from its asset', async () => {
  const app = await read('src/App.tsx');
  const styles = await read('src/styles.css');
  assert.match(app, /import taskletLogo from '\.\.\/assets\/icons\/favicon\.svg'/);
  assert.match(app, /sidebarCollapsed/);
  assert.match(app, /aria-label=\{sidebarCollapsed \? 'Expand sidebar' : 'Collapse sidebar'\}/);
  assert.match(app, /title=\{sidebarCollapsed \? 'Expand sidebar' : 'Collapse sidebar'\}/);
  assert.match(app, /src=\{taskletLogo\}/);
  assert.match(styles, /\.sidebar-collapsed \{ grid-template-columns: 76px/);
  assert.match(styles, /\.sidebar-collapsed \.nav-label/);
});
