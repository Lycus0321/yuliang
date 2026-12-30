import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  fetchNativePrintLogs,
  fetchPrintPage,
  importNativePrintLogs,
  replaceNativePrintLog,
  writeNativePrintLog,
  writeWebPrintLog,
} from './api';
import { demoPrintPage } from './demo';
import {
  changeLog, normalizePrintLog,
  type LogChange, type PrintLog, type PrintLogs,
} from './printTasks';
import type { Session } from './types';
import { sessionOwner } from './widgets/model';

const demos = new WeakMap<Session, PrintLogs>();
let localTail = Promise.resolve();

export type PrintLogConflict = {
  taskId: string;
  local: PrintLog;
  cloud: PrintLog;
};

function key(session: Session, id: string) {
  if (!session.email?.trim()) throw new Error('请重新登录以确认打印记录归属。');
  return 'print:v1:' + sessionOwner({ ...session, email: session.email.trim().toLowerCase() }) + ':' + id;
}

async function localLog(session: Session, id: string): Promise<PrintLog | undefined> {
  if (session.demo) return demos.get(session)?.[id];
  try {
    const raw = await AsyncStorage.getItem(key(session, id));
    return raw === null ? undefined : normalizePrintLog(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

async function saveLocalLog(session: Session, id: string, log: PrintLog) {
  if (session.demo) {
    demos.set(session, { ...demos.get(session), [id]: log });
  } else {
    await AsyncStorage.setItem(key(session, id), JSON.stringify(log));
  }
}

function sameLogContent(left: PrintLog, right: PrintLog) {
  return left.signature === right.signature &&
    JSON.stringify(left.entries) === JSON.stringify(right.entries) &&
    JSON.stringify(left.pending ?? null) === JSON.stringify(right.pending ?? null);
}

export async function readPrintHistory(session: Session, after?: string) {
  if (!session.demo && Platform.OS === 'web') {
    return { ...await fetchPrintPage(session, after), conflicts: [] as PrintLogConflict[] };
  }
  const { tasks, next } = session.demo
    ? { tasks: demoPrintPage(), next: undefined }
    : await fetchPrintPage(session, after);
  if (!session.demo) {
    const ids = tasks.map(task => task.id);
    const rawCloud = await fetchNativePrintLogs(session, ids);
    const cloud: PrintLogs = {};
    for (const task of tasks) {
      const normalized = normalizePrintLog(rawCloud[task.id]);
      if (normalized) cloud[task.id] = normalized;
    }
    const missing: { id: string; log: PrintLog }[] = [];
    const conflicts: PrintLogConflict[] = [];
    for (const task of tasks) {
      const local = await localLog(session, task.id);
      if (!local) continue;
      const remote = cloud[task.id];
      if (!remote) missing.push({ id: task.id, log: local });
      else if (!sameLogContent(local, remote)) {
        conflicts.push({ taskId: task.id, local, cloud: remote });
      }
    }
    if (!missing.length) return { tasks, logs: cloud, next, conflicts };
    const imported = await importNativePrintLogs(session, missing);
    return { tasks, logs: { ...cloud, ...imported.logs }, next, conflicts };
  }
  const logs: PrintLogs = {};
  await Promise.all(tasks.map(async ({ id }) => { logs[id] = await localLog(session, id); }));
  return { tasks, logs, next, conflicts: [] as PrintLogConflict[] };
}

// Web uses the cookie-backed Worker; native exchanges its Bambu token for a scoped Worker token.
export function writePrintLog(session: Session, change: LogChange): Promise<PrintLog> {
  if (!session.demo && Platform.OS === 'web') return writeWebPrintLog(session, change);
  if (!session.demo) return writeNativePrintLog(session, change);
  const operation = localTail.then(async () => {
    const next = changeLog(await localLog(session, change.id), change);
    if (session.demo) demos.set(session, { ...demos.get(session), [change.id]: next });
    else await AsyncStorage.setItem(key(session, change.id), JSON.stringify(next));
    return next;
  });
  localTail = operation.then(() => undefined, () => undefined);
  return operation;
}

export async function resolvePrintLogConflict(
  session: Session,
  conflict: PrintLogConflict,
  choice: 'local' | 'cloud',
): Promise<PrintLog> {
  if (choice === 'local') {
    const saved = await replaceNativePrintLog(session, conflict.taskId, conflict.local);
    await saveLocalLog(session, conflict.taskId, saved);
    return saved;
  }
  await saveLocalLog(session, conflict.taskId, conflict.cloud);
  return conflict.cloud;
}
