import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const cache = new Map();
const memory = new Map();
const drawn = [];
const miSnapshots = [];
const nativeModules = { MiWidgetSnapshot: { publish: async (json) => miSnapshots.push(json) } };
let session = { region: 'china', email: 'widget@example.com', token: 'test-token' };
let fetchSpools;
let requestedSession;
const info = { widgetName: 'FilamentWidget', widgetId: 7, width: 340, height: 280, screenInfo: { fontScale: 1 } };
let installedWidgets = [info];
const widgetApi = {};
const buildWidgetTree = require('react-native-android-widget/lib/commonjs/api/build-widget-tree').buildWidgetTree;

function load(filename) {
  let file = filename;
  if (!fs.existsSync(file)) file = ['.ts', '.tsx', '.js'].map((ext) => file + ext).find(fs.existsSync);
  assert.ok(file, 'Missing module ' + filename);
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} };
  cache.set(file, module);
  const localRequire = (specifier) => {
    if (specifier === 'react-native-android-widget') return widgetApi;
    if (specifier === 'react-native') return { NativeModules: nativeModules, Image: { resolveAssetSource: () => null } };
    if (specifier === '@react-native-async-storage/async-storage') return {
      getItem: async (key) => memory.get(key) ?? null,
      setItem: async (key, value) => { memory.set(key, value); },
      removeItem: async (key) => { memory.delete(key); },
    };
    if (specifier.startsWith('.')) {
      const target = path.resolve(path.dirname(file), specifier);
      if (target === path.join(root, 'src', 'storage')) return { readSession: async () => session };
      if (target === path.join(root, 'src', 'api')) return { BambuApiError, getSpools: async (active) => { requestedSession = active; return fetchSpools(); } };
      if (target === path.join(root, 'src', 'widgets', 'service')) return load(target + '.android.ts');
      return load(target);
    }
    return require(specifier);
  };
  const source = fs.readFileSync(file, 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  vm.runInThisContext('(function(require,module,exports){' + code + String.fromCharCode(10) + '})', { filename: file })(localRequire, module, module.exports);
  return module.exports;
}

class BambuApiError extends Error { constructor(message, status) { super(message); this.status = status; } }
for (const name of ['FlexWidget', 'TextWidget', 'SvgWidget']) Object.assign(widgetApi, load(path.join(root, 'node_modules/react-native-android-widget/src/widgets', name + '.tsx')));
Object.assign(widgetApi, {
  getWidgetInfo: async (name) => installedWidgets.filter((widget) => widget.widgetName === name),
  requestWidgetUpdateById: async ({ renderWidget, widgetId, widgetName }) => {
    const widget = installedWidgets.find((item) => item.widgetId === widgetId && item.widgetName === widgetName);
    if (!widget) return;
    const representation = await renderWidget(widget);
    drawn.push({ widgetName, widgetId, light: buildWidgetTree(representation.light), dark: buildWidgetTree(representation.dark) });
  },
});
const model = load(path.join(root, 'src/widgets/model.ts'));
const consumptionModel = load(path.join(root, 'src/consumption.ts'));
const preferencesModel = load(path.join(root, 'src/preferences.ts'));
const storage = load(path.join(root, 'src/widgets/storage.ts'));
const service = load(path.join(root, 'src/widgets/service.android.ts'));
const { widgetRepresentation } = load(path.join(root, 'src/widgets/FilamentWidget.tsx'));
const { widgetTaskHandler } = load(path.join(root, 'src/widgets/taskHandler.ts'));
const { demoSpools } = load(path.join(root, 'src/demo.ts'));
const flatten = (tree) => [tree, ...(tree.children || []).flatMap(flatten)];
const text = (tree) => flatten(tree).map((item) => item.props.text || '').join(' ');

