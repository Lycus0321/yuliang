import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(file, modules = {}, globals = {}) {
  const src = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, require: name => modules[name], Request, Response, Headers,
    crypto: globalThis.crypto, TextEncoder, TextDecoder, URL, btoa, atob,
    fetch: globalThis.fetch, setTimeout, clearTimeout, AbortController, ...globals,
  });
  return exports;
}

const consumption = load('src/consumption.ts');
const widgetModel = load('src/widgets/model.ts', { '../consumption': consumption });
const { printSpoolGroups } = load('src/spoolGroups.ts', { './widgets/model': widgetModel });
const loaded = { netWeight: 100, inPrinter: true, deviceName: 'X1', amsId: 0, slotId: 1, filamentType: 'PLA+' };
const choices = [
  { ...loaded, id: 1, amsType: 0 },
  { ...loaded, id: 2, slotId: 255, filamentType: 'PETG-CF' },
  { ...loaded, id: 3, deviceName: 'A1' },
  { ...loaded, id: 4 },
  { ...loaded, id: 5, slotId: 0 },
  { ...loaded, id: 6, inPrinter: false },
  { id: 7, netWeight: 10 },
  { ...loaded, id: 8, amsId: 128, slotId: 0 },
];
choices.push({ ...loaded, id: 9, netWeight: 0 }, { id: 10 }, { id: 11, netWeight: -1 });
assert.equal(printSpoolGroups(choices.slice(-3), 'X1').length, 0);
const sections = printSpoolGroups(choices, 'X1');
assert.deepEqual(JSON.parse(JSON.stringify(sections.map(([title, items]) => [title, items.map(s => s.id)]))), [
  ['已装入 AMS', [5, 4, 8, 3]], ['PLA', [1, 6]], ['PETG', [2]], ['其他', [7]],
]);
assert.equal(printSpoolGroups([], 'X1').length, 0);
assert.equal(printSpoolGroups(choices.slice(0, 2), 'X1')[0][0], 'PLA');
const domain = load('src/printTasks.ts', { './consumption': consumption });
const { printTasks, initialGrams, applyPrintWeight, changeLog, normalizePrintLog, signature, logLabel } = domain;
const bambuProfileFetch = async (input, init = {}) => {
  const url = String(input);
  const authorization = new Headers(init.headers).get('Authorization');
  if (url === 'https://api.bambulab.cn/v1/design-user-service/my/preference' &&
      (authorization === 'Bearer bambu-access-token' || authorization === 'Bearer test-token')) {
    return Response.json({ uid: 123456 });
  }
  if (url === 'https://api.bambulab.cn/v1/design-user-service/my/preference' &&
      authorization === 'Bearer unmapped-token') {
    return Response.json({ uid: 987654 });
  }
  return Response.json({ error: 'unauthorized' }, { status: 401 });
};
const workerModule = load('worker/src/index.ts', { '../../src/printTasks': domain }, {
  fetch: bambuProfileFetch,
});
const { SpoolWrites } = workerModule;
const [success, failure, running, unknown] = printTasks({ hits: [
  { id: 24, status: 2, weight: 33, amsDetailMapping: [
    { targetColor: '102030FF', filamentType: 'PLA', weight: 22.8 }, { weight: 10.2 },
  ], startTime: '2026-02-10T01:00:00Z', endTime: '2026-02-10T01:30:00Z' },
  { id: '23', status: 3, weight: 50, costTime: 3500, startTime: '2026-02-09T19:20:00Z', endTime: '2026-02-09T19:20:55Z' },
  { id: 22, status: 1 }, { id: 21, status: 99 },
] });
assert.equal(success.materials[0].color, '#102030');
assert.equal(initialGrams(success, success.materials[0]), '23');
assert.equal(failure.seconds, 55);
assert.equal(failure.materials[0].estimate, 50);
assert.equal(initialGrams(failure, failure.materials[0]), '');
assert.throws(() => printTasks({ hits: [{ id: null }] }));
const change = { id: failure.id, index: 0, revision: 0, signature: signature(failure) };
const note = changeLog(undefined, { ...change, action: { kind: 'note', grams: 0 } });
assert.equal(logLabel(failure, note), '仅记录');
const ignored = changeLog(undefined, { ...change, action: { kind: 'ignore' } });
assert.equal(logLabel(failure, ignored), '已忽略');
const pendingForSignature = changeLog(undefined, {
  ...change, action: { kind: 'begin', plan: { spoolId: 1, before: 100, grams: 10 } },
});
const changedTask = {
  ...failure, materials: [{ ...failure.materials[0], name: 'PLA+', estimate: 40 }],
};
assert.notEqual(signature(changedTask), signature(failure));
assert.throws(() => changeLog(pendingForSignature, {
  ...change, revision: pendingForSignature.revision,
  signature: signature(changedTask), action: { kind: 'cancel' },
}));
const reconciled = changeLog(pendingForSignature, {
  ...change, revision: pendingForSignature.revision,
  signature: pendingForSignature.signature, action: { kind: 'cancel' },
});
assert.equal(reconciled.pending, undefined);
assert.equal(domain.hasMaterialConflict(changedTask, pendingForSignature), true);
assert.equal(domain.hasMaterialConflict(changedTask, reconciled), false);
assert.throws(() => changeLog(reconciled, { ...change, action: { kind: 'ignore' } }));
const rebound = changeLog(reconciled, {
  ...change, revision: reconciled.revision, signature: signature(changedTask), action: { kind: 'ignore' },
});
assert.equal(logLabel(changedTask, rebound), '已忽略');
assert.equal(logLabel(failure, rebound), '待核对');
const page = { hits: Array.from({ length: 50 }, (_, i) => ({ id: 100 - i, startTime: i + 1 })) };
assert.equal(printTasks(page).at(-1).id, '100');
assert.equal(domain.nextPrintCursor(page), '51');
assert.equal(domain.nextPrintCursor({ hits: page.hits.slice(1) }), undefined);

