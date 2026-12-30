import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

// The preference rules are platform independent; replace only native storage.
const source = await readFile(new URL('../src/preferences.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const module = { exports: {} };
const memory = new Map();
let failRead = false;
let beforeWrite = async () => {};
vm.runInNewContext(compiled, {
  module,
  exports: module.exports,
  require: (name) => {
    assert.equal(name, '@react-native-async-storage/async-storage');
    return {
      getItem: async (key) => {
        if (failRead) throw new Error('read error');
        return memory.get(key) ?? null;
      },
      setItem: async (key, value) => { await beforeWrite(); memory.set(key, value); },
    };
  },
});
const { normalizePreferences, mergePreferences, loadPreferences, savePreferences, updatePreferences, subscribePreferences } = module.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));
const tare = { id: 'tare-a', name: '纸盘', grams: 250 };
const extra = { id: 'extra-a', name: '配重', grams: 30 };
const duplicateTare = { ...tare, id: 'tare-b' };
const duplicateExtra = { ...extra, id: 'extra-b' };

const incoming = {
  customTarePresets: [duplicateTare],
  customExtraPresets: [duplicateExtra],
  defaultTarePresetId: 'tare-b',
  defaultExtraPresetId: 'extra-b',
  typeTareDefaults: { 'SUNLU/PLA+': 'tare-b' },
  spoolWeights: { 101: { tarePresetId: 'tare-b', extraPresetId: 'extra-b' } },
};
const current = normalizePreferences({
  customTarePresets: [tare],
  customExtraPresets: [extra],
});
const merged = plain(mergePreferences(current, incoming));
assert.equal(merged.customTarePresets.length, 1);
assert.equal(merged.customExtraPresets.length, 1);
assert.equal(merged.defaultTarePresetId, 'tare-a');
assert.equal(merged.defaultExtraPresetId, 'extra-a');
assert.equal(merged.typeTareDefaults['SUNLU/PLA+'], 'tare-a');
assert.deepEqual(merged.spoolWeights['101'], {
  tarePresetId: 'tare-a', extraPresetId: 'extra-a', reserveWeight: 0,
});
assert.equal(merged.customTarePresets.find((item) => item.id === merged.defaultTarePresetId).grams, 250);

const normalized = plain(normalizePreferences({
  ...incoming,
  customTarePresets: [tare, duplicateTare],
  customExtraPresets: [extra, duplicateExtra],
  hiddenTarePresetIds: ['tare-b'],
  hiddenExtraPresetIds: ['extra-b'],
  tarePresetOverrides: { 'tare-b': { name: '纸盘覆盖', grams: 260 } },
  extraPresetOverrides: { 'extra-b': { name: '配重覆盖', grams: 35 } },
}));
assert.equal(normalized.defaultTarePresetId, 'tare-a');
assert.equal(normalized.typeTareDefaults['SUNLU/PLA+'], 'tare-a');
assert.deepEqual(normalized.spoolWeights['101'], merged.spoolWeights['101']);
assert.deepEqual(normalized.hiddenTarePresetIds, ['tare-a']);
assert.deepEqual(normalized.hiddenExtraPresetIds, ['extra-a']);
assert.deepEqual(Object.keys(normalized.tarePresetOverrides), ['tare-a']);
assert.deepEqual(Object.keys(normalized.extraPresetOverrides), ['extra-a']);
assert.deepEqual(plain(normalizePreferences(normalized)), normalized);

const associations = normalizePreferences({
  customTarePresets: [{ ...tare, brand: 'SUNLU' }, { ...duplicateTare, brand: 'Polymaker' }],
});
assert.equal(associations.customTarePresets.length, 2);

const partial = mergePreferences(normalizePreferences({ ...incoming, forceRfidEdit: true }), {
  customBrands: ['仅导入品牌'],
});
assert.equal(partial.defaultTarePresetId, 'tare-b');
assert.equal(partial.defaultExtraPresetId, 'extra-b');
assert.equal(partial.forceRfidEdit, true);
console.log('PREFERENCES_REFERENCES: PASS');

const baseline = await loadPreferences();
let mainPagePreferences = baseline;
const unsubscribe = subscribePreferences((next) => { mainPagePreferences = next; });
const weightMemory = { tarePresetId: 'generic-200', extraPresetId: 'extra-20', reserveWeight: 2 };
// Queue both operations before either completes, as when returning to an already mounted main page.
await Promise.all([
  updatePreferences((latest) => ({ ...latest, spoolWeights: { ...latest.spoolWeights, '101': weightMemory } })),
  savePreferences({ ...baseline, forceRfidEdit: true }, baseline),
]);
assert.deepEqual(plain((await loadPreferences()).spoolWeights['101']), weightMemory);
assert.equal(mainPagePreferences.forceRfidEdit, true);
assert.deepEqual(plain(mainPagePreferences.spoolWeights['101']), weightMemory);

