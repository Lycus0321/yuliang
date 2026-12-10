import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ArrowLeft, Check, CheckCircle2, ChevronDown, Scale } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text as NativeText, TextInput, useColorScheme, View, type TextProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BambuApiError, getSpools, updateSpool } from '../api';
import { demoSpools } from '../demo';
import { defaultPreferences, loadPreferences, updatePreferences, type AppPreferences } from '../preferences';
import { availableExtraPresets, availableTarePresets, findTarePresetForFilament } from '../preferencesCatalog';
import { readSession } from '../storage';
import type { Session, Spool } from '../types';
import { sessionOwner, spoolColor, spoolLocation, spoolName, validateWeight } from '../widgets/model';
import { syncWidgets } from '../widgets/service';
import { readWidgetSnapshot } from '../widgets/storage';

const light = { surface: '#FFFFFF', ink: '#1D2924', muted: '#78827B', soft: '#F3F6F2', line: '#E5E9E5', green: '#236B55', buttonInk: '#FFFFFF', danger: '#B04B3F' };
const dark = { surface: '#202B25', ink: '#E9EFE8', muted: '#A1AFA2', soft: '#2B3830', line: '#354339', green: '#A4D5B3', buttonInk: '#1C3B28', danger: '#EDA598' };
const fontFamily = Platform.OS === 'web' ? 'Inter, Segoe UI, Microsoft YaHei, sans-serif' : 'sans-serif';

function Text({ style, ...props }: TextProps) {
  return <NativeText {...props} style={[{ fontFamily }, style]} />;
}

export default function WidgetWeightScreen() {
  const params = useLocalSearchParams<{ spoolId?: string | string[] }>();
  const idText = Array.isArray(params.spoolId) ? params.spoolId[0] : params.spoolId;
  const spoolId = idText && /^[0-9]+$/.test(idText) ? Number(idText) : NaN;
  return <WidgetWeightEditor key={idText || 'invalid'} spoolId={spoolId} />;
}