const groups = model.groupAmsSpools([...demoSpools,
  { ...demoSpools[0], id: 999, slotId: 255 },
  { ...demoSpools[0], id: 998, amsType: 0 },
]);
assert.equal(groups.length, 2);
const x1 = groups.find((group) => group.label.startsWith('X1'));
assert.deepEqual(x1.slots.map((spool) => spool?.id ?? null), [101, null, 102, null]);
assert.deepEqual(model.validateWeight('1000', 200, 20), { net: 780, error: '' });
assert.equal(model.validateWeight('200', 200, 0).net, 0);
for (const gross of ['', '1.5', '-1', 'Infinity', '199', '20001', '10201']) assert.ok(model.validateWeight(gross, 200, 0).error, gross);
assert.equal(model.spoolColor({ color: 'FF00AAFF' }), '#FF00AA');

await service.syncWidgets(session, demoSpools, Date.now());
const snapshot = await storage.readWidgetSnapshot(session);
const nativeSnapshot = JSON.parse(miSnapshots.at(-1));
const nativeX1 = nativeSnapshot.groups.find((group) => group.key === x1.key);
assert.deepEqual(nativeX1.slots.map((slot) => slot?.id ?? null), [101, null, 102, null]);
assert.equal(nativeX1.slots[0].weight, 812);
assert.ok(!miSnapshots.at(-1).includes(session.email) && !miSnapshots.at(-1).includes(session.token));
for (const height of [56, 74, 110, 180, 280]) {
  const representation = widgetRepresentation({ ...info, height }, snapshot, x1.key);
  const light = buildWidgetTree(representation.light);
  const dark = buildWidgetTree(representation.dark);
  const clicks = (tree) => flatten(tree).filter((item) => item.props.clickAction).map((item) => [item.props.clickAction, item.props.clickActionData]);
  assert.deepEqual(clicks(light), clicks(dark));
  assert.equal(flatten(light).filter((item) => item.props.clickAction === 'OPEN_URI').length, 2);
  assert.ok(text(light).includes('812 g'));
  assert.ok(text(light).includes('未装载') || JSON.stringify(light).includes('未装载'));
  assert.ok(JSON.stringify(clicks(light)).includes('yuliang:///widget-weight?spoolId=101&mode=consume'));
  assert.ok(text(light).includes('81%'), 'percentage visibility at ' + height);
  assert.equal(text(light).includes('PLA Basic'), height >= 160, 'material visibility at ' + height);
  if (height >= 160) {
    const numberOne = flatten(light).find((item) => item.props.text === '1' && item.props.color);
    const numberThree = flatten(light).find((item) => item.props.text === '3' && item.props.color);
    assert.equal(numberOne?.props.color, '#F8FAF4');
    assert.equal(numberThree?.props.color, '#17231C');
  }
}

assert.deepEqual(
  consumptionModel.validateConsumption(800, '60', '1'),
  { current: 800, consumed: 60, reserved: 1, remaining: 739, error: '' },
);
assert.equal(consumptionModel.validateConsumption(50, '60', '1').error.length > 0, true);
assert.equal(consumptionModel.validateConsumption(100, '0', '0').error.length > 0, true);
assert.equal(consumptionModel.validateConsumption(100, '10', '200').error.length > 0, true);
const normalizedPreferences = preferencesModel.normalizePreferences({
  spoolWeights: { 101: { tarePresetId: 'generic-200', extraPresetId: 'extra-none', reserveWeight: 1 } },
});
assert.equal(normalizedPreferences.spoolWeights['101'].reserveWeight, 1);
const ownerA = JSON.stringify(['china', 'a@example.com', false]);
const ownerB = JSON.stringify(['china', 'b@example.com', false]);
assert.notEqual(
  preferencesModel.spoolWeightPreferenceKey(ownerA, 101),
  preferencesModel.spoolWeightPreferenceKey(ownerB, 101),
);
for (const owner of [ownerA, ownerB]) {
  assert.equal(preferencesModel.getSpoolWeightPreference(normalizedPreferences, owner, 101), undefined);
}
const scopedPreferences = preferencesModel.normalizePreferences({
  spoolWeights: {
    [preferencesModel.spoolWeightPreferenceKey(ownerA, 101)]: {
      tarePresetId: 'generic-200',
      extraPresetId: 'extra-none',
      reserveWeight: 3,
    },
  },
});
assert.equal(
  preferencesModel.getSpoolWeightPreference(scopedPreferences, ownerA, 101).reserveWeight,
  3,
);
assert.equal(
  preferencesModel.getSpoolWeightPreference(scopedPreferences, ownerB, 101),
  undefined,
);

