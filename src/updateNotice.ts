import AsyncStorage from '@react-native-async-storage/async-storage';
import { expo } from '../app.json';
import archive from './releaseArchive.json';

export const currentVersion = expo.version;
const repo = 'Lycus0321/yuliang';
const cacheKey = 'yuliang-release-cache-v1';
const readKey = 'yuliang-release-read-v1';
const interval = 6 * 60 * 60 * 1000;
const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

export type Entry = { version: string; notes: string; date?: string };
export type Release = Entry & { apk: boolean };
type Cached = { release: Release; history: Entry[]; checked: number };

function isEntry(value: Entry) {
  return typeof value?.version === 'string' && versionPattern.test(value.version) &&
    typeof value.notes === 'string' && (value.date === undefined || typeof value.date === 'string');
}

function mergeEntries(entries: Entry[]) {
  const byVersion = new Map<string, Entry>();
  for (const entry of entries) {
    const old = byVersion.get(entry.version);
    byVersion.set(entry.version, {
      version: entry.version,
      date: entry.date || old?.date,
      notes: entry.notes || old?.notes || '',
    });
  }
  return [...byVersion.values()].sort((a, b) =>
    a.version === b.version ? 0 : newer(a.version, b.version) ? -1 : 1);
}

// Older releases shared a rolling tag. Keep their source-history summaries offline.
export function releaseHistory() {
  return mergeEntries([...archive, ...(cache?.history ?? []), ...(cache ? [cache.release] : [])]);
}

export async function storedHistory() {
  await cachedRelease();
  return releaseHistory();
}

function newer(a: string, b: string) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  const index = left.findIndex((n, i) => n !== right[i]);
  return index !== -1 && left[index] > right[index];
}

export function parseRelease(raw: unknown): Release {
  const data = raw as Record<string, unknown> | null;
  const tag = data?.tag_name;
  if (data?.draft !== false || data.prerelease !== false ||
      typeof tag !== 'string' || !tag.startsWith('v') || !versionPattern.test(tag.slice(1))) {
    throw new Error('无效的正式版本');
  }
  const body = typeof data.body === 'string' ? data.body.replace(/\r/g, '') : '';
  const updateHeading = /^#{1,6}\s*本次更新\s*$/m.exec(body);
  const preamble = updateHeading ? body.slice(0, updateHeading.index) : '';
  const section = updateHeading ? body.slice(updateHeading.index + updateHeading[0].length) : body;
  const warnings = preamble.split(/\n{2,}/)
    .map(block => block.trim())
    .filter(block => block && block.split('\n').every(line => /^>\s?/.test(line)))
    .join('\n\n');
  const notes = [warnings, section.split(/^#{1,6}\s*安装与校验\s*$/m)[0]]
    .filter(Boolean).join('\n\n')
    .replace(/^#{1,6}\s+|^>\s?/gm, '').replace(/^[-*]\s+/gm, '• ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|\x60/g, '')
    .trim().replace(/\n{3,}/g, '\n\n');
  return {
    version: tag.slice(1),
    date: typeof data.published_at === 'string' ? data.published_at.slice(0, 10) : undefined,
    notes,
    apk: Array.isArray(data.assets) && data.assets.some(a => a?.name === 'yuliang-android.apk' && a.state === 'uploaded'),
  };
}

// Never open a URL from release Markdown, API payloads or local storage.
export function releaseUrl(release: Release, download: boolean) {
  const root = 'https://github.com/' + repo + '/releases/';
  return root + (download && release.apk ? 'download/v' + release.version + '/yuliang-android.apk'
    : 'tag/v' + release.version);
}

let cache: Cached | undefined;
let request: Promise<Release> | undefined;
let retryAfter = 0;
let lastSeen: string | undefined;
let readWrite: Promise<void> = Promise.resolve();

async function cachedRelease() {
  if (cache) return cache;
  try {
    const saved = JSON.parse(await AsyncStorage.getItem(cacheKey) ?? 'null');
    const value = saved?.release;
    if (isEntry(value) && typeof value.apk === 'boolean' && Number.isFinite(saved.checked)) {
      cache ??= { release: value, checked: saved.checked,
        history: Array.isArray(saved.history) ? saved.history.filter(isEntry) : [] };
    }
  } catch { /* Storage is optional. */ }
  return cache;
}

async function fetchLatest() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('https://api.github.com/repos/' + repo + '/releases?per_page=100', {
      credentials: 'omit', signal: controller.signal, referrerPolicy: 'no-referrer', cache: 'no-store',
    });
    if (!response.ok) throw new Error('无法获取更新公告');
    const data: unknown = await response.json();
    if (!Array.isArray(data)) throw new Error('无法获取版本记录');
    const releases: Release[] = [];
    for (const item of data) {
      try { releases.push(parseRelease(item)); } catch { /* Skip drafts, previews and rolling tags. */ }
    }
    if (!releases.length) throw new Error('没有正式版本');
    const release = releases.reduce((latest, item) => newer(item.version, latest.version) ? item : latest);
    const previous = cache ? [...cache.history, cache.release] : [];
    const history = mergeEntries([...previous, ...releases]).filter(item => item.version !== release.version);
    cache = { release, history, checked: Date.now() };
    retryAfter = 0;
    await AsyncStorage.setItem(cacheKey, JSON.stringify(cache)).catch(() => {});
    return release;
  } catch (error) {
    retryAfter = Date.now() + 10 * 60 * 1000;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkRelease(manual: boolean) {
  const saved = await cachedRelease();
  const age = saved ? Date.now() - saved.checked : Infinity;
  if (!manual && !request && saved && age >= 0 && age < interval) return { release: saved.release, offline: false };
  try {
    if (!manual && !request && Date.now() < retryAfter) return { release: saved?.release, offline: true };
    request ??= fetchLatest().finally(() => { request = undefined; });
    return { release: await request, offline: false };
  } catch {
    return { release: saved?.release, offline: true };
  }
}

export function hasUpdate(release: Release) {
  return newer(release.version, currentVersion);
}

export function markRead(version: string): Promise<void> {
  if (!versionPattern.test(version)) return Promise.resolve();
  if (lastSeen && !newer(version, lastSeen)) return Promise.resolve();
  lastSeen = version;
  readWrite = readWrite.then(async () => {
    try {
      const stored = await AsyncStorage.getItem(readKey);
      if (stored && versionPattern.test(stored) && newer(stored, version)) {
        if (!lastSeen || newer(stored, lastSeen)) lastSeen = stored;
        return;
      }
      await AsyncStorage.setItem(readKey, version);
    } catch { /* Storage is optional. */ }
  });
  return readWrite;
}

export async function unreadRelease(web: boolean) {
  const previous = await AsyncStorage.getItem(readKey).catch(() => undefined);
  if (previous && versionPattern.test(previous)) {
    if (!lastSeen || newer(previous, lastSeen)) lastSeen = previous;
  } else if (web && previous !== undefined && !lastSeen) {
    // Keep a first-visit baseline even offline. A later PWA refresh may precede the release.
    await markRead(currentVersion);
  }
  const { release, offline } = await checkRelease(false);
  if (!release || offline || !newer(release.version, lastSeen ?? currentVersion)) return;
  if (hasUpdate(release) || (web && release.version === currentVersion)) return release;
}
