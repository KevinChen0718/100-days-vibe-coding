/* =====================================================================
 * app.js — 網頁版主程式（零依賴）
 *   1. 讀使用者的金鑰和條件（條件記在瀏覽器；金鑰只有勾「記住」才存）
 *   2. 打同網域的 /api/prices（轉接站）→ 排行
 *   3. 用 canvas 畫 1080×1350 圖卡，可以下載 PNG
 *   4. 我的航線：固定追蹤幾條航線，看每天出發的最低價和漲跌（存在瀏覽器）
 * ===================================================================== */
import { ORIGINS, CITY, rank, normalizeSettings, upcomingMonths, md, money, stopsText } from './rank.js';
import { drawCard, fmtTime } from './card.js';
import {
  addRoute, summarizeDays, recordCheck, routeTitle, lowestSeen, MAX_ROUTES,
} from './routes.js';

const $ = (id) => document.getElementById(id);
const LS_SETTINGS = 'fareDeals.settings';
const LS_TOKEN = 'fareDeals.token';

let last = null; // { deals, o, fetchedAt, sample }

/* ---------- 設定 ---------- */
function fillMonths() {
  const sel = $('month');
  upcomingMonths(12).forEach((m) => {
    const [y, mm] = m.split('-');
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = `${y} 年 ${Number(mm)} 月`;
    sel.appendChild(opt);
  });
}

function readForm() {
  return {
    origin: $('origin').value, month: $('month').value, maxStops: $('maxStops').value,
    top: $('top').value, minDays: $('minDays').value, maxDays: $('maxDays').value,
  };
}

function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}');
    for (const k of ['origin', 'maxStops', 'top', 'minDays', 'maxDays']) if (s[k] != null) $(k).value = s[k];
    if (s.month && [...$('month').options].some((o) => o.value === s.month)) $('month').value = s.month;
    const t = localStorage.getItem(LS_TOKEN);
    if (t) { $('token').value = t; $('remember').checked = true; }
  } catch (e) { /* 瀏覽器不給存就算了 */ }
}

function save(token) {
  try {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(readForm()));
    if ($('remember').checked && token) localStorage.setItem(LS_TOKEN, token);
    else localStorage.removeItem(LS_TOKEN);
  } catch (e) { /* 忽略 */ }
}

function say(text, isErr = false) {
  $('msg').textContent = text;
  $('msg').className = 'msg' + (isErr ? ' err' : '');
}

/* ---------- 查詢 ---------- */
async function query(sample) {
  let o;
  try { o = normalizeSettings(readForm()); } catch (e) { say(e.message, true); return; }
  const token = $('token').value.trim();
  if (!sample && !token) { say('先貼上你的 Travelpayouts 金鑰，或按「先用範例資料看看」。', true); $('token').focus(); return; }

  $('go').disabled = $('demo').disabled = true;
  say(sample ? '用範例資料排版中…' : '查詢中，大概要幾秒鐘…');
  try {
    let rows, fetchedAt;
    if (sample) {
      const res = await fetch('sample.json');
      rows = (await res.json()).data;
      fetchedAt = new Date().toISOString();
    } else {
      save(token);
      const p = new URLSearchParams({ origin: o.origin, month: o.month, direct: o.maxStops === 0 ? 'true' : 'false' });
      let res;
      try {
        res = await fetch(`/api/prices?${p}`, { headers: { 'X-TP-Token': token }, cache: 'no-store' });
      } catch (e) {
        throw new Error('連不上轉接站。如果你是直接雙擊打開 index.html，要改用網址打開（見說明）。');
      }
      let body = null;
      try { body = await res.json(); } catch (e) { /* 非 JSON */ }
      if (!res.ok || !body || !body.success) throw new Error((body && body.error) || `查詢失敗（${res.status}）`);
      rows = body.data;
      fetchedAt = body.fetchedAt;
    }
    const deals = rank(rows, o, Date.now());
    if (!deals.length) {
      say(`這個條件找不到票（原始 ${rows.length} 筆）。可以放寬轉機次數、天數，或換個月份。`, true);
      $('result').classList.add('hidden');
      return;
    }
    last = { deals, o, fetchedAt, sample };
    renderList(last);
    drawCard($('card'), last);
    $('result').classList.remove('hidden');
    say(sample ? '這是範例資料，價格是編的，圖卡上有「範例資料」浮水印。' : `找到 ${deals.length} 個地方。`);
    $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    say(e.message, true);
  } finally {
    $('go').disabled = $('demo').disabled = false;
  }
}

