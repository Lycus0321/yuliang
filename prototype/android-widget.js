const initialSpools = [
  { id: 101, device: 'x1', slot: 0, name: '曜石黑', vendor: 'Bambu Lab', material: 'PLA Basic', color: '#292f2a', weight: 812, reserve: 1 },
  { id: 102, device: 'x1', slot: 2, name: '樱花粉', vendor: 'Bambu Lab', material: 'PLA Matte', color: '#e0a4b0', weight: 126, reserve: 0 },
  { id: 105, device: 'p1', slot: 1, name: '深灰', vendor: 'Bambu Lab', material: 'PETG-CF', color: '#626b65', weight: 242, reserve: 1 },
];
const deviceNames = { x1: 'X1 Carbon', p1: 'P1S' };
const byId = (id) => document.getElementById(id);
let spools = structuredClone(initialSpools);
let selectedId = 101;
let state = 'normal';
let saving = false;
let refreshTimer;
let saveTimer;
let toastTimer;
let operationVersion = 0;
let activeInput = byId('weight');

function selectedSpool() {
  return spools.find((spool) => spool.id === selectedId);
}

function renderWidget() {
  const container = byId('slots');
  const device = byId('device').value;
  const visibleSpools = spools.filter((spool) => spool.device === device);
  const unavailable = state === 'empty' || state === 'expired';
  container.hidden = unavailable;
  container.replaceChildren();
  byId('loaded-count').textContent = state === 'empty' ? '0 盘已装载' : state === 'expired' ? '' : visibleSpools.length + ' 盘已装载';

  for (let slot = 0; slot < 4; slot += 1) {
    const spool = visibleSpools.find((item) => item.slot === slot);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'slot' + (spool ? spool.weight <= 250 ? ' low' : '' : ' empty');
    button.disabled = !spool || saving;
    if (spool) {
      button.style.setProperty('--spool', spool.color);
      // The number is on the actual filament color; keep it legible for both
      // very light and very dark materials without changing their colors.
      const rgb = spool.color.match(/[0-9a-f]{2}/gi).map((channel) => parseInt(channel, 16));
      const luminance = rgb.reduce((sum, channel, index) => {
        const value = channel / 255;
        return sum + (value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][index];
      }, 0);
      button.style.setProperty('--on-spool', luminance > .179 ? '#17231c' : '#f8faf4');
      button.style.setProperty('--low-on-spool', luminance > .179 ? '#9f4f2d' : '#f0b27b');
      button.setAttribute('aria-label', (slot + 1) + ' 号位，' + spool.name + '，剩余 ' + spool.weight + ' 克');
      button.setAttribute('aria-pressed', String(spool.id === selectedId));
      button.innerHTML = '<span class="slot-color"><span class="slot-number">' + (slot + 1) + '<i class="ph ph-arrow-up-right" aria-hidden="true"></i></span><span class="slot-level">' + Math.round(Math.min(100, spool.weight / 10)) + '%</span></span><span class="slot-details"><span class="slot-weight" data-digits="' + String(spool.weight).length + '">' + spool.weight + '<small>g</small></span><span class="slot-name">' + spool.name + '</span><span class="slot-material">' + spool.material + '</span></span>';
      button.addEventListener('click', () => openEditor(spool.id));
    } else {
      button.setAttribute('aria-label', (slot + 1) + ' 号位，未装载');
      button.innerHTML = '<span class="slot-color"><span class="slot-number">' + (slot + 1) + '</span><i class="ph ph-plus" aria-hidden="true"></i></span><span class="slot-details"><span class="slot-weight">—</span><span class="slot-name">未装载</span><span class="slot-material">空槽位</span></span>';
    }
    container.append(button);
  }

  const message = byId('widget-message');
  message.hidden = !unavailable;
  message.replaceChildren();
  if (state === 'empty') {
    message.innerHTML = '<i class="ph ph-cube" aria-hidden="true"></i><strong>AMS 中暂无耗材</strong><p>装载耗材后，点右上角刷新</p>';
  }
  if (state === 'expired') {
    message.innerHTML = '<i class="ph ph-lock-key" aria-hidden="true"></i><strong>登录已过期</strong><button type="button">重新登录余量</button>';
    message.querySelector('button').addEventListener('click', recover);
  }
  byId('sync-status').innerHTML = state === 'offline'
    ? '<span class="status-dot" style="background:#c48d54"></span>离线 · 显示上次数据'
    : state === 'expired' ? '请登录后同步' : '<span class="status-dot"></span>刚刚更新';
  byId('refresh').disabled = saving || state === 'expired';
}

