// GitHub Pages serves the root 404 document for missing paths in all languages.
// Use only the language switcher's own static URLs. Keep the requested URL intact.
const menu = document.currentScript.dataset;
async function localize() {
  const language = location.pathname.split('/')[1];
  if (!language || language === document.documentElement.lang) return;
  const link = Array.from(document.querySelectorAll('.languages a'))
    .find(anchor => anchor.hreflang === language);
  if (!link || link.origin !== location.origin) return;

  const response = await fetch(link.href, { referrerPolicy: 'no-referrer', redirect: 'error' });
  if (!response.ok) return;
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  if (page.documentElement.lang !== language || !page.querySelector('main.missing')) return;
  if (document.activeElement !== document.body || document.querySelector('details[open]')) return;

  document.documentElement.lang = language;
  document.title = page.title;
  document.body.replaceWith(page.body);
}

// Initialise the shared menu on the final header. Native links and details
// remain usable if either local resource fails to load.
function enableMenu() {
  const script = document.createElement('script');
  script.src = menu.src;
  script.integrity = menu.integrity;
  document.head.append(script);
}
localize().then(enableMenu, enableMenu);