/* ---------- 列表 ---------- */
function renderList({ deals, o, fetchedAt, sample }) {
  const [y, m] = o.month.split('-').map(Number);
  $('result-title').textContent = `${ORIGINS[o.origin] || o.origin}出發・${y} 年 ${m} 月來回最便宜${sample ? '（範例資料）' : ''}`;
  const list = $('list');
  list.replaceChildren();
  deals.forEach((d, i) => {
    const li = document.createElement('li');
    const span = (cls, text) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s; };
    li.append(
      span('rk', String(i + 1)),
      span('city', `${d.flag} ${d.city}`),
      span('price', `NT$${money(d.price)}`),
      span('meta', `${md(d.departAt)}–${md(d.returnAt)}・${d.airlineName}・${stopsText(d.stops)}`),
    );
    list.appendChild(li);
  });
  $('result-note').textContent = `經濟艙、每人來回含稅。資料抓取時間：${fmtTime(fetchedAt)}。不是即時報價，訂票前請再確認。`;
}


function download() {
  if (!last) return;
  const name = `fare-deals-${last.o.origin}-${last.o.month}${last.sample ? '-sample' : ''}.png`;
  $('card').toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

/* ---------- 共用：打轉接站 ---------- */
async function apiGet(path, params, token) {
  let res;
  try {
    res = await fetch(`${path}?${new URLSearchParams(params)}`, { headers: { 'X-TP-Token': token }, cache: 'no-store' });
  } catch (e) {
    throw new Error('連不上轉接站。如果你是直接雙擊打開 index.html，要改用網址打開（見說明）。');
  }
  let body = null;
  try { body = await res.json(); } catch (e) { /* 非 JSON */ }
  if (!res.ok || !body || !body.success) throw new Error((body && body.error) || `查詢失敗（${res.status}）`);
  return body;
}

/* ---------- 分頁 ---------- */
function showTab(id) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === id));
  $('tab-rank').classList.toggle('hidden', id !== 'tab-rank');
  $('tab-routes').classList.toggle('hidden', id !== 'tab-routes');
  try { localStorage.setItem('fareDeals.tab', id); } catch (e) { /* 忽略 */ }
}

/* ---------- 我的航線 ---------- */
const LS_ROUTES = 'fareDeals.routes';
let routes = [];

function loadRoutes() {
  try { routes = JSON.parse(localStorage.getItem(LS_ROUTES) || '[]'); } catch (e) { routes = []; }
  if (!Array.isArray(routes)) routes = [];
}
function saveRoutes() {
  try { localStorage.setItem(LS_ROUTES, JSON.stringify(routes)); } catch (e) { /* 忽略 */ }
}
function rsay(text, isErr = false) {
  $('r-msg').textContent = text;
  $('r-msg').className = 'msg' + (isErr ? ' err' : '');
}

function fillRouteForm() {
  const dest = $('r-dest');
  Object.entries(CITY)
    .filter(([code]) => !ORIGINS[code])
    .sort((a, b) => a[1][0].localeCompare(b[1][0], 'zh-Hant'))
    .forEach(([code, [name, flag]]) => {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = `${flag} ${name}（${code}）`;
      dest.appendChild(opt);
    });
  dest.value = 'TYO';
  $('month').querySelectorAll('option').forEach((o) => $('r-month').appendChild(o.cloneNode(true)));
}

async function checkRoute(route, token) {
  const body = await apiGet('/api/calendar', {
    origin: route.origin, destination: route.destination, month: route.month,
    direct: route.direct ? 'true' : 'false', minDays: route.minDays, maxDays: route.maxDays,
  }, token);
  return recordCheck(route, summarizeDays(body.data, route, Date.now()), body.fetchedAt);
}

async function refreshRoutes(onlyId) {
  const token = $('token').value.trim();
  if (!token) { rsay('先在上面貼上你的 Travelpayouts 金鑰。', true); $('token').focus(); return; }
  save(token);
  const targets = routes.filter((r) => !onlyId || r.id === onlyId);
  if (!targets.length) { rsay('還沒有追蹤的航線，先加一條。'); return; }
  $('r-add').disabled = $('r-refresh').disabled = true;
  let ok = 0, fail = 0, lastErr = '';
  for (const [i, r] of targets.entries()) {
    rsay(`查價中（${i + 1}/${targets.length}）：${routeTitle(r)}…`);
    try {
      const updated = await checkRoute(r, token);
      routes = routes.map((x) => (x.id === r.id ? updated : x));
      ok++;
    } catch (e) { fail++; lastErr = e.message; }
    saveRoutes();
    renderRoutes();
  }
  $('r-add').disabled = $('r-refresh').disabled = false;
  rsay(fail ? `查好 ${ok} 條，${fail} 條失敗：${lastErr}` : `查好了，共 ${ok} 條。`, fail > 0);
}

