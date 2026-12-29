import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (process.env.PRINT_WEB_DIR) {
    const root = resolve(process.env.PRINT_WEB_DIR);
    await page.route('http://localhost:8081/**', route => {
      const path = new URL(route.request().url()).pathname;
      const file = resolve(root, path === '/' ? 'index.html' : decodeURIComponent(path.slice(1)));
      return file.startsWith(root + sep) ? route.fulfill({ path: file }) : route.abort();
    });
  }
  await page.route('**/api/**', route => { errors.push('unexpected API request'); return route.abort(); });
  const exact = value => page.getByText(value, { exact: true });
  const click = value => exact(value).first().click();
  const first = page.getByLabel('材料 1 实际用量');
  await page.goto(process.env.APP_URL || 'http://localhost:8081');
  await click('先看看演示耗材库');
  // Web uses the light palette even with a dark system preference.
  const gradient = () => exact('812').first().evaluate(node => {
    const card = node.closest('[role="button"]');
    return [...card.querySelectorAll('div')].map(el => getComputedStyle(el).backgroundImage)
      .find(value => value.includes('linear-gradient'));
  });
  await exact('812').first().waitFor();
  const light = await gradient();
  assert.ok(light);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await gradient(), light);
  await click('812');
  const close = page.getByLabel('关闭', { exact: true });
  await close.waitFor();
  const panel = await close.evaluate(node => {
    while (node && !node.querySelector('[aria-label="耗材名称"]')) node = node.parentElement;
    return node && getComputedStyle(node).backgroundColor;
  });
  assert.equal(panel, 'rgb(255, 255, 255)');
  await close.click();
  const nav = label => page.getByRole('button', { name: label, exact: true });
  await nav('打印记录').click();
  await exact('获取打印记录').waitFor();
  assert.equal(await exact('相机支架').count(), 0);
  await click('获取打印记录');
  await exact('相机支架').waitFor();
  await page.setViewportSize({ width: 1200, height: 850 });
  await nav('打印记录').waitFor();
  assert.equal(await nav('打印记录').getAttribute('aria-selected'), 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(new URL(page.url()).searchParams.get('view'), 'prints');
  assert.equal(await page.getByLabel('搜索耗材').count(), 0);
  await nav('耗材库').click();
  await exact('812').first().waitFor();
  await nav('打印记录').click();
  await click('相机支架');
  assert.equal(await first.inputValue(), '');
  await first.fill('7');
  await nav('耗材库').click();
  await exact('812').first().waitFor();
  await nav('打印记录').click();
  await first.waitFor();
  assert.equal(await first.inputValue(), '7');
  await first.fill('0');
  await click('仅记录');
  await exact('仅记录 0 g，未改库存').waitFor();
  await click('返回列表');
  await click('双色桌面收纳盒');
  assert.equal(await first.inputValue(), '36');
  await click('请选择料盘');
  await exact('已装入 AMS').waitFor();
  const order = [
    '已装入 AMS', '曜石黑 · PLA · #101', 'X1 Carbon · AMS 1 · 1 号位',
    '樱花粉 · PLA · #102', 'X1 Carbon · AMS 1 · 3 号位',
    '深灰 · PETG-CF · #105', 'P1S · AMS 1 · 2 号位',
    'PLA', '哑光白 · PLA+ · #104', 'PETG', '透明橙 · PETG · #103',
  ];
  let top = -Infinity;
  for (const name of order) {
    const current = (await exact(name).boundingBox()).y;
    assert.ok(current > top, name);
    top = current;
  }
  await click('曜石黑 · PLA · #101');
  await exact('余量 812 g → 776 g').waitFor();
  page.once('dialog', dialog => dialog.dismiss());
  await click('确认扣减');
  await exact('余量 812 g → 776 g').waitFor();
  page.on('dialog', dialog => dialog.accept());
  await click('确认扣减');
  await exact('曜石黑 · #101 · 已扣减 36 g').waitFor();
  await click('忽略');
  await click('返回列表');
  await click('重新获取');
  await click('双色桌面收纳盒');
  await click('修正用量');
  await first.fill('20');
  await exact('余量 776 g → 792 g').waitFor();
  await click('确认修正');
  await exact('曜石黑 · #101 · 已扣减 20 g').waitFor();
  await click('撤销扣减');
  await exact('请选择料盘').waitFor();
  await click('返回列表');
  await nav('耗材库').click();
  await exact('812').first().waitFor();
  assert.deepEqual(errors, []);
  console.log('PRINT_DEMO: PASS');
} finally {
  await browser.close();
}
