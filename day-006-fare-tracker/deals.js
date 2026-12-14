#!/usr/bin/env node
/* =====================================================================
 * deals.js — 「台北出發・某月來回最便宜的目的地」排行 + 發文用圖卡
 * ---------------------------------------------------------------------
 * 用 Travelpayouts（Aviasales）Data API 的 prices_for_dates：
 *   只給 origin、不給 destination、unique=true → 每個目的地一筆最低價。
 * 產出（都在 out/，已 gitignore）：
 *   out/deals-<origin>-<month>.json   原始排行（含抓取時間、來源）
 *   out/card-<origin>-<month>.html    1080×1350 圖卡（第一眼就是答案）
 *   out/card-<origin>-<month>.png     有找到 Chrome 就自動截圖
 *
 * 跑法：
 *   npm run deals                         # 預設 TPE、下個月、Top 10
 *   node deals.js --month 2027-02 --top 8
 *   node deals.js --origin KHH --max-stops 0   # 高雄出發、只要直飛
 *   node deals.js --fixture test/fixtures/deals-sample.json  # 不打 API，用假資料排版
 *
 * 誠實原則（跟看板一致）：
 *   - 價格是 Aviasales 用戶近 48 小時實際查到的快取價，不是即時報價，圖上寫清楚。
 *   - 已過 expires_at 的價格不用。
 *   - 用 --fixture 產的圖一律蓋「範例資料」浮水印，避免誤發。
 * ===================================================================== */

const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');
const E = require('./engine.js');
const { loadEnv, realValue } = require('./lib/env.js');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'out');
const API = 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates';

/* ---------- Aviasales 回的是「城市碼」，對照成中文 ---------- */
const CITY = {
  TYO: ['東京', '🇯🇵'], OSA: ['大阪', '🇯🇵'], NGO: ['名古屋', '🇯🇵'], FUK: ['福岡', '🇯🇵'],
  SPK: ['札幌', '🇯🇵'], OKA: ['沖繩', '🇯🇵'], KMJ: ['熊本', '🇯🇵'], KOJ: ['鹿兒島', '🇯🇵'],
  SDJ: ['仙台', '🇯🇵'], HIJ: ['廣島', '🇯🇵'], OKJ: ['岡山', '🇯🇵'], TAK: ['高松', '🇯🇵'],
  KMQ: ['小松', '🇯🇵'], AOJ: ['青森', '🇯🇵'], HKD: ['函館', '🇯🇵'], ISG: ['石垣島', '🇯🇵'],
  FSZ: ['靜岡', '🇯🇵'], IBR: ['茨城', '🇯🇵'], MYJ: ['松山(愛媛)', '🇯🇵'], UBJ: ['山口宇部', '🇯🇵'],
  SEL: ['首爾', '🇰🇷'], PUS: ['釜山', '🇰🇷'], CJU: ['濟州', '🇰🇷'], TAE: ['大邱', '🇰🇷'],
  HKG: ['香港', '🇭🇰'], MFM: ['澳門', '🇲🇴'],
  BKK: ['曼谷', '🇹🇭'], CNX: ['清邁', '🇹🇭'], HKT: ['普吉島', '🇹🇭'],
  SIN: ['新加坡', '🇸🇬'], KUL: ['吉隆坡', '🇲🇾'], PEN: ['檳城', '🇲🇾'], BKI: ['亞庇', '🇲🇾'],
  MNL: ['馬尼拉', '🇵🇭'], CEB: ['宿霧', '🇵🇭'], CRK: ['克拉克', '🇵🇭'], KLO: ['長灘島', '🇵🇭'],
  SGN: ['胡志明市', '🇻🇳'], HAN: ['河內', '🇻🇳'], DAD: ['峴港', '🇻🇳'], CXR: ['芽莊', '🇻🇳'],
  PQC: ['富國島', '🇻🇳'], JKT: ['雅加達', '🇮🇩'], DPS: ['峇里島', '🇮🇩'], PNH: ['金邊', '🇰🇭'],
  REP: ['暹粒', '🇰🇭'], RGN: ['仰光', '🇲🇲'], ROR: ['帛琉', '🇵🇼'], GUM: ['關島', '🇬🇺'],
  SYD: ['雪梨', '🇦🇺'], MEL: ['墨爾本', '🇦🇺'], BNE: ['布里斯本', '🇦🇺'], AKL: ['奧克蘭', '🇳🇿'],
  LAX: ['洛杉磯', '🇺🇸'], SFO: ['舊金山', '🇺🇸'], SEA: ['西雅圖', '🇺🇸'], NYC: ['紐約', '🇺🇸'],
  HNL: ['夏威夷', '🇺🇸'], YVR: ['溫哥華', '🇨🇦'], YTO: ['多倫多', '🇨🇦'],
  LON: ['倫敦', '🇬🇧'], PAR: ['巴黎', '🇫🇷'], FRA: ['法蘭克福', '🇩🇪'], AMS: ['阿姆斯特丹', '🇳🇱'],
  VIE: ['維也納', '🇦🇹'], PRG: ['布拉格', '🇨🇿'], MIL: ['米蘭', '🇮🇹'], ROM: ['羅馬', '🇮🇹'],
  IST: ['伊斯坦堡', '🇹🇷'], DXB: ['杜拜', '🇦🇪'],
  KHH: ['高雄', '🇹🇼'], TPE: ['台北', '🇹🇼'], RMQ: ['台中', '🇹🇼'],
};
const ORIGIN_LABEL = { TPE: '台北', KHH: '高雄', RMQ: '台中' };