const stale = await loadPreferences();
await Promise.all(['102', '103'].map((id) => savePreferences({
  ...stale, spoolWeights: { ...stale.spoolWeights, [id]: weightMemory },
}, stale)));
assert.deepEqual(Object.keys((await loadPreferences()).spoolWeights).sort(), ['101', '102', '103']);
// Deleting one remembered spool must preserve another screen's concurrent addition.
const beforeDelete = await loadPreferences();
const afterDelete = { ...beforeDelete, spoolWeights: { ...beforeDelete.spoolWeights } };
delete afterDelete.spoolWeights['101'];
await updatePreferences((latest) => ({ ...latest, spoolWeights: { ...latest.spoolWeights, '104': weightMemory } }));
await savePreferences(afterDelete, beforeDelete);
assert.deepEqual(Object.keys((await loadPreferences()).spoolWeights).sort(), ['102', '103', '104']);

let releaseWrite;
let notifyWrite;
const waitingWrite = new Promise((resolve) => { releaseWrite = resolve; });
const enteredWrite = new Promise((resolve) => { notifyWrite = resolve; });
beforeWrite = async () => { notifyWrite(); await waitingWrite; };
const writing = updatePreferences((latest) => ({ ...latest, defaultExtraPresetId: 'extra-20' }));
await enteredWrite;
let readFinished = false;
const reading = loadPreferences().then((value) => { readFinished = true; return value; });
await Promise.resolve();
assert.equal(readFinished, false);
releaseWrite();
await writing;
assert.equal((await reading).defaultExtraPresetId, 'extra-20');
beforeWrite = async () => { throw new Error('storage unavailable'); };
await assert.rejects(updatePreferences((latest) => ({ ...latest, defaultExtraPresetId: 'extra-none' })), /storage unavailable/);
beforeWrite = async () => {};
unsubscribe();
const lastNotified = mainPagePreferences;
// Explicit replacement still clears remembered spools; a failed write must not block later saves.
await savePreferences(baseline);
assert.deepEqual(plain((await loadPreferences()).spoolWeights), {});
assert.equal(mainPagePreferences, lastNotified);
console.log('PREFERENCES_CONCURRENT_SAVES: PASS');

const {
  bindSpoolWeights, exportPreferences, replacePreferences, restoreCloudPreferences,
  spoolWeightPreferenceKey, syncablePreferences,
} = module.exports;
const owner = 'owner@example.com';
const scoped = spoolWeightPreferenceKey(owner, 101);
const other = spoolWeightPreferenceKey('other@example.com', 101);
const sourcePrefs = normalizePreferences({ customBrands: ['brand'], customTarePresets: [tare],
  spoolWeights: { 101: weightMemory, 102: weightMemory, [other]: weightMemory } });
const restored = bindSpoolWeights(sourcePrefs, owner, [101]);
assert.equal(restored.spoolWeights['101'], undefined);
assert.deepEqual(plain(restored.spoolWeights[scoped]), weightMemory);
assert.ok(restored.spoolWeights['102'] && restored.spoolWeights[other]);
const backup = exportPreferences(restored, owner);
assert.equal(JSON.stringify(backup).includes('@example.com'), false);
assert.deepEqual(plain(backup.spoolWeights), { 101: weightMemory });
const cloudSource = normalizePreferences({
  forceRfidEdit: true,
  customBrands: ['本地品牌'],
  spoolWeights: {
    101: weightMemory,
    [scoped]: weightMemory,
    [other]: weightMemory,
  },
});
const cloudUpload = syncablePreferences(cloudSource, owner);
assert.equal(cloudUpload.forceRfidEdit, false);
assert.deepEqual(plain(cloudUpload.customBrands), ['本地品牌']);
assert.deepEqual(plain(cloudUpload.spoolWeights), { 101: weightMemory });
assert.equal(JSON.stringify(cloudUpload).includes('@example.com'), false);
const cloudPulled = restoreCloudPreferences({
  ...cloudUpload,
  customBrands: ['云端品牌'],
  forceRfidEdit: false,
}, cloudSource, owner);
assert.equal(cloudPulled.forceRfidEdit, true);
assert.deepEqual(plain(cloudPulled.customBrands), ['云端品牌']);
assert.deepEqual(plain(cloudPulled.spoolWeights), { [scoped]: weightMemory });
const invalidCloud = restoreCloudPreferences(null, cloudSource, owner);
assert.equal(invalidCloud.forceRfidEdit, true);
assert.deepEqual(plain(invalidCloud.customBrands), []);
await savePreferences(restored);
const [storageKey] = memory.keys();
const original = memory.get(storageKey);
failRead = true;
await assert.rejects(savePreferences({ ...restored, forceRfidEdit: true }, restored), /读取失败/);
assert.equal(memory.get(storageKey), original);
failRead = false;
for (const invalid of ['{', 'null', '[]', '']) {
  memory.set(storageKey, invalid);
  await assert.rejects(updatePreferences((value) => value), /损坏/);
  assert.equal(memory.get(storageKey), invalid);
}
await replacePreferences(restored);
assert.equal(memory.get(storageKey), original);
console.log('PREFERENCES_RECOVERY: PASS');