async function onAddRoute() {
  try {
    routes = addRoute(routes, {
      origin: $('r-origin').value, destination: $('r-dest').value, month: $('r-month').value,
      minDays: $('r-minDays').value, maxDays: $('r-maxDays').value,
      direct: $('r-direct').checked, target: $('r-target').value,
    });
  } catch (e) { rsay(e.message, true); return; }
  saveRoutes();
  renderRoutes();
  await refreshRoutes(routes[routes.length - 1].id);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function calendar(route) {
  const wrap = el('div', 'cal');
  ['日', '一', '二', '三', '四', '五', '六'].forEach((d) => wrap.appendChild(el('div', 'dow', d)));
  const [y, m] = route.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const nDays = new Date(y, m, 0).getDate();
  const byDay = new Map((route.days || []).map((d) => [d.day, d]));
  const best = route.best ? route.best.price : null;
  for (let i = 0; i < first; i++) wrap.appendChild(el('div'));
  for (let d = 1; d <= nDays; d++) {
    const key = `${route.month}-${String(d).padStart(2, '0')}`;
    const info = byDay.get(key);
    const cell = el('div', 'd');
    cell.appendChild(el('b', null, String(d)));
    if (info) {
      cell.classList.add('has');
      if (best != null && info.price === best) cell.classList.add('best');
      else if (best != null && info.price <= best * 1.1) cell.classList.add('low');
      cell.appendChild(document.createTextNode(money(info.price)));
      cell.title = `${md(info.day)} 出發${info.returnAt ? `、${md(info.returnAt)} 回` : ''}・${info.airlineName}・${stopsText(info.stops)}・NT$${money(info.price)}`;
    } else {
      cell.appendChild(document.createTextNode('—'));
    }
    wrap.appendChild(cell);
  }
  return wrap;
}

function renderRoutes() {
  const box = $('routes');
  box.replaceChildren();
  if (!routes.length) {
    box.appendChild(el('p', 'note', `還沒有追蹤的航線。最多可以追蹤 ${MAX_ROUTES} 條。`));
    return;
  }
  routes.forEach((r) => {
    const card = el('section', 'route');
    const head = el('div', 'route-head');
    head.appendChild(el('h3', null, routeTitle(r)));
    head.appendChild(el('span', 'route-sub', `玩 ${r.minDays}–${r.maxDays} 天${r.direct ? '・只要直飛' : ''}${r.target ? `・目標 NT$${money(r.target)}` : ''}`));
    card.appendChild(head);

    if (r.best) {
      const b = el('div', 'route-best');
      b.appendChild(el('span', 'price', `NT$${money(r.best.price)}`));
      b.appendChild(el('span', 'route-sub', `最便宜：${md(r.best.day)} 出發${r.best.returnAt ? `、${md(r.best.returnAt)} 回` : ''}・${r.best.airlineName}・${stopsText(r.best.stops)}`));
      if (r.change != null && r.change !== 0) {
        b.appendChild(el('span', `badge${r.change < 0 ? ' down' : ''}`, r.change < 0 ? `比上次便宜 NT$${money(-r.change)}` : `比上次貴 NT$${money(r.change)}`));
      } else if (r.change === 0) {
        b.appendChild(el('span', 'badge down', '跟上次一樣'));
      }
      if (r.hitTarget) b.appendChild(el('span', 'badge hit', '已低於目標價'));
      card.appendChild(b);
      const low = lowestSeen(r);
      card.appendChild(el('p', 'note', `追蹤以來最低 NT$${money(low)}，共查過 ${r.history.length} 次。上次查價：${fmtTime(r.checkedAt)}。`));
      card.appendChild(calendar(r));
    } else if (r.checkedAt) {
      card.appendChild(el('p', 'note', `上次查價（${fmtTime(r.checkedAt)}）這條航線沒有資料。可以放寬天數、取消只要直飛，或換個月份。`));
    } else {
      card.appendChild(el('p', 'note', '還沒查過價。'));
    }

    const acts = el('div', 'actions');
    const again = el('button', 'ghost', '重新查價');
    again.addEventListener('click', () => refreshRoutes(r.id));
    const del = el('button', 'ghost', '移除');
    del.addEventListener('click', () => {
      routes = routes.filter((x) => x.id !== r.id);
      saveRoutes();
      renderRoutes();
    });
    acts.append(again, del);
    card.appendChild(acts);
    box.appendChild(card);
  });
}

/* ---------- 啟動 ---------- */
fillMonths();
restore();
$('go').addEventListener('click', () => query(false));
$('demo').addEventListener('click', () => query(true));
$('download').addEventListener('click', download);
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
fillRouteForm();
loadRoutes();
renderRoutes();
$('r-add').addEventListener('click', onAddRoute);
$('r-refresh').addEventListener('click', () => refreshRoutes());
try { if (localStorage.getItem('fareDeals.tab') === 'tab-routes') showTab('tab-routes'); } catch (e) { /* 忽略 */ }
// 記住金鑰的人，打開頁面時如果距離上次查價超過 3 小時，自動幫他重查一次
if ($('token').value && routes.length) {
  const lastCheck = Math.max(0, ...routes.map((r) => (r.checkedAt ? Date.parse(r.checkedAt) : 0)));
  if (Date.now() - lastCheck > 3 * 3600 * 1000) refreshRoutes();
}
$('remember').addEventListener('change', () => { if (!$('remember').checked) { try { localStorage.removeItem(LS_TOKEN); } catch (e) { /* 忽略 */ } } });