function cityOf(code) {
  const c = CITY[code];
  return c ? { name: c[0], flag: c[1], known: true } : { name: code, flag: '✈️', known: false };
}
function airlineOf(code) {
  const a = E.AIRLINES[code];
  return a ? a.short : code || '—';
}

/* ---------- 參數 ---------- */
function nextMonth() {
  const d = new Date();
  const m = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
}
function parseArgs(argv) {
  const o = { origin: 'TPE', month: nextMonth(), top: 10, maxStops: 1, minDays: 2, maxDays: 14, fixture: null, shot: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--origin') { o.origin = String(v).toUpperCase(); i++; }
    else if (k === '--month') { o.month = v; i++; }
    else if (k === '--top') { o.top = Math.max(3, Math.min(12, Number(v) || 10)); i++; }
    else if (k === '--max-stops') { o.maxStops = Number(v); i++; }
    else if (k === '--min-days') { o.minDays = Number(v); i++; }
    else if (k === '--max-days') { o.maxDays = Number(v); i++; }
    else if (k === '--fixture') { o.fixture = v; i++; }
    else if (k === '--no-shot') { o.shot = false; }
  }
  if (!/^\d{4}-\d{2}$/.test(o.month)) throw new Error(`--month 要 YYYY-MM，收到 ${o.month}`);
  if (!/^[A-Z]{3}$/.test(o.origin)) throw new Error(`--origin 要三碼機場/城市碼，收到 ${o.origin}`);
  return o;
}

/* ---------- 抓資料 ---------- */
function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => {
        let j = null;
        try { j = JSON.parse(b); } catch (e) { /* 非 JSON */ }
        resolve({ status: res.statusCode, json: j });
      });
    });
    req.on('error', reject);
    req.setTimeout(35000, () => req.destroy(new Error('逾時 35 秒沒回應')));
  });
}

async function fetchRows(o, token) {
  const p = new URLSearchParams({
    origin: o.origin, departure_at: o.month, one_way: 'false', unique: 'true',
    sorting: 'price', direct: o.maxStops === 0 ? 'true' : 'false',
    currency: 'twd', market: 'tw', limit: '1000', page: '1', token,
  });
  const { status, json } = await getJson(`${API}?${p}`);
  if (status === 401) throw new Error('Travelpayouts token 無效（401）。跑 npm run check 看看 .env。');
  if (status !== 200 || !json || !json.success) throw new Error(`API 回 ${status}：${(json && json.error) || '非預期回應'}`);
  return json.data || [];
}

/* ---------- 整理排行 ---------- */
function rank(rows, o, now) {
  const seen = new Set();
  const out = [];
  rows
    .filter((r) => r && r.price > 0 && r.destination && r.destination !== o.origin)
    .filter((r) => !r.expires_at || Date.parse(r.expires_at) > now)
    .filter((r) => (r.transfers || 0) <= o.maxStops && (r.return_transfers || 0) <= o.maxStops)
    .filter((r) => {
      if (!r.departure_at || !r.return_at) return false;
      const days = (Date.parse(r.return_at) - Date.parse(r.departure_at)) / 86400000;
      return days >= o.minDays - 0.5 && days <= o.maxDays + 0.5;
    })
    .sort((a, b) => a.price - b.price)
    .forEach((r) => {
      if (seen.has(r.destination)) return; // 同城市只留最便宜一筆
      seen.add(r.destination);
      const c = cityOf(r.destination);
      out.push({
        destination: r.destination, city: c.name, flag: c.flag, knownCity: c.known,
        price: Math.round(r.price), airline: r.airline || null, airlineName: airlineOf(r.airline),
        departAt: r.departure_at.slice(0, 10), returnAt: r.return_at.slice(0, 10),
        stops: Math.max(r.transfers || 0, r.return_transfers || 0),
      });
    });
  return out.slice(0, o.top);
}

