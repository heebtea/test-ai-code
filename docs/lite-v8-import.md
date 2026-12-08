# Second Brain Lite：Chat／Work 共用 JSON v8

使用 [匿名範本](../examples/lite-v8.template.json) 的欄位與狀態，移除不使用的範例紀錄。不要把原始私人 JSON 放進 GitHub、PR 或 CI。離線驗證只讀指定檔，不寫回檔案、不讀網站資料、不傳送內容：

```sh
node scripts/validate-lite-v8.mjs examples/lite-v8.template.json
```

成功時輸出分類筆數及檔內預期統計；失敗時輸出欄位路徑與原因。結束碼：0 通過、1 驗證失敗、2 用法或讀檔錯誤。離線結果只代表檔案本身，不估計與本機既有資料合併的結果；網站「匯入 JSON 備份」才會依本機紀錄及刪除狀態試算。

## 檔案與欄位

- 根層只放 `version: 8` 和 `records` 陣列。不要加入 Chat／Work 自訂摘要、日期、分類欄位或 Markdown 註解。
- 每筆填 `id`、`type`、`date`、`status`、`note`、`time`。ID 只能用英數字、底線或連字號（1–100 字元），一個檔案內不能重複。日期用 `YYYY-MM-DD`，時間用 24 小時制 `HH:MM` 或空字串。沒有備註時填空字串。
- 類別要求的數值欄位即使未知也要填 `null`，不要用 0 或字串代替；日期、付款狀態可否為 `null` 依下表及範本。
- 只匯出已有事實。不自行推定完飲、已付款、本人食用、付款日期或活動區間。真實零值才填 0。

| `type` | 可用狀態 | 類別欄位與計算注意事項 |
|---|---|---|
| `sleep` | 已完成 | `minutes`、`deep`、`rem`、`score`。可填 `core`、`awake`、`segments`，分段含 `start/end/stage`，時間須含時區且不得重疊。 |
| `coffee` | 已購買／已兌換／飲用中／已飲用 | `volume`、`amount`、`payment`（`purchase` 或 `voucher`），可加 `purchaseDate`、`startTime/endTime`。兌換券金額為 `null`，避免重複記帳；只把已飲用量列入攝取合計。 |
| `water` | 已飲用／飲用中 | `volume`（已喝水量，mL）。飲用中用 `capacity` 記裝水容量，`volume` 必須是 `null`；可加 `startTime/endTime`。 |
| `beverage` | 未確認／已購買／飲用中／已飲用 | `name`、`volume`、`amount`、`paid`、`paymentDate`、`startTime/endTime`。飲用中可以記容量，但不計入已喝總量。 |
| `activity` | 未完成／已完成 | `steps`、`minutes`；多筆活動填實際 `startTime/endTime` 以判斷重疊，否則可能不合計。每日累計步數不要和其中已包含的分項步數相加。 |
| `spending` | 未付款／已付款 | `amount`；`transactionKind` 為 `purchase`、`refund`、`reimbursement`。已付款依 `paymentDate` 歸日；日期不明填 `null`。 |
| `meal` | 未確認／部分／吃完 | `name`、`amount`、`paid`、`paymentDate`、`orderDate`、`startTime/endTime`，可加 `mealType/orderStatus`。要統計本人用餐須有 `consumedQuantity`。同一筆付款不能又在花費列一筆。 |
| `sunlight` | 已記錄 | `minutes`、`source`。 |
| `event` | 已記錄 | `name`、非空的 `time`。 |
| `journal` | 已記錄 | `theme`、`highlight`、`wellbeing`、`mood`、`todo`，至少一項文字或備註非空。 |

付款布林值 `paid` 只用 `true`、`false`、`null`；非已付款不要填入帳日。咖啡的 `purchaseDate` 與花費的 `paymentDate` 若省略，依既有相容規則回落到紀錄日期；如果已付款但日期真的不知道，請明填 `null`。已付、退費、回補各自列示，不把未付款或日期未確認的紀錄加入當日淨支出。

## 補正

同一筆補正沿用原 ID 與類別，提供完整的更新後紀錄而不是只給差異欄位。用較新的 UTC `correctedAt`（例如 `2030-04-15T12:00:00Z`），不要為了覆蓋而捏造時間。先看網站合併預覽，再明確勾選允許較新的補正；預設保留本機版本。再匯入同檔不應新增一筆，也不應復活已刪除的 ID。