function WidgetWeightEditor({ spoolId }: { spoolId: number }) {
  const insets = useSafeAreaInsets();
  const isDark = useColorScheme() === 'dark';
  const p = isDark ? dark : light;
  const [session, setSession] = useState<Session | null>(null);
  const [spool, setSpool] = useState<Spool | null>(null);
  const [preferences, setPreferences] = useState<AppPreferences>(defaultPreferences);
  const [gross, setGross] = useState('');
  const [tareId, setTareId] = useState('generic-200');
  const [extraId, setExtraId] = useState('extra-none');
  const [dropdown, setDropdown] = useState<'tare' | 'extra' | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<number | null>(null);
  const [widgetSynced, setWidgetSynced] = useState(false);
  const savingRef = useRef(false);
  const tares = availableTarePresets(preferences);
  const extras = availableExtraPresets(preferences);
  const tare = tares.find((item) => item.id === tareId) || { id: 'generic-200', name: '通用空盘', grams: 200 };
  const extra = extras.find((item) => item.id === extraId) || { id: 'extra-none', name: '无', grams: 0 };
  const result = validateWeight(gross, tare.grams, extra.grams);

  useEffect(() => {
    let active = true;
    let loadVersion = 0;
    let appState = AppState.currentState;
    const load = async (isCurrent: () => boolean) => {
      if (!Number.isSafeInteger(spoolId)) throw new Error('料盘链接无效，请从桌面小组件重新打开。');
      const [stored, prefs] = await Promise.all([readSession(), loadPreferences()]);
      if (!isCurrent()) return;
      setLoading(true); setSaved(null); setError(''); setExpired(false); setSpool(null); setWidgetSynced(false); setDropdown(null);
      if (!stored) { setExpired(true); return; }
      setSession(stored);
      const cached = await readWidgetSnapshot(stored);
      let spools: Spool[];
      try {
        spools = stored.demo ? cached?.spools || demoSpools : await getSpools(stored);
        if (!isCurrent()) return;
        await syncWidgets(stored, spools, Date.now());
      } catch (err) {
        if (err instanceof BambuApiError && err.status === 401) {
          if (!isCurrent()) return;
          setExpired(true);
          await syncWidgets(stored, [], null, 'expired');
          return;
        }
        spools = cached?.spools || [];
        if (isCurrent()) setError('网络未连接，显示上次数据。输入会保留，连接后可重试保存。');
      }
      if (!isCurrent()) return;
      const selected = spools.find((item) => item.id === spoolId);
      if (!selected) throw new Error('该料盘已移除，请返回桌面刷新小组件。');
      const savedMemory = prefs.spoolWeights[String(spoolId)];
      const availableTares = availableTarePresets(prefs);
      const availableExtras = availableExtraPresets(prefs);
      const selectedTare = availableTares.find((item) => item.id === savedMemory?.tarePresetId)
        || findTarePresetForFilament(prefs, selected.filamentVendor || 'Bambu Lab', selected.filamentName || selected.filamentType || 'PLA Basic')
        || availableTares.find((item) => item.id === prefs.defaultTarePresetId)
        || availableTares[0] || { id: 'generic-200', grams: 200 };
      const selectedExtra = availableExtras.find((item) => item.id === (savedMemory?.extraPresetId || prefs.defaultExtraPresetId))
        || availableExtras[0] || { id: 'extra-none', grams: 0 };
      setPreferences(prefs); setSpool(selected); setTareId(selectedTare.id); setExtraId(selectedExtra.id);
      setGross(String(Math.round((selected.netWeight || 0) + selectedTare.grams + selectedExtra.grams)));
    };
    const reload = () => {
      // A save can finish while the app is in the background; keep that operation intact.
      if (savingRef.current) return;
      const version = ++loadVersion;
      const isCurrent = () => active && version === loadVersion;
      void load(isCurrent)
        .catch((err) => { if (isCurrent()) setError(err instanceof Error ? err.message : '读取料盘失败'); })
        .finally(() => { if (isCurrent()) setLoading(false); });
    };
    reload();
    const subscription = AppState.addEventListener('change', (nextState) => {
      const resumed = appState !== 'active' && nextState === 'active';
      appState = nextState;
      if (resumed) reload();
    });
    return () => { active = false; subscription.remove(); };
  }, [spoolId]);

  const leave = () => {
    if (savingRef.current) return;
    Keyboard.dismiss();
    if (Platform.OS === 'android') BackHandler.exitApp();
    else router.replace('/');
  };

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!savingRef.current) { Keyboard.dismiss(); BackHandler.exitApp(); }
      return true;
    });
    return () => subscription.remove();
  }, []);

  const save = async () => {
    if (savingRef.current || result.error || !spool || !session) return;
    savingRef.current = true; setSaving(true); setError(''); setDropdown(null); Keyboard.dismiss();
    const net = result.net;
    try {
      const active = await readSession();
      if (!active || active.token !== session.token || sessionOwner(active) !== sessionOwner(session)) {
        setExpired(true); return;
      }
      const cached = await readWidgetSnapshot(session);
      const currentSpools = session.demo ? cached?.spools || demoSpools : await getSpools(session);
      const current = currentSpools.find((item) => item.id === spool.id);
      if (!current) throw new Error('该料盘已移除，无法保存。请刷新桌面小组件。');
      if (!session.demo) await updateSpool(session, current, { netWeight: net });
      const nextSpools = currentSpools.map((item) => item.id === spool.id ? { ...item, netWeight: net } : item);
      // This timestamp is recorded by the save button handler, after the cloud write.
      // eslint-disable-next-line react-hooks/purity
      const synced = await syncWidgets(session, nextSpools, Date.now());
      // Remember selections only after the cloud write has succeeded.
      try {
        const next = await updatePreferences((latest) => ({
          ...latest, spoolWeights: { ...latest.spoolWeights, [String(spool.id)]: { tarePresetId: tare.id, extraPresetId: extra.id } },
        }));
        setPreferences(next);
      } catch { /* A failed local preference write must not turn a successful cloud write into a failure. */ }
      setSpool({ ...current, netWeight: net }); setSaved(net); setWidgetSynced(synced);
    } catch (err) {
      if (err instanceof BambuApiError && err.status === 401) {
        setExpired(true); await syncWidgets(session, [], null, 'expired');
      } else setError(`${err instanceof Error ? err.message : '保存失败'} 输入已保留，请重试。`);
    } finally { savingRef.current = false; setSaving(false); }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.page, { backgroundColor: p.surface, paddingTop: insets.top }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={[styles.nav, { borderBottomColor: p.line }]}>
        <Pressable accessibilityLabel="返回桌面" accessibilityRole="button" disabled={saving} onPress={leave} style={styles.back}><ArrowLeft size={21} color={p.ink} /></Pressable>
        <Text style={[styles.navTitle, { color: p.ink }]}>快速改重</Text><Text style={[styles.brand, { color: p.muted }]}>余量</Text>
      </View>
      {loading ? <View style={styles.center}><ActivityIndicator color={p.green} /><Text style={{ color: p.muted, marginTop: 14 }}>正在读取料盘…</Text></View>
        : expired || !spool ? <View style={styles.center}>
          <Scale size={40} color={p.green} /><Text style={[styles.title, { color: p.ink }]}>{expired ? '登录已过期' : '无法打开料盘'}</Text>
          <Text style={[styles.centerNote, { color: p.muted }]}>{expired ? '重新登录后，即可查看和修改云端料盘。' : error}</Text>
          <ActionButton label={expired ? '重新登录余量' : '打开耗材库'} onPress={() => router.replace('/')} palette={p} />
        </View>
        : saved !== null ? <View style={styles.success}>
          <View style={[styles.successIcon, { backgroundColor: p.soft }]}><Check size={30} color={p.green} /></View>
          <Text style={[styles.title, { color: p.ink }]}>重量已更新</Text>
          <Text style={[styles.centerNote, { color: p.muted }]}>{spoolName(spool)} · {(spool.slotId ?? 0) + 1} 号位</Text>
          <Text style={[styles.successWeight, { color: p.ink }]}>{saved}<Text style={[styles.unit, { color: p.muted }]}> g</Text></Text>
          <View style={styles.sync}><CheckCircle2 size={15} color={p.green} /><Text style={{ color: p.green, fontSize: 12 }}>{widgetSynced ? '桌面小组件已同步' : '重量已保存，请在桌面刷新小组件'}</Text></View>
          <ActionButton label="返回桌面" onPress={leave} palette={p} />
          <Pressable accessibilityRole="button" onPress={() => { setSaved(null); setGross(String(saved + tare.grams + extra.grams)); }} style={styles.editAgain}><Text style={{ color: p.muted }}>继续修改</Text></Pressable>
        </View> : <>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.identity}>
              <View style={[styles.spoolTile, { backgroundColor: p.soft }]}><View style={[styles.spoolDisc, { backgroundColor: spoolColor(spool) }]}><View style={[styles.spoolHole, { backgroundColor: p.soft }]} /></View></View>
              <View style={{ flex: 1 }}><Text numberOfLines={1} style={[styles.location, { color: p.muted }]}>{spoolLocation(spool)}</Text>
                <Text numberOfLines={2} style={[styles.spoolName, { color: p.ink }]}>{spoolName(spool)}</Text>
                <Text style={[styles.location, { color: p.muted }]}>{spool.filamentVendor || 'Bambu Lab'} · {spool.filamentName || spool.filamentType || '耗材'}</Text></View>
            </View>
            <Text style={[styles.label, { color: p.muted }]}>整盘总重</Text>
            <View style={[styles.weightEntry, { borderBottomColor: p.green }]}>
              <TextInput autoFocus accessibilityLabel="整盘总重，单位克" value={gross} onChangeText={(value) => { setGross(value); setError(''); }} keyboardType="number-pad" selectTextOnFocus maxLength={5} editable={!saving} style={[styles.input, { color: p.ink }]} selectionColor={p.green} />
              <Text style={[styles.unit, { color: p.muted }]}>g</Text>
            </View>
            <Text style={[styles.help, { color: p.muted }]}>当前余量 {Math.round(spool.netWeight || 0)} g</Text>
            <View style={styles.fields}>
              {(['tare', 'extra'] as const).map((field) => {
                const selected = field === 'tare' ? tare : extra;
                return <View key={field} style={{ flex: 1 }}><Text style={[styles.fieldLabel, { color: p.muted }]}>{field === 'tare' ? '空盘皮重' : '其他重量'}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={field === 'tare' ? '选择空盘皮重' : '选择其他重量'} disabled={saving} onPress={() => { Keyboard.dismiss(); setDropdown(dropdown === field ? null : field); }} style={[styles.select, { backgroundColor: p.soft, borderColor: p.line }]}>
                    <Text numberOfLines={1} style={[styles.selectText, { color: p.ink }]}>{selected.name} · {selected.grams} g</Text><ChevronDown size={14} color={p.muted} />
                  </Pressable></View>;
              })}
            </View>
            {dropdown ? <View style={[styles.options, { backgroundColor: p.soft, borderColor: p.line }]}>
              {(dropdown === 'tare' ? tares : extras).map((option) => <Pressable key={option.id} accessibilityRole="button" onPress={() => { if (dropdown === 'tare') setTareId(option.id); else setExtraId(option.id); setDropdown(null); setError(''); }} style={styles.option}><Text style={{ color: p.ink, flex: 1 }}>{option.name}</Text><Text style={{ color: p.muted }}>{option.grams} g</Text></Pressable>)}
            </View> : null}
            {error || result.error ? <Text accessibilityRole="alert" style={[styles.error, { color: p.danger }]}>{error || result.error}</Text> : null}
          </ScrollView>
          <View style={[styles.footer, { borderTopColor: p.line, paddingBottom: Math.max(16, insets.bottom) }]}>
            <View style={styles.result}><Text style={{ color: p.muted, fontSize: 12 }}>剩余净重</Text><Text style={[styles.net, { color: p.ink }]}>{result.error ? '—' : result.net}<Text style={{ fontSize: 12, color: p.muted }}> g</Text></Text></View>
            <ActionButton label={saving ? '正在保存…' : '保存重量'} onPress={() => void save()} disabled={saving || Boolean(result.error)} busy={saving} palette={p} />
            <Text style={[styles.footerNote, { color: p.muted }]}>{session?.demo ? '演示数据仅保存在本机' : '保存到拓竹云端，同时更新桌面小组件'}</Text>
          </View>
        </>}
    </KeyboardAvoidingView>
  );
}

