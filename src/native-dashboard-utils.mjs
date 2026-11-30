function normalizedToolText(tool) {
  return `${tool?.name ?? ''} ${tool?.title ?? ''} ${tool?.description ?? ''}`.toLowerCase().replace(/[_-]+/g, ' ');
}

function matchTool(tools, pattern) {
  return tools.find((tool) => pattern.test(normalizedToolText(tool)));
}

export function findWorkspaceTools(tools = []) {
  return {
    listAgents: matchTool(tools, /\b(list|browse|search)\b.*\bagents?\b|\bagents?\b.*\b(list|browse|search)\b/),
    startThread: matchTool(tools, /\b(start|create|new|delegate)\b.*\b(thread|task)\b|\b(thread|task)\b.*\b(start|create)\b/),
    listThreads: matchTool(tools, /\b(list|browse|search)\b.*\bthreads?\b|\bthreads?\b.*\b(list|browse|search)\b/),
    getThread: matchTool(tools, /\b(get|read|open|view)\b.*\bthreads?\b|\bthread\b.*\b(details|content)\b/),
    sendMessage: matchTool(tools, /\b(send|reply|follow.?up)\b.*\b(message|thread)\b|\bmessage\b.*\b(send|reply)\b/),
  };
}

export function categorizeTool(tool) {
  const text = normalizedToolText(tool);
  if (/\b(agent|delegate)\b/.test(text)) return 'agents';
  if (/\b(thread|conversation|chat|message|reply)\b/.test(text)) return 'threads';
  if (/\b(channel|slack|discord)\b/.test(text)) return 'channels';
  if (/\b(automations?|schedule|scheduled|trigger|workflows?)\b/.test(text)) return 'automations';
  if (/\b(knowledge|memory|document|upload|file|search knowledge)\b/.test(text)) return 'knowledge';
  if (/\b(connections?|integrations?|connect account|oauth)\b/.test(text)) return 'connections';
  return 'more';
}

export function toolsForView(tools = [], view) {
  if (view === 'actions') return tools;
  return tools.filter((tool) => categorizeTool(tool) === view);
}

export function unpackResult(value) {
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return value; }
  }
  if (!value || typeof value !== 'object') return value;
  if (value.structuredContent !== undefined) return unpackResult(value.structuredContent);
  if (Array.isArray(value.content)) {
    const text = value.content.filter((part) => part && typeof part === 'object' && typeof part.text === 'string').map((part) => part.text).join('\n');
    if (text) return unpackResult(text);
  }
  return value;
}

export function recordsFromResult(value, kind) {
  const payload = unpackResult(value);
  if (Array.isArray(payload)) return payload.filter((item) => item && typeof item === 'object');
  if (!payload || typeof payload !== 'object') return [];
  const keys = kind === 'agents' ? ['agents', 'items', 'results', 'data'] : ['threads', 'items', 'results', 'data'];
  for (const key of keys) {
    const candidate = payload[key];
    if (Array.isArray(candidate)) return candidate.filter((item) => item && typeof item === 'object');
    if (candidate && typeof candidate === 'object') {
      const nested = recordsFromResult(candidate, kind);
      if (nested.length) return nested;
    }
  }
  for (const candidate of Object.values(payload)) {
    if (Array.isArray(candidate)) {
      const items = candidate.filter((item) => item && typeof item === 'object');
      if (items.length) return items;
    }
  }
  return [];
}

export function recordText(record, keys) {
  for (const key of keys) if (typeof record?.[key] === 'string' && record[key]) return record[key];
  return '';
}

export function contextValues(tool, context) {
  const properties = tool?.inputSchema?.properties;
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return {};
  const values = {};
  const agentId = context.agent ? recordText(context.agent, ['agentId', 'agent_id', 'id', 'uuid']) : '';
  const agentName = context.agent ? recordText(context.agent, ['name', 'title', 'displayName', 'agentName']) : '';
  const threadId = context.thread ? recordText(context.thread, ['threadId', 'thread_id', 'id', 'uuid']) : '';
  for (const name of Object.keys(properties)) {
    const normalized = name.toLowerCase().replace(/[^a-z]/g, '');
    if (context.agent && (normalized.includes('agentid') || normalized === 'agent')) values[name] = normalized === 'agent' ? agentName : agentId;
    else if (context.agent && normalized === 'agentname') values[name] = agentName;
    else if (context.thread && (normalized.includes('threadid') || normalized.includes('conversationid'))) values[name] = threadId;
    else if (context.thread && normalized === 'thread') values[name] = threadId;
    else if (context.message !== undefined && /message|prompt|task|content|text|query|input/.test(normalized)) values[name] = context.message;
  }
  return values;
}
