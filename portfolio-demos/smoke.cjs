// Run against Vercel or a local server serving the complete portfolio build.
const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const {chromium} = require(require.resolve('playwright-core', {paths:[__dirname + '/../pharmacount']}));
const origin = new URL(process.argv[2] || 'http://127.0.0.1:3000').origin;
const fullApp = '/pharmacalc/day-du.html';
const projects = [
  [fullApp, 'Drug lookup', 'pharmacalc'],
  ['/demos/pharmadesk/', 'Gộp phiếu', 'case-study'],
  ['/demos/lich-cong-tac/', 'Lịch công tác', 'pharmacy-schedule'],
  ['/demos/kiem-ke/', 'PharmaCount', 'pharmacy-schedule'],
  ['/demos/kiem-ke-tt/', 'Kiểm kê hằng ngày', 'pharmacy-schedule'],
];

async function openLibrary(page, count) {
  const stats = page.locator('.library-stats button').first();
  await stats.getByText(count, {exact:true}).waitFor();
  await stats.click();
  await page.waitForSelector('.rx-row');
  assert((await page.innerText('.rx-intro')).includes(count));
}

async function checkPharmaCalc(page) {
  await page.waitForSelector('html[lang=en] [data-locale=en][aria-pressed=true]');
  assert.equal(await page.title(), 'PharmaCalc · Drug library and clinical pharmacy tools');
  assert.match(await page.innerText('.pc-intro'), /Not clinically validated/);
  assert.equal(await page.getAttribute('.pc-intro a', 'href'), '/portfolio?lang=en#pharmacalc');
  await page.click('.manage-pins');
  await page.click('.add-pins');
  await page.click('.picker-choice[data-pin-toggle="crcl"]');
  await page.click('.finish-pins');
  await page.locator('[data-pin-id="crcl"] [data-grab]').press('Home');
  await page.reload();
  await page.waitForSelector('.pinned-list [data-pin-id="crcl"]:first-child');
  await openLibrary(page, '1,825');
  await page.fill('.rx-search input', 'Vancocin');
  await page.locator('.rx-row').filter({hasText:'Vancomycin'}).first().click();
  await page.locator('.mg-quick-tools .mg-all').click();
  await page.fill('.mg-search input', 'renal');
  await page.locator('.mg-directory section button').first().click();
  assert.match(await page.innerText('.mg-detail'), /renal/i);
  await page.click('.oe-trigger button');
  assert.match(await page.inputValue('.oe-composer textarea'), /vancomycin/i);
  assert.match(await page.innerText('.oe-composer'), /PharmaCalc does not send/);
  assert.equal(await page.getAttribute('.oe-composer .oe-ask', 'href'), 'https://www.openevidence.com/');
  assert.equal(await page.getAttribute('.oe-composer .oe-ask', 'referrerpolicy'), 'no-referrer');
  await page.keyboard.press('Escape');
  await page.click('[data-locale=vi]');
  const icu = page.locator('html[lang=vi] .lab-dock').getByRole('button', {name:'Sổ tay ICU'});
  await icu.waitFor();
  assert.equal(await page.title(), 'PharmaCalc · Tra thuốc và công cụ dược lâm sàng');
  assert.match(await page.innerText('.pc-intro'), /Chưa thẩm định lâm sàng/);
  await icu.click();
  await page.waitForSelector('.icu-drawer[open] .shortcut-ibcc');
  assert.match(await page.innerText('.shortcut-learning'), /86 ca mô phỏng/);
  assert.match(await page.innerText('.shortcut-pcc'), /PulmCritCare/);
  assert.match(await page.innerText('body'), /Thang điểm lâm sàng/);
  await page.keyboard.press('Escape');
  for (const [tab, result] of [['crcl','54,7'],['tdm','523,7'],['colistin','54,666']]) {
    await page.click('.lab-plus');
    await page.locator('.launcher-row').filter({has: page.locator('[data-pin-toggle="' + tab + '"]')}).locator('.pin-link').first().click();
    await page.waitForSelector('.page-' + tab);
    await page.locator('button').filter({hasText:'Dùng ví dụ'}).first().click();
    await page.locator('button[type="submit"], form button.primary, button.calc-btn').first().click();
    const checkResult = value => document.querySelector('main').innerText.includes(value);
    await page.waitForFunction(checkResult, result);
    await page.click('[data-locale=en]');
    await page.waitForFunction(checkResult, result.replace(',', '.'));
    await page.click('[data-locale=vi]');
    await page.waitForFunction(checkResult, result);
  }
}

