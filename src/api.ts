import {
  nextPrintCursor, normalizePrintLog, printTasks,
  type PrintLog, type PrintLogs, type PrintTask, type LogChange,
} from './printTasks';
import type { AppPreferences } from './preferences';
import { Platform } from 'react-native';
import type { CatalogEntry, LoginResult, Region, Session, Spool, SpoolUpdate } from './types';
import {
  clearNativeSyncCredential,
  readNativeSyncCredential,
  saveNativeSyncCredential,
  workerSyncBase,
  type NativeSyncCredential,
} from './workerSync';

export class BambuApiError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'BambuApiError';
    this.status = status;
  }
}

const API_HOSTS: Record<Region, string> = {
  china: 'api.bambulab.cn',
  global: 'api.bambulab.com',
};

const WEB_HOSTS: Record<Region, string> = {
  china: 'https://bambulab.cn',
  global: 'https://bambulab.com',
};

const directMode = Platform.OS !== 'web';
const REQUEST_TIMEOUT_MS = 20000;

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new BambuApiError('连接超时，请检查网络后重试。');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function workerApiBase() {
  if (typeof window !== 'undefined' && window.location.port === '8081') {
    return `${window.location.protocol}//${window.location.hostname}:8787`;
  }
  return '';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizedEmail(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

async function parseJsonResponse(response: Response) {
  const text = await response.text();
  if (!text) return {} as Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(text);
    if (!asRecord(value)) throw new Error('invalid response');
    return value as Record<string, unknown>;
  } catch {
    throw new BambuApiError('服务返回了无法识别的数据。', response.status);
  }
}

async function workerRequest(
  path: string,
  options: {
    method?: string;
    body?: Record<string, unknown>;
    expectedWeight?: number | null;
  } = {},
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchWithTimeout(`${workerApiBase()}${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.expectedWeight === undefined ? {} : { 'X-Yuliang-Weight': String(options.expectedWeight) }),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch (error) {
    if (error instanceof BambuApiError) throw error;
    throw new BambuApiError('无法连接服务，请检查网络后重试。');
  }

  const data = await parseJsonResponse(response);
  if (response.status === 401) {
    throw new BambuApiError(
      typeof data.error === 'string' ? data.error : '登录已过期，请重新登录。',
      401,
    );
  }
  if (!response.ok) {
    throw new BambuApiError(
      typeof data.error === 'string' ? data.error : `请求失败（${response.status}）。`,
      response.status,
    );
  }
  return data;
}

async function exchangeNativeSyncCredential(session: Session): Promise<NativeSyncCredential> {
  const token = requireToken(session);
  let response: Response;
  try {
    response = await fetchWithTimeout(`${workerSyncBase()}/api/sync/token`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Yuliang-Region': session.region,
      },
    });
  } catch (error) {
    if (error instanceof BambuApiError) throw error;
    throw new BambuApiError('无法连接云端同步服务，请检查网络后重试。');
  }
  const data = await parseJsonResponse(response);
  if (response.status === 401 || response.status === 403) {
    throw new BambuApiError(
      typeof data.error === 'string' ? data.error : '拓竹登录已过期，请重新登录。',
      401,
    );
  }
  if (!response.ok) {
    throw new BambuApiError(
      typeof data.error === 'string' ? data.error : `云端同步验证失败（${response.status}）。`,
      response.status,
    );
  }
  const credential: NativeSyncCredential = {
    token: typeof data.token === 'string' ? data.token : '',
    expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : 0,
    email: normalizedEmail(data.email),
    region: data.region === 'global' || data.region === 'china' ? data.region : session.region,
  };
  if (!credential.token.startsWith('yus.') ||
      !Number.isFinite(credential.expiresAt) || credential.expiresAt <= Date.now() ||
      credential.email !== normalizedEmail(session.email) ||
      credential.region !== session.region) {
    throw new BambuApiError('云端同步凭证无效，请重新登录。', 401);
  }
  await saveNativeSyncCredential(session, credential);
  return credential;
}

async function nativeWorkerRequest(
  session: Session,
  path: string,
  options: { method?: string; body?: Record<string, unknown> } = {},
): Promise<Record<string, unknown>> {
  if (!directMode || session.demo) {
    throw new BambuApiError('原生云端同步不可用。');
  }
  let credential = await readNativeSyncCredential(session);
  if (!credential) credential = await exchangeNativeSyncCredential(session);
  const send = async (current: NativeSyncCredential) => {
    try {
      return await fetchWithTimeout(`${workerSyncBase()}${path}`, {
        method: options.method ?? 'GET',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${current.token}`,
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
    } catch (error) {
      if (error instanceof BambuApiError) throw error;
      throw new BambuApiError('无法连接云端同步服务，请检查网络后重试。');
    }
  };
  let response = await send(credential);
  if (response.status === 401) {
    await clearNativeSyncCredential();
    credential = await exchangeNativeSyncCredential(session);
    response = await send(credential);
  }
  const data = await parseJsonResponse(response);
  if (response.status === 401) {
    throw new BambuApiError(
      typeof data.error === 'string' ? data.error : '拓竹登录已过期，请重新登录。',
      401,
    );
  }
  if (!response.ok) {
    throw new BambuApiError(
      typeof data.error === 'string' ? data.error : `云端同步失败（${response.status}）。`,
      response.status,
    );
  }
  return data;
}

