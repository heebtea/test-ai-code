/* global google, gapi */
import { decodePrivateInboxBatch } from "../../../src/private-inbox-decode.js";

const byId = (id) => document.getElementById(id);
const status = (text) => { byId("status").textContent = text; };
const scope = "https://www.googleapis.com/auth/drive.file";
const batches = ["fixture-2000-01-01", "fixture-2000-01-02"];
let token = "";
let generation = 0;
const isLocal = location.origin === "http://localhost:5173";

function init() {
  if (!isLocal) return status("此測試頁只允許 http://localhost:5173。");
  if (!globalThis.google?.accounts?.oauth2 || !globalThis.gapi) return status("Google 元件無法載入。");
  gapi.load("picker", { callback: () => {
    byId("run").disabled = false;
    status("輸入測試設定，然後按「授權並選取測試收件簿」。");
  }, onerror: () => status("Google Picker 無法載入。"), timeout: 12000, ontimeout: () => status("Google Picker 載入逾時。") });
}
if (document.readyState === "complete") init();
else window.addEventListener("load", init, { once: true });

async function readSheet(config, attempt) {
  try {
    const range = encodeURIComponent("A1:E7");
    const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${config.sheet}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`, {
      headers: { Authorization: `Bearer ${token}` }, credentials: "omit", redirect: "error", cache: "no-store",
    });
    if (attempt !== generation) return;
    if (!response.ok) return status(`Sheets 讀取失敗（HTTP ${response.status}）。請確認測試帳號和收件簿授權。`);
    const { values } = await response.json();
    const reports = await Promise.all(batches.map(async (id) => {
      const { records } = await decodePrivateInboxBatch(values, id);
      if (records.length !== 30 || records.some((row) => row.date !== id.slice(8)))
        throw new Error("合成紀錄與預期不符");
      return `${id.slice(8)}：${records.length} 筆`;
    }));
    if (attempt === generation) status("讀取與校驗通過，未寫入 Lite。\n" + reports.join("\n"));
  } catch {
    if (attempt === generation) status("收件簿資料不完整、校驗失敗或連線中斷。未寫入任何資料。");
  }
}
byId("config").addEventListener("submit", (event) => {
  event.preventDefault();
  if (byId("run").disabled || !isLocal) return;
  const config = Object.fromEntries(["client", "project", "key", "sheet"].map((key) => [key, byId(key).value.trim()]));
  if (!/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(config.client) || !/^\d{6,20}$/.test(config.project) ||
      !config.client.startsWith(config.project + "-") || !/^[\w-]{20,100}$/.test(config.key) ||
      !/^[\w-]{20,120}$/.test(config.sheet)) return status("請核對用戶端 ID、專案編號、API 金鑰與試算表 ID。");
  const attempt = ++generation;
  token = "";
  byId("revoke").disabled = true;
  const oauth = google.accounts.oauth2.initTokenClient({
    client_id: config.client,
    scope,
    include_granted_scopes: false,
    callback: (result) => {
      if (attempt !== generation) return;
      if (result.error || !google.accounts.oauth2.hasGrantedAllScopes(result, scope)) return status("Google 未完成此次單檔授權。");
      token = result.access_token;
      byId("revoke").disabled = false;
      const view = new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS);
      new google.picker.PickerBuilder().addView(view).setAppId(config.project)
        .setDeveloperKey(config.key).setOAuthToken(token).setOrigin(location.origin)
        .setCallback((selection) => {
          if (attempt !== generation) return;
          if (selection.action === google.picker.Action.CANCEL) return status("已取消選檔。");
          if (selection.action !== google.picker.Action.PICKED) return;
          if (selection.docs?.length !== 1 || selection.docs[0].id !== config.sheet) return status("選的不是指定測試收件簿，沒有讀取。");
          status("正在讀取指定試算表…");
          void readSheet(config, attempt);
        }).build().setVisible(true);
    },
    error_callback: () => { if (attempt === generation) status("Google 授權視窗未完成或被關閉。"); },
  });
  oauth.requestAccessToken({ prompt: "consent" });
});
byId("revoke").addEventListener("click", () => {
  const current = token;
  ++generation;
  token = "";
  byId("revoke").disabled = true;
  status("正在撤回此次授權…");
  google.accounts.oauth2.revoke(current, (result) => status(result.successful ? "Google 授權已撤回。" : "本頁已清除授權資料；Google 端撤回未確認。"));
});