import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, StyleSheet,
  Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import {
  clearSavedTaskletSession,
  connectTaskletAccount,
  hasSavedTaskletSession,
  type NativeTaskletSession,
  type NativeTool,
} from './native-tasklet';
import { buildNativeToolArguments } from './native-action-utils.mjs';
import { contextValues, findWorkspaceTools, recordText, recordsFromResult, toolsForView, unpackResult } from './native-dashboard-utils.mjs';

type Palette = { bg: string; surface: string; border: string; text: string; muted: string; errorBg: string };
type Field = { name: string; type: string; description?: string; required: boolean; enum?: unknown[] };
type WorkspaceView = 'home' | 'agents' | 'threads' | 'channels' | 'automations' | 'knowledge' | 'connections' | 'more' | 'actions';
type PinnedThread = { id: string; title: string };

const workspaceNavigation: { id: WorkspaceView; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'home', label: 'Home', icon: 'home-outline' },
  { id: 'agents', label: 'Agents', icon: 'people-outline' },
  { id: 'threads', label: 'Threads', icon: 'chatbubbles-outline' },
  { id: 'channels', label: 'Channels', icon: 'chatbox-ellipses-outline' },
  { id: 'automations', label: 'Automations', icon: 'flash-outline' },
  { id: 'knowledge', label: 'Knowledge', icon: 'library-outline' },
  { id: 'connections', label: 'Connections', icon: 'link-outline' },
  { id: 'more', label: 'More', icon: 'ellipsis-horizontal-circle-outline' },
  { id: 'actions', label: 'All actions', icon: 'grid-outline' },
];

function getFields(tool?: NativeTool): Field[] {
  const schema = tool?.inputSchema;
  if (!schema || typeof schema !== 'object') return [];
  const properties = schema.properties;
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return [];
  const required = Array.isArray(schema.required) ? schema.required : [];
  return Object.entries(properties as Record<string, unknown>).map(([name, value]) => {
    const property = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    return { name, type: typeof property.type === 'string' ? property.type : 'string', description: typeof property.description === 'string' ? property.description : undefined, required: required.includes(name), enum: Array.isArray(property.enum) ? property.enum : undefined };
  });
}

function displayResult(value: unknown) {
  let text: string;
  try { text = JSON.stringify(value, null, 2) ?? String(value); } catch { text = String(value); }
  return text.length > 7000 ? `${text.slice(0, 7000)}\n\n[Result shortened in this view]` : text;
}

