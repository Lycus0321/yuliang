import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '../types';
import { sessionOwner, type WidgetSnapshot } from './model';

const SNAPSHOT_KEY = 'yuliang-widget-snapshot-v1';
const selectionKey = (id: number) => `yuliang-widget-device-${id}`;
let queue: Promise<unknown> = Promise.resolve();

export async function readWidgetSnapshot(session: Session): Promise<WidgetSnapshot | null> {
  await queue.catch(() => undefined);
  try {
    const raw = await AsyncStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const snapshot = JSON.parse(raw) as WidgetSnapshot;
    return snapshot.owner === sessionOwner(session) && Array.isArray(snapshot.spools) ? snapshot : null;
  } catch {
    return null;
  }
}

export function writeWidgetSnapshot(snapshot: WidgetSnapshot | null, canWrite: () => Promise<boolean>): Promise<boolean> {
  const operation = queue.catch(() => undefined).then(async () => {
    // Validate inside the queue, after any earlier cache write has completed.
    if (!await canWrite()) return false;
    if (snapshot) await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
    else await AsyncStorage.removeItem(SNAPSHOT_KEY);
    return true;
  });
  queue = operation;
  return operation;
}

export async function readWidgetSelection(id: number): Promise<string | null> {
  return AsyncStorage.getItem(selectionKey(id));
}

export async function writeWidgetSelection(id: number, key: string | null) {
  if (key) await AsyncStorage.setItem(selectionKey(id), key);
  else await AsyncStorage.removeItem(selectionKey(id));
}
