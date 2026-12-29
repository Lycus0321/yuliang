import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { fetchPrintPage, writeWebPrintLog } from './api';
import { demoPrintPage } from './demo';
import { changeLog, type LogChange, type PrintLog, type PrintLogs } from './printTasks';
import type { Session } from './types';
import { sessionOwner } from './widgets/model';

const demos = new WeakMap<Session, PrintLogs>();
let localTail = Promise.resolve();

function key(session: Session, id: string) {
  if (!session.email?.trim()) throw new Error('请重新登录以确认打印记录归属。');
  return 'print:v1:' + sessionOwner({ ...session, email: session.email.trim().toLowerCase() }) + ':' + id;
}

async function localLog(session: Session, id: string): Promise<PrintLog | undefined> {
  if (session.demo) return demos.get(session)?.[id];
  const raw = await AsyncStorage.getItem(key(session, id));
  return raw === null ? undefined : JSON.parse(raw);
}

export async function readPrintHistory(session: Session, after?: string) {
  if (!session.demo && Platform.OS === 'web') return fetchPrintPage(session, after);
  const { tasks, next } = session.demo
    ? { tasks: demoPrintPage(), next: undefined }
    : await fetchPrintPage(session, after);
  const logs: PrintLogs = {};
  await Promise.all(tasks.map(async ({ id }) => { logs[id] = await localLog(session, id); }));
  return { tasks, logs, next };
}

// Native sessions stay on-device. Never forward a Bambu access token to the Worker.
export function writePrintLog(session: Session, change: LogChange): Promise<PrintLog> {
  if (!session.demo && Platform.OS === 'web') return writeWebPrintLog(session, change);
  const operation = localTail.then(async () => {
    const next = changeLog(await localLog(session, change.id), change);
    if (session.demo) demos.set(session, { ...demos.get(session), [change.id]: next });
    else await AsyncStorage.setItem(key(session, change.id), JSON.stringify(next));
    return next;
  });
  localTail = operation.then(() => undefined, () => undefined);
  return operation;
}
