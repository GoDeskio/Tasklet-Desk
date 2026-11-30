export type DashboardTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export type DashboardToolRoles = {
  listAgents?: DashboardTool;
  startThread?: DashboardTool;
  listThreads?: DashboardTool;
  getThread?: DashboardTool;
  sendMessage?: DashboardTool;
};

export function findWorkspaceTools(tools?: DashboardTool[]): DashboardToolRoles;
export function categorizeTool(tool: DashboardTool): 'agents' | 'threads' | 'channels' | 'automations' | 'knowledge' | 'connections' | 'more';
export function toolsForView(tools: DashboardTool[] | undefined, view: string): DashboardTool[];
export function unpackResult(value: unknown): unknown;
export function recordsFromResult(value: unknown, kind: 'agents' | 'threads'): Record<string, unknown>[];
export function recordText(record: Record<string, unknown>, keys: string[]): string;
export function contextValues(tool: DashboardTool, context: { agent?: Record<string, unknown>; thread?: Record<string, unknown>; message?: string }): Record<string, string>;
