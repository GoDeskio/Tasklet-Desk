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
  const publishWorkflow = await read('.github/workflows/publish-release.yml');
  for (const script of ['dist:win', 'dist:mac', 'dist:linux']) {
    assert.match(pkg.scripts[script], /--publish never/);
  }
  assert.deepEqual(pkg.build.win.target, ['nsis']);
  assert.deepEqual(pkg.build.mac.target, ['dmg']);
  assert.ok(pkg.build.linux.target.includes('AppImage'));
  assert.equal(pkg.author.email, 'admin@godesk.io');
  assert.match(html, /assets\/icons\/favicon\.svg/);
  assert.match(workflow, /workflow_dispatch/);
  assert.match(workflow, /actions\/upload-artifact/);
  assert.match(publishWorkflow, /windows-latest/);
  assert.match(publishWorkflow, /macos-latest/);
  assert.match(publishWorkflow, /ubuntu-latest/);
  assert.match(publishWorkflow, /tags: \['v\*'\]/);
  assert.match(publishWorkflow, /softprops\/action-gh-release/);
  assert.match(publishWorkflow, /merge-multiple: true/);
  assert.match(publishWorkflow, /needs: \[windows, macos, linux\]/);
  const icons = await readFile(new URL('assets/icons/icon.icns', root));
  assert.equal(icons.slice(0, 4).toString('ascii'), 'icns');
  assert.equal(icons.readUInt32BE(4), icons.length);
});

test('sidebar collapses accessibly, branding is correct, and light/dark choice persists', async () => {
  const app = await read('src/App.tsx');
  const styles = await read('src/styles.css');
  const html = await read('index.html');
  const main = await read('electron/main/index.ts');
  assert.match(app, /import taskletLogo from '\.\.\/assets\/icons\/favicon\.svg'/);
  assert.match(app, /sidebarCollapsed/);
  assert.match(app, /aria-label=\{sidebarCollapsed \? 'Expand sidebar' : 'Collapse sidebar'\}/);
  assert.match(app, /title=\{sidebarCollapsed \? 'Expand sidebar' : 'Collapse sidebar'\}/);
  assert.match(app, /src=\{taskletLogo\}/);
  assert.match(app, /Tasklets by: GoDesk/);
  assert.match(html, /<title>Tasklets by: GoDesk<\/title>/);
  assert.match(main, /title: `Tasklets by: GoDesk/);
  assert.match(main, /tray\.setToolTip\('Tasklets by: GoDesk'\)/);
  assert.match(styles, /\.sidebar-collapsed \{ grid-template-columns: 76px/);
  assert.match(styles, /\.sidebar-collapsed \.nav-label/);
  assert.match(app, /localStorage\.getItem\('desk-theme'\)/);
  assert.match(app, /localStorage\.setItem\('desk-theme', theme\)/);
  assert.match(app, /Switch to \$\{theme === 'dark' \? 'light' : 'dark'\} theme/);
  assert.match(app, /className=\{`app-frame theme-\$\{theme\}/);
  assert.match(styles, /\.app-frame\.theme-light/);
  assert.match(styles, /\.app-frame\.theme-dark/);
  assert.match(styles, /\.app-frame\.theme-dark \.nav-link\.active \{ background-color: #24394e/);
  assert.match(styles, /transition: none !important/);
  assert.doesNotMatch(styles, /prefers-color-scheme:\s*dark/);
});

test('account workspaces keep OAuth state isolated and encrypted on this device', async () => {
  const store = await read('electron/main/secure-store.ts');
  const client = await read('electron/main/tasklet-client.ts');
  const main = await read('electron/main/index.ts');
  const preload = await read('electron/preload/index.ts');
  const app = await read('src/App.tsx');
  assert.match(store, /tasklet-workspaces\.enc/);
  assert.match(store, /safeStorage\.encryptString\(JSON\.stringify\(volatileStore\)\)/);
  assert.match(store, /MAX_WORKSPACES = 12/);
  assert.match(store, /Migrate the single-account encrypted store/);
  assert.match(store, /authById\[workspaceId\]/);
  assert.match(client, /loadAuthState\(workspaceId\)/);
  assert.match(client, /saveAuthState\(this\.stored, this\.workspaceId\)/);
  assert.match(client, /clearAuthState\(getActiveWorkspaceId\(\)\)/);
  for (const channel of ['workspace:list', 'workspace:create', 'workspace:activate', 'workspace:remove']) {
    assert.match(main, new RegExp(`registerHandler\\('${channel}'`));
  }
  assert.match(preload, /contextBridge\.exposeInMainWorld/);
  assert.match(app, /Account workspaces/);
  assert.match(app, /credentials are encrypted by your operating system on this device/);
  assert.match(app, /Secure OS storage is unavailable/);
  assert.match(app, /does not merge accounts or share passwords/);
  assert.match(main, /persist:tasklet-workspace-\$\{workspaceId\}/);
  assert.match(main, /clearStorageData\(\)/);
});

test('the genuine Tasklet dashboard is isolated and untrusted navigation is kept out of its session', async () => {
  const main = await read('electron/main/index.ts');
  assert.match(main, /void dashboard\.loadURL\('https:\/\/tasklet\.ai\/login'\)/);
  assert.match(main, /nodeIntegration:\s*false/);
  assert.match(main, /contextIsolation:\s*true/);
  assert.match(main, /sandbox:\s*true/);
  assert.match(main, /DASHBOARD_HOSTS/);
  assert.match(main, /isTrustedDashboardUrl\(url\)/);
  assert.match(main, /contents\.on\('will-redirect'/);
  assert.match(main, /shell\.openExternal\(url\)/);
  assert.match(main, /dashboardWindows\.set\(workspaceId, dashboard\)/);
  assert.match(main, /Local permissions & settings/);
});

test('update checks are explicit, release-backed, and disclose platform limitations', async () => {
  const pkg = JSON.parse(await read('package.json'));
  const main = await read('electron/main/index.ts');
  const app = await read('src/App.tsx');
  assert.equal(pkg.version, '1.1.0');
  assert.ok(pkg.dependencies['electron-updater']);
  assert.deepEqual(pkg.build.publish[0], { provider: 'github', owner: 'GoDeskio', repo: 'Tasklet-Desk', releaseType: 'release' });
  assert.match(main, /autoUpdater\.checkForUpdates\(\)/);
  assert.match(main, /autoUpdater\.autoDownload = false/);
  assert.match(main, /autoUpdater\.autoInstallOnAppQuit = false/);
  assert.match(main, /autoUpdater\.downloadUpdate\(\)/);
  assert.match(main, /autoUpdater\.quitAndInstall\(false, true\)/);
  assert.match(main, /process\.platform === 'darwin'/);
  assert.match(main, /Automatic installation requires code signing and notarization/);
  assert.match(main, /process\.env\.APPIMAGE/);
  assert.match(app, /Download update/);
  assert.match(app, /Check updates/);
});