async function checkLibraryFallback(browser) {
  const page = await browser.newPage({viewport:{width:390,height:854},serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Reproduce the older WebView and an unavailable catalog request on first visit.
  await page.addInitScript(() => {
    delete AbortSignal.prototype.throwIfAborted;
    delete Array.prototype.at;
  });
  await page.route('**/pharmacalc/*.json', route => route.abort());
  await page.goto(origin + '/pharmacalc/?lang=vi');
  await openLibrary(page, '1.825');
  await page.click('.pc-intro a');
  await page.click('dialog[open][data-project="pharmacalc"] a.run');
  await page.waitForURL(origin + fullApp + '?lang=vi');
  await openLibrary(page, '1.825');
  await page.fill('.rx-search input','Vancocin');
  await page.locator('.rx-row').first().click();
  await page.waitForSelector('.mg-quick');
  assert.match(await page.innerText('.rx-title h2'), /Vancomycin/i);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Embedded catalog and portable monographs passed with JSON requests blocked');
}

async function checkPickingList(page) {
  const merge = page.locator('.toolbar').getByRole('button', {name:'Gộp phiếu', exact:true});
  assert.deepEqual(await page.locator('nav button:not(#collapse)').evaluateAll(buttons =>
    buttons.map(button => button.getAttribute('aria-label'))),
  ['Gộp phiếu', 'Báo cáo ABC/VEN', 'Tương tác thuốc', 'TDM', 'Báo cáo ADR']);
  await page.waitForSelector('nav [aria-current=page][aria-label="Gộp phiếu"]');
  async function verify(ward, totals, warnings) {
    await merge.click();
    assert.equal(await page.innerText('#output h2'), 'Phiếu tổng · Khoa ' + ward);
    const rows = await page.locator('#output tbody tr').evaluateAll(nodes =>
      nodes.map(row => [...row.cells].map(cell => cell.innerText)));
    assert.equal(rows.length, Object.keys(totals).length);
    assert.deepEqual(Object.fromEntries(rows.map(row => [row[0], Number(row[3])])), totals);
    assert.deepEqual(Object.fromEntries(rows.filter(row => row[4]).map(row => [row[0], row[4]])), warnings);
  }
  const ceftriaxon = 'LASA · Dễ nhầm với Cefotaxim 1 g (DM08)';
  const cefotaxim = 'LASA · Dễ nhầm với Ceftriaxon 1 g (DM02)';
  await verify('Hồi sức', {DM02:8, DM03:12, DM05:12, DM06:20, DM07:8, DM08:5},
    {DM02:ceftriaxon, DM08:cefotaxim});
  // Omitting the third request changes the totals but the other LASA drug still gets a warning.
  await page.locator('.files input').nth(2).uncheck();
  await verify('Hồi sức', {DM02:8, DM03:12, DM05:12, DM06:16, DM07:8}, {DM02:ceftriaxon});
  await page.selectOption('#folder', {label:'Nội tổng hợp'});
  await verify('Nội tổng hợp', {DM01:50, DM05:3, DM06:20, DM07:4}, {});
  await page.selectOption('#folder', {label:'Ngoại'});
  await verify('Ngoại', {DM01:16, DM02:9, DM04:3, DM05:9, DM06:30}, {DM02:ceftriaxon});
  assert.equal(await page.locator('#run-list button').count(), 4);
  await page.getByRole('button', {name:'Bỏ chọn'}).click();
  assert(await merge.isDisabled());
  assert.equal(await page.locator('#output').count(), 0);
}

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
  for (const selector of ['#work .all-projects', '#contact .github-contact']) {
    assert.equal(await page.getAttribute(selector, 'href'), 'https://github.com/nhatlong12311?tab=repositories');
  }
  assert.match(await page.innerText('.intro'), /nghiên cứu khoa học/);
  assert.doesNotMatch(await page.textContent('.intro'), /vancomycin/i);
  assert.equal(await page.locator('.duties li').count(), 6);
  assert.match(await page.innerText('#plan-2027'), /kháng sinh dự phòng/);
  assert.match(await page.innerText('#plan-2027'), /ngoài ICU/);
  assert.doesNotMatch(await page.textContent('#profile'), /Trừ tổng|Kiểm kê TT/i);
  assert.equal(await page.locator('a[href="#workspace"], a[href^="tel:"]').count(), 0);
  assert.equal(await page.getAttribute('link[rel="canonical"]', 'href'), 'https://long-pharmadesk.vercel.app/portfolio');
  await page.goto(origin + '/portfolio#contact');
  await page.waitForSelector('header a[href="#contact"][aria-current="location"]', {state:'attached'});
  await page.goto(origin + '/portfolio#work');
  const links = page.locator('#clinical-tools .app-links a');
  assert.deepEqual(await links.evaluateAll(nodes => nodes.map(a => a.pathname)), projects.map(p => p[0]));
  const launches = page.locator('.card.calc a.launch, #clinical-tools a[href*="/pharmacalc/"], dialog.calc a.run');
  const checkLaunchLinks = async lang => {
    const expected = origin + fullApp + '?lang=' + lang;
    assert.deepEqual(await launches.evaluateAll(items => items.map(a => a.href)), [expected, expected, expected]);
  };
  await checkLaunchLinks('vi');
  assert.match(await page.innerText('#clinical-tools a[href="/demos/kiem-ke-tt/"]'), /Kiểm kê hằng ngày/);
  await page.click('[data-filter="demo"]');
  assert.equal(await page.locator('.cards article:visible').count(), 2);
  assert.equal(await page.textContent('#filter-result'), '2 dự án');
  await page.click('[data-filter="all"]');
  await page.click('a[href="#vanco"]');
  const study = page.locator('dialog[open][data-project="vanco"]');
  assert.match(await study.innerText(), /T24/);
  assert.equal(await study.locator('#stopCriteria li').count(), 4);
  assert.equal(await study.locator('a, input').count(), 1);
  assert.equal(await study.locator('a#protocolLink').getAttribute('href'), '/de-cuong-vancomycin/');
  await page.click('#protocolLink');
  await page.waitForURL(origin + '/de-cuong-vancomycin/');
  assert.equal(await page.locator('article section').count(), 14);
  assert.equal(await page.locator('article table').count(), 5);
  assert.equal(await page.locator('#tieu-chi .criterion').count(), 4);
  assert.match(await page.innerText('#tieu-chi'), /sàng lọc mũi âm tính đơn độc chưa đủ/);
  await page.click('.quick a[href="#tieu-chi"]');
  await page.waitForFunction(() => document.getElementById('jump').value === 'tieu-chi');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('a[download]')]);
  assert.equal(await file.failure(), null);
  assert.equal(file.suggestedFilename(), 'de-cuong-vancomycin-icu.pdf');
  assert.equal((await readFile(await file.path())).subarray(0,5).toString(), '%PDF-');
  await page.click('header .return');
  await study.waitFor();
  await page.keyboard.press('Escape');
  await page.click('[data-lang="en"]');
  assert.equal(await page.getAttribute('.study-link','href'), '/de-cuong-vancomycin/?lang=en');
  await checkLaunchLinks('en');
  assert.equal(await page.innerText('#future-title'), 'Future projects');
  assert.equal(await page.locator('#future article').count(), 4);
  for (const [i, [path, title, project]] of projects.entries()) {
    await links.nth(i).click();
    await page.waitForURL(origin + path + (project === 'pharmacalc' ? '?lang=en' : ''));
    await page.getByText(title, {exact:false}).first().waitFor({state:'attached'});
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path);
    if (project === 'pharmacalc') {
      assert.equal(await page.locator('script[id^="rx-"]').count(), 116);
      await checkPharmaCalc(page);
    } else {
      assert.equal(await page.locator('input[type=file], input[type=email]').count(), 0);
      assert.match(await page.innerText('body'), /demo|giả lập/i);
    }
    await page.locator('a[href="/portfolio#' + project + '"]:visible').first().click();
    await page.waitForSelector('dialog[open][data-project="' + project + '"]');
    await page.keyboard.press('Escape');
  }
  await page.click('.desk h3 a');
  assert.equal(await page.locator('#case-modules button').count(), 5);
  for (const [name, key] of Object.entries({abc:'abc', tdm:'tdm', adr:'adr', interaction:'ttt', aggregate:'gop'})) {
    await page.click('#case-modules [aria-controls="' + name + '"]');
    assert.equal(await page.locator('#deskDemo').evaluate(link => link.href), origin + '/demos/pharmadesk/?module=' + key);
  }
  await page.click('#deskDemo');
  await page.waitForURL(origin + '/demos/pharmadesk/?module=gop');
  await checkPickingList(page);
  await page.goto(origin + '/demos/pharmadesk/?module=tru');
  await page.waitForSelector('nav [aria-current=page][aria-label="Gộp phiếu"]');
  assert.equal(await page.locator('#folder').inputValue(), '0');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Portfolio links, clinical examples and demos passed at ' + width + 'px');
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'});
  try {
    for (const width of [1440,390]) await check(browser, width);
    await checkLibraryFallback(browser);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