const historical = domain.recordedTask(changedTask, note);
assert.equal(signature(historical), signature(failure));
assert.equal(domain.recordedTask(changedTask, { ...note, signature: 'invalid' }), undefined);
const cleared = changeLog(note, { ...change, revision: note.revision, signature: signature(historical), action: { kind: 'reset' } });
assert.equal(domain.hasMaterialConflict(changedTask, cleared), false);
const store = new Map();
const journal = new SpoolWrites({ storage: {
  get: async key => Array.isArray(key) ? new Map(key.filter(k => store.has(k)).map(k => [k, store.get(k)])) : store.get(key),
  put: async (key, value) => store.set(key, value),
} });
async function send(body) {
  const result = await journal.fetch(new Request('https://spool.internal/prints', {
    method: 'POST', body: JSON.stringify(body),
  }));
  const json = await result.json();
  if (!result.ok) throw Error(json.error);
  return json;
}
const raw = async payload => journal.fetch(new Request('https://spool.internal/prints', {
  method: 'POST', body: typeof payload === 'string' ? payload : JSON.stringify(payload),
}));
assert.equal((await raw('"invalid"')).status, 400);
assert.equal((await raw('null')).status, 400);
assert.equal((await raw({ ids: '24' })).status, 400);
assert.equal((await raw({ ids: Array(129).fill('24') })).status, 400);
const preferencesUrl = 'https://spool.internal/preferences';
const readPreferences = async () => (await journal.fetch(new Request(preferencesUrl))).json();
const writePreferences = preferences => journal.fetch(new Request(preferencesUrl, {
  method: 'PUT', body: JSON.stringify({ preferences }),
}));
assert.equal((await readPreferences()).preferences, null);
const firstPreferences = await writePreferences({
  schemaVersion: 1, forceRfidEdit: true, customBrands: ['本地品牌'],
});
assert.equal(firstPreferences.status, 200);
const savedPreferences = await firstPreferences.json();
assert.equal(savedPreferences.revision, 1);
assert.equal(savedPreferences.preferences.forceRfidEdit, false);
assert.deepEqual(savedPreferences.preferences.customBrands, ['本地品牌']);
assert.equal((await readPreferences()).revision, 1);
assert.equal((await writePreferences({ schemaVersion: 2 })).status, 400);
assert.equal((await writePreferences({
  schemaVersion: 1, customBrands: ['x'.repeat(70 * 1024)],
})).status, 413);
const secondPreferences = await (await writePreferences({
  schemaVersion: 1, customBrands: ['云端品牌'],
})).json();
assert.equal(secondPreferences.revision, 2);
assert.deepEqual(secondPreferences.preferences.customBrands, ['云端品牌']);
const preferenceObjects = new Map();
const preferenceNamespace = {
  getByName(name) {
    if (!preferenceObjects.has(name)) {
      const values = new Map();
      const object = new SpoolWrites({ storage: {
        get: async key => Array.isArray(key)
          ? new Map(key.filter(item => values.has(item)).map(item => [item, values.get(item)]))
          : values.get(key),
        put: async (key, value) => values.set(key, value),
      } });
      preferenceObjects.set(name, object);
    }
    const object = preferenceObjects.get(name);
    return { fetch: (input, init) => object.fetch(new Request(input, init)) };
  },
};
const workerSecret = 'preference-test-secret';
const workerEnv = { SESSION_SECRET: workerSecret, SPOOL_WRITES: preferenceNamespace };
const sessionPayload = {
  token: 'test-token', region: 'china', email: 'Cloud@Example.com', exp: Date.now() + 60000,
};
const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(workerSecret));
const sessionCryptoKey = await crypto.subtle.importKey(
  'raw', digest, { name: 'AES-GCM' }, false, ['encrypt'],
);
const iv = crypto.getRandomValues(new Uint8Array(12));
const encryptedSession = await crypto.subtle.encrypt(
  { name: 'AES-GCM', iv }, sessionCryptoKey, new TextEncoder().encode(JSON.stringify(sessionPayload)),
);
const cookie = Buffer.from(iv).toString('base64url') + '.' +
  Buffer.from(new Uint8Array(encryptedSession)).toString('base64url');
