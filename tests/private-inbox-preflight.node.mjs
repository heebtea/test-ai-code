import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
import { test } from "node:test";
import { mergeWithoutDeletedRecords } from "../src/day-records.js";
import { decodePrivateInboxBatch } from "../src/private-inbox-decode.js";

const batch = "test-batch";
const raw = JSON.stringify({ version: 8, records: Array.from({ length: 30 }, (_, i) => ({
  id: `sample-${i}`, type: "water", date: "2000-01-01", time: "12:00",
  status: "已飲用", volume: 100, note: "合成資料",
})) });
const encode = (source) => {
  const digest = createHash("sha256").update(source).digest("hex");
  const encoded = Buffer.from(source).toString("base64");
  const parts = encoded.match(/.{1,256}/g);
  return parts.map((part, i) => [batch, i + 1, parts.length, digest, part]);
};
const valid = encode(raw);
test("decode valid UTF-8 even when received out of order; identical retry is harmless", async () => {
  const decoded = await decodePrivateInboxBatch([...valid].reverse().concat([valid[0]]), batch);
  assert.deepEqual(decoded, JSON.parse(raw));
  const initial = { version: 8, records: [] };
  const first = mergeWithoutDeletedRecords(initial, decoded, {});
  const replay = mergeWithoutDeletedRecords(first.data, decoded, {});
  assert.equal(first.added, 30);
  assert.equal(replay.added, 0);
});
test("refuse missing or conflicting parts and any mismatch in bytes or format", async () => {
  await assert.rejects(decodePrivateInboxBatch(valid.slice(1), batch), /未收齊/);
  const change = ([id, index, total, digest, part]) =>
    [id, index, total, digest, `${part[0] === "Y" ? "A" : "Y"}${part.slice(1)}`];
  await assert.rejects(decodePrivateInboxBatch(valid.concat([change(valid[0])]), batch), /衝突/);
  await assert.rejects(decodePrivateInboxBatch([change(valid[0]), ...valid.slice(1)], batch), /校驗/);
  await assert.rejects(decodePrivateInboxBatch(encode("{"), batch), /JSON/);
  await assert.rejects(decodePrivateInboxBatch(encode(raw.replace('"version":8', '"version":7')), batch), /只接受 v8/);
});

// Optional actual rows exported by a caller using the Drive connector; no credentials in tests.
if (process.env.INBOX_ROWS_FILE) test("reconstruct both batches read back from the private Sheet", async () => {
  const rows = JSON.parse(readFileSync(process.env.INBOX_ROWS_FILE, "utf8"));
  for (const day of ["2000-01-01", "2000-01-02"]) {
    const decoded = await decodePrivateInboxBatch(rows, `fixture-${day}`);
    assert.equal(decoded.records.length, 30);
    assert(decoded.records.every(r => r.date === day));
  }
});
