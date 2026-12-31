import {
  changeLog, nextPrintCursor, normalizePrintLog, printTasks,
  type LogChange, type PrintLog,
} from "../../src/printTasks";

type Region = "china" | "global";

type SessionData = {
  token: string;
  region: Region;
  email?: string;
  exp: number;
};

type Env = {
  SESSION_SECRET: string;
  ASSETS?: Fetcher;
  SPOOL_WRITES: DurableObjectNamespace;
  LOGIN_RATE_LIMITER?: RateLimit;
};

const COOKIE_NAME = "yuliang_session";
const SESSION_MAX_AGE = 80 * 24 * 60 * 60;
const API_HOSTS: Record<Region, string> = {
  china: "api.bambulab.cn",
  global: "api.bambulab.com",
};
const WEB_HOSTS: Record<Region, string> = {
  china: "https://bambulab.cn",
  global: "https://bambulab.com",
};

function isRegion(value: unknown): value is Region {
  return value === "china" || value === "global";
}

function allowedOrigin(request: Request) {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = allowedOrigin(request);
  if (!origin) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "Accept,Content-Type,X-Yuliang-Weight",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    Vary: "Origin",
  };
}

function json(
  request: Request,
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(request),
      ...extraHeaders,
    },
  });
}

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sessionKey(secret: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

type SyncIdentity = { region: Region; email: string };
const NATIVE_SYNC_PREFIX = "yus.";
const NATIVE_SYNC_TTL = 30 * 24 * 60 * 60 * 1000;

async function nativeSyncKey(secret: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("yuliang-native-sync-v1:" + secret),
  );
  return crypto.subtle.importKey(
    "raw", digest, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"],
  );
}

async function issueNativeSyncToken(identity: SyncIdentity, secret: string) {
  const expiresAt = Date.now() + NATIVE_SYNC_TTL;
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({
    v: 1,
    region: identity.region,
    email: normalizedEmail(identity.email),
    exp: expiresAt,
  })));
  const key = await nativeSyncKey(secret);
  const signature = await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(payload),
  );
  return {
    token: NATIVE_SYNC_PREFIX + payload + "." + bytesToBase64Url(new Uint8Array(signature)),
    expiresAt,
  };
}

async function verifyNativeSyncToken(value: string, secret: string): Promise<SyncIdentity | null> {
  if (!value.startsWith(NATIVE_SYNC_PREFIX)) return null;
  const parts = value.slice(NATIVE_SYNC_PREFIX.length).split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    const key = await nativeSyncKey(secret);
    const valid = await crypto.subtle.verify(
      "HMAC", key, base64UrlToBytes(parts[1]), new TextEncoder().encode(parts[0]),
    );
    if (!valid) return null;
    const data = JSON.parse(
      new TextDecoder().decode(base64UrlToBytes(parts[0])),
    ) as Record<string, unknown>;
    const email = normalizedEmail(data.email);
    if (data.v !== 1 || !isRegion(data.region) || !email ||
        typeof data.exp !== "number" || !Number.isFinite(data.exp) || data.exp <= Date.now()) {
      return null;
    }
    return { region: data.region, email };
  } catch {
    return null;
  }
}

async function nativeSyncIdentity(request: Request, env: Env): Promise<SyncIdentity | null> {
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  return verifyNativeSyncToken(authorization.slice(7).trim(), env.SESSION_SECRET);
}

async function encryptSession(session: SessionData, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await sessionKey(secret);
  const encoded = new TextEncoder().encode(JSON.stringify(session));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipher))}`;
}

async function decryptSession(value: string, secret: string): Promise<SessionData | null> {
  try {
    const [ivPart, cipherPart] = value.split(".");
    if (!ivPart || !cipherPart) return null;
    const key = await sessionKey(secret);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlToBytes(ivPart) },
      key,
      base64UrlToBytes(cipherPart),
    );
    const session = JSON.parse(new TextDecoder().decode(plain)) as SessionData;
    if (!session.token || !isRegion(session.region) || session.exp <= Date.now()) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

function readCookie(request: Request, name: string) {
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

async function getSession(request: Request, env: Env) {
  const cookie = readCookie(request, COOKIE_NAME);
  if (!cookie) return null;
  return decryptSession(cookie, env.SESSION_SECRET);
}

async function sessionCookie(
  request: Request,
  env: Env,
  data: { token: string; region: Region; email?: string },
) {
  const session: SessionData = {
    ...data,
    exp: Date.now() + SESSION_MAX_AGE * 1000,
  };
  const value = await encryptSession(session, env.SESSION_SECRET);
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_NAME}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}${secure}`;
}