/* ---------- 圖卡 ---------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const md = (iso) => { const [, m, d] = iso.split('-').map(Number); return `${m}/${d}`; };
const money = (n) => Math.round(n).toLocaleString('en-US');

function cardHtml(deals, o, meta) {
  const [y, m] = o.month.split('-').map(Number);
  const from = ORIGIN_LABEL[o.origin] || o.origin;
  const top = deals[0];
  const stopsLabel = o.maxStops === 0 ? '只算直飛' : `最多轉機 ${o.maxStops} 次`;
  const rows = deals.map((d, i) => `
      <li class="${i === 0 ? 'first' : ''}">
        <span class="rk">${i + 1}</span>
        <span class="city"><span class="flag">${d.flag}</span>${esc(d.city)}</span>
        <span class="meta">${md(d.departAt)}–${md(d.returnAt)}・${esc(d.airlineName)}・${d.stops === 0 ? '直飛' : `轉${d.stops}次`}</span>
        <span class="price"><small>NT$</small>${money(d.price)}</span>
      </li>`).join('');
  const updated = new Date(meta.fetchedAt);
  const upd = `${updated.getFullYear()}/${updated.getMonth() + 1}/${updated.getDate()} ${String(updated.getHours()).padStart(2, '0')}:${String(updated.getMinutes()).padStart(2, '0')}`;
  return `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8">
<title>${esc(from)}出發 ${m}月來回最便宜 Top ${deals.length}</title>
<style>
  :root { --terracotta:#D87C56; --terracotta-dark:#C0633E; --terracotta-soft:#F4E2D7; --forest:#2D5F4E;
          --cream:#FBF7F0; --ink:#2A2522; --muted:#8E847A; --border:#E8DFD2; }
  * { box-sizing:border-box; margin:0; padding:0; }
  html,body { width:1080px; height:1350px; }
  body { background:var(--cream); color:var(--ink); position:relative; overflow:hidden;
         font-family:'PingFang TC','Noto Sans TC','Noto Sans CJK TC','Heiti TC',-apple-system,sans-serif; }
  .wrap { padding:64px 72px 0; }
  .kicker { font-size:30px; font-weight:600; color:var(--forest); letter-spacing:2px; }
  h1 { font-size:76px; line-height:1.12; font-weight:800; margin-top:14px; letter-spacing:-1px; }
  h1 em { font-style:normal; color:var(--terracotta-dark); }
  .hero { margin-top:30px; background:var(--forest); color:#fff; border-radius:28px; padding:30px 40px;
          display:flex; align-items:center; justify-content:space-between; }
  .hero .l { font-size:30px; opacity:.9; }
  .hero .l b { display:block; font-size:54px; opacity:1; margin-top:4px; }
  .hero .r { font-size:84px; font-weight:800; font-variant-numeric:tabular-nums; }
  .hero .r small { font-size:36px; font-weight:600; margin-right:6px; opacity:.85; }
  ol { list-style:none; margin-top:26px; }
  li { display:grid; grid-template-columns:56px 1fr auto; grid-template-rows:auto auto; column-gap:18px;
       align-items:center; padding:13px 8px; border-bottom:2px solid var(--border); }
  li.first { display:none; }
  .rk { grid-row:1 / span 2; width:48px; height:48px; border-radius:50%; background:var(--terracotta-soft);
        color:var(--terracotta-dark); font-weight:800; font-size:26px; display:flex; align-items:center; justify-content:center; }
  .city { font-size:38px; font-weight:700; }
  .flag { margin-right:10px; }
  .meta { grid-column:2; font-size:24px; color:var(--muted); }
  .price { grid-row:1 / span 2; grid-column:3; font-size:46px; font-weight:800; color:var(--terracotta-dark);
           font-variant-numeric:tabular-nums; }
  .price small { font-size:22px; font-weight:600; margin-right:4px; color:var(--muted); }
  .foot { position:absolute; left:72px; right:72px; bottom:40px; font-size:22px; color:var(--muted); line-height:1.5; }
  .foot b { color:var(--ink); }
  .sample { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; pointer-events:none; }
  .sample span { transform:rotate(-24deg); font-size:150px; font-weight:900; color:rgba(194,85,61,.22);
                 border:12px solid rgba(194,85,61,.22); padding:10px 50px; border-radius:30px; }
</style></head>
<body>
  <div class="wrap">
    <div class="kicker">${esc(from)}出發・${y} 年 ${m} 月・每人來回</div>
    <h1>${m} 月出國，<br><em>這 ${deals.length} 個地方最便宜</em></h1>
    ${top ? `<div class="hero">
      <div class="l">最便宜<b>${top.flag} ${esc(top.city)}</b>${md(top.departAt)}–${md(top.returnAt)}・${esc(top.airlineName)}・${top.stops === 0 ? '直飛' : `轉${top.stops}次`}</div>
      <div class="r"><small>NT$</small>${money(top.price)}</div>
    </div>` : ''}
    <ol>${rows}</ol>
  </div>
  <div class="foot">
    經濟艙、含稅、${stopsLabel}、玩 ${o.minDays}–${o.maxDays} 天。價格是 Aviasales 用戶近 48 小時實際查到的票價，<b>不是即時報價</b>，
    訂票前以航空公司或訂票網站為準。資料抓取：${upd}
  </div>
  ${meta.sample ? '<div class="sample"><span>範例資料</span></div>' : ''}
</body></html>`;
}

/* ---------- 截圖（Mac 上的 Chrome；找不到就只給 HTML） ---------- */
function findChrome() {
  const c = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return c.find((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } });
}
function screenshot(htmlPath, pngPath) {
  const chrome = findChrome();
  if (!chrome) return false;
  execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--window-size=1080,1350', `--screenshot=${pngPath}`, 'file://' + htmlPath,
  ], { stdio: 'ignore', timeout: 60000 });
  return fs.existsSync(pngPath);
}

