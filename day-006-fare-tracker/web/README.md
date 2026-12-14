# 出國哪裡最便宜？機票排行小工具（網頁版）

選出發地（台北／高雄／台中）和月份，列出來回最便宜的目的地，順便做成一張 1080×1350 的發文圖卡。
票價來自 Travelpayouts（Aviasales）的免費資料，**每個人用自己的金鑰**。

---

## 給使用者：三步驟開始用

1. **拿免費金鑰**：到 [travelpayouts.com](https://www.travelpayouts.com/) 註冊 → 登入後打開個人資料（Profile）→ 複製「API token」那串英文和數字。
2. **打開網頁、貼上金鑰**：勾「記住」的話，下次不用再貼。
3. **選出發地和月份，按「查最便宜的地方」**：下面會列出排行和圖卡，按「下載圖卡」就能存成 PNG。

沒有金鑰也可以先按「先用範例資料看看」，看長什麼樣子（圖卡會蓋「範例資料」浮水印）。

### 要知道的事

- 價格是 Aviasales 使用者**最近 48 小時實際查到的票價**，不是即時報價。看到喜歡的，訂票前請到航空公司或訂票網站確認。
- 查的是「該月出發、來回」的經濟艙、含稅價，每個目的地只留最便宜的一筆。可以調轉機次數、玩幾天。
- 金鑰只存在你自己的瀏覽器（沒勾「記住」就只到關掉分頁為止）。查詢時金鑰放在連線標頭裡，經過本站的轉接站送到 Travelpayouts；轉接站只轉送，不保存、不記錄。

### 常見問題

| 看到的訊息 | 怎麼辦 |
|---|---|
| 金鑰格式不對 | 確認貼的是 Profile 裡的「API token」，不要多貼空白或其他字 |
| Travelpayouts 說這組金鑰無效 | 回 Travelpayouts 重新複製一次 |
| 這個條件找不到票 | 放寬轉機次數或天數，或換個月份；太遠的月份資料比較少 |
| 查太頻繁了 | 等一分鐘再試 |

---

## 給架站的人：部署（一支 Cloudflare Worker 搞定）

網頁和轉接站放在同一支 Worker：`public/` 是網頁，`src/worker.js` 只處理 `/api/prices`。
為什麼要轉接站：瀏覽器直接打 Travelpayouts 的 API 會被 CORS 擋。

需要：Node.js 18 以上、一個 Cloudflare 帳號（免費方案就夠）。

```bash
npm install
npm test                 # 11 個測試，不連網
npx wrangler login       # 第一次才需要
npx wrangler deploy      # 一定要在 wrangler.toml 這一層跑，不要在 public/ 裡跑
```

部署完會拿到一個 `https://fare-deals.<你的子網域>.workers.dev` 網址。

**每次部署後看兩件事**：
1. 輸出裡的資產檔數要等於 `public/` 的檔案數（目前 6 個）。變多代表有不該上傳的東西跑進 `public/`，例如 `.wrangler/`。
2. 打開網址按「先用範例資料看看」，確認出圖正常。

本機試跑：`npx wrangler dev`，打開 http://localhost:8787 。

### 轉接站做了哪些防護

- 只轉 Travelpayouts 的 `prices_for_dates` 一個端點，參數白名單（出發地三碼、月份限 18 個月內），其他一律拒絕。
- 金鑰只放標頭，不放網址；不存、不記錄，`wrangler.toml` 也關掉了 observability。
- 只接受同網域網頁的請求，別的網站不能拿它當轉接。
- 只回網頁用得到的欄位。

### 檔案

```
public/index.html   網頁
public/app.js       讀設定、查詢、列表
public/card.js      用 canvas 畫圖卡（版型跟 Day 6 的 deals.js 一致）
public/rank.js      排行規則與城市、航空中文對照（網頁和測試共用）
public/sample.json  範例資料（價格是編的）
src/worker.js       轉接站
test/app.test.js    排行與轉接站的測試
```

城市碼沒有中文對照的會直接顯示代碼，在 `public/rank.js` 的 `CITY` 補上就好。
