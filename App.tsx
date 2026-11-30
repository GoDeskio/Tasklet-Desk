import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState, useAudioPlayer } from 'expo-audio';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Contacts from 'expo-contacts';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Linking, Modal, Platform,
  Pressable, ScrollView, StatusBar as NativeStatusBar, StyleSheet, Text,
  TextInput, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { NativeDashboard } from './src/NativeDashboard';
import { removeSavedTaskletWorkspace } from './src/native-tasklet';

type Tab = 'dashboard' | 'settings';
type SettingsPage = 'overview' | 'access' | 'activity';
type Workspace = { id: string; name: string };
type AuditItem = { at: string; action: string; outcome: 'allowed' | 'completed' | 'blocked' | 'failed'; detail: string };
type DocItem = { name: string; size?: number | null; mimeType?: string | null };

const STORE = { workspaces: 'tbg:workspaces:v1', active: 'tbg:active:v1', theme: 'tbg:theme:v1', audit: 'tbg:audit:v1' };
const BRAND = '#0E1B2A';
const ACCENT = '#A6E0CE';
const tabs: { id: Tab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'grid-outline' },
  { id: 'settings', label: 'Settings', icon: 'settings-outline' },
];

function friendlyError(err: unknown) { return err instanceof Error ? err.message : 'That action could not be completed. Please try again.'; }
function bytes(size?: number | null) { return size == null ? 'Size unavailable' : `${(size / 1024).toFixed(0)} KB`; }
function cleanNumber(value: string) { return value.replace(/[^+0-9*#,;]/g, '').slice(0, 30); }
class PermissionDeniedError extends Error {}

export default function App() {
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const [tab, setTab] = useState<Tab>('dashboard');
  const [settingsPage, setSettingsPage] = useState<SettingsPage>('overview');
  const [dark, setDark] = useState(true);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([{ id: 'personal', name: 'Personal' }]);
  const [activeId, setActiveId] = useState('personal');
  const [workspaceModal, setWorkspaceModal] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditItem[]>([]);
  const auditRef = useRef<AuditItem[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const palette = dark ? colors.dark : colors.light;
  const activeWorkspace = workspaces.find((item) => item.id === activeId) ?? workspaces[0];

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [savedWorkspaces, savedActive, savedTheme, savedAudit] = await Promise.all([
          AsyncStorage.getItem(STORE.workspaces), AsyncStorage.getItem(STORE.active),
          AsyncStorage.getItem(STORE.theme), AsyncStorage.getItem(STORE.audit),
        ]);
        if (cancelled) return;
        if (savedWorkspaces) { const parsed = JSON.parse(savedWorkspaces) as Workspace[]; if (parsed.length) setWorkspaces(parsed); }
        if (savedActive) setActiveId(savedActive);
        if (savedTheme) setDark(savedTheme === 'dark');
        if (savedAudit) { const entries = JSON.parse(savedAudit) as AuditItem[]; auditRef.current = entries; setAudit(entries); }
      } catch { /* first launch or corrupt optional local preferences */ }
      if (!cancelled) setReady(true);
    })();
    return () => { cancelled = true; };
  }, []);

  const record = async (action: string, outcome: AuditItem['outcome'], detail: string) => {
    const next = [{ at: new Date().toISOString(), action, outcome, detail: detail.slice(0, 100) }, ...auditRef.current].slice(0, 100);
    auditRef.current = next;
    setAudit(next);
    try { await AsyncStorage.setItem(STORE.audit, JSON.stringify(next)); } catch { /* audit remains visible for this session */ }
  };
  const changeTheme = async () => {
    const next = !dark; setDark(next); await AsyncStorage.setItem(STORE.theme, next ? 'dark' : 'light').catch(() => undefined);
  };
  const saveWorkspaces = async (list: Workspace[], active = activeId) => {
    setWorkspaces(list); setActiveId(active);
    await Promise.all([AsyncStorage.setItem(STORE.workspaces, JSON.stringify(list)), AsyncStorage.setItem(STORE.active, active)]);
  };
  const openWorkspaceEditor = (item?: Workspace) => { setEditingId(item?.id ?? null); setWorkspaceName(item?.name ?? ''); setWorkspaceModal(true); };
  const saveWorkspace = async () => {
    const name = workspaceName.trim();
    if (!name) return;
    try {
      if (editingId) await saveWorkspaces(workspaces.map((item) => item.id === editingId ? { ...item, name } : item));
      else {
        if (workspaces.length >= 12) { setError('You can keep up to 12 account workspaces on this device.'); return; }
        const added = { id: `ws-${Crypto.randomUUID()}`, name };
        await saveWorkspaces([...workspaces, added], added.id);
      }
      setWorkspaceModal(false);
      await record(editingId ? 'Account workspace renamed' : 'Account workspace added', 'completed', 'Session stays isolated on this device');
    } catch (err) { setError(friendlyError(err)); }
  };
  const switchWorkspace = async (item: Workspace) => {
    if (item.id === activeId) return;
    await saveWorkspaces(workspaces, item.id);
    setTab('dashboard');
    await record('Account workspace switched', 'completed', item.name);
  };
  const removeWorkspace = (item: Workspace) => {
    if (workspaces.length < 2) { setError('Keep at least one account workspace on this device.'); return; }
    Alert.alert('Remove account workspace?', `Remove “${item.name}” and its locally saved sign-in from this device? This does not delete the Tasklet account or cloud data.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { void (async () => { const next = workspaces.filter((w) => w.id !== item.id); const active = activeId === item.id ? next[0].id : activeId; await removeSavedTaskletWorkspace(item.id); await saveWorkspaces(next, active); await record('Account workspace removed', 'completed', 'Local credentials erased'); })().catch((err) => setError(friendlyError(err))); } },
    ]);
  };

  if (!ready) return <SafeAreaProvider><SafeAreaView style={[styles.loading, { backgroundColor: palette.bg }]}><ActivityIndicator color={ACCENT} /><Text style={{ color: palette.text, marginTop: 12 }}>Loading your workspace…</Text></SafeAreaView></SafeAreaProvider>;

  return <SafeAreaProvider><SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
    <StatusBar style={dark ? 'light' : 'dark'} />
    <View style={[styles.shell, wide && styles.shellWide]}>
      <View style={[styles.header, { backgroundColor: BRAND }, wide && styles.headerWide]}>
        <View style={styles.textureDots} pointerEvents="none"><Text style={styles.textureText}>·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·</Text><Text style={styles.textureText}>·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·</Text></View>
        <View style={styles.brandRow}>
          <Image source={require('./assets/icon.png')} style={styles.logo} accessibilityLabel="Tasklets by GoDesk logo" />
          <View style={{ flex: 1 }}><Text style={styles.brand}>Tasklets by: GoDesk</Text><Text style={styles.tagline}>SECURE MOBILE WORKSPACE</Text></View>
          <Pressable onPress={() => void changeTheme()} style={styles.headerIcon} accessibilityRole="button" accessibilityLabel={`Switch to ${dark ? 'light' : 'dark'} mode`}><Ionicons name={dark ? 'sunny-outline' : 'moon-outline'} size={21} color="#E5F1F5" /></Pressable>
        </View>
        <View style={styles.headerLower}>
          <Pressable style={styles.workspaceButton} onPress={() => { Alert.alert('Account workspaces', 'Each workspace has separate saved Tasklet OAuth credentials on this device.', [...workspaces.map((w) => ({ text: `${w.id === activeId ? '✓ ' : ''}${w.name}`, onPress: () => void switchWorkspace(w) })), { text: 'Add account workspace', onPress: () => openWorkspaceEditor() }, { text: 'Cancel', style: 'cancel' }]); }} accessibilityRole="button" accessibilityLabel={`Active account workspace: ${activeWorkspace?.name}`}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{(activeWorkspace?.name ?? 'T').slice(0, 1).toUpperCase()}</Text></View>
            <View><Text style={styles.workspaceName}>{activeWorkspace?.name ?? 'Personal'}</Text><Text style={styles.workspaceSub}>Account workspace · separate sign-in</Text></View>
            <Ionicons name="chevron-down" size={16} color="#CFD8E2" />
          </Pressable>
          <Pressable onPress={() => openWorkspaceEditor(activeWorkspace)} accessibilityRole="button" accessibilityLabel="Edit active workspace" style={styles.smallHeaderAction}><Ionicons name="pencil-outline" size={17} color="#CFD8E2" /></Pressable>
        </View>
        {wide && <View style={styles.sidebarNav}>{tabs.map((item) => <NavItem key={item.id} item={item} active={tab === item.id} palette={palette} onPress={() => setTab(item.id)} vertical />)}</View>}
      </View>

      <View style={styles.contentColumn}>
        <View style={[styles.pageHeading, { borderBottomColor: palette.border }]}><View><Text style={[styles.kicker, { color: palette.muted }]}>TASKLETS BY: GODESK</Text><Text style={[styles.pageTitle, { color: palette.text }]}>{tabs.find((t) => t.id === tab)?.label}</Text></View><View style={styles.onlinePill}><View style={[styles.onlineDot, { backgroundColor: tab === 'dashboard' ? '#47B798' : '#8797A6' }]} /><Text style={[styles.onlineText, { color: palette.muted }]}>{tab === 'dashboard' ? 'Native client' : 'On device'}</Text></View></View>
        {!!error && <Pressable onPress={() => setError('')} style={[styles.errorBanner, { backgroundColor: palette.errorBg }]}><Ionicons name="alert-circle-outline" size={18} color="#C95252" /><Text style={{ color: palette.text, flex: 1 }}>{error}</Text><Ionicons name="close" size={18} color={palette.muted} /></Pressable>}
        {tab === 'dashboard' && <NativeDashboard key={activeId} workspaceId={activeId} workspaceName={activeWorkspace?.name ?? 'Personal'} palette={palette} onAudit={record} />}
        {tab === 'settings' && <View style={[styles.settingsNav, { borderBottomColor: palette.border }]}>{([
          ['overview', 'General', 'options-outline'], ['access', 'Device access', 'shield-checkmark-outline'], ['activity', 'Activity', 'time-outline'],
        ] as const).map(([id, label, icon]) => <Pressable key={id} onPress={() => setSettingsPage(id)} accessibilityRole="tab" accessibilityState={{ selected: settingsPage === id }} style={[styles.settingsNavItem, settingsPage === id && { backgroundColor: darkTint }]}><Ionicons name={icon} size={16} color={settingsPage === id ? BRAND : palette.muted} /><Text style={[styles.settingsNavLabel, { color: settingsPage === id ? BRAND : palette.muted }]}>{label}</Text></Pressable>)}</View>}
        {tab === 'settings' && settingsPage === 'overview' && <ScrollView contentContainerStyle={styles.pageContent}>
          <InfoCard palette={palette} icon="color-palette-outline" title="Appearance" detail={`Current: ${dark ? 'Dark navy' : 'Light slate'}. Your choice stays on this device.`}><Pressable style={styles.actionButton} onPress={() => void changeTheme()}><Ionicons name={dark ? 'sunny-outline' : 'moon-outline'} size={17} color={BRAND} /><Text style={styles.actionButtonText}>Switch to {dark ? 'light' : 'dark'} mode</Text></Pressable></InfoCard>
          <InfoCard palette={palette} icon="people-outline" title="Account workspaces" detail="Up to 12 account workspaces can be stored on this device. Each workspace has its own OAuth client state and tokens in operating-system secure storage. Your Tasklet account and cloud work remain hosted by Tasklet and are not copied between accounts.">
            {workspaces.map((w) => <View key={w.id} style={styles.workspaceRow}><Text style={[styles.workspaceRowName, { color: palette.text }]}>{w.name}{w.id === activeId ? ' · active' : ''}</Text><Pressable onPress={() => openWorkspaceEditor(w)} accessibilityLabel={`Rename ${w.name}`}><Ionicons name="pencil-outline" size={17} color={palette.muted} /></Pressable><Pressable onPress={() => removeWorkspace(w)} accessibilityLabel={`Remove ${w.name}`}><Ionicons name="trash-outline" size={17} color="#C95252" /></Pressable></View>)}
            <Pressable style={styles.actionButton} onPress={() => openWorkspaceEditor()}><Ionicons name="add" size={18} color={BRAND} /><Text style={styles.actionButtonText}>Add account workspace</Text></Pressable>
            <Text style={[styles.smallDisclosure, { color: palette.muted }]}>Older browser-cookie sign-ins are not migrated. The first connection in each workspace must complete Tasklet’s OAuth approval in a secure browser session.</Text>
          </InfoCard>
          <InfoCard palette={palette} icon="cloud-outline" title="Cloud work and memory" detail="Tasklet hosts your agents, threads, and account data. Agent-wide memory and scheduled daily summaries are managed in Tasklet, not by this app." />
          <InfoCard palette={palette} icon="shield-checkmark-outline" title="Privacy boundaries" detail="This app requests only foreground, user-triggered access. It does not send contacts, location, recordings, selected files, or audit entries to Tasklet. Permission grants can be reviewed or revoked in your operating system’s app settings.">
            <Pressable style={styles.actionButton} onPress={() => Alert.alert('Clear local activity?', 'This permanently removes the activity history stored on this device.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: () => { auditRef.current = []; setAudit([]); void AsyncStorage.removeItem(STORE.audit).catch(() => setError('Could not clear local activity.')); } }])}><Ionicons name="trash-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Clear local activity</Text></Pressable>
          </InfoCard>
          <Text style={[styles.versionText, { color: palette.muted }]}>Tasklets by: GoDesk · Mobile 1.0.0{Platform.OS === 'ios' ? ' · iPhone/iPad' : ' · Android'}</Text>
        </ScrollView>}
        {tab === 'settings' && settingsPage === 'access' && <DeviceAccess palette={palette} record={record} setError={setError} />}
        {tab === 'settings' && settingsPage === 'activity' && <ScrollView contentContainerStyle={styles.pageContent}>{audit.length === 0 ? <EmptyCard palette={palette} title="No device activity yet" body="When you grant a capability or run a local test, a privacy-minimal entry appears here." /> : audit.map((entry, i) => <View key={`${entry.at}-${i}`} style={[styles.auditCard, { backgroundColor: palette.surface, borderColor: palette.border }]}><View style={[styles.auditDot, { backgroundColor: entry.outcome === 'failed' || entry.outcome === 'blocked' ? '#D16868' : ACCENT }]} /><View style={{ flex: 1 }}><Text style={[styles.auditTitle, { color: palette.text }]}>{entry.action}</Text><Text style={[styles.auditDetail, { color: palette.muted }]}>{entry.detail}</Text><Text style={[styles.auditTime, { color: palette.muted }]}>{new Date(entry.at).toLocaleString()}</Text></View></View>)}</ScrollView>}
      </View>
      {!wide && <View style={[styles.bottomNav, { backgroundColor: palette.surface, borderColor: palette.border }]}>{tabs.map((item) => <NavItem key={item.id} item={item} active={tab === item.id} palette={palette} onPress={() => setTab(item.id)} />)}</View>}
    </View>
    <Modal transparent visible={workspaceModal} animationType="fade" onRequestClose={() => setWorkspaceModal(false)}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalWrap}><Pressable style={styles.modalScrim} onPress={() => setWorkspaceModal(false)} /><View style={[styles.modalCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Text style={[styles.modalTitle, { color: palette.text }]}>{editingId ? 'Rename account workspace' : 'Add account workspace'}</Text><Text style={[styles.modalBody, { color: palette.muted }]}>Each workspace has its own Tasklet sign-in. Choose a name you can use to distinguish accounts on this device.</Text>
        <TextInput style={[styles.textInput, { color: palette.text, borderColor: palette.border }]} value={workspaceName} onChangeText={setWorkspaceName} placeholder="e.g. Work or Personal" placeholderTextColor={palette.muted} maxLength={40} autoFocus accessibilityLabel="Workspace name" />
        <View style={styles.modalButtons}><Pressable onPress={() => setWorkspaceModal(false)} style={[styles.cancelButton, { borderColor: palette.border }]}><Text style={{ color: palette.text }}>Cancel</Text></Pressable><Pressable onPress={() => void saveWorkspace()} style={styles.primaryButton}><Text style={styles.primaryButtonText}>{editingId ? 'Save name' : 'Add'}</Text></Pressable></View>
      </View></KeyboardAvoidingView>
    </Modal>
  </SafeAreaView></SafeAreaProvider>;
}

function NavItem({ item, active, palette, onPress, vertical = false }: { item: (typeof tabs)[number]; active: boolean; palette: typeof colors.dark; onPress: () => void; vertical?: boolean }) {
  return <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active }} style={[vertical ? styles.railItem : styles.tabItem, active && { backgroundColor: darkTint }, vertical && active && styles.railActive]}>
    <Ionicons name={item.icon} size={20} color={active ? BRAND : palette.muted} /><Text numberOfLines={1} style={[vertical ? styles.railLabel : styles.tabLabel, { color: active ? BRAND : palette.muted }]}>{item.label}</Text>
  </Pressable>;
}

function DeviceAccess({ palette, record, setError }: { palette: typeof colors.dark; record: (action: string, outcome: AuditItem['outcome'], detail: string) => Promise<void>; setError: (message: string) => void }) {
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [folderItemCount, setFolderItemCount] = useState<number | null>(null);
  const [contacts, setContacts] = useState<string[]>([]);
  const [coords, setCoords] = useState('');
  const [phone, setPhone] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoUri, setPhotoUri] = useState('');
  const [micState, setMicState] = useState('Not requested');
  const [busy, setBusy] = useState('');
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);
  const currentRecorder = useRef(recorder);
  currentRecorder.current = recorder;
  const recorderState = useAudioRecorderState(recorder);
  const recordingActive = useRef(false);
  const recordingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speaker = useAudioPlayer(require('./assets/test-tone.wav'));
  const layoutWide = useWindowDimensions().width >= 650;

  useEffect(() => () => { if (photoUri) void FileSystem.deleteAsync(photoUri, { idempotent: true }).catch(() => undefined); }, [photoUri]);
  useEffect(() => () => {
    if (recordingTimer.current) clearTimeout(recordingTimer.current);
    if (!recordingActive.current) return;
    recordingActive.current = false;
    const activeRecorder = currentRecorder.current;
    const uriBeforeStop = activeRecorder.uri;
    void activeRecorder.stop().then(async () => {
      const uri = activeRecorder.uri ?? uriBeforeStop;
      if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    }).catch(() => undefined);
  }, []);

  const safeRun = async (label: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(label); setError('');
    try { await action(); }
    catch (err) {
      setError(friendlyError(err));
      const blocked = err instanceof PermissionDeniedError;
      await record(label, blocked ? 'blocked' : 'failed', blocked ? 'The operating system did not grant this capability.' : 'Action failed; see the on-screen message.');
    }
    finally { setBusy(''); }
  };
  const pickFiles = () => safeRun('Files selected', async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: false });
    if (result.canceled) { await record('File picker canceled', 'blocked', 'No file was selected'); return; }
    const assets = result.assets.map((item) => ({ name: item.name, size: item.size, mimeType: item.mimeType }));
    setDocs(assets); await record('User-selected files', 'allowed', `${assets.length} item(s); names only, not uploaded`);
  });
  const pickFolder = () => safeRun('Folder access', async () => {
    if (Platform.OS !== 'android') throw new Error('Folder selection is available on Android in this build. On iPhone, use the Files picker to choose individual documents.');
    const selection = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!selection.granted) throw new PermissionDeniedError('Folder access was canceled or denied by the operating system.');
    const children = await FileSystem.StorageAccessFramework.readDirectoryAsync(selection.directoryUri);
    setFolderItemCount(children.length);
    await record('User-selected folder', 'allowed', `${children.length} direct items listed locally; names and contents not logged`);
  });
  const openPermissionSettings = () => safeRun('Permission settings', async () => {
    await Linking.openSettings();
    await record('System permission settings opened', 'completed', 'Review or revoke app grants in operating system settings.');
  });
  const askMic = () => safeRun('Microphone permission', async () => {
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    setMicState(permission.granted ? 'Granted by operating system' : 'Denied by operating system');
    await record('Microphone permission', permission.granted ? 'allowed' : 'blocked', 'Foreground, user-triggered only');
    if (permission.granted) await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
  });
  const requestCameraAccess = () => safeRun('Camera permission', async () => {
    const permission = await requestCameraPermission();
    if (!permission.granted) throw new PermissionDeniedError('Camera permission was not granted.');
    await record('Camera permission', 'allowed', 'Foreground camera use, started by the user.');
  });
  const finishMicTest = async () => {
    if (!recordingActive.current) return;
    recordingActive.current = false;
    if (recordingTimer.current) { clearTimeout(recordingTimer.current); recordingTimer.current = null; }
    const uriBeforeStop = recorder.uri;
    await recorder.stop();
    const uri = recorder.uri ?? uriBeforeStop;
    let removed = false;
    if (uri) {
      try { await FileSystem.deleteAsync(uri, { idempotent: true }); removed = true; } catch { removed = false; }
    }
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    setMicState(removed ? 'Test complete — temporary recording deleted' : 'Test complete — temporary-file cleanup could not be confirmed');
    await record('Microphone test completed', removed ? 'completed' : 'failed', removed ? 'Temporary recording removed from app cache; no upload' : 'Could not confirm temporary recording removal; no upload');
  };
  const recordMic = () => safeRun('Microphone test', async () => {
    if (!recorderState.isRecording) {
      if (micState !== 'Granted by operating system') throw new Error('Grant microphone access first.');
      await recorder.prepareToRecordAsync(); recorder.record(); recordingActive.current = true;
      recordingTimer.current = setTimeout(() => {
        setBusy('Stopping microphone test');
        void finishMicTest().catch(async (err) => {
          setMicState('Test stop failed — check system settings and try again');
          await record('Microphone test stop', 'failed', 'Could not stop and clean up the temporary recording.');
          setError(friendlyError(err));
        }).finally(() => setBusy(''));
      }, 15_000);
      setMicState('Recording a short local test — auto-stops in 15 seconds');
      await record('Microphone test started', 'allowed', 'Short local recording; no upload');
      return;
    }
    await finishMicTest();
  });
  const inspectContacts = () => safeRun('Contacts access', async () => {
    const permission = await Contacts.requestPermissionsAsync();
    if (!permission.granted) throw new PermissionDeniedError('Contacts access was not granted. You can change it in system settings.');
    const result = await Contacts.getContactsAsync({ fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers], pageSize: 10, sort: Contacts.SortTypes.FirstName });
    const names = result.data.slice(0, 5).map((c) => c.name || 'Unnamed contact'); setContacts(names);
    await record('Contacts viewed', 'completed', `${result.data.length} contact(s) available; details remain on device`);
  });
  const getLocation = () => safeRun('Location access', async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) throw new PermissionDeniedError('Location was not granted.');
    const result = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    setCoords(`${result.coords.latitude.toFixed(4)}, ${result.coords.longitude.toFixed(4)}`);
    await record('Current location checked', 'completed', 'One foreground reading; not saved to cloud');
  });
  const takePhoto = () => safeRun('Camera capture', async () => {
    if (!cameraPermission?.granted) throw new PermissionDeniedError('Camera permission was not granted.');
    const image = await cameraRef.current?.takePictureAsync({ quality: 0.6 });
    if (image?.uri) { setPhotoUri(image.uri); setCameraOpen(false); await record('Camera preview captured', 'completed', 'Temporary local preview; no upload'); }
  });
  const openPhoneApp = (kind: 'tel' | 'sms') => safeRun(kind === 'tel' ? 'Dialer opened' : 'Message composer opened', async () => {
    const number = cleanNumber(phone);
    if (number.length < 3) throw new Error('Enter a phone number first.');
    const url = `${kind}:${number}`;
    await Linking.openURL(url); await record(kind === 'tel' ? 'Dialer handoff' : 'SMS composer handoff', 'completed', 'User reviews and sends in system app');
  });
  const scheduleTestNotification = () => safeRun('Notification permission', async () => {
    const status = await Notifications.requestPermissionsAsync();
    if (!status.granted) throw new PermissionDeniedError('Notifications were not granted.');
    await Notifications.scheduleNotificationAsync({ content: { title: 'Tasklets by: GoDesk', body: 'Your local notification test worked.' }, trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 3 } });
    await record('Local notification scheduled', 'completed', 'A single test alert in 3 seconds');
  });

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pageContent}>
    <View style={[styles.heroCard, { backgroundColor: BRAND }]}><View style={styles.heroGlow} /><Text style={styles.heroKicker}>YOUR DEVICE · YOUR CHOICE</Text><Text style={styles.heroTitle}>Access, one clear grant at a time.</Text><Text style={styles.heroBody}>Every sensor or file picker below is started by you, uses the operating-system prompt, and stays local unless you explicitly share it from the system UI.</Text></View>
    <View style={layoutWide ? styles.cardGrid : undefined}>
      <InfoCard palette={palette} icon="folder-open-outline" title="Files & folders" detail="Choose documents through the system picker. Android also supports selecting a folder and counting its direct items. This app does not upload or read file contents.">
        <Pressable style={styles.actionButton} onPress={() => void pickFiles()} disabled={!!busy}><Ionicons name="document-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>{busy === 'Files selected' ? 'Opening picker…' : 'Choose files'}</Text></Pressable>
        {docs.map((file, i) => <Text key={`${file.name}-${i}`} style={[styles.selectedItem, { color: palette.text }]}>{file.name} · {bytes(file.size)}</Text>)}
        {Platform.OS === 'android' ? <Pressable style={styles.actionButton} onPress={() => void pickFolder()} disabled={!!busy}><Ionicons name="folder-open-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Choose a folder</Text></Pressable> : <Text style={[styles.smallDisclosure, { color: palette.muted }]}>iPhone: folder selection is not enabled in this build; choose individual documents through Files.</Text>}
        {folderItemCount !== null ? <Text style={[styles.selectedItem, { color: palette.text }]}>Selected Android folder · {folderItemCount} direct item(s) counted; no path or contents saved</Text> : null}
      </InfoCard>
      <InfoCard palette={palette} icon="camera-outline" title="Camera" detail={cameraPermission?.granted ? 'Operating system currently allows camera access.' : 'Camera access is requested only when you open the preview. Captures stay in temporary app storage.'}>
        <View style={styles.buttonRow}><Pressable style={styles.actionButton} onPress={() => setCameraOpen(true)}><Ionicons name="camera-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Open camera preview</Text></Pressable><Pressable onPress={() => setPhotoUri('')}><Text style={[styles.secondaryText, { color: palette.muted }]}>Clear preview</Text></Pressable></View>
        {photoUri ? <Image source={{ uri: photoUri }} style={styles.photoPreview} accessibilityLabel="Temporary camera photo preview" /> : null}
      </InfoCard>
      <InfoCard palette={palette} icon="mic-outline" title="Microphone & speaker" detail="Mic permission is only used for a short, manual recording test. Speaker playback needs no microphone permission and is entirely local.">
        <View style={styles.buttonRow}><Pressable style={styles.actionButton} onPress={() => void askMic()} disabled={!!busy}><Ionicons name="mic-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Request microphone</Text></Pressable><Pressable style={styles.actionButton} onPress={() => { speaker.seekTo(0); speaker.play(); void record('Speaker test', 'completed', 'Local tone; no data sent'); }}><Ionicons name="volume-high-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Test speaker</Text></Pressable></View>
        <Pressable style={[styles.actionButton, { marginTop: 9 }]} onPress={() => void recordMic()} disabled={!!busy}><Ionicons name={recorderState.isRecording ? 'stop-circle-outline' : 'radio-outline'} size={17} color={BRAND} /><Text style={styles.actionButtonText}>{recorderState.isRecording ? 'Stop short recording' : 'Record short mic test'}</Text></Pressable>
        <Text style={[styles.smallDisclosure, { color: palette.muted }]}>{micState}</Text>
      </InfoCard>
      <InfoCard palette={palette} icon="people-outline" title="Contacts" detail="View a few contact names on this screen after you grant access. Numbers and contact data are never added to the activity log or sent to Tasklet.">
        <Pressable style={styles.actionButton} onPress={() => void inspectContacts()} disabled={!!busy}><Ionicons name="people-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Request access & view contacts</Text></Pressable>
        {contacts.map((name, i) => <Text key={`${name}-${i}`} style={[styles.selectedItem, { color: palette.text }]}>{name}</Text>)}
      </InfoCard>
      <InfoCard palette={palette} icon="navigate-outline" title="Foreground location" detail="One location reading only while you request it. No background tracking or location history is enabled.">
        <Pressable style={styles.actionButton} onPress={() => void getLocation()} disabled={!!busy}><Ionicons name="navigate-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Get current location</Text></Pressable>
        {coords ? <Text style={[styles.selectedItem, { color: palette.text }]}>Current reading: {coords} · not synced</Text> : null}
      </InfoCard>
      <InfoCard palette={palette} icon="notifications-outline" title="Notifications" detail="Ask the OS for notification permission and schedule one local test. Tasklet work reminders are configured in the hosted dashboard.">
        <Pressable style={styles.actionButton} onPress={() => void scheduleTestNotification()} disabled={!!busy}><Ionicons name="notifications-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Allow & send test alert</Text></Pressable>
      </InfoCard>
      <InfoCard palette={palette} icon="globe-outline" title="Network connectivity" detail="The app uses the device’s normal internet connection for Tasklet. Android and iOS do not provide a general per-domain or private-LAN firewall prompt to ordinary apps; this screen does not scan devices, open ports, or grant cloud agents access." />
      <InfoCard palette={palette} icon="call-outline" title="Phone & text" detail="These buttons hand off to the built-in dialer or message composer. The app cannot read call history or inbox messages, and cannot silently place a call or send a text.">
        <TextInput value={phone} onChangeText={(v) => setPhone(cleanNumber(v))} placeholder="Phone number" placeholderTextColor={palette.muted} keyboardType="phone-pad" style={[styles.textInput, { color: palette.text, borderColor: palette.border }]} accessibilityLabel="Phone number for system handoff" />
        <View style={styles.buttonRow}><Pressable style={styles.actionButton} onPress={() => void openPhoneApp('tel')}><Ionicons name="call-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Open dialer</Text></Pressable><Pressable style={styles.actionButton} onPress={() => void openPhoneApp('sms')}><Ionicons name="chatbubble-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Compose SMS</Text></Pressable></View>
      </InfoCard>
    </View>
    <InfoCard palette={palette} icon="settings-outline" title="Review or revoke access" detail="The operating system controls sensor and file grants. Open this app’s system settings to review or revoke them; Tasklets cannot silently override an OS decision.">
      <Pressable style={styles.actionButton} onPress={() => void openPermissionSettings()} disabled={!!busy}><Ionicons name="settings-outline" size={17} color={BRAND} /><Text style={styles.actionButtonText}>Open system permission settings</Text></Pressable>
    </InfoCard>
    <InfoCard palette={palette} icon="information-circle-outline" title="Not available to a normal mobile app" detail="Full installed-app inventory, remote control of other apps, arbitrary all-files access, SMS inbox/call logs, silent SMS or calling, and covert screen capture are blocked by iOS/Android or store policy. Screen sharing must use a separate system-mediated flow and is not enabled in this build." />
    <Modal visible={cameraOpen} animationType="slide" onRequestClose={() => setCameraOpen(false)}><SafeAreaView style={styles.cameraModal}>
      <View style={styles.cameraHeader}><Text style={styles.cameraTitle}>Camera preview</Text><Pressable onPress={() => setCameraOpen(false)} accessibilityLabel="Close camera"><Ionicons name="close" size={24} color="#fff" /></Pressable></View>
      {cameraPermission?.granted ? <CameraView ref={cameraRef} style={styles.cameraView} facing="back" /> : <View style={styles.cameraGrant}><Text style={styles.cameraGrantText}>Camera access will be requested from your operating system.</Text><Pressable style={styles.primaryButton} onPress={() => void requestCameraAccess()}><Text style={styles.primaryButtonText}>Allow camera</Text></Pressable></View>}
      {cameraPermission?.granted && <Pressable style={styles.captureButton} onPress={() => void takePhoto()}><Ionicons name="radio-button-on" size={48} color="#fff" /><Text style={styles.captureLabel}>Capture temporary preview</Text></Pressable>}
      <Text style={styles.cameraPrivacy}>Captured locally only. The image is not uploaded or saved to Photos.</Text>
    </SafeAreaView></Modal>
  </ScrollView>;
}

function InfoCard({ palette, icon, title, detail, children }: { palette: typeof colors.dark; icon: keyof typeof Ionicons.glyphMap; title: string; detail: string; children?: React.ReactNode }) {
  return <View style={[styles.infoCard, { backgroundColor: palette.surface, borderColor: palette.border }]}><View style={styles.infoHeading}><View style={styles.infoIcon}><Ionicons name={icon} size={19} color={BRAND} /></View><Text style={[styles.infoTitle, { color: palette.text }]}>{title}</Text></View><Text style={[styles.infoDetail, { color: palette.muted }]}>{detail}</Text>{children}</View>;
}

function EmptyCard({ palette, title, body }: { palette: typeof colors.dark; title: string; body: string }) { return <View style={[styles.emptyCard, { backgroundColor: palette.surface, borderColor: palette.border }]}><Ionicons name="shield-checkmark-outline" size={25} color={ACCENT} /><Text style={[styles.infoTitle, { color: palette.text, marginTop: 10 }]}>{title}</Text><Text style={[styles.infoDetail, { color: palette.muted }]}>{body}</Text></View>; }

const darkTint = '#B8EBDC';
const colors = {
  dark: { bg: '#101A27', surface: '#172535', border: '#2A3A4D', text: '#EDF3F7', muted: '#A5B3C1', errorBg: '#3C2028' },
  light: { bg: '#F2F5F7', surface: '#FFFFFF', border: '#D7E0E7', text: '#142233', muted: '#596A79', errorBg: '#F9E9EA' },
};

const styles = StyleSheet.create({
  safe: { flex: 1 }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center' }, shell: { flex: 1 }, shellWide: { flexDirection: 'row' },
  header: { paddingHorizontal: 18, paddingTop: Platform.OS === 'android' ? 10 : 4, paddingBottom: 12, overflow: 'hidden' }, headerWide: { width: 268, height: '100%', flexShrink: 0, paddingTop: 18, paddingHorizontal: 16, paddingBottom: 18, borderRightWidth: 1, borderRightColor: '#26394B' },
  textureDots: { position: 'absolute', right: -4, top: 16, opacity: 0.15, transform: [{ rotate: '-13deg' }] }, textureText: { color: '#A6E0CE', fontSize: 20, letterSpacing: 10, lineHeight: 22 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 11 }, logo: { width: 42, height: 42, borderRadius: 11 }, brand: { color: '#F5FAFC', fontSize: 16, fontWeight: '800', letterSpacing: 0.1 }, tagline: { color: '#A7B8C9', fontSize: 9, fontWeight: '700', letterSpacing: 1.4, marginTop: 3 }, headerIcon: { padding: 10 },
  headerLower: { flexDirection: 'row', alignItems: 'center', marginTop: 14, gap: 8 }, workspaceButton: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#1B2A3A', borderColor: '#344759', borderWidth: 1, borderRadius: 13, padding: 9 }, avatar: { width: 34, height: 34, borderRadius: 11, backgroundColor: '#9EDBC9', alignItems: 'center', justifyContent: 'center' }, avatarText: { color: '#112431', fontSize: 15, fontWeight: '800' }, workspaceName: { color: '#EDF4F8', fontSize: 13, fontWeight: '700' }, workspaceSub: { color: '#A9B9C8', fontSize: 10, marginTop: 2 }, smallHeaderAction: { padding: 10 },
  sidebarNav: { marginTop: 25, gap: 5 }, railItem: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 11, marginBottom: 2 }, railActive: { borderLeftWidth: 3, borderLeftColor: '#3A8876' }, railLabel: { fontSize: 13, fontWeight: '700' },
  contentColumn: { flex: 1, minWidth: 0 }, pageHeading: { paddingHorizontal: 18, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, kicker: { fontSize: 9, letterSpacing: 1.5, fontWeight: '800' }, pageTitle: { fontSize: 22, fontWeight: '800', marginTop: 1 }, onlinePill: { flexDirection: 'row', gap: 6, alignItems: 'center' }, onlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#47B798' }, onlineText: { fontSize: 10, fontWeight: '600' },
  settingsNav: { flexDirection: 'row', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth }, settingsNavItem: { flex: 1, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 9, paddingHorizontal: 5, paddingVertical: 7 }, settingsNavLabel: { fontSize: 10, fontWeight: '800' },
  webContainer: { flex: 1, minHeight: 250, backgroundColor: '#fff' }, webLoading: { ...StyleSheet.absoluteFill, zIndex: 2, alignItems: 'center', justifyContent: 'center' }, dashboardNote: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 40, paddingHorizontal: 12 }, noteText: { fontSize: 10, flex: 1 }, openWeb: { color: '#2A806F', fontWeight: '800', fontSize: 12, padding: 5 },
  bottomNav: { flexDirection: 'row', borderTopWidth: 1, paddingHorizontal: 4, paddingTop: 5, paddingBottom: Math.max(4, NativeStatusBar.currentHeight ? 5 : 7) }, tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 7, gap: 3, borderRadius: 10 }, tabLabel: { fontSize: 9, fontWeight: '700' },
  pageContent: { padding: 14, paddingBottom: 28, gap: 12 }, heroCard: { padding: 19, borderRadius: 19, overflow: 'hidden' }, heroGlow: { position: 'absolute', width: 130, height: 130, borderRadius: 80, backgroundColor: '#1C4451', right: -25, top: -36, opacity: 0.6 }, heroKicker: { color: '#A6E0CE', fontSize: 10, letterSpacing: 1.3, fontWeight: '800' }, heroTitle: { color: '#F4F8FA', fontSize: 23, fontWeight: '800', marginTop: 10, lineHeight: 29 }, heroBody: { color: '#CED8E1', fontSize: 13, lineHeight: 19, marginTop: 8 },
  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 11 }, infoCard: { borderWidth: 1, borderRadius: 15, padding: 14, marginBottom: 1, flexBasis: '48%', flexGrow: 1, minWidth: 260 }, infoHeading: { flexDirection: 'row', alignItems: 'center', gap: 9 }, infoIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: '#D8F0E9', alignItems: 'center', justifyContent: 'center' }, infoTitle: { fontSize: 15, fontWeight: '800', flexShrink: 1 }, infoDetail: { fontSize: 12, lineHeight: 18, marginTop: 9, marginBottom: 10 },
  actionButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 10, backgroundColor: '#A6E0CE', paddingHorizontal: 12, paddingVertical: 10, minHeight: 40, alignSelf: 'flex-start', marginTop: 3 }, actionButtonText: { color: '#102331', fontSize: 12, fontWeight: '800' }, primaryButton: { backgroundColor: '#A6E0CE', paddingHorizontal: 16, paddingVertical: 11, borderRadius: 10, alignItems: 'center' }, primaryButtonText: { color: '#102331', fontWeight: '800' }, buttonRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, secondaryText: { fontSize: 11, fontWeight: '700', padding: 8 }, smallDisclosure: { fontSize: 11, lineHeight: 16, marginTop: 8 }, selectedItem: { fontSize: 12, marginTop: 7 }, photoPreview: { width: '100%', height: 190, borderRadius: 10, marginTop: 11, backgroundColor: '#0E1B2A' },
  inputRow: { flexDirection: 'row', gap: 7 }, textInput: { minHeight: 42, borderWidth: 1, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 8, fontSize: 13, marginBottom: 9 }, hostInput: { flex: 1 }, portInput: { width: 75 }, grantRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#B8C2CB' }, grantText: { flex: 1, fontSize: 12, fontWeight: '700' },
  workspaceRow: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#9BA8B2' }, workspaceRowName: { flex: 1, fontSize: 13, fontWeight: '700' }, versionText: { textAlign: 'center', fontSize: 11, marginVertical: 12 }, auditCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, borderWidth: 1, borderRadius: 13, padding: 13 }, auditDot: { width: 8, height: 8, borderRadius: 5, marginTop: 5 }, auditTitle: { fontSize: 13, fontWeight: '800' }, auditDetail: { fontSize: 11, marginTop: 3 }, auditTime: { fontSize: 10, marginTop: 5 }, emptyCard: { borderWidth: 1, borderRadius: 15, padding: 20, alignItems: 'center' },
  errorBanner: { marginHorizontal: 14, marginTop: 10, borderRadius: 11, padding: 10, flexDirection: 'row', gap: 8, alignItems: 'center' }, modalWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 }, modalScrim: { ...StyleSheet.absoluteFill, backgroundColor: '#0008' }, modalCard: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: 18, padding: 18 }, modalTitle: { fontSize: 18, fontWeight: '800' }, modalBody: { fontSize: 12, lineHeight: 18, marginTop: 7, marginBottom: 14 }, modalButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 9, marginTop: 10 }, cancelButton: { borderWidth: 1, paddingHorizontal: 15, paddingVertical: 10, borderRadius: 10 },
  cameraModal: { flex: 1, backgroundColor: '#07121D' }, cameraHeader: { padding: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, cameraTitle: { color: '#fff', fontWeight: '800', fontSize: 16 }, cameraView: { flex: 1 }, cameraGrant: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 13, padding: 24 }, cameraGrantText: { color: '#fff', textAlign: 'center' }, captureButton: { alignItems: 'center', paddingVertical: 12 }, captureLabel: { color: '#fff', fontWeight: '700' }, cameraPrivacy: { color: '#AEBAC5', textAlign: 'center', fontSize: 11, padding: 12 },
});