function setMobilePreview(preview) {
  document.querySelector('.previews').dataset.mobilePreview = preview;
  document.querySelectorAll('[data-preview]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.preview === preview));
  });
}

function showEditor(show) {
  byId('editor-content').hidden = !show;
  byId('save-area').hidden = !show;
  byId('keypad').hidden = !show;
  byId('success-panel').hidden = true;
  byId('editor-placeholder').hidden = show;
}

function openEditor(id) {
  if (saving) return;
  selectedId = id;
  const spool = selectedSpool();
  byId('editor-location').textContent = deviceNames[spool.device] + ' · AMS 1 · ' + (spool.slot + 1) + ' 号位';
  byId('editor-name').textContent = spool.name;
  byId('editor-material').textContent = spool.vendor + ' · ' + spool.material;
  byId('editor-spool').style.setProperty('--spool', spool.color);
  byId('editor-spool').innerHTML = '<span class="spool-disc"></span>';
  byId('reserve').value = spool.reserve;
  byId('weight').value = spool.weight > 60 ? 60 : '';
  byId('weight-help').textContent = '当前余量 ' + spool.weight + ' g';
  activeInput = byId('weight');
  showEditor(true);
  updateResult();
  renderWidget();
  setMobilePreview('editor');
  byId('weight').focus({ preventScroll: true });
  byId('weight').select();
}

function readWeight() {
  const value = byId('weight').value.trim();
  if (!value) return { error: '请输入本次打印消耗' };
  if (!/^[0-9]+$/.test(value) || Number(value) <= 0) return { error: '本次消耗请输入正整数克重' };
  const consumed = Number(value);
  if (consumed > 10000) return { error: '本次消耗不能超过 10000 g' };
  const reserveText = byId('reserve').value.trim() || '0';
  if (!/^[0-9]+$/.test(reserveText)) return { error: '本盘预留请输入非负整数克重' };
  const reserve = Number(reserveText);
  if (reserve > 10000) return { error: '本盘预留不能超过 10000 g' };
  const current = selectedSpool().weight;
  if (consumed + reserve > current) return { error: '本次消耗与预留合计超过了当前余量' };
  return { net: current - consumed - reserve, consumed, reserve };
}

function updateResult() {
  const result = readWeight();
  byId('weight-error').hidden = !result.error;
  byId('weight-error').textContent = result.error || '';
  byId('result-value').textContent = result.error ? '—' : result.net;
  byId('preview-net').textContent = result.error ? '—' : result.net;
  byId('save').disabled = Boolean(result.error) || saving;
  byId('save-help').textContent = state === 'offline' ? '当前网络断开，连接后可保存到拓竹云端' : '保存到拓竹云端，同时更新桌面小组件';
}

function toast(message) {
  clearTimeout(toastTimer);
  byId('home-toast').textContent = message;
  byId('home-toast').hidden = false;
  toastTimer = setTimeout(() => { byId('home-toast').hidden = true; }, 2500);
}

function setSaving(value) {
  saving = value;
  for (const input of document.querySelectorAll('#editor-content input, #editor-content select, [data-key], #device, #preview-state, #back')) input.disabled = value;
  byId('keypad').setAttribute('aria-disabled', String(value));
  byId('save').setAttribute('aria-busy', String(value));
  byId('save').innerHTML = value ? '<i class="ph ph-circle-notch" aria-hidden="true"></i><span>正在保存…</span>' : '<i class="ph ph-check" aria-hidden="true"></i><span>保存本次消耗</span>';
  byId('save').classList.toggle('spinning', value);
  updateResult();
  renderWidget();
}

function save() {
  const result = readWeight();
  if (saving || result.error) return;
  if (state === 'offline') {
    byId('weight-error').textContent = '保存失败，网络未连接。输入已保留，连接后重试。';
    byId('weight-error').hidden = false;
    byId('save').innerHTML = '<i class="ph ph-arrow-clockwise" aria-hidden="true"></i><span>重试保存</span>';
    return;
  }
  const spool = selectedSpool();
  const version = ++operationVersion;
  setSaving(true);
  saveTimer = setTimeout(() => {
    if (version !== operationVersion) return;
    spool.weight = result.net;
    spool.reserve = result.reserve;
    setSaving(false);
    byId('editor-content').hidden = true;
    byId('save-area').hidden = true;
    byId('keypad').hidden = true;
    byId('success-panel').hidden = false;
    byId('success-name').textContent = spool.name + ' · ' + (spool.slot + 1) + ' 号位';
    byId('success-weight').textContent = spool.weight;
    byId('done').focus({ preventScroll: true });
    toast(spool.name + '已更新为 ' + spool.weight + ' g');
  }, 750);
}

