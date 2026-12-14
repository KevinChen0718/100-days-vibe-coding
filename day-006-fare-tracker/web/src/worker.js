/* =====================================================================
 * worker.js — 網頁 + 轉接站（Cloudflare Worker）
 * ---------------------------------------------------------------------
 * 為什麼要轉接站：瀏覽器直接打 Travelpayouts 的 API 會被 CORS 擋，
 * 所以網頁先打同網域的 /api/prices，這支 Worker 再幫忙轉過去。
 *
 * 轉接站只做一件事，而且刻意做得很窄：
 *   - 只轉「prices_for_dates」這一個端點，參數白名單，其他一律拒絕。
 *   - 金鑰由使用者的瀏覽器帶在 X-TP-Token 標頭，轉過去時放在 X-Access-Token 標頭，
 *     不放網址（網址容易被記到 log），也不存、不記錄。
 *   - 只接受同網域網頁來的請求，避免被別的網站拿去當免費轉接。
 * 其他路徑交給 public/ 裡的靜態網頁。
 * ===================================================================== */

const UPSTREAM = 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates';

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });

/** 檢查月份：YYYY-MM，而且在「這個月」到「18 個月後」之間 */
export function validMonth(m, now = new Date()) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '')) return false;
  const [y, mm] = m.split('-').map(Number);
  const idx = y * 12 + (mm - 1);
  const cur = now.getUTCFullYear() * 12 + now.getUTCMonth();
  return idx >= cur && idx <= cur + 18;
}

/** 只接受同網域的瀏覽器請求（沒有 Origin 的同網域 GET 也放行） */
export function sameOrigin(request) {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return false;
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  return true;
}

export async function handlePrices(request, fetchImpl = fetch, now = new Date()) {
  if (request.method !== 'GET') return json(405, { error: '只接受 GET' });
  if (!sameOrigin(request)) return json(403, { error: '只接受這個網站自己的查詢' });

  const token = (request.headers.get('x-tp-token') || '').trim();
  if (!/^[A-Za-z0-9]{16,64}$/.test(token)) {
    return json(400, { error: '金鑰格式不對：Travelpayouts 的 API token 是一串英文和數字' });
  }

  const q = new URL(request.url).searchParams;
  const origin = (q.get('origin') || '').toUpperCase();
  const month = q.get('month') || '';
  const direct = q.get('direct') === 'true';
  if (!/^[A-Z]{3}$/.test(origin)) return json(400, { error: '出發地要是三碼機場代碼' });
  if (!validMonth(month, now)) return json(400, { error: '月份要是這個月到 18 個月內，格式像 2027-01' });

  const p = new URLSearchParams({
    origin, departure_at: month, one_way: 'false', unique: 'true', sorting: 'price',
    direct: direct ? 'true' : 'false', currency: 'twd', market: 'tw', limit: '1000', page: '1',
  });

  let res;
  try {
    res = await fetchImpl(`${UPSTREAM}?${p}`, {
      headers: { 'x-access-token': token, accept: 'application/json' },
      cf: { cacheTtl: 0 },
    });
  } catch (e) {
    return json(502, { error: '連不上 Travelpayouts，等一下再試' });
  }

  if (res.status === 401 || res.status === 403) {
    return json(401, { error: 'Travelpayouts 說這組金鑰無效，請到 Travelpayouts 的 Profile → API token 重新複製' });
  }
  if (res.status === 429) return json(429, { error: 'Travelpayouts 說查太頻繁了，過一分鐘再試' });

  let body = null;
  try { body = await res.json(); } catch (e) { /* 非 JSON */ }
  if (res.status !== 200 || !body || !body.success) {
    return json(502, { error: `Travelpayouts 回了非預期的結果（${res.status}）` });
  }

  // 只回網頁用得到的欄位
  const keep = ['destination', 'price', 'airline', 'departure_at', 'return_at', 'transfers', 'return_transfers', 'expires_at'];
  const data = (body.data || []).map((r) => Object.fromEntries(keep.map((k) => [k, r[k]])));
  return json(200, { success: true, fetchedAt: now.toISOString(), data });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/prices') return handlePrices(request);
    if (url.pathname.startsWith('/api/')) return json(404, { error: '沒有這個 API' });
    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },
};
