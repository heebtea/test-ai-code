import { affectedImportDates, planImport, summarizeImport } from './import-preflight.js';

const add = (parent, tag, text) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
};
const labels = {
  added: '新增', corrected: '補正', unchanged: '相同', eligible: '可補正',
  conflict: '衝突', skipped: '已刪除',
};
const fmt = (value, unit) => value == null ? '無已確認數值' : value.toLocaleString('zh-TW') + (unit ? ' ' + unit : '');
function metrics(day) {
  const detail = (name, d, unit) => [
    name, fmt(d.value, unit),
    [
      d.pending ? d.pending + ' 筆未完成／未確認' : '',
      d.unknown ? d.unknown + ' 筆數值未知' : '',
      d.excluded ? d.excluded + ' 筆排除' : '',
      ...(d.warnings ?? []),
    ].filter(Boolean).join('；'),
  ];
  const s = day.spending;
  return [
    ['已確認淨支出', fmt(s.net, 'NT$'), [
      '支出 ' + fmt(s.purchase, 'NT$'), '退款 ' + fmt(s.refund, 'NT$'), '回補 ' + fmt(s.reimbursement, 'NT$'),
      s.unknown ? s.unknown + ' 筆金額未知' : '', s.pending ? s.pending + ' 筆未付款或付款日未知' : '',
    ].filter(Boolean).join('；')],
    detail('白開水（已飲用）', day.water, 'mL'),
    detail('其他飲品（已飲用）', day.beverage, 'mL'),
    detail('咖啡（已飲用）', day.coffee, 'mL'),
    detail('已飲用合計', day.liquids, 'mL'),
    detail('睡眠', day.sleep, '分鐘'),
    detail('活動', day.activity, '步'),
    detail('餐點（本人已食用）', day.meal, '餐'),
    detail('日照', day.sunlight, '分鐘'),
  ];
}
function choices(dialog) {
  const actions = add(dialog, 'div');
  actions.className = 'dialog-actions';
  const cancel = add(actions, 'button', '取消');
  cancel.id = 'no';
  cancel.type = 'button';
  cancel.onclick = () => dialog.close();
  return { actions, cancel };
}
export function showImportPreview(dialog, { incoming, errors, current, syncState, names, selectedDate, onConfirm }) {
  dialog.replaceChildren();
  add(dialog, 'h2', 'JSON 匯入預覽').id = 'confirm-title';
  if (errors.length) {
    add(dialog, 'p', '發現 ' + errors.length + ' 個問題，整份檔案未匯入。請修正後重新選檔。');
    const issueText = add(dialog, 'pre', errors.map((e) => e.path + '：' + e.message).join('\n'));
    issueText.className = 'json-import-notes';
    issueText.tabIndex = 0;
    choices(dialog);
    dialog.showModal();
    return;
  }

  const status = add(dialog, 'p');
  status.setAttribute('role', 'status');
  const { counts } = summarizeImport(incoming.records, current, []);
  const categories = add(dialog, 'ul');
  categories.className = 'day-category-counts';
  for (const [type, count] of Object.entries(counts))
    add(categories, 'li', names[type] + ' ' + count + ' 筆');

  const initial = planImport(current, incoming, syncState);
  let approve;
  if (initial.counts.eligible) {
    add(dialog, 'p', '補正會用匯入的完整紀錄取代同 ID 舊版，不會新增第二筆。建議先匯出備份；未勾選時保留本機。');
    const label = add(dialog, 'label');
    label.className = 'json-import-optin';
    approve = add(label, 'input');
    approve.type = 'checkbox';
    approve.id = 'import-apply-corrections';
    add(label, 'span', '套用 ' + initial.counts.eligible + ' 筆較新的同 ID 補正');
  }
  const changedDetails = add(dialog, 'details');
  add(changedDetails, 'summary', '查看未新增項目與補正差異');
  const notes = add(changedDetails, 'pre');
  notes.className = 'json-import-notes';
  notes.tabIndex = 0;

  const days = affectedImportDates(initial.entries.flatMap(({ incoming: r, old }) => old ? [r, old] : [r]));
  const dateLabel = add(dialog, 'label', '預覽日期 ');
  const daySelect = add(dateLabel, 'select');
  daySelect.id = 'import-preview-date';
  for (const day of days) add(daySelect, 'option', day).value = day;
  if (days.includes(selectedDate)) daySelect.value = selectedDate;
  dateLabel.hidden = !days.length;
  const statList = add(dialog, 'dl');
  statList.className = 'json-import-metrics';
  const issue = add(dialog, 'p');
  issue.className = 'error';
  issue.setAttribute('role', 'alert');
  const { actions, cancel } = choices(dialog);
  const yes = add(actions, 'button', '確認匯入');
  yes.type = 'button';
  yes.id = 'yes';

  let plan;
  function drawStats() {
    statList.replaceChildren();
    if (!daySelect.value) return;
    const date = daySelect.value;
    const [before, after] = [current, plan.data].map((data) => metrics(summarizeImport([], data, [date]).days[0]));
    after.forEach(([name, value, extra], i) => {
      add(statList, 'dt', name);
      const dd = add(statList, 'dd', before[i][1] + ' → ' + value);
      if (extra) add(dd, 'small', extra);
    });
  }
  function drawPlan() {
    plan = approve?.checked ? planImport(current, incoming, syncState, true) : initial;
    const { added, corrected, unchanged, conflict, eligible, skipped } = plan.counts;
    status.textContent = `檔案 ${incoming.records.length} 筆：新增 ${added} 筆、補正 ${corrected} 筆、相同 ${unchanged} 筆、衝突 ${conflict} 筆（保留本機）、未套用補正 ${eligible} 筆、略過 ${skipped} 筆已刪除的紀錄。`;
    const nonAdded = plan.entries.filter((entry) => entry.state !== 'added');
    changedDetails.hidden = !nonAdded.length;
    notes.textContent = nonAdded.map(({ incoming: r, old, state, reason }) => {
      const header = `${r.id}（${names[r.type]}）｜${labels[state]}：${reason}`;
      if (state !== 'eligible' && state !== 'corrected') return header;
      const keys = [...new Set([...Object.keys(old), ...Object.keys(r)])];
      return [header, ...keys.filter((key) => JSON.stringify(old[key]) !== JSON.stringify(r[key]))
        .map((key) => `  ${key}：${JSON.stringify(old[key]) ?? '未提供'} → ${JSON.stringify(r[key]) ?? '未提供'}`)].join('\n');
    }).join('\n');
    drawStats();
  }
  if (approve) approve.onchange = drawPlan;
  daySelect.onchange = drawStats;
  yes.onclick = async () => {
    const approved = Boolean(approve?.checked);
    if (yes.disabled) return;
    yes.disabled = cancel.disabled = true;
    if (approve) approve.disabled = true;
    try {
      await onConfirm(approved, plan);
      if (dialog.isConnected && dialog.open) dialog.close();
    } catch (e) {
      issue.textContent = '未儲存：' + e.message;
    } finally {
      yes.disabled = cancel.disabled = false;
      if (approve) approve.disabled = false;
    }
  };
  drawPlan();
  dialog.showModal();
}
