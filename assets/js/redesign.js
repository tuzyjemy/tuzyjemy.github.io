'use strict';

const panels = Array.from(document.querySelectorAll('header details[name="header-panels"]'));
const closeOthers = target => {
  for (const panel of panels) {
    if (panel.open && !panel.contains(target)) panel.open = false;
  }
};

for (const panel of panels) {
  panel.addEventListener('toggle', () => {
    if (panel.open) closeOthers(panel);
  });
}

document.addEventListener('pointerdown', event => closeOthers(event.target));
document.addEventListener('focusin', event => closeOthers(event.target));
document.addEventListener('click', event => {
  if (event.target.closest('a[href]')) closeOthers(null);
  else closeOthers(event.target);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const panel = panels.find(item => item.open);
  if (!panel) return;
  event.preventDefault();
  panel.open = false;
  panel.querySelector('summary').focus();
});
window.addEventListener('pageshow', () => closeOthers(null));
window.matchMedia('(min-width: 1081px)').addEventListener('change', () => closeOthers(null));
