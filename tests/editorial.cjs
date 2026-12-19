// Check the public article, plain text, metadata, feeds and archive in a Hugo build.
// node tests/editorial.cjs public
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || 'public');
const read = (...files) => fs.readFileSync(path.join(root, ...files), 'utf8').replace(/\s+/g, ' ');
const locales = [
  ['publikacje', 'nasze-postulaty', '30 listopada', '1 grudnia', 'Postulujemy, by urząd'],
  ['ru/publikatsii', 'ru/nashi-predlozheniya', '30 ноября', '1 декабря', 'Мы предлагаем снова обязать'],
  ['uk/publikatsii', 'uk/nashi-propozytsii', '30 листопада', '1 грудня', 'Ми пропонуємо знову зобов’язати'],
  ['be/publikatsyi', 'be/nashy-prapanovy', '30 лістапада', '1 снежня', 'Прапануем зноў абавязаць'],
  ['en/publications', 'en/our-proposals', '30 November', '1 December', 'We propose restoring the requirement'],
];
const stale = /czeka na rozpatrzenie|ожидает ответа|ожидает рассмотрения|очікує на|чакае адказу|чакае разгляду|awaiting (a reply|consideration)/iu;
for (const [archive, proposals, reply, hearing, request] of locales) {
  const list = read(archive, 'index.html');
  const rss = read(archive, 'index.xml');
  for (const [slug, date, followup] of [
    ['petycja-wojewoda-wrzesien-2026', reply, 'odpowiedz-wojewoda-pomorski-30-11-2026'],
    ['petycja-sejm-legalizacja', hearing, 'petycja-sejm-komisja-1-12-2026'],
  ]) {
    const label = archive + '/' + slug;
    const card = list.split(new RegExp('data-id=["\']?' + slug + '["\' ]'))[1]?.split('</article>')[0];
    const teaser = card?.match(/<p class=["']?abstract[^>]*>(.*?)<\/p>/)?.[1];
    const item = rss.match(/<item>.*?<\/item>/g).find(row => row.includes('/' + label + '/</link>'));
    assert(teaser?.includes(date) && !stale.test(teaser), label + ' archive');
    assert(item?.includes(date + ' 2026') && !stale.test(item), label + ' RSS');
    for (const file of ['index.html', 'plain.html']) {
      const html = read(label, file);
      const current = html.replace(/<blockquote\b.*?<\/blockquote>/g, '');
      assert(!stale.test(current.replace(/<[^>]+>/g, ' ')), label + ' stale status');
      assert.match(html, /<h[23]\b[^>]*>[^<]*27 [^<]+ 2026[^<]*<\/h[23]>\s*<blockquote/, label + ' historical record');
      assert(current.includes('/' + archive + '/' + followup + '/'), label + ' localized follow-up');
      if (date === hearing) assert(current.includes('01.12.2026'), label + ' hearing date');
      if (file === 'index.html') {
        const meta = html.match(/<meta (?:name|property)=["']?(?:description|og:description|twitter:description)["']? [^>]+>/g);
        assert(meta?.length === 3 && meta.every(tag => tag.includes(date + ' 2026') && !stale.test(tag)), label + ' metadata');
      }
    }
  }
  for (const file of ['index.html', 'plain.html']) {
    const article = read(proposals, file).split(/<article id=["']?art-100d["' ]/)[1]?.split('</article>')[0];
    assert(article?.includes('D20261293Lj.pdf#page=55'), proposals + ' statutory source');
    const rule = article.search(/100d(?:\(3\)\(1\)|.{1,12}3.{1,8}1\))/);
    assert(rule >= 0 && article.indexOf('<p>' + request) > rule, proposals + ' distinguish proposal from law');
  }
  console.log(archive, 'petition status and Article 100d passed');
}
