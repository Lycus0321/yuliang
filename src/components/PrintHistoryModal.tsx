import { ChevronRight, History, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { confirmAction } from '../confirm';
import { parseGrams } from '../consumption';
import { readPrintHistory, writePrintLog } from '../printHistory';
import {
  applyPrintWeight, canLog, hasMaterialConflict, initialGrams, logLabel, signature, targetWeight,
  type LogAction, type LogChange, type PrintLog, type PrintLogs, type PrintTask,
} from '../printTasks';
import { setAppBusy } from '../pwa';
import { colors, radii, type } from '../theme';
import type { Session, Spool } from '../types';
import { spoolColor, spoolName } from '../widgets/model';

type Props = {
  session: Session;
  spools: Spool[];
  onClose: () => void;
  onSave: (spool: Spool, weight: number) => Promise<Spool>;
  onCheck: () => Promise<Spool[]>;
  onError: (error: unknown) => Promise<boolean>;
};

function date(time?: number) {
  if (!time) return '—';
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function duration(seconds?: number) {
  if (seconds === undefined) return '—';
  if (seconds < 60) return seconds + ' 秒';
  return (seconds >= 3600 ? Math.floor(seconds / 3600) + ' 小时 ' : '') + Math.floor(seconds / 60) % 60 + ' 分';
}

function estimate(value?: number) {
  return value === undefined ? '预估未知' : '预估 ' + Number(value.toFixed(2)) + ' g';
}

function Button({ label, onPress, disabled, primary }: {
  label: string; onPress: () => void; disabled?: boolean; primary?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [s.button, primary && s.primary, (pressed || disabled) && s.dim]}>
      <Text style={[s.buttonText, primary && s.white]}>{label}</Text>
    </Pressable>
  );
}

function Summary({ task, log }: { task: PrintTask; log?: PrintLog }) {
  return (
    <View style={s.stack}>
      <View style={s.row}>
        <Text style={[s.heading, s.grow]}>{task.name}</Text>
        <Text style={s.badge}>{logLabel(task, log)}</Text>
      </View>
      <Text style={s.meta}>
        <Text style={task.status === '已完成' ? s.green : s.warn}>{task.status}</Text>
        {'  ·  ' + task.printer + '  ·  ' + estimate(task.estimate)}
      </Text>
      <Text style={s.meta}>{date(task.start)} → {date(task.end)}　耗时 {duration(task.seconds)}</Text>
    </View>
  );
}

export function PrintHistoryModal({ session, spools, onClose, onSave, onCheck, onError }: Props) {
  const insets = useSafeAreaInsets();
  const [tasks, setTasks] = useState<PrintTask[]>();
  const [logs, setLogs] = useState<PrintLogs>({});
  const [selected, select] = useState<PrintTask>();
  const [cursor, setCursor] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const log = selected && logs[selected.id];

  useEffect(() => {
    setAppBusy('print-history', true);
    return () => setAppBusy('print-history', false);
  }, []);

  async function run(operation: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (e) {
      if (!await onError(e)) setError(e instanceof Error ? e.message : '操作未确认，请重新获取记录。');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function back() {
    if (lock.current) return;
    setError('');
    if (selected) select(undefined);
    else onClose();
  }

  function fetchPage(after?: string) {
    void run(async () => {
      const page = await readPrintHistory(session, after);
      const previous = after ? tasks ?? [] : [];
      const ids = new Set(previous.map(t => t.id));
      const added = page.tasks.filter(t => !ids.has(t.id));
      setTasks([...previous, ...added]);
      setCursor(page.next !== after ? page.next : undefined);
      setLogs(old => after ? { ...old, ...page.logs } : page.logs);
    });
  }

  async function persist(change: LogChange) {
    const next = await writePrintLog(session, change);
    setLogs(old => ({ ...old, [change.id]: next }));
    return next;
  }

  return (
    <Modal animationType="fade" transparent visible onRequestClose={back}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[s.overlay, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
        <View style={s.panel}>
          <View style={s.header}>
            <History color={colors.primary} size={21} />
            <Text style={[s.title, s.grow]}>{selected ? '核对耗材' : '打印记录'}</Text>
            {busy && <ActivityIndicator color={colors.primary} />}
            {selected ? <Button label="返回列表" disabled={busy} onPress={back} /> : (
              <Pressable accessibilityRole="button" accessibilityLabel="关闭打印记录" disabled={busy} onPress={back} style={s.button}>
                <X color={colors.ink} size={18} />
              </Pressable>
            )}
          </View>
          {error ? <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text> : null}
          <ScrollView key={selected?.id ?? 'list'} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
            {!selected ? <>
              <Text style={s.meta}>手动获取拓竹云端任务。查看记录不会扣减库存。</Text>
              {!session.demo && <Text style={s.warn}>
                {Platform.OS === 'web' ? '网页端共享记账记录，App 单独保存。' : '记账记录仅保存在本机。'}
                请勿在不同端重复扣减。
              </Text>}
              <Button label={tasks ? '重新获取' : '获取打印记录'} primary disabled={busy} onPress={() => fetchPage()} />
              {tasks?.length === 0 && <Text style={s.meta}>暂无打印记录。</Text>}
              {tasks?.map(task => (
                <Pressable key={task.id} accessibilityRole="button" disabled={busy}
                  onPress={() => { setError(''); select(task); }}
                  style={({ pressed }) => [s.card, s.row, pressed && s.dim]}>
                  <Summary task={task} log={logs[task.id]} />
                  <ChevronRight color={colors.muted} size={18} />
                </Pressable>
              ))}
              {cursor && <Button label="加载更早记录" disabled={busy} onPress={() => fetchPage(cursor)} />}
            </> : <>
              <Summary task={selected} log={log} />
              {!canLog(selected) || hasMaterialConflict(selected, log) ? <>
                  <Text style={s.warn}>{!canLog(selected)
                    ? '任务未结束或状态未知，暂不可记账。'
                    : '材料明细已变化，已暂停扣减。请核对原记录。'}</Text>
                  {log?.pending ? (
                    <MaterialRow key={selected.id + ':paused:' + log.pending.index}
                      {...{ index: log.pending.index, task: selected, log, spools, busy, run, persist, onSave, onCheck }}
                      paused />
                  ) : null}
                </>
                : <>
                  <Text style={s.meta}>切片预估不是实测用量。请核对当时的料盘，逐项确认。
                    {selected.status === '失败或取消' ? '本次打印中断，请填写实际用量，未用料填 0。' : '预填值按整克取整，可修改。'}
                  </Text>
                  {selected.materials.map((part, index) => (
                    <MaterialRow key={selected.id + ':' + index} {...{ index, task: selected, log, spools, busy, run, persist, onSave, onCheck }} />
                  ))}
                </>}
            </>}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type RowProps = Pick<Props, 'spools' | 'onSave' | 'onCheck'> & {
  index: number; task: PrintTask; log?: PrintLog; busy: boolean; paused?: boolean;
  run: (operation: () => Promise<unknown>) => Promise<void>;
  persist: (change: LogChange) => Promise<PrintLog>;
};

function MaterialRow({ index, task, log, spools, busy, paused, run, persist, onSave, onCheck }: RowProps) {
  const part = task.materials[index];
  const entry = log?.entries[index];
  const pending = log?.pending?.index === index ? log.pending : undefined;
  const saved = entry?.kind === 'saved' ? entry : undefined;
  const [id, setId] = useState<number>();
  const [text, setText] = useState(entry && entry.kind !== 'ignore' ? String(entry.grams) : part ? initialGrams(task, part) : '');
  const [choosing, choose] = useState(false);
  const [editing, edit] = useState(false);
  const spool = spools.find(item => item.id === (pending?.spoolId ?? saved?.spoolId ?? id));
  const disabled = busy || !!log?.pending;
  const grams = parseGrams(text);
  const valid = Number.isInteger(grams) && grams >= 0 && grams <= 10000;
  const name = spool ? spoolName(spool) + ' · #' + spool.id : pending ? '#' + pending.spoolId : '请选择料盘';
  function record(action: LogAction) {
    return persist({
      id: task.id, index, revision: log?.revision ?? 0,
      signature: log?.pending ? log.signature : signature(task), action,
    });
  }
  function preview(value: number) {
    if (!spool) return '';
    const after = targetWeight(entry, { spoolId: spool.id, before: spool.netWeight ?? NaN, grams: value });
    return spool.netWeight + ' g → ' + after + ' g';
  }
  let change = '';
  let warning = '';
  try {
    if (text && !valid) warning = '请输入 0 至 10000 的整数克数。';
    else if (text && (grams !== 0 || saved)) change = preview(grams);
  } catch (error) {
    warning = (error as Error).message;
  }

  function write(value: number) {
    if (!spool) return;
    void run(async () => {
      const title = value === 0 ? '撤销扣减' : saved ? '确认修正' : '确认扣减';
      const message = [task.name, name, preview(value),
        saved ? '原用量 ' + saved.grams + ' g，仅调整差额。' : '确认该任务尚未扣减。',
        '若已重新称重或在其他端记账，请取消。'].join('\n');
      if (!await confirmAction({ title, message, confirmLabel: title })) return;
      await applyPrintWeight(task, log, index, spool, value, persist, onSave);
      edit(false);
      if (value === 0) { setId(undefined); setText(initialGrams(task, part)); }
    });
  }

  function resolvePending() {
    if (!pending) return;
    void run(async () => {
      if (Date.now() - pending.since < 60000) throw new Error('上次写入可能还在进行，请在发起写入 1 分钟后核对。');
      const latest = (await onCheck()).find(item => item.id === pending.spoolId);
      const expected = targetWeight(entry, pending);
      const current = latest?.netWeight;
      if (current !== expected && current !== pending.before) throw new Error('余量与写入前后均不符，请先核对该料盘。');
      const applied = current === expected;
      const title = applied ? '标记已写入' : '标记未写入';
      const message = name + ' 当前 ' + current + ' g，原余量 ' + pending.before + ' g，目标 ' + expected + ' g。\n确认结果无误且没有其他写入进行中？仅更新记录，不改库存。';
      if (!await confirmAction({ title, message, confirmLabel: title })) return;
      await record({ kind: applied ? 'commit' : 'cancel' });
      edit(false);
      if (applied && pending.grams === 0) {
        setId(undefined);
        setText(part ? initialGrams(task, part) : '');
      } else if (applied) setText(String(pending.grams));
    });
  }

  if (paused) {
    if (!pending) return null;
    const expected = targetWeight(entry, pending);
    return (
      <View style={s.card}>
        <Text style={s.heading}>待核对项目 #{index + 1}</Text>
        <Text style={s.warn}>本次仅核对原写入，不会再次扣减。</Text>
        <Text style={s.meta}>原记录：#{pending.spoolId}　{pending.before} g → {expected} g</Text>
        <Button label="刷新余量并核对" disabled={busy} onPress={resolvePending} />
      </View>
    );
  }

  return (
    <View style={s.card}>
      <View style={s.row}>
        {part.color && <View style={[s.dot, { backgroundColor: part.color }]} />}
        <Text style={[s.heading, s.grow]}>{index + 1} · {part.name}</Text>
        <Text style={s.meta}>{estimate(part.estimate)}</Text>
      </View>
      {pending ? <>
        <Text style={s.warn}>写入待核对 · #{pending.spoolId}　{pending.before} g → {targetWeight(entry, pending)} g</Text>
        <Text style={s.meta}>请在发起写入 1 分钟后核对。核对只更新记录，不会再次扣减。</Text>
        <Button label="刷新余量并核对" disabled={busy} onPress={resolvePending} />
      </> : entry && !editing ? <>
        <Text style={s.green}>{entry.kind === 'ignore' ? '已忽略' : entry.kind === 'note'
          ? '仅记录 ' + entry.grams + ' g，未改库存'
          : (spool ? name : '#' + entry.spoolId) + ' · 已扣减 ' + entry.grams + ' g'}</Text>
        {saved ? <>
          {spool?.netWeight !== saved.after && <Text style={s.warn}>余量已变化，请核实是否已重新称重。</Text>}
          <View style={s.row}>
            <Button label="修正用量" disabled={disabled || !spool} onPress={() => { setText(String(saved.grams)); edit(true); }} />
            <Button label="撤销扣减" disabled={disabled || !spool} onPress={() => write(0)} />
          </View>
        </> : <Button label="重新处理" disabled={disabled} onPress={() => run(() => record({ kind: 'reset' }))} />}
      </> : <>
        <Button label={name + (spool ? '　' + (spool.netWeight ?? '—') + ' g' : '')}
          disabled={disabled || !!saved} onPress={() => choose(!choosing)} />
        {choosing && spools.map(item => (
          <Pressable key={item.id} accessibilityRole="button" style={s.option} disabled={disabled}
            onPress={() => { setId(item.id); choose(false); }}>
            <View style={[s.dot, { backgroundColor: spoolColor(item) }]} />
            <Text style={[s.meta, s.grow]}>{spoolName(item)} · {item.filamentType} · #{item.id}</Text>
            <Text style={s.green}>{item.netWeight ?? '—'} g</Text>
          </Pressable>
        ))}
        {choosing && !spools.length && <Text style={s.warn}>暂无可选料盘，请先刷新耗材库。</Text>}
        <View style={s.row}>
          <Text style={s.meta}>实际用量</Text>
          <TextInput accessibilityLabel={'材料 ' + (index + 1) + ' 实际用量'} editable={!disabled} keyboardType="number-pad"
            value={text} onChangeText={setText} style={s.input} placeholder="输入整数" placeholderTextColor={colors.muted} />
          <Text style={s.meta}>g</Text>
        </View>
        {warning ? <Text style={s.warn}>{warning}</Text> : change ? <Text style={s.green}>余量 {change}</Text> : null}
        <View style={s.wrap}>
          <Button label={saved ? grams === 0 ? '撤销扣减' : '确认修正' : '确认扣减'} primary
            disabled={disabled || !valid || !change} onPress={() => write(grams)} />
          {saved ? <Button label="取消" disabled={disabled} onPress={() => edit(false)} /> : <>
            <Button label="仅记录" disabled={disabled || !valid} onPress={() => run(() => record({ kind: 'note', grams }))} />
            <Button label="忽略" disabled={disabled} onPress={() => run(() => record({ kind: 'ignore' }))} />
          </>}
        </View>
      </>}
    </View>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.overlay, paddingHorizontal: 10 },
  panel: { maxHeight: '100%', width: '100%', maxWidth: 580, backgroundColor: colors.background, borderRadius: 18, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, backgroundColor: colors.surface },
  content: { padding: 16, gap: 12 },
  card: { backgroundColor: colors.surface, borderRadius: radii.input, padding: 14, gap: 10, borderWidth: 1, borderColor: colors.line },
  stack: { gap: 6, flexShrink: 1, flexGrow: 1 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  option: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 44, borderBottomWidth: 1, borderColor: colors.line },
  wrap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  grow: { flex: 1 },
  title: { ...type.title, color: colors.ink },
  heading: { color: colors.ink, fontSize: 16, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 13, lineHeight: 20 },
  green: { color: colors.primary, ...type.label },
  warn: { color: colors.orange, fontSize: 13, lineHeight: 19 },
  error: { color: colors.danger, backgroundColor: colors.dangerSoft, padding: 12 },
  dot: { width: 18, height: 18, borderRadius: 9, borderColor: colors.line, borderWidth: 1 },
  badge: { color: colors.primary, backgroundColor: colors.mint, ...type.label, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 },
  input: { flex: 1, height: 44, backgroundColor: colors.control, borderRadius: radii.control, paddingHorizontal: 12, color: colors.ink, fontSize: 16 },
  button: { minHeight: 44, borderRadius: radii.control, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, backgroundColor: colors.control },
  buttonText: { ...type.label, color: colors.ink },
  primary: { backgroundColor: colors.buttonPrimary },
  white: { color: colors.white },
  dim: { opacity: 0.5 },
});
