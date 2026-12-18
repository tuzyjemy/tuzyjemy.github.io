const privacy = document.querySelector('.privacy');
const ids = JSON.parse(privacy.dataset.anchors);
const local = ids[document.documentElement.lang.split('-')[0]];
const sections = Array.from(privacy.querySelectorAll('.prose section'));
const links = privacy.querySelectorAll('.map a');

function highlight() {
  const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const active = end ? sections.length - 1 :
    sections.findLastIndex(section => section.getBoundingClientRect().top <= Math.max(64, innerHeight * 0.24));
  links.forEach((link, index) => {
    if (active === index) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}

// Preserve all six historic fragments, including the two merged headings.
function translateFragment() {
  const target = privacy.querySelector(':target');
  const key = Object.keys(local).find(name => local[name] === target?.id);
  for (const link of document.querySelectorAll('.languages a[hreflang]')) {
    link.hash = ids[link.hreflang]?.[key] || '';
  }
}

privacy.querySelector('.fold').addEventListener('click', event => {
  if (event.target.closest('a')) event.currentTarget.open = false;
});
addEventListener('hashchange', translateFragment);
addEventListener('scroll', highlight, { passive: true });
addEventListener('pageshow', () => { translateFragment(); highlight(); });
translateFragment();
document.fonts.ready.then(() => {
  if (performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
    privacy.querySelector(':target')?.scrollIntoView();
  }
  highlight();
});
