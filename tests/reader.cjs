// With Playwright, Chrome and yaml installed, run against a local Hugo build:
// node tests/reader.cjs http://127.0.0.1:1313 [optional PDF output directory]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const yaml = require('yaml');

const origin = new URL(process.argv[2] || 'http://127.0.0.1:1313');
assert(['localhost', '127.0.0.1'].includes(origin.hostname), 'Use a local preview');
const pdfDir = process.argv[3];
if (pdfDir) fs.mkdirSync(pdfDir, { recursive: true });

const hubs = {
  pl: '/poradniki-i-wzory/',
  ru: '/ru/instruktsii-i-obraztsy/',
  uk: '/uk/instruktsii-i-zrazky/',
  be: '/be/instruktsyi-i-uzory/',
  en: '/en/guides-and-templates/'
};
const documents = {
  'zaswiadczenie-w-sprawie-pobytowej': [],
  'art-100d-zawieszenie-terminow': [],
  'wniosek-o-zaswiadczenie': ['benefit', 'other'],
  'ponaglenie-zaswiadczenie': ['reminder'],
  'ponaglenie-bezczynnosc': ['residence'],
  'skarga-wsa-przewleklosc': ['court'],
  'petycja-przewleklosc': ['petition']
};
const { templates, parts } = yaml.parse(fs.readFileSync(path.join(__dirname, '../data/letters.yaml'), 'utf8'));
const letter = key => templates[key].map(part => parts[part]).join('\n\n');
const errors = [];

async function openPage(browser, javaScriptEnabled) {
  const page = await browser.newPage({ baseURL: origin.href, javaScriptEnabled });
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  if (javaScriptEnabled) {
    await page.clock.install();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async text => {
          if (window.deny) throw new DOMException('Denied', 'NotAllowedError');
          window.copies.push(text);
        } }
      });
      window.copies = [];
      window.print = () => { window.printCalls++; };
      window.printCalls = 0;
    });
  }
  return page;
}

async function checkLayout(page) {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const issues = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll('html, .reader, .paper, .tips, .actions, .trail, .reader button, .reader summary')) {
        if (el.scrollWidth > el.clientWidth + 1) bad.push(el.className || el.tagName);
      }
      for (const row of document.querySelectorAll('.actions')) {
        const [copy, print] = [...row.querySelectorAll('button')].map(b => b.getBoundingClientRect());
        if (copy.top !== print.top || copy.right > print.left) bad.push('buttons');
      }
      return bad;
    });
    assert.deepEqual(issues, [], page.url() + ' at ' + width + ': ' + issues);
  }
}