async function directRequest(
  region: Region,
  path: string,
  init: RequestInit = {},
  token?: string,
) {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetchWithTimeout(`https://${API_HOSTS[region]}${path}`, {
      ...init,
      headers,
    });
  } catch (error) {
    if (error instanceof BambuApiError) throw error;
    throw new BambuApiError('无法连接拓竹服务，请检查网络后重试。');
  }

  const text = await response.text();
  let data: Record<string, unknown> | null = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = null;
    }
  }
  return { response, data };
}

function parseLoginResult(
  data: Record<string, unknown>,
  region: Region,
  email: string,
): LoginResult {
  if (data.kind === 'success') {
    return {
      kind: 'success',
      session: { region, email: email.trim(), demo: false },
    };
  }
  if (data.kind === 'code-required') {
    return {
      kind: 'code-required',
      message:
        typeof data.message === 'string'
          ? data.message
          : '验证码已发送，请输入邮箱或短信中的验证码。',
    };
  }
  if (data.kind === 'tfa-required') {
    return {
      kind: 'tfa-required',
      message:
        typeof data.message === 'string'
          ? data.message
          : '该账号启用了双重验证，请输入验证器中的验证码。',
      tfaKey: typeof data.tfaKey === 'string' ? data.tfaKey : '',
    };
  }
  throw new BambuApiError('登录失败，请检查账号信息。');
}

async function directLogin(
  region: Region,
  email: string,
  password?: string,
  code?: string,
): Promise<LoginResult> {
  const payload = code
    ? { account: email, code }
    : { account: email, password: password || '', apiError: '' };
  const { response, data } = await directRequest(
    region,
    '/v1/user-service/user/login',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );

  if (!response.ok || !data) {
    throw new BambuApiError(
      response.status === 400
        ? '账号、密码、验证码或地区不正确。'
        : `拓竹云登录失败（${response.status}）。`,
      response.status === 400 ? 400 : 502,
    );
  }

  const token = data.accessToken;
  if (typeof token === 'string' && token) {
    return {
      kind: 'success',
      session: { token, region, email: email.trim(), demo: false },
    };
  }
  if (data.loginType === 'verifyCode') {
    return {
      kind: 'code-required',
      message: '验证码已发送，请输入邮箱或短信中的验证码。',
    };
  }
  if (data.loginType === 'tfa') {
    const tfaKey = data.tfaKey ?? data.tfa_key;
    return {
      kind: 'tfa-required',
      message: '该账号启用了双重验证，请输入验证器中的验证码。',
      tfaKey: typeof tfaKey === 'string' ? tfaKey : '',
    };
  }
  throw new BambuApiError('拓竹云返回了未知的登录状态。', 502);
}

