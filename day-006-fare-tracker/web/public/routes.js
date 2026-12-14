/* =====================================================================
 * routes.js — 「我的航線」：使用者固定追蹤的航線（純邏輯，不碰畫面）
 * ---------------------------------------------------------------------
 * 習慣上大家是「心裡有個地方，想知道哪天出發最便宜、現在算不算便宜」，
 * 所以每條航線看的是「這個月每天出發的最低來回價」＋「跟上次比漲還跌」。
 * 全部存在使用者自己的瀏覽器（localStorage），不上傳。
 * ===================================================================== */
import { cityOf, airlineOf } from './rank.js';

export const MAX_ROUTES = 8;
export const MAX_HISTORY = 60;

export function routeId(r) {
  return `${r.origin}-${r.destination}-${r.month}-${r.minDays}-${r.maxDays}-${r.direct ? 'D' : 'A'}`;
}

/** 檢查並整理一條要追蹤的航線；不合法丟錯（訊息給使用者看） */
export function normalizeRoute(r) {
  const o = {
    origin: String(r.origin || '').toUpperCase(),
    destination: String(r.destination || '').toUpperCase(),
    month: String(r.month || ''),
    minDays: Number(r.minDays) || 3,
    maxDays: Number(r.maxDays) || 7,
    direct: r.direct === true || r.direct === 'true',
    target: r.target ? Math.max(0, Math.round(Number(r.target))) || null : null,
  };
  if (!/^[A-Z]{3}$/.test(o.origin) || !/^[A-Z]{3}$/.test(o.destination)) throw new Error('出發地和目的地要選好');
  if (o.origin === o.destination) throw new Error('出發地和目的地不能一樣');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(o.month)) throw new Error('出發月份格式要像 2027-01');
  o.minDays = Math.max(1, Math.min(30, Math.round(o.minDays)));
  o.maxDays = Math.max(o.minDays, Math.min(60, Math.round(o.maxDays)));
  return o;
}

/** 加進清單：重複的不加、最多 MAX_ROUTES 條。回傳新陣列 */
export function addRoute(list, r) {
  const route = normalizeRoute(r);
  route.id = routeId(route);
  if (list.some((x) => x.id === route.id)) throw new Error('這條已經在追蹤了');
  if (list.length >= MAX_ROUTES) throw new Error(`最多追蹤 ${MAX_ROUTES} 條，先移除一條`);
  return [...list, { ...route, history: [], days: [], checkedAt: null }];
}

/** API 回的每日資料 → 每個出發日一筆最便宜（日期排序），過期的不用 */
export function summarizeDays(rows, route, now = Date.now()) {
  const best = new Map();
  (rows || [])
    .filter((x) => x && x.price > 0 && x.departure_at)
    .filter((x) => !x.expires_at || Date.parse(x.expires_at) > now)
    .filter((x) => !route.direct || ((x.transfers || 0) === 0 && (x.return_transfers || 0) === 0))
    .forEach((x) => {
      const day = String(x.departure_at).slice(0, 10);
      if (!day.startsWith(route.month)) return;
      const cur = best.get(day);
      if (!cur || x.price < cur.price) {
        best.set(day, {
          day, price: Math.round(x.price), returnAt: x.return_at ? String(x.return_at).slice(0, 10) : null,
          airline: x.airline || null, airlineName: airlineOf(x.airline),
          stops: Math.max(x.transfers || 0, x.return_transfers || 0),
        });
      }
    });
  return [...best.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export function cheapest(days) {
  return days.reduce((m, d) => (!m || d.price < m.price ? d : m), null);
}

/** 記下這次查到的結果。回傳新的 route 物件（含跟上次比的變化） */
export function recordCheck(route, days, checkedAt) {
  const best = cheapest(days);
  const prev = route.history.length ? route.history[route.history.length - 1] : null;
  const history = best
    ? [...route.history, { at: checkedAt, price: best.price, day: best.day }].slice(-MAX_HISTORY)
    : route.history;
  return {
    ...route, days, checkedAt, history,
    best,
    change: best && prev ? best.price - prev.price : null,
    hitTarget: !!(best && route.target && best.price <= route.target),
  };
}

export function routeTitle(route) {
  const [y, m] = route.month.split('-').map(Number);
  return `${cityOf(route.origin).name} → ${cityOf(route.destination).name}・${y} 年 ${m} 月`;
}

/** 這條航線歷史最低（自從開始追蹤） */
export function lowestSeen(route) {
  return route.history.reduce((m, h) => (m == null || h.price < m ? h.price : m), null);
}
