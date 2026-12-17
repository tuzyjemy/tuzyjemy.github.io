'use strict';

const sharing = document.querySelector('.sharing');
const status = sharing.querySelector('[role="status"]');
const url = document.querySelector('link[rel="canonical"]').href;
const share = sharing.querySelector('[data-share]');
sharing.hidden = false;

if (navigator.share) {
  share.hidden = false;
  share.addEventListener('click', async () => {
    status.textContent = '';
    try {
      await navigator.share({ title: document.title, url });
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Nie udało się udostępnić. Skopiuj link.';
    }
  });
}

// The legacy letter shortcode specifies a selector. An empty value copies the article URL.
for (const button of document.querySelectorAll('[data-copy]')) {
  const target = button.dataset.copy && document.querySelector(button.dataset.copy);
  const feedback = target ? document.createElement('span') : status;
  if (target) {
    feedback.setAttribute('role', 'status');
    button.after(feedback);
  }
  let timer;
  button.addEventListener('click', async () => {
    clearTimeout(timer);
    const text = target ? target.innerText : url;
    feedback.textContent = '';
    try {
      await navigator.clipboard.writeText(text);
      feedback.textContent = button.dataset.copiedLabel;
      timer = setTimeout(() => { feedback.textContent = ''; }, 3000);
    } catch {
      feedback.textContent = 'Skopiuj ręcznie';
      const field = document.createElement('textarea');
      field.readOnly = true;
      field.setAttribute('aria-label', feedback.textContent);
      field.value = text;
      feedback.append(field);
      field.focus();
      field.select();
    }
  });
}

// Expose the chart's labels, values and source links to screen readers.
for (const chart of document.querySelectorAll('.slupki[role="img"]')) {
  chart.setAttribute('role', 'group');
}

const observer = new ResizeObserver(entries => {
  for (const { target } of entries) {
    const wide = target.scrollWidth > target.clientWidth;
    target.classList.toggle('scrollable', wide);
    if (wide) target.tabIndex = 0;
    else target.removeAttribute('tabindex');
  }
});
for (const table of document.querySelectorAll('.table-wrap')) observer.observe(table);
