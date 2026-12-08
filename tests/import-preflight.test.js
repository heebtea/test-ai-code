import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { validate } from '../src/data.js';
import { affectedImportDates, inspectImport, planImport, summarizeImport } from '../src/import-preflight.js';

const file = readFileSync(new URL('../examples/lite-v8.template.json', import.meta.url), 'utf8');
const template = () => JSON.parse(file);
const day = '2030-04-15';
const oldTime = '2030-04-15T01:00:00Z';
const newTime = '2030-04-16T01:00:00Z';
const inspect = (records, version = 8) => inspectImport(JSON.stringify({version, records}));

it('validates the public template and uses the same figures as the dashboard', () => {
  const { incoming, errors } = inspectImport(file);
  expect(errors).toEqual([]);
  expect(validate(incoming)).toEqual(template());
  const result = summarizeImport(incoming.records, incoming);
  for (const type of ['spending','water','beverage','coffee','sleep','activity','meal','sunlight'])
    expect(result.counts[type]).toBe(1);
  expect(result.days[0]).toMatchObject({
    date: day, spending: { net: 194, purchase: 194 }, water: { value: 650 },
    beverage: { value: null, pending: 1 }, coffee: { value: 230 },
    liquids: { value: 880, pending: 1 }, sleep: { value: 420 },
    activity: { value: 6200, extra: { minutes: { value: 38 } } },
    meal: { value: 1, extra: { family: { value: 1 } } }, sunlight: { value: 16 },
  });
});

it('identifies field paths across rows; refuses partial import, null rows and duplicate IDs', () => {
  const records = template().records;
  records[1].amount = 0;
  records[2].status = '喝完';
  records[2].volume = '650';
  records[3].ml = 370;
  records[4].steps = -1;
  records.push(records[5], null);
  const { incoming, errors } = inspect(records);
  expect(incoming).toBeNull();
  expect(errors.map(e => e.path)).toEqual(expect.arrayContaining([
    'records[1].payment／amount', 'records[2].status', 'records[2].volume',
    'records[3].ml', 'records[4].steps', 'records[10].id', 'records[11]',
  ]));
  expect(inspectImport('{bad').incoming).toBeNull();
  expect(inspectImport('{"version":8,"records":[],"date":"2030-01-01"}').errors[0].path).toBe('date');
  expect(inspect([{ id: 'old', date: day, type: 'water', status: '已飲用', volume: 350, note: '', time: '' }], 2).errors).toEqual([]);
});

it('requires verified newer same-type corrections plus explicit opt-in, never duplicates or resurrects', () => {
  const current = template();
  const old = current.records.find(r => r.type === 'spending');
  old.updatedAt = oldTime;
  const incoming = {version: 8, records: [
    {...old, correctedAt: newTime, amount: 96},
    {...current.records[2], id: 'tombstone', correctedAt: newTime},
    {...current.records[3], note: '新版但不是補正', updatedAt: newTime},
    {...current.records[0], id: current.records[9].id, correctedAt: newTime},
  ]};
  const sync = {dayDeletions: {tombstone: {}}};
  const normal = planImport(current, incoming, sync);
  expect(normal.counts).toMatchObject({eligible: 1, skipped: 1, conflict: 2});
  expect(normal.data).toBe(current);
  const corrected = planImport(current, incoming, sync, true);
  expect(corrected.counts).toMatchObject({corrected: 1, added: 0});
  expect(corrected.data.records).toHaveLength(current.records.length);
  expect(current.records.find(r => r.id === old.id).amount).toBe(78);
  expect(summarizeImport(incoming.records, corrected.data).days[0].spending.net).toBe(212);
  expect(planImport(corrected.data, incoming, sync, true).counts.unchanged).toBe(1);
  expect(planImport(current, {version: 8, records:[{...old, correctedAt: oldTime, amount: 999}]}, {}, true).counts.conflict).toBe(1);
});

it('attributes payments and reversals by transaction date, including both dates of a correction', () => {
  const prev = '2030-04-14';
  const next = '2030-04-16';
  const current = template();
  const existing = current.records[5];
  const nextRecord = {...existing, paymentDate: next, correctedAt: newTime};
  const incoming = {version: 8, records:[
    nextRecord,
    {...existing, id:'refund', date:prev, paymentDate:next, amount:10, transactionKind:'refund'},
    {...existing, id:'credit', paymentDate:next, amount:2, transactionKind:'reimbursement'},
    {...existing, id:'pending', paymentDate:null, amount:999, status:'未付款'},
    {...current.records[4], id:'same-interval'},
  ]};
  const result = planImport(current, incoming, {}, true);
  const dates = affectedImportDates([existing, ...incoming.records]);
  expect(dates).toEqual([prev, day, next]);
  const { days } = summarizeImport(incoming.records, result.data, dates);
  expect(days[1].spending).toMatchObject({net:116, pending:2});
  expect(days[1].activity).toMatchObject({value:null, excluded:2});
  expect(days[2].spending).toMatchObject({net:66, purchase:78, refund:10, reimbursement:2});
});

it('runs the documented offline CLI and fails on invalid files', () => {
  const pass = spawnSync(process.execPath, ['scripts/validate-lite-v8.mjs','examples/lite-v8.template.json'], { encoding:'utf8' });
  expect(pass.status).toBe(0);
  expect(JSON.parse(pass.stdout).days[0].liquids.value).toBe(880);
  const fail = spawnSync(process.execPath, ['scripts/validate-lite-v8.mjs','package.json'], { encoding:'utf8' });
  expect(fail.status).toBe(1);
  expect(JSON.parse(fail.stderr).errors.map(e=>e.path)).toContain('records');
});
