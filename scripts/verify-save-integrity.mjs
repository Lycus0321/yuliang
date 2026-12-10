import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const appUrl = process.env.APP_URL || 'http://localhost:8081';
const pageErrors = [];
const fixture = {
  id: 101,
  filamentVendor: 'Polymaker',
  filamentType: 'PLA',
  filamentName: 'PolyTerra PLA',
  filamentId: 'polyterra-id',
  displayName: '测试料盘',
  note: '',
  color: '#000000',
  colors: ['#000000', '#FFFFFF'],
  netWeight: 800,
  totalNetWeight: 1000,
  createType: 'manual',
};
const catalog = [
  { vendor: 'Polymaker', material: 'PLA', name: 'PolyTerra PLA', filamentId: 'polyterra-id' },
  { vendor: 'Polymaker', material: 'PETG', name: 'PolyLite PETG', filamentId: 'petg-id' },
];

async function openSpool(overrides = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block',
  });
  await context.addInitScript(() => localStorage.setItem('bambu-session-v1', JSON.stringify({
    region: 'china', email: 'review@example.com', demo: false,
  })));
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.message));
  let spool = { ...fixture, ...overrides };
  const writes = [];
  await page.route('**/api/catalog', (route) => route.fulfill({ json: { catalog, presets: [] } }));
  await page.route('**/api/spools', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { spools: [spool] } });
    const payload = route.request().postDataJSON();
    writes.push(payload);
    spool = { ...spool, ...payload };
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(appUrl);
  await page.getByText('测试料盘', { exact: true }).waitFor();
  return { context, page, writes, readSpool: () => spool };
}

try {
  {
    const { context, page, writes, readSpool } = await openSpool();
    await page.getByText('测试料盘', { exact: true }).click();
    await page.getByLabel('耗材备注', { exact: true }).fill('仅改备注');
    await page.getByText('保存信息', { exact: true }).click();
    await page.getByLabel('耗材名称', { exact: true }).waitFor({ state: 'hidden' });
    for (const field of ['filamentVendor', 'filamentType', 'filamentId', 'color', 'colors']) {
      assert.equal(Object.hasOwn(writes[0], field), false, `Unchanged field submitted: ${field}`);
    }
    assert.equal(readSpool().filamentType, 'PLA');
    assert.deepEqual(readSpool().colors, ['#000000', '#FFFFFF']);
    await page.getByText('测试料盘', { exact: true }).click();
    await page.getByText('类型 · Bambu Studio', { exact: true }).click();
    await page.getByText('PolyLite PETG', { exact: true }).click();
    await page.getByText('保存信息', { exact: true }).click();
    await page.getByLabel('耗材名称', { exact: true }).waitFor({ state: 'hidden' });
    assert.equal(writes[1].filamentType, 'PETG');
    assert.equal(writes[1].filamentId, 'petg-id');
    assert.equal(Object.hasOwn(writes[1], 'colors'), false);
    await context.close();
  }

  {
    const note = `品牌:Polymaker 类型:PolyTerra PLA 色:#000000 | ${'B'.repeat(50)}`;
    const { context, page, writes } = await openSpool({ note });
    for (let save = 0; save < 2; save++) {
      await page.getByText('测试料盘', { exact: true }).click();
      assert.equal(await page.getByLabel('耗材备注', { exact: true }).inputValue(), note);
      await page.getByText('保存信息', { exact: true }).click();
      await page.getByLabel('耗材名称', { exact: true }).waitFor({ state: 'hidden' });
      assert.equal(writes[save].note, note);
    }
    await context.close();
  }

  {
    const { context, page, writes } = await openSpool();
    await page.getByText('测试料盘', { exact: true }).click();
    await page.getByLabel('耗材名称', { exact: true }).fill('保留名称草稿');
    await page.getByLabel('耗材备注', { exact: true }).fill('保留备注草稿');
    await page.getByText('重量', { exact: true }).click();
    await page.getByLabel('整盘总重，单位克', { exact: true }).fill('900');
    await page.getByText('保存重量', { exact: true }).click();
    await page.getByText('重量已保存，请继续保存基本信息。', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('耗材名称', { exact: true }).inputValue(), '保留名称草稿');
    assert.equal(await page.getByLabel('耗材备注', { exact: true }).inputValue(), '保留备注草稿');
    let dialogs = 0;
    page.on('dialog', async (dialog) => { dialogs++; await dialog.dismiss(); });
    await page.getByLabel('关闭', { exact: true }).click();
    assert.equal(dialogs, 1);
    await page.getByText('保存信息', { exact: true }).click();
    await page.getByLabel('耗材名称', { exact: true }).waitFor({ state: 'hidden' });
    assert.equal(writes[0].netWeight, 700);
    assert.equal(writes[1].displayName, '保留名称草稿');
    await context.close();
  }

  {
    const { context, page, writes } = await openSpool();
    await page.getByText('测试料盘', { exact: true }).click();
    await page.getByLabel('耗材名称', { exact: true }).fill('先存信息');
    await page.getByText('重量', { exact: true }).click();
    await page.getByLabel('整盘总重，单位克', { exact: true }).fill('900');
    await page.getByText('基本信息', { exact: true }).click();
    await page.getByText('保存信息', { exact: true }).click();
    await page.getByText('基本信息已保存，请继续保存重量。', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('整盘总重，单位克', { exact: true }).inputValue(), '900');
    await page.getByText('保存重量', { exact: true }).click();
    await page.getByLabel('整盘总重，单位克', { exact: true }).waitFor({ state: 'hidden' });
    assert.equal(writes[0].displayName, '先存信息');
    assert.equal(writes[1].netWeight, 700);
    await context.close();
  }

  // Older refreshes must not undo a completed write, even if they fail with 401.
  for (const status of [200, 401]) {
    const { context, page } = await openSpool();
    let release;
    let signalStarted;
    const gate = new Promise((resolve) => { release = resolve; });
    const started = new Promise((resolve) => { signalStarted = resolve; });
    await page.route('**/api/spools', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      signalStarted();
      await gate;
      return route.fulfill({ status, json: status === 200 ? { spools: [fixture] } : { error: '过期请求' } });
    });
    try {
      await page.getByLabel('刷新耗材库', { exact: true }).click();
      await started;
      await page.getByLabel('称重', { exact: true }).click();
      await page.getByLabel('整盘总重，单位克', { exact: true }).fill('900');
      await page.getByText('保存重量', { exact: true }).click();
      await page.getByLabel('测试料盘，剩余 700 克', { exact: true }).waitFor();
      const responseHandled = page.waitForResponse((response) =>
        response.url().endsWith('/api/spools') && response.request().method() === 'GET');
      release();
      await (await responseHandled).finished();
      // Let response processing and React commit run before asserting stability.
      await page.waitForTimeout(250);
      assert(await page.getByLabel('测试料盘，剩余 700 克', { exact: true }).isVisible());
      assert.equal(await page.getByText('先看看演示耗材库').count(), 0);
    } finally {
      release();
      await context.close();
    }
  }

  assert.deepEqual(pageErrors, []);
  console.log('SAVE_INTEGRITY: PASS');
} finally {
  await browser.close();
}
