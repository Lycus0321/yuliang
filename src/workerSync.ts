import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Region, Session } from './types';
import { sessionOwner } from './widgets/model';

const CREDENTIAL_KEY = 'yuliang-worker-sync-v1';
const DEFAULT_WORKER_BASE = 'https://yuliang.lykkk.fun';

export type NativeSyncCredential = {
  token: string;
  expiresAt: number;
  email: string;
  region: Region;
};

export function workerSyncBase() {
  const configured = typeof process !== 'undefined'
    ? process.env.EXPO_PUBLIC_SYNC_BASE?.trim()
    : '';
  return (configured || DEFAULT_WORKER_BASE).replace(/\/+$/, '');
}

export async function readNativeSyncCredential(session: Session): Promise<NativeSyncCredential | null> {
  if (Platform.OS === 'web' || session.demo) return null;
  try {
    const raw = await SecureStore.getItemAsync(CREDENTIAL_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<NativeSyncCredential> & { owner?: string };
    if (value.owner !== sessionOwner(session) ||
        typeof value.token !== 'string' || !value.token ||
        typeof value.expiresAt !== 'number' || !Number.isFinite(value.expiresAt) ||
        value.expiresAt <= Date.now() ||
        typeof value.email !== 'string' ||
        (value.region !== 'china' && value.region !== 'global')) {
      return null;
    }
    return {
      token: value.token,
      expiresAt: value.expiresAt,
      email: value.email,
      region: value.region,
    };
  } catch {
    return null;
  }
}

export async function saveNativeSyncCredential(
  session: Session,
  credential: NativeSyncCredential,
) {
  if (Platform.OS === 'web' || session.demo) return;
  await SecureStore.setItemAsync(CREDENTIAL_KEY, JSON.stringify({
    ...credential,
    owner: sessionOwner(session),
  }));
}

export async function clearNativeSyncCredential() {
  if (Platform.OS === 'web') return;
  await SecureStore.deleteItemAsync(CREDENTIAL_KEY).catch(() => {});
}
