// Run with "node smoke.cjs <built-demo-directory>" after npm ci --prefix pharmacount.
const {chromium} = require(require.resolve('playwright-core', {paths:[__dirname + '/../../pharmacount']}));
const path = require('node:path');
const assert = require('node:assert/strict');
const base = 'https://local.invalid/kiem-ke/';
const directory = path.resolve(process.argv[2]);

async function exercise(browser, width) {
  const page = await browser.newPage({viewport:{width, height:900}, isMobile:width<600, hasTouch:width<600});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Fulfil only this build's own static assets. Auth query strings must be inert.
  await page.route('**/*', route => {
    const url = route.request().url(), name = path.basename(new URL(url).pathname);
    if (!url.startsWith(base) || !['index.html','demo.css','theme.css','demo.js'].includes(name)) {
      errors.push(url);
      return route.abort();
    }
    return route.fulfill({path:path.join(directory, name)});
  });
  await page.addInitScript(() => { window.print = () => { window.didPrint = true }; });
  await page.goto(base + 'index.html?guest=synthetic&join=synthetic');
  await page.evaluate(() => {
    localStorage.setItem('pharmacount-v1', 'other-local-state');
    sessionStorage.setItem('pharmacount-pending-draft-v1', 'other-draft');
  });
  await page.reload();
  assert.equal(await page.locator('input[type=file], input[type=email]').count(), 0);
  assert.equal(await page.textContent('#sDone'), '11');
  assert.equal(await page.textContent('#sDiff'), '5');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.click('#demoPreview');
  await page.waitForSelector('#export.active');
  await page.click('[data-tab="dashboard"]');
  await page.click('#openCount');
  await page.selectOption('#statusFilter', 'pending');
  await page.selectOption('#groupFilter', 'Kháng sinh');
  assert.equal(await page.locator('#results button[data-i]').count(), 1);
  await page.click('#results button[data-i]');
  await page.fill('#qty-0','3');
  await page.click('#qty-1');
  await page.click('#openCalculator');
  for (const key of ['2','*','3']) await page.click('[data-calc="' + key + '"]');
  await page.click('#applyCalculator');
  assert.equal((await page.textContent('#actual')).trim(), '36 lọ');
  await page.click('#confirm');
  await page.waitForSelector('#editor', {state:'hidden'});
  assert.equal(await page.textContent('#sDone'), '12');
  await page.click('[data-tab="review"]');
  await page.fill('#nxtSearch', 'vanco');
  await page.click('#nxtResults .nxt-open');
  await page.fill('#qty-1','8');
  await page.click('#confirm');
  await page.waitForSelector('#review.active');
  assert.equal(await page.textContent('#sDiff'), '4');
  await page.click('[data-tab="history"]');
  assert.equal(await page.locator('#historyRows > *').count(), 13);
  async function download(id) {
    const [file] = await Promise.all([page.waitForEvent('download'),page.click(id)]);
    assert.match(file.suggestedFilename(), /^PharmaCount_demo_.*\.csv$/);
    assert.equal(await file.failure(), null);
  }
  await download('#exportHistory');
  await page.click('[data-tab="export"]');
  assert.equal(await page.locator('#demoTable tbody tr').count(), 15);
  await page.click('#demoPrint');
  assert.ok(await page.evaluate(() => window.didPrint));
  await download('#demoDownload');
  await page.reload();
  assert.equal(await page.textContent('#sDone'),'12');
  page.once('dialog', d => d.accept());
  await Promise.all([page.waitForEvent('load'),page.click('#demoReset')]);
  assert.equal(await page.textContent('#sDone'),'11');
  assert.deepEqual(await page.evaluate(() => [
    localStorage.getItem('pharmacount-v1'),sessionStorage.getItem('pharmacount-pending-draft-v1'),
    sessionStorage.getItem('portfolio-pharmacount-v1')
  ]), ['other-local-state','other-draft',null]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Passed at ' + width + 'px');
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'});
  try {
    for (const width of [1440,390,320]) await exercise(browser, width);
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1;});
