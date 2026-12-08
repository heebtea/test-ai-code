const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const baseline = process.env.LITE_BASELINE_DIR;
const url = baseline ? 'https://heebtea.github.io/test-ai-code/' : 'http://lite-test.local/test-ai-code/';
const bundle = baseline || 'dist';
const template = JSON.parse(fs.readFileSync('examples/lite-v8.template.json','utf8'));
const key = 'second-brain-lite-v2';
const upload = (page, value) => page.locator('#import').setInputFiles({ name:'synthetic-v8.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value)) });
(async () => {
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : process.env.CI ? {} : {channel:'chrome'}),
    headless:true,
  });
  try {
    const context = await browser.newContext({viewport:{width:390,height:844}, timezoneId:'Asia/Taipei'});
    await context.route('**/*', async route => {
      const request = new URL(route.request().url());
      if (request.origin !== new URL(url).origin) return route.abort();
      const relative = request.pathname.slice('/test-ai-code/'.length) || 'index.html';
      if (!/^(index\.html|assets\/[-a-zA-Z0-9_.]+)$/.test(relative)) return route.abort();
      return route.fulfill({path:path.join(bundle,relative)});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', err=>errors.push(err.message));
    await page.goto(url);
    const data = () => page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
    const all = () => page.locator('#confirm').innerText();
    const accept = async () => {
      await page.locator('#yes').click();
      await page.locator('#confirm').waitFor({state:'hidden'});
    };

    await upload(page, template);
    await page.locator('#confirm').waitFor();
    assert.equal(await data(),null);
    if (!baseline) {
      assert.match(await all(),/花費 1 筆/);
      assert.match(await all(),/194 NT\$/);
      assert.match(await all(),/880 mL/);
      assert.match(await all(),/6,200 步/);
      assert.match(await all(),/1 筆未完成／未確認/);
      assert.equal(await page.locator('#confirm').evaluate(d=>d.scrollWidth <= d.clientWidth),true);
      await page.locator('#no').click();
      assert.equal(await data(),null);
      await upload(page, template);
    }
    await accept();
    assert.equal((await data()).records.length,10);
    const corrected = structuredClone(template);
    corrected.records = [{...corrected.records[5],amount:96,correctedAt:'2030-04-16T01:00:00Z'}];
    await upload(page, corrected);
    await page.locator('#confirm').waitFor();
    if (baseline) {
      assert.match(await all(),/保留本機版本/);
      await accept();
      assert.equal((await data()).records.find(r=>r.id==='example-spending').amount,78);
      console.log('PASS downloaded production bundle: synthetic v8 accepted, same-ID correction keeps local record; ephemeral storage only');
      return;
    }

    assert.match(await all(),/194 NT\$ → 194 NT\$/);
    await accept();
    assert.equal((await data()).records.find(r=>r.id==='example-spending').amount,78);
    await upload(page, corrected);
    await page.locator('#import-apply-corrections').check();
    assert.match(await all(),/194 NT\$ → 212 NT\$/);
    await accept();
    assert.equal((await data()).records.length,10);
    assert.equal((await data()).records.find(r=>r.id==='example-spending').amount,96);
    await upload(page, corrected);
    assert.match(await all(),/相同 1 筆/);
    await accept();
    assert.equal((await data()).records.length,10);

    const invalid = structuredClone(template);
    invalid.records[2].volume = '650';
    invalid.records[4].status = '完成';
    await upload(page, invalid);
    await page.locator('#confirm').waitFor();
    assert.match(await all(), /records\[2\]\.volume/);
    assert.match(await all(), /records\[4\]\.status/);
    assert.equal(await page.locator('#yes').count(),0);
    assert.equal((await data()).records.find(r=>r.id==='example-spending').amount,96);
    await page.locator('#no').click();

    const next = structuredClone(corrected);
    next.records[0].correctedAt = '2030-04-17T01:00:00Z';
    await upload(page,next);
    await page.locator('#import-apply-corrections').check();
    await page.evaluate(k=>{
      const snapshot=JSON.parse(localStorage.getItem(k));
      snapshot.records.find(r=>r.id==='example-spending').amount=88;
      localStorage.setItem(k,JSON.stringify(snapshot));
    },key);
    await page.locator('#yes').click();
    await page.locator('#confirm .error').waitFor();
    assert.match(await page.locator('#confirm .error').innerText(), /未儲存/);
    assert.equal((await data()).records.find(r=>r.id==='example-spending').amount,88);
    assert.deepEqual(errors,[]);
    console.log('PASS mobile JSON import: previews all eight metrics, cancel, opt-in correction, repeat, invalid fields, stale snapshot');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
