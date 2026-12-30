import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { useFonts } from 'expo-font';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Cloud } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BambuApiError,
  deleteSpool,
  fetchCloudPreferences,
  getCatalog,
  getSpools,
  logout as logoutSession,
  uploadCloudPreferences,
  updateSpool,
} from './src/api';
import { AppNav, type AppView } from './src/components/AppNav';
import { UpdateNotice } from './src/components/UpdateNotice';
import { PrintHistoryView } from './src/screens/PrintHistoryView';
import type { PrintTask } from './src/printTasks';
import { SpoolEditorModal } from './src/components/SpoolEditorModal';
import { APP_DESKTOP_BREAKPOINT } from './src/layout';
import { StockChangedError, type ConsumptionResult } from './src/consumption';
import { saveSpoolWeight } from './src/saveSpoolWeight';
import { demoSpools } from './src/demo';
import { registerServiceWorker } from './src/pwa';
import {
  bindSpoolWeights,
  defaultPreferences,
  replacePreferences,
  updatePreferences,
  loadPreferences,
  mergePreferences,
  normalizePreferences,
  restoreCloudPreferences,
  savePreferences,
  spoolWeightPreferenceKey,
  subscribePreferences,
  syncablePreferences,
  type AppPreferences,
} from './src/preferences';
import { CatalogView } from './src/screens/CatalogView';
import {
  defaultLibraryViewState,
  LibraryView,
  type LibraryViewState,
} from './src/screens/LibraryView';
import { LoginScreen } from './src/screens/LoginScreen';
import { SettingsView } from './src/screens/SettingsView';
import {
  clearSession,
  readSession,
  writeSession,
} from './src/storage';
import { colors, radii, useIsDarkTheme } from './src/theme';
import type {
  CatalogEntry,
  Session,
  Spool,
  SpoolEditorTab,
  SpoolUpdate,
  SyncStatus,
} from './src/types';
import { confirmAction } from './src/confirm';
import { syncWidgets } from './src/widgets/service';
import { readWidgetSnapshot } from './src/widgets/storage';
import { sessionOwner } from './src/widgets/model';

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  return (
    <SafeAreaProvider>
      {fontsLoaded || fontError ? <AppContent /> : <BootScreen />}
    </SafeAreaProvider>
  );
}

function setView(view: AppView) {
  router.setParams({ view });
}

