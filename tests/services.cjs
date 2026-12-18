// Run against a local minified build with a matching base URL and root 404 fallback.
// node tests/services.cjs http://127.0.0.1:15847
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const origin = new URL(process.argv[2]).origin;
assert(['localhost', '127.0.0.1'].includes(new URL(origin).hostname));

const routes = {
  pl: ['prywatnosc', 'publikacje', 'poradniki-i-wzory', 'pomoc', 'poradniki', 'wzory'],
  ru: ['konfidentsialnost', 'publikatsii', 'instruktsii-i-obraztsy', 'pomoshch', 'instruktsii', 'obraztsy'],
  uk: ['konfidentsiinist', 'publikatsii', 'instruktsii-i-zrazky', 'dopomoha', 'instruktsii', 'zrazky'],
  be: ['pryvatnasts', 'publikatsyi', 'instruktsyi-i-uzory', 'dapamoha', 'instruktsyi', 'uzory'],
  en: ['privacy', 'publications', 'guides-and-templates', 'help', 'guides', 'templates']
};
const widths = [320, 390, 768, 1440];
const errors = [];

async function layout(page, js) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 840 });
    await page.evaluate(() => document.fonts.ready);
    if (js) await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, page.url());
    const selector = width < 1081 ? '.menumob' : '.lang';
    const toggle = page.locator(selector + ' summary');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(selector + ' a:focus-visible').count(), 1);
    if (js) {
      await page.keyboard.press('Escape');
      assert.equal(await page.locator(selector + ' summary:focus').count(), 1);
    } else await toggle.click();
    assert.equal(await page.locator(selector + '[open]').count(), 0);
  }
  assert.equal(await page.locator('footer a[rel=license]').count(), 1);
  assert.equal(await page.locator('footer a[href="mailto:contact@tuzyjemy.pl"]').count(), 1);
}

async function check(browser, js) {
  const page = await browser.newPage({ baseURL: origin, javaScriptEnabled: js, serviceWorkers: 'block' });
  page.setDefaultTimeout(4500);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const req = route.request();
    if (new URL(req.url()).origin === origin) return route.continue();
    errors.push(new URL(req.url()).hostname);
    return route.abort();
  });
  for (const [lang, segments] of Object.entries(routes)) {
    const prefix = lang === 'pl' ? '/' : '/' + lang + '/';
    const [privacy, publications, hub, alias, guides, letters] = segments.map(s => prefix + s + '/');
    const response = await page.goto(privacy);
    assert.equal(response.status(), 200);
    await layout(page, js);
    const ids = await page.locator('.privacy').evaluate(el => JSON.parse(el.dataset.anchors));
    const entries = Object.entries(ids[lang]);
    assert.equal(entries.length, 6);
    assert.equal(await page.locator('.prose section').count(), 4);
    await page.locator('.counter summary').press('Enter');
    assert(await page.locator('.counter[open] p').first().isVisible());
    await page.locator('.ask .link').click();
    assert.equal(await page.locator(':target').getAttribute('id'), ids[lang].deletion);
    for (const [key, id] of entries) {
      await page.goto(privacy + '#' + encodeURIComponent(id));
      assert.equal(await page.locator(':target').getAttribute('id'), id);
      if (js) {
        const links = await page.locator('.languages a').evaluateAll(nodes =>
          nodes.map(a => [a.hreflang, decodeURIComponent(a.hash.slice(1))]));
        assert.equal(links.length, 5);
        for (const [target, fragment] of links) assert.equal(fragment, ids[target][key]);
      }
    }
    await page.goto(privacy + 'plain.html');
    assert.equal(await page.locator('script').count(), 0);
    for (const [, id] of entries) assert.equal(await page.locator('#' + id).count(), 1);

    const missing = await page.goto(prefix + 'old/nested/resource/?q=sensitive#private');
    assert.equal(missing.status(), 404);
    await page.waitForSelector('html[lang="' + (js ? lang : 'pl') + '"] main.missing');
    await page.waitForLoadState('networkidle');
    if (!js && lang !== 'pl') {
      await page.locator('.lang summary').click();
      await page.locator('.languages a[hreflang=' + lang + ']').click();
      await page.waitForURL(prefix + '404.html');
    }
    assert.equal(await page.locator('meta[name=referrer]').getAttribute('content'), 'no-referrer');
    assert.match(await page.locator('meta[name=robots]').getAttribute('content'), /noindex/);
    assert(!/sensitive|private/.test(await page.locator('main').innerText()));
    assert.deepEqual(await page.locator('.exits a').evaluateAll(nodes => nodes.map(a => a.pathname)),
      [prefix, publications, hub]);
    assert.equal(await page.locator('footer .legal a').first().getAttribute('href'), privacy);
    await layout(page, js);

    for (const name of ['zasady', 'ulotki']) {
      await page.goto(prefix + name + '/');
      await page.waitForURL(publications + 'protest-7-wrzesnia/#' + name);
      assert.equal(await page.locator(':target').getAttribute('id'), name);
    }
    for (const [topic, dest] of [['poradniki', guides], ['wzory-pism', letters]]) {
      await page.goto(prefix + 'tematy/' + topic + '/');
      await page.waitForURL(dest);
    }
    await page.goto(alias + '?temat=Poradniki&q=bank&unwanted=secret#tresc');
    if (js) {
      await page.waitForURL(guides + '?q=bank#tresc');
      assert.equal(await page.locator('input[name=q]').inputValue(), 'bank');
      await page.goto(alias + '?temat=unknown&x=value#private');
      await page.waitForURL(hub);
    } else {
      const paths = await page.locator('main a').evaluateAll(nodes => nodes.map(a => a.pathname));
      assert.deepEqual(paths, [hub, guides, letters, letters + 'petycja-przewleklosc/']);
    }
    console.log(lang, js ? 'JS' : 'no JS', 'privacy, plain, 404, redirects and keyboard passed');
  }
  await page.close();
}

chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
  .then(async browser => {
    try {
      await check(browser, true);
      await check(browser, false);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  }).catch(error => { console.error(error); process.exitCode = 1; });
