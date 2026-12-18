'use strict';

const reader = document.querySelector('.reader');
const trail = reader.querySelector('.trail');
const up = trail.querySelector('.up-link');

function pinTrail() {
  const pinned = reader.getBoundingClientRect().top <= 0;
  trail.classList.toggle('pinned', pinned);
  up.hidden = !pinned;
}

function fitTrail() {
  pinTrail();
  reader.style.setProperty('--offset', (trail.offsetHeight + 17) + 'px');
}

addEventListener('scroll', pinTrail, { passive: true });
addEventListener('pageshow', fitTrail);
new ResizeObserver(fitTrail).observe(trail);
fitTrail();

reader.querySelector('.contents')?.addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (event.target.closest('a')) event.currentTarget.open = false;
});

// Localized headings (including old bookmarks) share a stable section name.
function syncReaderLanguages() {
  const target = reader.querySelector(':target');
  const anchor = target?.closest(
    '#letter, #intro, #map, .paper, .actions, #certificate-fee, #certificate-deadline, section.text[id]'
  );
  for (const link of document.querySelectorAll('.languages a[hreflang]')) {
    link.hash = anchor?.id || '';
  }
}
syncReaderLanguages();
window.addEventListener('hashchange', syncReaderLanguages);
window.addEventListener('pageshow', syncReaderLanguages);

// A localized fragment may have been positioned before the web fonts loaded.
document.fonts.ready.then(() => {
  if (location.hash && performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
    reader.querySelector(':target')?.scrollIntoView();
  }
});

function enableCopy(unit, sheet) {
  const button = unit.querySelector('[data-copy]');
  const status = unit.querySelector('.feedback');
  const message = button.querySelector('.confirmation').textContent;
  let timer;

  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(sheet.textContent);
    } catch {
      clearTimeout(timer);
      button.classList.remove('copied');
      sheet.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(sheet);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.classList.add('manual');
      status.textContent = status.dataset.manual;
      unit.querySelector('.actions').scrollIntoView();
      return;
    }
    clearTimeout(timer);
    button.classList.add('copied');
    status.classList.remove('manual');
    status.textContent = message;
    timer = setTimeout(() => {
      button.classList.remove('copied');
      status.textContent = '';
    }, 2500);
  });
}

function printLetter(sheet, button) {
  const position = scrollY;
  const copy = sheet.cloneNode(true);
  copy.removeAttribute('id');
  copy.removeAttribute('tabindex');
  copy.className = 'print-sheet';
  copy.hidden = true;
  document.body.append(copy);
  document.body.classList.add('printing');

  // Some engines dispatch afterprint while print media is still active.
  const media = matchMedia('print');
  function restore() {
    if (media.matches) {
      media.addEventListener('change', restore, { once: true });
      return;
    }
    removeEventListener('afterprint', restore);
    copy.remove();
    document.body.classList.remove('printing');
    button.focus({ preventScroll: true });
    scrollTo(0, position);
  }
  addEventListener('afterprint', restore, { once: true });
  try {
    window.print();
  } catch (error) {
    restore();
    throw error;
  }
}

for (const unit of reader.querySelectorAll('.letter-unit')) {
  const actions = unit.querySelector('.actions');
  const sheet = unit.querySelector('.paper');
  const print = unit.querySelector('.print');
  const tips = unit.querySelector('.tips');
  if (tips) {
    const fold = tips.querySelector('.fold');
    fold.hidden = false;
    fold.addEventListener('click', () => {
      tips.open = false;
      tips.querySelector('summary').focus({ preventScroll: true });
      (unit.closest('section')?.querySelector('h2') || tips).scrollIntoView();
    });
    tips.querySelector('.return a').href = '#' + actions.id;
  }
  enableCopy(unit, sheet);
  print.addEventListener('click', () => printLetter(sheet, print));
  actions.hidden = false;
}
