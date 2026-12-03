import { parseBackup } from "./data.js";

const BATCH_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_PARTS = 128;
const MAX_CHARS_PER_PART = 4096;

// Only decode the selected batch. No remote fetch, local writes, or automatic import.
export async function decodePrivateInboxBatch(rows, batchId) {
  if (!Array.isArray(rows) || rows.length > 4096 || typeof batchId !== "string" || !BATCH_ID.test(batchId))
    throw new Error("收件簿資料或批次 ID 無效");
  const selected = rows.filter((row) => Array.isArray(row) && row[0] === batchId);
  if (!selected.length) throw new Error("找不到收件簿批次");
  const [, , total, digest] = selected[0];
  if (!Number.isSafeInteger(total) || total < 1 || total > MAX_PARTS ||
      typeof digest !== "string" || !SHA256.test(digest))
    throw new Error("收件簿批次標頭無效");
  const parts = new Map();
  for (const [, index, count, hash, fragment] of selected) {
    if (!Number.isSafeInteger(index) || index < 1 || index > total ||
        count !== total || hash !== digest || typeof fragment !== "string" ||
        fragment.length > MAX_CHARS_PER_PART || fragment.length % 4 !== 0 ||
        !BASE64.test(fragment) || (index !== total && fragment.includes("=")))
      throw new Error("收件簿分段格式不一致");
    if (parts.has(index) && parts.get(index) !== fragment) throw new Error("收件簿有衝突的重複分段");
    parts.set(index, fragment);
  }
  if (parts.size !== total) throw new Error("收件簿批次未收齊");
  const encoded = Array.from({ length: total }, (_, i) => parts.get(i + 1)).join("");
  const bytes = Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0));
  const actual = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (actual !== digest) throw new Error("收件簿內容與校驗值不符");
  const result = parseBackup(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (result.version !== 8) throw new Error("收件簿只接受 v8 紀錄備份");
  return result;
}
