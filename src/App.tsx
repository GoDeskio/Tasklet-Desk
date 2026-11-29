import {
  Activity, ArrowDownToLine, ArrowUpRight, Blocks, Check, ChevronDown, ChevronRight,
  CircleHelp, Clock3, ExternalLink, Folder, FolderPlus, Globe2, KeyRound, LayoutDashboard,
  LockKeyhole, Monitor, Moon, PanelLeftClose, PanelLeftOpen, RefreshCw, Shield, ShieldCheck, SlidersHorizontal, Sparkles, Sun,
  Download, UserRoundPlus, Pencil, Trash2,
  Wifi, X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { FC, FormEvent, ReactNode } from 'react';
import taskletLogo from '../assets/icons/favicon.svg';

type Section = 'home' | 'tasklet' | 'local' | 'activity';
type Theme = 'light' | 'dark';
type Connection = { connected: boolean; endpoint?: string; tools?: TaskletTool[] };

const nav: { id: Section; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'home', label: 'Home', icon: LayoutDashboard },
  { id: 'tasklet', label: 'Tasklet actions', icon: Blocks },
  { id: 'local', label: 'Local access', icon: Shield },
  { id: 'activity', label: 'Activity log', icon: Activity },
];

function errorMessage(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong. Please try again.'; }
function labelFor(section: Section) { return nav.find((item) => item.id === section)?.label ?? 'Home'; }

export default function App() {
  const [section, setSection] = useState<Section>('home');
  const [theme, setTheme] = useState<Theme>(() => localStorage.getItem('desk-theme') === 'dark' ? 'dark' : 'light');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('sidebar-collapsed') === 'true');
  const [connection, setConnection] = useState<Connection>({ connected: false });
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<'os-encrypted' | 'session-only'>('session-only');
  const [appVersion, setAppVersion] = useState('1.1.0');
  const [settings, setSettings] = useState<LocalSettings>({ folders: [], network: [], screenCaptureEnabled: false });
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [workspaceDialog, setWorkspaceDialog] = useState<'add' | 'rename' | null>(null);
  const [workspaceName, setWorkspaceName] = useState('');
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [updateState, setUpdateState] = useState<DesktopUpdateState>({ status: 'checking', message: 'Checking for updates…' });
  const activeWorkspace = workspaces.find((item) => item.active) ?? workspaces[0];

  const loadLocal = async () => {
    try {
      const [localSettings, entries] = await Promise.all([window.taskletDesktop.getLocalSettings(), window.taskletDesktop.getAuditLog()]);
      setSettings(localSettings);
      setAudit(entries);
    } catch (err) { setError(errorMessage(err)); }
  };

  useEffect(() => {
    void window.taskletDesktop.getAppInfo().then((info) => { setAppVersion(info.version); setStorageMode(info.storageMode); }).catch(() => undefined);
    void window.taskletDesktop.listWorkspaces().then(setWorkspaces).catch((err) => setError(errorMessage(err)));
    void window.taskletDesktop.getUpdateState().then(setUpdateState).catch(() => undefined);
    const unsubscribeUpdates = window.taskletDesktop.onUpdateState(setUpdateState);
    void loadLocal();
    return unsubscribeUpdates;
  }, []);

  useEffect(() => { localStorage.setItem('sidebar-collapsed', String(sidebarCollapsed)); }, [sidebarCollapsed]);
  useEffect(() => { localStorage.setItem('desk-theme', theme); }, [theme]);

  const connect = async () => {
    setConnecting(true); setError(null);
    try {
      const result = await window.taskletDesktop.connectTasklet();
      setConnection(result); setSection('tasklet');
    } catch (err) { setError(errorMessage(err)); }
    finally { setConnecting(false); }
  };

  const switchWorkspace = async (id: string) => {
    if (id === activeWorkspace?.id || workspaceBusy) { setWorkspaceMenuOpen(false); return; }
    setWorkspaceBusy(true); setWorkspaceMenuOpen(false); setError(null); setConnection({ connected: false });
    try {
      setWorkspaces(await window.taskletDesktop.activateWorkspace(id));
      setSection('home');
    } catch (err) { setError(errorMessage(err)); }
    finally { setWorkspaceBusy(false); }
  };

  const openAddWorkspace = () => { setWorkspaceName(''); setWorkspaceDialog('add'); setWorkspaceMenuOpen(false); };
  const openRenameWorkspace = () => { setWorkspaceName(activeWorkspace?.name ?? ''); setWorkspaceDialog('rename'); setWorkspaceMenuOpen(false); };
  const saveWorkspace = async () => {
    const name = workspaceName.trim();
    if (!name || workspaceBusy) return;
    setWorkspaceBusy(true); setError(null);
    try {
      if (workspaceDialog === 'add') {
        setWorkspaces(await window.taskletDesktop.createWorkspace(name));
        setConnection({ connected: false });
        setWorkspaceDialog(null);
        await window.taskletDesktop.openTaskletDashboard();
        setSection('home');
      } else if (activeWorkspace) {
        setWorkspaces(await window.taskletDesktop.renameWorkspace(activeWorkspace.id, name));
        setWorkspaceDialog(null);
      }
    } catch (err) { setError(errorMessage(err)); }
    finally { setWorkspaceBusy(false); }
  };

  const removeActiveWorkspace = async () => {
    if (!activeWorkspace || workspaces.length < 2) return;
    if (!window.confirm(`Remove “${activeWorkspace.name}” from this device? Its saved sign-in will be deleted from this device. This will not delete the Tasklet account or its cloud data.`)) return;
    setWorkspaceMenuOpen(false); setWorkspaceBusy(true); setError(null);
    try {
      const wasConnected = connection.connected;
      const remaining = await window.taskletDesktop.removeWorkspace(activeWorkspace.id);
      setWorkspaces(remaining); setConnection({ connected: false });
      if (wasConnected) setSection('home');
    } catch (err) { setError(errorMessage(err)); }
    finally { setWorkspaceBusy(false); }
  };

  const updateAction = async () => {
    try {
      setError(null);
      if (updateState.status === 'available') await window.taskletDesktop.downloadUpdate();
      else if (updateState.status === 'downloaded') await window.taskletDesktop.installUpdate();
      else await window.taskletDesktop.checkForUpdates();
    } catch (err) { setError(errorMessage(err)); }
  };

  const disconnect = async () => {
    setBusy(true);
    try { await window.taskletDesktop.disconnectTasklet(); setConnection({ connected: false }); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const refreshTools = async () => {
    setBusy(true); setError(null);
    try {
      const tools = await window.taskletDesktop.listTaskletTools();
      setConnection((current) => ({ ...current, tools }));
    }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className={`app-frame theme-${theme} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className="sidebar">
        <div className="brand"><img src={taskletLogo} alt="" /><span><b>Tasklets by: GoDesk</b></span><button className="sidebar-toggle" type="button" onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!sidebarCollapsed} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}>{sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button></div>
        <div className="workspace-switcher">
          <button className="workspace-chip" type="button" title={activeWorkspace?.name ?? 'Choose an account workspace'} aria-haspopup="menu" aria-expanded={workspaceMenuOpen} onClick={() => setWorkspaceMenuOpen((open) => !open)}>
            <div className="workspace-avatar">{(activeWorkspace?.name ?? 'T').slice(0, 1).toUpperCase()}</div><div><b>{activeWorkspace?.name ?? 'Personal'}</b><small>{connection.connected ? 'Tasklet account connected' : 'Account workspace'}</small></div><ChevronDown size={15} />
          </button>
          {workspaceMenuOpen && <div className="workspace-menu" role="menu" aria-label="Account workspaces">
            {workspaces.map((workspace) => <button key={workspace.id} className={`workspace-option ${workspace.active ? 'active' : ''}`} role="menuitemradio" aria-checked={workspace.active} type="button" disabled={workspaceBusy} onClick={() => void switchWorkspace(workspace.id)}><span className="workspace-option-avatar">{workspace.name.slice(0, 1).toUpperCase()}</span><span>{workspace.name}</span>{workspace.active && <Check size={14} />}</button>)}
            <div className="workspace-menu-divider" />
            <button className="workspace-option" role="menuitem" type="button" onClick={openAddWorkspace}><UserRoundPlus size={15} /> Add account workspace</button>
            {activeWorkspace && <button className="workspace-option" role="menuitem" type="button" onClick={openRenameWorkspace}><Pencil size={14} /> Rename current</button>}
            {activeWorkspace && <button className="workspace-option danger-option" role="menuitem" type="button" disabled={workspaces.length < 2} onClick={() => void removeActiveWorkspace()}><Trash2 size={14} /> Remove current</button>}
          </div>}
        </div>
        <nav className="side-nav" aria-label="Main navigation">
          <span className="nav-heading">WORKSPACE</span>
          {nav.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-link ${section === id ? 'active' : ''}`} onClick={() => { setSection(id); setError(null); if (id === 'local' || id === 'activity') void loadLocal(); }} aria-label={label} title={sidebarCollapsed ? label : undefined} aria-current={section === id ? 'page' : undefined}><Icon size={17} /><span className="nav-label">{label}</span>{id === 'tasklet' && connection.connected && <span className="nav-live" />}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="connected-mini"><span className={`status-dot ${connection.connected ? 'live' : ''}`} /><div><b>{connection.connected ? 'Tasklet connected' : 'Not connected'}</b><small>{connection.connected ? 'OAuth session active' : 'Sign in to get started'}</small></div></div>
          <div className="version-label">Version {appVersion}</div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div><div className="eyebrow">TASKLETS BY: GODESK</div><h1>{labelFor(section)}</h1></div>
          <div className="top-actions">
            <span className={`connection-pill ${connection.connected ? 'is-connected' : ''}`}><span className="status-dot" />{connection.connected ? 'Connected' : 'Account not connected'}</span>
            <button className="update-button" type="button" onClick={() => void updateAction()} disabled={['checking', 'downloading', 'disabled'].includes(updateState.status)} title={updateState.message} aria-label={`App updates: ${updateState.message}`}><Download size={14} />{updateState.status === 'available' ? 'Download update' : updateState.status === 'downloaded' ? 'Restart to install' : updateState.status === 'checking' ? 'Checking…' : updateState.status === 'downloading' ? `${updateState.percent ?? 0}%` : updateState.status === 'manual' ? 'Get update' : 'Check updates'}</button>
            <button className="icon-button theme-toggle" type="button" onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} aria-pressed={theme === 'dark'} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
            <button className="icon-button" title="Open full Tasklet dashboard in browser" onClick={() => void window.taskletDesktop.openTaskletDashboard()}><ExternalLink size={16} /></button>
          </div>
        </header>

        <div className="content-area">
          {error && <div className="notice notice-error" role="alert"><CircleHelp size={17} /><span>{error}</span><button className="icon-button compact" onClick={() => setError(null)} aria-label="Dismiss message"><X size={15} /></button></div>}
          {section === 'home' && <HomeView connection={connection} connecting={connecting} localSettings={settings} storageMode={storageMode} onConnect={connect} onNavigate={setSection} />}
          {section === 'tasklet' && <TaskletView connection={connection} connecting={connecting} busy={busy} onConnect={connect} onDisconnect={disconnect} onRefresh={refreshTools} setError={setError} />}
          {section === 'local' && <LocalView settings={settings} setSettings={setSettings} audit={audit} reload={loadLocal} setError={setError} />}
          {section === 'activity' && <ActivityView audit={audit} onRefresh={loadLocal} />}
        </div>
        <footer className="footer-note"><LockKeyhole size={13} /> Your Tasklet sign-in is handled by Tasklet’s official OAuth. Local access remains off until you grant it.</footer>
      </main>
      {workspaceDialog && <div className="modal-shade" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !workspaceBusy) setWorkspaceDialog(null); }}><section className="confirm-modal workspace-modal" role="dialog" aria-modal="true" aria-labelledby="workspace-modal-title"><div className="modal-icon"><UserRoundPlus size={19} /></div><h3 id="workspace-modal-title">{workspaceDialog === 'add' ? 'Add account workspace' : 'Rename workspace'}</h3><p>{workspaceDialog === 'add' ? 'Sign in with the Tasklet account for this workspace. It stays separate from your other account workspaces.' : 'This label is only for this device; it does not change the Tasklet account name.'}</p><label className="field-label workspace-name-label" htmlFor="workspace-name">Workspace name</label><input id="workspace-name" className="workspace-name-input" maxLength={40} autoFocus value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void saveWorkspace(); }} placeholder="For example, Personal or Work" /><div className="workspace-modal-note">{storageMode === 'os-encrypted' ? 'Sign-in credentials are encrypted by your operating system on this device.' : 'Secure OS storage is unavailable; sign-in credentials remain in memory only and are not saved in plaintext.'} Each account must authorize itself. Tasklet controls shared agent access; Desk does not merge accounts or share passwords.</div><div className="modal-buttons"><button className="secondary-button" disabled={workspaceBusy} onClick={() => setWorkspaceDialog(null)}>Cancel</button><button className="primary-button" disabled={workspaceBusy || !workspaceName.trim()} onClick={() => void saveWorkspace()}>{workspaceBusy ? <span className="spinner" /> : workspaceDialog === 'add' ? <UserRoundPlus size={15} /> : <Check size={15} />}{workspaceDialog === 'add' ? 'Add and sign in' : 'Save name'}</button></div></section></div>}
    </div>
  );
}