function clearSessionCookie(request: Request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`;
}

function normalizedEmail(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

async function bambuRequest(
  region: Region,
  path: string,
  init: RequestInit = {},
  token?: string,
) {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`https://${API_HOSTS[region]}${path}`, {
    ...init,
    headers,
  });
  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return { response, data: null };
    }
  }
  return { response, data };
}

function tokenPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const value: unknown = JSON.parse(
      new TextDecoder().decode(base64UrlToBytes(parts[1])),
    );
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function normalizeUid(value: unknown) {
  const uid = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  return /^\d{1,30}$/.test(uid) ? uid : "";
}

function uidFromPayload(payload: Record<string, unknown> | null) {
  if (!payload) return "";
  const username = typeof payload.username === "string" ? payload.username.trim() : "";
  return normalizeUid(payload.uid) || normalizeUid(payload.user_id) ||
    normalizeUid(username.startsWith("u_") ? username.slice(2) : "");
}

function emailFromPayload(payload: Record<string, unknown> | null) {
  if (!payload) return "";
  for (const key of ["email", "account", "mail"]) {
    const value = typeof payload[key] === "string" ? normalizedEmail(payload[key]) : "";
    if (value.includes("@")) return value;
  }
  return "";
}

async function authenticatedBambuAccount(region: Region, token: string) {
  try {
    const payload = tokenPayload(token);
    const { response, data } = await bambuRequest(
      region, "/v1/design-user-service/my/preference", {}, token,
    );
    if (response.status === 401 || response.status === 403) {
      return { error: "拓竹登录已过期，请重新登录。", status: 401 };
    }
    if (!response.ok || !data) {
      return { error: "无法验证拓竹账号，请稍后重试。", status: 502 };
    }
    const uid = normalizeUid(data.uid) || uidFromPayload(payload);
    if (!uid) return { error: "无法识别拓竹账号标识。", status: 502 };
    return { uid, email: emailFromPayload(payload) };
  } catch {
    return { error: "无法连接拓竹账号服务，请稍后重试。", status: 502 };
  }
}

function identityObject(env: Env, region: Region, uid: string) {
  return env.SPOOL_WRITES.getByName("identity:" + region + ":" + uid);
}

async function rememberWebIdentity(session: SessionData, env: Env) {
  const email = normalizedEmail(session.email);
  if (!email) return;
  let uid = uidFromPayload(tokenPayload(session.token));
  if (!uid) {
    const account = await authenticatedBambuAccount(session.region, session.token);
    if ("error" in account) return;
    uid = account.uid;
  }
  await identityObject(env, session.region, uid).fetch("https://spool.internal/identity", {
    method: "PUT",
    body: JSON.stringify({ email }),
  });
}

async function mappedAccountEmail(env: Env, region: Region, uid: string) {
  const response = await identityObject(env, region, uid).fetch("https://spool.internal/identity");
  if (!response.ok) return "";
  const data = await response.json<{ email?: unknown }>().catch(
    (): { email?: unknown } => ({}),
  );
  return normalizedEmail(data.email);
}