function ActionButton({ label, onPress, disabled = false, busy = false, palette: p }: {
  label: string; onPress: () => void; disabled?: boolean; busy?: boolean; palette: typeof light;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button, { backgroundColor: p.green, opacity: disabled ? 0.45 : 1 }]}>
    {busy ? <ActivityIndicator color={p.buttonInk} /> : <Check size={18} color={p.buttonInk} />}
    <Text style={[styles.buttonText, { color: p.buttonInk }]}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  page: { flex: 1 }, nav: { height: 56, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingHorizontal: 12 },
  back: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }, navTitle: { fontSize: 16, fontWeight: '600' }, brand: { marginLeft: 'auto', marginRight: 12, fontSize: 12 },
  center: { flex: 1, padding: 28, alignItems: 'center', justifyContent: 'center' }, title: { fontSize: 22, fontWeight: '600', marginTop: 20 }, centerNote: { fontSize: 12, lineHeight: 21, textAlign: 'center', marginVertical: 14 },
  content: { padding: 24, paddingBottom: 32 }, identity: { flexDirection: 'row', gap: 14, alignItems: 'center', marginBottom: 32 },
  spoolTile: { width: 52, height: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }, spoolDisc: { width: 34, height: 34, borderRadius: 17, borderWidth: 3, borderColor: '#FFFFFF55', alignItems: 'center', justifyContent: 'center' }, spoolHole: { width: 9, height: 9, borderRadius: 5 },
  location: { fontSize: 11, lineHeight: 17 }, spoolName: { fontSize: 20, fontWeight: '600', marginVertical: 4 }, label: { fontSize: 13 },
  weightEntry: { borderBottomWidth: 2, flexDirection: 'row', alignItems: 'center', marginTop: 6 }, input: { flex: 1, minWidth: 0, fontSize: 56, fontWeight: '500', paddingVertical: 6, letterSpacing: -2, fontVariant: ['tabular-nums'], fontFamily, outlineWidth: 0 }, unit: { fontSize: 18, marginRight: 8 }, help: { fontSize: 11, marginTop: 9 },
  fields: { flexDirection: 'row', gap: 12, marginTop: 22 }, fieldLabel: { fontSize: 11, marginBottom: 7 }, select: { borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 5 }, selectText: { fontSize: 12, flex: 1 },
  options: { marginTop: 12, borderWidth: 1, borderRadius: 10, padding: 4 }, option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 12 }, error: { fontSize: 12, lineHeight: 20, marginTop: 16 },
  footer: { borderTopWidth: 1, paddingHorizontal: 24, paddingTop: 14 }, result: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }, net: { fontSize: 24, fontWeight: '600' },
  button: { minHeight: 48, width: '100%', borderRadius: 13, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }, buttonText: { fontSize: 14, fontWeight: '600' }, footerNote: { fontSize: 10, textAlign: 'center', marginTop: 11 },
  success: { flex: 1, padding: 28, alignItems: 'center', justifyContent: 'center' }, successIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' }, successWeight: { fontSize: 65, fontWeight: '500', letterSpacing: -3, marginTop: 16, marginBottom: 22 }, sync: { flexDirection: 'row', gap: 6, alignItems: 'center', marginBottom: 48 }, editAgain: { padding: 16 },
});
