// Run against the minified production directory. All HTTP requests are intercepted.
// node tests/pageviews.cjs /path/to/public
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(process.argv[2] || 'public');
const origin = 'https://tuzyjemy.pl';
const article = '/publikacje/protest-7-wrzesnia/';
const marker = 'private-test-value';
const files = fs.readdirSync(root, { recursive: true }).filter(f => f.endsWith('.html'));
const views = new Set();

for (const file of files) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  assert(!/gc\.zgo\.at|goatcounter\.count\(/.test(html), file);
  if (!html.includes('data-pageview=')) continue;
  const route = '/' + file.split(path.sep).join('/').replace(/index\.html$/, '');
  assert(!/plain\.html|http-equiv=["']?refresh|noindex/.test(html), route);
  assert(!/orzeczenia\/|wyrok-tsue|prywatnosc|dolacz|404\.html/.test(route), route);
  assert.equal(html.match(/data-pageview=/g).length, 1);
  views.add(route);
}
assert(views.has(article));
assert(views.has('/ru/'));
assert(views.has('/poradniki/art-100d-zawieszenie-terminow/'));

async function run(browser) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const requests = [];
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) {
      requests.push(req);
      return route.abort();
    }
    const filename = path.resolve(root, '.' + decodeURIComponent(url.pathname) +
      (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!filename.startsWith(root + path.sep) || !fs.existsSync(filename)) return route.abort();
    if (req.isNavigationRequest() && url.pathname === article) {
      const body = fs.readFileSync(filename, 'utf8').replace(/<title>.*?<\/title>/, '<title>' + marker + '</title>');
      return route.fulfill({ contentType: 'text/html', body });
    }
    return route.fulfill({ path: filename });
  });

  async function visit(route) {
    await page.goto('about:blank');
    await page.goto(origin + route, { referer: origin + '/?q=' + marker, waitUntil: 'networkidle' });
  }
  await visit(article);
  assert.equal(requests.length, 1);
  const request = requests[0];
  const url = new URL(request.url());
  assert.equal(url.origin + url.pathname, 'https://tuzyjemy.goatcounter.com/count');
  assert.deepEqual([...url.searchParams], [['p', article]]);
  assert.equal(request.method(), 'GET');
  assert.equal(request.postData(), null);
  const headers = await request.allHeaders();
  assert(!headers.cookie && !headers.referer && !JSON.stringify(headers).includes(marker));

  await page.evaluate(value => {
    document.addEventListener('click', event => event.preventDefault(), true);
    for (const href of ['mailto:test@example.invalid?body=', 'tel:+000', '/test.pdf?q=',
      'https://example.invalid/file.docx#', 'https://orzeczenia.nsa.gov.pl/doc/']) {
      const link = document.createElement('a');
      link.textContent = value;
      link.href = href + value;
      document.body.append(link);
      link.click();
    }
  }, marker);
  for (const route of [article + '?q=' + marker, article + '#' + marker, '/publikacje/',
    '/orzeczenia/', '/poradniki/', '/poradniki-i-wzory/', '/wzory/', '/dolacz/',
    '/prywatnosc/', article + 'plain.html', '/publikacje/wyrok-tsue-c-254-25/']) {
    await visit(route);
    assert.equal(requests.length, 1, route);
  }
  await page.evaluate(() => localStorage.setItem('skipgc', 't'));
  await visit(article);
  assert.equal(requests.length, 1);
  assert.deepEqual(errors, []);
  console.log(views.size, 'eligible pages. One intercepted path-only request. No click events.');
}

chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
  .then(async browser => {
    try { await run(browser); } finally { await browser.close(); }
  }).catch(error => { console.error(error); process.exitCode = 1; });