const cloudRequest = async (method, body) => workerModule.default.fetch(new Request(
  'https://yuliang.test/api/preferences/cloud',
  {
    method,
    headers: {
      Cookie: 'yuliang_session=' + cookie,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  },
), workerEnv);
assert.equal((await cloudRequest('GET')).status, 200);
const cloudWrite = await cloudRequest('PUT', {
  preferences: { schemaVersion: 1, forceRfidEdit: true, customBrands: ['接口品牌'] },
});
assert.equal(cloudWrite.status, 200);
const cloudWritten = await cloudWrite.json();
assert.equal(cloudWritten.email, 'Cloud@Example.com');
assert.equal(cloudWritten.region, 'china');
assert.equal(cloudWritten.preferences.forceRfidEdit, false);
assert.deepEqual(cloudWritten.preferences.customBrands, ['接口品牌']);
const cloudRead = await (await cloudRequest('GET')).json();
assert.equal(cloudRead.revision, 1);
assert.deepEqual(cloudRead.preferences.customBrands, ['接口品牌']);
assert.equal((await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/preferences/cloud',
), workerEnv)).status, 401);
const nativeTokenResponse = await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/sync/token',
  {
    method: 'POST',
    headers: {
      Authorization: 'Bearer bambu-access-token',
      'X-Yuliang-Region': 'china',
    },
  },
), workerEnv);
assert.equal(nativeTokenResponse.status, 200);
const nativeCredential = await nativeTokenResponse.json();
assert.ok(nativeCredential.token.startsWith('yus.'));
assert.equal(nativeCredential.email, 'cloud@example.com');
assert.equal(nativeCredential.region, 'china');
assert.ok(nativeCredential.expiresAt > Date.now());
const nativeHeaders = {
  Authorization: 'Bearer ' + nativeCredential.token,
  'Content-Type': 'application/json',
};
const nativePreferences = await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/preferences/cloud',
  { headers: nativeHeaders },
), workerEnv);
assert.equal(nativePreferences.status, 200);
const nativePreferencesData = await nativePreferences.json();
assert.equal(nativePreferencesData.email, 'cloud@example.com');
const nativePreferencesWrite = await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/preferences/cloud',
  {
    method: 'PUT',
    headers: nativeHeaders,
    body: JSON.stringify({ preferences: { schemaVersion: 1, customBrands: ['原生品牌'] } }),
  },
), workerEnv);
assert.equal(nativePreferencesWrite.status, 200);
const nativeLogImport = await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/print-logs/import',
  {
    method: 'POST',
    headers: nativeHeaders,
    body: JSON.stringify({ logs: [{ id: '23', log: note }] }),
  },
), workerEnv);
assert.equal(nativeLogImport.status, 200);
const importedNative = await nativeLogImport.json();
assert.deepEqual(importedNative.imported, ['23']);
assert.equal(importedNative.logs['23'].entries[0].kind, 'note');
const nativeLogRead = await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/print-logs',
  {
    method: 'POST',
    headers: nativeHeaders,
    body: JSON.stringify({ ids: ['23'] }),
  },
), workerEnv);
assert.equal(nativeLogRead.status, 200);
assert.equal((await nativeLogRead.json()).logs['23'].entries[0].grams, 0);
const nativeLogWrite = await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/print-logs',
  {
    method: 'PUT',
    headers: nativeHeaders,
    body: JSON.stringify({
      ...change, revision: note.revision, action: { kind: 'note', grams: 8 },
    }),
  },
), workerEnv);
assert.equal(nativeLogWrite.status, 200);
assert.equal((await nativeLogWrite.json()).log.entries[0].grams, 8);
const nativeLogResolve = await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/print-logs/resolve',
  {
    method: 'PUT',
    headers: nativeHeaders,
    body: JSON.stringify({ id: '23', log: note }),
  },
), workerEnv);
assert.equal(nativeLogResolve.status, 200);
assert.equal((await nativeLogResolve.json()).log.entries[0].grams, 0);
assert.equal((await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/spools',
  { headers: nativeHeaders },
), workerEnv)).status, 401);
assert.equal((await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/preferences/cloud',
  { headers: { Authorization: 'Bearer yus.invalid.signature' } },
), workerEnv)).status, 401);
assert.equal((await workerModule.default.fetch(new Request(
  'https://yuliang.test/api/sync/token',
  {
    method: 'POST',
    headers: {
      Authorization: 'Bearer unmapped-token',
      'X-Yuliang-Region': 'china',
    },
  },
), workerEnv)).status, 409);
assert.equal(normalizePrintLog(note).entries[0].grams, 0);
assert.equal(normalizePrintLog({ ...note, revision: -1 }), undefined);
assert.equal(normalizePrintLog({ ...note, entries: { 0: { kind: 'saved', grams: 1, spoolId: 0, after: 1 } } }), undefined);
const persist = async body => (await send(body)).log;
const read = async () => (await send({ ids: ['24'] })).logs['24'];
const first = { id: 1, netWeight: 100 };
const second = { id: 2, netWeight: 20 };
const writes = [];
async function save(spool, after) {
  writes.push([spool.id, after]);
  spool.netWeight = after;
  return spool;
}
for (const task of [running, unknown]) {
  await assert.rejects(applyPrintWeight(task, undefined, 0, first, 5, persist, save));
}
for (const amount of [-1, 1.5, NaN, 0, 101]) {
  await assert.rejects(applyPrintWeight(success, undefined, 0, first, amount, persist, save));
}
assert.equal(writes.length, 0);
const { saveSpoolWeight } = load('src/saveSpoolWeight.ts', {
  './consumption': consumption, './widgets/model': widgetModel,
  './api': { getSpools: async () => [], updateSpool: async () => writes.push('unexpected') },
});
await assert.rejects(applyPrintWeight(failure, undefined, 0, first, 5, persist,
  (spool, after) => saveSpoolWeight({ region: 'china', email: 'test@example.com' }, spool, after)),
  consumption.MissingSpoolError);
