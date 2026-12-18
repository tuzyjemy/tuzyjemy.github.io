'use strict';

const join = document.querySelector('.join');
const choices = Array.from(join.querySelectorAll('#choices a'));
const answers = choices.map(link => document.getElementById(link.hash.slice(1)));
const notice = document.getElementById('first-message');
const send = join.querySelector('.send');
const addresses = join.querySelector('.addresses');

function selectAnswer(answer) {
  answers.forEach((section, index) => {
    section.hidden = section !== answer;
    if (section === answer) choices[index].setAttribute('aria-current', 'location');
    else choices[index].removeAttribute('aria-current');
  });
}

function restoreSection(focus) {
  const target = document.getElementById(location.hash.slice(1));
  const answer = answers.includes(target) ? target :
    answers.find(section => section.id === history.state?.joinAnswer) || answers[0];
  selectAnswer(answer);
  for (const link of document.querySelectorAll('.languages a[hreflang]')) {
    link.hash = target && join.contains(target) ? target.id : '';
  }
  // Keep the same advice next to the email address used for this entry point.
  const contact = target?.id === 'contact' || target?.id === 'contact-heading';
  const anchor = contact ? addresses : send;
  if (anchor.nextElementSibling !== notice) anchor.after(notice);
  if (!focus || !target || !join.contains(target)) return;

  target.focus({preventScroll: true});
  const rect = target.getBoundingClientRect();
  const end = answers.includes(target) ? notice.getBoundingClientRect().bottom : rect.bottom;
  if (!answers.includes(target) || rect.top < 0 || end > innerHeight) {
    target.scrollIntoView({block: 'start'});
  }
}

join.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const active = answers.find(section => !section.hidden);
  if (link.hash !== location.hash) history.pushState({joinAnswer: active.id}, '', link.hash);
  restoreSection(true);
});

restoreSection(false);
join.classList.add('enhanced');
window.addEventListener('hashchange', () => restoreSection(true));
if (location.hash) document.fonts.ready.then(() => restoreSection(true));

for (const button of join.querySelectorAll('.copy')) {
  const source = button.closest('.example, .addresses').querySelector('[data-copy-source]');
  const feedback = button.nextElementSibling;
  let timeout;
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(source.textContent);
      feedback.textContent = join.dataset.copied;
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(source);
      selection.removeAllRanges();
      selection.addRange(range);
      feedback.textContent = join.dataset.manual;
    }
    clearTimeout(timeout);
    timeout = setTimeout(() => { feedback.textContent = ''; }, 5000);
  });
}
