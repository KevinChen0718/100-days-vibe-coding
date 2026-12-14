/* =====================================================================
 * card.js — 用 canvas 畫 1080×1350 發文圖卡（版型跟 deals.js 的 HTML 圖卡一致）
 * 不碰 document，瀏覽器和 Node（測試出圖）都能用。
 * ===================================================================== */
import { ORIGINS, md, money, stopsText } from './rank.js';

export function fmtTime(iso) {
  const t = new Date(iso);
  return `${t.getFullYear()}/${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
}

const C = {
  terracotta: '#D87C56', terracottaDark: '#C0633E', terracottaSoft: '#F4E2D7', forest: '#2D5F4E',
  cream: '#FBF7F0', ink: '#2A2522', muted: '#8E847A', border: '#E8DFD2',
};
const FONT = "'PingFang TC','Noto Sans TC','Noto Sans CJK TC','Microsoft JhengHei','Heiti TC',sans-serif";
const font = (weight, size) => `${weight} ${size}px ${FONT}`;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 中文逐字換行 */
function wrap(ctx, text, maxW) {
  const lines = [];
  let cur = '';
  for (const ch of text) {
    // 標點不放行首
    if (ctx.measureText(cur + ch).width > maxW && cur && !'，。、：；）」'.includes(ch)) { lines.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** 右對齊畫「NT$ 12,345」，回傳左緣 x */
function priceRight(ctx, xRight, baseline, n, bigSize, smallSize, color, smallColor) {
  ctx.textAlign = 'right';
  ctx.font = font(800, bigSize);
  ctx.fillStyle = color;
  const num = money(n);
  ctx.fillText(num, xRight, baseline);
  const w = ctx.measureText(num).width;
  ctx.font = font(600, smallSize);
  ctx.fillStyle = smallColor;
  ctx.fillText('NT$', xRight - w - 6, baseline);
  ctx.textAlign = 'left';
}

export function drawCard(canvas, { deals, o, fetchedAt, sample }) {
  const ctx = canvas.getContext('2d');
  const W = 1080, H = 1350, L = 72, R = W - 72;
  const [y, m] = o.month.split('-').map(Number);
  const from = ORIGINS[o.origin] || o.origin;
  const top = deals[0];

  ctx.fillStyle = C.cream;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  // 標頭
  ctx.font = font(600, 30);
  ctx.fillStyle = C.forest;
  ctx.fillText(`${from}出發・${y} 年 ${m} 月・每人來回`, L, 98);
  ctx.font = font(800, 76);
  ctx.fillStyle = C.ink;
  ctx.fillText(`${m} 月出國，`, L, 196);
  ctx.fillStyle = C.terracottaDark;
  ctx.fillText(`這 ${deals.length} 個地方最便宜`, L, 281);

  // 第一名
  const heroY = 318, heroH = 176;
  ctx.fillStyle = C.forest;
  roundRect(ctx, L, heroY, R - L, heroH, 28);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.font = font(500, 30);
  ctx.fillText('最便宜', L + 40, heroY + 50);
  ctx.fillStyle = '#fff';
  ctx.font = font(800, 54);
  ctx.fillText(`${top.flag} ${top.city}`, L + 40, heroY + 112);
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.font = font(500, 28);
  ctx.fillText(`${md(top.departAt)}–${md(top.returnAt)}・${top.airlineName}・${stopsText(top.stops)}`, L + 40, heroY + 152);
  priceRight(ctx, R - 40, heroY + 118, top.price, 84, 36, '#fff', 'rgba(255,255,255,.85)');

  // 其餘名次
  const rows = deals.slice(1);
  const listTop = heroY + heroH + 18;
  const footTop = 1238;
  const rowH = Math.min(92, Math.floor((footTop - 20 - listTop) / Math.max(rows.length, 1)));
  rows.forEach((d, i) => {
    const ry = listTop + i * rowH;
    const cy = ry + rowH / 2;
    ctx.fillStyle = C.terracottaSoft;
    ctx.beginPath();
    ctx.arc(L + 8 + 24, cy, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.terracottaDark;
    ctx.font = font(800, 26);
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 2), L + 32, cy + 9);
    ctx.textAlign = 'left';
    ctx.fillStyle = C.ink;
    const tight = rowH < 86; // 列多的時候字縮一點，避免擠在一起
    ctx.font = font(700, tight ? 34 : 38);
    ctx.fillText(`${d.flag} ${d.city}`, L + 82, cy - (tight ? 5 : 3));
    ctx.fillStyle = C.muted;
    ctx.font = font(500, tight ? 22 : 24);
    ctx.fillText(`${md(d.departAt)}–${md(d.returnAt)}・${d.airlineName}・${stopsText(d.stops)}`, L + 82, cy + (tight ? 26 : 31));
    priceRight(ctx, R - 8, cy + 16, d.price, 46, 22, C.terracottaDark, C.muted);
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(L, ry + rowH);
    ctx.lineTo(R, ry + rowH);
    ctx.stroke();
  });

  // 底部說明
  const stopsLabel = o.maxStops === 0 ? '只算直飛' : `最多轉機 ${o.maxStops} 次`;
  const foot = `經濟艙、含稅、${stopsLabel}、玩 ${o.minDays}–${o.maxDays} 天。價格是 Aviasales 用戶近 48 小時實際查到的票價，不是即時報價，訂票前以航空公司或訂票網站為準。資料抓取：${fmtTime(fetchedAt)}`;
  ctx.font = font(400, 22);
  ctx.fillStyle = C.muted;
  wrap(ctx, foot, R - L).slice(0, 3).forEach((line, i) => ctx.fillText(line, L, footTop + 26 + i * 33));

  // 範例資料浮水印
  if (sample) {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate((-24 * Math.PI) / 180);
    ctx.font = font(900, 150);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText('範例資料').width;
    ctx.strokeStyle = 'rgba(194,85,61,.22)';
    ctx.lineWidth = 12;
    roundRect(ctx, -tw / 2 - 50, -110, tw + 100, 220, 30);
    ctx.stroke();
    ctx.fillStyle = 'rgba(194,85,61,.22)';
    ctx.fillText('範例資料', 0, 0);
    ctx.restore();
  }
}