const unlocked = (await send({ ids: ['23'] })).logs['23'];
assert.equal(unlocked.pending, undefined);
assert.equal(unlocked.revision, 2);
assert.equal(writes.length, 0);
const duplicate = () => applyPrintWeight(success, undefined, 0, first, 23, persist, save);
const results = await Promise.allSettled([duplicate(), duplicate()]);
assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
assert.equal(logLabel(success, await read()), '部分处理');
await assert.rejects(duplicate());
assert.deepEqual(writes, [[1, 77]]);
await assert.rejects(applyPrintWeight(success, await read(), 0, second, 8, persist, save));
await applyPrintWeight(success, await read(), 0, first, 18, persist, save);
assert.equal(first.netWeight, 82);
await assert.rejects(applyPrintWeight(success, await read(), 1, second, 10, persist, async () => {
  throw new consumption.StockChangedError(second, 20, 18);
}));
assert.equal((await read()).pending, undefined);
await assert.rejects(applyPrintWeight(success, await read(), 1, second, 10, persist, async (...args) => {
  await save(...args);
  throw Error('lost response');
}));
const pending = await read();
assert.equal(logLabel(success, pending), '待核对');
await assert.rejects(applyPrintWeight(success, pending, 1, second, 10, persist, save));
assert.equal(writes.length, 3);
await persist({ ...change, id: '24', index: 1, revision: pending.revision,
  signature: signature(success), action: { kind: 'commit' } });