/* ---------- 主程式 ---------- */
async function main() {
  const o = parseArgs(process.argv.slice(2));
  let rows, sample = false;
  if (o.fixture) {
    rows = JSON.parse(fs.readFileSync(path.resolve(o.fixture), 'utf8')).data;
    sample = true;
  } else {
    const env = loadEnv();
    const token = realValue(process.env.TP_TOKEN || env.TP_TOKEN);
    if (!token) throw new Error('.env 裡沒有 TP_TOKEN。這支只用 Travelpayouts，先跑 npm run setup。');
    rows = await fetchRows(o, token);
  }
  const fetchedAt = new Date().toISOString();
  const deals = rank(rows, o, Date.now());
  if (!deals.length) {
    console.log(`查無符合條件的票（原始 ${rows.length} 筆）。可以放寬 --max-stops 或換 --month。`);
    process.exit(2);
  }

  fs.mkdirSync(OUT, { recursive: true });
  const base = `${o.origin}-${o.month}${sample ? '-sample' : ''}`;
  const jsonPath = path.join(OUT, `deals-${base}.json`);
  const htmlPath = path.join(OUT, `card-${base}.html`);
  const pngPath = path.join(OUT, `card-${base}.png`);
  fs.writeFileSync(jsonPath, JSON.stringify({ source: sample ? 'fixture' : 'travelpayouts', fetchedAt, params: o, rawCount: rows.length, deals }, null, 2));
  fs.writeFileSync(htmlPath, cardHtml(deals, o, { fetchedAt, sample }));

  console.log(`${ORIGIN_LABEL[o.origin] || o.origin} 出發 ${o.month} 來回最便宜（原始 ${rows.length} 筆 → 取 ${deals.length}）${sample ? '【範例資料】' : ''}`);
  deals.forEach((d, i) => console.log(`${String(i + 1).padStart(2)}. ${d.city.padEnd(6, '　')} NT$${money(d.price).padStart(7)}  ${md(d.departAt)}–${md(d.returnAt)}  ${d.airlineName}  ${d.stops === 0 ? '直飛' : `轉${d.stops}`}${d.knownCity ? '' : '  ← 城市碼未對照，請補 CITY 表'}`));
  let shot = false;
  if (o.shot) { try { shot = screenshot(htmlPath, pngPath); } catch (e) { console.log('截圖失敗：' + e.message); } }
  console.log(`\nJSON：${path.relative(ROOT, jsonPath)}\nHTML：${path.relative(ROOT, htmlPath)}`);
  console.log(shot ? `圖卡：${path.relative(ROOT, pngPath)}` : '沒找到 Chrome，直接開 HTML 截圖（1080×1350）。');
}

if (require.main === module) {
  main().catch((e) => { console.error('✗ ' + e.message); process.exit(1); });
}
module.exports = { rank, cardHtml, cityOf, parseArgs };
