# 私人 Drive 收件匣：接線前驗證

基準：main `1a8995255bcee25073c043bd0786846fdccb3a2e`。只測合成資料，未修改正式站、私人同步、現有 OAuth 或唯讀 MCP。

## 已驗證

| 項目 | 結果 |
| --- | --- |
| 寫入端 | 透過 Drive 連接器將兩份 `application/json` 上傳到只限擁有者的測試收件匣；每份 30 筆合成紀錄。 |
| 上傳完整性 | 兩份 Drive SHA-256 與本機生成的原始檔逐一吻合；上傳後重新查核，兩份皆不共享。 |
| 現有 Lite 匯入核心 | 用 `src/data.js` 的 `parseBackup` 及 `src/day-records.js` 的 `mergeWithoutDeletedRecords` 驗證：首匯 30 + 30，重匯新增 0，同 ID 異內容標為衝突且保留原資料，破損 JSON 拒絕。這些不是 iPhone 或 Drive OAuth 的端到端測試。 |

## 未驗證：Lite 的獨立讀取身分

Lite 目前沒有可用於此測試的 Drive OAuth client 設定。上傳與讀回若都用同一個 ChatGPT Drive 連接器，不能證明 Safari 裡的 Lite 可讀取新檔。[Google Drive OAuth 權限文件](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)把 `drive.file` 定義為依檔案授權；不能用對資料夾的授權推定之後由另一個 OAuth app 寫入的新檔會自動出現在 Lite 的查詢結果。未實際用兩個客戶端測到前，不對外宣稱資料夾路徑可用，也不為了通過改用可讀整個 Drive 的權限。

### 下一個驗收關卡

1. 在隔離測試來源設定 Lite 自己的 Google OAuth Web client，只請求 `drive.file`，核對回呼來源、撤權與帳號一致性。不把憑證、網址中的授權資料或使用者記錄送進 GitHub。
2. 先用 Lite 測試 client 授權測試資料夾，然後由另一個客戶端再新增一個合成檔。驗證 Lite 的 `files.list` 能否發現該檔、`files.get?alt=media` 能否讀回同一份 bytes，並確認沒有出現未授權的哨兵檔。撤權後重試，須拒絕並停止匯入。
3. 只有通過才建立自動發現資料夾的路徑；若未通過，優先採下一節，不擴成 `drive.readonly` 或 `drive`。

## 優先替代：固定一份私人收件簿

由 Lite 經 Google Picker 一次選取並授權固定的私人 Google 試算表；小齒輪之後把新批次寫進**同一份**試算表，Safari 讀同一份，避免每個新 Drive 檔再發生一輪跨 app 授權。仍須實測兩端都看得到／寫得到，不能只靠同一個帳號判定。這是替代設計，不是已啟用功能。

- 每批在一列保存批次 ID、分段序號、總段數、SHA-256 與 JSON 片段；長檔拆列。以原始 UTF-8 bytes 雜湊核對，欄位以原值寫入，不把內容當作試算表公式。
- 等所有片段齊全、雜湊匹配且 v8 驗證通過再預覽。使用現有合併及儲存鎖，不重複匯入、不覆蓋衝突、不復活已刪紀錄；保留版本、ID、日期、起訖與付款欄位。
- 不把收件簿當日報主檔，不先啟用背景匯入。先用合成資料確認 iPhone Safari 取件、斷線重試、重複批次、撤權與回復，再討論是否導入真資料。

## 固定私人收件簿：合成測試結果

由測試檔建立原生 Google 試算表，並把第二個合成批次附加至同一份試算表；再次核對權限只限擁有者。由現有連接器讀回的兩批（各 3 段、30 筆）均經 `decodePrivateInboxBatch` 校驗並還原。測試包含分段亂序、相同分段重送、缺段、衝突分段、雜湊不同、非法 JSON、非 v8、重匯新增零筆。重跑本機測試：`node --test tests/private-inbox-preflight.node.mjs`。

這次只加入不連網的解碼模組和測試，沒有改網站入口。兩批真實連接器往返不是兩個 OAuth 應用各自獨立授權的證明；正式下一步是在獨立測試來源配置 Lite 專用 OAuth Web client，使用單檔授權，在 iPhone Safari 驗證讀取與撤銷後拒絕。未啟用自動匯入。

## 本機 Google OAuth 取件驗證頁

從此分支執行 `npm ci`，接著執行 `npm run dev -- --host localhost --port 5173 --strictPort`，開啟 `http://localhost:5173/test-ai-code/tests/fixtures/private-inbox-oauth/`。Vite 路由與解碼模組成功回傳。預覽不進正式建置入口，不可用正式或私人日誌來代替兩批合成資料。

需要同一個測試專案的 Web Client ID、專案編號、限制來源為 `http://localhost:5173/*` 且只允許 Google Picker API 的 API key，以及指定測試試算表 ID。只在測試頁輸入，不寫入配置檔、儲存區或版本庫。測試帳號經 Google Popup 使用 `drive.file`，選擇指定的私人試算表後，才發單次 Sheets 讀取請求；頁面只報告筆數、不寫入 Lite。正式獨立授權的取件與撤回驗證仍未完成。
