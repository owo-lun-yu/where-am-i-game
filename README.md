# WHERE AM I？旅遊照片猜猜看

一個可部署的旅遊照片猜地點網站。玩家先設定暱稱，分享旅遊照片並輸入國家、城市、景點；其他玩家看到照片後猜地點。猜對可得 10 分，正確答案才會揭曉。

## 專案檔案
- `index.html`：頁面結構
- `style.css`：響應式網站設計
- `app.js`：匿名登入、照片上傳、探索牆、猜測、個人紀錄
- `config.js`：Supabase 設定
- `supabase/schema.sql`：資料表、照片儲存桶、權限與資料庫函式

## 1. 建立 Supabase
1. 到 https://supabase.com/ 建立專案。
2. Authentication → Providers，啟用 **Anonymous Sign-Ins**。
3. SQL Editor 中貼上並執行 `supabase/schema.sql`。
4. Project Settings → API，複製 Project URL 與 anon/public key。
5. 填入 `config.js` 的 `SUPABASE_URL` 和 `SUPABASE_ANON_KEY`。
6. 不可把 service_role key 放進前端。

## 2. 本機測試
在專案資料夾執行：
```bash
python -m http.server 8000
```
開啟 http://localhost:8000。請使用 HTTP server，不要直接雙擊 HTML。

## 3. 部署公開網站
可將資料夾上傳 GitHub，再使用 Cloudflare Pages / Netlify / Vercel 部署靜態網站。Build command 可留空，輸出目錄設專案根目錄。部署完成後將網址分享給玩家。

## 4. 80 人以上同時使用
架構為靜態網站 + Supabase Auth / Database / Storage。玩家各自匿名登入、照片存 Storage、遊戲資料存 Postgres；不是單機瀏覽器資料，因此可供多人同時使用。實際承載量仍取決於 Supabase 當期方案、資料庫與儲存空間額度、圖片流量及同時請求量。公開活動前應用 80 個獨立帳號做端到端壓力測試，監控 Auth、Database、Storage、API 配額及錯誤率。

## 5. 目前遊戲規則與注意事項
- 每張照片每位玩家只能猜一次。
- 猜測文字需與上傳者輸入的「國家＋城市＋景點」一致（忽略大小寫與空白）。例如答案為「日本 京都 伏見稻荷大社」，猜測也需輸入對應完整地點。之後可再升級為地點搜尋／選單式猜測，改善同義詞及拼字差異。
- 猜對得 10 分，該照片答案揭曉。
- 玩家不能猜自己的照片。
- 照片儲存桶為公開讀取，請勿上傳含私人資訊、住家地址、車牌、他人未同意肖像等敏感內容。
- 目前匿名登入綁定瀏覽器；清除瀏覽器資料或換裝置，可能無法找回原帳號。正式公開建議加入 Email / Google 登入。
- 上線前應新增內容檢舉、刪除照片、暱稱規範、圖片審核及資料保留政策。
