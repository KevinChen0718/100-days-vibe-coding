const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { rank, cardHtml } = require('../deals.js');
const rows = require(path.join(__dirname, 'fixtures/deals-sample.json')).data;
const o = { origin: 'TPE', month: '2027-01', top: 10, maxStops: 1, minDays: 2, maxDays: 14 };

test('依價格排序、每城市一筆、濾掉轉太多次和玩太久', () => {
  const d = rank(rows, o, Date.parse('2026-12-14'));
  assert.strictEqual(d[0].destination, 'HKG');
  const prices = d.map((x) => x.price);
  assert.deepStrictEqual(prices, prices.slice().sort((a, b) => a - b));
  assert.strictEqual(d.filter((x) => x.destination === 'TYO').length, 1);
  assert.strictEqual(d.find((x) => x.destination === 'TYO').price, 6120);
  assert.ok(!d.some((x) => x.destination === 'XXX' || x.destination === 'LAX'));
  assert.strictEqual(d.length, 10);
});

test('過期的價格不用', () => {
  const r = [Object.assign({}, rows[0], { expires_at: '2026-12-01T00:00:00Z' })];
  assert.strictEqual(rank(r, o, Date.parse('2026-12-14')).length, 0);
});

test('只要直飛時轉機的票會被濾掉', () => {
  const r = [Object.assign({}, rows[0], { transfers: 1 })];
  assert.strictEqual(rank(r, Object.assign({}, o, { maxStops: 0 }), Date.parse('2026-12-14')).length, 0);
});

test('範例資料的圖卡一定蓋浮水印', () => {
  const d = rank(rows, o, Date.parse('2026-12-14'));
  assert.ok(cardHtml(d, o, { fetchedAt: new Date().toISOString(), sample: true }).includes('範例資料'));
  assert.ok(!cardHtml(d, o, { fetchedAt: new Date().toISOString(), sample: false }).includes('class="sample"'));
});