async function loginBambu(
  request: Request,
  env: Env,
  body: { region: Region; email: string; password?: string; code?: string },
) {
  const payload = body.code
    ? { account: body.email, code: body.code }
    : { account: body.email, password: body.password || "", apiError: "" };
  const { response, data } = await bambuRequest(
    body.region,
    "/v1/user-service/user/login",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );

  if (!response.ok || !data) {
    return json(
      request,
      {
        error:
          response.status === 400
            ? "账号、密码、验证码或地区不正确。"
            : `拓竹云登录失败（${response.status}）。`,
      },
      response.status === 400 ? 400 : 502,
    );
  }

  const token = data.accessToken;
  if (typeof token === "string" && token) {
    const cookie = await sessionCookie(request, env, {
      token,
      region: body.region,
      email: body.email,
    });
    return json(
      request,
      { kind: "success" },
      200,
      { "Set-Cookie": cookie },
    );
  }
  if (data.loginType === "verifyCode") {
    return json(request, {
      kind: "code-required",
      message: "验证码已发送，请输入邮箱或短信中的验证码。",
    });
  }
  if (data.loginType === "tfa") {
    return json(request, {
      kind: "tfa-required",
      message: "该账号启用了双重验证。当前 Cloudflare Worker 无法通过 Bambu 的浏览器校验，请暂时使用邮箱/短信验证码登录方式。",
    });
  }
  return json(request, { error: "拓竹云返回了未知的登录状态。" }, 502);
}

function setCookies(headers: Headers) {
  const extended = headers as Headers & { getSetCookie?: () => string[] };
  if (extended.getSetCookie) return extended.getSetCookie();
  const value = headers.get("set-cookie");
  return value ? value.split(/,(?=\s*[A-Za-z0-9_-]+=)/) : [];
}

function cookieValue(values: string[], name: string) {
  for (const value of values) {
    const match = value.match(new RegExp(`(?:^|,\\s*)${name}=([^;]+)`));
    if (match) return match[1];
  }
  return null;
}

async function loginTfaBambu(
  request: Request,
  env: Env,
  body: { region: Region; email: string; tfaKey: string; code: string },
) {
  const csrfResponse = await fetch(`${WEB_HOSTS[body.region]}/api/csrf`, {
    headers: { Accept: "application/json" },
  });
  const csrf = cookieValue(setCookies(csrfResponse.headers), "bbl_csrf_token");
  if (!csrf) {
    return json(request, { error: "无法获取 Bambu 双重验证会话。" }, 502);
  }

  const response = await fetch(`${WEB_HOSTS[body.region]}/api/sign-in/tfa`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "x-bbl-csrf-token": csrf,
      Cookie: `bbl_csrf_token=${csrf}`,
    },
    body: JSON.stringify({ tfaKey: body.tfaKey, tfaCode: body.code }),
  });
  const cookies = setCookies(response.headers);
  let token = cookieValue(cookies, "token");
  if (!token) {
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    token = typeof data?.accessToken === "string" ? data.accessToken : null;
  }
  if (!response.ok || !token) {
    return json(request, { error: "双重验证码无效或已过期。" }, 400);
  }

  const cookie = await sessionCookie(request, env, {
    token,
    region: body.region,
    email: body.email,
  });
  return json(request, { kind: "success" }, 200, { "Set-Cookie": cookie });
}

async function getSpools(request: Request, session: SessionData) {
  const spools: unknown[] = [];
  let offset = 0;
  for (let page = 0; page < 50; page += 1) {
    const { response, data } = await bambuRequest(
      session.region,
      `/v1/design-user-service/my/filament/v2?offset=${offset}&limit=100`,
      {},
      session.token,
    );
    if (!response.ok || !data) {
      return json(
        request,
        { error: `读取耗材库失败（${response.status}）。` },
        response.status === 401 ? 401 : 502,
      );
    }
    const hits = Array.isArray(data.hits) ? data.hits : [];
    spools.push(...hits.map(normalizeSpoolRecord));
    const total = typeof data.total === "number" ? data.total : spools.length;
    offset += hits.length;
    if (!hits.length || offset >= total) break;
  }
  return json(request, { spools });
}

function normalizeSpoolRecord(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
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
    (typeof deviceName === "string" || typeof devId === "string");
  return {
    ...raw,
    inPrinter:
      inPrinter === null || inPrinter === undefined
        ? hasMapping
        : inPrinter === true ||
          inPrinter === 1 ||
          String(inPrinter).toLowerCase() === "true",
    deviceName: typeof deviceName === "string" ? deviceName : undefined,
    devId,
    amsSn: raw.amsSn ?? raw.ams_sn,
    amsId: parsedAmsId,
    slotId: parsedSlotId,
    amsType: toOptionalNumber(raw.amsType ?? raw.ams_type),
  };
}

function toOptionalNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

// A single queue per regional spool ID across Worker instances. No inventory is persisted.
export class SpoolWrites {
  constructor(private state: DurableObjectState) {}