interface HomeProps {
  connection: Connection;
  connecting: boolean;
  localSettings: LocalSettings;
  storageMode: 'os-encrypted' | 'session-only';
  onConnect: () => void;
  onNavigate: (section: Section) => void;
}

const HomeView: FC<HomeProps> = ({ connection, connecting, localSettings, storageMode, onConnect, onNavigate }) => (
  <div className="page-stack">
    <section className="hero-panel">
      <div className="hero-content">
        <div className="hero-kicker"><Sparkles size={14} /> YOUR TASKLET WORKSPACE</div>
        <h2>Everything in one<br />desktop home.</h2>
        <p>Sign in to Tasklet securely, use the agents you authorize, and choose exactly which local capabilities this app may use.</p>
        {!connection.connected ? <button className="primary-button" type="button" disabled={connecting} onClick={onConnect}>{connecting ? <span className="spinner" /> : <KeyRound size={16} />}{connecting ? 'Waiting for secure sign-in…' : 'Connect your Tasklet account'}<ArrowUpRight size={15} /></button> : <button className="primary-button" type="button" onClick={() => onNavigate('tasklet')}><Blocks size={16} /> Browse Tasklet actions<ArrowUpRight size={15} /></button>}
        <div className="hero-foot"><LockKeyhole size={13} /> OAuth sign-in · No Tasklet password stored</div>
      </div>
      <div className="hero-art" aria-hidden="true"><div className="art-ring ring-1" /><div className="art-ring ring-2" /><div className="art-card"><div className="art-top"><span className="art-spark"><Sparkles size={16} /></span><span>Tasklet</span><i /></div><div className="art-line wide" /><div className="art-line short" /><div className="art-tile"><span><Blocks size={15} /></span><div><b>Agents ready</b><small>{connection.connected ? `${connection.tools?.length ?? 0} actions available` : 'Connect to see your agents'}</small></div><ChevronRight size={15} /></div></div></div>
    </section>

    <section className="metric-grid">
      <Metric icon={<Blocks size={17} />} label="Tasklet connection" value={connection.connected ? 'Connected' : 'Not connected'} detail={connection.connected ? 'Official MCP · OAuth' : 'Connect to access authorized actions'} good={connection.connected} />
      <Metric icon={<Folder size={17} />} label="Approved folders" value={String(localSettings.folders.length)} detail="Only folders you select" />
      <Metric icon={<Globe2 size={17} />} label="Network destinations" value={String(localSettings.network.length)} detail="Exact host and port only" />
    </section>

    <section className="section-card">
      <div className="section-heading"><div><h3>Choose your access</h3><p>Every local capability starts disabled and can be removed whenever you like.</p></div><button className="text-button" onClick={() => onNavigate('local')}>Review permissions <ArrowUpRight size={14} /></button></div>
      <div className="permission-preview-grid">
        <PermissionPreview icon={<Folder size={17} />} title="Files & folders" subtitle={localSettings.folders.length ? `${localSettings.folders.length} folders allowed` : 'Choose individual folders'} active={localSettings.folders.length > 0} />
        <PermissionPreview icon={<Monitor size={17} />} title="Screen capture" subtitle={localSettings.screenCaptureEnabled ? 'Enabled for local previews' : 'Off by default'} active={localSettings.screenCaptureEnabled} />
        <PermissionPreview icon={<Wifi size={17} />} title="Local network" subtitle={localSettings.network.length ? `${localSettings.network.length} destinations allowed` : 'Add exact destinations'} active={localSettings.network.length > 0} />
      </div>
      <div className="notice notice-subtle"><ShieldCheck size={17} /><span>These settings control this desktop app only. They do not grant remote Tasklet agents access to your computer or network.</span><button className="text-button" onClick={() => onNavigate('local')}>Details</button></div>
    </section>

    <div className="home-bottom-grid">
      <section className="section-card compact-card"><div className="card-icon green"><ShieldCheck size={18} /></div><h3>Built around your consent</h3><p>Tasklet access comes from an OAuth approval. You choose which agents to authorize on Tasklet’s sign-in page.</p></section>
      <section className="section-card compact-card"><div className="card-icon blue"><KeyRound size={18} /></div><h3>Private on this device</h3><p>{storageMode === 'os-encrypted' ? 'OAuth credentials use your operating system’s secure storage.' : 'Secure key storage is unavailable, so sign-in will not be saved after this session.'}</p></section>
      <section className="section-card compact-card"><div className="card-icon purple"><Sparkles size={18} /></div><h3>Cloud memory & summaries</h3><p>Tasklet manages agent memory and cloud threads. For a daily recap, set up a scheduled Tasklet automation; Desk cannot read all cloud work or write to agent memory.</p><button className="text-button" type="button" onClick={() => void window.taskletDesktop.openTaskletDashboard()}>Open Tasklet <ArrowUpRight size={13} /></button></section>
    </div>
  </div>
);

