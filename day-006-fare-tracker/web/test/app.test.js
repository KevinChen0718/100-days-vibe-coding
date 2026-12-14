import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rank, normalizeSettings, upcomingMonths, cityOf } from '../public/rank.js';
import { handlePrices, validMonth } from '../src/worker.js';

const sample = JSON.parse(readFileSync(new URL('../public/sample.json', import.meta.url), 'utf8')).data;
const NOW = new Date('2026-12-14T15:00:00Z');
const TOKEN = 'abcdef0123456789abcdef0123456789';

/* ---------- 排行 ---------- */
test('rank: 每個目的地一筆、照價格排、不超過 top', () => {
  const o = normalizeSettings({ month: '2027-01', top: 5 });
  const deals = rank(sample, o, NOW.getTime());
  assert.ok(deals.length > 0 && deals.length <= 5);
  for (let i = 1; i < deals.length; i++) assert.ok(deals[i - 1].price <= deals[i].price);
  assert.equal(new Set(deals.map((d) => d.destination)).size, deals.length);
});

test('rank: 只要直飛時排除轉機', () => {
  const o = normalizeSettings({ month: '2027-01', maxStops: 0 });
  assert.ok(rank(sample, o, NOW.getTime()).every((d) => d.stops === 0));
});

test('rank: 過期的價格不用', () => {
  const rows = [{ destination: 'OSA', price: 1000, departure_at: '2027-01-10', return_at: '2027-01-14', expires_at: '2020-01-01T00:00:00Z' }];
  assert.equal(rank(rows, normalizeSettings({ month: '2027-01' }), NOW.getTime()).length, 0);
});

test('normalizeSettings: 擋掉亂填的值', () => {
  assert.throws(() => normalizeSettings({ month: '2027-13' }));
  assert.throws(() => normalizeSettings({ month: '2027-01', origin: 'taipei' }));
  const o = normalizeSettings({ month: '2027-01', top: 99, maxStops: 7, minDays: 10, maxDays: 3 });
  assert.equal(o.top, 12);
  assert.equal(o.maxStops, 1);
  assert.ok(o.maxDays >= o.minDays);
});

test('upcomingMonths: 從下個月開始，跨年正確', () => {
  assert.deepEqual(upcomingMonths(3, new Date(2026, 11, 14)), ['2027-01', '2027-02', '2027-03']);
});

test('cityOf: 未知城市碼原樣顯示', () => {
  assert.equal(cityOf('TYO').name, '東京');
  assert.equal(cityOf('XXX').name, 'XXX');
});

/* ---------- 轉接站 ---------- */
const req = (qs, headers = {}) => new Request(`https://fare.example.workers.dev/api/prices?${qs}`, { headers });

function fakeUpstream(status, body) {
  const calls = [];
  const impl = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status }); };
  return { impl, calls };
}

test('worker: 金鑰放標頭、不放網址，參數固定', async () => {
  const up = fakeUpstream(200, { success: true, data: [{ destination: 'OSA', price: 5000, extra: 'x' }] });
  const res = await handlePrices(req('origin=TPE&month=2027-01&direct=false', { 'X-TP-Token': TOKEN }), up.impl, NOW);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data[0].extra, undefined, '只回需要的欄位');
  const { url, init } = up.calls[0];
  assert.ok(!url.includes(TOKEN), '金鑰不能出現在網址');
  assert.equal(init.headers['x-access-token'], TOKEN);
  const u = new URL(url);
  assert.equal(u.hostname, 'api.travelpayouts.com');
  assert.equal(u.searchParams.get('origin'), 'TPE');
  assert.equal(u.searchParams.get('unique'), 'true');
});

test('worker: 擋掉格式不對的金鑰、出發地、月份', async () => {
  const up = fakeUpstream(200, { success: true, data: [] });
  assert.equal((await handlePrices(req('origin=TPE&month=2027-01', { 'X-TP-Token': 'bad token!' }), up.impl, NOW)).status, 400);
  assert.equal((await handlePrices(req('origin=TP&month=2027-01', { 'X-TP-Token': TOKEN }), up.impl, NOW)).status, 400);
  assert.equal((await handlePrices(req('origin=TPE&month=2030-01', { 'X-TP-Token': TOKEN }), up.impl, NOW)).status, 400);
  assert.equal(up.calls.length, 0, '不合法的請求不能轉出去');
});

test('worker: 別的網站來的請求拒絕', async () => {
  const up = fakeUpstream(200, { success: true, data: [] });
  const res = await handlePrices(req('origin=TPE&month=2027-01', { 'X-TP-Token': TOKEN, Origin: 'https://evil.example' }), up.impl, NOW);
  assert.equal(res.status, 403);
  assert.equal(up.calls.length, 0);
});