async function checkPage(page, lang, url, title, keys) {
  assert.equal((await page.goto(url)).status(), 200);
  await page.evaluate(() => document.fonts.ready);
  assert.equal((await page.locator('html').getAttribute('lang')).split('-')[0], lang);
  assert.equal(await page.locator('h1').innerText(), title);
  const review = url.includes('/art-100d-') ? '17.12.2026' : '18.12.2026';
  assert((await page.locator('.checked').innerText()).includes(review));
  assert.equal((await page.locator('article').innerText()).split(review).length, 2);
  assert.equal(await page.locator('.notice').count(), 1);
  assert.equal(await page.locator('.contents').count(), 1);
  assert.equal(await page.locator('#letter').count(), keys.length === 1 ? 1 : 0);
  assert.equal(await page.locator('.shortcuts a').count(), keys.length === 2 ? 2 : 0);
  assert.equal(await page.locator('script[src*="/publication."]').count(), 0);
  assert.equal(await page.locator('link[hreflang]').count(), 5);
  assert.equal(await page.locator('link[rel=canonical]').evaluate(a => new URL(a.href).pathname), url);
  assert.equal(await page.locator('.reading details[open], .reading .link-lang').count(), 0);
  assert.equal(await page.locator('[data-copy]').count(), keys.length);
  assert.equal(await page.locator('.doc-label').count(), keys.length === 2 ? 2 : 0);
  const hubLinks = '.hub, .ends a:first-child, .wide [aria-current], .menumob nav [aria-current], footer nav [aria-current]';
  assert.deepEqual(await page.locator(hubLinks).evaluateAll(links => links.map(a => a.pathname)), Array(5).fill(hubs[lang]));
  const related = await page.locator('.related').evaluate(a => a.pathname);
  assert(related !== url && Object.hasOwn(documents, related.split('/').at(-2)));
  if (url.includes('zaswiadczenie')) assert(!related.includes('skarga-wsa'));

  const issues = await page.evaluate(() => {
    const bad = [];
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
    if (new Set(ids).size !== ids.length) bad.push('duplicate id');
    const target = a => decodeURIComponent(a.hash.slice(1));
    for (const link of document.querySelectorAll('.reader a[href^="#"]')) {
      if (!ids.includes(target(link))) bad.push(link.href);
    }
    const toc = [...document.querySelectorAll('.contents a')].map(target);
    for (const h of document.querySelectorAll('.reading h2')) if (!toc.includes(h.id)) bad.push(h.id);
    for (const link of document.querySelectorAll('.shortcuts a')) {
      const match = [...document.querySelectorAll('.contents a')].find(a => target(a) === target(link));
      if (!match || match.textContent.trim() !== link.textContent.trim()) bad.push(link.href);
    }
    for (const group of document.querySelectorAll('.translations')) {
      const links = [...group.querySelectorAll('a')].map(a => a.href);
      if (!links.length || links.length !== new Set(links).size ||
          !group.querySelector('summary').textContent.includes('(' + links.length + ')')) bad.push('translation count');
      const originals = [...group.parentNode.querySelectorAll('a[hreflang]')].map(a => a.href);
      for (const href of links) {
        const params = new URL(href).searchParams;
        if (!originals.includes(params.get('u')) || !document.documentElement.lang.startsWith(params.get('tl'))) bad.push(href);
      }
    }
    return bad;
  });
  assert.deepEqual(issues, []);
  await page.locator('.reading details').evaluateAll(nodes => nodes.forEach(el => { el.open = true; }));
  await checkLayout(page);
  await page.locator('.reading details').evaluateAll(nodes => nodes.forEach(el => { el.open = false; }));
}

function geometry(unit) {
  return unit.evaluate(el => [...el.querySelectorAll('.actions button, .paper, .paper mark:first-child')]
    .map(node => node.getBoundingClientRect().toJSON()));
}

async function checkCopy(page, unit, expected) {
  const copy = unit.locator('[data-copy]');
  await unit.locator('.actions').evaluate(el => el.scrollIntoView());
  const before = await geometry(unit);
  await copy.click();
  const success = await copy.locator('.confirmation').textContent();
  assert.equal(await page.evaluate(() => window.copies.pop()), expected);
  assert(await copy.locator('.confirmation').isVisible());
  assert.equal(await unit.locator('[role=status]').textContent(), success);
  assert(await copy.evaluate(el => document.activeElement === el));
  assert.deepEqual(await geometry(unit), before);
  await page.clock.fastForward(2000);
  assert(await copy.locator('.confirmation').isVisible());
  await page.clock.fastForward(1000);
  assert(await copy.locator('span:first-child').isVisible());
  assert(await copy.locator('.confirmation').isHidden());
  assert.deepEqual(await geometry(unit), before);
}

