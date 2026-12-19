// Run offline against a production build: node tests/redesign.cjs public
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(process.argv[2] || 'public');
const origin = 'https://tuzyjemy.pl';
const locales = {
  pl: ['publikacje', 'o-nas', 'orzeczenia', 'poradniki-i-wzory', 'nasze-postulaty'],
  ru: ['publikatsii', 'o-proekte', 'resheniya-sudov', 'instruktsii-i-obraztsy', 'nashi-predlozheniya'],
  uk: ['publikatsii', 'pro-proiekt', 'rishennya-sudiv', 'instruktsii-i-zrazky', 'nashi-propozytsii'],
  be: ['publikatsyi', 'pra-praekt', 'rashenni-sudou', 'instruktsyi-i-uzory', 'nashy-prapanovy'],
  en: ['publications', 'about', 'court-decisions', 'guides-and-templates', 'our-proposals']
};
const file = url => path.join(root, decodeURIComponent(url), url.endsWith('/') ? 'index.html' : '');
const errors = [];

async function checkLocale(context, lang) {
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(page.url() + ': ' + error.message));
  const home = lang === 'pl' ? '/' : '/' + lang + '/';
  const [archive, about, courts, guides, proposals] = locales[lang].map(slug => home + slug + '/');
  const join = home + 'dolacz/';
  for (const route of [home, join, join + '#contact', home + 'tematy/']) {
    await page.goto(route);
    const joining = route.startsWith(join);
    assert.equal(await page.locator('footer nav').count(), 0);
    assert.equal(await page.locator('footer .legal a').count(), 2);
    assert.equal(await page.locator('footer .contact, footer .social-links').count(), joining ? 0 : 2);
    const profiles = page.locator(joining ? '#contact .profile-links a' : 'footer .social-links a');
    assert.deepEqual(await profiles.evaluateAll(links => links.map(a => a.hostname)),
      ['www.facebook.com', 'www.instagram.com', 'www.threads.com', 't.me', 'x.com'], route);
    if (joining) {
      assert.equal(await page.locator('.resources + #contact:last-child').count(), 1);
      assert.equal(await page.locator('.picker .answer > p').count(), 3);
      assert.equal(await page.locator('.picker .example, .picker .copy, .opening-join .shortcuts').count(), 0);
      const email = await page.locator('#contact .mail').getAttribute('href');
      assert.match(email, /^mailto:.+@.+$/);
      assert.deepEqual(await page.locator('.pitch a, .answer p a').evaluateAll(as => as.map(a => a.href)), Array(4).fill(email));
      assert((await page.locator('#choices p strong').innerText()).trim());
      assert.equal(await page.locator('#contact .addresses + #first-message').count(), 1);
      assert(await page.locator('#contact .addresses .copy').isVisible());
    } else {
      assert.equal(await page.locator('.foot .contact-link').getAttribute('href'), join + '#contact');
    }
    for (const width of [320, 390, 561, 761, 1024, 1081, 1141, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => document.fonts.ready);
      const row = await page.locator('.foot a:visible').evaluateAll(links => {
        const rects = links.map(a => a.getBoundingClientRect());
        return rects.length >= 3 && rects.every((r, i) =>
          r.left >= 0 && r.right <= innerWidth && Math.abs(r.y - rects[0].y) < 1 &&
          (!i || r.left >= rects[i - 1].right));
      });
      assert(row, route + ' footer at ' + width);
    }
  }
  await page.setViewportSize({ width: 320, height: 844 });
  const folder = path.dirname(file(archive));
  const articles = fs.readdirSync(folder, { recursive: true })
    .filter(name => name !== 'index.html' && name.endsWith(path.sep + 'index.html'))
    .filter(name => !/<meta\s+http-equiv=["']?refresh/i.test(fs.readFileSync(path.join(folder, name), 'utf8')))
    .map(name => archive + name.split(path.sep).slice(0, -1).join('/') + '/');
  assert(articles.length, archive);

  for (const url of [home, ...articles]) {
    const isHome = url === home;
    await page.goto(url);
    const result = await page.evaluate(async isHome => {
      await document.fonts.ready;
      const links = selector => [...document.querySelectorAll(selector + ' a')].map(a => a.getAttribute('href'));
      return {
        width: document.documentElement.scrollWidth,
        lang: document.documentElement.lang.split('-')[0],
        heading: document.querySelector(isHome ? '.opening h1' : '.publication h1')?.textContent.trim(),
        body: !!document.querySelector(isHome ? '.opening .welcome' : '.publication .prose'),
        menu: ['.wide', '.menumob nav'].map(links),
        join: document.querySelector('.head > .topjoin')?.getAttribute('href'),
        languages: Object.fromEntries([...document.querySelectorAll('.languages a[hreflang]')]
          .filter(a => a.origin === location.origin)
          .map(a => [a.hreflang, a.pathname])),
        targets: [...new Set([...document.links].filter(a => a.origin === location.origin)
          .map(a => a.pathname + a.hash))]
      };
    }, isHome);
    assert.equal(result.width, 320, url);
    assert.equal(result.lang, lang, url);
    assert(result.heading && result.body, url);
    assert.equal(result.join, join, url);
    for (const [i, menu] of result.menu.entries()) {
      assert.deepEqual(menu, [proposals, archive, courts, guides, about, ...(i ? [join] : [])], url + ' menu ' + i);
    }
    for (const [locale, [name]] of Object.entries(locales)) {
      const base = locale === 'pl' ? '/' : '/' + locale + '/';
      const translated = base + name + '/' + url.slice(archive.length);
      assert.equal(result.languages[locale], isHome || !fs.existsSync(file(translated)) ? base : translated, url);
    }
    for (const target of result.targets) {
      const [pathname, hash] = target.split('#');
      const dest = file(pathname);
      assert(fs.existsSync(dest), url + ' → ' + target);
      if (hash) {
        const ids = [...fs.readFileSync(dest, 'utf8').matchAll(/\sid=["']?([^\s"'>]+)/g)];
        assert(ids.some(m => m[1] === decodeURIComponent(hash)), url + ' → ' + target);
      }
    }
    // Sample the responsive breakpoints and mobile menu once per layout and language.
    if (!isHome && url !== articles[0]) continue;
    if (isHome) {
      assert(result.targets.includes(about) && result.targets.includes(join), url);
      const intro = page.locator('.opening a.button');
      assert.equal(await intro.getAttribute('href'), about);
      assert.equal(await intro.locator('svg.right').count(), 1);
      if (lang === 'pl') assert.equal((await intro.innerText()).trim(), 'Poznaj nas');
      const activity = page.locator('.issuelinks a[href*="?temat="]');
      const label = await page.locator('.wide a').first().innerText();
      assert.equal(await page.locator('.issuelinks a').first().getAttribute('href'), proposals);
      assert(!(await activity.innerText()).toLowerCase().includes((await intro.innerText()).trim().toLowerCase()));
      await page.locator('.menumob summary').click();
      await page.locator('.menumob nav a').first().click();
      await page.waitForURL(proposals);
      assert.equal(await page.locator('main h1').innerText(), label);
      assert.equal(await page.locator('.wide a[aria-current="page"]').getAttribute('href'), proposals);
      await page.goto(home);
      await intro.click();
      await page.waitForURL(about);
      assert.equal(await page.locator('.wide a[aria-current="page"]').getAttribute('href'), about);
      await page.goto(home);
      await activity.click();
      const topic = 'Nasze działania';
      const target = new URL(page.url());
      assert.equal(target.pathname, archive);
      assert.equal(target.searchParams.get('temat'), topic);
      await page.locator('#filters [data-topic="Nasze działania"][aria-pressed="true"]').waitFor();
      const posts = await page.locator('.post').evaluateAll(rows => rows.map(row => ({
        topics: row.dataset.topics.split('|'), hidden: row.hidden
      })));
      assert(posts.some(post => !post.hidden) && posts.some(post => post.hidden), archive);
      for (const post of posts) assert.equal(!post.hidden, post.topics.includes(topic));
      await page.goto(home);
      await page.locator('.menumob summary').click();
      await page.locator('.menumob .topjoin').click();
      await page.waitForURL(join);
      await page.goto(home);
    }
    for (const width of [390, 768, 1081, 1440, 320]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, url);
    }
    await page.locator('.menumob summary').click();
    assert(await page.locator('.menumob nav').isVisible());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, url + ' mobile menu');
    await page.locator('.menumob a[href="' + about + '"]').click();
    await page.waitForURL(about);
  }
  await page.close();
  console.log(lang, 'home and', articles.length, 'publications passed');
}

chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
  .then(async browser => {
    try {
      const context = await browser.newContext({ baseURL: origin, viewport: { width: 320, height: 844 }, reducedMotion: 'reduce' });
      context.setDefaultTimeout(6000);
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        const target = file(url.pathname);
        if (!fs.existsSync(target)) {
          errors.push(url.pathname);
          return route.abort();
        }
        return route.fulfill({ path: target });
      });
      await Promise.all(Object.keys(locales).map(lang => checkLocale(context, lang)));
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  }).catch(error => { console.error(error); process.exitCode = 1; });
