// Type links are ordinary Hugo pages. Only the text search needs JavaScript.
const catalogue = document.querySelector('.catalogue');
const form = catalogue.querySelector('form');
const input = form.elements.q;
const erase = form.querySelector('button');
const tabs = catalogue.querySelector('.catalogue-tabs');
const current = tabs.querySelector('[aria-current]');
const filtered = current.hasAttribute('data-topic');
const count = catalogue.querySelector('.catalogue-count');
const status = count.querySelector('[role="status"]');
const empty = catalogue.querySelector('.catalogue-empty');
const reset = count.querySelector('a');
const destinations = document.querySelectorAll('.catalogue-tabs a, .languages a[hreflang]');

function normalize(text) {
  return text.toLowerCase().replaceAll('ł', 'l').normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/[^\p{L}\d]+/gu, ' ').replace(/100 d/g, '100d').trim();
}

const rows = Array.from(catalogue.querySelectorAll('[data-search]'), item => ({
  item, text: normalize(item.dataset.search)
}));

function render() {
  const query = input.value.trim();
  const terms = normalize(query).split(' ').filter(Boolean);
  let matches = 0;
  for (const {item, text} of rows) {
    item.hidden = !terms.every(term => text.includes(term));
    if (!item.hidden) matches++;
  }
  const {label, of, total} = status.dataset;
  const message = [label, matches, of, total].join(' ');
  if (status.textContent !== message) status.textContent = message;
  reset.hidden = !filtered && !query;
  erase.hidden = !input.value;
  empty.hidden = matches !== 0;

  // Carry only the visible search, never unrelated URL parameters.
  for (const link of destinations) {
    if (query || link.search) link.search = query ? new URLSearchParams({q: query}).toString() : '';
  }
}

function savePosition() {
  history.replaceState({...history.state, catalogueY: scrollY}, '');
}

// Keep one history entry per edit session, not per keystroke.
let editing = false;
function update() {
  const url = new URL(location.href);
  const query = input.value.trim();
  if (query) url.searchParams.set('q', query);
  else url.searchParams.delete('q');
  if (url.href !== location.href) {
    if (!editing) savePosition();
    history[editing ? 'replaceState' : 'pushState']({}, '', url);
    editing = true;
  }
  render();
}

function clearQuery() {
  editing = false;
  input.value = '';
  update();
  editing = false;
  input.focus();
}

function restore() {
  editing = false;
  const url = new URL(location.href);
  const topic = url.searchParams.get('temat');
  const target = Array.from(tabs.querySelectorAll('[data-topic]')).find(a => a.dataset.topic === topic);
  if (topic === 'Petycje') {
    const query = url.searchParams.get('q') || '';
    if (!normalize(query).includes('petycj')) url.searchParams.set('q', ('petycja ' + query).trim());
  }
  if (target || topic === 'Petycje') {
    url.searchParams.delete('temat');
    if (target && target !== current) {
      url.pathname = target.pathname;
      location.replace(url);
      return;
    }
    history.replaceState(history.state, '', url);
  }

  input.value = url.searchParams.get('q') || '';
  form.hidden = false;
  render();
  const y = history.state?.catalogueY;
  if (Number.isFinite(y)) {
    scrollTo(0, y);
    document.fonts.ready.then(() => {
      if (history.state?.catalogueY === y) scrollTo(0, y);
    });
  }
}

input.addEventListener('input', update);
input.addEventListener('blur', () => { editing = false; });
erase.addEventListener('click', clearQuery);
form.addEventListener('submit', event => {
  event.preventDefault();
  const result = catalogue.querySelector('li:not([hidden]) a');
  (result || empty.querySelector('a')).focus();
});
document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (!filtered && (link === reset || empty.contains(link))) {
    event.preventDefault();
    clearQuery();
  } else {
    savePosition();
  }
});
window.addEventListener('popstate', restore);
window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
restore();