assert.equal(logLabel(success, await read()), '已扣减');
await applyPrintWeight(success, await read(), 0, first, 0, persist, save);
assert.equal(first.netWeight, 100);
assert.equal(second.netWeight, 10);
assert.equal((await read()).entries[0], undefined);
assert.equal((await read()).entries[1].grams, 10);
// A removed cloud row still permits corrections on the original, now-empty spool.
const reduced = { ...success, materials: [success.materials[0]] };
const oldTask = domain.recordedTask(reduced, await read());
assert.equal(signature(oldTask), signature(success));
await assert.rejects(applyPrintWeight(reduced, await read(), 0, first, 5, persist, save));
await applyPrintWeight(oldTask, await read(), 1, second, 20, persist, save);
assert.equal(second.netWeight, 0);
await applyPrintWeight(oldTask, await read(), 1, second, 0, persist, save);
assert.equal(second.netWeight, 20);
assert.equal(domain.hasMaterialConflict(reduced, await read()), false);
await applyPrintWeight(reduced, await read(), 0, first, 5, persist, save);
assert.equal(first.netWeight, 95);
// Native clients share Worker journals and migrate existing local records once.
const local = new Map();
const cloudLogs = new Map();
let migrated = 0;
function cloudKey(session, id) {
  return widgetModel.sessionOwner(session) + ':' + id;
}
function native() {
  return load('src/printHistory.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      getItem: async k => local.get(k) ?? null, setItem: async (k, value) => local.set(k, value),
    } },
    'react-native': { Platform: { OS: 'android' } },
    './printTasks': domain,
    './widgets/model': widgetModel,
    './api': {
      fetchPrintPage: async () => ({ tasks: [failure] }),
      fetchNativePrintLogs: async (session, ids) => Object.fromEntries(
        ids.filter(id => cloudLogs.has(cloudKey(session, id)))
          .map(id => [id, cloudLogs.get(cloudKey(session, id))]),
      ),
      importNativePrintLogs: async (session, rows) => {
        const logs = {};
        const imported = [];
        for (const { id, log } of rows) {
          const key = cloudKey(session, id);
          if (!cloudLogs.has(key)) {
            cloudLogs.set(key, log);
            imported.push(id);
            migrated++;
          }
          logs[id] = cloudLogs.get(key);
        }
        return { logs, imported };
      },
      writeNativePrintLog: async (session, nextChange) => {
        const key = cloudKey(session, nextChange.id);
        const next = changeLog(cloudLogs.get(key), nextChange);
        cloudLogs.set(key, next);
        return next;
      },
      replaceNativePrintLog: async (session, id, log) => {
        cloudLogs.set(cloudKey(session, id), log);
        return log;
      },
    },
  });
}
const account = { region: 'china', email: 'test@example.com' };
const request = { ...change, action: { kind: 'note', grams: 8 } };
const app = native();
const localKey = 'print:v1:' + widgetModel.sessionOwner(account) + ':23';
local.set(localKey, JSON.stringify(note));
const migratedHistory = await app.readPrintHistory(account);
assert.equal(migratedHistory.logs['23'].entries[0].grams, 0);
assert.equal(migratedHistory.conflicts.length, 0);
assert.equal(migrated, 1);
const written = await app.writePrintLog(account, { ...request, revision: note.revision });
assert.equal(written.entries[0].grams, 8);
const conflictPage = await native().readPrintHistory(account);
assert.equal(conflictPage.conflicts.length, 1);
assert.equal(conflictPage.conflicts[0].local.entries[0].grams, 0);
assert.equal(conflictPage.conflicts[0].cloud.entries[0].grams, 8);
const resolvedCloud = await native().resolvePrintLogConflict(account, conflictPage.conflicts[0], 'cloud');
assert.equal(resolvedCloud.entries[0].grams, 8);
assert.equal(JSON.parse(local.get(localKey)).entries[0].grams, 8);
assert.equal((await native().readPrintHistory(account)).conflicts.length, 0);
const localAlternative = { ...note, revision: 7, entries: { 0: { kind: 'note', grams: 2 } } };
local.set(localKey, JSON.stringify(localAlternative));
const localConflict = await native().readPrintHistory(account);
assert.equal(localConflict.conflicts.length, 1);
const resolvedLocal = await native().resolvePrintLogConflict(account, localConflict.conflicts[0], 'local');
assert.equal(resolvedLocal.entries[0].grams, 2);
assert.equal(cloudLogs.get(cloudKey(account, '23')).entries[0].grams, 2);
local.set(localKey, '{invalid');
const recovered = await native().readPrintHistory(account);
assert.equal(recovered.conflicts.length, 0);
assert.equal(recovered.logs['23'].entries[0].grams, 2);
assert.equal(local.size, 1);
assert.equal((await native().readPrintHistory({ ...account, region: 'global' })).logs['23'], undefined);
assert.equal((await native().readPrintHistory({ ...account, email: 'other@example.com' })).logs['23'], undefined);
console.log('PRINT_TASKS: PASS');