const capacitySnapshot = {
  ...snapshot,
  spools: snapshot.spools.map((spool) => spool.id === 101 ? { ...spool, totalNetWeight: 2000 }
    : spool.id === 102 ? { ...spool, totalNetWeight: 2000 } : spool),
};
const capacityTree = buildWidgetTree(widgetRepresentation(info, capacitySnapshot, x1.key).light);
assert.ok(text(capacityTree).includes('41%'));
assert.ok(text(capacityTree).includes('6%'));

const largeWeightSnapshot = {
  ...snapshot,
  spools: snapshot.spools.map((spool) => spool.id === 101 ? { ...spool, netWeight: 10000, totalNetWeight: 10000 } : spool),
};
for (const height of [56, 110, 180]) {
  const tree = buildWidgetTree(widgetRepresentation({ ...info, width: 250, height }, largeWeightSnapshot, x1.key).light);
  assert.ok(text(tree).includes('10000'));
  assert.ok(text(tree).includes('100%'));
}
for (const state of ['expired', 'offline']) {
  const tree = buildWidgetTree(widgetRepresentation(info, { ...snapshot, state }, x1.key).light);
  assert.ok(text(tree).includes(state === 'expired' ? '重新登录' : '离线'));
  if (state === 'expired') assert.equal(flatten(tree).filter((item) => item.props.clickAction === 'OPEN_URI').length, 0);
}
const empty = buildWidgetTree(widgetRepresentation(info, { ...snapshot, spools: [] }, null).light);
assert.ok(text(empty).includes('暂无耗材'));

const props = { widgetInfo: info, widgetAction: 'WIDGET_UPDATE', renderWidget: (representation) => drawn.push({ light: buildWidgetTree(representation.light), dark: buildWidgetTree(representation.dark) }) };
fetchSpools = async () => demoSpools;
await widgetTaskHandler(props);
assert.equal(requestedSession.token, session.token);
await storage.writeWidgetSelection(7, x1.key);
await widgetTaskHandler({ ...props, widgetAction: 'WIDGET_CLICK', clickAction: 'NEXT_DEVICE' });
assert.notEqual(await storage.readWidgetSelection(7), x1.key);
await widgetTaskHandler({ ...props, widgetAction: 'WIDGET_RESIZED' });
assert.ok(drawn.length > 0);
fetchSpools = async () => { throw new Error('offline'); };
await widgetTaskHandler(props);
assert.equal((await storage.readWidgetSnapshot(session)).state, 'offline');
assert.equal((await storage.readWidgetSnapshot(session)).spools.length, demoSpools.length);
fetchSpools = async () => { throw new BambuApiError('expired', 401); };
await widgetTaskHandler(props);
assert.equal((await storage.readWidgetSnapshot(session)).state, 'expired');
assert.equal(miSnapshots.at(-1), null);
assert.equal((await storage.readWidgetSnapshot(session)).spools.length, 0);

const previousSession = session;
fetchSpools = async () => { session = null; return demoSpools; };
await widgetTaskHandler(props);
assert.equal(await service.syncWidgets(previousSession, demoSpools, Date.now()), false);
await service.syncWidgets(null);
assert.equal(memory.has('yuliang-widget-snapshot-v1'), false);
await widgetTaskHandler({ ...props, widgetAction: 'WIDGET_DELETED' });
assert.equal(await storage.readWidgetSelection(7), null);

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
const hasSpoolLinks = (render) => flatten(render.light).some((item) => item.props.clickAction === 'OPEN_URI');
const originalLookup = widgetApi.getWidgetInfo;
const originalUpdate = widgetApi.requestWidgetUpdateById;