export function NativeDashboard({ workspaceId, workspaceName, palette, onSignedOut, onAudit }: {
  workspaceId: string;
  workspaceName: string;
  palette: Palette;
  onSignedOut?: () => void;
  onAudit?: (action: string, outcome: 'allowed' | 'completed' | 'blocked' | 'failed', detail: string) => Promise<void>;
}) {
  const { width } = useWindowDimensions();
  const wideCards = width >= 1000;
  const [view, setView] = useState<WorkspaceView>('home');
  const [session, setSession] = useState<NativeTaskletSession | null>(null);
  const [busy, setBusy] = useState<'connecting' | 'refreshing' | 'signing-out' | ''>('');
  const [error, setError] = useState('');
  const [hasCredentials, setHasCredentials] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<NativeTool | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState('');
  const [calling, setCalling] = useState(false);
  const [surfaceKind, setSurfaceKind] = useState<'agents' | 'threads' | null>(null);
  const [surfaceResult, setSurfaceResult] = useState<unknown>(null);
  const [surfaceBusy, setSurfaceBusy] = useState(false);
  const [surfaceError, setSurfaceError] = useState('');
  const [pinnedThreads, setPinnedThreads] = useState<PinnedThread[]>([]);
  const fields = useMemo(() => getFields(selected ?? undefined), [selected]);
  const visibleTools = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const tools = toolsForView(session?.tools ?? [], view);
    return normalized ? tools.filter((tool) => `${tool.title ?? ''} ${tool.name} ${tool.description ?? ''}`.toLowerCase().includes(normalized)) : tools;
  }, [query, session?.tools, view]);
  const surfaceTools = useMemo(() => findWorkspaceTools(session?.tools ?? []), [session?.tools]);
  const surfaceRecords = surfaceKind ? recordsFromResult(surfaceResult, surfaceKind) : [];
  const visibleRecords = surfaceRecords.filter((record) => `${recordText(record, ['name', 'title', 'displayName', 'subject', 'id', 'threadId', 'agentId'])} ${recordText(record, ['description', 'summary', 'status'])}`.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    let cancelled = false;
    let activeSession: NativeTaskletSession | null = null;
    setSession(null); setError(''); setHasCredentials(false);
    void (async () => {
      try {
        const saved = await hasSavedTaskletSession(workspaceId);
        if (cancelled) return;
        setHasCredentials(saved);
        if (!saved) return;
        setBusy('connecting');
        const next = await connectTaskletAccount(workspaceId);
        activeSession = next;
        if (!cancelled) { setSession(next); setError(''); }
        else await next.close();
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not restore this account session.');
      } finally {
        if (!cancelled) setBusy('');
      }
    })();
    return () => {
      cancelled = true;
      if (activeSession) void activeSession.close();
    };
  }, [workspaceId]);

  useEffect(() => {
    let cancelled = false;
    setPinnedThreads([]);
    void AsyncStorage.getItem(`tbg:pinned-threads:v1:${workspaceId}`).then((raw) => {
      if (cancelled || !raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) setPinnedThreads(parsed.filter((item): item is PinnedThread => Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string')));
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [workspaceId]);

  useEffect(() => () => { if (session) void session.close(); }, [session]);

  const connect = async () => {
    if (busy) return;
    setBusy('connecting'); setError('');
    try {
      const next = await connectTaskletAccount(workspaceId);
      setSession(next); setHasCredentials(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect to Tasklet.');
    } finally { setBusy(''); }
  };

  const signOut = () => Alert.alert(
    'Sign out of this account on this device?',
    'The app will close this connection and erase its locally saved sign-in tokens for this workspace. This does not delete your Tasklet account or cloud work. Server-side access revocation is managed in Tasklet Settings → Connections.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => { void (async () => {
        setBusy('signing-out'); setError('');
        try {
          await session?.close();
          await clearSavedTaskletSession(workspaceId);
          setSession(null); setHasCredentials(false); setResult('');
          onSignedOut?.();
        } catch (err) { setError(err instanceof Error ? err.message : 'Sign-out could not finish.'); }
        finally { setBusy(''); }
      })(); } },
    ],
  );

  const refresh = async () => {
    if (!session || busy) return;
    setBusy('refreshing'); setError('');
    try { const tools = await session.refreshTools(); setSession({ ...session, tools }); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not refresh available actions.'); }
    finally { setBusy(''); }
  };

  const openTool = (tool: NativeTool, seededValues: Record<string, string> = {}) => {
    setSelected(tool); setResult('');
    const initial: Record<string, string> = {};
    for (const field of getFields(tool)) initial[field.name] = '';
    setValues({ ...initial, ...seededValues });
  };

  const loadCollection = async (kind: 'agents' | 'threads') => {
    if (!session || surfaceBusy) return;
    const tool = kind === 'agents' ? surfaceTools.listAgents : surfaceTools.listThreads;
    setView(kind);
    setQuery('');
    setSurfaceKind(kind);
    setSurfaceError('');
    setSurfaceResult(null);
    if (!tool) {
      setSurfaceError(`This Tasklet connection does not expose a ${kind === 'agents' ? 'list agents' : 'list threads'} action.`);
      return;
    }
    const required = getFields(tool).some((field) => field.required);
    if (required) { openTool(tool); return; }
    setSurfaceBusy(true);
    try {
      const response = await session.callTool(tool.name, {});
      if (response && typeof response === 'object' && 'isError' in response && response.isError === true) throw new Error(`Tasklet could not load ${kind}.`);
      const payload = unpackResult(response);
      setSurfaceResult(payload);
      await onAudit?.(`Tasklet action: ${tool.title || tool.name}`, 'completed', 'Remote list loaded; contents are not stored in the activity log.');
    } catch (err) {
      const message = err instanceof Error ? err.message : `Could not load ${kind}.`;
      setSurfaceError(message);
      await onAudit?.(`Tasklet action: ${tool.title || tool.name}`, 'failed', 'Remote list request failed; inputs and results are not logged.');
    } finally { setSurfaceBusy(false); }
  };

  const startForAgent = (agent: Record<string, unknown>) => {
    if (!surfaceTools.startThread) { setSurfaceError('This Tasklet connection does not expose a start-thread action.'); return; }
    openTool(surfaceTools.startThread, contextValues(surfaceTools.startThread, { agent }));
  };

  const openThread = (thread: Record<string, unknown>) => {
    if (!surfaceTools.getThread) { setSurfaceError('This Tasklet connection does not expose a thread detail action.'); return; }
    openTool(surfaceTools.getThread, contextValues(surfaceTools.getThread, { thread }));
  };

  const followUpThread = (thread: Record<string, unknown>) => {
    if (!surfaceTools.sendMessage) { setSurfaceError('This Tasklet connection does not expose a thread follow-up action.'); return; }
    openTool(surfaceTools.sendMessage, contextValues(surfaceTools.sendMessage, { thread, message: '' }));
  };

  const selectWorkspaceView = (next: WorkspaceView) => {
    setQuery('');
    setSurfaceError('');
    if (next === 'agents' || next === 'threads') { void loadCollection(next); return; }
    setView(next);
  };

  const startNewThread = () => {
    setSurfaceError('');
    if (!surfaceTools.startThread) { setSurfaceError('This Tasklet connection does not expose a start-thread action.'); return; }
    openTool(surfaceTools.startThread);
  };

  const togglePinnedThread = async (record: Record<string, unknown>, title: string) => {
    const id = recordText(record, ['threadId', 'thread_id', 'id', 'uuid']);
    if (!id) { setSurfaceError('This thread response has no stable ID to pin.'); return; }
    const exists = pinnedThreads.some((item) => item.id === id);
    const next = exists ? pinnedThreads.filter((item) => item.id !== id) : [{ id, title: title.slice(0, 100) }, ...pinnedThreads].slice(0, 50);
    setPinnedThreads(next);
    try { await AsyncStorage.setItem(`tbg:pinned-threads:v1:${workspaceId}`, JSON.stringify(next)); }
    catch { setPinnedThreads(pinnedThreads); setSurfaceError('Could not save the pinned thread on this device.'); }
  };

  const runTool = async () => {
    if (!session || !selected || calling) return;
    let args: Record<string, unknown>;
    try { args = buildNativeToolArguments(fields, values); }
    catch (err) { setError(err instanceof Error ? err.message : 'Review the action inputs.'); return; }
    setCalling(true); setError(''); setResult('');
    const actionLabel = (selected.title || selected.name).slice(0, 100);
    try {
      await onAudit?.(`Tasklet action: ${actionLabel}`, 'allowed', 'User confirmed this action; inputs and results are not logged.');
      const response = await session.callTool(selected.name, args);
      setResult(displayResult(response));
      const reportedError = Boolean(response && typeof response === 'object' && 'isError' in response && response.isError === true);
      if (reportedError) setError('Tasklet reported that the action did not complete; review the result below.');
      await onAudit?.(`Tasklet action: ${actionLabel}`, reportedError ? 'failed' : 'completed', reportedError ? 'Tasklet reported an action error; inputs and results are not logged.' : 'Remote action returned; inputs and results are not logged.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That Tasklet action failed.');
      await onAudit?.(`Tasklet action: ${actionLabel}`, 'failed', 'Action call failed; inputs and results are not logged.');
    }
    finally { setCalling(false); }
  };

  const confirmToolRun = () => {
    if (!selected || !session || calling) return;
    const label = selected.title || selected.name;
    Alert.alert(
      'Confirm Tasklet action',
      `Run “${label}” with the values shown? This sends the form to Tasklet. The app will not run it until you confirm. Tasklet may require a separate approval for some actions.`,
      [
        { text: 'Review more', style: 'cancel' },
        { text: 'Confirm & run', onPress: () => { void runTool(); } },
      ],
    );
  };

  const openHostedDashboard = async () => {
    try { await Linking.openURL('https://tasklet.ai/login'); }
    catch { setError('Could not open Tasklet in your browser. Check that a browser is available and try again.'); }
  };

  return <View style={styles.root}>
    <View style={[styles.intro, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={styles.introRow}>
        <View style={styles.mark}><Ionicons name="sparkles-outline" size={22} color="#102331" /></View>
        <View style={{ flex: 1 }}><Text style={[styles.eyebrow, { color: palette.muted }]}>NATIVE TASKLET CONNECTION</Text><Text style={[styles.title, { color: palette.text }]}>{session ? `Connected to ${workspaceName}` : 'Your agents, on mobile'}</Text></View>
        {session && <Pressable onPress={signOut} disabled={!!busy} accessibilityRole="button" accessibilityLabel="Sign out of this account on this device" style={styles.signOut}><Ionicons name="log-out-outline" size={18} color="#9C3841" /><Text style={styles.signOutText}>Sign out</Text></Pressable>}
      </View>
      <Text style={[styles.description, { color: palette.muted }]}>{session ? 'This workspace has its own OAuth credentials stored in the device secure store. Actions below come directly from the Tasklet MCP service.' : 'Sign in through Tasklet’s authorization service in your system browser. The app never asks you to enter a Tasklet or Google password here.'}</Text>
      <Pressable onPress={() => void openHostedDashboard()} style={[styles.browserLink, { borderColor: palette.border }]} accessibilityRole="link"><Ionicons name="open-outline" size={16} color={palette.text} /><Text style={[styles.browserLinkText, { color: palette.text }]}>Open full Tasklet dashboard in browser</Text><Ionicons name="chevron-forward" size={15} color={palette.muted} /></Pressable>
      <Text style={[styles.browserNote, { color: palette.muted }]}>The native dashboard is being built around the desktop navigation and the actions available to this account. Some sections can remain unavailable until Tasklet exposes their operations through MCP.</Text>
      {!session && <Pressable style={[styles.connectButton, busy && { opacity: 0.7 }]} onPress={() => void connect()} disabled={!!busy} accessibilityRole="button">
        {busy === 'connecting' ? <ActivityIndicator color="#102331" /> : <Ionicons name="key-outline" size={18} color="#102331" />}
        <Text style={styles.connectText}>{busy === 'connecting' ? 'Connecting securely…' : hasCredentials ? 'Reconnect this account' : 'Sign in to Tasklet'}</Text>
      </Pressable>}
      {session && <View style={styles.connectedLine}><View style={styles.connectedDot} /><Text style={[styles.connectedText, { color: palette.muted }]}>Connected · credentials stay in this account workspace</Text><Pressable style={styles.refreshButton} onPress={() => void refresh()} disabled={!!busy}><Ionicons name="refresh-outline" size={16} color={palette.text} /></Pressable></View>}
    </View>

    {error ? <View style={[styles.error, { backgroundColor: palette.errorBg }]}><Ionicons name="alert-circle-outline" size={18} color="#B73846" /><Text selectable style={[styles.errorText, { color: palette.text }]}>{error}</Text><Pressable onPress={() => setError('')}><Ionicons name="close" size={18} color={palette.muted} /></Pressable></View> : null}

    {session ? <>
      <View style={[styles.dashboardLayout, wideCards && styles.dashboardLayoutWide]}>
      <ScrollView horizontal={!wideCards} showsHorizontalScrollIndicator={false} style={[styles.workspaceNav, wideCards && styles.workspaceNavWide, { backgroundColor: palette.surface, borderColor: palette.border }]} contentContainerStyle={wideCards && styles.workspaceNavContentWide}>
        <Pressable onPress={startNewThread} accessibilityRole="button" style={styles.newThreadButton}><Ionicons name="create-outline" size={17} color="#102331" /><Text style={styles.newThreadText}>New thread</Text></Pressable>
        {workspaceNavigation.map(({ id, label, icon }) => <Pressable key={id} onPress={() => selectWorkspaceView(id)} accessibilityRole="tab" accessibilityState={{ selected: view === id }} style={[styles.workspaceTab, wideCards && styles.workspaceTabWide, view === id && styles.workspaceTabActive]}><Ionicons name={icon} size={16} color={view === id ? '#102331' : palette.muted} /><Text numberOfLines={1} style={[styles.workspaceTabText, { color: view === id ? '#102331' : palette.muted }]}>{label}</Text></Pressable>)}
        {wideCards && <><View style={[styles.navDivider, { borderColor: palette.border }]} /><Text style={[styles.navSectionLabel, { color: palette.muted }]}>PINNED</Text>{pinnedThreads.length ? pinnedThreads.map((item) => <Pressable key={item.id} onPress={() => openThread({ id: item.id, threadId: item.id, title: item.title })} style={styles.pinnedItem}><Ionicons name="bookmark-outline" size={14} color={palette.muted} /><Text numberOfLines={1} style={[styles.pinnedLabel, { color: palette.text }]}>{item.title}</Text></Pressable>) : <Text style={[styles.navEmpty, { color: palette.muted }]}>No pins yet</Text>}<Text style={[styles.navSectionLabel, { color: palette.muted }]}>THREADS</Text><Pressable onPress={() => selectWorkspaceView('threads')} style={styles.pinnedItem}><Ionicons name="chatbubbles-outline" size={14} color={palette.muted} /><Text style={[styles.pinnedLabel, { color: palette.text }]}>Browse your threads</Text></Pressable></>}
      </ScrollView>
      <View style={styles.workspaceMain}>
      {surfaceError ? <View style={[styles.error, { backgroundColor: palette.errorBg }]}><Ionicons name="alert-circle-outline" size={17} color="#B73846" /><Text style={[styles.errorText, { color: palette.text }]}>{surfaceError}</Text><Pressable onPress={() => setSurfaceError('')}><Ionicons name="close" size={17} color={palette.muted} /></Pressable></View> : null}

      {view === 'home' && <ScrollView contentContainerStyle={styles.homeContent}>
        <View style={[styles.homeHero, { backgroundColor: palette.surface, borderColor: palette.border }]}><Text style={[styles.eyebrow, { color: palette.muted }]}>TASKLETS BY: GODESK</Text><Text style={[styles.homeTitle, { color: palette.text }]}>Your Tasklet workspace</Text><Text style={[styles.cardBody, { color: palette.muted }]}>Start work with an authorized agent, return to a thread, or open the full action catalog.</Text></View>
        <View style={[styles.homeGrid, wideCards && styles.homeGridWide]}>
          {surfaceTools.startThread && <Pressable onPress={() => openTool(surfaceTools.startThread!)} style={[styles.homeTile, wideCards && styles.homeTileWide, { backgroundColor: palette.surface, borderColor: palette.border }]}><View style={styles.toolIcon}><Ionicons name="add-outline" size={19} color="#286C5D" /></View><View style={{ flex: 1 }}><Text style={[styles.cardTitle, { color: palette.text }]}>Start a thread</Text><Text style={[styles.cardBody, { color: palette.muted }]}>Give an authorized agent a task.</Text></View><Ionicons name="chevron-forward" size={17} color={palette.muted} /></Pressable>}
          <Pressable onPress={() => void loadCollection('agents')} style={[styles.homeTile, wideCards && styles.homeTileWide, { backgroundColor: palette.surface, borderColor: palette.border }]}><View style={styles.toolIcon}><Ionicons name="people-outline" size={19} color="#286C5D" /></View><View style={{ flex: 1 }}><Text style={[styles.cardTitle, { color: palette.text }]}>Browse agents</Text><Text style={[styles.cardBody, { color: palette.muted }]}>See agents this connection can access.</Text></View><Ionicons name="chevron-forward" size={17} color={palette.muted} /></Pressable>
          <Pressable onPress={() => void loadCollection('threads')} style={[styles.homeTile, wideCards && styles.homeTileWide, { backgroundColor: palette.surface, borderColor: palette.border }]}><View style={styles.toolIcon}><Ionicons name="chatbubbles-outline" size={19} color="#286C5D" /></View><View style={{ flex: 1 }}><Text style={[styles.cardTitle, { color: palette.text }]}>Recent threads</Text><Text style={[styles.cardBody, { color: palette.muted }]}>Find and continue available work.</Text></View><Ionicons name="chevron-forward" size={17} color={palette.muted} /></Pressable>
          <Pressable onPress={() => setView('actions')} style={[styles.homeTile, wideCards && styles.homeTileWide, { backgroundColor: palette.surface, borderColor: palette.border }]}><View style={styles.toolIcon}><Ionicons name="grid-outline" size={19} color="#286C5D" /></View><View style={{ flex: 1 }}><Text style={[styles.cardTitle, { color: palette.text }]}>All actions</Text><Text style={[styles.cardBody, { color: palette.muted }]}>{session.tools.length} action{session.tools.length === 1 ? '' : 's'} available to this account.</Text></View><Ionicons name="chevron-forward" size={17} color={palette.muted} /></Pressable>
        </View>
        <Text style={[styles.disclosure, { color: palette.muted }]}>The agent and thread views use the live actions enabled for this account. Tasklet may require extra approval for agent work.</Text>
      </ScrollView>}

      {(view === 'agents' || view === 'threads') && <ScrollView contentContainerStyle={styles.pageSection}>
        <View style={styles.sectionHeading}><View><Text style={[styles.sectionTitle, { color: palette.text }]}>{view === 'agents' ? 'Agents you can use' : 'Your threads'}</Text><Text style={[styles.sectionSub, { color: palette.muted }]}>{view === 'agents' ? 'Access follows the agents selected during sign-in.' : 'Threads are loaded from the connected Tasklet account.'}</Text></View><Pressable onPress={() => void loadCollection(view)} disabled={surfaceBusy} style={styles.refreshButton} accessibilityRole="button" accessibilityLabel={`Refresh ${view}`}><Ionicons name="refresh-outline" size={18} color={palette.text} /></Pressable></View>
        {surfaceBusy ? <View style={[styles.empty, { backgroundColor: palette.surface, borderColor: palette.border }]}><ActivityIndicator color="#529684" /><Text style={[styles.cardBody, { color: palette.muted }]}>Loading {view}…</Text></View> : null}
        {!surfaceBusy && surfaceResult === null && !surfaceError ? <Pressable onPress={() => void loadCollection(view)} style={[styles.empty, { backgroundColor: palette.surface, borderColor: palette.border }]}><Ionicons name={view === 'agents' ? 'people-outline' : 'chatbubbles-outline'} size={25} color="#529684" /><Text style={[styles.cardTitle, { color: palette.text, marginTop: 8 }]}>Load {view}</Text><Text style={[styles.cardBody, { color: palette.muted }]}>Fetch the current list from Tasklet.</Text></Pressable> : null}
        {!surfaceBusy && surfaceResult !== null && visibleRecords.map((record, index) => {
          const name = recordText(record, ['name', 'title', 'displayName', 'agentName', 'threadTitle', 'subject']) || recordText(record, ['id', 'threadId', 'agentId']) || `${view === 'agents' ? 'Agent' : 'Thread'} ${index + 1}`;
          const detail = recordText(record, ['description', 'summary', 'status', 'updatedAt', 'createdAt']);
          return <View key={`${name}-${index}`} style={[styles.entityCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <View style={styles.entityHeader}><View style={styles.toolIcon}><Ionicons name={view === 'agents' ? 'person-outline' : 'chatbubble-outline'} size={18} color="#286C5D" /></View><View style={{ flex: 1 }}><Text style={[styles.cardTitle, { color: palette.text }]}>{name}</Text>{detail ? <Text numberOfLines={2} style={[styles.cardBody, { color: palette.muted }]}>{detail}</Text> : null}</View></View>
            <View style={styles.entityActions}>{view === 'agents' && surfaceTools.startThread ? <Pressable onPress={() => startForAgent(record)} style={styles.compactAction}><Ionicons name="add-outline" size={15} color="#102331" /><Text style={styles.compactActionText}>Start thread</Text></Pressable> : null}{view === 'threads' && surfaceTools.getThread ? <Pressable onPress={() => openThread(record)} style={styles.compactAction}><Ionicons name="open-outline" size={15} color="#102331" /><Text style={styles.compactActionText}>Open</Text></Pressable> : null}{view === 'threads' && surfaceTools.sendMessage ? <Pressable onPress={() => followUpThread(record)} style={styles.compactAction}><Ionicons name="chatbubble-ellipses-outline" size={15} color="#102331" /><Text style={styles.compactActionText}>Follow up</Text></Pressable> : null}{view === 'threads' ? <Pressable onPress={() => void togglePinnedThread(record, name)} style={styles.compactAction}><Ionicons name={pinnedThreads.some((item) => item.id === recordText(record, ['threadId', 'thread_id', 'id', 'uuid'])) ? 'bookmark' : 'bookmark-outline'} size={15} color="#102331" /><Text style={styles.compactActionText}>{pinnedThreads.some((item) => item.id === recordText(record, ['threadId', 'thread_id', 'id', 'uuid'])) ? 'Unpin' : 'Pin'}</Text></Pressable> : null}</View>
          </View>;
        })}
        {!surfaceBusy && surfaceResult !== null && visibleRecords.length === 0 ? <View style={[styles.empty, { backgroundColor: palette.surface, borderColor: palette.border }]}><Text style={[styles.cardBody, { color: palette.muted }]}>{surfaceRecords.length ? 'No results match this search.' : displayResult(surfaceResult)}</Text></View> : null}
        {surfaceRecords.length > 0 && <TextInput value={query} onChangeText={setQuery} placeholder={`Search ${view}`} placeholderTextColor={palette.muted} style={[styles.search, { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text }]} accessibilityLabel={`Search ${view}`} />}
      </ScrollView>}

      {view !== 'home' && view !== 'agents' && view !== 'threads' && <>
        <View style={styles.sectionHeading}><View><Text style={[styles.sectionTitle, { color: palette.text }]}>{view === 'actions' ? 'Available Tasklet actions' : workspaceNavigation.find((item) => item.id === view)?.label}</Text><Text style={[styles.sectionSub, { color: palette.muted }]}>{view === 'actions' ? `${session.tools.length} action${session.tools.length === 1 ? '' : 's'} exposed to this account` : `${visibleTools.length} related action${visibleTools.length === 1 ? '' : 's'} exposed to this account`}</Text></View><View style={styles.mcpBadge}><Text style={styles.mcpBadgeText}>MCP</Text></View></View>
        {visibleTools.length > 5 && <TextInput value={query} onChangeText={setQuery} placeholder={`Find ${view === 'actions' ? 'an action' : `a ${view} action`}`} placeholderTextColor={palette.muted} style={[styles.search, { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text }]} accessibilityLabel={`Search ${view} actions`} />}
        {view === 'actions' && session.tools.length === 0 ? <View style={[styles.empty, { backgroundColor: palette.surface, borderColor: palette.border }]}><Ionicons name="cloud-offline-outline" size={25} color={palette.muted} /><Text style={[styles.cardTitle, { color: palette.text }]}>No actions returned</Text><Text style={[styles.cardBody, { color: palette.muted }]}>Refresh the list or check which agents this Tasklet connection is allowed to access.</Text></View> : visibleTools.length === 0 ? <View style={[styles.empty, { backgroundColor: palette.surface, borderColor: palette.border }]}><Ionicons name="information-circle-outline" size={25} color={palette.muted} /><Text style={[styles.cardTitle, { color: palette.text, marginTop: 8 }]}>Not exposed in this connection</Text><Text style={[styles.cardBody, { color: palette.muted }]}>Tasklet has not provided native actions for this area to this signed-in account. When supported operations are exposed, they will appear here automatically. Nothing is simulated or sent elsewhere.</Text></View> : <ScrollView contentContainerStyle={[styles.list, wideCards && styles.toolGrid]} keyboardShouldPersistTaps="handled">
          {visibleTools.map((tool) => <Pressable key={tool.name} onPress={() => openTool(tool)} style={[styles.toolCard, wideCards && styles.toolCardWide, { backgroundColor: palette.surface, borderColor: palette.border }]} accessibilityRole="button" accessibilityLabel={`Open ${tool.title ?? tool.name}`}>
            <View style={styles.toolIcon}><Ionicons name="flash-outline" size={19} color="#286C5D" /></View><View style={{ flex: 1 }}><Text style={[styles.cardTitle, { color: palette.text }]}>{tool.title || tool.name.replace(/[._-]+/g, ' ')}</Text><Text numberOfLines={3} style={[styles.cardBody, { color: palette.muted }]}>{tool.description || tool.name}</Text></View><Ionicons name="chevron-forward" size={17} color={palette.muted} />
          </Pressable>)}
        </ScrollView>}
        <Text style={[styles.disclosure, { color: palette.muted }]}>Tasklet actions use your account’s authorized agents and can consume credits. An agent may require additional approval. Some hosted Tasklet features are not currently exposed by the connected MCP action set.</Text>
      </>}
      </View></View>
    </> : <View style={[styles.empty, { backgroundColor: palette.surface, borderColor: palette.border }]}><Ionicons name="shield-checkmark-outline" size={26} color="#529684" /><Text style={[styles.cardTitle, { color: palette.text }]}>Separate account workspace</Text><Text style={[styles.cardBody, { color: palette.muted }]}>Each workspace keeps its own sign-in tokens in the operating system’s secure storage. Switching workspaces does not share browser cookies. {hasCredentials ? 'Reconnect to restore this account.' : 'Sign in to connect an account.'}</Text></View>}

    <Modal transparent visible={!!selected} animationType="slide" onRequestClose={() => setSelected(null)}>
      <View style={styles.modalWrap}><Pressable style={styles.scrim} onPress={() => !calling && setSelected(null)} /><View style={[styles.modal, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <View style={styles.modalHeader}><View style={{ flex: 1 }}><Text style={[styles.modalTitle, { color: palette.text }]}>{selected?.title || selected?.name.replace(/[._-]+/g, ' ')}</Text><Text style={[styles.sectionSub, { color: palette.muted }]}>Tasklet action · review inputs before running</Text></View><Pressable onPress={() => !calling && setSelected(null)} accessibilityRole="button" accessibilityLabel="Close action"><Ionicons name="close-circle-outline" size={25} color={palette.muted} /></Pressable></View>
        {selected?.description ? <Text style={[styles.modalDescription, { color: palette.muted }]}>{selected.description}</Text> : null}
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ paddingBottom: 10 }}>
          {fields.length ? fields.map((field) => {
            const primitiveOptions = Array.isArray(field.enum) && field.enum.every((option) => ['string', 'number', 'boolean'].includes(typeof option));
            const options = field.type === 'boolean' ? ['true', 'false'] : primitiveOptions ? field.enum!.map(String) : [];
            return <View key={field.name} style={styles.field}>
              <Text style={[styles.fieldLabel, { color: palette.text }]}>{field.name}{field.required ? ' *' : ''} <Text style={{ color: palette.muted, fontWeight: '500' }}>· {field.type}</Text></Text>
              {field.description ? <Text style={[styles.sectionSub, { color: palette.muted, marginBottom: 4 }]}>{field.description}</Text> : null}
              {options.length ? <View style={styles.choices}>
                {options.map((option) => <Pressable key={option} onPress={() => setValues((prev) => ({ ...prev, [field.name]: option }))} accessibilityRole="button" accessibilityState={{ selected: values[field.name] === option }} style={[styles.choice, { borderColor: palette.border, backgroundColor: values[field.name] === option ? '#A6E0CE' : palette.bg }]}><Text style={{ color: values[field.name] === option ? '#102331' : palette.text, fontWeight: '700', fontSize: 12 }}>{option}</Text></Pressable>)}
                {!field.required && values[field.name] ? <Pressable onPress={() => setValues((prev) => ({ ...prev, [field.name]: '' }))} style={styles.clearChoice}><Text style={{ color: palette.muted, fontSize: 11 }}>Clear</Text></Pressable> : null}
              </View> : <TextInput value={values[field.name] ?? ''} onChangeText={(value) => setValues((prev) => ({ ...prev, [field.name]: value }))} placeholder={field.enum ? `Enter one of: ${field.enum.join(', ')}` : field.type === 'object' || field.type === 'array' ? 'JSON value' : field.required ? 'Required' : 'Optional'} placeholderTextColor={palette.muted} keyboardType={field.type === 'number' || field.type === 'integer' ? 'decimal-pad' : 'default'} multiline={field.type === 'object' || field.type === 'array' || field.type === 'string'} style={[styles.input, { borderColor: palette.border, backgroundColor: palette.bg, color: palette.text }, (field.type === 'object' || field.type === 'array') && styles.jsonInput]} accessibilityLabel={field.name} />}
            </View>;
          }) : <Text style={[styles.cardBody, { color: palette.muted }]}>This action does not list any input fields.</Text>}
        </ScrollView>
        {result ? <ScrollView style={[styles.result, { backgroundColor: palette.bg, borderColor: palette.border }]}><Text selectable style={[styles.resultText, { color: palette.text }]}>{result}</Text></ScrollView> : null}
        <Pressable style={[styles.connectButton, (calling || !!busy) && { opacity: 0.7 }]} onPress={confirmToolRun} disabled={calling || !!busy}>{calling ? <ActivityIndicator color="#102331" /> : <Ionicons name="play-outline" size={18} color="#102331" />}<Text style={styles.connectText}>{calling ? 'Running…' : result ? 'Review & run again' : 'Review & run action'}</Text></Pressable>
      </View></View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 14, gap: 12 },
  dashboardLayout: { flex: 1, minHeight: 0, gap: 10 },
  dashboardLayoutWide: { flexDirection: 'row', alignItems: 'stretch' },
  intro: { borderWidth: 1, borderRadius: 18, padding: 15 },
  introRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { width: 42, height: 42, borderRadius: 13, backgroundColor: '#A6E0CE', alignItems: 'center', justifyContent: 'center' },
  eyebrow: { fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
  title: { fontSize: 17, fontWeight: '800', marginTop: 3 },
  description: { fontSize: 12, lineHeight: 18, marginTop: 11 },
  browserLink: { marginTop: 11, minHeight: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7 },
  browserLinkText: { flex: 1, fontSize: 11, fontWeight: '800' },
  browserNote: { fontSize: 10, lineHeight: 14, marginTop: 5 },
  connectButton: { marginTop: 13, backgroundColor: '#A6E0CE', minHeight: 44, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  connectText: { fontSize: 13, fontWeight: '800', color: '#102331' },
  signOut: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 7 },
  signOutText: { color: '#9C3841', fontSize: 11, fontWeight: '800' },
  connectedLine: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 11 },
  connectedDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#47B798' },
  connectedText: { flex: 1, fontSize: 11 },
  refreshButton: { padding: 7, borderRadius: 8 },
  workspaceNav: { maxHeight: 52, flexGrow: 0, borderWidth: 1, borderRadius: 12, padding: 4 },
  workspaceNavWide: { width: 184, maxHeight: '100%', flexGrow: 0, flexShrink: 0, borderRadius: 13, marginRight: 2 },
  workspaceNavContentWide: { flexDirection: 'column', alignItems: 'stretch', gap: 3, paddingBottom: 10 },
  workspaceMain: { flex: 1, minWidth: 0, gap: 10 },
  newThreadButton: { minWidth: 112, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 9, backgroundColor: '#A6E0CE' },
  newThreadText: { color: '#102331', fontSize: 10, fontWeight: '900' },
  workspaceTab: { minWidth: 83, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 8, borderRadius: 9 },
  workspaceTabWide: { minWidth: 0, justifyContent: 'flex-start', paddingHorizontal: 11 },
  workspaceTabActive: { backgroundColor: '#B8EBDC' },
  workspaceTabText: { fontSize: 10, fontWeight: '800' },
  navDivider: { width: '100%', borderTopWidth: StyleSheet.hairlineWidth, marginVertical: 9 },
  navSectionLabel: { fontSize: 9, letterSpacing: 1, fontWeight: '900', paddingHorizontal: 10, paddingTop: 7 },
  navEmpty: { fontSize: 11, paddingHorizontal: 10, paddingVertical: 7 },
  pinnedItem: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, borderRadius: 8 },
  pinnedLabel: { flex: 1, fontSize: 11, fontWeight: '600' },
  homeContent: { gap: 11, paddingBottom: 10 },
  homeHero: { borderWidth: 1, borderRadius: 15, padding: 17 },
  homeTitle: { fontSize: 22, lineHeight: 28, fontWeight: '800', marginTop: 6 },
  homeGrid: { gap: 9 },
  homeGridWide: { flexDirection: 'row', flexWrap: 'wrap' },
  homeTile: { minHeight: 80, borderWidth: 1, borderRadius: 13, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  homeTileWide: { width: '48%' },
  pageSection: { gap: 10, paddingBottom: 14 },
  entityCard: { borderWidth: 1, borderRadius: 13, padding: 12, gap: 10 },
  entityHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  entityActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  compactAction: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 34, paddingHorizontal: 10, borderRadius: 9, backgroundColor: '#A6E0CE' },
  compactActionText: { color: '#102331', fontWeight: '800', fontSize: 11 },
  error: { borderRadius: 11, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  errorText: { flex: 1, fontSize: 12, lineHeight: 17 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2 },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  sectionSub: { fontSize: 11, marginTop: 3 },
  mcpBadge: { backgroundColor: '#DBEEE8', borderRadius: 7, paddingHorizontal: 8, paddingVertical: 5 },
  mcpBadgeText: { color: '#286C5D', fontSize: 10, fontWeight: '900', letterSpacing: 0.7 },
  search: { minHeight: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 13 },
  list: { gap: 9, paddingBottom: 4 },
  toolGrid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch' },
  toolCard: { borderWidth: 1, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  toolCardWide: { width: '48%', minHeight: 92 },
  toolIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#D8F0E9', alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 14, fontWeight: '800' },
  cardBody: { fontSize: 12, lineHeight: 18, marginTop: 4 },
  empty: { borderWidth: 1, borderRadius: 14, padding: 18, alignItems: 'center' },
  disclosure: { fontSize: 10, lineHeight: 15, paddingHorizontal: 2 },
  modalWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0005' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: '#0006' },
  modal: { maxHeight: '92%', minHeight: '50%', borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, padding: 17, paddingBottom: 26, gap: 10 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalDescription: { fontSize: 12, lineHeight: 18 },
  field: { marginTop: 7 },
  fieldLabel: { fontSize: 12, fontWeight: '800', marginBottom: 5 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderRadius: 9, minWidth: 70, alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 13 },
  clearChoice: { alignSelf: 'center', padding: 8 },
  input: { borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 9, minHeight: 40, fontSize: 13 },
  jsonInput: { minHeight: 76, textAlignVertical: 'top' },
  result: { maxHeight: 180, borderWidth: 1, borderRadius: 9, padding: 9 },
  resultText: { fontSize: 11, fontFamily: 'monospace', lineHeight: 16 },
});
