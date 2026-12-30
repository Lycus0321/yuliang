import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 820 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const root = resolve(process.env.PRINT_WEB_DIR || 'dist/web');
  await page.route('http://localhost:8081/**', route => {
    const path = new URL(route.request().url()).pathname;
    const file = resolve(root, path === '/' ? 'index.html' : decodeURIComponent(path.slice(1)));
    return file.startsWith(root + sep) ? route.fulfill({ path: file }) : route.abort();
  });
  const owner = { region: 'china', email: 'sync@example.com', token: 'test' };
  let cloud = null;
  let revision = 0;
  const uploads = [];
  await page.route('**/api/catalog', route => route.fulfill({ json: { catalog: [], presets: [] } }));
  await page.route('**/api/spools', route => route.fulfill({ json: { spools: [] } }));
  await page.route('**/api/preferences/cloud', async route => {
    if (route.request().method() === 'PUT') {
      const { preferences } = route.request().postDataJSON();
      uploads.push(preferences);
      cloud = preferences;
      revision++;
      return route.fulfill({
        json: { revision, updatedAt: 1700000000000 + revision, preferences: cloud, ...owner },
      });
    }
    return route.fulfill({
      json: { revision, updatedAt: cloud ? 1700000000000 + revision : null, preferences: cloud, ...owner },
    });
  });
  await page.addInitScript(({ owner: session, preferences }) => {
    localStorage.setItem('bambu-session-v1', JSON.stringify(session));
    localStorage.setItem('yuliang-preferences-v1', JSON.stringify(preferences));
  }, {
    owner,
    preferences: { forceRfidEdit: true, customBrands: ['本地品牌'] },
  });
  await page.goto('http://localhost:8081/?view=settings');
  await page.getByText('数据管理', { exact: true }).click();
  await page.getByLabel('上传到云端', { exact: true }).waitFor();
  await page.getByLabel('从云端拉取', { exact: true }).waitFor();

  page.once('dialog', dialog => dialog.accept());
  await page.getByLabel('上传到云端', { exact: true }).click();
  await page.getByText('偏好已上传到云端', { exact: true }).waitFor();
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].forceRfidEdit, false);
  assert.deepEqual(uploads[0].customBrands, ['本地品牌']);
  assert.equal(JSON.stringify(uploads[0]).includes('sync@example.com'), false);

  cloud = {
    ...uploads[0],
    customBrands: ['云端品牌'],
    customColors: [{ name: '云端颜色', hex: '#123456' }],
    forceRfidEdit: false,
  };
  revision++;
  page.once('dialog', dialog => dialog.accept());
  await page.getByLabel('从云端拉取', { exact: true }).click();
  await page.getByText('已从云端拉取偏好', { exact: true }).waitFor();
  const pulled = await page.evaluate(() => JSON.parse(localStorage.getItem('yuliang-preferences-v1')));
  assert.deepEqual(pulled.customBrands, ['云端品牌']);
  assert.equal(pulled.forceRfidEdit, true);
  assert.deepEqual(pulled.customColors, [{ name: '云端颜色', hex: '#123456' }]);

  cloud = null;
  revision = 0;
  page.once('dialog', dialog => dialog.accept());
  await page.getByLabel('从云端拉取', { exact: true }).click();
  await page.getByText('云端暂无偏好配置', { exact: true }).waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const dimensions = await page.evaluate(() => ({
    width: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  assert.equal(dimensions.scrollWidth, dimensions.width);
  assert.equal(await page.getByLabel('上传到云端', { exact: true }).isVisible(), true);
  assert.equal(await page.getByLabel('从云端拉取', { exact: true }).isVisible(), true);
  await page.getByRole('button', { name: '打印记录', exact: true }).click();
  await page.getByText(/Web 与 App 共用当前账号的记账记录/).waitFor();
  assert.equal(await page.getByText(/App 单独保存|仅保存在本机/).count(), 0);
  assert.deepEqual(errors, []);
  console.log('CLOUD_PREFERENCES: PASS');
} finally {
  await browser.close();
}
