/* =====================================================================
 * rank.js — 把 Travelpayouts 回的票價整理成「每個目的地最便宜一筆」排行
 * 瀏覽器和 Node 測試共用（ES module，零依賴）。
 * 規則跟 100 天 Day 6 的 deals.js 一致。
 * ===================================================================== */

/* Aviasales 回的是城市碼，對照成中文 */
export const CITY = {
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

export const ORIGINS = { TPE: '台北', KHH: '高雄', RMQ: '台中' };

export const AIRLINES = {"CI":"華航", "BR":"長榮", "JX":"星宇", "IT":"虎航", "JL":"JAL", "NH":"ANA", "MM":"樂桃", "KE":"大韓", "OZ":"韓亞", "CX":"國泰", "TG":"泰航", "SQ":"新航", "TR":"酷航", "VN":"越航", "VJ":"越捷", "PR":"菲航", "GA":"鷹航", "UA":"聯合", "AA":"美航", "DL":"達美", "QF":"澳航", "NZ":"紐航", "EK":"阿聯酋", "TK":"土航", "LH":"漢莎", "AF":"法航", "KL":"KLM", "BA":"英航", "VZ":"泰越捷", "LJ":"真航空", "5J":"宿霧", "AK":"亞航", "TW":"德威", "BX":"釜山航"};

export function cityOf(code) {
  const c = CITY[code];
  return c ? { name: c[0], flag: c[1], known: true } : { name: code, flag: '✈️', known: false };
}
export function airlineOf(code) {
  return AIRLINES[code] || code || '—';
}

/** 從今天起算的接下來 n 個月（YYYY-MM），預設從下個月開始 */
export function upcomingMonths(n = 12, now = new Date(), startOffset = 1) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + startOffset + i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

export const DEFAULTS = { origin: 'TPE', top: 10, maxStops: 1, minDays: 2, maxDays: 14 };

/** 檢查使用者設定，回傳整理過的設定；不合法丟錯（訊息直接給使用者看） */
export function normalizeSettings(s) {
  const o = { ...DEFAULTS, ...s };
  o.origin = String(o.origin || '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(o.origin)) throw new Error('出發地要是三碼機場代碼，例如 TPE');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(o.month || ''))) throw new Error('出發月份格式要像 2027-01');
  o.top = Math.max(3, Math.min(12, Number(o.top) || DEFAULTS.top));
  o.maxStops = [0, 1, 2].includes(Number(o.maxStops)) ? Number(o.maxStops) : DEFAULTS.maxStops;
  o.minDays = Math.max(1, Math.min(30, Number(o.minDays) || DEFAULTS.minDays));
  o.maxDays = Math.max(o.minDays, Math.min(60, Number(o.maxDays) || DEFAULTS.maxDays));
  return o;
}

/** rows：API 回的 data 陣列；o：normalizeSettings 後的設定；now：毫秒 */
export function rank(rows, o, now = Date.now()) {
  const seen = new Set();
  const out = [];
  (rows || [])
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
        departAt: String(r.departure_at).slice(0, 10), returnAt: String(r.return_at).slice(0, 10),
        stops: Math.max(r.transfers || 0, r.return_transfers || 0),
      });
    });
  return out.slice(0, o.top);
}

export const md = (iso) => { const [, m, d] = iso.split('-').map(Number); return `${m}/${d}`; };
export const money = (n) => Math.round(n).toLocaleString('en-US');
export const stopsText = (n) => (n === 0 ? '直飛' : `轉${n}次`);
