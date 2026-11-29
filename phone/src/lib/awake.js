/* The screen stays on while a copy is being fetched (offline.svelte.js): iOS
 * suspends the app once Auto-Lock turns the screen off, and the copy stops.
 *
 * keepAwake() at the start of a copy and after every stored segment,
 * letSleep() when the queue ends. A screen wake lock is held in between.
 * Works in the installed app from iOS 18.4; before that the request has no
 * effect there, and nothing can tell — so nothing on screen claims it.
 *
 * - iOS drops the lock whenever the page is hidden and does not give it back:
 *   it is asked for again when the page returns.
 * - iOS wants a tap for the first request after a launch. The Download
 *   button's tap reaches keepAwake() synchronously; a queue the app resumed by
 *   itself is refused, and the next tap anywhere asks once more.
 * - A fetch that stalls must not keep the screen lit: STALL_MS without a
 *   stored segment lets go, the next stored segment takes the lock again. */
const STALL_MS = 5 * 60 * 1000;

let want = false;    // a copy is being fetched, and it moved within STALL_MS
/** @type {WakeLockSentinel | null} */
let lock = null;     // the live sentinel
let asking = false;  // a request is on its way
let armed = false;   // refused: waiting for a tap
let denied = false;  // that tap (or a return to the app) was refused too: segments stop asking
/** @type {ReturnType<typeof setTimeout> | undefined} */
let stall;

/** @param {boolean} [again] the page came back, or a tap after a refusal */
function ask(again) {
  if (!want || lock || asking || (!again && (armed || denied))) return;
  if (!navigator.wakeLock || document.visibilityState !== 'visible') return;
  asking = true;
  /** @param {boolean} retry */
  const refused = (retry) => {
    asking = false;
    if (!want || !retry || armed) return;
    armed = true;
    document.addEventListener('click', onTap, true);
  };
  try {
    navigator.wakeLock.request('screen').then(
      (s) => {
        asking = false;
        if (!want) {
          s.release().catch(() => {});
          return;
        }
        lock = s;
        s.addEventListener('release', () => lock === s && (lock = null));
      },
      // a tap that was refused too is not followed by another request: only
      // the next return to the app, or the next queue, asks again
      () => {
        if (again && want) denied = true;
        refused(!again);
      }
    );
  } catch {
    refused(false);
  }
}

function disarm() {
  if (!armed) return;
  armed = false;
  document.removeEventListener('click', onTap, true);
}

function onTap() {
  disarm();
  ask(true);
}

function onVisible() {
  if (document.visibilityState !== 'visible') return;
  denied = false;
  ask(true);
}

export function keepAwake() {
  if (!navigator.wakeLock) return;
  if (!want) {
    want = true;
    document.addEventListener('visibilitychange', onVisible);
  }
  clearTimeout(stall);
  stall = setTimeout(letSleep, STALL_MS);
  ask();
}

export function letSleep() {
  if (!want) return;
  want = false;
  denied = false;
  clearTimeout(stall);
  document.removeEventListener('visibilitychange', onVisible);
  disarm();
  if (lock) lock.release().catch(() => {});
  lock = null;
}
