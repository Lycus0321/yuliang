import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { screenshotPath } from './screenshot-path.mjs';

const appUrl = process.env.APP_URL || 'http://localhost:8081';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const pageErrors = [];

async function open(viewport, { demo = true, authenticated = false } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  if (authenticated) {
    await context.addInitScript(() => localStorage.setItem('bambu-session-v1', JSON.stringify({
      region: 'china', email: 'review@example.com', demo: false,
    })));
  }
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.message));
  if (demo) {
    await page.goto(appUrl);
    await page.getByText('先看看演示耗材库').click();
    await page.getByLabel('编辑', { exact: true }).first().waitFor();
  }
  return { context, page };
}

async function inViewport(locator, viewport) {
  const box = await locator.boundingBox();
  assert(box, 'Control must have bounds');
  assert(box.x >= 0 && box.y >= 0, `Control starts outside viewport: ${JSON.stringify(box)}`);
  assert(box.x + box.width <= viewport.width && box.y + box.height <= viewport.height,
    `Control ends outside viewport: ${JSON.stringify(box)}`);
  return box;
}

try {
  // Short desktop windows and phone landscape must retain the fixed editor actions.
  for (const viewport of [
    { width: 1440, height: 600 },
    { width: 320, height: 640 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    const { context, page } = await open(viewport);
    await page.getByLabel('编辑', { exact: true }).first().click();
    await inViewport(page.getByRole('button', { name: '关闭', exact: true }), viewport);
    await inViewport(page.getByRole('button', { name: '保存信息', exact: true }), viewport);
    await page.getByRole('button', { name: '重量', exact: true }).click();
    await inViewport(page.getByRole('button', { name: '保存重量', exact: true }), viewport);
    await page.waitForTimeout(650);
    await page.screenshot({ path: screenshotPath('ui-fixed', `${viewport.width}x${viewport.height}-weight.png`) });
    await context.close();
  }

  {
    const { context, page } = await open({ width: 320, height: 640 });
    await page.getByLabel('耗材目录', { exact: true }).click();
    const metrics = ['品牌', '型号', '自定义颜色', '型号默认皮重'];
    const boxes = await Promise.all(metrics.map((name) =>
      page.getByText(name, { exact: true }).first().locator('..').locator('..').boundingBox()));
    assert(boxes.every(Boolean));
    assert.equal(boxes[0].y, boxes[1].y, 'First two metrics share a row');
    assert.equal(boxes[2].y, boxes[3].y, 'Last two metrics share a row');
    assert(boxes[2].y > boxes[0].y);
    const addBox = await inViewport(page.getByLabel('新增品牌', { exact: true }), { width: 320, height: 640 });
    const navBox = await page.getByLabel('偏好设置', { exact: true }).boundingBox();
    assert(addBox.y + addBox.height < navBox.y, 'Catalog entry point must be above bottom navigation');
    await page.screenshot({ path: screenshotPath('ui-fixed', '320-catalog.png') });

    await page.getByLabel('偏好设置', { exact: true }).click();
    await page.getByLabel('耗材与皮重', { exact: true }).first().click();
    await page.getByText('管理预设', { exact: true }).first().click();
    await page.getByLabel('新增空盘皮重', { exact: true }).click();
    await page.getByLabel('名称', { exact: true }).fill('测试自定义空盘');
    await page.getByLabel('克重', { exact: true }).fill('210');
    await page.getByText('添加', { exact: true }).click();
    const name = page.getByRole('dialog').getByText('测试自定义空盘', { exact: true });
    const nameBox = await name.boundingBox();
    assert(nameBox && nameBox.width > 90 && nameBox.height < 30, 'Preset name must fit on one line');
    const editBox = await inViewport(page.getByLabel('编辑测试自定义空盘', { exact: true }), { width: 320, height: 640 });
    assert(editBox.y > nameBox.y + nameBox.height, 'Actions must sit below the preset name');
    await inViewport(page.getByLabel('删除测试自定义空盘', { exact: true }), { width: 320, height: 640 });
    await page.getByLabel('将测试自定义空盘设为默认', { exact: true }).click();
    await page.getByLabel('编辑测试自定义空盘', { exact: true }).click();
    assert.equal(await page.getByLabel('克重', { exact: true }).inputValue(), '210');
    await page.getByText('返回列表', { exact: true }).click();
    await page.waitForTimeout(650);
    await page.screenshot({ path: screenshotPath('ui-fixed', '320-presets.png') });
    await context.close();
  }

  {
    const { context, page } = await open({ width: 1440, height: 900 });
    await page.getByLabel('编辑', { exact: true }).first().click();
    await page.getByLabel('耗材名称', { exact: true }).focus();
    await page.keyboard.press('Tab');
    const brand = page.getByRole('button', { name: /^品牌：/ });
    assert(await brand.evaluate((element) => element === document.activeElement));
    assert.equal(await brand.getAttribute('aria-expanded'), 'false');
    await page.keyboard.press('Enter');
    assert.equal(await brand.getAttribute('aria-expanded'), 'true');
    const selected = page.getByRole('button', { name: 'Bambu Lab', exact: true });
    assert.equal(await selected.getAttribute('aria-selected'), 'true');
    await selected.click();
    const color = page.getByRole('button', { name: /^颜色：/ });
    await color.click();
    const option = page.getByRole('dialog').getByRole('button', { name: /，#[0-9A-F]{6}$/ }).first();
    assert.notEqual(await option.getAttribute('aria-selected'), null);
    await context.close();
  }

  // Both email-code and two-factor challenges belong to the region that issued them.
  for (const kind of ['code-required', 'tfa-required']) {
    const { context, page } = await open({ width: 390, height: 844 }, { demo: false });
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const requests = [];
    await page.route('**/api/auth/**', async (route) => {
      const payload = route.request().postDataJSON();
      requests.push({ url: route.request().url(), payload });
      if (route.request().url().endsWith('/login')) {
        if (requests.length === 1) await gate;
        return route.fulfill({ json: { kind, tfaKey: `${payload.region}-key`, message: '测试验证码已发送' } });
      }
      return route.fulfill({ status: 400, json: { error: '测试验证码无效' } });
    });
    await page.goto(appUrl);
    await page.getByLabel('Bambu 账号', { exact: true }).fill('review@example.com');
    await page.getByLabel('Bambu 密码', { exact: true }).fill('dummy-test-password');
    await page.getByText('登录并读取', { exact: true }).click();
    assert(await page.getByLabel('国际区', { exact: true }).isDisabled());
    assert.equal(await page.getByLabel('Bambu 账号', { exact: true }).isEditable(), false);
    release();
    await page.getByLabel('登录验证码', { exact: true }).fill('123456');
    await page.getByLabel('国际区', { exact: true }).click();
    await page.getByLabel('Bambu 密码', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('登录验证码', { exact: true }).count(), 0);
    assert.equal(await page.getByText('测试验证码已发送', { exact: true }).count(), 0);
    await page.getByText('登录并读取', { exact: true }).click();
    await page.getByLabel('登录验证码', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('登录验证码', { exact: true }).inputValue(), '');
    await page.getByLabel('登录验证码', { exact: true }).fill('654321');
    await page.getByText('验证并连接', { exact: true }).click();
    await page.getByText('测试验证码无效', { exact: true }).waitFor();
    assert.equal(requests.length, 3);
    assert.equal(requests[0].payload.region, 'china');
    assert.equal(requests[1].payload.region, 'global');
    assert.equal(requests[2].payload.region, 'global');
    if (kind === 'tfa-required') assert.equal(requests[2].payload.tfaKey, 'global-key');
    await page.getByLabel('返回账号登录', { exact: true }).click();
    assert.equal(await page.getByText('测试验证码无效', { exact: true }).count(), 0);
    await context.close();
  }

  {
    const { context, page } = await open({ width: 1440, height: 900 }, { demo: false, authenticated: true });
    const spool = { id: 101, displayName: '测试料盘', filamentType: 'PLA', netWeight: 800, createType: 'manual' };
    let requests = 0;
    let release;
    let fail = false;
    let pending = null;
    await page.route('**/api/catalog', (route) => route.fulfill({ json: { catalog: [], presets: [] } }));
    await page.route('**/api/spools', async (route) => {
      requests += 1;
      if (pending) await pending;
      return route.fulfill(fail
        ? { status: 503, json: { error: '模拟云端暂不可用' } }
        : { json: { spools: [spool] } });
    });
    await page.goto(appUrl);
    await page.getByText(/^已同步 \d/).first().waitFor();
    const sync = page.getByRole('button', { name: '同步云端', exact: true });
    pending = new Promise((resolve) => { release = resolve; });
    fail = true;
    await sync.click();
    assert(await sync.isDisabled());
    assert.equal(await sync.getAttribute('aria-busy'), 'true');
    assert(await page.getByLabel('刷新耗材库', { exact: true }).isDisabled());
    await sync.evaluate((element) => { element.click(); element.click(); });
    await page.waitForTimeout(100);
    assert.equal(requests, 2, 'Busy controls must not issue extra refreshes');
    release();
    await page.getByText('模拟云端暂不可用', { exact: true }).waitFor();
    assert.equal(await page.getByText('同步失败', { exact: true }).count(), 2);
    assert.equal(await page.getByText('云端已连接', { exact: true }).count(), 0);
    await page.screenshot({ path: screenshotPath('ui-fixed', 'sync-failure.png') });
    await page.getByLabel('偏好设置', { exact: true }).click();
    await page.getByText('中国大陆区 · 同步失败', { exact: true }).waitFor();
    await page.getByLabel('耗材库', { exact: true }).click();
    fail = false;
    pending = null;
    await sync.click();
    await page.getByText(/^已同步 \d/).first().waitFor();
    assert(await sync.isEnabled());
    assert.equal(requests, 3);
    await context.close();
  }

  assert.deepEqual(pageErrors, []);
  console.log('UI_EXPERIENCE: PASS');
} finally {
  await browser.close();
}
