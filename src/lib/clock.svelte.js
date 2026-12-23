import { ticksToSec, timeLeft } from './format.js';
import { endClock } from './speed.js';

/* The wall clock behind "ends 22:41" on Home and the detail pages. A page can
 * stay up for hours, so the time moves on while it is: a screen that shows it
 * runs watchClock() for as long as it is mounted. A tick that lands in the same
 * minute changes no text, so it touches no DOM. */
const TICK_MS = 20000;

/** @type {VR.ClockState} */
export const clock = $state({ now: Date.now() });

let users = 0;
let timer = 0;
const tick = () => {
  clock.now = Date.now();
};

/** Keep `clock.now` current until the returned stop runs: `onMount(watchClock)`.
 * @returns {() => void} */
export function watchClock() {
  tick();
  if (!users++) {
    timer = setInterval(tick, TICK_MS);
    document.addEventListener('visibilitychange', tick);   // a parked webview comes back with an old time
  }
  let live = true;
  return () => {
    if (!live) return;
    live = false;
    if (--users) return;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', tick);
  };
}

/** When a title ends if it is started now: "1h 54m left · ends 22:41" for one with
 * a resume point, else "ends 23:35"; '' without a runtime.
 * @param {Pick<Jf.BaseItemDto, 'UserData' | 'RunTimeTicks'>} item @returns {string} */
export function endsLine(item) {
  const total = ticksToSec(item.RunTimeTicks);
  if (!total) return '';
  const at = ticksToSec(item.UserData?.PlaybackPositionTicks);
  const resumes = at > 30 && at < total;   // the Resume buttons' own threshold
  const ends = 'ends ' + endClock(clock.now, total - (resumes ? at : 0), 1);
  return resumes ? timeLeft(item) + ' · ' + ends : ends;
}
