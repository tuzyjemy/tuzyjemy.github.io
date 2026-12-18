// With Playwright and Chrome installed, run against a local Hugo preview:
// node tests/catalogue.cjs http://127.0.0.1:1313
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = new URL(process.argv[2] || 'http://127.0.0.1:1313');
assert(['localhost', '127.0.0.1'].includes(origin.hostname), 'Use a local preview');
const routes = {
  pl: ['/poradniki-i-wzory/', '/poradniki/', '/wzory/', '/pomoc/'],
  ru: ['/ru/instruktsii-i-obraztsy/', '/ru/instruktsii/', '/ru/obraztsy/', '/ru/pomoshch/'],
  uk: ['/uk/instruktsii-i-zrazky/', '/uk/instruktsii/', '/uk/zrazky/', '/uk/dopomoha/'],
  be: ['/be/instruktsyi-i-uzory/', '/be/instruktsyi/', '/be/uzory/', '/be/dapamoha/'],
  en: ['/en/guides-and-templates/', '/en/guides/', '/en/templates/', '/en/help/']
};
const certificate = 'zaswiadczenie-w-sprawie-pobytowej';
const request = 'wniosek-o-zaswiadczenie';
const reminder = 'ponaglenie-zaswiadczenie';
const limits = 'art-100d-zawieszenie-terminow';
const permit = 'ponaglenie-bezczynnosc';
const complaint = 'skarga-wsa-przewleklosc';
const petition = 'petycja-przewleklosc';
const all = [certificate, request, reminder, limits, permit, complaint, petition];
const guides = [certificate, limits];
const letters = all.filter(key => !guides.includes(key));
const searches = {
  zaswiadczenie: [certificate, request, reminder],
  ZAŚWIADCZENIE: [certificate, request, reminder],
  bank: [certificate, request],
  ZUS: [certificate, request],
  MOS: [certificate],
  '100  d': [limits],
  'potwierdzenie zlozenia wniosku': [certificate],
  'karta pobytu': [limits, permit, complaint],
  bezczynnosc: [reminder, permit],
  ponaglenie: [reminder, permit],
  WSA: [complaint],
  petycja: [petition],
  справка: [certificate, request, reminder],
  банк: [certificate, request],
  'przewleklosc': [permit, complaint],
  'no-match-000': []
};
const query = '.catalogue-search input';
const rows = '.catalogue-results li:not([hidden]) a';
const tabs = '.catalogue-tabs a';
const errors = [];

async function pageFor(browser, javaScriptEnabled) {
  const page = await browser.newPage({ baseURL: origin.href, javaScriptEnabled });
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', request => {
    const referrer = request.headers().referer;
    if (referrer && new URL(referrer).searchParams.has('q')) errors.push('Search URL sent as referrer');
  });
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  return page;
}

async function checkRows(page, expected) {
  const keys = await page.locator(rows).evaluateAll(links => links.map(a => a.pathname.split('/').at(-2)));
  assert.deepEqual(keys, expected, page.url());
}