async function checkPrint(page, unit, expected, file) {
  const button = unit.locator('.print');
  await unit.locator('.actions').evaluate(el => el.scrollIntoView());
  const before = await page.evaluate(() => [scrollY, window.printCalls]);
  await button.click();
  assert.equal(await page.evaluate(() => window.printCalls), before[1] + 1);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('body > :visible').count(), 1);
  assert.equal(await page.locator('.print-sheet:visible').textContent(), expected);
  assert.equal(await page.locator('.print-sheet mark').first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  if (pdfDir) await page.pdf({ path: path.join(pdfDir, file), preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.locator('.print-sheet').waitFor({ state: 'detached' });
  assert(await button.evaluate(el => document.activeElement === el));
  assert(Math.abs(await page.evaluate(() => scrollY) - before[0]) <= 1);
  assert(await unit.locator('.tips[open]').count());
}

async function checkLetters(page, lang, keys) {
  const units = page.locator('.letter-unit');
  for (const [index, key] of keys.entries()) {
    const unit = units.nth(index);
    const expected = letter(key);
    const sheet = unit.locator('.paper[lang=pl][translate=no]');
    assert.equal(await sheet.textContent(), expected);
    assert.equal(await sheet.getAttribute('id'), 'wzor-' + index);
    assert(await unit.locator('.hint').isVisible());
    assert.deepEqual(await sheet.locator('mark').allTextContents(), expected.match(/\[[^\]\n]*\]/g));
    await checkCopy(page, unit, expected);
    await unit.locator('summary').press('Enter');
    assert(await unit.locator('summary').evaluate(el =>
      el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'));
    assert(await unit.locator('.explanation [lang=pl][translate=no]').count());
    await page.setViewportSize({ width: 320, height: 720 });
    await unit.locator('.return a').press('Enter');
    assert(await unit.locator('.actions').evaluate(el =>
      el.matches(':target') && el.getBoundingClientRect().top >= document.querySelector('.trail').offsetHeight));
    await checkCopy(page, unit, expected);
    await checkPrint(page, unit, expected, lang + '-' + key + '.pdf');

    await page.evaluate(() => { window.deny = true; });
    await unit.locator('[data-copy]').click();
    assert.equal(await page.evaluate(() => getSelection().toString()), expected);
    assert(await unit.locator('.manual').isVisible());
    await page.evaluate(() => { window.deny = false; });
    await unit.locator('.fold').click();
    assert(await unit.locator('summary').evaluate(el => document.activeElement === el));
    const top = await unit.evaluate(el => el.closest('section').querySelector('h2').getBoundingClientRect().top);
    assert(top >= (await page.locator('.trail').boundingBox()).height && top < 100);
    await page.setViewportSize({ width: 1440, height: 844 });
  }
}

async function checkPlain(page, url, title, keys) {
  assert.equal((await page.goto(url + 'plain.html')).status(), 200);
  assert.equal(await page.locator('h1').innerText(), title);
  assert.equal(await page.locator('button').count(), 0);
  assert.equal(await page.locator('link[rel=canonical]').evaluate(a => new URL(a.href).pathname), url);
  assert.equal(await page.locator('.back a').evaluate(a => a.pathname), url);
  assert.deepEqual(await page.locator('.paper').allTextContents(), keys.map(letter));
  assert.equal(await page.locator('.tips ol').count(), keys.length);
}

async function run(browser) {
  const page = await openPage(browser, true);
  const plain = await openPage(browser, false);
  for (const [lang, hub] of Object.entries(hubs)) {
    await page.goto(hub);
    const rows = await page.locator('.catalogue-item').evaluateAll(items =>
      Object.fromEntries(items.map(a => [a.pathname.split('/').at(-2), [a.pathname, a.querySelector('h2').innerText]])));
    for (const [slug, keys] of Object.entries(documents)) {
      const [url, title] = rows[slug];
      console.log(lang, slug);
      await checkPage(page, lang, url, title, keys);
      await checkLetters(page, lang, keys);
      await checkPlain(plain, url, title, keys);
      await plain.goto(url);
      await plain.locator('.contents summary').press('Enter');
      await plain.locator('.contents a').last().click();
      assert(await plain.evaluate(() => !!document.querySelector(':target')));
      assert.equal(await plain.locator('main button:visible').count(), 0);
      if (keys.length) {
        await plain.locator('.tips summary').last().press('Enter');
        assert(await plain.locator('.tips[open] ol').isVisible());
        await plain.locator('.return a').last().click();
        assert.equal(await plain.locator(':target').textContent(), letter(keys.at(-1)));
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log('35 pages, 35 plain versions, 30 letters and no-JS navigation passed');
}

chromium.launch({ channel: 'chrome' }).then(async browser => {
  try {
    await run(browser);
  } finally {
    await browser.close();
  }
});
