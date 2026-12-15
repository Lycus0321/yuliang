import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '../types';
import { NativeModules } from 'react-native';
import { groupAmsSpools, sessionOwner, spoolColor, spoolName, type WidgetSnapshot } from './model';

// The Xiaomi process runs without React Native. Never copy credentials or the full inventory.
async function publishMiWidget(snapshot: WidgetSnapshot | null) {
  const widget = NativeModules?.MiWidgetSnapshot;
  if (!widget) return;
  if (!snapshot || snapshot.state === 'expired' || snapshot.updatedAt === null) return widget.publish(null);
  const groups = groupAmsSpools(snapshot.spools).map(({ key, label, slots }) => ({
    key, label, slots: slots.map((spool) => spool && ({
      id: spool.id, name: spoolName(spool), color: spoolColor(spool), weight: spool.netWeight,
    })),
  }));
  return widget.publish(JSON.stringify({ groups, updatedAt: snapshot.updatedAt, state: snapshot.state }));
}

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

export function writeWidgetSnapshot(snapshot: WidgetSnapshot | null, canWrite: () => Promise<boolean>) {
  const operation = queue.catch(() => undefined).then(async () => {
    // Validate inside the queue, after any earlier cache write has completed.
    if (!await canWrite()) return 'skipped' as const;
    let published = true;
    try {
      if (snapshot) await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
      else await AsyncStorage.removeItem(SNAPSHOT_KEY);
    } finally {
      try {
        await publishMiWidget(await canWrite() ? snapshot : null);
      } catch (error) {
        published = false;
        console.warn('小米小部件同步失败', error);
      }
    }
    return published ? 'synced' as const : 'mi-failed' as const;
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
