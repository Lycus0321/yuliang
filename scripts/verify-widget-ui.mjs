import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { screenshotPath } from './screenshot-path.mjs';

const appUrl = process.env.APP_URL || 'http://localhost:8082';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
const fixture = { id: 101, inPrinter: true, deviceName: 'X1 Carbon', amsId: 0, slotId: 0,
  filamentVendor: 'Bambu Lab', filamentName: 'PLA Basic', displayName: '曜石黑', color: '#292F2A', netWeight: 812, totalNetWeight: 1000 };

async function open({ mode = 'weight', loggedIn = true, status = 200, empty = false, failSave = false, width = 390, height = 844, colorScheme = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme, serviceWorkers: 'block' });
  if (loggedIn) await context.addInitScript(() => localStorage.setItem('bambu-session-v1', JSON.stringify({ region: 'china', email: 'widget@example.com', demo: false })));
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  let spool = { ...fixture };
  let responseStatus = status;
  let readCount = 0;
  let nextRead;
  let nextSave;
  let fail = failSave;
  const writes = [];
  await page.route('**/api/spools', async (route) => {
    if (route.request().method() === 'GET') {
      readCount += 1;
      const json = responseStatus === 401 ? { error: '登录已过期' } : { spools: empty ? [] : [{ ...spool }] };
      const status = responseStatus;
      const pending = nextRead; nextRead = null;
      if (pending) { pending.entered(); await pending.wait; }
      return route.fulfill({ status, json });
    }
    const body = route.request().postDataJSON();
    writes.push(body);
    const pending = nextSave; nextSave = null;
    if (pending) { pending.entered(); await pending.wait; }
    if (fail) { fail = false; return route.fulfill({ status: 502, json: { error: '网络未连接' } }); }
    spool = { ...spool, ...body };
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(appUrl + '/widget-weight?spoolId=101&mode=' + mode);
  const pause = (kind) => {
    let release;
    let entered;
    const wait = new Promise((resolve) => { release = resolve; });
    const ready = new Promise((resolve) => { entered = resolve; });
    if (kind === 'read') nextRead = { wait, entered };
    else nextSave = { wait, entered };
    return { ready, release };
  };
  return { page, context, writes, pause, reads: () => readCount,
    setSpool: (next) => { spool = { ...spool, ...next }; },
    setStatus: (next) => { responseStatus = next; },
  };
}

async function resume(page) {
  await page.evaluate(() => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
}

try {
  {
    const { page, context, writes, setSpool } = await open({ mode: 'consume' });
    const input = page.getByLabel('本次打印消耗，单位克', { exact: true });
    const reserve = page.getByLabel('本盘预留重量，单位克', { exact: true });
    await input.fill('60');
    await reserve.fill('3');
    setSpool({ netWeight: 750 });
    await resume(page);
    await page.getByText(/750 g - 60 g - 3 g = 687 g/).waitFor();
    assert.equal(await input.inputValue(), '60');
    assert.equal(await reserve.inputValue(), '3');
    await page.getByRole('button', { name: '保存本次消耗' }).click();
    await page.getByText(/余量已从 812 g 变为 750 g/).waitFor();
    assert.equal(writes.length, 0);
    await page.getByText('整盘称重', { exact: true }).click();
    const gross = page.getByLabel('整盘总重，单位克', { exact: true });
    await gross.fill('999');
    page.once('dialog', (dialog) => dialog.dismiss());
    await page.getByRole('button', { name: '保存重量', exact: true }).click();
    assert.equal(writes.length, 0);
    await page.getByText('按消耗推算', { exact: true }).click();
    assert.equal(await input.inputValue(), '60');
    await context.close();
  }
  {
    const { page, context, writes, setSpool } = await open({ mode: 'consume' });
    const input = page.getByLabel('本次打印消耗，单位克', { exact: true });
    const reserve = page.getByLabel('本盘预留重量，单位克', { exact: true });
    const save = page.getByRole('button', { name: '保存本次消耗' });
    for (const text of ['6.5', '-10', '100001']) {
      await input.fill(text);
      assert.equal(await input.inputValue(), text);
      assert(await save.isDisabled());
    }
    await input.fill('60');
    await reserve.fill('1.5');
    assert(await save.isDisabled());
    await reserve.fill('1');
    setSpool({ netWeight: 700 });
    await save.click();
    await page.getByText(/余量已从 812 g 变为 700 g/).waitFor();
    assert.equal(writes.length, 0);
    assert.equal(await input.inputValue(), '60');
    await save.click();
    await page.getByText('本次消耗已记录').waitFor();
    assert.deepEqual(writes.map((item) => item.netWeight), [639]);
    await context.close();
  }
  {
    const { page, context, writes } = await open();
    const input = page.getByLabel('整盘总重，单位克', { exact: true });
    await input.waitFor();
    assert.equal(await input.inputValue(), '1012');
    const save = page.getByRole('button', { name: '保存重量', exact: true });
    for (const invalid of ['', '1.5', '-1', '199', '20001', '10201']) {
      await input.fill(invalid);
      assert.equal(await save.isDisabled(), true, invalid);
    }
    await input.fill('1000');
    await page.getByLabel('选择其他重量', { exact: true }).click();
    await page.getByRole('button', { name: /配重块/ }).click();
    await input.blur();
    await page.screenshot({ path: screenshotPath('widget-weight', 'mobile.png') });
    await save.click();
    await page.getByText('重量已更新', { exact: true }).waitFor();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].netWeight, 780);
    assert.deepEqual(Object.keys(writes[0]).sort(), ['id', 'netWeight']);
    await page.getByRole('button', { name: '继续修改', exact: true }).click();
    assert.equal(await input.inputValue(), '1000');
    await input.fill('220');
    await save.click();
    await page.getByText('重量已更新', { exact: true }).waitFor();
    assert.equal(writes[1].netWeight, 0);
    await context.close();
  }
  {
    const { page, context, writes } = await open({ failSave: true, width: 320, height: 640 });
    const input = page.getByLabel('整盘总重，单位克', { exact: true });
    await input.fill('900');
    await page.getByRole('button', { name: '保存重量', exact: true }).click();
    await page.getByText(/输入已保留/).waitFor();
    assert.equal(await input.inputValue(), '900');
    assert.equal(await page.getByRole('button', { name: '保存重量', exact: true }).isEnabled(), true);
    await page.screenshot({ path: screenshotPath('widget-weight', 'retry.png') });
    await page.getByRole('button', { name: '保存重量', exact: true }).click();
    await page.getByText('重量已更新', { exact: true }).waitFor();
    assert.equal(writes.length, 2);
    assert.equal(writes[1].netWeight, 700);
    await context.close();
  }
  for (const options of [{ status: 401 }, { loggedIn: false }, { empty: true }]) {
    const { page, context, writes } = await open(options);
    await page.getByText(options.empty ? '无法打开料盘' : '登录已过期', { exact: true }).waitFor();
    assert.equal(writes.length, 0);
    await context.close();
  }
  {
    const { page, context } = await open({ colorScheme: 'dark' });
    await page.getByLabel('整盘总重，单位克', { exact: true }).waitFor();
    await page.getByLabel('整盘总重，单位克', { exact: true }).blur();
    await page.screenshot({ path: screenshotPath('widget-weight', 'dark.png') });
    await page.goto(appUrl + '/widget-weight?spoolId=bad');
    await page.getByText('料盘链接无效，请从桌面小组件重新打开。', { exact: true }).waitFor();
    await context.close();
  }
  {
    const { page, context, writes, setSpool, setStatus, reads } = await open();
    const input = page.getByLabel('整盘总重，单位克', { exact: true });
    await input.fill('900');
    await page.getByRole('button', { name: '保存重量', exact: true }).click();
    await page.getByText('重量已更新', { exact: true }).waitFor();
    setSpool({ netWeight: 450 });
    await resume(page);
    await page.getByText('当前余量 450 g', { exact: true }).waitFor();
    assert.equal(await input.inputValue(), '650');
    await input.fill('1234');
    setSpool({ netWeight: 333 });
    await resume(page);
    await page.getByText('当前余量 333 g', { exact: true }).waitFor();
    assert.equal(await input.inputValue(), '1234');
    assert.equal(writes.length, 1);
    assert.equal(reads(), 5);
    setStatus(401);
    await resume(page);
    await page.getByText('登录已过期', { exact: true }).waitFor();
    await context.close();
  }
  {
    const { page, context, pause, setSpool } = await open();
    const input = page.getByLabel('整盘总重，单位克', { exact: true });
    await input.waitFor();
    const oldLoad = pause('read');
    setSpool({ netWeight: 400 });
    await resume(page);
    await oldLoad.ready;
    setSpool({ netWeight: 300 });
    await resume(page);
    await page.getByText('当前余量 300 g', { exact: true }).waitFor();
    const oldResponse = page.waitForResponse((response) => response.url().endsWith('/api/spools'));
    oldLoad.release();
    await oldResponse;
    await page.waitForLoadState('networkidle');
    assert.equal(await input.inputValue(), '500');
    await context.close();
  }
  {
    const { page, context, pause, writes, reads } = await open();
    await page.getByLabel('整盘总重，单位克', { exact: true }).fill('900');
    const saving = pause('save');
    await page.getByRole('button', { name: '保存重量', exact: true }).click();
    await saving.ready;
    const previousReads = reads();
    await resume(page);
    saving.release();
    await page.getByText('重量已更新', { exact: true }).waitFor();
    assert.equal(reads(), previousReads + 1); // post-write verification
    assert.equal(writes.length, 1);
    await resume(page);
    await page.getByText('当前余量 700 g', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('整盘总重，单位克', { exact: true }).inputValue(), '900');
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('Widget UI checks passed: weight editing, retry, expiry, same-spool resume, stale loads and resume during save.');
} finally {
  await browser.close();
}