// Pause an old redraw at both native lookups, then log out before it continues.
for (const boundary of ['lookup', 'update']) {
  session = previousSession;
  await service.syncWidgets(session, demoSpools, Date.now());
  const entered = deferred();
  const released = deferred();
  let paused = false;
  const pauseOnce = async () => {
    if (paused) return;
    paused = true; entered.resolve(); await released.promise;
  };
  if (boundary === 'lookup') widgetApi.getWidgetInfo = async () => { await pauseOnce(); return [info]; };
  else widgetApi.requestWidgetUpdateById = async (request) => { await pauseOnce(); return originalUpdate(request); };
  const pending = service.redrawWidgets();
  await entered.promise;
  const start = drawn.length;
  session = null;
  const logout = service.syncWidgets(null);
  released.resolve();
  await Promise.all([pending, logout]);
  assert.ok(drawn.length > start);
  assert.ok(drawn.slice(start).every((render) => !hasSpoolLinks(render)), boundary);
  assert.equal(memory.has('yuliang-widget-snapshot-v1'), false);
  widgetApi.getWidgetInfo = originalLookup;
  widgetApi.requestWidgetUpdateById = originalUpdate;
}

session = previousSession;
await service.syncWidgets(session, demoSpools, Date.now());
const accountLookup = deferred();
const releaseAccountLookup = deferred();
widgetApi.getWidgetInfo = async () => { accountLookup.resolve(); await releaseAccountLookup.promise; return [info]; };
const oldAccountDraw = service.redrawWidgets();
await accountLookup.promise;
const accountStart = drawn.length;
session = { ...previousSession, email: 'other@example.com', token: 'other-token' };
const otherSpool = { ...demoSpools[0], id: 901, netWeight: 555 };
const login = service.syncWidgets(session, [otherSpool], Date.now());
await storage.readWidgetSnapshot(session);
releaseAccountLookup.resolve();
await Promise.all([oldAccountDraw, login]);
assert.ok(drawn.slice(accountStart).every((render) => {
  const links = flatten(render.light).filter((item) => item.props.clickAction === 'OPEN_URI');
  return links.length === 1 && links[0].props.clickActionData.uri.includes('spoolId=901');
}));
widgetApi.getWidgetInfo = originalLookup;

// A stale write that was queued while logged in must be rejected after logout.
session = previousSession;
const enteredWrite = deferred();
const releasedWrite = deferred();
const blockingWrite = storage.writeWidgetSnapshot(null, async () => { enteredWrite.resolve(); await releasedWrite.promise; return true; });
await enteredWrite.promise;
const staleWrite = service.syncWidgets(previousSession, demoSpools, Date.now());
session = null;
const logout = service.syncWidgets(null);
releasedWrite.resolve();
await blockingWrite;
assert.equal(await staleWrite, false);
await logout;
assert.equal(miSnapshots.at(-1), null);
assert.equal(memory.has('yuliang-widget-snapshot-v1'), false);
assert.ok(!hasSpoolLinks(drawn.at(-1)));

