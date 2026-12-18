// node tests/content-config.cjs public (requires yaml)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('yaml');
const dir = path.resolve(process.argv[2] || 'public');
const read = file => fs.readFileSync(file, 'utf8');
const config = yaml.parse(read(path.join(dir, 'admin/config.yml')));
const pages = config.collections.find(c => c.name === 'strony');
const home = config.collections.find(c => c.name === 'homepage').files[0];

function check(fields, value, label) {
  const keys = new Map(fields.map(f => [f.name, f]));
  assert.equal(keys.size, fields.length, label);
  for (const [k, item] of Object.entries(value)) {
    const field = keys.get(k);
    const location = label + '.' + k;
    assert(field, 'Missing CMS field ' + location);
    if (Array.isArray(item)) item.forEach(row => check(field.fields, row, location));
    else if (typeof item === 'object') check(field.fields, item, location);
  }
  for (const f of fields) {
    if (f.required !== false && f.name !== 'body') assert(f.name in value, label + '.' + f.name);
  }
}
for (const lang of config.i18n.locales) {
  const source = file => read(path.resolve(__dirname, '..', file.replace('{{locale}}', lang)));
  for (const name of ['dolacz', 'o-nas']) {
    const page = pages.files.find(p => p.name === name);
    const front = yaml.parse(source(page.file).split(/^---\s*$/m)[1]);
    check(page.fields, front, name + '.' + lang);
    if (name === 'dolacz') assert(!page.fields.some(f => f.name === 'body'));
  }
  if (lang === 'pl' || home.i18n) check(home.fields, yaml.parse(source(home.file)), 'homepage.' + lang);
  const sitemap = read(path.join(dir, lang, 'sitemap.xml'));
  assert(!/<loc>[^<]+\/tematy\/[^<]+<\/loc>/.test(sitemap), lang);
  assert(sitemap.includes('/dolacz/'));
}
console.log('CMS source coverage and sitemap passed');
