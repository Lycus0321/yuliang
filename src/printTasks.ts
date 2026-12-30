import { MissingSpoolError, StockChangedError } from './consumption';
import type { Spool } from './types';

export type PrintMaterial = {
  name: string;
  color?: string;
  estimate?: number;
};

export type PrintTask = {
  id: string;
  name: string;
  printer: string;
  status: '已完成' | '失败或取消' | '打印中' | '状态未知';
  start?: number;
  end?: number;
  seconds?: number;
  estimate?: number;
  materials: PrintMaterial[];
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function label(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function amount(value: unknown) {
  if (typeof value !== 'number' && !/^\d+(\.\d+)?$/.test(label(value))) return;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function timestamp(value: unknown) {
  const n = amount(value);
  const time = n === undefined ? Date.parse(label(value)) : n < 1e12 ? n * 1000 : n;
  return time > 0 && time < 8640000000000000 ? time : undefined;
}

// The API paginates in response order, while the UI sorts by start time.
export function nextPrintCursor(data: Record<string, unknown>) {
  if (!Array.isArray(data.hits) || data.hits.length < 50) return;
  return taskId(object(data.hits[data.hits.length - 1]).id);
}

function taskId(value: unknown) {
  const id = Number.isSafeInteger(value) ? String(value) : label(value);
  return /^[1-9]\d{0,29}$/.test(id) ? id : undefined;
}

export function printTasks(data: Record<string, unknown>): PrintTask[] {
  if (!Array.isArray(data.hits)) throw new Error('无法识别打印记录。');
  const tasks = new Map<string, PrintTask>();
  for (const item of data.hits) {
    const raw = object(item);
    const id = taskId(raw.id);
    if (!id) continue;

    // Bambu reports a slice estimate, including for interrupted jobs.
    const estimate = amount(raw.weight);
    const start = timestamp(raw.startTime);
    const end = timestamp(raw.endTime);
    const status = typeof raw.status === 'number' || typeof raw.status === 'string' ? String(raw.status) : '';
    const parts = Array.isArray(raw.amsDetailMapping) ? raw.amsDetailMapping : [];
    const materials = (parts.length ? parts : [null]).map((part): PrintMaterial => {
      const info = object(part);
      const color = label(info.targetColor || info.sourceColor).replace(/^#/, '');
      return {
        name: label(info.filamentType) || label(info.targetFilamentType) || label(info.filamentId) || '耗材',
        color: /^[\da-f]{6}([\da-f]{2})?$/i.test(color) ? '#' + color.slice(0, 6) : undefined,
        estimate: amount(info.weight) ?? (parts.length <= 1 ? estimate : undefined),
      };
    });
    tasks.set(id, {
      id, name: label(raw.title) || label(raw.designTitle) || '打印任务 #' + id,
      printer: label(raw.deviceName) || label(raw.deviceModel) || label(raw.deviceId) || '未知打印机',
      status: status === '2' ? '已完成' : status === '3' ? '失败或取消' : status === '1' ? '打印中' : '状态未知',
      start, end: status === '1' ? undefined : end, seconds: status !== '1' && start && end && end >= start ? Math.round((end - start) / 1000) : undefined,
      estimate: estimate ?? (materials.every(m => m.estimate !== undefined)
        ? materials.reduce((sum, m) => sum + (m.estimate ?? 0), 0) : undefined),
      materials,
    });
  }
  if (data.hits.length && !tasks.size) throw new Error('打印任务缺少有效编号。');
  return [...tasks.values()].sort((a, b) => (b.start ?? 0) - (a.start ?? 0));
}

export function canLog(task: PrintTask) {
  return task.status === '已完成' || task.status === '失败或取消';
}

export function initialGrams(task: PrintTask, part: PrintMaterial) {
  return task.status === '已完成' && part.estimate !== undefined ? String(Math.round(part.estimate)) : '';
}

type Entry =
  | { kind: 'ignore' }
  | { kind: 'note'; grams: number }
  | { kind: 'saved'; grams: number; spoolId: number; after: number };

export type WritePlan = { spoolId: number; before: number; grams: number };
export type PrintLog = {
  revision: number;
  signature: string;
  entries: Record<number, Entry | undefined>;
  pending?: WritePlan & { index: number; since: number };
};
export type PrintLogs = Record<string, PrintLog | undefined>;
export type LogAction =
  | { kind: 'begin'; plan: WritePlan }
  | { kind: 'commit' | 'cancel' | 'reset' | 'ignore' }
  | { kind: 'note'; grams: number };

export type LogChange = {
  id: string;
  revision: number;
  signature: string;
  index: number;
  action: LogAction;
};

export function signature(task: PrintTask) {
  return JSON.stringify(task.materials.map(m => [m.name, m.color, m.estimate]));
}

export function hasMaterialConflict(task: PrintTask, log?: PrintLog) {
  return !!log && (!!log.pending || Object.keys(log.entries).length > 0) && log.signature !== signature(task);
}

// Never align an old journal with the cloud array by position after a change.
export function recordedTask(task: PrintTask, log: PrintLog): PrintTask | undefined {
  try {
    const rows: unknown = JSON.parse(log.signature);
    if (!Array.isArray(rows) || !rows.length) return;
    const materials: PrintMaterial[] = [];
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 3) return;
      const [name, color, estimate] = row;
      if (typeof name !== 'string' ||
          (color !== null && (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color))) ||
          (estimate !== null && (!Number.isFinite(estimate) || estimate < 0))) return;
      materials.push({ name, color: color ?? undefined, estimate: estimate ?? undefined });
    }
    const original = { ...task, materials };
    if (signature(original) === log.signature) return original;
  } catch {
    // A malformed signature cannot safely identify the original materials.
  }
}

export function logLabel(task: PrintTask, log?: PrintLog) {
  if (log?.pending || hasMaterialConflict(task, log)) return '待核对';
  const rows = Object.values(log?.entries ?? {});
  if (!rows.length) return canLog(task) ? '待处理' : '只读';
  if (rows.length !== task.materials.length) return '部分处理';
  if (rows.every(row => row?.kind === 'ignore')) return '已忽略';
  if (rows.every(row => row?.kind === 'note')) return '仅记录';
  return rows.every(row => row?.kind === 'saved') ? '已扣减' : '已处理';
}

function validGrams(n: number) {
  return Number.isInteger(n) && n >= 0 && n <= 10000;
}

function isGrams(value: unknown): value is number {
  return typeof value === 'number' && validGrams(value);
}

export function normalizePrintLog(value: unknown): PrintLog | undefined {
  const raw = object(value);
  if (!Number.isSafeInteger(raw.revision) || (raw.revision as number) < 0 ||
      typeof raw.signature !== 'string' || !raw.signature || raw.signature.length > 8192 ||
      !raw.entries || typeof raw.entries !== 'object' || Array.isArray(raw.entries)) {
    return;
  }
  try {
    const rows: unknown = JSON.parse(raw.signature);
    if (!Array.isArray(rows) || !rows.length) return;
  } catch {
    return;
  }
  const entries: Record<number, Entry | undefined> = {};
  for (const [key, value] of Object.entries(raw.entries as Record<string, unknown>)) {
    if (!/^(0|[1-9]\d*)$/.test(key)) return;
    const index = Number(key);
    if (!Number.isSafeInteger(index) || index < 0 || index >= 128) return;
    const entry = object(value);
    if (entry.kind === 'ignore') {
      entries[index] = { kind: 'ignore' };
    } else if (entry.kind === 'note' && isGrams(entry.grams)) {
      entries[index] = { kind: 'note', grams: entry.grams };
    } else if (entry.kind === 'saved' && isGrams(entry.grams) &&
        Number.isSafeInteger(entry.spoolId) && (entry.spoolId as number) > 0 &&
        isGrams(entry.after)) {
      entries[index] = {
        kind: 'saved',
        grams: entry.grams,
        spoolId: entry.spoolId as number,
        after: entry.after,
      };
    } else {
      return;
    }
  }
  let pending: PrintLog['pending'];
  if (raw.pending !== undefined) {
    const plan = object(raw.pending);
    if (!Number.isSafeInteger(plan.index) || (plan.index as number) < 0 || (plan.index as number) >= 128 ||
        !Number.isSafeInteger(plan.spoolId) || (plan.spoolId as number) <= 0 ||
        !isGrams(plan.before) || !isGrams(plan.grams) ||
        typeof plan.since !== 'number' || !Number.isFinite(plan.since) || plan.since < 0) {
      return;
    }
    pending = {
      index: plan.index as number,
      spoolId: plan.spoolId as number,
      before: plan.before,
      grams: plan.grams,
      since: plan.since,
    };
  }
  return {
    revision: raw.revision as number,
    signature: raw.signature,
    entries,
    ...(pending ? { pending } : {}),
  };
}

export function targetWeight(old: Entry | undefined, plan: WritePlan) {
  const { spoolId, before, grams } = plan;
  if (old && (old.kind !== 'saved' || old.spoolId !== spoolId)) throw new Error('请先撤销原记录。');
  if (!Number.isSafeInteger(spoolId) || spoolId <= 0) throw new Error('请选择料盘。');
  if (!validGrams(before)) throw new Error('请先称重确认余量。');
  if (!validGrams(grams)) throw new Error('实际用量须为 0 至 10000 的整数。');
  const after = before + (old?.grams ?? 0) - grams;
  if (after < 0) throw new Error('料盘余量不足，请核对用量。');
  if (after > 10000) throw new Error('修正后余量不能超过 10000 g。');
  if (after === before) throw new Error(grams ? '用量没有变化。' : '0 g 请使用「仅记录」。');
  return after;
}

// Compare revisions before any inventory write. Keep the old entry until verification succeeds.
export function changeLog(log: PrintLog | undefined, change: LogChange, now = Date.now()): PrintLog {
  const { revision, index, action, signature } = change;
  // Keep the revision after undo, but an empty journal no longer pins the old materials.
  const hasRecords = log && (log.pending || Object.keys(log.entries).length > 0);
  if (revision !== (log?.revision ?? 0) || (hasRecords && log.signature !== signature)) {
    throw new Error('记录已变化，请重新获取后核对。');
  }
  if (!Number.isInteger(index) || index < 0 || index >= 128 ||
      typeof signature !== 'string' || !signature || signature.length > 8192) {
    throw new Error('无效的材料记录。');
  }
  if (!action || typeof action.kind !== 'string' || (action.kind === 'begin' && !action.plan)) {
    throw new Error('无效的记录操作。');
  }
  const entries = { ...log?.entries };
  const old = entries[index];
  const next: PrintLog = { revision: revision + 1, signature, entries };
  const pending = log?.pending;
  if (pending) {
    if (pending.index !== index || !['commit', 'cancel'].includes(action.kind)) throw new Error('请先核对上次写入。');
    if (action.kind === 'commit') {
      const { grams, spoolId } = pending;
      if (grams === 0) delete entries[index];
      else entries[index] = { kind: 'saved', spoolId, grams, after: targetWeight(old, pending) };
    }
  } else if (action.kind === 'begin') {
    targetWeight(old, action.plan);
    const { spoolId, before, grams } = action.plan;
    next.pending = { index, spoolId, before, grams, since: now };
  } else if (old?.kind === 'saved') {
    throw new Error('已扣减的记录只能修正或撤销。');
  } else if (action.kind === 'reset') {
    delete entries[index];
  } else if (action.kind === 'ignore') {
    entries[index] = { kind: 'ignore' };
  } else if (action.kind === 'note' && validGrams(action.grams)) {
    entries[index] = { kind: 'note', grams: action.grams };
  } else {
    throw new Error('无效的记录操作。');
  }
  return next;
}

export async function applyPrintWeight(
  task: PrintTask, log: PrintLog | undefined, index: number, spool: Spool, grams: number,
  persist: (change: LogChange) => Promise<PrintLog>,
  save: (spool: Spool, after: number) => Promise<Spool>,
) {
  if (!canLog(task) || !task.materials[index]) throw new Error('任务不可记账。');
  if (hasMaterialConflict(task, log)) throw new Error('材料已变化，请核对原记录。');
  const plan = { spoolId: spool.id, before: spool.netWeight ?? NaN, grams };
  const after = targetWeight(log?.entries[index], plan);
  const change = { id: task.id, revision: log?.revision ?? 0, signature: signature(task), index };
  const started = await persist({ ...change, action: { kind: 'begin', plan } });
  const finish = { ...change, revision: started.revision };
  // Never replay an interrupted PUT. A pending record survives app termination.
  let saved: Spool;
  try {
    saved = await save(spool, after);
  } catch (error) {
    if (error instanceof StockChangedError || error instanceof MissingSpoolError) {
      await persist({ ...finish, action: { kind: 'cancel' } });
    }
    throw error;
  }
  if (saved.id !== spool.id || saved.netWeight !== after) throw new Error('请核对本次写入结果。');
  return persist({ ...finish, action: { kind: 'commit' } });
}