  // An account journal uses an independent object name, never the spool writer's queue.
  private async journal(request: Request) {
    const input = await readJson(request);
    if (!input) return json(request, { error: "打印记录参数无效。" }, 400);
    const storage = this.state.storage;
    if ("import" in input) {
      const rows = input.import;
      if (!Array.isArray(rows) || rows.length > 128) {
        return json(request, { error: "导入的打印记录无效。" }, 400);
      }
      const parsed: { id: string; log: PrintLog }[] = [];
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) {
          return json(request, { error: "导入的打印记录无效。" }, 400);
        }
        const raw = row as Record<string, unknown>;
        const log = normalizePrintLog(raw.log);
        if (typeof raw.id !== "string" || !/^[1-9]\d{0,29}$/.test(raw.id) || !log) {
          return json(request, { error: "导入的打印记录无效。" }, 400);
        }
        parsed.push({ id: raw.id, log });
      }
      const logs: Record<string, PrintLog> = {};
      const imported: string[] = [];
      for (const { id, log } of parsed) {
        const current = await storage.get<PrintLog>(id);
        if (current) {
          logs[id] = current;
        } else {
          await storage.put(id, log);
          logs[id] = log;
          imported.push(id);
        }
      }
      return json(request, { logs, imported });
    }
    if ("replace" in input) {
      const raw = input.replace;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return json(request, { error: "打印记录参数无效。" }, 400);
      }
      const replacement = raw as Record<string, unknown>;
      const log = normalizePrintLog(replacement.log);
      if (typeof replacement.id !== "string" || !/^[1-9]\d{0,29}$/.test(replacement.id) || !log) {
        return json(request, { error: "打印记录参数无效。" }, 400);
      }
      await storage.put(replacement.id, log);
      return json(request, { log });
    }
    if ("ids" in input) {
      const ids = input.ids;
      if (!Array.isArray(ids) || ids.length > 128 ||
          !ids.every((id) => typeof id === "string" && /^[1-9]\d{0,29}$/.test(id))) {
        return json(request, { error: "打印任务编号无效。" }, 400);
      }
      const logs = ids.length ? await storage.get<PrintLog>(ids) : new Map();
      return json(request, { logs: Object.fromEntries(logs) });
    }
    const body = input as unknown as LogChange;
    if (typeof body.id !== "string" || !/^[1-9]\d{0,29}$/.test(body.id)) {
      return json(request, { error: "打印任务编号无效。" }, 400);
    }
    const current = await storage.get<PrintLog>(body.id);
    let log: PrintLog;
    try {
      log = changeLog(current, body);
    } catch (error) {
      return json(request, { error: error instanceof Error ? error.message : "记录已变化，请重新获取。" }, 409);
    }
    await storage.put(body.id, log);
    return json(request, { log });
  }

  private tail: Promise<void> = Promise.resolve();

  private async preferences(request: Request) {
    const key = "preferences:v1";
    const storage = this.state.storage;
    if (request.method === "GET") {
      const saved = await storage.get<Record<string, unknown>>(key);
      return json(request, saved ?? { revision: 0, updatedAt: null, preferences: null });
    }
    if (request.method !== "PUT") return json(request, { error: "请求方式无效。" }, 405);
    const input = await readJson(request);
    const raw = input?.preferences;
    if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
        (raw as Record<string, unknown>).schemaVersion !== 1) {
      return json(request, { error: "偏好配置无效。" }, 400);
    }
    const preferences = { ...(raw as Record<string, unknown>), forceRfidEdit: false };
    if (JSON.stringify(preferences).length > 64 * 1024) {
      return json(request, { error: "偏好配置过大。" }, 413);
    }
    const current = await storage.get<Record<string, unknown>>(key);
    const revision = current && Number.isSafeInteger(current.revision) ? (current.revision as number) + 1 : 1;
    const record = { revision, updatedAt: Date.now(), preferences };
    await storage.put(key, record);
    return json(request, record);
  }

  private async identity(request: Request) {
    const key = "email";
    const storage = this.state.storage;
    if (request.method === "GET") {
      const saved = await storage.get<{ email?: string }>(key);
      return json(request, { email: saved?.email ?? null });
    }
    if (request.method !== "PUT") return json(request, { error: "请求方式无效。" }, 405);
    const input = await readJson(request);
    const email = normalizedEmail(input?.email);
    if (!email || email.length > 320) {
      return json(request, { error: "账号映射无效。" }, 400);
    }
    await storage.put(key, { email });
    return json(request, { email });
  }

  fetch(request: Request): Promise<Response> {
    const operation = this.tail.then(async () => {
      if (request.url === "https://spool.internal/prints") return this.journal(request);
      if (request.url === "https://spool.internal/preferences") return this.preferences(request);
      if (request.url === "https://spool.internal/identity") return this.identity(request);
      const { session, body } = await request.json<{ session: SessionData; body: Record<string, unknown> }>();
      const expected = request.headers.get("X-Yuliang-Weight");
      if (expected === null) return json(request, { error: "请更新页面后再保存重量。" }, 428);
      const inventory = await getSpools(request, session);
      if (!inventory.ok) return inventory;
      const { spools } = await inventory.json<{ spools: { id: number; netWeight?: number }[] }>();
      const current = spools.find((item) => item.id === body.id);
      if (!current || String(current.netWeight ?? null) !== expected) {
        return json(request, { error: "料盘余量已变化，请刷新后核对。" }, 409);
      }
      return updateSpool(request, session, { id: body.id, netWeight: body.netWeight });
    });
    this.tail = operation.then(() => undefined, () => undefined);
    return operation;
  }
}

