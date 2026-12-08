import {
  RECORD_VERSIONS, allowedRecordKeys, cashflow, fields, liquidIntake, statuses,
  sum, transactionDate, types, validDate, validate,
} from './data.js';
import { metricDay } from './metric-model.js';
import { equal, isDeletedLocally } from './private-sync.js';

const recordTypes = [...types, 'draft'];
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const validId = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
const validTime = (v) => typeof v === 'string' && (v === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
const cap = 10000000;

export function inspectImport(text) {
  const errors = [];
  const add = (path, message) => errors.push({ path, message });
  const result = (incoming = null) => ({ incoming: errors.length ? null : incoming, errors });
  if (typeof text !== 'string' || text.length > cap) {
    add('$', '備份過大，請分成較小的檔案（上限 10 MB）。');
    return result();
  }
  let value;
  try { value = JSON.parse(text); }
  catch { add('$', 'JSON 格式無效。'); return result(); }
  if (!object(value)) { add('$', '須為包含 version、records 的物件。'); return result(); }
  const { version, records } = value;
  const validVersion = RECORD_VERSIONS.includes(version);
  if (!validVersion) add('version', '須為 2–8 的整數（新日檔請用 8）。');
  Object.keys(value).filter((k) => !['version', 'records'].includes(k))
    .forEach((k) => add(k, k === 'format' ? '完整備份請用「還原完整／舊版備份」。' : '日檔頂層只接受 version、records。'));
  if (!Array.isArray(records) || records.length > 10000) {
    add('records', '須為陣列，最多 10,000 筆。');
    return result();
  }
  const seen = new Map();
  records.forEach((r, i) => {
    const path = 'records[' + i + ']';
    const field = (key, reason) => add(path + '.' + key, reason);
    if (!object(r)) { add(path, '每筆紀錄須為物件。'); return; }
    const n = errors.length;
    if (!validId(r.id)) field('id', '必填，1–100 個英數字、底線或連字號。');
    if (!validDate(r.date) && !(r.type === 'draft' && r.date === '')) field('date', '須為有效的 YYYY-MM-DD。');
    if (!recordTypes.includes(r.type)) field('type', '不支援的類別：' + recordTypes.join('、') + '。');
    else {
      if (!statuses[r.type].includes(r.status)) field('status', '可用狀態：' + statuses[r.type].join('、') + '。');
      const keys = allowedRecordKeys(r.type);
      for (const k of Object.keys(r)) if (!keys.includes(k)) field(k, '該類別不接受此欄位。');
      for (const [k, max] of Object.entries(fields[r.type])) {
        const v = r[k];
        if (v === null) continue;
        const ok = Number.isFinite(v) && v >= 0 && v <= max &&
          (k === 'amount' ? Math.abs(v * 100 - Math.round(v * 100)) <= 0.00001 : Number.isInteger(v));
        if (!ok) field(k, '必填；未知填 null，否則填 0–' + max + ' 的' + (k === 'amount' ? '數字（最多兩位小數）' : '整數') + '。');
      }
      if (['beverage', 'meal'].includes(r.type)) {
        if (typeof r.name !== 'string' || !r.name.trim() || r.name.length > 100) field('name', '必填，最多 100 字。');
        if (![true, false, null].includes(r.paid)) field('paid', '須填 true、false 或 null。');
        if (r.paymentDate !== null && !validDate(r.paymentDate)) field('paymentDate', '須為實際付款日 YYYY-MM-DD 或 null。');
        if (r.type === 'meal' && r.orderDate !== null && !validDate(r.orderDate)) field('orderDate', '須為 YYYY-MM-DD 或 null。');
        for (const key of ['startTime', 'endTime']) if (!validTime(r[key])) field(key, '必填 HH:mm 或空字串。');
      }
    }
    if (typeof r.note !== 'string' || r.note.length > 500) field('note', '須為文字（可空白），最多 500 字。');
    if (!validTime(r.time)) field('time', '須為 HH:mm 或空字串。');
    if (errors.length === n) {
      try { validate({ version: validVersion ? version : 8, records: [r] }); }
      catch (e) {
        add(e.fields?.length ? path + '.' + e.fields.join('／') : path, e.message);
      }
    }
    if (validId(r.id)) {
      if (seen.has(r.id)) field('id', '同檔 ID 重複；首筆位於 records[' + seen.get(r.id) + ']。請只保留一個版本。');
      else seen.set(r.id, i);
    }
  });
  return result(value);
}

const stateTime = (r) => Math.max(...[r.updatedAt, r.correctedAt].map((v) => v === undefined ? -Infinity : Date.parse(v)));
export function planImport(current, incoming, syncState = {}, applyCorrections = false) {
  validate(incoming);
  const records = new Map(current.records.map((r) => [r.id, r]));
  const entries = [];
  for (const r of incoming.records) {
    const old = records.get(r.id);
    let state, reason;
    if (!old && isDeletedLocally(syncState, r.id)) {
      state = 'skipped'; reason = '本機或同步已標記刪除';
    } else if (!old) {
      state = 'added'; records.set(r.id, r);
    } else if (equal(old, r)) {
      state = 'unchanged'; reason = '同 ID 內容相同';
    } else if (old.type !== r.type) {
      state = 'conflict'; reason = '同 ID 類別不同，保留本機';
    } else if (!r.correctedAt || Date.parse(r.correctedAt) <= stateTime(old)) {
      state = 'conflict'; reason = '沒有較新的 correctedAt，保留本機';
    } else {
      state = applyCorrections ? 'corrected' : 'eligible';
      reason = applyCorrections ? '套用較新的同 ID 補正' : '可補正；未勾選時保留本機';
      if (applyCorrections) records.set(r.id, r);
    }
    entries.push({ incoming: r, old, state, reason });
  }
  const counts = Object.fromEntries(['added', 'unchanged', 'skipped', 'conflict', 'eligible', 'corrected']
    .map((state) => [state, entries.filter((e) => e.state === state).length]));
  const changed = counts.added + counts.corrected;
  const data = changed
    ? validate({ version: Math.max(incoming.version, current.version, 5), records: [...records.values()] })
    : current;
  return { entries, counts, data, changed };
}

export function affectedImportDates(records) {
  return [...new Set(records.flatMap((r) => [r.date, transactionDate(r)]).filter(validDate))].sort();
}

export function summarizeImport(fileRecords, data, dates = affectedImportDates(fileRecords)) {
  const counts = Object.fromEntries(recordTypes.map((type) => [type, 0]));
  for (const r of fileRecords) counts[r.type]++;
  const grouped = new Map(dates.map((d) => [d, []]));
  for (const r of data.records) {
    const paidOn = transactionDate(r);
    grouped.get(r.date)?.push(r);
    if (paidOn !== r.date) grouped.get(paidOn)?.push(r);
  }
  const days = dates.map((date) => {
    const records = grouped.get(date);
    const dataset = { records };
    const m = (type) => {
      const { value, extra, pending, unknown, excluded, warnings } = metricDay(dataset, date, type);
      return { value, extra, pending, unknown, excluded, warnings };
    };
    const { knownNet, totals, unknown } = cashflow(dataset, date);
    const liquids = liquidIntake(dataset, date);
    const sleeping = records.filter((r) => r.date === date && r.type === 'sleep');
    return {
      date,
      spending: { net: knownNet, purchase: totals.purchase.value, refund: totals.refund.value, reimbursement: totals.reimbursement.value, unknown, pending: m('spending').pending },
      water: m('water'), beverage: m('beverage'), coffee: m('coffee'),
      liquids: { value: liquids.value, pending: liquids.pending, unknown: liquids.unknown },
      sleep: sum(sleeping, 'minutes'), activity: m('activity'), meal: m('meal'), sunlight: m('sunlight'),
    };
  });
  return { counts, days };
}
