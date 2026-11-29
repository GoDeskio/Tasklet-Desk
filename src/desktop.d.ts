interface TaskletTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

interface LocalNetworkGrant { host: string; port: number; addedAt: string }
interface LocalSettings { folders: string[]; network: LocalNetworkGrant[]; screenCaptureEnabled: boolean }
interface AuditEntry { at: string; action: string; outcome: 'allowed' | 'denied' | 'completed' | 'failed'; detail: string }
interface ScreenSource { id: string; name: string; thumbnail: string }
interface WorkspaceSummary { id: string; name: string; active: boolean }
interface DesktopUpdateState { status: 'checking' | 'available' | 'downloading' | 'downloaded' | 'current' | 'error' | 'manual' | 'disabled'; version?: string; percent?: number; message: string }

interface Window {
  taskletDesktop: {
    connectTasklet: () => Promise<{ connected: boolean; endpoint: string; tools: TaskletTool[] }>;
    disconnectTasklet: () => Promise<{ disconnected: boolean }>;
    listTaskletTools: () => Promise<TaskletTool[]>;
    callTaskletTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    openTaskletDashboard: () => Promise<{ opened: boolean }>;
    getAppInfo: () => Promise<{ version: string; storageMode: 'os-encrypted' | 'session-only' }>;
    listWorkspaces: () => Promise<WorkspaceSummary[]>;
    createWorkspace: (name: string) => Promise<WorkspaceSummary[]>;
    renameWorkspace: (id: string, name: string) => Promise<WorkspaceSummary[]>;
    activateWorkspace: (id: string) => Promise<WorkspaceSummary[]>;
    removeWorkspace: (id: string) => Promise<WorkspaceSummary[]>;
    getUpdateState: () => Promise<DesktopUpdateState>;
    checkForUpdates: () => Promise<DesktopUpdateState>;
    downloadUpdate: () => Promise<DesktopUpdateState>;
    installUpdate: () => Promise<{ started: boolean }>;
    onUpdateState: (callback: (state: DesktopUpdateState) => void) => () => void;
    getLocalSettings: () => Promise<LocalSettings>;
    chooseFolder: () => Promise<LocalSettings>;
    removeFolder: (folder: string) => Promise<LocalSettings>;
    listFolder: (path: string) => Promise<{ currentPath: string; root: string; items: { name: string; kind: 'folder' | 'file' | 'other'; path: string }[] }>;
    addNetworkGrant: (host: string, port: number) => Promise<LocalSettings>;
    removeNetworkGrant: (host: string, port: number) => Promise<LocalSettings>;
    testNetwork: (host: string, port: number) => Promise<{ host: string; port: number; address: string; latencyMs: number }>;
    setScreenCaptureEnabled: (enabled: boolean) => Promise<LocalSettings>;
    getScreenSources: () => Promise<ScreenSource[]>;
    captureScreen: (id: string) => Promise<string>;
    getAuditLog: () => Promise<AuditEntry[]>;
  };
}
