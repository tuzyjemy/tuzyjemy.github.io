// GoatCounter's pixel API accepts a path alone. The stock client also sends
// location.search, even with a custom path. Do not load it alongside this file.
const { pageview, endpoint } = document.currentScript.dataset;
if (location.origin === 'https://tuzyjemy.pl' && location.href === pageview &&
    window.top === window && !document.prerendering && window.fetch) {
  countPage();
}

function countPage() {
  // Honour existing opt-outs from the old script. Never write browser storage.
  try {
    if (localStorage.getItem('skipgc') === 't') return;
  } catch {
    return;
  }

  const url = new URL(endpoint);
  url.searchParams.set('p', new URL(pageview).pathname);
  fetch(url, {
    mode: 'no-cors',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store'
  }).catch(() => {}); // The document works independently of the counter.
}
