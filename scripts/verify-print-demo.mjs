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
  const hideFailed = page.getByRole('switch', { name: '隐藏失败或取消' });
  assert.equal(await hideFailed.isChecked(), false);
  await hideFailed.click();
  await exact('相机支架').waitFor({ state: 'hidden' });
  await exact('双色桌面收纳盒').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('yuliang-print-hide-failed-v1')), '1');
  await page.reload();
  await click('获取打印记录');
  await exact('双色桌面收纳盒').waitFor();
  assert.equal(await hideFailed.isChecked(), true);
  assert.equal(await exact('相机支架').count(), 0);
  await hideFailed.click();
  await exact('相机支架').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('yuliang-print-hide-failed-v1')), '0');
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
  // Exercise the real Web editor with a changed cloud task and a pre-existing journal.
  const owner = { region: 'china', email: 'review@example.com' };
  const oldSignature = JSON.stringify([['旧材料', '#101010', 20], ['旧副料', null, null]]);
  const task = { id: '123', name: '核对测试', status: '已完成', printer: 'P1S',
    materials: [{ name: '新材料', estimate: 30 }] };
  let log = {
    revision: 4, signature: oldSignature,
    entries: { 0: { kind: 'saved', grams: 20, spoolId: 101, after: 0 }, 1: { kind: 'ignore' } },
  };
  const stock = { id: 101, displayName: '原料盘', filamentType: 'PLA', netWeight: 0, totalNetWeight: 1000 };
  const updates = [];
  const requests = [];
  await page.addInitScript(account => {
    localStorage.setItem('bambu-session-v1', JSON.stringify({ ...account, demo: false }));
  }, owner);
  await page.route('**/api/catalog', r => r.fulfill({ json: { catalog: [], presets: [] } }));
  await page.route('**/api/spools', r => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { spools: [stock] } });
    stock.netWeight = r.request().postDataJSON().netWeight;
    updates.push(stock.netWeight);
    return r.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/print-tasks?*', r => r.fulfill({ json: { ...owner, tasks: [task], logs: { 123: log } } }));
  await page.route('**/api/print-tasks/log', r => {
    const { revision, signature, index, action } = r.request().postDataJSON();
    requests.push([revision, signature, index, action.kind]);
    if (action.kind === 'begin') log.pending = { ...action.plan, index, since: Date.now() };
    if (action.kind === 'commit' || action.kind === 'reset') delete log.entries[index];
    if (action.kind !== 'begin') delete log.pending;
    log.revision++;
    return r.fulfill({ json: { log } });
  });
  await page.goto(process.env.APP_URL || 'http://localhost:8081');
  await nav('打印记录').click();
  await click('获取打印记录');
  await click('核对测试');
  await exact('1 · 旧材料').waitFor();
  await exact('2 · 旧副料').waitFor();
  assert.equal(await exact('1 · 新材料').count(), 0);
  await click('撤销扣减');
  await exact('1 · 旧材料').waitFor({ state: 'hidden' });
  await click('重置原记录');
  await exact('1 · 新材料').waitFor();
  assert.equal(await first.inputValue(), '30');
  assert.deepEqual(updates, [20]);
  assert.deepEqual(requests, [
    [4, oldSignature, 0, 'begin'], [5, oldSignature, 0, 'commit'], [6, oldSignature, 1, 'reset'],
  ]);
  await click('返回列表');
  log.pending = { index: 1, spoolId: 999, before: 40, grams: 10, since: Date.now() - 120000 };
  await click('重新获取');
  await click('核对测试');
  page.removeAllListeners('dialog');
  page.once('dialog', dialog => dialog.dismiss());
  await click('刷新余量并核对');
  await page.getByRole('button', { name: '刷新余量并核对', disabled: false }).waitFor();
  assert.equal(requests.length, 3);
  page.once('dialog', dialog => dialog.accept());
  await click('刷新余量并核对');
  await exact('1 · 新材料').waitFor();
  assert.deepEqual(requests.at(-1), [7, oldSignature, 1, 'cancel']);
  assert.deepEqual(updates, [20]);
  assert.deepEqual(errors, []);
  console.log('PRINT_DEMO: PASS');
} finally {
  await browser.close();
}
