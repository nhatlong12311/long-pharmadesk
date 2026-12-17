// Open the built Vercel output with a local HTTP server, then pass its origin here.
const assert = require('node:assert/strict');
const {chromium} = require(require.resolve('playwright-core', {paths:[__dirname + '/../pharmacount']}));
const origin = new URL(process.argv[2] || 'http://127.0.0.1:3000').origin;
const projects = [
  ['/pharmacalc/', 'Tra cứu thuốc', 'pharmacalc'],
  ['/demos/pharmadesk/', 'Tổng hợp phiếu', 'case-study'],
  ['/demos/lich-cong-tac/', 'Lịch công tác', 'pharmacy-schedule'],
  ['/demos/kiem-ke/', 'PharmaCount', 'pharmacy-schedule'],
  ['/demos/kiem-ke-tt/', 'Kiểm kê hằng ngày', 'pharmacy-schedule'],
];

async function check(browser, width) {
  const page = await browser.newPage({viewport:{width, height:900}, reducedMotion:'reduce'});
  const errors = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', request => {
    if (request.method() !== 'GET' || /^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) {
      errors.push(request.url());
    }
  });
  await page.goto(origin + '/portfolio');
  const links = page.locator('#clinical-tools .app-links a');
  assert.deepEqual(await links.evaluateAll(nodes => nodes.map(a => a.getAttribute('href'))), projects.map(p => p[0]));
  await page.click('[data-filter="demo"]');
  assert.equal(await page.locator('.cards article:visible').count(), 2);
  await page.click('[data-filter="all"]');
  await page.click('a[href="#vanco"]');
  assert.match(await page.innerText('dialog[open]'), /T24/);
  assert.equal(await page.locator('dialog[open] a, dialog[open] input').count(),0);
  await page.keyboard.press('Escape');
  await page.click('[data-lang="en"]');
  assert.equal(await page.innerText('#future-title'), 'Future projects');
  assert.equal(await page.locator('#future article').count(), 4);
  for (const [i, [path, title, project]] of projects.entries()) {
    await links.nth(i).click();
    await page.waitForURL(origin + path);
    await page.getByText(title, {exact:false}).first().waitFor({state:'attached'});
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path);
    if (path === '/pharmacalc/') {
      await page.click('[aria-label="Mở sổ tay ICU"]');
      assert.match(await page.innerText('body'), /Thang điểm lâm sàng/);
      await page.keyboard.press('Escape');
      for (const [tab, result] of [['crcl','54,7'],['tdm','523,7'],['colistin','54,666']]) {
        await page.click('nav a[href="#' + tab + '"]');
        await page.locator('button').filter({hasText:'Dùng ví dụ'}).first().click();
        await page.locator('button[type="submit"], form button.primary, button.calc-btn').first().click();
        await page.waitForFunction(value => document.querySelector('main').innerText.includes(value), result);
      }
    } else {
      assert.equal(await page.locator('input[type=file], input[type=email]').count(), 0);
      assert.match(await page.innerText('body'), /demo|giả lập/i);
    }
    await page.locator('a[href="/portfolio#' + project + '"]:visible').first().click();
    await page.waitForSelector('dialog[open][data-project="' + project + '"]');
    await page.keyboard.press('Escape');
  }
  await page.click('.desk h3 a');
  for (const [name, key] of Object.entries({abc:'abc', tdm:'tdm', adr:'adr', interaction:'ttt', aggregate:'gop', subtract:'tru'})) {
    await page.click('#case-modules [aria-controls="' + name + '"]');
    assert.equal(await page.locator('#deskDemo').evaluate(link => link.href), origin + '/demos/pharmadesk/?module=' + key);
  }
  await page.click('#deskDemo');
  await page.waitForSelector('nav [aria-current=page][aria-label="Trừ tổng"]');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Portfolio links, clinical examples and demos passed at ' + width + 'px');
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'});
  try {
    for (const width of [1440,390]) await check(browser, width);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
