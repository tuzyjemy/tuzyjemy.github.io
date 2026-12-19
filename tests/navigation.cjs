// Run offline: node tests/navigation.cjs public [path-to-c088694-public]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(process.argv[2] || 'public');
const origin = 'https://tuzyjemy.pl';
const errors = [];

// Compare all historic bookmarks without duplicating the compatibility data in this test.
function checkBaseline(base) {
  let headings = 0;
  for (const file of fs.readdirSync(base, { recursive: true })) {
    if (!file.endsWith('index.html')) continue;
    const current = path.join(root, file);
    if (!fs.existsSync(current)) continue;
    const html = fs.readFileSync(current, 'utf8');
    if (!/class="reader (letter|guide)"/.test(html)) continue;
    const plain = fs.readFileSync(path.join(path.dirname(current), 'plain.html'), 'utf8');
    const before = fs.readFileSync(path.join(base, file), 'utf8');
    for (const [, id] of before.matchAll(/<h[23] [^>]*?\bid=["']?([^"' >]+)/g)) {
      for (const doc of [html, plain]) {
        const ids = [...doc.matchAll(/ id=["']?([^"' >]+)/g)].map(match => match[1]);
        assert.equal(ids.filter(value => value === id).length, 1, file + '#' + id);
      }
      headings++;
    }
  }
  assert.equal(headings, 105);
}

async function openPage(browser, javaScriptEnabled) {
  const page = await browser.newPage({
    javaScriptEnabled, baseURL: origin, reducedMotion: 'reduce', viewport: { width: 390, height: 844 }
  });
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    return route.fulfill({ path: path.join(root, url.pathname, url.pathname.endsWith('/') ? 'index.html' : '') });
  });
  return page;
}

async function changeLanguage(page, lang) {
  await page.locator('header .lang summary').click();
  await page.locator('.languages a[hreflang="' + lang + '"]').click();
  await page.waitForLoadState();
}

async function checkInlineHistory(page) {
  const top = locator => locator.evaluate(el => el.getBoundingClientRect().top);
  async function toggle(button, anchor, result = anchor) {
    await button.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const before = await top(anchor);
    await button.click();
    const after = await top(result);
    assert(Math.abs(before - after) <= 1, `${button} moved from ${before} to ${after}`);
  }

  await page.goto('/nasze-postulaty/');
  await page.evaluate(() => document.fonts.ready);
  for (const id of ['ud408', 'rodziny', 'praca']) {
    const proposal = page.locator('#' + id);
    await proposal.locator('.toggle').click();
    const button = proposal.locator('.family-link, .case-history:not([data-family]) summary');
    const summary = proposal.locator('.case-history summary');
    await toggle(button, button, summary);
    assert(await proposal.locator('.case-body').isVisible());
    assert.equal(new URL(page.url()).hash, '#' + id + '--historia');
    if (id !== 'rodziny') {
      await toggle(proposal.locator('.case-close'), summary, button);
      assert(await button.isVisible());
    }
  }
  await page.goto('/nasze-postulaty/#firma--historia');
  await page.waitForSelector('#firma .case-history[open] summary');
  const y = await top(page.locator('#firma .case-history summary'));
  assert(y >= 0 && y < 120, 'A direct link should still scroll to the requested history');

  await page.goto('/publikacje/');
  await page.evaluate(() => document.fonts.ready);
  const rows = page.locator('[data-cases]');
  for (const row of [rows.first(), rows.nth(1)]) {
    await toggle(row, row);
    assert.equal(await row.getAttribute('aria-expanded'), 'true');
  }
  await toggle(rows.nth(1), rows.nth(1));
  await page.goto('/publikacje/petycja-sejm-legalizacja/');
  await page.evaluate(() => document.fonts.ready);
  const panel = page.locator('[data-history]');
  await toggle(panel.locator('.case-close'), panel);
  await toggle(panel.locator('.case-reopen'), panel);
  assert(await panel.locator('.case-body').isVisible());
}

async function checkArchive(page) {
  const topic = 'Odpowiedzi instytucji';
  const query = 'WSC-IV.142.3.2026.DK';
  const key = 'odpowiedz-wojewoda-pomorski-30-11-2026';
  await page.goto('/publikacje/?ref=ignore&historia=unknown&wpis=invalid');
  const destination = () => page.locator('.languages a[lang="ru"]').evaluate(link => link.search);
  assert.equal(await destination(), '');
  await page.locator('#filters [data-topic="' + topic + '"]').click();
  await page.locator('#query').fill(query);
  await page.locator('[data-id="' + key + '"] [data-cases]').click();
  const active = page.locator('[data-case]:visible');
  const id = await active.getAttribute('data-case');
  const params = { temat: topic, q: query, historia: id, wpis: key };
  for (const lang of ['ru', 'pl']) {
    await changeLanguage(page, lang);
    assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), params);
    assert.equal(await page.locator('#query').inputValue(), query);
    assert.equal(await page.locator('.post:visible').count(), 1);
    assert.equal(await active.getAttribute('data-case'), id);
  }
  await page.locator('.case-close').click();
  assert.deepEqual(Object.fromEntries(new URLSearchParams(await destination())), { temat: topic, q: query });
  await page.goBack();
  assert.deepEqual(Object.fromEntries(new URLSearchParams(await destination())), params);
}

async function checkFragments(page, js) {
  const letter = '/ru/obraztsy/ponaglenie-bezczynnosc/';
  for (const [url, target] of [
    [letter + '#текст-обращения', '#section-letter'],
    ['/poradniki/zaswiadczenie-w-sprawie-pobytowej/#termin-7-dni', '#certificate-deadline'],
    ['/en/templates/wniosek-o-zaswiadczenie/#variant-b--bank-residence-registration-or-another-purpose', '#section-other']
  ]) {
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(selector => {
      const current = document.querySelector(':target');
      if (!current?.closest(selector)) return false;
      const rect = current.getBoundingClientRect();
      return rect.top >= 0 && rect.top < innerHeight;
    }, target), url);
  }

  if (!js) return;
  for (const [url, hash] of [
    [letter + '#letter', '#letter'],
    [letter + '#как-подать', '#section-file'],
    ['/ru/dolacz/#volunteers', '#volunteers'],
    ['/ru/dolacz/#contact', '#contact']
  ]) {
    await page.goto(url);
    for (const lang of ['pl', 'ru']) {
      await changeLanguage(page, lang);
      assert.equal(new URL(page.url()).hash, hash);
      assert(await page.locator(':target').isVisible());
    }
  }
  await page.goto('/ru/dolacz/?ref=ignore#invalid');
  await page.locator('#choices a[href="#organizations"]').click();
  await changeLanguage(page, 'pl');
  assert.equal(new URL(page.url()).search, '');
  assert(await page.locator('#organizations:visible').count());
  await page.goBack();
  assert(await page.locator('#organizations:visible').count());
}

