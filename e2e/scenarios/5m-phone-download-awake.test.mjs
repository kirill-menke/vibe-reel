/* Phone: the screen stays on while a copy is being saved
 * (phone/src/lib/awake.js, called from lib/offline.svelte.js pump()).
 * Saving runs only while the app is on screen, so the app holds a screen wake
 * lock from the Download tap until the queue ends. navigator.wakeLock is
 * replaced in the page by a counter (whether headless Chrome grants the real
 * one is not this test's business); the fake serves no HLS segments, so the
 * copy's PlaybackInfo is left unanswered and it stays "Starting" until it is
 * paused from Downloads, as in 5i-phone-season-download.
 * UI-agnostic: the action's caption, the sheet's button, the row's text. */
import { test, assert } from '../lib/runner.mjs';
import { movie } from '../lib/world.mjs';
import { bootPhone, openTab, tapIn, sheetUp, topHas } from '../lib/phone.mjs';

const lock = (page) => page.eval(() => ({ ...window.__wake }));

test('phone download awake: the Download tap takes one screen wake lock, pausing the copy in Downloads releases it', { app: 'phone', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const m = movie(srv.world, 0);
  await bootPhone(t);
  await page.eval(() => {
    window.__wake = { asked: 0, type: null, released: 0 };
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async (type) => {
          window.__wake.asked++;
          window.__wake.type = type;
          const s = new EventTarget();
          s.released = false;
          s.release = async () => {
            if (s.released) return;
            s.released = true;
            window.__wake.released++;
            s.dispatchEvent(new Event('release'));
          };
          return s;
        }
      }
    });
    navigator.storage.estimate = async () => ({ quota: 500e9, usage: 0 });
    const real = window.fetch;
    window.fetch = (u, o) => (/\/PlaybackInfo/.test(String(u?.url || u)) ? new Promise((_, no) => o?.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')))) : real(u, o));
    return true;
  });
  await openTab(page, 'Movies');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + m.Name));
  await page.waitFor(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return [...(top?.querySelectorAll('.actions .action') || [])].some((b) => b.textContent.trim() === 'Download');
  }, { what: 'the Download action on the movie page', timeout: 10000 });
  await topHas(page, '.actions .action');
  await tapIn(page, '.actions .action', /^Download$/);
  await sheetUp(page, 'Download');
  assert.deepEqual(await lock(page), { asked: 0, type: null, released: 0 }, 'nothing is asked before a copy starts');
  await tapIn(page, '.sheethost .btn--primary', /^Download/, { scope: 'doc' });
  await page.waitFor(() => !document.querySelector('.sheethost .sheet'), { what: 'the sheet closed' });
  await page.waitFor(() => window.__wake.asked === 1, { what: 'the wake lock asked for' });
  assert.deepEqual(await lock(page), { asked: 1, type: 'screen', released: 0 }, 'one screen lock, held');

  await page.waitFor(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return [...top.querySelectorAll('.actions .action')].some((b) => b.textContent.trim() === 'Downloading');
  }, { what: 'the action reads Downloading' });
  await tapIn(page, '.actions .action', /^Downloading$/);
  await topHas(page, '.dl__item');
  assert.deepEqual(await lock(page), { asked: 1, type: 'screen', released: 0 }, 'still the one lock on the Downloads page');
  // a tap on the running row pauses it: the queue is empty, the screen may sleep again
  await tapIn(page, '.dl__item .row', new RegExp(m.Name));
  await page.waitFor(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return /Paused/.test(top.querySelector('.dl__item .dl__status')?.textContent || '');
  }, { what: 'the row reads Paused' });
  await page.waitFor(() => window.__wake.released === 1, { what: 'the wake lock released' });
  assert.deepEqual(await lock(page), { asked: 1, type: 'screen', released: 1 }, 'released once, not asked again');
});