function readSetCookies(headers: Headers) {
  const extended = headers as Headers & { getSetCookie?: () => string[] };
  if (extended.getSetCookie) return extended.getSetCookie();
  const value = headers.get('set-cookie');
  return value ? value.split(/,(?=\s*[A-Za-z0-9_-]+=)/) : [];
}

function cookieValue(values: string[], name: string) {
  for (const value of values) {
    const match = value.match(new RegExp(`(?:^|,\\s*)${name}=([^;]+)`));
    if (match) return match[1];
  }
  return null;
}

async function directLoginWithTfa(
  region: Region,
  email: string,
  tfaKey: string,
  code: string,
): Promise<Session> {
  if (!tfaKey) throw new BambuApiError('双重验证会话已失效，请重新登录。');

  let csrfResponse: Response;
  try {
    csrfResponse = await fetchWithTimeout(`${WEB_HOSTS[region]}/api/csrf`, {
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new BambuApiError('无法连接拓竹验证服务，请检查网络后重试。');
  }
  const csrf = cookieValue(readSetCookies(csrfResponse.headers), 'bbl_csrf_token');
  if (!csrf) throw new BambuApiError('无法获取拓竹双重验证会话。', 502);

  let response: Response;
  try {
    response = await fetchWithTimeout(`${WEB_HOSTS[region]}/api/sign-in/tfa`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-bbl-csrf-token': csrf,
        Cookie: `bbl_csrf_token=${csrf}`,
      },
      body: JSON.stringify({ tfaKey, tfaCode: code }),
    });
  } catch {
    throw new BambuApiError('无法连接拓竹验证服务，请检查网络后重试。');
  }

  const responseData = asRecord(await response.json().catch(() => null));
  const token =
    cookieValue(readSetCookies(response.headers), 'token') ||
    (typeof responseData?.accessToken === 'string' ? responseData.accessToken : null);
  if (!response.ok || !token) {
    throw new BambuApiError('双重验证码无效或已过期。', 400);
  }
  return { token, region, email: email.trim(), demo: false };
}

function requireToken(session: Session) {
  if (!session.token) throw new BambuApiError('登录已过期，请重新登录。', 401);
  return session.token;
}