async function updateSpool(request: Request, session: SessionData, body: Record<string, unknown>) {
  if (typeof body.id !== "number") {
    return json(request, { error: "缺少料盘 ID。" }, 400);
  }
  const { response, data } = await bambuRequest(
    session.region,
    "/v1/design-user-service/my/filament/v2",
    {
      method: "PUT",
      body: JSON.stringify(body),
    },
    session.token,
  );
  if (!response.ok) {
    return json(
      request,
      { error: `更新耗材失败（${response.status}）。` },
      response.status === 401 ? 401 : 502,
    );
  }
  return json(request, { ok: true, data });
}

async function deleteSpool(request: Request, session: SessionData, body: Record<string, unknown>) {
  if (typeof body.id !== "number") {
    return json(request, { error: "缺少料盘 ID。" }, 400);
  }
  const { response, data } = await bambuRequest(
    session.region,
    "/v1/design-user-service/my/filament/v2/batch",
    {
      method: "DELETE",
      body: JSON.stringify({ ids: [body.id] }),
    },
    session.token,
  );
  if (!response.ok) {
    return json(
      request,
      { error: `删除耗材失败（${response.status}）。` },
      response.status === 401 ? 401 : 502,
    );
  }
  return json(request, { ok: true, data });
}

function firstValue(value: unknown) {
  if (Array.isArray(value)) return String(value[0] || "");
  return String(value || "");
}

function normalizeCatalog(raw: Record<string, unknown> | null) {
  const entries = Array.isArray(raw?.filamentSettings) ? raw.filamentSettings : [];
  return entries
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object"))
    .map((entry) => ({
      vendor: String(entry.filamentVendor || ""),
      material: String(entry.filamentType || ""),
      name: String(entry.filamentName || ""),
      filamentId: String(entry.filamentId || ""),
    }))
    .filter((entry) => entry.vendor && entry.name);
}

