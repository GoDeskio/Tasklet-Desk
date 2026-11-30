import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet,
  Text, TextInput, View,
} from 'react-native';
import {
  clearSavedTaskletSession,
  connectTaskletAccount,
  hasSavedTaskletSession,
  type NativeTaskletSession,
  type NativeTool,
} from './native-tasklet';

type Palette = { bg: string; surface: string; border: string; text: string; muted: string; errorBg: string };
type Field = { name: string; type: string; description?: string; required: boolean; enum?: unknown[] };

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

export function NativeDashboard({ workspaceId, workspaceName, palette, onSignedOut }: {
  workspaceId: string;
  workspaceName: string;
  palette: Palette;
  onSignedOut?: () => void;
}) {
  const [session, setSession] = useState<NativeTaskletSession | null>(null);
  const [busy, setBusy] = useState<'connecting' | 'refreshing' | 'signing-out' | ''>('');
  const [error, setError] = useState('');
  const [hasCredentials, setHasCredentials] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<NativeTool | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState('');
  const [calling, setCalling] = useState(false);
  const fields = useMemo(() => getFields(selected ?? undefined), [selected]);
  const visibleTools = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const tools = session?.tools ?? [];
    return normalized ? tools.filter((tool) => `${tool.title ?? ''} ${tool.name} ${tool.description ?? ''}`.toLowerCase().includes(normalized)) : tools;
  }, [query, session?.tools]);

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

  const openTool = (tool: NativeTool) => {
    setSelected(tool); setResult('');
    const initial: Record<string, string> = {};
    for (const field of getFields(tool)) {
      if (field.type === 'object') initial[field.name] = '{}';
      else if (field.type === 'array') initial[field.name] = '[]';
      else if (field.type === 'boolean') initial[field.name] = 'false';
      else if (field.type === 'number' || field.type === 'integer') initial[field.name] = '0';
      else initial[field.name] = '';
    }
    setValues(initial);
  };

  const runTool = async () => {
    if (!session || !selected || calling) return;
    setCalling(true); setError(''); setResult('');
    try {
      const args: Record<string, unknown> = {};
      for (const field of fields) {
        const raw = values[field.name] ?? '';
        if (!raw && !field.required) continue;
        if (field.type === 'number' || field.type === 'integer') {
          const number = Number(raw);
          if (!Number.isFinite(number)) throw new Error(`${field.name} must be a valid number.`);
          args[field.name] = field.type === 'integer' ? Math.trunc(number) : number;
        } else if (field.type === 'boolean') args[field.name] = raw.toLowerCase() === 'true';
        else if (field.type === 'object' || field.type === 'array') {
          try { args[field.name] = JSON.parse(raw); } catch { throw new Error(`${field.name} must contain valid JSON.`); }
        } else args[field.name] = raw;
      }
      const response = await session.callTool(selected.name, args);
      setResult(displayResult(response));
    } catch (err) { setError(err instanceof Error ? err.message : 'That Tasklet action failed.'); }
    finally { setCalling(false); }
  };

  return <View style={styles.root}>
    <View style={[styles.intro, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={styles.introRow}>
        <View style={styles.mark}><Ionicons name="sparkles-outline" size={22} color="#102331" /></View>
        <View style={{ flex: 1 }}><Text style={[styles.eyebrow, { color: palette.muted }]}>NATIVE TASKLET CONNECTION</Text><Text style={[styles.title, { color: palette.text }]}>{session ? `Connected to ${workspaceName}` : 'Your agents, on mobile'}</Text></View>
        {session && <Pressable onPress={signOut} disabled={!!busy} accessibilityRole="button" accessibilityLabel="Sign out of this account on this device" style={styles.signOut}><Ionicons name="log-out-outline" size={18} color="#9C3841" /><Text style={styles.signOutText}>Sign out</Text></Pressable>}
      </View>
      <Text style={[styles.description, { color: palette.muted }]}>{session ? 'This workspace has its own OAuth credentials stored in the device secure store. Actions below come directly from the Tasklet MCP service.' : 'Sign in through Tasklet’s authorization service in your system browser. The app never asks you to enter a Tasklet or Google password here.'}</Text>
      {!session && <Pressable style={[styles.connectButton, busy && { opacity: 0.7 }]} onPress={() => void connect()} disabled={!!busy} accessibilityRole="button">
        {busy === 'connecting' ? <ActivityIndicator color="#102331" /> : <Ionicons name="key-outline" size={18} color="#102331" />}
        <Text style={styles.connectText}>{busy === 'connecting' ? 'Connecting securely…' : hasCredentials ? 'Reconnect this account' : 'Sign in to Tasklet'}</Text>
      </Pressable>}
      {session && <View style={styles.connectedLine}><View style={styles.connectedDot} /><Text style={[styles.connectedText, { color: palette.muted }]}>Connected · credentials stay in this account workspace</Text><Pressable style={styles.refreshButton} onPress={() => void refresh()} disabled={!!busy}><Ionicons name="refresh-outline" size={16} color={palette.text} /></Pressable></View>}
    </View>

    {error ? <View style={[styles.error, { backgroundColor: palette.errorBg }]}><Ionicons name="alert-circle-outline" size={18} color="#B73846" /><Text selectable style={[styles.errorText, { color: palette.text }]}>{error}</Text><Pressable onPress={() => setError('')}><Ionicons name="close" size={18} color={palette.muted} /></Pressable></View> : null}

    {session ? <>
      <View style={styles.sectionHeading}><View><Text style={[styles.sectionTitle, { color: palette.text }]}>Available Tasklet actions</Text><Text style={[styles.sectionSub, { color: palette.muted }]}>{session.tools.length} action{session.tools.length === 1 ? '' : 's'} exposed to this account</Text></View><View style={styles.mcpBadge}><Text style={styles.mcpBadgeText}>MCP</Text></View></View>
      {session.tools.length > 5 && <TextInput value={query} onChangeText={setQuery} placeholder="Find an action" placeholderTextColor={palette.muted} style={[styles.search, { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text }]} accessibilityLabel="Search Tasklet actions" />}
      {session.tools.length === 0 ? <View style={[styles.empty, { backgroundColor: palette.surface, borderColor: palette.border }]}><Ionicons name="cloud-offline-outline" size={25} color={palette.muted} /><Text style={[styles.cardTitle, { color: palette.text }]}>No actions returned</Text><Text style={[styles.cardBody, { color: palette.muted }]}>Refresh the list or check which agents this Tasklet connection is allowed to access.</Text></View> : <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {visibleTools.map((tool) => <Pressable key={tool.name} onPress={() => openTool(tool)} style={[styles.toolCard, { backgroundColor: palette.surface, borderColor: palette.border }]} accessibilityRole="button" accessibilityLabel={`Open ${tool.title ?? tool.name}`}>
          <View style={styles.toolIcon}><Ionicons name="flash-outline" size={19} color="#286C5D" /></View><View style={{ flex: 1 }}><Text style={[styles.cardTitle, { color: palette.text }]}>{tool.title || tool.name.replace(/[._-]+/g, ' ')}</Text><Text numberOfLines={3} style={[styles.cardBody, { color: palette.muted }]}>{tool.description || tool.name}</Text></View><Ionicons name="chevron-forward" size={17} color={palette.muted} />
        </Pressable>)}
        {visibleTools.length === 0 && <Text style={[styles.cardBody, { color: palette.muted, padding: 14 }]}>No actions match this search.</Text>}
      </ScrollView>}
      <Text style={[styles.disclosure, { color: palette.muted }]}>Tasklet actions use your account’s authorized agents and can consume credits. An agent may require additional approval. This native client does not reproduce every Tasklet website screen.</Text>
    </> : <View style={[styles.empty, { backgroundColor: palette.surface, borderColor: palette.border }]}><Ionicons name="shield-checkmark-outline" size={26} color="#529684" /><Text style={[styles.cardTitle, { color: palette.text }]}>Separate account workspace</Text><Text style={[styles.cardBody, { color: palette.muted }]}>Each workspace keeps its own sign-in tokens in the operating system’s secure storage. Switching workspaces does not share browser cookies. {hasCredentials ? 'Reconnect to restore this account.' : 'Sign in to connect an account.'}</Text></View>}

    <Modal transparent visible={!!selected} animationType="slide" onRequestClose={() => setSelected(null)}>
      <View style={styles.modalWrap}><Pressable style={styles.scrim} onPress={() => !calling && setSelected(null)} /><View style={[styles.modal, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <View style={styles.modalHeader}><View style={{ flex: 1 }}><Text style={[styles.modalTitle, { color: palette.text }]}>{selected?.title || selected?.name.replace(/[._-]+/g, ' ')}</Text><Text style={[styles.sectionSub, { color: palette.muted }]}>Tasklet action · review inputs before running</Text></View><Pressable onPress={() => !calling && setSelected(null)} accessibilityRole="button" accessibilityLabel="Close action"><Ionicons name="close-circle-outline" size={25} color={palette.muted} /></Pressable></View>
        {selected?.description ? <Text style={[styles.modalDescription, { color: palette.muted }]}>{selected.description}</Text> : null}
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ paddingBottom: 10 }}>
          {fields.length ? fields.map((field) => <View key={field.name} style={styles.field}><Text style={[styles.fieldLabel, { color: palette.text }]}>{field.name}{field.required ? ' *' : ''} <Text style={{ color: palette.muted, fontWeight: '500' }}>· {field.type}</Text></Text>{field.description ? <Text style={[styles.sectionSub, { color: palette.muted, marginBottom: 4 }]}>{field.description}</Text> : null}<TextInput value={values[field.name] ?? ''} onChangeText={(value) => setValues((prev) => ({ ...prev, [field.name]: value }))} placeholder={field.enum ? `One of: ${field.enum.join(', ')}` : field.type === 'object' || field.type === 'array' ? 'JSON value' : field.required ? 'Required' : 'Optional'} placeholderTextColor={palette.muted} keyboardType={field.type === 'number' || field.type === 'integer' ? 'decimal-pad' : 'default'} multiline={field.type === 'object' || field.type === 'array' || field.type === 'string'} style={[styles.input, { borderColor: palette.border, backgroundColor: palette.bg, color: palette.text }, (field.type === 'object' || field.type === 'array') && styles.jsonInput]} accessibilityLabel={field.name} /></View>) : <Text style={[styles.cardBody, { color: palette.muted }]}>This action does not list any input fields.</Text>}
        </ScrollView>
        {result ? <ScrollView style={[styles.result, { backgroundColor: palette.bg, borderColor: palette.border }]}><Text selectable style={[styles.resultText, { color: palette.text }]}>{result}</Text></ScrollView> : null}
        <Pressable style={[styles.connectButton, (calling || !!busy) && { opacity: 0.7 }]} onPress={() => void runTool()} disabled={calling || !!busy}>{calling ? <ActivityIndicator color="#102331" /> : <Ionicons name="play-outline" size={18} color="#102331" />}<Text style={styles.connectText}>{calling ? 'Running…' : result ? 'Run again' : 'Run action'}</Text></Pressable>
      </View></View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 14, gap: 12 },
  intro: { borderWidth: 1, borderRadius: 18, padding: 15 },
  introRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { width: 42, height: 42, borderRadius: 13, backgroundColor: '#A6E0CE', alignItems: 'center', justifyContent: 'center' },
  eyebrow: { fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
  title: { fontSize: 17, fontWeight: '800', marginTop: 3 },
  description: { fontSize: 12, lineHeight: 18, marginTop: 11 },
  connectButton: { marginTop: 13, backgroundColor: '#A6E0CE', minHeight: 44, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  connectText: { fontSize: 13, fontWeight: '800', color: '#102331' },
  signOut: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 7 },
  signOutText: { color: '#9C3841', fontSize: 11, fontWeight: '800' },
  connectedLine: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 11 },
  connectedDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#47B798' },
  connectedText: { flex: 1, fontSize: 11 },
  refreshButton: { padding: 7, borderRadius: 8 },
  error: { borderRadius: 11, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  errorText: { flex: 1, fontSize: 12, lineHeight: 17 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2 },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  sectionSub: { fontSize: 11, marginTop: 3 },
  mcpBadge: { backgroundColor: '#DBEEE8', borderRadius: 7, paddingHorizontal: 8, paddingVertical: 5 },
  mcpBadgeText: { color: '#286C5D', fontSize: 10, fontWeight: '900', letterSpacing: 0.7 },
  search: { minHeight: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 13 },
  list: { gap: 9, paddingBottom: 4 },
  toolCard: { borderWidth: 1, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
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
  input: { borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 9, minHeight: 40, fontSize: 13 },
  jsonInput: { minHeight: 76, textAlignVertical: 'top' },
  result: { maxHeight: 180, borderWidth: 1, borderRadius: 9, padding: 9 },
  resultText: { fontSize: 11, fontFamily: 'monospace', lineHeight: 16 },
});
