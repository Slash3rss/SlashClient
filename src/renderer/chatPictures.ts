import { t } from '../shared/i18n';
import { el, icon } from './dialog';

/**
 * Pictures in the chats (friends, groups, communities): fetched when they come into view, the last ones
 * kept, and one that did not come says whether it is gone for good or may be tried again.
 */

/** The server has no such picture (any more); anything else (no connection, too many at once) may pass. */
export const pictureGone = (err: unknown) => /\bsocial:(?:not_found|http_404)\b/.test(String((err as Error)?.message ?? err));

/** The pictures shown last, as data: addresses (each takes megabytes, so not all of them). */
export class PictureStore {
  private readonly kept = new Map<string, Promise<string>>();
  constructor(private readonly max = 50) {}

  has(id: string): boolean {
    return this.kept.has(id);
  }

  get(id: string, load: () => Promise<string>): Promise<string> {
    let url = this.kept.get(id);
    if (!url) {
      url = load();
      // a failed one is asked for again next time
      url.catch(() => this.kept.delete(id));
    }
    // the one used now goes last, the longest unused falls out
    this.kept.delete(id);
    this.kept.set(id, url);
    if (this.kept.size > this.max) this.kept.delete([...this.kept.keys()][0]);
    return url;
  }
}

const store = new PictureStore();
const waiting = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;

/** Runs once the card is in view (or nearly): a long chat does not fetch all its pictures at once. */
function whenSeen(card: HTMLElement, run: () => void) {
  observer ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      observer!.unobserve(e.target);
      waiting.get(e.target)?.();
    }
  }, { scrollMargin: '300px' });
  waiting.set(card, run);
  observer.observe(card);
}

/** Fills a chat's card with its picture, bigger on click. `img` has the picture's size already, so the chat does not jump. */
export function loadPicture(card: HTMLElement, img: HTMLImageElement, o: { id: string; load: () => Promise<string>; gone: string }) {
  const show = () => store.get(o.id, o.load).then((src) => {
    img.src = src;
    img.addEventListener('click', () => showPicture(src));
  }, (err) => {
    const inside = [...card.childNodes];
    card.classList.add('unreadable');
    if (pictureGone(err)) return card.replaceChildren(icon('fa-image'), el('span', { textContent: o.gone }));
    const again = el('button', { type: 'button' }, icon('fa-rotate-right'), t(' Spróbuj ponownie'));
    again.addEventListener('click', () => {
      card.classList.remove('unreadable');
      card.replaceChildren(...inside);
      void show();
    });
    card.replaceChildren(el('span', { textContent: t('Nie udało się pobrać obrazu.') }), again);
  });
  if (store.has(o.id)) void show();
  else whenSeen(card, () => void show());
}

/** The picture over the whole window; a click or Esc closes it. */
function showPicture(src: string) {
  const close = () => {
    box.remove();
    removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  const box = el('div', { className: 'fr-lightbox' }, el('img', { src, alt: '' }));
  box.addEventListener('click', close);
  addEventListener('keydown', onKey);
  document.body.append(box);
}
