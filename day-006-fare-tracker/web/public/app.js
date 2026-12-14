/* =====================================================================
 * app.js — 網頁版主程式（零依賴）
 *   1. 讀使用者的金鑰和條件（條件記在瀏覽器；金鑰只有勾「記住」才存）
 *   2. 打同網域的 /api/prices（轉接站）→ 排行
 *   3. 用 canvas 畫 1080×1350 圖卡，可以下載 PNG
 * ===================================================================== */
import { ORIGINS, rank, normalizeSettings, upcomingMonths, md, money, stopsText } from './rank.js';
import { drawCard, fmtTime } from './card.js';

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

/* ---------- 啟動 ---------- */
fillMonths();
restore();
$('go').addEventListener('click', () => query(false));
$('demo').addEventListener('click', () => query(true));
$('download').addEventListener('click', download);
$('remember').addEventListener('change', () => { if (!$('remember').checked) { try { localStorage.removeItem(LS_TOKEN); } catch (e) { /* 忽略 */ } } });
