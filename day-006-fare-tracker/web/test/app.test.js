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
