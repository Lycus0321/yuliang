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
    exports, require: name => modules[name],
    AbortController, setTimeout, clearTimeout, URL, Request, Response, Headers,
    crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob,
    ...globals,
  });
  return exports;
}

const consumption = load('src/consumption.ts');
const widgetModel = load('src/widgets/model.ts', { '../consumption': consumption });
const secureStore = new Map();
const secureApi = {
  getItemAsync: async key => secureStore.get(key) ?? null,
  setItemAsync: async (key, value) => secureStore.set(key, value),
  deleteItemAsync: async key => secureStore.delete(key),
};
const workerSync = load('src/workerSync.ts', {
  'expo-secure-store': secureApi,
  'react-native': { Platform: { OS: 'android' } },
  './widgets/model': widgetModel,
}, {
  process: { env: { EXPO_PUBLIC_SYNC_BASE: 'https://sync.test' } },
});
const domain = load('src/printTasks.ts', { './consumption': consumption });
const validSignature = JSON.stringify([['PLA', null, 10]]);
let exchanges = 0;
let rejectFirstUpload = false;
const calls = [];
const fetchStub = async (input, init = {}) => {
  const url = String(input);
  const headers = new Headers(init.headers);
  calls.push({ url, method: init.method || 'GET', authorization: headers.get('Authorization') });
  if (url === 'https://sync.test/api/sync/token') {
    assert.equal(init.method, 'POST');
    assert.equal(headers.get('Authorization'), 'Bearer bambu-token');
    assert.equal(headers.get('X-Yuliang-Region'), 'china');
    exchanges++;
    return Response.json({
      token: exchanges === 1 ? 'yus.first' : 'yus.second',
      expiresAt: Date.now() + 60000,
      email: 'native@example.com',
      region: 'china',
    });
  }
  if (url === 'https://sync.test/api/preferences/cloud') {
    if (rejectFirstUpload && init.method === 'PUT' && headers.get('Authorization') === 'Bearer yus.first') {
      rejectFirstUpload = false;
      return Response.json({ error: '同步凭证已过期。' }, { status: 401 });
    }
    assert.ok(
      headers.get('Authorization') === 'Bearer yus.second' ||
      (headers.get('Authorization') === 'Bearer yus.first' && init.method === 'GET'),
    );
    if (init.method === 'PUT') {
      const body = JSON.parse(init.body);
      assert.deepEqual(body.preferences.customBrands, ['原生品牌']);
    }
    return Response.json({
      revision: 1,
      updatedAt: Date.now(),
      preferences: { schemaVersion: 1, customBrands: ['云端品牌'] },
      email: 'native@example.com',
      region: 'china',
    });
  }
  if (url === 'https://sync.test/api/print-logs' && init.method === 'POST') {
    return Response.json({ logs: { 23: { revision: 0, signature: validSignature, entries: {} } } });
  }
  if (url === 'https://sync.test/api/print-logs' && init.method === 'PUT') {
    const change = JSON.parse(init.body);
    return Response.json({
      log: {
        revision: change.revision + 1,
        signature: change.signature,
        entries: { 0: { kind: 'note', grams: 8 } },
      },
    });
  }
  if (url === 'https://sync.test/api/print-logs/import') {
    return Response.json({
      logs: { 23: { revision: 0, signature: validSignature, entries: {} } },
      imported: ['23'],
    });
  }
  if (url === 'https://sync.test/api/print-logs/resolve') {
    const body = JSON.parse(init.body);
    assert.equal(body.id, '23');
    return Response.json({ log: body.log });
  }
  return Response.json({ error: 'not found' }, { status: 404 });
};
const api = load('src/api.ts', {
  './printTasks': domain,
  './workerSync': workerSync,
  'react-native': { Platform: { OS: 'android' } },
}, { fetch: fetchStub, process: { env: { EXPO_PUBLIC_SYNC_BASE: 'https://sync.test' } } });
const session = { region: 'china', email: 'native@example.com', token: 'bambu-token', demo: false };
const cloud = await api.fetchCloudPreferences(session);
assert.deepEqual(JSON.parse(JSON.stringify(cloud.preferences.customBrands)), ['云端品牌']);
assert.equal(exchanges, 1);
assert.equal(calls.filter(call => call.url.endsWith('/api/sync/token')).length, 1);
assert.equal(calls.filter(call => call.url.endsWith('/api/sync/token'))[0].authorization, 'Bearer bambu-token');
assert.equal(calls.filter(call => call.url.endsWith('/api/preferences/cloud'))[0].authorization, 'Bearer yus.first');
rejectFirstUpload = true;
await api.uploadCloudPreferences(session, { schemaVersion: 1, customBrands: ['原生品牌'] });
assert.equal(exchanges, 2);
assert.equal(calls.filter(call => call.url.endsWith('/api/preferences/cloud'))[2].authorization, 'Bearer yus.second');
const logs = await api.fetchNativePrintLogs(session, ['23']);
assert.equal(logs['23'].revision, 0);
const written = await api.writeNativePrintLog(session, {
  id: '23', index: 0, revision: 0, signature: validSignature, action: { kind: 'note', grams: 8 },
});
assert.equal(written.revision, 1);
const imported = await api.importNativePrintLogs(session, [{ id: '23', log: written }]);
assert.deepEqual(JSON.parse(JSON.stringify(imported.imported)), ['23']);
const replaced = await api.replaceNativePrintLog(session, '23', written);
assert.equal(replaced.revision, 1);
assert.equal(exchanges, 2);
const storage = load('src/storage.ts', {
  'expo-secure-store': secureApi,
  'react-native': { Platform: { OS: 'android' } },
  './workerSync': workerSync,
});
await storage.writeSession(session);
assert.equal(secureStore.size, 2);
await storage.clearSession();
assert.equal(secureStore.size, 0);
console.log('NATIVE_SYNC: PASS');