function toOptionalNumber(value: unknown) {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeSpoolRecord(value: unknown): Spool {
  if (!value || typeof value !== 'object') return value as Spool;
  const raw = value as Record<string, unknown>;
  const slotId = raw.slotId ?? raw.slot_id;
  const amsId = raw.amsId ?? raw.ams_id;
  const inPrinter = raw.inPrinter ?? raw.in_printer;
  const deviceName = raw.deviceName ?? raw.device_name;
  const devId = raw.devId ?? raw.dev_id;
  const parsedSlotId = toOptionalNumber(slotId);
  const parsedAmsId = toOptionalNumber(amsId);
  const hasMapping =
    parsedSlotId !== undefined &&
    parsedAmsId !== undefined &&
    (typeof deviceName === 'string' || typeof devId === 'string');
  return {
    ...raw,
    inPrinter:
      inPrinter === null || inPrinter === undefined
        ? hasMapping
        : inPrinter === true ||
          inPrinter === 1 ||
          String(inPrinter).toLowerCase() === 'true',
    deviceName: typeof deviceName === 'string' ? deviceName : undefined,
    devId,
    amsSn: raw.amsSn ?? raw.ams_sn,
    amsId: parsedAmsId,
    slotId: parsedSlotId,
    amsType: toOptionalNumber(raw.amsType ?? raw.ams_type),
  } as Spool;
}

async function directGetSpools(session: Session): Promise<Spool[]> {
  const token = requireToken(session);
  const spools: Spool[] = [];
  let offset = 0;
  for (let page = 0; page < 50; page += 1) {
    const { response, data } = await directRequest(
      session.region,
      `/v1/design-user-service/my/filament/v2?offset=${offset}&limit=100`,
      {},
      token,
    );
    if (!response.ok || !data) {
      throw new BambuApiError(
        `读取耗材库失败（${response.status}）。`,
        response.status === 401 ? 401 : 502,
      );
    }
    const hits = Array.isArray(data.hits) ? data.hits : [];
    spools.push(...hits.map(normalizeSpoolRecord));
    const total = typeof data.total === 'number' ? data.total : spools.length;
    offset += hits.length;
    if (!hits.length || offset >= total) break;
  }
  return spools;
}

function firstValue(value: unknown) {
  if (Array.isArray(value)) return String(value[0] || '');
  return String(value || '');
}

function normalizeCatalog(raw: Record<string, unknown> | null): CatalogEntry[] {
  const entries = Array.isArray(raw?.filamentSettings) ? raw.filamentSettings : [];
  return entries
    .filter((entry): entry is Record<string, unknown> =>
      Boolean(entry && typeof entry === 'object'),
    )
    .map((entry) => ({
      vendor: String(entry.filamentVendor || ''),
      material: String(entry.filamentType || ''),
      name: String(entry.filamentName || ''),
      filamentId: String(entry.filamentId || ''),
    }))
    .filter((entry) => entry.vendor && entry.name);
}

function normalizePresets(raw: Record<string, unknown> | null): CatalogEntry[] {
  const filament = asRecord(raw?.filament);
  const entries = Array.isArray(filament?.private) ? filament.private : [];
  const unique = new Map<string, CatalogEntry>();
  for (const value of entries) {
    const entry = asRecord(value);
    if (!entry) continue;
    const filamentId = String(entry.filament_id || '');
    if (!filamentId || unique.has(filamentId)) continue;
    unique.set(filamentId, {
      vendor: firstValue(entry.filament_vendor),
      material: firstValue(entry.filament_type),
      name: String(entry.name || filamentId).split(' @')[0].trim(),
      filamentId,
    });
  }
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function directGetCatalog(session: Session) {
  const token = requireToken(session);
  const [catalogResult, presetsResult] = await Promise.all([
    directRequest(session.region, '/v1/design-user-service/filament/config', {}, token),
    directRequest(
      session.region,
      '/v1/iot-service/api/slicer/setting?version=1.10.0.89',
      {},
      token,
    ),
  ]);
  if (!catalogResult.response.ok || !catalogResult.data) {
    throw new BambuApiError(
      `读取官方耗材目录失败（${catalogResult.response.status}）。`,
      502,
    );
  }
  return {
    catalog: normalizeCatalog(catalogResult.data),
    presets:
      presetsResult.response.ok && presetsResult.data
        ? normalizePresets(presetsResult.data)
        : [],
  };
}

export async function login(
  region: Region,
  email: string,
  password: string,
): Promise<LoginResult> {
  if (directMode) return directLogin(region, email, password);
  const data = await workerRequest('/api/auth/login', {
    method: 'POST',
    body: { region, email, password },
  });
  return parseLoginResult(data, region, email);
}

export async function loginWithCode(
  region: Region,
  email: string,
  code: string,
): Promise<Session> {
  if (directMode) {
    const result = await directLogin(region, email, undefined, code);
    if (result.kind !== 'success') {
      throw new BambuApiError(result.message);
    }
    return result.session;
  }
  await workerRequest('/api/auth/verify', {
    method: 'POST',
    body: { region, email, code },
  });
  return { region, email: email.trim(), demo: false };
}

export async function loginWithTfa(
  region: Region,
  email: string,
  tfaKey: string,
  code: string,
): Promise<Session> {
  if (directMode) return directLoginWithTfa(region, email, tfaKey, code);
  await workerRequest('/api/auth/tfa', {
    method: 'POST',
    body: { region, email, tfaKey, code },
  });
  return { region, email: email.trim(), demo: false };
}

export async function logout(session: Session) {
  if (!directMode) await workerRequest('/api/auth/logout', { method: 'POST' });
}

export async function fetchPrintPage(session: Session, after?: string): Promise<{ tasks: PrintTask[]; logs: PrintLogs; next?: string }> {
  const cursor = after ? '&after=' + encodeURIComponent(after) : '';
  if (!directMode) {
    const page = await workerRequest('/api/print-tasks?limit=50' + cursor);
    const pageEmail = normalizedEmail(page.email);
    if (!Array.isArray(page.tasks) || !asRecord(page.logs) ||
        page.region !== session.region || !pageEmail || pageEmail !== normalizedEmail(session.email)) {
      throw new BambuApiError('无法确认打印记录归属，请重新登录。');
    }
    return {
      tasks: page.tasks as PrintTask[], logs: page.logs as PrintLogs,
      next: typeof page.next === 'string' ? page.next : undefined,
    };
  }
  const { response, data } = await directRequest(session.region,
    '/v1/user-service/my/tasks?limit=50' + cursor, {}, requireToken(session));
  if (!response.ok || !data) throw new BambuApiError('读取打印记录失败（' + response.status + '）。', response.status);
  return { tasks: printTasks(data), logs: {}, next: nextPrintCursor(data) };
}

export async function writeWebPrintLog(session: Session, change: LogChange) {
  if (!session.email?.trim()) throw new BambuApiError('请重新登录以确认打印记录归属。', 401);
  const data = await workerRequest('/api/print-tasks/log', {
    method: 'PUT', body: { ...change, email: session.email.trim(), region: session.region },
  });
  const log = asRecord(data.log);
  if (!log || log.revision !== change.revision + 1) throw new Error('记录未确认，请重新获取。');
  return log as unknown as PrintLog;
}

export async function fetchNativePrintLogs(session: Session, ids: string[]): Promise<PrintLogs> {
  if (!directMode) throw new BambuApiError('原生云端打印记录不可用。');
  const data = await nativeWorkerRequest(session, '/api/print-logs', {
    method: 'POST',
    body: { ids },
  });
  const logs = asRecord(data.logs);
  if (!logs) throw new BambuApiError('云端打印记录格式无效。');
  return logs as PrintLogs;
}

export async function importNativePrintLogs(
  session: Session,
  logs: { id: string; log: PrintLog }[],
): Promise<{ logs: PrintLogs; imported: string[] }> {
  if (!directMode) throw new BambuApiError('原生云端打印记录不可用。');
  const data = await nativeWorkerRequest(session, '/api/print-logs/import', {
    method: 'POST',
    body: { logs },
  });
  const importedLogs = asRecord(data.logs);
  if (!importedLogs || !Array.isArray(data.imported) ||
      !data.imported.every(id => typeof id === 'string')) {
    throw new BambuApiError('云端打印记录导入结果无效。');
  }
  return { logs: importedLogs as PrintLogs, imported: data.imported as string[] };
}

export async function writeNativePrintLog(session: Session, change: LogChange): Promise<PrintLog> {
  if (!directMode) throw new BambuApiError('原生云端打印记录不可用。');
  const data = await nativeWorkerRequest(session, '/api/print-logs', {
    method: 'PUT',
    body: change as unknown as Record<string, unknown>,
  });
  const log = asRecord(data.log);
  if (!log || log.revision !== change.revision + 1) {
    throw new BambuApiError('云端打印记录未确认，请重新获取。');
  }
  return log as unknown as PrintLog;
}

export async function replaceNativePrintLog(
  session: Session,
  id: string,
  log: PrintLog,
): Promise<PrintLog> {
  if (!directMode) throw new BambuApiError('原生云端打印记录不可用。');
  const data = await nativeWorkerRequest(session, '/api/print-logs/resolve', {
    method: 'PUT',
    body: { id, log },
  });
  const saved = normalizePrintLog(data.log);
  if (!saved) throw new BambuApiError('云端打印记录未确认，请重新获取。');
  return saved;
}

export type CloudPreferenceSnapshot = {
  revision: number;
  updatedAt: number | null;
  preferences: AppPreferences | null;
};

function parseCloudPreferences(session: Session, data: Record<string, unknown>): CloudPreferenceSnapshot {
  const revision = data.revision;
  const updatedAt = data.updatedAt;
  const preferences = data.preferences;
  if (normalizedEmail(data.email) !== normalizedEmail(session.email) ||
      data.region !== session.region ||
      !Number.isSafeInteger(revision) || (revision as number) < 0 ||
      (updatedAt !== null && (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt < 0)) ||
      (preferences !== null && !asRecord(preferences))) {
    throw new BambuApiError('无法确认云端偏好归属，请重新登录。');
  }
  return {
    revision: revision as number,
    updatedAt: updatedAt as number | null,
    preferences: preferences as AppPreferences | null,
  };
}

export async function fetchCloudPreferences(session: Session): Promise<CloudPreferenceSnapshot> {
  if (!session.email?.trim()) throw new BambuApiError('请重新登录以确认云端偏好归属。', 401);
  return parseCloudPreferences(session, directMode
    ? await nativeWorkerRequest(session, '/api/preferences/cloud')
    : await workerRequest('/api/preferences/cloud'));
}

export async function uploadCloudPreferences(
  session: Session,
  preferences: AppPreferences,
): Promise<CloudPreferenceSnapshot> {
  if (!session.email?.trim()) throw new BambuApiError('请重新登录以确认云端偏好归属。', 401);
  const options = {
    method: 'PUT',
    body: { preferences: preferences as unknown as Record<string, unknown> },
  };
  const data = directMode
    ? await nativeWorkerRequest(session, '/api/preferences/cloud', options)
    : await workerRequest('/api/preferences/cloud', options);
  return parseCloudPreferences(session, data);
}

export async function getSpools(session: Session): Promise<Spool[]> {
  if (directMode) return directGetSpools(session);
  const data = await workerRequest('/api/spools');
  if (!Array.isArray(data.spools)) {
    throw new BambuApiError('耗材库数据格式无效。');
  }
  return data.spools as Spool[];
}

export async function updateSpool(
  session: Session,
  spool: Spool,
  update: SpoolUpdate,
): Promise<Spool> {
  const body = { id: spool.id, ...update };
  if (directMode) {
    const { response, data } = await directRequest(
      session.region,
      '/v1/design-user-service/my/filament/v2',
      {
        method: 'PUT',
        body: JSON.stringify(body),
      },
      requireToken(session),
    );
    if (!response.ok || !data) {
      throw new BambuApiError(
        `更新耗材失败（${response.status}）。`,
        response.status === 401 ? 401 : 502,
      );
    }
  } else {
    await workerRequest('/api/spools', {
      method: 'PUT', body,
      expectedWeight: update.netWeight === undefined ? undefined : spool.netWeight ?? null,
    });
  }
  return { ...spool, ...update };
}

export async function deleteSpool(session: Session, id: number): Promise<void> {
  if (directMode) {
    const { response, data } = await directRequest(
      session.region,
      '/v1/design-user-service/my/filament/v2/batch',
      {
        method: 'DELETE',
        body: JSON.stringify({ ids: [id] }),
      },
      requireToken(session),
    );
    if (!response.ok || !data) {
      throw new BambuApiError(
        `删除耗材失败（${response.status}）。`,
        response.status === 401 ? 401 : 502,
      );
    }
    return;
  }
  await workerRequest('/api/spools', {
    method: 'DELETE',
    body: { id },
  });
}

export async function getCatalog(session: Session): Promise<{
  catalog: CatalogEntry[];
  presets: CatalogEntry[];
}> {
  if (directMode) return directGetCatalog(session);
  const data = await workerRequest('/api/catalog');
  return {
    catalog: Array.isArray(data.catalog) ? (data.catalog as CatalogEntry[]) : [],
    presets: Array.isArray(data.presets) ? (data.presets as CatalogEntry[]) : [],
  };
}