async function checkTables(page) {
  let total = 0;
  let scrollable = 0;
  for (const archive of ['ru/publikatsii', 'uk/publikatsii', 'be/publikatsyi', 'en/publications']) {
    for (const slug of ['pomorskie-malopolska-dolny-slask', 'petycja-sejm-legalizacja']) {
      await page.goto('/' + archive + '/' + slug + '/');
      const tables = page.locator('main table');
      total += await tables.count();
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate(() => document.fonts.ready);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        for (const table of await tables.all()) {
          const wrap = table.locator('..');
          assert(await wrap.evaluate(el => el.matches('.archive-table, .table-wrap')), page.url());
          assert.equal(await table.evaluate(el => getComputedStyle(el).overflowWrap), 'normal');
          if (await wrap.evaluate(el => el.scrollWidth <= el.clientWidth)) continue;
          scrollable++;
          await wrap.focus();
          await wrap.press('ArrowRight');
          await page.waitForFunction(el => el.tabIndex === 0 && el.scrollLeft > 0,
            await wrap.elementHandle(), { timeout: 2000 });
          assert(await wrap.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'));
          assert(await wrap.evaluate(el => {
            el.scrollLeft = el.scrollWidth;
            const last = el.querySelector('tr > :last-child');
            return last.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1;
          }));
        }
      }
    }
  }
  assert.equal(total, 16);
  assert(scrollable > 0);
}

if (process.argv[3]) checkBaseline(path.resolve(process.argv[3]));
chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
  .then(async browser => {
    try {
      const page = await openPage(browser, true);
      await checkInlineHistory(page);
      await checkArchive(page);
      await checkFragments(page, true);
      await checkFragments(await openPage(browser, false), false);
      await checkTables(page);
      assert.deepEqual(errors, []);
      console.log('Archive, language switching, legacy targets and translated tables passed.');
    } finally { await browser.close(); }
  }).catch(error => { console.error(error); process.exitCode = 1; });