function normalizePresets(raw: Record<string, unknown> | null) {
  const filament =
    raw?.filament && typeof raw.filament === "object"
      ? (raw.filament as Record<string, unknown>)
      : null;
  const entries = Array.isArray(filament?.private) ? filament.private : [];
  const unique = new Map<string, Record<string, string>>();
  for (const value of entries) {
    if (!value || typeof value !== "object") continue;
    const entry = value as Record<string, unknown>;
    const filamentId = String(entry.filament_id || "");
    if (!filamentId || unique.has(filamentId)) continue;
    unique.set(filamentId, {
      vendor: firstValue(entry.filament_vendor),
      material: firstValue(entry.filament_type),
      name: String(entry.name || filamentId).split(" @")[0].trim(),
      filamentId,
    });
  }
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function getCatalog(request: Request, session: SessionData) {
  const [catalogResult, presetsResult] = await Promise.all([
    bambuRequest(
      session.region,
      "/v1/design-user-service/filament/config",
      {},
      session.token,
    ),
    bambuRequest(
      session.region,
      "/v1/iot-service/api/slicer/setting?version=1.10.0.89",
      {},
      session.token,
    ),
  ]);
  if (!catalogResult.response.ok || !catalogResult.data) {
    return json(
      request,
      { error: `读取官方耗材目录失败（${catalogResult.response.status}）。` },
      502,
    );
  }
  return json(request, {
    catalog: normalizeCatalog(catalogResult.data),
    presets:
      presetsResult.response.ok && presetsResult.data
        ? normalizePresets(presetsResult.data)
        : [],
  });
}

async function isAuthRateLimited(request: Request, env: Env) {
  if (!env.LOGIN_RATE_LIMITER) return false;
  const clientKey =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For") ||
    "unknown";
  const outcome = await env.LOGIN_RATE_LIMITER.limit({
    key: `bambu-auth:${clientKey.split(",")[0].trim()}`,
  });
  return !outcome.success;
}

async function handleApi(request: Request, env: Env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (path === "/api/health") return json(request, { ok: true });

  if (path === "/api/sync/token") {
    if (request.method !== "POST") return json(request, { error: "请求方式无效。" }, 405);
    if (await isAuthRateLimited(request, env)) {
      return json(request, { error: "验证过于频繁，请稍后再试。" }, 429, { "Retry-After": "60" });
    }
    const region = request.headers.get("X-Yuliang-Region");
    const authorization = request.headers.get("Authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!isRegion(region) || !token || token.startsWith(NATIVE_SYNC_PREFIX) ||
        token.length > 4096 || /\s/.test(token)) {
      return json(request, { error: "同步验证参数无效。" }, 400);
    }
    const account = await authenticatedBambuAccount(region, token);
    if ("error" in account) return json(request, { error: account.error }, account.status);
    let email = await mappedAccountEmail(env, region, account.uid);
    if (!email && account.email) {
      email = account.email;
      await identityObject(env, region, account.uid).fetch("https://spool.internal/identity", {
        method: "PUT",
        body: JSON.stringify({ email }),
      });
    }
    if (!email) {
      return json(request, {
        error: "请先打开网页版并刷新一次，完成账号关联后再同步。",
      }, 409);
    }
    const issued = await issueNativeSyncToken({ region, email }, env.SESSION_SECRET);
    return json(request, {
      token: issued.token,
      expiresAt: issued.expiresAt,
      email,
      region,
    });
  }

  if (path === "/api/auth/login" && request.method === "POST") {
    if (await isAuthRateLimited(request, env)) {
      return json(
        request,
        { error: "登录尝试过于频繁，请稍后再试。" },
        429,
        { "Retry-After": "60" },
      );
    }
    const body = await readJson(request);
    if (!body || !isRegion(body.region) || typeof body.email !== "string") {
      return json(request, { error: "登录参数不完整。" }, 400);
    }
    return loginBambu(request, env, {
      region: body.region,
      email: body.email,
      password: typeof body.password === "string" ? body.password : undefined,
    });
  }

  if (path === "/api/auth/verify" && request.method === "POST") {
    if (await isAuthRateLimited(request, env)) {
      return json(
        request,
        { error: "验证码尝试过于频繁，请稍后再试。" },
        429,
        { "Retry-After": "60" },
      );
    }
    const body = await readJson(request);
    if (
      !body ||
      !isRegion(body.region) ||
      typeof body.email !== "string" ||
      typeof body.code !== "string"
    ) {
      return json(request, { error: "验证码参数不完整。" }, 400);
    }
    return loginBambu(request, env, {
      region: body.region,
      email: body.email,
      code: body.code,
    });
  }

  if (path === "/api/auth/tfa" && request.method === "POST") {
    if (await isAuthRateLimited(request, env)) {
      return json(
        request,
        { error: "双重验证尝试过于频繁，请稍后再试。" },
        429,
        { "Retry-After": "60" },
      );
    }
    const body = await readJson(request);
    if (
      !body ||
      !isRegion(body.region) ||
      typeof body.email !== "string" ||
      typeof body.tfaKey !== "string" ||
      typeof body.code !== "string"
    ) {
      return json(request, { error: "双重验证参数不完整。" }, 400);
    }
    return loginTfaBambu(request, env, {
      region: body.region,
      email: body.email,
      tfaKey: body.tfaKey,
      code: body.code,
    });
  }

  if (path === "/api/auth/logout" && request.method === "POST") {
    return json(
      request,
      { ok: true },
      200,
      { "Set-Cookie": clearSessionCookie(request) },
    );
  }

  const session = await getSession(request, env);
  if (path === "/api/auth/session") {
    if (!session) return json(request, { authenticated: false }, 401);
    return json(request, {
      authenticated: true,
      region: session.region,
      email: session.email,
    });
  }

  if (session && (path === "/api/spools" || path === "/api/preferences/cloud" ||
      path === "/api/print-tasks" || path === "/api/print-tasks/log")) {
    await rememberWebIdentity(session, env).catch(() => {});
  }
  const nativeIdentity = session ? null : await nativeSyncIdentity(request, env);
  const syncIdentity = session?.email?.trim()
    ? { region: session.region, email: session.email.trim() }
    : nativeIdentity;
  if (path === "/api/preferences/cloud") {
    if (!syncIdentity) return json(request, { error: "登录已过期，请重新登录。" }, 401);
    if (request.method !== "GET" && request.method !== "PUT") {
      return json(request, { error: "请求方式无效。" }, 405);
    }
    const store = env.SPOOL_WRITES.getByName(
      "preferences:" + syncIdentity.region + ":" + syncIdentity.email.trim().toLowerCase(),
    );
    let response: Response;
    if (request.method === "PUT") {
      const length = Number(request.headers.get("Content-Length") || 0);
      if (Number.isFinite(length) && length > 70 * 1024) {
        return json(request, { error: "偏好配置过大。" }, 413);
      }
      const body = await readJson(request);
      const preferences = body?.preferences;
      if (!preferences || typeof preferences !== "object" || Array.isArray(preferences) ||
          (preferences as Record<string, unknown>).schemaVersion !== 1) {
        return json(request, { error: "偏好配置无效。" }, 400);
      }
      response = await store.fetch("https://spool.internal/preferences", {
        method: "PUT",
        body: JSON.stringify({ preferences }),
      });
    } else {
      response = await store.fetch("https://spool.internal/preferences");
    }
    if (!response.ok) {
      const failed = await response.json<{ error?: string }>().catch((): { error?: string } => ({}));
      return json(request, { error: failed.error || "云端偏好操作失败。" }, response.status);
    }
    const record = await response.json<Record<string, unknown>>();
    return json(request, { ...record, email: syncIdentity.email, region: syncIdentity.region });
  }
  if (path === "/api/print-logs" || path === "/api/print-logs/import" ||
      path === "/api/print-logs/resolve") {
    if (!syncIdentity) return json(request, { error: "登录已过期，请重新登录。" }, 401);
    const journal = env.SPOOL_WRITES.getByName(
      "prints:" + syncIdentity.region + ":" + syncIdentity.email.trim().toLowerCase(),
    );
    const send = (body: unknown) => journal.fetch("https://spool.internal/prints", {
      method: "POST", body: JSON.stringify(body),
    });
    if (path === "/api/print-logs/resolve") {
      if (request.method !== "PUT") return json(request, { error: "请求方式无效。" }, 405);
      const body = await readJson(request);
      if (!body || typeof body.id !== "string" || !body.log ||
          typeof body.log !== "object" || Array.isArray(body.log)) {
        return json(request, { error: "打印记录参数无效。" }, 400);
      }
      return send({ replace: { id: body.id, log: body.log } });
    }
    if (path === "/api/print-logs/import") {
      if (request.method !== "POST") return json(request, { error: "请求方式无效。" }, 405);
      const body = await readJson(request);
      if (!body || !Array.isArray(body.logs)) {
        return json(request, { error: "导入的打印记录无效。" }, 400);
      }
      return send({ import: body.logs });
    }
    if (request.method === "POST") {
      const body = await readJson(request);
      if (!body || !("ids" in body) || "import" in body) {
        return json(request, { error: "打印记录参数无效。" }, 400);
      }
      return send(body);
    }
    if (request.method === "PUT") {
      const body = await readJson(request);
      if (!body || "ids" in body || "import" in body) {
        return json(request, { error: "打印记录参数无效。" }, 400);
      }
      return send(body);
    }
    return json(request, { error: "请求方式无效。" }, 405);
  }
  if (!session) return json(request, { error: "登录已过期，请重新登录。" }, 401);
  if (path === "/api/print-tasks" || path === "/api/print-tasks/log") {
    if (!session.email?.trim()) return json(request, { error: "请重新登录。" }, 401);
    const journal = env.SPOOL_WRITES.getByName("prints:" + session.region + ":" + session.email.trim().toLowerCase());
    const send = (body: unknown) => journal.fetch("https://spool.internal/prints", {
      method: "POST", headers: { Origin: request.headers.get("Origin") ?? "" }, body: JSON.stringify(body),
    });
    if (path === "/api/print-tasks/log" && request.method === "PUT") {
      const body = await readJson(request);
      if (!body || "ids" in body ||
          normalizedEmail(body.email) !== normalizedEmail(session.email) ||
          body.region !== session.region) {
        return json(request, { error: "请重新登录并核对账号。" }, 409);
      }
      return send(body);
    }
    if (path === "/api/print-tasks" && request.method === "GET") {
      const after = url.searchParams.get("after");
      if (after !== null && !/^[1-9]\d{0,29}$/.test(after)) return json(request, { error: "分页参数无效。" }, 400);
      const { response, data } = await bambuRequest(session.region,
        "/v1/user-service/my/tasks?limit=50" + (after ? "&after=" + after : ""), {}, session.token);
      if (!response.ok || !data || !Array.isArray(data.hits)) {
        return json(request, { error: "读取打印记录失败，请稍后重试。" }, response.status === 401 ? 401 : 502);
      }
      let tasks: ReturnType<typeof printTasks>;
      try {
        tasks = printTasks(data);
      } catch {
        return json(request, { error: "无法识别打印任务，请核对云端记录。" }, 502);
      }
      const records = await send({ ids: tasks.map(task => task.id) });
      if (!records.ok) return records;
      const { logs } = await records.json<{ logs: Record<string, PrintLog> }>();
      return json(request, { tasks, logs, next: nextPrintCursor(data), email: session.email, region: session.region });
    }
    return json(request, { error: "请求方式无效。" }, 405);
  }
  if (path === "/api/spools" && request.method === "GET") {
    return getSpools(request, session);
  }
  if (path === "/api/catalog" && request.method === "GET") {
    return getCatalog(request, session);
  }
  if (path === "/api/spools" && request.method === "PUT") {
    const body = await readJson(request);
    if (!body) return json(request, { error: "更新参数无效。" }, 400);
    if ("netWeight" in body) {
      if (!Number.isSafeInteger(body.id) || typeof body.netWeight !== "number" ||
          !Number.isInteger(body.netWeight) || body.netWeight < 0 || body.netWeight > 10000) {
        return json(request, { error: "料盘编号或重量无效。" }, 400);
      }
      const writer = env.SPOOL_WRITES.getByName(`${session.region}:${body.id}`);
      const headers = new Headers();
      const origin = request.headers.get("Origin");
      if (origin) headers.set("Origin", origin);
      const expected = request.headers.get("X-Yuliang-Weight");
      if (expected !== null) headers.set("X-Yuliang-Weight", expected);
      return writer.fetch("https://spool.internal/weight", {
        method: "POST", headers, body: JSON.stringify({ session, body }),
      });
    }
    return updateSpool(request, session, body);
  }
  if (path === "/api/spools" && request.method === "DELETE") {
    const body = await readJson(request);
    if (!body) return json(request, { error: "删除参数无效。" }, 400);
    return deleteSpool(request, session, body);
  }
  return json(request, { error: "接口不存在。" }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!env.SESSION_SECRET) {
      return json(request, { error: "Worker 未配置 SESSION_SECRET。" }, 500);
    }
    if (url.pathname.startsWith("/api/")) {
      return handleApi(request, env);
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
