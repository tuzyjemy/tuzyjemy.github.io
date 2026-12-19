// Run offline against a production build: node tests/about.cjs public
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(process.argv[2] || 'public');
const origin = 'https://tuzyjemy.pl';
const routes = ['/o-nas/', '/ru/o-proekte/', '/uk/pro-proiekt/', '/be/pra-praekt/', '/en/about/'];
const file = pathname => path.join(root, pathname, pathname.endsWith('/') ? 'index.html' : '');

async function check(browser) {
  const page = await browser.newPage({ baseURL: origin, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const target = file(url.pathname);
    if (!fs.existsSync(target)) {
      errors.push(url.pathname);
      return route.abort();
    }
    return route.fulfill({ path: target });
  });

  for (const route of routes) {
    await page.goto(route);
    const prefix = route === '/o-nas/' ? '/' : route.slice(0, 4);
    const current = 'a[aria-current="page"]';
    for (const nav of ['.wide', '.menumob']) {
      assert.equal(await page.locator(nav + ' ' + current).getAttribute('href'), route);
    }
    assert.deepEqual(await page.locator('.languages a').evaluateAll(as => as.map(a => a.pathname)), routes);
    assert.equal(await page.locator('main h1').count(), 1);
    assert.equal(await page.locator('#historia strong').count(), 1);
    const motivation = await page.locator('.status strong').textContent();
    assert(motivation.trim());
    assert(fs.readFileSync(file(prefix + 'dolacz/'), 'utf8').includes(motivation));
    for (const id of ['historia', 'protest', 'orzeczenia', 'zespol']) {
      const image = page.locator('#' + id + ' img');
      assert.equal(await image.count(), 1);
      assert((await image.getAttribute('alt')).trim());
      assert.equal(await image.getAttribute('loading'), 'lazy');
    }
    assert.equal(await page.locator('.mast a[href$="#contact"]').getAttribute('href'), prefix + 'dolacz/#contact');
    const links = await page.locator('main a').evaluateAll(as => as.map(a => a.href));
    for (const link of links) {
      const url = new URL(link);
      if (url.origin !== origin) continue;
      assert(url.pathname.startsWith(prefix), link);
      const html = fs.readFileSync(file(url.pathname), 'utf8');
      if (url.hash) assert(html.includes('id=' + url.hash.slice(1)) || html.includes('id="' + url.hash.slice(1) + '"'), link);
    }
    for (const width of [320, 390, 701, 768, 1024, 1081, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, route);
      assert(await page.evaluate(() => [...document.querySelectorAll('main a, main h2, main p')]
        .every(el => el.scrollWidth <= el.clientWidth + 1)), route + ' at ' + width);
    }
    await page.locator('.mast a').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(route + '#historia');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'historia');
    await page.locator('#zespol img').scrollIntoViewIfNeeded();
    await page.evaluate(() => Promise.all([...document.images].map(img => img.decode())));
    const text = await page.locator('main p, main h2').allTextContents();
    await page.goto(route + 'plain.html');
    assert.deepEqual(await page.locator('p, h2').allTextContents(), text);
    assert.equal(await page.locator('img, script, nav').count(), 0);
    console.log(route, 'layout, translations, links, keyboard and plain version passed');
  }
  await page.goto('/');
  assert.equal(await page.locator('.wide a[href="/o-nas/"]').count(), 1);
  await page.locator('#o-nas a[href="/o-nas/"]').click();
  await page.waitForURL('/o-nas/');
  await page.locator('.mast a[href$="#contact"]').click();
  await page.waitForURL('/dolacz/#contact');
  assert.equal(await page.locator(':target').getAttribute('id'), 'contact');
  assert.equal(await page.locator('.wide a[href="/o-nas/"]').count(), 1);
  assert.deepEqual(errors, []);
}

chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
  .then(async browser => {
    try { await check(browser); } finally { await browser.close(); }
  }).catch(error => { console.error(error); process.exitCode = 1; });
