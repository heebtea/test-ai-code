#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { inspectImport, summarizeImport } from "../src/import-preflight.js";

async function main() {
  const [, , filename, ...rest] = process.argv;
  if (!filename || rest.length) {
    console.error("用法：node scripts/validate-lite-v8.mjs <JSON 路徑>");
    return 2;
  }
  let text;
  try {
    text = await readFile(filename, "utf8");
  } catch (error) {
    console.error(`無法讀取檔案：${error.code || error.message}`);
    return 2;
  }
  const { incoming, errors } = inspectImport(text);
  if (errors.length) {
    console.error(JSON.stringify({ valid: false, errors }, null, 2));
    return 1;
  }
  if (incoming.version !== 8) {
    console.error(JSON.stringify({
      valid: false,
      errors: [{ path: "version", message: "此工具驗證共用 v8 範本；舊版請使用網站相容匯入入口。" }],
    }, null, 2));
    return 1;
  }
  const { counts, days } = summarizeImport(incoming.records, incoming);
  console.log(JSON.stringify({ valid: true, version: incoming.version, counts, days }, null, 2));
  return 0;
}

process.exitCode = await main();
