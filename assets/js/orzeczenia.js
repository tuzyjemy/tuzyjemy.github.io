// The static list stays available when the request fails or scripting is off.
const $ = (s) => document.querySelector(s),
  $$ = (s) => Array.from(document.querySelectorAll(s));
const container = $('.interactive');
const t = JSON.parse($('#orz-labels').textContent);
const lang = document.documentElement.lang.split('-')[0];
async function start() {
  container.setAttribute('aria-busy', 'true');
  $('#query').placeholder = t.loading;
  $('#query').disabled = $('.submit').disabled = true;
  container.hidden = false;
  try {
    const response = await fetch(container.dataset.source, { referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error('Public register unavailable');
    initialize(await response.json());
    $('.offline').hidden = true;
    $('#query').disabled = $('.submit').disabled = false;
    container.removeAttribute('aria-busy');
  } catch (error) {
    container.hidden = true;
    $('.offline [role=status]').textContent = t.failure;
    console.error(error);
  }
}
start();

function initialize({ items, catalog, courts, lastAnalyzed }) {
  const mq = matchMedia('(max-width: 930px)'),
    phone = matchMedia('(max-width: 700px)');
  const drawer = $('#drawer'),
    search = $('#query'),
    results = $('#results'),
    size = 25;
  const sortElement = $('.sort');
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
    );
  const number = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const date = (v) => v.split('-').reverse().join('.');
  const norm = (s) =>
    String(s)
      .toLowerCase()
      .replaceAll('ł', 'l')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^\p{L}0-9]+/gu, ' ')
      .replace(/\bartykul\b/g, 'art')
      .replace(/\bart\s*(\d+)\s*([a-z])\b/g, 'art $1$2')
      .trim();
  const compact = (s) => norm(s).replaceAll(' ', '');
  const collator = new Intl.Collator('pl', { numeric: true });
  const order = (a, b) => collator.compare(a, b);
  const mapOf = (xs, fn) => Object.fromEntries(xs.map((x) => [x, fn(x)]));
  const values = (key) => [...new Set(items.map((r) => r[key]))];
  const byId = new Map(items.map((r) => [r.id, r]));

  const reasonName = (code) =>
    lang === 'pl' && code === 'court_fee_unpaid' ? 'Nieopłacony wpis sądowy' : catalog[code][lang][0];
  const pesel = ['missing_pesel', 'missing_statutory_representative_pesel'];
  const bundles = [
    ['PESEL', pesel],
    [t.fee, ['court_fee_unpaid']],
    ['Ponaglenie', ['ponaglenie_issue']],
    [t.power, ['missing_power_of_attorney']],
    [t.sign, ['missing_signature']],
  ];
  const translate = (codes) => mapOf(codes, (k) => t[k]);
  const sourceNames = { cbosa: 'CBOSA', wykaz: t.wykaz };
  const reasonIndex = mapOf(Object.keys(catalog), (k) =>
    norm(
      [
        ...catalog[k].pl,
        ...catalog[k][lang],
        k === 'court_fee_unpaid' ? 'Nieopłacony wpis sądowy' : '',
        k === 'ponaglenie_issue' ? 'ponaglenie' : '',
      ].join(' '),
    ),
  );
  const frequencies = mapOf(Object.keys(catalog), () => 0);
  for (const r of items) for (const k of r.reasons) frequencies[k]++;
  const reasonOrder = Object.keys(catalog).sort(
    (a, b) => frequencies[b] - frequencies[a] || order(reasonName(a), reasonName(b)),
  );
  const courtOrder = Object.keys(courts).sort((a, b) => order(courts[a][1], courts[b][1]));
  const courtIndex = mapOf(courtOrder, (k) => [...courts[k], t.courtAliases[k]].join(' '));
  const groups = {
    court: [t.court, mapOf(courtOrder, (k) => courts[k][0])],
    year: [t.year, mapOf([...new Set(items.map((r) => r.date.slice(0, 4)))], (x) => x)],
    kind: [t.kind, translate(values('kind'))],
    nature: [t.nature, translate(['merits', 'procedure'])],
    result: [t.result, translate(values('result'))],
    reasons: [t.reasons, mapOf(reasonOrder, reasonName)],
    appeal: [t.appeal, translate(['review', 'related', 'filed', 'none', 'unknown'])],
    source: [t.source, sourceNames],
    available: [t.available, translate(['yes', 'no'])],
    form: [t.form, translate(values('form'))],
  };
  const keys = Object.keys(groups);
  for (const r of items) {
    r.year = r.date.slice(0, 4);
    r.available = r.doc ? 'yes' : 'no';
    r.docs = [r.sig, ...r.nsa.map((n) => n.sig)].map(compact);
    r.base = norm(
      [
        r.sig,
        courtIndex[r.court],
        courts[r.court][0].replace('WSA', 'Wojewódzki Sąd Administracyjny'),
        r.topic,
        r.kind === 'other' ? '' : t[r.kind],
        t[r.nature],
        t[r.result],
        t[r.form],
        r.nsa.length ? 'NSA Naczelny Sąd Administracyjny' : '',
        ...r.nsa.map((n) => n.sig),
      ].join(' '),
    );
    r.index = ' ' + [r.base, ...r.reasons.map((k) => reasonIndex[k]), norm(r.description)].join(' ');
  }
  const nsaText = { ...translate(['reversed', 'confirmed', 'partially_modified']), unknown: t.unclear };
  const chipIcon = '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="m3 6 5 5 5-5"/></svg>';
  const external = '<svg aria-hidden="true" viewBox="0 0 20 20"><path d="M4 16 16 4M5 4h11v11"/></svg>';
  const linkIcon = $('.share svg').outerHTML;
  const magnify = $('.lookup svg').outerHTML;
  const init = () => ({
    q: '',
    sort: 'new',
    page: 1,
    id: '',
    section: '',
    filters: mapOf(keys, () => []),
  });
  let state = init(),
    hits = [],
    counts,
    missing = false,
    terms = [],
    typing = false,
    timer,
    toastTimer;
  const attr = (key, code) =>
    key === 'court'
      ? courtIndex[code]
      : key === 'reasons'
        ? reasonIndex[code]
        : groups[key][1][code];
  // Convert old query-string links once. New searches stay in the fragment.
  const legacy = new URLSearchParams(location.search).get('q');
  if (legacy !== null)
    history.replaceState(
      null,
      '',
      location.pathname + (location.hash || '#' + new URLSearchParams({ q: legacy })),
    );
  function read() {
    const h = new URLSearchParams(location.hash.slice(1));
    state = init();
    for (const k of keys)
      state.filters[k] = [
        ...new Set(
          h
            .getAll(k)
            .flatMap((v) => v.split(','))
            .filter((v) => Object.hasOwn(groups[k][1], v)),
        ),
      ];
    state.q = h.get('q') || '';
    state.page = Math.max(1, parseInt(h.get('p')) || 1);
    state.id = h.get('id') || '';
    state.section = h.get('section') === 'stats' ? 'stats' : '';
    missing = !!state.id && !byId.has(state.id);
    if (missing) state.id = '';
    state.sort = ['new', 'old', 'court', 'sig'].includes(h.get('sort')) ? h.get('sort') : 'new';
  }
  function hash(id, selection = false) {
    const h = new URLSearchParams();
    if (!id) {
      if (state.q.trim()) h.set('q', state.q.trim());
      for (const k of keys) if (state.filters[k].length) h.set(k, state.filters[k].join(','));
      if (state.sort !== 'new') h.set('sort', state.sort);
      if (state.section) h.set('section', state.section);
      if (state.page > 1 && (!state.id || selection)) h.set('p', state.page);
    }
    if (!selection && (id || state.id)) h.set('id', id || state.id);
    return h.size ? '#' + h.toString() : '';
  }
  function publish(replace = false) {
    const h = hash();
    if (h !== location.hash)
      history[replace ? 'replaceState' : 'pushState'](null, '', h || location.href.split('#')[0]);
    for (const a of $$('.languages a')) a.hash = h;
  }
  // Counts ignore the current group, so OR choices stay available.
  function tally() {
    terms = norm(state.q).split(' ').filter(Boolean);
    const isSig = /^(?:[ivx]+\s*)?(?:sab?|so|osk|oz|op|gz|gsk|fz|fsk)\s*[a-z]*\s*\d+/i.test(
      terms.join(' '),
    );
    const needle = terms.join('');
    const fullSig =
      /^[ivx]+(?:sab?|so|osk|oz|gsk|gz|fz|fsk|op)[a-z]*\d{3,}$/.test(needle) &&
      /\d\s*[/.-]\s*\d{2}$/.test(state.q.trim());
    const active = keys.filter((k) => state.filters[k].length);
    counts = mapOf(keys, () => Object.create(null));
    hits = [];
    for (const r of items) {
      if (
        isSig
          ? !r.docs.some((x) => (fullSig ? x === needle : x.includes(needle)))
          : !terms.every((t) => r.index.includes(' ' + t))
      )
        continue;
      let missed = '';
      for (const k of active) {
        if (
          k === 'reasons'
            ? r.reasons.some((x) => state.filters[k].includes(x))
            : state.filters[k].includes(r[k])
        )
          continue;
        if (missed) {
          missed = 'multiple';
          break;
        }
        missed = k;
      }
      if (missed === 'multiple') continue;
      if (!missed) hits.push(r);
      for (const k of missed ? [missed] : keys) {
        const dest = counts[k];
        if (k === 'reasons') {
          for (const code of r.reasons) dest[code] = (dest[code] || 0) + 1;
        } else dest[r[k]] = (dest[r[k]] || 0) + 1;
      }
    }
    if (state.sort === 'old') hits.sort((a, b) => order(a.date, b.date));
    if (state.sort === 'court') hits.sort((a, b) => order(courts[a.court][1], courts[b.court][1]));
    if (state.sort === 'sig') hits.sort((a, b) => order(a.sig, b.sig));
    if (state.id) {
      const i = hits.indexOf(byId.get(state.id));
      if (i < 0) {
        state = Object.assign(init(), { id: state.id });
        return tally();
      }
      state.page = Math.floor(i / size) + 1;
    }
    state.page = Math.min(state.page, Math.max(1, Math.ceil(hits.length / size)));
  }

  function sizeSearch() {
    search.placeholder = innerWidth < 380 ? t.tiny : mq.matches ? t.small : t.search;
    const icon = phone.matches ? magnify : arrow;
    if ($('.submit svg').outerHTML !== icon) $('.submit svg').outerHTML = icon;
  }
  const arrow = $('.submit svg').outerHTML;
  function mountFilters() {
    const mobile = mq.matches;
    if (!mobile && drawer.open) drawer.close();
    $(mobile ? '.options' : '.tools').append(sortElement);
    sizeSearch();
    const group = $('#groups');
    (mobile ? $('#mobile-groups') : $('.filters')).append(group);
    function build(k) {
      let [label, choices] = groups[k],
        long = ['court', 'reasons'].includes(k),
        codes = Object.keys(choices);
      if (k === 'year') codes.reverse();
      return (
        '<details class="facet" data-group="' +
        k +
        '"><summary><span>' +
        label +
        '</span><b hidden></b>' +
        chipIcon +
        '</summary><div class="popup">' +
        (long
          ? '<label class="find">' +
            magnify +
            '<input type="search" aria-label="' +
            t.filterlist +
            ' · ' +
            label +
            '" placeholder="' +
            (k === 'court' ? t.findcourt : t.findreason) +
            '"></label>'
          : '') +
        '<div class="choices">' +
        codes
          .map(
            (code) =>
              '<label><input type="checkbox" value="' +
              esc(code) +
              '"><span>' +
              esc(choices[code]) +
              '</span><small></small></label>',
          )
          .join('') +
        '</div><p class="no-match" hidden>' +
        t.nooptions +
        '</p>' +
        (!mobile ? '<button class="done">' + t.done + '</button>' : '') +
        '</div></details>'
      );
    }
    group.innerHTML =
      keys.slice(0, 6).map(build).join('') +
      '<button class="more" aria-controls="advanced" aria-expanded="false">' +
      $('#dialog-open svg').outerHTML +
      '<span>' +
      t.more +
      '</span></button><div class="advanced" id="advanced" hidden>' +
      keys.slice(6).map(build).join('') +
      '</div>';
    $('.fast').innerHTML =
      '<span>' +
      t.popular +
      '</span>' +
      bundles.map(([label], i) => '<button data-quick="' + i + '">' + label + '</button>').join('');
  }
  // Keep the popup within the viewport when translated controls wrap.
  function positionMenu() {
    const popup = $('.facet[open] .popup');
    if (!popup || mq.matches) return;
    popup.style.removeProperty('--offset');
    const rect = popup.getBoundingClientRect();
    const offset = Math.max(
      12 - rect.left,
      Math.min(0, document.documentElement.clientWidth - 12 - rect.right),
    );
    popup.style.setProperty('--offset', offset + 'px');
  }
  $('#groups').addEventListener('toggle', positionMenu, true);
  function more(open) {
    $('.more').setAttribute('aria-expanded', open);
    $('.more span').textContent = open ? t.less : t.more;
    $('.advanced').hidden = !open;
  }
  function narrow(el) {
    const k = el.dataset.group,
      query = norm(el.querySelector('.find input')?.value || '');
    let visible = 0;
    for (const label of el.querySelectorAll('.choices label')) {
      const input = label.firstElementChild;
      label.hidden = !!query && !norm(attr(k, input.value)).includes(query);
      if (!label.hidden) visible++;
    }
    el.querySelector('.no-match').hidden = !!visible;
  }
  function filterUI() {
    const active = [];
    for (const el of $$('.facet')) {
      const k = el.dataset.group,
        selection = state.filters[k],
        badge = el.querySelector('summary b');
      badge.hidden = !selection.length;
      badge.textContent = selection.length;
      el.classList.toggle('selected', !!selection.length);
      for (const checkbox of el.querySelectorAll('.choices input')) {
        const code = checkbox.value,
          n = counts[k][code] || 0;
        checkbox.checked = selection.includes(code);
        checkbox.disabled = !checkbox.checked && !n;
        checkbox.parentElement.lastElementChild.textContent = number(n);
      }
      narrow(el);
      for (const code of selection)
        active.push(
          '<button data-drop="' +
            k +
            '" data-value="' +
            esc(code) +
            '">' +
            esc(groups[k][1][code]) +
            '<span aria-hidden="true">×</span></button>',
        );
    }
    $('.chosen').innerHTML =
      active.join('') +
      (active.length ? '<button class="reset" data-clear>' + t.clear + '</button>' : '');
    $('#dialog-open span').textContent = t.filters + (active.length ? ' (' + active.length + ')' : '');
    $('.apply').textContent = t.apply + ' (' + number(hits.length) + ')';
    $$('.fast button').forEach((el, i) => {
      const codes = bundles[i][1],
        on = codes.every((k) => state.filters.reasons.includes(k));
      el.setAttribute('aria-pressed', on);
      el.disabled = !on && !codes.some((k) => counts.reasons[k]);
    });
  }

  function link(doc, label, signature = '') {
    return (
      '<a class="source" href="https://orzeczenia.nsa.gov.pl/doc/' +
      doc +
      '" target="_blank" rel="noopener noreferrer" aria-label="' +
      label +
      ' ' +
      esc(signature) +
      ' (' +
      t.newtab +
      ')">' +
      label +
      external +
      '</a>'
    );
  }
  const sourceOf = (r) =>
    r.doc ? link(r.doc, 'CBOSA', r.sig) : '<span class="paper">' + t.paper + '</span>';
  const tone = (r) =>
    r.result === 'positive' ? 'positive' : r.result === 'negative' ? 'negative' : 'neutral';
  function expanded(r) {
    const mixed = new Set(r.reasons.map((k) => catalog[k].type)).size > 1;
    const extra = r.reasons
      .map(
        (k) =>
          '<li><button class="jump" data-only="reasons" data-value="' +
          k +
          '">' +
          esc(reasonName(k)) +
          '</button>' +
          (mixed ? ' · ' + (catalog[k].type === 'procedural' ? t.procedure : t.merits) : '') +
          '<p>' +
          esc(catalog[k][lang][1]) +
          '</p></li>',
      )
      .join('');
    return (
      '<div class="detail-body"><div><h3>' +
      t.description +
      (r.description ? ' · PL' : '') +
      '</h3><p' +
      (r.description ? ' lang="pl"' : '') +
      '>' +
      esc(r.description || t.nodesc) +
      '</p>' +
      (r.topic ? '<p><b>' + t.topic + ' · PL</b><br><span lang="pl">' + esc(r.topic) + '</span></p>' : '') +
      (extra
        ? '<h4>' +
          t.classification +
          '</h4>' +
          (mixed ? '<p>' + t.mixed + '</p>' : '') +
          '<ul>' +
          extra +
          '</ul>'
        : '') +
      '</div>' +
      '<div class="record-meta"><h4>' +
      t.wsa +
      '</h4><p>' +
      t[r.form] +
      ' · ' +
      date(r.date) +
      '<br>' +
      t[r.nature] +
      ' · ' +
      t[r.result] +
      '</p>' +
      (r.result === 'undecided' ? '<p class="interpretation">' + t.interpret + '</p>' : '') +
      (r.form === 'order' && r.nature === 'merits'
        ? '<p class="interpretation">' + t.ordergroup + '</p>'
        : '') +
      '<h4>' +
      t.appeal +
      '</h4>' +
      (r.nsa.length
        ? r.nsa
            .map(
              (n) =>
                '<p>' +
                (n.doc ? link(n.doc, esc(n.sig)) : esc(n.sig)) +
                ' · ' +
                date(n.date) +
                '<br>' +
                (n.review ? t.review : t.related) +
                ' · ' +
                t[n.result] +
                '</p>',
            )
            .join('') +
          (r.final
            ? '<p><b>' + t.after + '</b><br>' + t[r.final] + ' · ' + nsaText[r.change] + '</p>'
            : '<p>' + t.unconfirmed + '</p>')
        : '<p>' + { unknown: t.unknown, filed: t.filednote, none: t.nonenote }[r.appeal] + '</p>') +
      '<h4>' +
      t.source +
      '</h4><p>' +
      sourceNames[r.source] +
      '<br>' +
      (r.doc ? link(r.doc, t.original) : t.nolink) +
      '</p>' +
      '<button class="copy" data-copy="' +
      r.id +
      '">' +
      linkIcon +
      t.copycase +
      '</button></div></div>'
    );
  }
  // Differences between the statistical categories alone do not prove a reversal.
  function reviewNote(r) {
    if (r.appeal !== 'review') return '';
    const review = r.nsa.find((n) => n.latest && n.review && n.date >= r.date);
    if (!review || review.result !== r.final) return '';
    if (r.change === 'partially_modified') {
      return '<b class="review-delta partial">' + t.partial + '</b>';
    }
    if (r.change !== 'reversed') return '';
    if (r.result === 'negative' && r.final === 'positive') {
      return '<b class="review-delta positive">' + t.after_positive + '</b>';
    }
    if (r.result === 'positive' && r.final === 'negative') {
      return '<b class="review-delta negative">' + t.after_negative + '</b>';
    }
    return '';
  }

  function row(r) {
    const open = state.id === r.id;
    const selected = r.reasons.find((k) => state.filters.reasons.includes(k));
    const matched = r.reasons.find((k) =>
      terms.some((t) => t.length >= 3 && reasonIndex[k].includes(t)),
    );
    const code = matched || selected || r.reasons[0];
    const topic = r.kind === 'other' && r.topic ? r.topic : t[r.kind];
    const extra = r.reasons.length - 1;
    const match = terms.find(
      (t) =>
        t.length >= 3 &&
        !r.base.includes(t) &&
        !r.reasons.some((k) => reasonIndex[k].includes(t)) &&
        norm(r.description).includes(t),
    );
    const hiddenHit =
      code &&
      terms.find(
        (t) =>
          t.length >= 3 &&
          !r.base.includes(t) &&
          reasonIndex[code].includes(t) &&
          !norm(reasonName(code)).includes(t),
      );
    const description = match ? r.description : hiddenHit ? catalog[code][lang][1] : '';
    const sigMatch = terms.length && r.nsa.find((n) => terms.every((t) => compact(n.sig).includes(t)));
    const full = terms.some(
      (t) => t.length >= 3 && norm(r.topic).includes(t) && !norm(topic).includes(t),
    );
    const delta = reviewNote(r);
    const nsa = r.nsa.length && (!delta || sigMatch)
      ? '<span class="nsa-note">' + (sigMatch ? esc(sigMatch.sig) : 'NSA') + '</span>'
      : '';
    return (
      '<article class="row ' +
      (open ? 'opened' : '') +
      '" id="' +
      r.id +
      '"><div class="summary">' +
      '<div class="case-key"><button class="toggle" aria-label="' +
      esc(r.sig) +
      ' · ' +
      date(r.date) +
      '" aria-expanded="' +
      open +
      '" aria-controls="more-' +
      r.id +
      '">' +
      esc(r.sig) +
      '</button>' +
      nsa +
      '<span lang="pl" class="court">' +
      courts[r.court][0] +
      '</span></div>' +
      '<div class="date"><time datetime="' +
      r.date +
      '">' +
      date(r.date) +
      '</time><span>' +
      t[r.form] +
      '</span></div>' +
      '<div class="metadata"><div class="topic">' +
      esc(full ? r.topic : topic) +
      '</div>' +
      '<div class="outcome ' +
      tone(r) +
      '"><strong>' +
      t[r.result] +
      '</strong>' +
      delta +
      '<span>' +
      t[r.nature] +
      '</span></div>' +
      '<div data-label="' +
      t.reasons +
      '" class="reason ' +
      (code ? '' : 'absent') +
      '">' +
      (code
        ? esc(reasonName(code)) +
          (extra ? ' <b aria-label="' + t.additional + '">+' + extra + '</b>' : '')
        : '—') +
      '</div>' +
      '</div><div class="origin">' +
      sourceOf(r) +
      '</div><span class="expander">' +
      chipIcon +
      '</span>' +
      (description
        ? '<div class="excerpt">' +
          (match ? t.description + ' · PL' : t.definition) +
          ' · ' +
          esc(description) +
          '</div>'
        : '') +
      '</div><div class="detail" id="more-' +
      r.id +
      '" ' +
      (open ? '' : 'hidden') +
      '>' +
      (open ? expanded(r) : '') +
      '</div></article>'
    );
  }
  function render() {
    tally();
    if (search.value !== state.q) search.value = state.q;
    $('#hint').classList.toggle('visible', !!state.q.trim());
    $('#sort').value = state.sort;
    $('.erase').hidden = !state.q;
    filterUI();
    const start = (state.page - 1) * size,
      end = Math.min(start + size, hits.length);
    const total = $('#total');
    const count = '(' + number(hits.length) + ')';
    if (total.textContent !== t.results + ' ' + count) {
      total.innerHTML = t.results + ' <span>' + count + '</span>';
    }
    const head =
      '<div class="columns" aria-hidden="true">' +
      [t.casekey, t.date, t.kind, t.result, t.reasons, t.source]
        .map((label) => '<span>' + label + '</span>')
        .join('') +
      '</div>';
    $('#listing').innerHTML =
      (missing ? '<p class="notice">' + t.missing + '</p>' : '') +
      (hits.length
        ? head + hits.slice(start, end).map(row).join('')
        : '<div class="empty"><h3>' +
          t.empty +
          '</h3><p>' +
          t.retry +
          '</p><button class="jump" data-clear>' +
          t.reset +
          '</button></div>');
    const pages = Math.ceil(hits.length / size);
    const pageButton = (p, label) =>
      '<button data-page="' +
      p +
      '" ' +
      (p === state.page ? 'aria-current="page"' : '') +
      (p < 1 || p > pages ? ' disabled' : '') +
      ' aria-label="' +
      (typeof label === 'number' ? t.page + ' ' + p : p === state.page - 1 ? t.prev : t.next) +
      '">' +
      label +
      '</button>';
    let buttons = pageButton(state.page - 1, '←'),
      prior = 0;
    for (let p = 1; p <= pages; p++) {
      if (p !== 1 && p !== pages && Math.abs(p - state.page) > 1) continue;
      if (prior && prior !== p - 1) buttons += '<span>…</span>';
      buttons += pageButton(p, p);
      prior = p;
    }
    $('#paging').innerHTML =
      pages > 1
        ? '<span>' +
          number(start + 1) +
          '–' +
          number(end) +
          ' ' +
          t.of +
          ' ' +
          number(hits.length) +
          '</span><div>' +
          buttons +
          pageButton(state.page + 1, '→') +
          '</div>'
        : '';
  }
  function stats() {
    const from = date(items.at(-1).date),
      to = date(items[0].date);
    const merit = items.filter((r) => r.nature === 'merits'),
      proc = items.filter((r) => r.nature === 'procedure');
    const warsaw = items.filter((r) => r.court === 'warszawa'),
      sourceList = items.filter((r) => r.source === 'wykaz');
    const action = (key, code, label) =>
      '<button class="jump" data-only="' +
      key +
      '" data-value="' +
      code +
      '">' +
      esc(label) +
      '</button>';
    const percent = (rs) => {
      let n = rs.filter((r) => r.result === 'positive').length;
      return rs.length
        ? number(n) +
            ' / ' +
            number(rs.length) +
            ' <b>' +
            new Intl.NumberFormat(lang, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(
              (100 * n) / rs.length,
            ) +
            '%</b>'
        : '—';
    };
    const summary = (key, codes, label) =>
      '<details><summary>' +
      label +
      '</summary><p>' +
      t.ratio +
      '</p>' +
      codes
        .map(
          (code) =>
            '<div class="statline">' +
            action(key, code, key === 'court' ? courts[code][0] : code) +
            '<span>' +
            percent(merit.filter((r) => r[key] === code)) +
            '</span></div>',
        )
        .join('') +
      '</details>';
    const list = reasonOrder
      .filter((k) => catalog[k].type === 'procedural')
      .slice(0, 5)
      .map((k) => [[k], reasonName(k)]);
    list.push([[...pesel, 'missing_address'], t.union]);
    $('#statistics').innerHTML =
      '<p>' +
      t.all +
      ' · ' +
      from +
      ' – ' +
      to +
      ' · ' +
      t.scope +
      '</p>' +
      '<div class="split"><div><h3>' +
      t.rulings +
      '</h3><p>' +
      t.sum +
      ' <b>' +
      number(items.length) +
      '</b></p>' +
      ['merits', 'procedure']
        .map(
          (k) =>
            '<div class="statline">' +
            action('nature', k, t[k]) +
            '<b>' +
            number(k === 'merits' ? merit.length : proc.length) +
            '</b></div>',
        )
        .join('') +
      '<div class="statline"><span>' +
      t.sharepositive +
      '</span><span>' +
      percent(merit) +
      '</span></div>' +
      summary('year', values('year'), t.byyear) +
      summary('court', courtOrder, t.bycourt) +
      '</div>' +
      '<div><h3>' +
      t.procedural +
      '</h3><p>' +
      t.overlap +
      '</p>' +
      list
        .map(
          ([codes, name], i) =>
            '<div class="statline ' +
            (i === list.length - 1 ? 'union' : '') +
            '">' +
            action('reasons', codes.join(','), name) +
            '<b>' +
            number(proc.filter((r) => r.reasons.some((k) => codes.includes(k))).length) +
            '</b></div>',
        )
        .join('') +
      '</div></div>';
    const note = t.warsaw
      .replace('{city}', number(warsaw.filter((r) => r.source === 'cbosa').length))
      .replace('{warsaw}', number(warsaw.length))
      .replace('{links}', number(sourceList.filter((r) => r.doc).length));
    $('#sources').textContent =
      from +
      ' – ' +
      to +
      ' · CBOSA (' +
      number(items.length - sourceList.length) +
      ') · ' +
      t.wykaz +
      ' (' +
      number(sourceList.length) +
      '). ' +
      note +
      ' ' +
      t.analyzed +
      ' ' +
      date(lastAnalyzed) +
      '.';
  }
  function change(replace = false) {
    state.page = 1;
    state.id = '';
    state.section = '';
    missing = false;
    render();
    publish(replace);
  }
  function visit(el, focus = false) {
    if (focus) el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'start' });
  }
  function closeMenus(except) {
    if (mq.matches) return;
    for (const el of $$('.facet[open]')) if (el !== except) el.open = false;
  }
  function toggle(id, keyboard = false) {
    const target = document.getElementById(id);
    if (!target) return;
    const opened = $('.opened');
    if (opened) {
      opened.classList.remove('opened');
      opened.querySelector('.toggle').setAttribute('aria-expanded', 'false');
      const body = opened.querySelector('.detail');
      body.hidden = true;
      body.innerHTML = '';
    }
    state.section = '';
    state.id = opened === target ? '' : id;
    if (state.id) {
      target.classList.add('opened');
      target.querySelector('.toggle').setAttribute('aria-expanded', 'true');
      const body = target.querySelector('.detail');
      body.innerHTML = expanded(byId.get(id));
      body.hidden = false;
      const rect = target.getBoundingClientRect();
      if (rect.top < 0 || rect.top > innerHeight * 0.47) visit(target);
    }
    if (keyboard) target.querySelector('.toggle').focus({ preventScroll: true });
    publish();
  }
  function gotoHash() {
    typing = false;
    closeMenus();
    read();
    if (keys.slice(6).some((k) => state.filters[k].length)) more(true);
    render();
    publish(true);
    align();
  }
  function align() {
    document.fonts.ready.then(() =>
      requestAnimationFrame(() => {
        if (state.id) visit(document.getElementById(state.id));
        else if (state.page > 1) visit(results);
        else if (state.section) visit($('.evidence'));
      }),
    );
  }
  function copy(key) {
    const url = location.origin + location.pathname + (key === 'selection' ? hash(null, true) : hash(key));
    const notify = () => {
      clearTimeout(toastTimer);
      $('#toast').textContent = t.copied;
      toastTimer = setTimeout(() => ($('#toast').textContent = ''), 2500);
    };
    const manual = () => window.prompt(t.copy, url);
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(notify, manual);
    else manual();
  }
  document.addEventListener('change', (e) => {
    const input = e.target;
    typing = false;
    if (input.id === 'sort') {
      state.sort = input.value;
      change();
    }
    if (input.closest('.choices')) {
      const k = input.closest('.facet').dataset.group;
      state.filters[k] = input.checked
        ? [...state.filters[k], input.value]
        : state.filters[k].filter((x) => x !== input.value);
      change();
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.closest('.find')) narrow(e.target.closest('.facet'));
    if (e.target === search) {
      clearTimeout(timer);
      state.q = search.value;
      change(typing);
      typing = true;
      timer = setTimeout(() => (typing = false), 1100);
    }
  });
  $('.lookup').onsubmit = (e) => {
    e.preventDefault();
    typing = false;
    visit(results, true);
  };
  document.addEventListener('pointerdown', (e) => closeMenus(e.target.closest('.facet')));
  document.addEventListener('focusin', (e) => closeMenus(e.target.closest('.facet')));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const group = e.target.closest('.facet[open]');
      if (group && !drawer.open) {
        group.open = false;
        group.querySelector('summary').focus();
        e.preventDefault();
      }
    }
  });
  document.addEventListener('click', (e) => {
    const target = e.target,
      button = target.closest('button'),
      d = button?.dataset;
    if (target.closest('a')) {
      if (target.closest('.skip-link')) {
        e.preventDefault();
        visit($('#tresc'), true);
      }
      return;
    }
    if (
      target === drawer &&
      (e.clientX < drawer.getBoundingClientRect().left || e.clientY < drawer.getBoundingClientRect().top)
    ) {
      drawer.close();
      return;
    }
    if (target.closest('.summary') && (button || !window.getSelection().toString())) {
      toggle(target.closest('article').id, e.detail === 0);
      return;
    }
    if (!button) return;
    typing = false;
    if (button.matches('.erase')) {
      state.q = '';
      change();
      search.focus();
      return;
    }
    if (button.matches('.more')) {
      more($('.advanced').hidden);
      return;
    }

    if (button.matches('.done')) {
      const el = button.closest('.facet');
      el.open = false;
      el.querySelector('summary').focus();
      return;
    }
    if (button.id === 'dialog-open') {
      drawer.showModal();
      return;
    }
    if ('close' in d) {
      drawer.close();
      return;
    }
    if ('clear' in d) {
      if (button.closest('.empty')) state = init();
      else state.filters = init().filters;
      $$('.find input').forEach((el) => (el.value = ''));
      change();
      if (!drawer.open) search.focus();
      return;
    }
    if (d.quick !== undefined) {
      const codes = bundles[+d.quick][1],
        active = state.filters.reasons;
      state.filters.reasons = codes.every((k) => active.includes(k))
        ? active.filter((x) => !codes.includes(x))
        : [...new Set([...active, ...codes])];
      change();
      return;
    }
    if (d.drop) {
      state.filters[d.drop] = state.filters[d.drop].filter((x) => x !== d.value);
      change();
      ($('.chosen button') || search).focus({ preventScroll: true });
      return;
    }
    if (d.only) {
      state = init();
      state.filters[d.only] = d.value.split(',');
      if (d.only === 'year' || d.only === 'court') state.filters.nature = ['merits'];
      change();
      visit(results, true);
      return;
    }
    if (d.copy) {
      copy(d.copy);
      return;
    }
    if (d.page) {
      state.page = +d.page;
      state.section = '';
      state.id = '';
      render();
      publish();
      visit(results, true);
    }
  });
  mq.addEventListener('change', () => {
    mountFilters();
    if (keys.slice(6).some((k) => state.filters[k].length)) more(true);
    filterUI();
  });

  window.addEventListener('resize', () => {
    sizeSearch();
    positionMenu();
  });
  window.addEventListener('hashchange', () => {
    if (hash() !== location.hash) gotoHash();
  });
  mountFilters();
  stats();
  gotoHash();
}