function applyState() {
  operationVersion += 1;
  clearTimeout(saveTimer);
  setSaving(false);
  if (state === 'empty' || state === 'expired') {
    showEditor(false);
    byId('placeholder-title').textContent = state === 'expired' ? '登录已过期' : '暂无已装载耗材';
    byId('placeholder-text').textContent = state === 'expired' ? '重新登录后，即可查看和修改云端料盘。' : '装载耗材并刷新后，点击对应槽位修改重量。';
    byId('recover').hidden = state !== 'expired';
  } else {
    openEditor(spools.find((item) => item.device === byId('device').value).id);
  }
  renderWidget();
  setMobilePreview('home');
}

function recover() {
  state = 'normal';
  byId('preview-state').value = state;
  applyState();
  toast('演示登录完成');
}

document.querySelectorAll('[data-size]').forEach((button) => button.addEventListener('click', () => {
  byId('widget').className = 'widget ' + button.dataset.size;
  document.querySelectorAll('[data-size]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
}));
document.querySelectorAll('[data-theme]').forEach((button) => button.addEventListener('click', () => {
  document.querySelectorAll('.phone').forEach((phone) => phone.classList.toggle('dark', button.dataset.theme === 'dark'));
  document.querySelectorAll('[data-theme]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
}));
document.querySelectorAll('[data-preview]').forEach((button) => button.addEventListener('click', () => setMobilePreview(button.dataset.preview)));
byId('weight').addEventListener('input', updateResult);
byId('weight').addEventListener('focus', () => { activeInput = byId('weight'); byId('keypad').hidden = false; });
byId('reserve').addEventListener('input', updateResult);
byId('reserve').addEventListener('focus', () => { activeInput = byId('reserve'); byId('keypad').hidden = false; });
document.querySelectorAll('[data-key]').forEach((button) => {
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => {
    if (saving) return;
    const input = activeInput;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    let caret = start;
    if (button.dataset.key === 'clear') { input.value = ''; caret = 0; }
    else if (button.dataset.key === 'backspace') {
      const from = start === end ? Math.max(0, start - 1) : start;
      input.value = input.value.slice(0, from) + input.value.slice(end);
      caret = from;
    } else {
      input.value = input.value.slice(0, start) + button.dataset.key + input.value.slice(end);
      caret = start + 1;
    }
    input.focus({ preventScroll: true });
    input.setSelectionRange(caret, caret);
    updateResult();
  });
});
byId('hide-keypad').addEventListener('click', () => { byId('keypad').hidden = true; activeInput.blur(); });
byId('weight').addEventListener('keydown', (event) => { if (event.key === 'Enter') save(); });
byId('save').addEventListener('click', save);
byId('edit-again').addEventListener('click', () => openEditor(selectedId));
function returnHome() {
  if (saving) return;
  setMobilePreview('home');
  toast(byId('success-panel').hidden ? '已返回桌面' : '桌面小组件已更新');
}
byId('done').addEventListener('click', returnHome);
byId('back').addEventListener('click', returnHome);
byId('recover').addEventListener('click', recover);
byId('device').addEventListener('change', () => {
  if (state === 'normal' || state === 'offline') {
    openEditor(spools.find((spool) => spool.device === byId('device').value).id);
    setMobilePreview('home');
  } else renderWidget();
});
byId('preview-state').addEventListener('change', () => {
  const previous = state;
  state = byId('preview-state').value;
  if (['normal', 'offline'].includes(previous) && ['normal', 'offline'].includes(state)) {
    updateResult();
    renderWidget();
    return;
  }
  applyState();
});
byId('refresh').addEventListener('click', () => {
  if (saving || state === 'expired') return;
  clearTimeout(refreshTimer);
  byId('refresh').classList.add('spinning');
  byId('refresh').disabled = true;
  refreshTimer = setTimeout(() => {
    byId('refresh').classList.remove('spinning');
    renderWidget();
    toast(state === 'offline' ? '网络未连接，保留上次数据' : state === 'empty' ? '刷新完成，暂无已装载耗材' : '耗材数据已刷新');
  }, 650);
});
byId('reset').addEventListener('click', () => {
  clearTimeout(refreshTimer);
  clearTimeout(toastTimer);
  byId('refresh').classList.remove('spinning');
  byId('home-toast').hidden = true;
  spools = structuredClone(initialSpools);
  state = 'normal';
  selectedId = 101;
  byId('device').value = 'x1';
  byId('preview-state').value = 'normal';
  applyState();
});
openEditor(101);
byId('weight').blur();
setMobilePreview('home');
