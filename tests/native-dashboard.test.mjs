import test from 'node:test';
import assert from 'node:assert/strict';
import { categorizeTool, contextValues, findWorkspaceTools, recordsFromResult, toolsForView, unpackResult } from '../src/native-dashboard-utils.mjs';

const tools = [
  { name: 'list_agents', title: 'List agents' },
  { name: 'start_thread', title: 'Start thread' },
  { name: 'list_threads', title: 'List threads' },
  { name: 'get_thread', title: 'Read thread' },
  { name: 'send_message', title: 'Send message' },
];

test('recognizes native agent and thread surfaces from MCP action metadata', () => {
  const roles = findWorkspaceTools(tools);
  assert.equal(roles.listAgents.name, 'list_agents');
  assert.equal(roles.startThread.name, 'start_thread');
  assert.equal(roles.listThreads.name, 'list_threads');
  assert.equal(roles.getThread.name, 'get_thread');
  assert.equal(roles.sendMessage.name, 'send_message');
});

test('groups dashboard actions into real capability areas without inventing operations', () => {
  const catalog = [
    ...tools,
    { name: 'list_automations', title: 'List scheduled automations' },
    { name: 'search_knowledge', title: 'Search knowledge base' },
    { name: 'list_connections', title: 'List connected integrations' },
    { name: 'get_account_usage', title: 'Get account usage' },
  ];
  assert.equal(categorizeTool(catalog[5]), 'automations');
  assert.equal(categorizeTool(catalog[6]), 'knowledge');
  assert.equal(categorizeTool(catalog[7]), 'connections');
  assert.equal(categorizeTool(catalog[8]), 'more');
  assert.deepEqual(toolsForView(catalog, 'automations').map((tool) => tool.name), ['list_automations']);
  assert.equal(toolsForView(catalog, 'actions').length, catalog.length);
});

test('unwraps MCP text and structured results into agent/thread cards', () => {
  const response = { content: [{ type: 'text', text: JSON.stringify({ agents: [{ id: 'agent-1', name: 'Research' }] }) }] };
  assert.deepEqual(recordsFromResult(response, 'agents'), [{ id: 'agent-1', name: 'Research' }]);
  assert.deepEqual(unpackResult({ structuredContent: { threads: [{ id: 'thread-1', title: 'Launch plan' }] } }), { threads: [{ id: 'thread-1', title: 'Launch plan' }] });
  assert.deepEqual(recordsFromResult({ data: { items: [{ threadId: 'thread-2' }] } }, 'threads'), [{ threadId: 'thread-2' }]);
});

test('prefills only schema fields that match the selected agent or thread context', () => {
  const start = { name: 'start_thread', inputSchema: { properties: { agent_id: { type: 'string' }, prompt: { type: 'string' } } } };
  const reply = { name: 'send_message', inputSchema: { properties: { thread_id: { type: 'string' }, message: { type: 'string' } } } };
  assert.deepEqual(contextValues(start, { agent: { id: 'agent-7', name: 'Writer' } }), { agent_id: 'agent-7' });
  assert.deepEqual(contextValues(reply, { thread: { id: 'thread-8' }, message: 'Continue the draft' }), { thread_id: 'thread-8', message: 'Continue the draft' });
});
