import { Bell, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { setAppBusy } from '../pwa';
import { colors, radii, shadow, type } from '../theme';
import {
  checkRelease, currentVersion, hasUpdate, markRead, releaseHistory, releaseUrl,
  storedHistory, unreadRelease, type Entry, type Release,
} from '../updateNotice';

type Props = { onClose?: () => void };

function HistoryItem({ item, first }: { item: Entry; first: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const long = item.notes.length > 90 || item.notes.split('\n').length > 3;
  return (
    <View style={s.entry}>
      <View style={s.track}>
        <View style={[s.dot, first && s.activeDot]} />
        <View style={s.line} />
      </View>
      <View style={s.entryBody}>
        <View style={s.row}>
          <Text style={s.entryTitle}>v{item.version}</Text>
          {item.version === currentVersion ? <Text style={s.tag}>当前版本</Text>
            : first && <Text style={s.tag}>最新版</Text>}
          {item.date && <Text style={s.date}>{item.date}</Text>}
        </View>
        <Text selectable numberOfLines={long && !expanded ? 3 : undefined} style={s.summary}>
          {item.notes || '此版本未提供更新说明。'}
        </Text>
        {long && <Pressable
          accessibilityRole="button"
          accessibilityLabel={(expanded ? '收起' : '展开') + ' v' + item.version}
          accessibilityState={{ expanded }}
          hitSlop={6}
          onPress={() => setExpanded(value => !value)}
          style={s.expand}
        >
          <Text style={s.expandLabel}>{expanded ? '收起' : '展开全文'}</Text>
        </Pressable>}
      </View>
    </View>
  );
}

export function UpdateNotice({ onClose }: Props) {
  const manual = !!onClose;
  const [release, setRelease] = useState<Release>();
  const [checking, setChecking] = useState(manual);
  const [offline, setOffline] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [history, setHistory] = useState(() => manual ? releaseHistory() : []);
  const visible = manual || !!release;

  useEffect(() => {
    let active = true;
    if (manual) {
      void storedHistory().then(async saved => {
        if (!active) return;
        setHistory(saved);
        const result = await checkRelease(true);
        if (!active) return;
        setRelease(result.release);
        setHistory(releaseHistory());
        setOffline(result.offline);
        setChecking(false);
      });
      return () => { active = false; };
    }
    if (visible) return;
    const check = () => {
      void unreadRelease(Platform.OS === 'web').then(next => {
        if (active && next) setRelease(next);
      });
    };
    check();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') check();
    });
    return () => { active = false; subscription.remove(); };
  }, [attempt, manual, visible]);

  useEffect(() => {
    if (!visible) return;
    setAppBusy('release', true);
    return () => setAppBusy('release', false);
  }, [visible]);

  if (!visible) return null;
  const update = release && hasUpdate(release);
  const android = Platform.OS === 'android';
  const download = !!(android && update && release.apk);
  const title = manual ? '更新公告' : update ? (android ? '发现新版本' : 'Android 新版发布') : '更新公告';
  function close() {
    if (release && (update || release.version === currentVersion)) void markRead(release.version);
    setRelease(undefined);
    setLinkError(false);
    onClose?.();
  }
  async function openRelease() {
    if (!release) return;
    try {
      await Linking.openURL(releaseUrl(release, download));
      close();
    } catch { setLinkError(true); }
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={close}>
      <View style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <View accessibilityViewIsModal testID="update-notice-panel" style={[s.panel, manual && s.historyPanel]}>
          <View style={s.header}>
            <View style={s.icon}><Bell color={colors.primary} size={20} /></View>
            <View style={s.copy}>
              <Text style={s.title}>{title}</Text>
              <Text style={s.meta}>{Platform.OS === 'web' ? '当前网页' : '当前版本'} v{currentVersion}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="关闭更新公告" hitSlop={8} onPress={close} style={s.close}>
              <X size={20} color={colors.muted} />
            </Pressable>
          </View>
          <ScrollView style={s.scroll} contentContainerStyle={s.body}>
            {manual ? <>
              <View style={s.row}>
                <Text style={s.historyTitle}>版本更新记录</Text>
                {checking && <ActivityIndicator color={colors.primary} />}
              </View>
              {!checking && offline && <Text style={s.meta}>检查失败，以下为本地保存的更新记录。</Text>}
              {history.map((item, index) => <HistoryItem key={item.version} item={item} first={index === 0} />)}
            </> : release && <>
                <View style={s.row}>
                  <Text style={s.version}>v{release.version}</Text>
                  {!offline && release.version === currentVersion && <Text style={s.tag}>当前版本</Text>}
                </View>
                <Text selectable style={s.notes}>{release.notes || '本次更新未填写说明，可前往发布页查看。'}</Text>
                {update && Platform.OS === 'web' && <Text style={s.meta}>网页端会自动更新，无需安装 APK。</Text>}
            </>}
          </ScrollView>
          {linkError && <Text style={s.error}>无法打开链接，请确认设备有可用浏览器。</Text>}
          <View style={s.footer}>
            <Pressable accessibilityRole="button" style={s.button} onPress={close}>
              <Text style={s.label}>{!manual && update ? '知道了' : '关闭'}</Text>
            </Pressable>
            {!checking && offline && <Pressable accessibilityRole="button" style={s.button}
              onPress={() => { setChecking(true); setLinkError(false); setAttempt(n => n + 1); }}>
              <Text style={s.label}>重试</Text>
            </Pressable>}
            {!checking && release && <Pressable accessibilityRole="button" style={[s.button, s.primary]} onPress={openRelease}>
              <Text style={[s.label, s.white]}>{download ? '下载 APK' : '查看发布页'}</Text>
            </Pressable>}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.overlay, paddingVertical: 16, paddingHorizontal: 10 },
  panel: { ...shadow, backgroundColor: colors.surfaceElevated, borderRadius: 18, width: '100%', maxWidth: 580, maxHeight: '85%', overflow: 'hidden' },
  historyPanel: { maxWidth: 800, maxHeight: '90%' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 18, gap: 12, borderBottomWidth: 1, borderColor: colors.line },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.mint },
  copy: { flex: 1, gap: 3 },
  title: { ...type.title, color: colors.ink },
  close: { padding: 6 },
  scroll: { flexShrink: 1, flexGrow: 0 },
  body: { paddingVertical: 20, paddingHorizontal: 14, gap: 12 },
  historyTitle: { ...type.label, color: colors.muted },
  entry: { flexDirection: 'row', gap: 12 },
  track: { width: 10, alignItems: 'center', paddingTop: 6 },
  dot: { width: 10, height: 10, borderWidth: 2, borderRadius: 5, borderColor: colors.mintStrong },
  activeDot: { backgroundColor: colors.primary, borderColor: colors.primary },
  line: { flex: 1, width: 1, backgroundColor: colors.line, marginTop: 5 },
  entryBody: { flex: 1, paddingBottom: 10, gap: 6 },
  entryTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.ink },
  date: { fontSize: 12, color: colors.muted, marginLeft: 'auto' },
  summary: { fontSize: 14, lineHeight: 22, color: colors.ink },
  expand: { alignSelf: 'flex-start', paddingVertical: 5 },
  expandLabel: { ...type.label, color: colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  version: { ...type.title, color: colors.primary },
  tag: { ...type.label, backgroundColor: colors.mint, color: colors.primary, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  notes: { ...type.body, color: colors.ink },
  meta: { fontSize: 13, lineHeight: 19, color: colors.muted },
  error: { color: colors.danger, paddingHorizontal: 18, paddingVertical: 8 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', padding: 14, borderTopWidth: 1, borderColor: colors.line, gap: 8 },
  button: { backgroundColor: colors.control, minHeight: 44, borderRadius: radii.control, justifyContent: 'center', paddingHorizontal: 14 },
  primary: { backgroundColor: colors.buttonPrimary },
  label: { ...type.label, color: colors.ink },
  white: { color: colors.white },
});