function Metric({ icon, label, value, detail, good = false }: { icon: ReactNode; label: string; value: string; detail: string; good?: boolean }) {
  return <article className="metric-card"><div className="metric-icon">{icon}</div><div className="metric-label">{label}</div><div className={`metric-value ${good ? 'success-text' : ''}`}>{value}</div><div className="metric-detail">{detail}</div></article>;
}

function PermissionPreview({ icon, title, subtitle, active }: { icon: ReactNode; title: string; subtitle: string; active: boolean }) {
  return <div className="permission-preview"><div className="permission-icon">{icon}</div><div className="permission-copy"><b>{title}</b><span>{subtitle}</span></div><span className={`permission-state ${active ? 'on' : ''}`}>{active ? 'Granted' : 'Off'}</span></div>;
}

const destructiveWords = /send|delete|remove|write|update|create|publish|pay|transfer|post|execute|run|change|close|cancel/i;

function TaskletView({ connection, connecting, busy, onConnect, onDisconnect, onRefresh, setError }: {
  connection: Connection; connecting: boolean; busy: boolean; onConnect: () => void; onDisconnect: () => void; onRefresh: () => void; setError: (error: string | null) => void;
}) {
  const [selected, setSelected] = useState('');
  const [jsonInput, setJsonInput] = useState('{}');
  const [result, setResult] = useState<unknown>(null);
  const [running, setRunning] = useState(false);
  const [confirm, setConfirm] = useState<TaskletTool | null>(null);
  const tools = connection.tools ?? [];
  const currentTool = tools.find((tool) => tool.name === selected) ?? tools[0];
  const required = useMemo(() => Array.isArray(currentTool?.inputSchema?.required) ? currentTool.inputSchema.required as string[] : [], [currentTool]);

  useEffect(() => { if (tools.length && !tools.some((tool) => tool.name === selected)) setSelected(tools[0].name); }, [tools, selected]);

  const runTool = async (tool: TaskletTool) => {
    let args: Record<string, unknown>;
    try {
      const parsed = JSON.parse(jsonInput || '{}') as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Inputs must be a JSON object.');
      args = parsed as Record<string, unknown>;
    } catch (err) { setError(errorMessage(err)); return; }
    setRunning(true); setResult(null); setError(null);
    try { setResult(await window.taskletDesktop.callTaskletTool(tool.name, args)); }
    catch (err) { setError(errorMessage(err)); }
    finally { setRunning(false); setConfirm(null); }
  };

  const dangerous = currentTool ? destructiveWords.test(`${currentTool.name} ${currentTool.description ?? ''}`) : false;

  if (!connection.connected) return <div className="page-stack"><div className="page-intro"><div><h2>Tasklet actions</h2><p>Use the agents you approve through Tasklet’s official OAuth connection.</p></div></div><section className="empty-connection"><div className="empty-icon"><Blocks size={24} /></div><h3>Connect your Tasklet account</h3><p>Sign in to Tasklet in your browser and select which agents this desktop app can access.</p><button className="primary-button" disabled={connecting} onClick={onConnect}>{connecting ? <span className="spinner" /> : <KeyRound size={16} />}{connecting ? 'Waiting for sign-in…' : 'Connect with Tasklet'}</button><small>Uses Tasklet’s documented remote MCP endpoint. Access follows your selected agents and their existing permissions.</small></section></div>;

  return <div className="page-stack">
    <div className="page-intro"><div><div className="eyebrow">CONNECTED THROUGH OFFICIAL MCP</div><h2>Tasklet actions</h2><p>Available actions reflect the agents you selected during Tasklet authorization.</p></div><div className="intro-actions"><button className="secondary-button" onClick={onRefresh} disabled={busy}><RefreshCw size={15} className={busy ? 'spin' : ''} /> Refresh actions</button><button className="quiet-button" onClick={onDisconnect} disabled={busy}>Disconnect</button></div></div>
    <div className="notice notice-info"><ShieldCheck size={17} /><span>Tasklet enforces which agents you authorized. Actions run under those agents’ existing access, approval rules, and credit limits.</span></div>
    {tools.length === 0 ? <div className="empty-connection compact-empty"><p>No actions were returned. Refresh the list or reconnect your Tasklet account.</p><button className="secondary-button" onClick={onRefresh}><RefreshCw size={15} /> Refresh</button></div> : <div className="tool-layout">
      <section className="tool-list-panel"><div className="panel-title"><div><b>Available actions</b><span>{tools.length} from Tasklet</span></div><Blocks size={17} /></div><div className="tool-list">{tools.map((tool) => <button key={tool.name} className={`tool-list-item ${currentTool?.name === tool.name ? 'selected' : ''}`} onClick={() => { setSelected(tool.name); setJsonInput('{}'); setResult(null); }}><span className="tool-symbol"><Sparkles size={15} /></span><span className="tool-list-copy"><b>{tool.name.replaceAll('_', ' ')}</b><small>{tool.description || 'Tasklet agent action'}</small></span><ChevronRight size={15} /></button>)}</div></section>
      {currentTool && <section className="tool-detail-panel"><div className="tool-heading"><span className="tool-symbol large"><Sparkles size={17} /></span><div><h3>{currentTool.name.replaceAll('_', ' ')}</h3><p>{currentTool.description || 'Action exposed by your Tasklet account.'}</p></div></div>
        <details className="schema-details"><summary>Input fields {required.length > 0 && <span> · {required.length} required</span>}</summary><pre>{JSON.stringify(currentTool.inputSchema, null, 2)}</pre></details>
        <label className="field-label" htmlFor="tool-json">Action input <span>JSON object</span></label><textarea id="tool-json" className="code-input" value={jsonInput} onChange={(event) => setJsonInput(event.target.value)} spellCheck={false} aria-label="Tasklet action input JSON" />
        <div className="tool-action-row">{dangerous && <span className="approval-hint"><Shield size={14} /> Review before running</span>}<button className="primary-button" disabled={running} onClick={() => dangerous ? setConfirm(currentTool) : void runTool(currentTool)}>{running ? <span className="spinner" /> : <ArrowUpRight size={15} />}{running ? 'Running…' : 'Run action'}</button></div>
        {result !== null && <div className="result-panel"><div className="result-title"><span><Check size={14} /> Result</span><button className="text-button" onClick={() => setResult(null)}>Clear</button></div><pre>{JSON.stringify(result, null, 2)}</pre></div>}
      </section>}
    </div>}
    {confirm && <div className="modal-shade" role="presentation"><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title"><div className="modal-icon warning-icon"><Shield size={20} /></div><h3 id="confirm-title">Review this action</h3><p><b>{confirm.name.replaceAll('_', ' ')}</b> may create, change, send, or delete data. Check the input carefully. Tasklet may also ask you to approve the action.</p><div className="confirm-input"><span>Input preview</span><pre>{jsonInput}</pre></div><div className="modal-buttons"><button className="secondary-button" onClick={() => setConfirm(null)}>Cancel</button><button className="primary-button" onClick={() => void runTool(confirm)}>Run action</button></div></section></div>}
  </div>;
}

function LocalView({ settings, setSettings, audit, reload, setError }: { settings: LocalSettings; setSettings: (settings: LocalSettings) => void; audit: AuditEntry[]; reload: () => Promise<void>; setError: (error: string | null) => void }) {
  const [currentFolder, setCurrentFolder] = useState('');
  const [files, setFiles] = useState<{ currentPath: string; root: string; items: { name: string; kind: 'folder' | 'file' | 'other'; path: string }[] } | null>(null);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('443');
  const [networkResult, setNetworkResult] = useState<string | null>(null);
  const [screens, setScreens] = useState<ScreenSource[]>([]);
  const [capture, setCapture] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const chooseFolder = async () => { try { setSettings(await window.taskletDesktop.chooseFolder()); await reload(); } catch (err) { setError(errorMessage(err)); } };
  const browse = async (path?: string) => { try { const result = await window.taskletDesktop.listFolder(path ?? settings.folders[0] ?? ''); setFiles(result); setCurrentFolder(result.currentPath); } catch (err) { setError(errorMessage(err)); } };
  const addNetwork = async (event: FormEvent) => {
    event.preventDefault(); setNetworkResult(null);
    try { setSettings(await window.taskletDesktop.addNetworkGrant(host, Number(port))); await reload(); setHost(''); }
    catch (err) { setError(errorMessage(err)); }
  };
  const testNetwork = async (grant: LocalNetworkGrant) => {
    setWorking(true); setNetworkResult(null);
    try { const result = await window.taskletDesktop.testNetwork(grant.host, grant.port); setNetworkResult(`Connected to ${result.host}:${result.port} (${result.address}) in ${result.latencyMs} ms.`); await reload(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setWorking(false); }
  };
  const toggleScreen = async (enabled: boolean) => {
    try { setSettings(await window.taskletDesktop.setScreenCaptureEnabled(enabled)); setCapture(null); setScreens([]); await reload(); }
    catch (err) { setError(errorMessage(err)); }
  };
  const loadScreens = async () => {
    try { setScreens(await window.taskletDesktop.getScreenSources()); }
    catch (err) { setError(errorMessage(err)); }
  };
  const captureScreen = async (id: string) => {
    try { setCapture(await window.taskletDesktop.captureScreen(id)); await reload(); }
    catch (err) { setError(errorMessage(err)); }
  };

  return <div className="page-stack">
    <div className="page-intro"><div><div className="eyebrow">PERMISSIONS ARE OFF BY DEFAULT</div><h2>Local access</h2><p>Choose narrow, revocable grants for this desktop app.</p></div></div>
    <div className="notice notice-warning"><Shield size={17} /><span><b>Local-only permissions.</b> These grants do not expose your computer or network to Tasklet’s cloud agents. No unrestricted shell, background scanning, or whole-disk access is enabled.</span></div>

    <section className="access-card"><div className="access-card-heading"><div className="access-icon"><Folder size={19} /></div><div><h3>Files & folders</h3><p>Browse names in folders you explicitly select. Other paths stay blocked.</p></div><button className="secondary-button" onClick={() => void chooseFolder()}><FolderPlus size={15} /> Choose folder</button></div>
      {settings.folders.length === 0 ? <div className="empty-inline">No folders granted. Choose a folder to add a limited grant.</div> : <div className="grant-list">{settings.folders.map((folder) => <div className="grant-row" key={folder}><Folder size={16} /><span className="grant-name" title={folder}>{folder}</span><button className="small-action" onClick={() => void browse(folder)}>Browse</button><button className="small-action danger" aria-label="Remove folder grant" onClick={async () => { setSettings(await window.taskletDesktop.removeFolder(folder)); if (currentFolder === folder) setFiles(null); await reload(); }}>Remove</button></div>)}</div>}
      {files && <div className="file-browser"><div className="file-browser-path"><button className="text-button" disabled={currentFolder === files.root} onClick={() => { const parent = currentFolder.split(/[\\/]/).slice(0, -1).join('/'); void browse(parent); }}><ArrowDownToLine size={13} /> Up</button><span title={currentFolder}>{currentFolder}</span></div>{files.items.length === 0 ? <div className="empty-inline">This folder is empty.</div> : files.items.map((item) => <button key={item.path} className="file-row" disabled={item.kind !== 'folder'} onClick={() => void browse(item.path)}><span className={`file-item-icon ${item.kind}`}><Folder size={14} /></span><span>{item.name}</span>{item.kind === 'folder' && <ChevronRight size={14} />}</button>)}</div>}
    </section>

    <section className="access-card"><div className="access-card-heading"><div className="access-icon blue-bg"><Wifi size={19} /></div><div><h3>Network destinations</h3><p>Allow a specific hostname or IP and port. Tests only try a TCP connection.</p></div></div>
      <form className="network-form" onSubmit={(event) => void addNetwork(event)}><label><span>Host or IP</span><input value={host} onChange={(event) => setHost(event.target.value)} placeholder="192.168.1.20 or printer.local" required /></label><label className="port-field"><span>Port</span><input type="number" min="1" max="65535" value={port} onChange={(event) => setPort(event.target.value)} required /></label><button className="secondary-button" type="submit"><PlusIcon /> Add destination</button></form>
      {settings.network.length === 0 ? <div className="empty-inline">No network destinations approved.</div> : <div className="grant-list">{settings.network.map((grant) => <div className="grant-row" key={`${grant.host}:${grant.port}`}><Globe2 size={16} /><span className="grant-name">{grant.host}:{grant.port}</span><button className="small-action" disabled={working} onClick={() => void testNetwork(grant)}>{working ? 'Checking…' : 'Test connection'}</button><button className="small-action danger" onClick={async () => { setSettings(await window.taskletDesktop.removeNetworkGrant(grant.host, grant.port)); await reload(); }}>Remove</button></div>)}</div>}
      {networkResult && <div className="success-line"><Check size={14} />{networkResult}</div>}
    </section>

    <section className="access-card"><div className="access-card-heading"><div className="access-icon purple-bg"><Monitor size={19} /></div><div><h3>Screen capture</h3><p>Local preview only. Captures are neither saved nor sent anywhere.</p></div><label className="switch-label"><span>{settings.screenCaptureEnabled ? 'Enabled' : 'Off'}</span><input type="checkbox" checked={settings.screenCaptureEnabled} onChange={(event) => void toggleScreen(event.target.checked)} aria-label="Enable screen capture" /><span className="switch-track" /></label></div>
      {settings.screenCaptureEnabled && <div className="screen-section"><div className="screen-actions"><button className="secondary-button" onClick={() => void loadScreens()}><Monitor size={15} /> Choose a screen</button><span className="subtle-caption">Your OS may ask you to allow screen recording.</span></div>{screens.length > 0 && <div className="screen-grid">{screens.map((screen) => <button key={screen.id} className="screen-choice" onClick={() => void captureScreen(screen.id)}><img src={screen.thumbnail} alt="" /><span>{screen.name || 'Screen'}</span></button>)}</div>}{capture && <div className="capture-preview"><div className="capture-heading"><span><Check size={14} /> One-time preview</span><button className="text-button" onClick={() => setCapture(null)}>Close</button></div><img src={capture} alt="Captured screen preview" /></div>}</div>}
    </section>

    <section className="notice notice-subtle"><CircleHelp size={17} /><span>Command execution and input control are intentionally not enabled. Your desktop should never become a remote shell without a separate, auditable integration.</span><button className="text-button" onClick={() => void reload()}><RefreshCw size={14} /></button></section>
    <div className="local-audit-mini"><b>Recent permission events</b>{audit.slice(0, 3).map((entry) => <span key={`${entry.at}-${entry.action}`}>{entry.action} · {new Date(entry.at).toLocaleTimeString()}</span>)}</div>
  </div>;
}

function PlusIcon() { return <span className="plus-symbol">+</span>; }

function ActivityView({ audit, onRefresh }: { audit: AuditEntry[]; onRefresh: () => Promise<void> }) {
  return <div className="page-stack"><div className="page-intro"><div><div className="eyebrow">ON THIS DEVICE</div><h2>Activity log</h2><p>Local permission changes and access attempts. Sensitive file contents are never recorded.</p></div><button className="secondary-button" onClick={() => void onRefresh()}><RefreshCw size={15} /> Refresh</button></div>
    <section className="section-card audit-card"><div className="audit-header"><div><b>Recent events</b><span>{audit.length} retained locally</span></div><LockKeyhole size={17} /></div>
      {audit.length === 0 ? <div className="empty-inline">No local access activity yet.</div> : <div className="audit-list">{audit.map((entry) => <div className="audit-entry" key={`${entry.at}-${entry.action}`}><span className={`audit-icon ${entry.outcome}`}><Activity size={15} /></span><div className="audit-copy"><b>{entry.action}</b><span>{entry.detail}</span></div><time><Clock3 size={12} />{new Date(entry.at).toLocaleString()}</time></div>)}</div>}
    </section>
    <div className="notice notice-subtle"><LockKeyhole size={16} /><span>Activity log is stored on this device. It is not sent to Tasklet or uploaded to a server.</span></div>
  </div>;
}