test('worker: 金鑰無效時回中文說明', async () => {
  const up = fakeUpstream(401, { success: false });
  const res = await handlePrices(req('origin=TPE&month=2027-01', { 'X-TP-Token': TOKEN }), up.impl, NOW);
  assert.equal(res.status, 401);
  assert.match((await res.json()).error, /金鑰無效/);
});

test('validMonth: 這個月到 18 個月內', () => {
  assert.ok(validMonth('2026-12', NOW));
  assert.ok(validMonth('2028-06', NOW));
  assert.ok(!validMonth('2028-07', NOW));
  assert.ok(!validMonth('2026-11', NOW));
});

/* ---------- 我的航線 ---------- */
import { addRoute, summarizeDays, recordCheck, lowestSeen, MAX_ROUTES } from '../public/routes.js';
import { handleCalendar } from '../src/worker.js';

const R = { origin: 'TPE', destination: 'TYO', month: '2027-01', minDays: 3, maxDays: 7 };

test('routes: 加入、擋重複、擋超過上限', () => {
  let list = addRoute([], R);
  assert.equal(list.length, 1);
  assert.throws(() => addRoute(list, R), /已經在追蹤/);
  assert.throws(() => addRoute([], { ...R, destination: 'TPE' }), /不能一樣/);
  for (let i = 0; i < MAX_ROUTES - 1; i++) list = addRoute(list, { ...R, minDays: 3 + i + 1, maxDays: 30 });
  assert.throws(() => addRoute(list, { ...R, destination: 'OSA' }), /最多追蹤/);
});

test('routes: 每天留最便宜、只算該月、直飛篩選', () => {
  const rows = [
    { departure_at: '2027-01-10T08:00:00+08:00', return_at: '2027-01-14', price: 9000, transfers: 0 },
    { departure_at: '2027-01-10T20:00:00+08:00', return_at: '2027-01-15', price: 8000, transfers: 1 },
    { departure_at: '2027-01-12T08:00:00+08:00', return_at: '2027-01-16', price: 8500, transfers: 0 },
    { departure_at: '2027-02-01T08:00:00+08:00', return_at: '2027-02-05', price: 100, transfers: 0 },
  ];
  const [route] = addRoute([], R);
  const days = summarizeDays(rows, route, NOW.getTime());
  assert.deepEqual(days.map((d) => [d.day, d.price]), [['2027-01-10', 8000], ['2027-01-12', 8500]]);
  const direct = summarizeDays(rows, { ...route, direct: true }, NOW.getTime());
  assert.deepEqual(direct.map((d) => d.price), [9000, 8500]);
});

test('routes: 記錄漲跌與目標價', () => {
  let [route] = addRoute([], { ...R, target: 8200 });
  route = recordCheck(route, [{ day: '2027-01-10', price: 9000 }], '2026-12-14T00:00:00Z');
  assert.equal(route.change, null);
  assert.equal(route.hitTarget, false);
  route = recordCheck(route, [{ day: '2027-01-11', price: 8100 }], '2026-12-15T00:00:00Z');
  assert.equal(route.change, -900);
  assert.equal(route.hitTarget, true);
  assert.equal(lowestSeen(route), 8100);
});

test('worker /api/calendar: 參數白名單、物件轉陣列', async () => {
  const up = fakeUpstream(200, { success: true, data: { '2027-01-10': { departure_at: '2027-01-10', price: 8000, link: 'x' } } });
  const res = await handleCalendar(req('origin=TPE&destination=TYO&month=2027-01&minDays=3&maxDays=7', { 'X-TP-Token': TOKEN }), up.impl, NOW);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data.length, 1);
  assert.equal(body.data[0].link, undefined);
  const u = new URL(up.calls[0].url);
  assert.equal(u.pathname, '/aviasales/v3/grouped_prices');
  assert.equal(u.searchParams.get('group_by'), 'departure_at');
  assert.ok(!up.calls[0].url.includes(TOKEN));
  const bad = await handleCalendar(req('origin=TPE&destination=TPE&month=2027-01&minDays=3&maxDays=7', { 'X-TP-Token': TOKEN }), up.impl, NOW);
  assert.equal(bad.status, 400);
  const bad2 = await handleCalendar(req('origin=TPE&destination=TYO&month=2027-01&minDays=9&maxDays=3', { 'X-TP-Token': TOKEN }), up.impl, NOW);
  assert.equal(bad2.status, 400);
  assert.equal(up.calls.length, 1);
});
