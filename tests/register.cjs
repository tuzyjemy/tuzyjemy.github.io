// Run offline against a production build: node tests/register.cjs public
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(process.argv[2] || 'public');
const origin = 'https://tuzyjemy.pl';
const file = pathname => path.join(root, pathname, pathname.endsWith('/') ? 'index.html' : '');
const routes = {
  pl: '/orzeczenia/', ru: '/ru/resheniya-sudov/', uk: '/uk/rishennya-sudiv/',
  be: '/be/rashenni-sudou/', en: '/en/court-decisions/'
};
const searches = {
  pl: ['gdansk', 'Gdańsk'], ru: ['gdansk', 'Гданьск'], uk: ['gdansk', 'Ґданськ'],
  be: ['warszawa', 'Варшава'], en: ['warszawa', 'Warsaw']
};
const digits = s => Number(s.replace(/\D/g, ''));
const errors = [];

async function setup(browser, mode) {
  const page = await browser.newPage({ baseURL: origin, javaScriptEnabled: mode !== 'noscript',
    viewport: { width: mode === 'online' ? 1440 : 320, height: 850 } });
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin || (req.headers().referer || '').includes('TESTONLY')) {
      errors.push(req.resourceType() + ' unexpected URL or referrer');
      return route.abort();
    }
    if (mode === 'failed' && url.pathname.endsWith('.json')) return route.abort();
    return route.fulfill({ path: file(url.pathname) });
  });
  return page;
}

async function downloads(page) {
  const urls = await page.locator('.downloads a[download]').evaluateAll(links => links.map(a => a.pathname));
  assert.equal(urls.length, 2);
  const [csv, json] = urls.map(url => fs.readFileSync(file(url), 'utf8'));
  const data = JSON.parse(json);
  const rows = csv.trim().split(/\r?\n/);
  assert.equal(rows.length, data.items.length + 1);
  data.items.forEach((item, i) => {
    assert.deepEqual(rows[i + 1].split(','), [item.date, data.courts[item.court][0], item.sig, item.form,
      item.kind, item.nature, item.result, item.source, item.doc ? 'https://orzeczenia.nsa.gov.pl/doc/' + item.doc : '']);
  });
  return data;
}

async function check(browser) {
  const page = await setup(browser, 'online');
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async url => { window.copiedURL = url; } }
  }));
  await page.goto('/publikacje/?q=TESTONLY');
  await page.goto(routes.pl + '?ref=TESTONLY');
  await page.waitForSelector('#listing article');
  const data = await downloads(page);
  const byCourt = key => data.items.filter(item => item.court === key);
  const aliases = await page.locator('#orz-labels').evaluate(el => JSON.parse(el.textContent).courtAliases);
  const count = async () => digits(await page.locator('#total span').innerText());
  for (const [key, names] of Object.entries(data.courts)) {
    assert(aliases[key], key);
    const expected = byCourt(key).length;
    const facet = page.locator('[data-group="court"]');
    await facet.locator('summary').click();
    for (const token of [names[1], ...aliases[key].split(' ')]) {
      await facet.locator('.find input').fill(token);
      const visible = facet.locator('.choices label:visible input');
      assert.deepEqual(await visible.evaluateAll(nodes => nodes.map(n => n.value)), [key], token);
    }
    await facet.locator('summary').click();
    await page.locator('#query').fill(aliases[key].split(' ')[0]);
    assert.equal(await count(), expected, key);
  }

  for (const [locale, url] of Object.entries(routes)) {
    const [key, query] = searches[locale];
    await page.goto(url + '?ref=TESTONLY&utm_source=TESTONLY');
    await page.waitForSelector('#listing article');
    await page.locator('#query').fill(query);
    assert.equal(await count(), byCourt(key).length);
    await page.locator('[data-copy=selection]').click();
    const selection = await page.evaluate(() => window.copiedURL);
    assert.equal(selection, origin + url + '#q=' + encodeURIComponent(query));
    const first = page.locator('#listing article').first();
    const id = await first.getAttribute('id');
    await first.locator('.toggle').click();
    await first.locator('[data-copy]').click();
    const single = await page.evaluate(() => window.copiedURL);
    assert.equal(single, origin + url + '#id=' + id);
    await page.goto(single);
    await page.waitForSelector('.opened');
    assert.equal(await page.locator('.opened').getAttribute('id'), id);
    await page.goto(selection);
    await page.waitForFunction(value => document.querySelector('#query').value === value, query);
    assert.equal(await count(), byCourt(key).length);
  }
  await page.close();

  const merits = data.items.filter(r => r.nature === 'merits');
  const positive = merits.filter(r => r.result === 'positive').length;
  for (const mode of ['noscript', 'failed']) {
    const fallback = await setup(browser, mode);
    for (const url of Object.values(routes)) {
      await fallback.goto(url + '#court=gdansk');
      if (mode === 'failed') await fallback.waitForSelector('.offline [role=status]:not(:empty)');
      await fallback.evaluate(() => document.fonts.ready);
      assert.equal(await fallback.locator('.offline article:visible').count(), Math.min(10, data.items.length));
      const info = await fallback.locator('.offline a[href="#evidence-title"]').evaluate(a => a.parentElement.innerText);
      assert(digits(info) === Number(String(Math.min(10, data.items.length)) + data.items.length));
      const stats = await fallback.locator('.static-stats b').allTextContents();
      assert.deepEqual(stats.map(digits), [data.items.length, merits.length, data.items.length - merits.length,
        Math.round(1000 * positive / merits.length)]);
      const csv = await fallback.locator('.downloads a[download="orzeczenia.csv"]').getAttribute('href');
      assert(fs.existsSync(file(csv)));
      assert.equal(await fallback.evaluate(() => document.documentElement.scrollWidth), 320, url);
    }
    await fallback.close();
  }
  assert.deepEqual(errors, []);
  console.log('Court aliases, shared links, referrers, downloads and fallback passed in five languages.');
}

chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
  .then(async browser => {
    try { await check(browser); } finally { await browser.close(); }
  }).catch(error => { console.error(error); process.exitCode = 1; });
