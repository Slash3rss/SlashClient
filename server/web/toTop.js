// The round "back to the top" button in the corner of long pages, shown once a screen has been scrolled.
// Loaded once by the router, which it outlives page changes with (so not part of the page's own body).

import { motionOff } from './common.js';

const button = document.createElement('button');
button.type = 'button';
button.className = 'to-top';
button.innerHTML = '<i class="fa-solid fa-arrow-up" aria-hidden="true"></i>';
button.addEventListener('click', () => {
  scrollTo({ top: 0, behavior: motionOff() ? 'instant' : 'smooth' });
  button.blur();
});

function update() {
  // the admin panel has its own buttons in that corner
  const show = scrollY > innerHeight && !location.pathname.startsWith('/admin');
  if (show === button.classList.contains('shown')) return;
  button.title = document.documentElement.lang === 'en' ? 'Back to the top' : 'Przewiń do góry';
  button.setAttribute('aria-label', button.title);
  button.classList.toggle('shown', show);
}
addEventListener('scroll', update, { passive: true });
document.documentElement.append(button);
update();
