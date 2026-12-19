(() => {
  const panel = document.querySelector('[data-history]');
  const catalogue = document.querySelector('[data-archive]');
  if (!panel && !catalogue) return;

  // A single, server-rendered panel moves between the matching archive rows.
  const body = panel?.querySelector('#case-body');
  const reopen = panel?.querySelector('.case-reopen');
  const switches = panel?.querySelector('.case-switch');
  const sections = [...document.querySelectorAll('[data-case]')];
  const query = catalogue?.querySelector('#query');
  let trigger, selected, topic;
  let typing = false;

  // Carry only the search and actual UI state, never the incoming query string.
  function syncLanguages(includeHistory = true) {
    const params = new URLSearchParams();
    if (topic && topic !== 'all') params.set('temat', topic);
    if (query?.value) params.set('q', query.value);
    if (includeHistory && panel && !panel.hidden && !body.hidden && selected) {
      params.set('historia', selected);
      if (trigger) params.set('wpis', trigger.closest('article').dataset.id);
    }
    for (const link of document.querySelectorAll('.languages a[hreflang], .lang-menu a[lang]')) {
      link.search = params.toString();
    }
  }

  function select(id, allowed) {
    selected = allowed.includes(id) ? id : allowed[0];
    for (const section of sections) section.hidden = section.dataset.case !== selected;
    switches.hidden = allowed.length < 2;
    for (const button of switches.children) {
      button.hidden = !allowed.includes(button.dataset.select);
      button.setAttribute('aria-pressed', button.dataset.select === selected);
    }
  }

  function show(button, id) {
    trigger?.setAttribute('aria-expanded', false);
    trigger = button;
    trigger?.setAttribute('aria-expanded', true);
    if (trigger) trigger.closest('article').after(panel);
    select(id, trigger ? trigger.dataset.cases.split(' ') : sections.map(s => s.dataset.case));
    panel.hidden = body.hidden = false;
    reopen.hidden = true;
    reopen.setAttribute('aria-expanded', true);
  }

  function hide() {
    if (!panel) return;
    if (catalogue) {
      panel.hidden = true;
      trigger?.setAttribute('aria-expanded', false);
      trigger = null;
    } else {
      body.hidden = true;
      reopen.hidden = false;
      reopen.setAttribute('aria-expanded', false);
    }
  }

  function remember() {
    history.replaceState({...history.state, archiveY: scrollY}, '');
  }

  function change(mutate, replace = false) {
    const url = new URL(location.href);
    mutate(url.searchParams);
    if (url.hash === '#historia') url.hash = '';
    if (url.href === location.href) return;
    if (!replace) remember();
    history[replace ? 'replaceState' : 'pushState']({}, '', url);
  }

  function saveCase() {
    typing = false;
    change(params => {
      params.set('historia', selected);
      if (trigger) params.set('wpis', trigger.closest('article').dataset.id);
      else params.delete('wpis');
    });
    syncLanguages();
  }

  function close() {
    const target = trigger || reopen;
    change(params => {
      params.delete('historia');
      params.delete('wpis');
    });
    hide();
    syncLanguages();
    target.focus({preventScroll: true});
  }

  if (panel) {
    const closeButton = panel.querySelector('.case-close');
    closeButton.hidden = false;
    closeButton.addEventListener('click', close);
    reopen.addEventListener('click', () => {
      show(null, selected);
      saveCase();
      body.focus({preventScroll: true});
    });
    switches.addEventListener('click', event => {
      const button = event.target.closest('[data-select]');
      if (!button) return;
      select(button.dataset.select, [...switches.children].filter(b => !b.hidden).map(b => b.dataset.select));
      saveCase();
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || body.hidden || panel.hidden) return;
      if (catalogue ? !event.target.closest('header,input') : panel.contains(event.target)) close();
    });
  }

  if (!catalogue) {
    function restoreArticle() {
      const id = new URL(location.href).searchParams.get('historia');
      show(null, id);
      syncLanguages(id === selected);
      if (id === selected && !location.hash && history.state?.archiveY == null) panel.scrollIntoView({behavior: 'instant'});
    }
    restoreArticle();
    window.addEventListener('popstate', restoreArticle);
    return;
  }

  // Normalize textual dates and filing numbers on both sides of the comparison.
  const norm = s => s.toLowerCase().replace(/\s+/g,' ').replaceAll('ł','l').normalize('NFD').replace(/\p{M}/gu,'')
    .replace(/[‐‑‒–—−-]/g,'-').replace(/\s*([./-])\s*/g,'$1')
    .replace(/(\d{1,2})\.(\d{1,2})\.(\d{4})/g,(_,d,m,y)=>d.padStart(2,'0')+'.'+m.padStart(2,'0')+'.'+y)
    .replace(/(\d{4})-(\d\d)-(\d\d)/g,'$3.$2.$1')
    .replace(/\b(\d{1,2}) (stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|wrzesnia|pazdziernika|listopada|grudnia) (\d{4})\b/g,
      (_,d,m,y)=>d.padStart(2,'0')+'.'+String('stycznia lutego marca kwietnia maja czerwca lipca sierpnia wrzesnia pazdziernika listopada grudnia'.split(' ').indexOf(m)+1).padStart(2,'0')+'.'+y)
    .replace(/\b(?:wsc-iv|bksp|bsz|bbkn|c-?\d+)\b(?:[-./][a-z0-9]+)+/g,id=>id.replace(/[-./]/g,''))
    .replace(/\b(\d\d)\.(\d\d)\.(\d{4})\b/g,'$1$2$3')
    .replace(/[^\p{L}\d]+/gu,' ').trim();

  const filters = catalogue.querySelector('#filters');
  const total = catalogue.querySelector('#total');
  const initialCount = total.textContent;
  const clear = catalogue.querySelector('#emptyQuery');
  const reset = catalogue.querySelector('#reset');
  const empty = catalogue.querySelector('.no-results');
  const months = catalogue.querySelectorAll('.month');
  const rows = [...catalogue.querySelectorAll('.post')].map(post => ({
    post,
    topics: post.dataset.topics.split('|'),
    words: norm([post.dataset.search, post.dataset.topics, post.textContent, post.closest('.month').querySelector('h2').textContent].join(' ')),
    button: post.querySelector('[data-cases]')
  }));

  function filter(value) {
    topic = [...filters.children].some(b => b.dataset.topic === value) ? value : 'all';
    for (const button of filters.children) {
      const active = button.dataset.topic === topic;
      button.setAttribute('aria-pressed', active);
      if (button.hasAttribute('data-secondary')) button.hidden = !active;
    }
    const terms = norm(query.value).split(' ');
    let count = 0;
    for (const {post, topics, words} of rows) {
      post.hidden = (topic !== 'all' && !topics.includes(topic)) ||
        !terms.every(term => words.includes(term) || (term === 'petycja' && words.includes('petycj')));
      if (!post.hidden) count++;
    }
    for (const month of months) month.hidden = !month.querySelector('.post:not([hidden])');
    empty.hidden = count > 0;
    clear.hidden = !query.value;
    reset.hidden = !query.value && topic === 'all';
    total.textContent = reset.hidden ? initialCount :
      [total.dataset.results, count, total.dataset.of, rows.length].join(' ');
  }

  function update(value, editing = false) {
    change(params => {
      if (value === 'all') params.delete('temat');
      else params.set('temat', value);
      if (query.value) params.set('q', query.value);
      else params.delete('q');
      params.delete('historia');
      params.delete('wpis');
    }, typing && editing);
    typing = editing;
    hide();
    filter(value);
    syncLanguages();
  }

  function restore() {
    typing = false;
    const params = new URL(location.href).searchParams;
    query.value = params.get('q') || '';
    hide();
    filter(params.get('temat'));
    const id = params.get('historia');
    const key = params.get('wpis');
    const row = id && rows.find(({post, button}) => !post.hidden && (!key || key === post.dataset.id) &&
      button?.dataset.cases.split(' ').includes(id));
    if (row) show(row.button, id);
    syncLanguages();
    const y = history.state?.archiveY;
    if (y != null || row) document.fonts.ready.then(() => requestAnimationFrame(() => {
      if (y != null) scrollTo(0, y);
      else panel.scrollIntoView();
    }));
  }

  for (const {button} of rows) {
    if (!button) continue;
    button.hidden = false;
    button.addEventListener('click', () => {
      if (button === trigger) return close();
      const top = button.getBoundingClientRect().top;
      show(button);
      saveCase();
      // Keep the clicked row in place if the previous panel was above it.
      const shift = button.getBoundingClientRect().top - top;
      if (shift) window.scrollBy({top: shift, behavior: 'instant'});
    });
  }
  query.form.hidden = catalogue.querySelector('.toolbar').hidden = false;
  query.form.addEventListener('submit', event => {
    event.preventDefault();
    typing = false;
  });
  query.addEventListener('input', () => update(topic, true));
  query.addEventListener('blur', () => { typing = false; });
  clear.addEventListener('click', () => {
    query.value = '';
    update(topic);
    query.focus();
  });
  filters.addEventListener('click', event => {
    const button = event.target.closest('[data-topic]');
    if (button) update(button.dataset.topic);
  });
  function resetAll() {
    query.value = '';
    update('all');
    query.focus();
  }
  reset.addEventListener('click', resetAll);
  catalogue.querySelector('#restart').addEventListener('click', resetAll);
  document.addEventListener('click', event => {
    if (event.target.closest('a[href]')) remember();
  });
  window.addEventListener('popstate', restore);
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
  restore();
})();