// Task-driven resize and device changes must use the same protected render path.
for (const action of ['WIDGET_RESIZED', 'NEXT_DEVICE']) {
  session = previousSession;
  await service.syncWidgets(session, demoSpools, Date.now());
  const entered = deferred();
  const released = deferred();
  widgetApi.getWidgetInfo = async () => { entered.resolve(); await released.promise; return [info]; };
  const pending = widgetTaskHandler({ ...props,
    widgetAction: action === 'NEXT_DEVICE' ? 'WIDGET_CLICK' : action, clickAction: action,
  });
  await entered.promise;
  session = null;
  const start = drawn.length;
  const logout = service.syncWidgets(null);
  released.resolve();
  await Promise.all([pending, logout]);
  assert.ok(drawn.slice(start).every((render) => !hasSpoolLinks(render)), action);
  widgetApi.getWidgetInfo = originalLookup;
}
// All three picker entries must update and dispatch independently.
session = previousSession;
installedWidgets = model.WIDGET_NAMES.map((widgetName, index) => ({ ...info, widgetName, widgetId: 7 + index, height: [280, 150, 74][index] }));
const firstDraw = drawn.length;
assert.equal(await service.syncWidgets(session, demoSpools, Date.now()), true);
assert.deepEqual(drawn.slice(firstDraw).map((item) => item.widgetName).sort(), [...model.WIDGET_NAMES].sort());
for (const widget of installedWidgets) {
  await storage.writeWidgetSelection(widget.widgetId, x1.key);
  await widgetTaskHandler({ ...props, widgetInfo: widget, widgetAction: 'WIDGET_CLICK', clickAction: 'NEXT_DEVICE' });
  assert.notEqual(await storage.readWidgetSelection(widget.widgetId), x1.key);
  for (const other of installedWidgets.filter((item) => item.widgetId > widget.widgetId)) {
    assert.equal(await storage.readWidgetSelection(other.widgetId), null);
  }
  await widgetTaskHandler({ ...props, widgetInfo: widget, widgetAction: 'WIDGET_DELETED' });
  assert.equal(await storage.readWidgetSelection(widget.widgetId), null);
}

// Launchers can deliver WIDGET_ADDED before the provider appears in enumeration.
widgetApi.getWidgetInfo = async () => [];
fetchSpools = async () => demoSpools;
await storage.writeWidgetSelection(installedWidgets[2].widgetId, x1.key);
const directDraws = [];
await widgetTaskHandler({ ...props, widgetInfo: installedWidgets[2], widgetAction: 'WIDGET_ADDED', renderWidget: (representation) => directDraws.push(buildWidgetTree(representation.light)) });
assert.ok(directDraws.length >= 2);
assert.ok(text(directDraws.at(-1)).includes('812 g'));
assert.ok(flatten(directDraws.at(-1)).some((item) => item.props.clickAction === 'OPEN_URI'));
session = null;
await service.syncWidgets(null);
await widgetTaskHandler({ ...props, widgetInfo: installedWidgets[2], widgetAction: 'WIDGET_RESIZED', renderWidget: (representation) => directDraws.push(buildWidgetTree(representation.light)) });
assert.ok(text(directDraws.at(-1)).includes('登录'));
assert.ok(!flatten(directDraws.at(-1)).some((item) => item.props.clickAction === 'OPEN_URI'));
widgetApi.getWidgetInfo = originalLookup;

// Xiaomi-only installs schedule a cloud sync without drawing Android RemoteViews via JS.
session = previousSession;
installedWidgets = [];
const miTask = { widgetInfo: { widgetName: 'MiFilamentWidget' }, widgetAction: 'WIDGET_UPDATE',
  renderWidget: () => assert.fail('Xiaomi must use native rendering') };
fetchSpools = async () => [{ ...demoSpools[0], netWeight: 639 }];
await widgetTaskHandler(miTask);
assert.equal(JSON.parse(miSnapshots.at(-1)).groups[0].slots[0].weight, 639);
const previousPublish = nativeModules.MiWidgetSnapshot.publish;
const warn = console.warn;
try {
  nativeModules.MiWidgetSnapshot.publish = async () => { throw new Error('mock disk full'); };
  console.warn = () => {};
  assert.equal(await service.syncWidgets(session, demoSpools, Date.now()), false);
  installedWidgets = [info];
  const before = drawn.length;
  assert.equal(await service.syncWidgets(session, demoSpools, Date.now()), false);
  assert.equal(drawn.length, before + 1);
} finally {
  nativeModules.MiWidgetSnapshot.publish = previousPublish;
  console.warn = warn;
}
const widgetConfig = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'react-native-android-widget')[1].widgets;
assert.deepEqual(widgetConfig.map((widget) => widget.name), [...model.WIDGET_NAMES]);
assert.deepEqual(widgetConfig.map((widget) => [widget.targetCellWidth, widget.targetCellHeight]), [[4, 3], [4, 2], [4, 1]]);
console.log('Widget checks passed: three providers, five heights, delayed launcher enumeration, themes, refresh, expiry, switching and account races.');
