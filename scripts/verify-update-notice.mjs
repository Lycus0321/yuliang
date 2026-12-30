import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import vm from 'node:vm';
import { chromium } from 'playwright';
import ts from 'typescript';
import { screenshotPath } from './screenshot-path.mjs';

const api = 'https://api.github.com/repos/Lycus0321/yuliang/releases?per_page=100';
const archive = JSON.parse(readFileSync(new URL('../src/releaseArchive.json', import.meta.url), 'utf8'));
const release = {
  tag_name: 'v1.10.0', draft: false, prerelease: false,
  body: '构建信息\n### 本次更新\r\n\r\n- **打印记录**支持修正用量。\r\n- [查看说明](https://example.org/)\n### 安装与校验\n不展示此段',
  assets: [{ name: 'yuliang-android.apk', state: 'uploaded', browser_download_url: 'https://example.org/' }],
};
const src = readFileSync(new URL('../src/updateNotice.ts', import.meta.url), 'utf8');
const releases = [
  { ...release, tag_name: 'v1.9.99', body: '上一版本的更新记录' },
  { ...release, tag_name: 'v1.11.0', prerelease: true },
  { ...release, tag_name: 'v1.1.20', body: '已补充的版本说明' },
  { ...release, tag_name: 'android-latest' },
  release,
];
const { outputText } = ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
let hits = 0;
let now = Date.now();
const store = new Map();
function client(version, response = release, storage = store) {
  const exports = {};
  const modules = {
    '../app.json': { expo: { version } },
    './releaseArchive.json': archive,
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      getItem: async key => storage.get(key) ?? null,
      setItem: async (key, data) => storage.set(key, data),
    } },
  };
  vm.runInNewContext(outputText, {
    exports, require: id => modules[id], AbortController, setTimeout, clearTimeout,
    Date: { now: () => now },
    fetch: async (url, init) => {
      hits++;
      assert.equal(url, api);
      assert.equal(init.credentials, 'omit');
      if (!response) throw Error('offline');
      return Response.json(Array.isArray(response) ? response : [response]);
    },
  });
  return exports;
}
const app = client('1.9.99');
const parsed = app.parseRelease(release);
assert.equal(parsed.notes, '• 打印记录支持修正用量。\n• 查看说明');
const warned = app.parseRelease({
  ...release,
  body: 'Android 7.0+ · versionCode 33\n\n> **升级前请先备份**：旧调试签名版不能直接覆盖安装。\n\n### 本次更新\n\n- **打印记录**支持修正用量。\n\n### 安装与校验\n不展示此段',
});
assert.equal(warned.notes, '升级前请先备份：旧调试签名版不能直接覆盖安装。\n\n• 打印记录支持修正用量。');
const longNotes = app.parseRelease({
  ...release,
  body: '### 本次更新\n\n' + '- 很长的版本说明。\n'.repeat(300) + '- 长公告末尾标记',
});
assert.ok(longNotes.notes.endsWith('• 长公告末尾标记'));
assert.match(archive.find(item => item.version === '1.1.21').notes, /旧调试签名版不能直接覆盖安装/);
assert.equal(app.releaseUrl(parsed, true), 'https://github.com/Lycus0321/yuliang/releases/download/v1.10.0/yuliang-android.apk');
assert.equal(app.releaseUrl({ ...parsed, apk: false }, true), 'https://github.com/Lycus0321/yuliang/releases/tag/v1.10.0');
for (const invalid of [{ draft: true }, { prerelease: true }, { tag_name: 'v1.10.1-rc1' }, { tag_name: 'android-latest' }]) {
  assert.throws(() => app.parseRelease({ ...release, ...invalid }));
}
const results = await Promise.all([app.unreadRelease(false), app.unreadRelease(false)]);
assert.equal(results[0].version, '1.10.0');
assert.equal(hits, 1);
await app.markRead('1.10.0');
assert.equal(await client('1.9.99').unreadRelease(false), undefined);
assert.equal(hits, 1);
const fallback = await client('1.9.99', null).checkRelease(true);
assert.equal(fallback.offline, true);
assert.equal(fallback.release.version, '1.10.0');
store.clear();
const history = client('1.9.99', releases);
assert.equal((await history.checkRelease(true)).release.version, '1.10.0');
const timeline = history.releaseHistory();
assert.equal(timeline[0].version, '1.10.0');
assert.equal(timeline[1].version, '1.9.99');
assert.equal(timeline.at(-1).version, '1.0.0');
assert.equal(timeline.filter(item => item.version === '1.1.20').length, 1);
assert.equal(timeline.find(item => item.version === '1.1.20').notes, '已补充的版本说明');
await client('1.9.99', { ...release, tag_name: 'v1.11.1' }).checkRelease(true);
const offlineHistory = client('1.9.99', null);
await offlineHistory.checkRelease(true);
assert.equal(offlineHistory.releaseHistory()[2].notes, '上一版本的更新记录');
store.clear();
assert.equal(await client('1.10.0').unreadRelease(false), undefined);
assert.equal(await client('1.11.0').unreadRelease(false), undefined);
store.clear();
assert.equal(await client('1.9.99', null).unreadRelease(true), undefined);
assert.equal((await client('1.10.0').unreadRelease(true)).version, '1.10.0');
store.clear();
const remote = { ...release };
const web = client('1.9.99', remote);
assert.equal((await web.unreadRelease(true)).version, '1.10.0');
await web.markRead('1.10.0');
remote.tag_name = 'v1.10.1';
now += 6 * 60 * 60 * 1000 - 1;
assert.equal(await web.unreadRelease(true), undefined);
now++;
assert.equal((await web.unreadRelease(true)).version, '1.10.1');
await web.markRead('1.10.1');
await web.markRead('1.10.0');
assert.equal(await client('1.9.99', remote).unreadRelease(true), undefined);
store.clear();
const tabRelease = { ...release };
const tabA = client('1.9.99', tabRelease);
const tabB = client('1.9.99', tabRelease);
assert.equal((await tabA.unreadRelease(true)).version, '1.10.0');
assert.equal((await tabB.unreadRelease(true)).version, '1.10.0');
tabRelease.tag_name = 'v1.10.1';
now += 6 * 60 * 60 * 1000;
assert.equal((await tabA.unreadRelease(true)).version, '1.10.1');
await tabA.markRead('1.10.1');
await tabB.markRead('1.10.0');
assert.equal(store.get('yuliang-release-read-v1'), '1.10.1');
const denied = () => { throw Error('storage disabled'); };
const temporary = client('1.9.99', release, { get: denied, set: denied });
assert.equal((await temporary.unreadRelease(true)).version, '1.10.0');
await temporary.markRead('1.10.0');
assert.equal(await temporary.unreadRelease(true), undefined);
store.clear();
const disconnected = client('1.9.99', null);
const before = hits;
assert.equal(await disconnected.unreadRelease(false), undefined);
assert.equal(await disconnected.unreadRelease(false), undefined);
assert.equal(hits, before + 1);
now += 10 * 60 * 1000;
assert.equal(await disconnected.unreadRelease(false), undefined);
assert.equal(hits, before + 2);
console.log('UPDATE_LOGIC: PASS');

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const root = resolve(process.env.PRINT_WEB_DIR || 'dist/web');
  const site = 'http://localhost:8081';
  await page.route(site + '/**', route => {
    const path = new URL(route.request().url()).pathname;
    const file = resolve(root, path === '/' ? 'index.html' : decodeURIComponent(path.slice(1)));
    return file.startsWith(root + sep) ? route.fulfill({ path: file }) : route.abort();
  });
  let checks = 0;
  let offline = false;
  let deliver;
  const gate = new Promise(resolve => { deliver = resolve; });
  await page.route(api, async route => {
    checks++;
    await gate;
    return offline ? route.fulfill({ status: 503 }) : route.fulfill({ json: releases });
  });
  const exact = text => page.getByText(text, { exact: true }).first();
  const click = text => exact(text).click();
  const heading = exact('Android 新版发布');
  const panel = page.getByTestId('update-notice-panel');
  await page.goto(site);
  await click('先看看演示耗材库');
  await click('812');
  await page.getByLabel('耗材名称').waitFor();
  deliver();
  await page.waitForTimeout(200);
  assert.equal(await heading.count(), 0);
  await page.getByLabel('关闭', { exact: true }).click();
  await heading.waitFor();
  await exact('v1.10.0').waitFor();
  assert.ok(!(await page.locator('body').innerText()).includes('不展示此段'));
  await page.waitForTimeout(450);
  await page.screenshot({ path: screenshotPath('updates', 'new-version.png') });
  await click('知道了');
  await heading.waitFor({ state: 'hidden' });
  await page.reload();
  await exact('812').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await heading.count(), 0);
  assert.equal(checks, 1);
  const bell = page.getByRole('button', { name: '通知', exact: true });
  await bell.click();
  await exact('版本更新记录').waitFor();
  await exact('上一版本的更新记录').waitFor();
  await exact('v1.1.18').waitFor();
  assert.equal((await panel.boundingBox()).width, 340);
  assert.equal(await exact('v1.11.0').count(), 0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: screenshotPath('updates', 'history-mobile.png') });
  await click('关闭');
  await click('偏好设置');
  await click('更新公告');
  await exact('查看发布页').waitFor();
  assert.equal(checks, 3);
  await click('关闭');
  offline = true;
  await click('更新公告');
  await exact('检查失败，以下为本地保存的更新记录。').waitFor();
  await exact('上一版本的更新记录').waitFor();
  offline = false;
  release.body = '### 本次更新\n' + '- 更长的版本说明与使用提示。\n'.repeat(120) + '- 长公告末尾标记';
  await click('重试');
  await page.getByText(/更长的版本说明/).waitFor();
  await page.getByLabel('展开 v1.10.0').click();
  await page.getByText(/长公告末尾标记/).waitFor();
  await page.getByLabel('收起 v1.10.0').click();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.waitForTimeout(200);
  const action = await exact('查看发布页').boundingBox();
  assert.ok(action && action.y >= 0 && action.y + action.height <= 568 && action.x + action.width <= 320);
  await page.keyboard.press('Escape');
  await exact('版本更新记录').waitFor({ state: 'hidden' });
  await page.evaluate(() => localStorage.clear());
  deliver = undefined;
  const delayed = new Promise(resolve => { deliver = resolve; });
  await page.route(api, async route => {
    await delayed;
    await route.fulfill({ json: releases });
  });
  await page.goto(site);
  await click('先看看演示耗材库');
  const search = page.getByLabel('搜索耗材');
  await search.click();
  assert.ok(await search.evaluate(input => input === document.activeElement));
  deliver();
  await page.waitForTimeout(300);
  assert.equal(await heading.count(), 0);
  await page.setViewportSize({ width: 1100, height: 820 });
  await heading.waitFor();
  assert.equal((await panel.boundingBox()).width, 580);
  await click('知道了');
  await bell.click();
  await exact('版本更新记录').waitFor();
  assert.equal((await panel.boundingBox()).width, 800);
  await page.waitForTimeout(400);
  await page.screenshot({ path: screenshotPath('updates', 'history-desktop.png') });
  await click('关闭');
  for (const width of [980, 979, 390, 380, 360, 320]) {
    await page.setViewportSize({ width, height: 690 });
    await page.waitForTimeout(140);
    const box = await bell.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width, 'bell ' + width);
    const sync = await page.getByLabel('同步云端', { exact: true }).boundingBox();
    assert.ok(sync && sync.x + sync.width <= width, 'sync ' + width);
  }
  assert.deepEqual(errors, []);
  console.log('UPDATE_WEB: PASS');
} finally { await browser.close(); }