function AppContent() {
  const { width } = useWindowDimensions();
  const dark = useIsDarkTheme();
  const insets = useSafeAreaInsets();
  const desktop = width >= APP_DESKTOP_BREAKPOINT;
  const [session, setSession] = useState<Session | null>(null);
  const [spools, setSpools] = useState<Spool[]>([]);
  const [booting, setBooting] = useState(true);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [error, setError] = useState('');
  const params = useLocalSearchParams<{ view?: string }>();
  const view: AppView = params.view === 'prints' || params.view === 'catalog' || params.view === 'settings'
    ? params.view : 'library';
  const [libraryState, setLibraryState] = useState<LibraryViewState>(
    defaultLibraryViewState,
  );
  const [printBusy, setPrintBusy] = useState(false);
  const [showUpdates, setShowUpdates] = useState(false);
  const openUpdates = () => setShowUpdates(true);
  const [selectedPrint, selectPrint] = useState<PrintTask>();
  const [selectedSpool, setSelectedSpool] = useState<Spool | null>(null);
  const [editorTab, setEditorTab] = useState<SpoolEditorTab>('basic');
  const [forceRfidEdit, setForceRfidEdit] = useState(false);
  const [preferenceError, setPreferenceError] = useState('');
  const [preferences, setPreferences] = useState<AppPreferences>(defaultPreferences);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [presets, setPresets] = useState<CatalogEntry[]>([]);
  const spoolRequestVersion = useRef(0);
  const activeSpoolRequest = useRef<number | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android' || booting) return;
    if (!session) { void syncWidgets(null); return; }
    if (lastSyncedAt !== null) {
      void syncWidgets(session, spools, lastSyncedAt, error ? 'offline' : 'ready');
    }
  }, [booting, error, lastSyncedAt, session, spools]);

  const invalidateSpoolRequests = useCallback(() => {
    spoolRequestVersion.current += 1;
    activeSpoolRequest.current = null;
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || !session) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selectedSpool || view === 'library') return false;
      if (printBusy) return true;
      if (view === 'prints' && selectedPrint) {
        selectPrint(undefined);
        return true;
      }
      setView('library');
      return true;
    });
    return () => subscription.remove();
  }, [printBusy, selectedPrint, selectedSpool, session, view]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const id = 'yuliang-focus-styles';
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = `
      [role="button"]:focus-visible,
      [role="switch"]:focus-visible,
      button:focus-visible,
      a:focus-visible {
        outline: 2px solid rgba(35, 107, 85, 0.4) !important;
        outline-offset: 2px;
      }
      input:focus-visible,
      textarea:focus-visible {
        outline: 2px solid rgba(35, 107, 85, 0.4) !important;
        outline-offset: 2px;
      }
    `;
    document.head.appendChild(style);
    return () => style.remove();
  }, []);

  const expireSession = useCallback(async () => {
    invalidateSpoolRequests();
    await clearSession();
    selectPrint(undefined);
    setPrintBusy(false);
    setShowUpdates(false);
    setSession(null);
    setSpools([]);
    setCatalog([]);
    setPresets([]);
    setSelectedSpool(null);
    setLibraryState(defaultLibraryViewState);
    setLastSyncedAt(null);
    setError('');
    setView('library');
  }, [invalidateSpoolRequests]);

  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'android' || !session) return;
    let active = true;
    void Promise.all([loadPreferences(), readWidgetSnapshot(session)]).then(([stored, snapshot]) => {
      if (!active) return;
      setPreferenceError('');
      setPreferences(stored);
      setForceRfidEdit(stored.forceRfidEdit);
      if (!snapshot) return;
      if (snapshot.state === 'expired') { void expireSession(); return; }
      setSpools(snapshot.spools);
      setLastSyncedAt(snapshot.updatedAt);
    }).catch((err) => { if (active) setPreferenceError(err.message); });
    return () => { active = false; };
  }, [expireSession, session]));

  const recoverIfUnauthorized = useCallback(
    async (err: unknown) => {
      if (err instanceof BambuApiError && err.status === 401) {
        await expireSession();
        return true;
      }
      return false;
    },
    [expireSession],
  );

  const loadSpools = useCallback(
    async (activeSession: Session, refresh = false) => {
      if (activeSpoolRequest.current !== null) return;
      const version = ++spoolRequestVersion.current;
      activeSpoolRequest.current = version;
      const isCurrent = () => version === spoolRequestVersion.current;
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const startedAt = Date.now();
        const cached = Platform.OS === 'android' ? await readWidgetSnapshot(activeSession) : null;
        let next = activeSession.demo ? cached?.spools || demoSpools : await getSpools(activeSession);
        if (!isCurrent()) return;
        // A desktop edit may have finished while this screen's request was in flight.
        const latest = Platform.OS === 'android' ? await readWidgetSnapshot(activeSession) : null;
        if (!isCurrent()) return;
        if (latest && (latest.updatedAt || 0) > startedAt) next = latest.spools;
        if (refresh && activeSession.demo && !cached) {
          // Keep the simulated inventory consistent with this session's print log.
          setLastSyncedAt(Date.now());
          return;
        }
        setSpools(next);
        setLastSyncedAt(Date.now());
        if (!activeSession.demo) {
          try {
            const options = await getCatalog(activeSession);
            if (!isCurrent()) return;
            setCatalog(options.catalog);
            setPresets(options.presets);
          } catch (catalogError) {
            if (!isCurrent()) return;
            if (await recoverIfUnauthorized(catalogError)) return;
            const message =
              catalogError instanceof Error
                ? catalogError.message
                : '耗材目录同步失败。';
            setError(`${message} 已使用内置耗材目录。`);
          }
        }
      } catch (err) {
        if (!isCurrent()) return;
        if (await recoverIfUnauthorized(err)) return;
        setError(err instanceof Error ? err.message : '读取耗材库失败，请重试。');
      } finally {
        if (isCurrent()) {
          activeSpoolRequest.current = null;
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [recoverIfUnauthorized],
  );

  useEffect(() => {
    registerServiceWorker();
    let active = true;
    readSession()
      .then((stored) => {
        if (!active) return;
        setSession(stored);
        if (stored) void loadSpools(stored);
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    const receivePreferences = (stored: AppPreferences) => {
      if (!active) return;
      setPreferenceError('');
      setPreferences(stored);
      setForceRfidEdit(stored.forceRfidEdit);
    };
    const unsubscribePreferences = subscribePreferences(receivePreferences);
    void loadPreferences().then(receivePreferences).catch((err) => {
      if (active) setPreferenceError(err.message);
    });
    return () => {
      active = false;
      unsubscribePreferences();
    };
  }, [loadSpools]);

  const handleAuthenticated = async (nextSession: Session) => {
    invalidateSpoolRequests();
    await writeSession(nextSession);
    if (Platform.OS === 'android') {
      await syncWidgets(
        nextSession,
        nextSession.demo ? demoSpools : [],
        nextSession.demo ? Date.now() : null,
      );
    }
    setSession(nextSession);
    setLibraryState(defaultLibraryViewState);
    setSpools([]);
    setLastSyncedAt(null);
    void loadSpools(nextSession);
  };

  const handleRefresh = () => {
    if (session) void loadSpools(session, true);
  };

  const handleOpenSpool = (spool: Spool, tab: SpoolEditorTab = 'basic') => {
    setEditorTab(tab);
    setSelectedSpool(spool);
  };

  const handleLogout = async () => {
    const confirmed = await confirmAction({
      title: '退出当前账号？',
      message: '退出后将清除本机保存的登录态，未保存的编辑不会保留。',
      confirmLabel: '退出登录',
      destructive: true,
    });
    if (!confirmed) return;
    if (session && !session.demo) {
      try {
        await logoutSession(session);
      } catch {
        // The local session is cleared even if the remote service is unreachable.
      }
    }
    await expireSession();
  };

  const handleForceRfidEditChange = async (value: boolean) => {
    if (value && !forceRfidEdit) {
      const confirmed = await confirmAction({
        title: '开启 RFID 强制修改？',
        message:
          '该模式会直接覆盖 RFID 料盘的品牌、型号和颜色，可能与 Bambu Studio、Handy 或实体标签数据冲突。',
        confirmLabel: '了解风险并开启',
        destructive: true,
      });
      if (!confirmed) return;
    }
    handlePreferencesChange({ ...preferences, forceRfidEdit: value });
  };

  const handlePreferencesChange = (next: AppPreferences) => {
    void savePreferences(next, preferences).catch((err) => {
      setPreferenceError(err instanceof Error ? err.message : '本地偏好保存失败。');
    });
  };

  const handleUploadPreferences = async () => {
    if (!session || session.demo) {
      throw new Error('请先登录后再同步云端偏好。');
    }
    try {
      const latest = await loadPreferences();
      await uploadCloudPreferences(session, syncablePreferences(latest, sessionOwner(session)));
    } catch (err) {
      await recoverIfUnauthorized(err);
      throw err;
    }
  };

  const handlePullPreferences = async () => {
    if (!session || session.demo) {
      throw new Error('请先登录后再同步云端偏好。');
    }
    try {
      const snapshot = await fetchCloudPreferences(session);
      if (!snapshot.preferences) return false;
      const local = await loadPreferences();
      await replacePreferences(restoreCloudPreferences(snapshot.preferences, local, sessionOwner(session)));
      return true;
    } catch (err) {
      await recoverIfUnauthorized(err);
      throw err;
    }
  };

  const persistSpoolWeightPreference = async (
    spoolId: number,
    tarePresetId: string,
    extraPresetId: string,
    reserveWeight: number,
  ) => {
    if (!session) throw new Error('登录状态已失效，无法保存料盘设置。');
    const key = spoolWeightPreferenceKey(sessionOwner(session), spoolId);
    await updatePreferences((latest) => ({
      ...latest,
      spoolWeights: { ...latest.spoolWeights, [key]: { tarePresetId, extraPresetId, reserveWeight } },
    }));
  };

  const handleImportPreferences = async (
    mode: 'merge' | 'replace',
    content: string,
  ) => {
    if (!content.trim()) {
      throw new Error('请先在输入框中粘贴偏好 JSON。');
    }
    let imported: unknown;
    try {
      imported = JSON.parse(content);
    } catch {
      throw new Error('输入内容不是有效的 JSON。');
    }
    if (!imported || typeof imported !== 'object' || Array.isArray(imported)) {
      throw new Error('JSON 内容必须是偏好数据对象。');
    }
    if (!session) throw new Error('请先登录。');
    const ids = spools.map((spool) => spool.id);
    const normalized = normalizePreferences(imported);
    const legacy = ids.filter((id) => normalized.spoolWeights[String(id)]);
    if (legacy.length && !await confirmAction({
      title: '确认料盘归属',
      message: `备份中有 ${legacy.length} 个料盘编号与当前耗材库匹配。确认将其重量偏好导入当前账号？`,
      confirmLabel: '确认导入',
    })) return false;
    const scoped = bindSpoolWeights(normalized, sessionOwner(session), legacy);
    if (mode === 'replace') {
      const confirmed = await confirmAction({
        title: '替换当前本地偏好？',
        message:
          `将覆盖品牌 ${normalized.customBrands.length + Object.keys(normalized.customTypes).length} 项、` +
          `颜色 ${normalized.customColors.length} 项、` +
          `皮重预设 ${normalized.customTarePresets.length + normalized.customExtraPresets.length} 项和全部显示设置。`,
        confirmLabel: '确认替换',
        destructive: true,
      });
      if (!confirmed) return false;
    }
    if (mode === 'replace') await replacePreferences(scoped);
    else await updatePreferences((latest) => mergePreferences(latest, {
      ...imported, spoolWeights: scoped.spoolWeights,
    }));
    return true;
  };

  const saveWeightDraft = async (spool: Spool, draft: number | ConsumptionResult) => {
    if (!session) throw new Error('登录状态已失效。');
    invalidateSpoolRequests();
    try {
      const saved = await saveSpoolWeight(session, spool, draft, async () =>
        (Platform.OS === 'android' ? (await readWidgetSnapshot(session))?.spools : null) ?? spools,
      );
      invalidateSpoolRequests();
      setSpools(saved.spools);
      setLastSyncedAt(Date.now());
      return saved.spool;
    } catch (err) {
      if (err instanceof StockChangedError) {
        setSpools((list) => list.map((item) => item.id === spool.id ? err.spool : item));
      }
      await recoverIfUnauthorized(err);
      throw err;
    }
  };

  const handleDepleteSpool = async (spool: Spool) => {
    await saveWeightDraft(spool, 0);
  };

  const handleDeleteSpool = async (spool: Spool) => {
    if (!session) throw new Error('登录状态已失效。');
    invalidateSpoolRequests();
    try {
      if (!session.demo) await deleteSpool(session, spool.id);
      invalidateSpoolRequests();
      setLastSyncedAt(Date.now());
      setSpools((current) => current.filter((item) => item.id !== spool.id));
      const scopedKey = spoolWeightPreferenceKey(sessionOwner(session), spool.id);
      if (scopedKey in preferences.spoolWeights) {
        const spoolWeights = { ...preferences.spoolWeights };
        delete spoolWeights[scopedKey];
        const next = { ...preferences, spoolWeights };
        setPreferences(next);
        try {
          setPreferences(await savePreferences(next, preferences));
        } catch {
          setPreferences(preferences);
          throw new Error('料盘已删除，但本地重量配置清理失败。');
        }
      }
    } catch (err) {
      await recoverIfUnauthorized(err);
      throw err;
    }
  };

  const handleSaveBasic = async (spool: Spool, update: SpoolUpdate) => {
    if (!session) throw new Error('登录状态已失效。');
    invalidateSpoolRequests();
    if (session.demo) {
      setLastSyncedAt(Date.now());
      setSpools((current) =>
        current.map((item) => (item.id === spool.id ? { ...item, ...update } : item)),
      );
      return;
    }

    try {
      await updateSpool(session, spool, update);
      const refreshed = await getSpools(session);
      const fresh = refreshed.find((item) => item.id === spool.id);
      if (!fresh) throw new Error('修改后未能从云端重新读取该料盘。');

      const mismatches: string[] = [];
      if (update.filamentVendor && fresh.filamentVendor !== update.filamentVendor) {
        mismatches.push('品牌');
      }
      if (update.filamentType && fresh.filamentType !== update.filamentType) {
        mismatches.push('类型');
      }
      if (update.filamentName && fresh.filamentName !== update.filamentName) {
        mismatches.push('耗材型号');
      }
      const normalize = (value?: string) => (value || '').replace('#', '').toUpperCase();
      if (update.color && normalize(fresh.color) !== normalize(update.color)) {
        mismatches.push('颜色');
      }
      if (update.note !== undefined && (fresh.note || '') !== update.note) {
        mismatches.push('备注');
      }
      if (update.displayName !== undefined && (fresh.displayName || '') !== update.displayName) {
        mismatches.push('名称');
      }
      if (mismatches.length) {
        throw new Error(
          `云端未保留 ${mismatches.join('、')}。该 RFID 料盘可能由标签数据锁定。`,
        );
      }
      invalidateSpoolRequests();
      setSpools(refreshed);
      setLastSyncedAt(Date.now());
    } catch (err) {
      await recoverIfUnauthorized(err);
      throw err;
    }
  };

  if (booting) return <BootScreen />;
  if (!session) {
    return (
      <>
        <LoginScreen onAuthenticated={handleAuthenticated} />
        <StatusBar style={dark ? 'light' : 'dark'} />
      </>
    );
  }

  const syncStatus: SyncStatus = loading || refreshing
    ? { state: 'syncing', label: session.demo ? '正在刷新本地数据' : '正在同步云端' }
    : error
      ? { state: 'error', label: '同步失败' }
      : session.demo
        ? { state: 'success', label: '本地数据' }
        : lastSyncedAt
          ? {
              state: 'success',
              label: `已同步 ${new Date(lastSyncedAt).toLocaleTimeString([], {
                hour: '2-digit', minute: '2-digit', hour12: false,
              })}`,
            }
          : { state: 'idle', label: '尚未同步' };

  return (
    <View style={styles.appRoot}>
    <View style={styles.app}>
      <LinearGradient
        colors={[
          dark ? 'rgba(136,201,170,0.09)' : 'rgba(35,107,85,0.11)',
          dark ? 'rgba(136,201,170,0.025)' : 'rgba(35,107,85,0.035)',
          'rgba(35,107,85,0)',
        ]}
        end={{ x: 0.5, y: 1 }}
        locations={[0, 0.52, 1]}
        pointerEvents="none"
        start={{ x: 0.5, y: 0 }}
        style={styles.ambient}
      />

      {desktop ? (
        <View style={[styles.navArea, { paddingTop: Math.max(16, insets.top) }]}>
          <AppNav
            desktop
            onShowUpdates={openUpdates}
            disabled={printBusy}
            onChangeView={setView}
            onLogout={handleLogout}
            session={session}
            syncStatus={syncStatus}
            view={view}
          />
        </View>
      ) : null}

      <View style={[styles.main, !desktop && { paddingTop: insets.top }]}>
        {preferenceError ? (
          <Text accessibilityLiveRegion="polite" style={{ color: colors.danger, padding: 12 }}>{preferenceError}</Text>
        ) : null}
        {view === 'library' ? (
          <LibraryView
            canNotify={!showUpdates && !selectedSpool && !selectedPrint && !printBusy}
            onShowUpdates={desktop ? undefined : openUpdates}
            error={error}
            loading={loading}
            onOpenSpool={handleOpenSpool}
            onRefresh={handleRefresh}
            onStateChange={setLibraryState}
            refreshing={refreshing}
            spools={spools}
            syncStatus={syncStatus}
            state={libraryState}
          />
        ) : view === 'catalog' ? (
          <CatalogView
            catalog={catalog}
            onChange={handlePreferencesChange}
            preferences={preferences}
            presets={presets}
          />
        ) : view === 'settings' ? (
          <SettingsView
            onShowUpdates={openUpdates}
            spoolIds={spools.map((item) => item.id)}
            catalog={catalog}
            forceRfidEdit={forceRfidEdit}
            session={session}
            syncStatus={syncStatus}
            onForceRfidEditChange={handleForceRfidEditChange}
            onImportPreferences={handleImportPreferences}
            onLogout={handleLogout}
            onPreferencesChange={handlePreferencesChange}
            onPullPreferences={handlePullPreferences}
            onUploadPreferences={handleUploadPreferences}
            preferences={preferences}
            presets={presets}
          />
        ) : null}
        <PrintHistoryView
          active={view === 'prints'}
          session={session}
          spools={spools}
          selected={selectedPrint}
          select={selectPrint}
          busy={printBusy}
          setBusy={setPrintBusy}
          onSave={saveWeightDraft}
          onError={recoverIfUnauthorized}
          onCheck={async () => {
            if (session.demo) return spools;
            invalidateSpoolRequests();
            const fresh = await getSpools(session);
            setSpools(fresh);
            setLastSyncedAt(Date.now());
            return fresh;
          }}
        />
      </View>

      {!desktop ? (
        <View
          style={[
            styles.mobileNavArea,
            { paddingBottom: Math.max(12, insets.bottom) },
          ]}
        >
          <AppNav
            desktop={false}
            disabled={printBusy}
            onChangeView={setView}
            onLogout={handleLogout}
            session={session}
            syncStatus={syncStatus}
            view={view}
          />
        </View>
      ) : null}

    </View>
      {showUpdates && <UpdateNotice onClose={() => setShowUpdates(false)} />}
      <SpoolEditorModal
        catalog={catalog}
        forceRfidEdit={forceRfidEdit}
        initialTab={editorTab}
        onClose={() => setSelectedSpool(null)}
        onDelete={handleDeleteSpool}
        onDeplete={handleDepleteSpool}
        onSaveConsumption={saveWeightDraft}
        onWeightMemoryChange={persistSpoolWeightPreference}
        onSaveBasic={handleSaveBasic}
        onSaveWeight={saveWeightDraft}
        preferenceOwner={session ? sessionOwner(session) : ''}
        preferences={preferences}
        presets={presets}
        spool={selectedSpool}
        visible={selectedSpool !== null}
      />
      <StatusBar style={dark ? 'light' : 'dark'} />
    </View>
  );
}

function BootScreen() {
  const dark = useIsDarkTheme();
  return (
    <View style={styles.boot}>
      <View style={styles.bootMark}>
        <Cloud color={colors.white} size={24} strokeWidth={1.8} />
      </View>
      <Text style={styles.bootTitle}>余量</Text>
      <ActivityIndicator color={colors.primary} size="small" style={styles.bootSpinner} />
      <StatusBar style={dark ? 'light' : 'dark'} />
    </View>
  );
}

const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
  },
  app: {
    backgroundColor: colors.background,
    flex: 1,
    overflow: 'hidden',
  },
  ambient: {
    height: 460,
    left: 0,
    position: 'absolute',
    top: 0,
    width: '100%',
  },
  navArea: {
    paddingHorizontal: 16,
  },
  main: {
    flex: 1,
  },
  mobileNavArea: {
    flexShrink: 0,
    paddingHorizontal: 12,
  },
  boot: {
    alignItems: 'center',
    backgroundColor: colors.background,
    flex: 1,
    justifyContent: 'center',
  },
  bootMark: {
    alignItems: 'center',
    backgroundColor: colors.buttonPrimary,
    borderRadius: radii.medium,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  bootTitle: {
    color: colors.ink,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 19,
    marginTop: 12,
  },
  bootSpinner: {
    marginTop: 20,
  },
});
