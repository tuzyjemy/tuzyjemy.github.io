(() => {
  'use strict';
  const $ = (s) => document.querySelector(s),
    all = (s) => [...document.querySelectorAll(s)],
    by = (k) => document.getElementById(k);
  const articles = all('article'),
    extras = all('main details'),
    chapters = all('.chapter');
  const shared = $('details[data-family]'),
    home = shared.nextElementSibling;
  const callers = all('.family-link'),
    family = callers.map((l) => l.closest('article').id);
  const trail = $('.trail'),
    toc = $('.toc');
  let owner = '',
    origin = null,
    rev = 0;
  const current = () => {
    try {
      return decodeURIComponent(location.hash.slice(1)) || 'start';
    } catch {
      return 'start';
    }
  };
  const focus = (n) => {
    if (n) {
      if (!n.matches('a,button,summary,[tabindex]')) n.tabIndex = -1;
      n.focus({ preventScroll: true });
    }
  };
  const open = (a) => !a.querySelector('.body').hidden;
  const expand = (a, on) => {
    a.querySelector('.toggle').setAttribute('aria-expanded', String(on));
    a.querySelector('.body').hidden = !on;
  };
  // A single family timeline moves between four articles. Keep every legacy URL addressable.
  const caller = (k) => by(k).querySelector('.family-link');
  const state = () => ({
    open: articles.filter(open).map((a) => a.id),
    extras: extras.filter((d) => d.open).map((d) => d.id),
    owner,
    origin
  });
  const snapshot = () =>
    history.replaceState({ ...state(), y: scrollY, focus: document.activeElement?.id || '' }, '');
  const save = (key, replace = false) => {
    history[replace || current() === key ? 'replaceState' : 'pushState'](state(), '', '#' + key);
    languageLinks();
  };
  function relocate(id, where = null) {
    if (owner) {
      const old = caller(owner);
      old.hidden = false;
      old.setAttribute('aria-expanded', 'false');
    }
    const before = owner || family[0],
      after = id || family[0];
    if (before !== after) {
      for (const node of [shared, ...shared.querySelectorAll('li')]) {
        const suffix = node.id.split('--')[1],
          alias = by(after + '--' + suffix);
        alias.id = node.id;
        node.id = after + '--' + suffix;
        if (node !== shared) node.querySelector('.event-date').hash = node.id;
      }
    }
    owner = id;
    origin = where;
    if (id) {
      const link = caller(id);
      link.before(shared);
      link.hidden = true;
      link.setAttribute('aria-expanded', 'true');
    } else home.before(shared);
    shared.open = !!id;
  }
  function update() {
    const show =
      toc.getBoundingClientRect().bottom < 10 &&
      $('.outro').getBoundingClientRect().top > innerHeight - 65;
    trail.classList.toggle('visible', show);
    const c =
      chapters.filter((c) => c.getBoundingClientRect().top <= Math.min(190, innerHeight * 0.28)).pop() ||
      (chapters[0].getBoundingClientRect().top < innerHeight * 0.7 ? chapters[0] : null);
    if (trail.dataset.key !== (c?.id || '')) {
      trail.dataset.key = c?.id || '';
      $('.trail span').textContent = c?.querySelector('h2').textContent || $('h1').textContent;
      all('.topic').forEach((l) => {
        if (c && l.hash === '#' + c.id) l.setAttribute('aria-current', 'location');
        else l.removeAttribute('aria-current');
      });
    }
  }
  const pad = () => trail.getBoundingClientRect().height || 0;
  function align(n) {
    if (n.id === 'start') {
      window.scrollTo(0, 0);
      update();
      return;
    }
    const top = n.getBoundingClientRect().top + scrollY;
    const offset = n.matches('article')
      ? 5
      : n.matches('li')
        ? 22
        : n.matches('details')
          ? 6
          : n.matches('.chapter')
            ? 0
            : 14;
    window.scrollTo(0, Math.round(top - offset));
    update();
    if (pad()) window.scrollTo(0, Math.round(top - pad() - offset));
    update();
  }
  function position(n, prior) {
    update();
    if (prior != null) window.scrollBy(0, Math.round(n.getBoundingClientRect().top - prior));
    const rect = n.getBoundingClientRect();
    if (rect.top < pad() + 3 || rect.bottom > innerHeight - 5) align(n);
    focus(n);
    update();
  }
  // History traversal restores the previous reading position. A deep link targets the exact disclosure or event.
  function apply(key, { restore = null, where = null, keyboard = true } = {}) {
    ++rev;
    languageLinks();
    const [id, suffix] = key.split('--');
    if (restore?.open) {
      relocate(restore.owner || '', restore.origin);
      articles.forEach((a) => expand(a, restore.open.includes(a.id)));
      extras.forEach((d) => (d.open = restore.extras.includes(d.id)));
    } else if (family.includes(id) && suffix && by(key)) {
      expand(by(id), true);
      if (owner !== id) relocate(id, where);
    }
    const node = by(key) || by('start'),
      a = node.closest('article'),
      d = node.closest('details');
    if (!restore) {
      if (a) expand(a, true);
      if (d) d.open = true;
    }
    const target = node.classList.contains('alias') ? node.closest('li,details') : node;
    if (restore?.y != null) {
      window.scrollTo(0, restore.y);
      update();
    } else align(target);
    if (keyboard) {
      const active = restore?.focus && by(restore.focus);
      if (active && active.getClientRects().length) focus(active);
      else if (target.matches('details')) focus(target.querySelector('summary'));
      else if (target.matches('li[data-event]')) focus(target.querySelector('.event-date'));
      else if (target.matches('article')) focus(target.querySelector('.toggle'));
      else if (target.matches('.chapter')) focus(target.querySelector('h2'));
      else focus(target);
    }
  }
  document.documentElement.classList.add('js');
  history.scrollRestoration = 'manual';
  callers.forEach((l) => {
    l.setAttribute('aria-expanded', 'false');
    l.id = l.closest('article').id + '-open-family';
  });
  relocate('');
  let frame = 0;
  window.addEventListener(
    'scroll',
    () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          update();
        });
    },
    { passive: true }
  );
  window.addEventListener('resize', update);
  for (const a of articles) {
    const button = a.querySelector('.toggle');
    button.id = a.id + '-trigger';
    expand(a, false);
    button.addEventListener('click', () => {
      snapshot();
      ++rev;
      const opening = !open(a);
      if (!opening) {
        if (owner === a.id) relocate('');
        a.querySelectorAll('details').forEach((d) => (d.open = false));
      }
      expand(a, opening);
      save(a.id, !opening);
      const rect = button.getBoundingClientRect();
      if (rect.top < pad() + 4 || (opening && rect.bottom > innerHeight * 0.69)) align(a);
      focus(button);
      update();
    });
  }
  function toggle(d) {
    const a = d.closest('article'),
      s = d.querySelector('summary');
    snapshot();
    if (!d.open) {
      apply(d.id);
      save(d.id);
    } else {
      ++rev;
      const link = d === shared ? caller(owner) : s,
        where = d === shared ? origin : null;
      if (d === shared) relocate('');
      else d.open = false;
      const other = a.querySelector('details[open]');
      save(other?.id || a.id, true);
      position(link, where);
    }
  }
  extras.forEach((d) => {
    const s = d.querySelector('summary');
    s.id = d === shared ? 'family-summary' : d.id + '-summary';
    s.addEventListener('click', (ev) => {
      ev.preventDefault();
      toggle(d);
    });
    d.querySelector('.case-close')?.addEventListener('click', () => toggle(d));
  });
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.key !== 'Escape') return;
    const d = e.target.closest('main details[open]');
    if (d) {
      toggle(d);
      return;
    }
    const a = e.target.closest('article');
    if (a && open(a)) a.querySelector('.toggle').click();
  });
  document.addEventListener('click', (e) => {
    const l = e.target.closest('a[href^="#"]');
    if (!l || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !by(l.hash.slice(1))) return;
    e.preventDefault();
    snapshot();
    const key = l.hash.slice(1),
      where = l.matches('.family-link') ? l.getBoundingClientRect().top : null;
    apply(key, { where });
    save(key);
    if (l.matches('.perma') && navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(location.href)
        .then(() => {
          const label = l.querySelector('span');
          label.dataset.original ||= label.textContent;
          label.textContent = by('start').dataset.copied;
          setTimeout(() => (label.textContent = label.dataset.original), 2000);
        })
        .catch(() => {});
    }
  });
  let handled = '';
  window.addEventListener('popstate', (e) => {
    handled = location.href;
    apply(current(), { restore: e.state?.open ? e.state : null });
    if (!e.state?.open) history.replaceState(state(), '');
    setTimeout(() => (handled = ''), 0);
  });
  window.addEventListener('hashchange', () => {
    if (handled !== location.href) {
      apply(current());
      history.replaceState(state(), '');
    }
    handled = '';
  });
  // Carry the current proposal over when the reader switches languages.
  const languages = all('header .languages a[hreflang]');
  function languageLinks() {
    const key = current();
    for (const a of languages) a.hash = key !== 'start' && by(key) ? key : '';
  }
  const start = current();
  apply(start, { keyboard: false });
  history.replaceState(state(), '');
  const initial = rev;
  window.addEventListener(
    'load',
    () =>
      document.fonts.ready.then(() =>
        requestAnimationFrame(() => {
          if (initial === rev && current() === start) apply(start, { keyboard: false });
          else update();
        })
      ),
    { once: true }
  );
})();