async function checkLanguage(page, lang, paths) {
  const [hub, guideList, letterList, alias] = paths;
  for (const [index, expected] of [all, guides, letters].entries()) {
    await page.goto(paths[index]);
    await checkRows(page, expected);
    assert.equal(await page.locator(tabs).count(), 3);
    assert.equal(await page.locator('.catalogue-tabs [aria-current]').evaluate(a => a.pathname), paths[index]);
    assert.equal(await page.locator('.catalogue-reset').isVisible(), index !== 0);
    assert.equal(await page.locator('.catalogue-notes .notice').count(), index === 0 ? 0 : 1);
    assert.equal(await page.locator('meta[name=referrer]').getAttribute('content'), 'no-referrer');
    assert.equal(await page.locator('script[data-goatcounter]').count(), 0);
    const menus = '.wide, .menumob nav, footer nav';
    const active = await page.locator(menus).locator('a[aria-current]').evaluateAll(links => links.map(a => a.pathname));
    assert.deepEqual(active, [hub, hub, hub]);
    for (const width of [320, 390, 768, 1080, 1081, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => document.fonts.ready);
      const issues = await page.evaluate(() => {
        const links = [...document.querySelectorAll('.catalogue-tabs a')];
        return document.documentElement.scrollWidth > innerWidth ||
          links.some(link => link.offsetTop !== links[0].offsetTop || link.offsetHeight < 44) ||
          [...document.querySelectorAll('.catalogue-item h2')].some(h => h.scrollWidth > h.clientWidth);
      });
      assert(!issues, paths[index] + ' at ' + width);
    }
  }

  await page.goto(hub);
  const input = page.locator(query);
  for (const [text, expected] of Object.entries(searches)) {
    await input.fill(text);
    await checkRows(page, expected);
    assert.equal(await page.locator('.catalogue-empty').isVisible(), !expected.length);
    assert.match(await page.locator('.catalogue-count [role=status]').innerText(), new RegExp(' ' + expected.length + ' .* 7$'));
  }
  await page.locator('.catalogue-empty a').click();
  await checkRows(page, all);

  await page.goto(alias + '?temat=Petycje');
  await page.waitForURL(url => url.pathname === hub && url.searchParams.get('q') === 'petycja');
  assert.equal(await input.inputValue(), 'petycja');
  await checkRows(page, [petition]);
  for (const [topic, path, matches] of [['Poradniki', guideList, [certificate]], ['Wzory%20pism', letterList, [request]]]) {
    await page.goto(hub + '?temat=' + topic + '&q=bank');
    await page.waitForURL(path + '?q=bank');
    await checkRows(page, matches);
    await page.reload();
    await checkRows(page, matches);
    await page.locator('.catalogue-search button').click();
    await checkRows(page, path === guideList ? guides : letters);
    await page.locator('.catalogue-reset').click();
    await page.waitForURL(hub);
  }

  for (const key of all) {
    const path = (guides.includes(key) ? guideList : letterList) + key + '/';
    const link = page.locator(rows + '[href="' + path + '"]');
    const title = await link.locator('h2').innerText();
    await link.click();
    await page.waitForURL(path);
    assert.equal(await page.locator('main h1').innerText(), title);
    assert.equal(await page.locator('html').getAttribute('lang').then(s => s.split('-')[0]), lang);
    assert.equal(await page.locator('[data-copy]').count(), key === request ? 2 : guides.includes(key) ? 0 : 1);
    await page.goBack();
    await page.waitForURL(hub);
  }
  console.log(lang, 'lists, widths, search, legacy URLs and seven document links passed');
}

async function checkHistory(page) {
  const [hub] = routes.pl;
  await page.setViewportSize({ width: 320, height: 540 });
  await page.goto(hub);
  const input = page.locator(query);
  await input.focus();
  await page.keyboard.type('ponaglenie');
  await checkRows(page, [reminder, permit]);
  await page.goBack();
  await checkRows(page, all);
  await page.goForward();
  await checkRows(page, [reminder, permit]);
  await input.press('Enter');
  assert.equal(await page.locator(rows + ':focus-visible').count(), 1);
  await page.keyboard.press('Tab');
  const y = await page.evaluate(() => scrollY);
  assert(y > 0);
  await page.keyboard.press('Enter');
  await page.waitForURL(routes.pl[2] + permit + '/');
  assert.equal(await page.evaluate(() => document.referrer), '');
  await page.goBack();
  await page.waitForFunction(scroll => Math.abs(scrollY - scroll) < 2, y);
  assert.equal(await input.inputValue(), 'ponaglenie');
  await page.locator(tabs).nth(2).click();
  await page.locator('.lang summary').click();
  await page.locator('.languages a[hreflang=ru]').click();
  await page.waitForURL(routes.ru[2] + '?q=ponaglenie');
  await checkRows(page, [reminder, permit]);
  await page.locator('.catalogue-reset').click();
  await page.waitForURL(routes.ru[0]);
  await checkRows(page, all);
  console.log('Keyboard, history, scroll restoration and language switching passed');
}

async function run(browser) {
  const page = await pageFor(browser, true);
  for (const [lang, paths] of Object.entries(routes)) await checkLanguage(page, lang, paths);
  await checkHistory(page);
  await page.close();

  const plain = await pageFor(browser, false);
  for (const [hub] of Object.values(routes)) {
    await plain.goto(hub);
    for (const [index, expected] of [[1, guides], [2, letters], [0, all]]) {
      await plain.locator(tabs).nth(index).click();
      assert(await plain.locator(query).isHidden());
      await checkRows(plain, expected);
    }
  }
  assert.deepEqual(errors, []);
  console.log('Navigation without JavaScript passed');
}

chromium.launch({ channel: 'chrome' }).then(async browser => {
  try {
    await run(browser);
  } finally {
    await browser.close();
  }
});
