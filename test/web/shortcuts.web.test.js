/* The desktop player's keyboard map, speeds, volume memory and clock (web/src/player/
 * shortcuts.js, and src/lib/speed.js for the speeds both players list and endClock).
 * WebPlayer.svelte asks keyAction() what a key means and
 * decides whether it applies right now; the "?" list renders SHORTCUTS, so
 * every key it names has to map to the action it describes. The volume left
 * from the last visit survives in localStorage, and unreadable storage (a
 * private window, blocked site data) falls back to full volume instead of
 * breaking the player. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { keyAction, SHORTCUTS, SEEK_STEP, VOL_STEP, VOL_KEY, CLOCK_KEY, stepSpeed, clampVolume, loadVolume, saveVolume, loadClock, saveClock } from '../../web/src/player/shortcuts.js';
import { SPEEDS, speedText, speedName, endClock } from '../../src/lib/speed.js';

const k = (key, mods = {}) => keyAction({ key, ...mods });

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('keyAction', () => {
  it.each([
    [' ', 'pause'],
    ['k', 'pause'],
    ['K', 'pause'],
    ['Escape', 'close'],
    ['m', 'mute'],
    ['c', 'subs'],
    ['s', 'skip'],
    ['f', 'full'],
    ['F', 'full'],
    ['p', 'pip'],
    ['e', 'episodes'],
    ['E', 'episodes'],
    ['?', 'help']
  ])('%j → %s', (key, act) => {
    expect(k(key)).toEqual({ act });
  });

  it('seeks ∓SEEK_STEP on ← → and J L', () => {
    expect(SEEK_STEP).toBe(10);
    expect(k('ArrowLeft')).toEqual({ act: 'seek', arg: -SEEK_STEP });
    expect(k('j')).toEqual({ act: 'seek', arg: -SEEK_STEP });
    expect(k('ArrowRight')).toEqual({ act: 'seek', arg: SEEK_STEP });
    expect(k('L')).toEqual({ act: 'seek', arg: SEEK_STEP });
  });

  it('steps the volume on ↑ ↓', () => {
    expect(k('ArrowUp')).toEqual({ act: 'volume', arg: VOL_STEP });
    expect(k('ArrowDown')).toEqual({ act: 'volume', arg: -VOL_STEP });
  });

  it('steps the speed on < >, whatever the layout needs to type them', () => {
    expect(k('<')).toEqual({ act: 'speed', arg: -1 });
    expect(k('>')).toEqual({ act: 'speed', arg: 1 });
    expect(k('>', { shiftKey: true })).toEqual({ act: 'speed', arg: 1 }); // US: Shift+.
    expect(k('.')).toBeNull();
    expect(k(',')).toBeNull();
  });

  it('jumps to a tenth of the runtime per digit, 0 = the start', () => {
    expect(k('0')).toEqual({ act: 'jump', arg: 0 });
    expect(k('5')).toEqual({ act: 'jump', arg: 0.5 });
    expect(k('9')).toEqual({ act: 'jump', arg: 0.9 });
    // AZERTY types digits with Shift: still a jump
    expect(k('3', { shiftKey: true })).toEqual({ act: 'jump', arg: 0.3 });
  });

  it('next episode only on Shift+N, never on a bare N', () => {
    expect(k('N', { shiftKey: true })).toEqual({ act: 'next' });
    expect(k('n')).toBeNull();
  });

  it('leaves browser and OS shortcuts alone (Ctrl, ⌘, Alt)', () => {
    expect(k('f', { ctrlKey: true })).toBeNull();
    expect(k('k', { metaKey: true })).toBeNull();
    expect(k('ArrowLeft', { altKey: true })).toBeNull();
    expect(k('1', { ctrlKey: true })).toBeNull();
  });

  it('ignores keys it has no use for', () => {
    for (const key of ['a', 'Enter', 'Tab', 'Home', 'End', 'F5', '-', 'Dead']) expect(k(key)).toBeNull();
    expect(keyAction(/** @type {any} */ ({}))).toBeNull();
  });
});

describe('SHORTCUTS (the "?" list)', () => {
  /* the list's key names → a KeyboardEvent-ish key */
  const KEY = { Space: ' ', Esc: 'Escape', '←': 'ArrowLeft', '→': 'ArrowRight', '↑': 'ArrowUp', '↓': 'ArrowDown' };
  /** @param {string} name */
  function press(name) {
    if (name === '0–9') return [k('0'), k('9')];
    const parts = name.split('+');
    const key = parts.at(-1);
    return [k(KEY[key] || key, { shiftKey: parts.includes('Shift') })];
  }

  it('names only keys the player answers', () => {
    for (const [keys, what] of SHORTCUTS) {
      for (const name of keys) {
        for (const a of press(name)) expect(a, name + ' (' + what + ')').not.toBeNull();
      }
    }
  });

  it('lists every action the map has', () => {
    const listed = new Set(SHORTCUTS.flatMap(([keys]) => keys.flatMap((n) => press(n).map((a) => a && a.act))));
    expect([...listed].sort()).toEqual(['close', 'episodes', 'full', 'help', 'jump', 'mute', 'next', 'pause', 'pip', 'seek', 'skip', 'speed', 'subs', 'volume']);
  });

  it('alternatives on one row do the same thing', () => {
    for (const [keys] of SHORTCUTS) {
      const acts = new Set(keys.flatMap((n) => press(n).map((a) => a && a.act)));
      expect(acts.size).toBe(1);
    }
  });
});

describe('playback speed', () => {
  it('offers 0.5× to 1.5×, Normal in the middle', () => {
    expect(SPEEDS).toEqual([0.5, 0.75, 1, 1.25, 1.5]);
    expect(SPEEDS.map(speedName)).toEqual(['0.5×', '0.75×', 'Normal', '1.25×', '1.5×']);
    expect(speedText(1)).toBe('1×');
  });

  it('steps one speed at a time and stops at either end', () => {
    expect(stepSpeed(1, 1)).toBe(1.25);
    expect(stepSpeed(1.25, 1)).toBe(1.5);
    expect(stepSpeed(1.5, 1)).toBe(1.5);
    expect(stepSpeed(1, -1)).toBe(0.75);
    expect(stepSpeed(0.75, -1)).toBe(0.5);
    expect(stepSpeed(0.5, -1)).toBe(0.5);
  });

  it('from a speed that is not in the list, goes to the next one that is', () => {
    expect(stepSpeed(1.1, 1)).toBe(1.25);
    expect(stepSpeed(1.1, -1)).toBe(1);
    expect(stepSpeed(2, 1)).toBe(2);
    expect(stepSpeed(2, -1)).toBe(1.5);
  });
});

describe('volume memory', () => {
  it('clamps to 0…1 in 1 % steps', () => {
    expect(clampVolume(1.3)).toBe(1);
    expect(clampVolume(-0.2)).toBe(0);
    expect(clampVolume(0.954)).toBe(0.95);
    expect(clampVolume(0.85 - 0.05)).toBe(0.8); // float noise of repeated steps
    expect(clampVolume(NaN)).toBe(1);
  });

  it('round-trips through localStorage', () => {
    expect(loadVolume()).toBeNull();
    saveVolume(0.35);
    expect(localStorage.getItem(VOL_KEY)).toBe('0.35');
    expect(loadVolume()).toBe(0.35);
    saveVolume(0);
    expect(loadVolume()).toBe(0); // muted by level is a level, not "none"
  });

  it('ignores a value out of range or not a number', () => {
    for (const bad of ['1.5', '-1', 'loud', '']) {
      localStorage.setItem(VOL_KEY, bad);
      expect(loadVolume()).toBeNull();
    }
  });

  it('survives storage that throws (private window, blocked site data)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(loadVolume()).toBeNull();
    expect(() => saveVolume(0.5)).not.toThrow();
  });
});

describe('the clock', () => {
  const at = (h, m) => new Date(2026, 10, 30, h, m).getTime();

  it('says when what is left ends, at the speed it plays', () => {
    expect(endClock(at(22, 0), 2820, 1)).toBe('22:47');
    expect(endClock(at(22, 0), 2820, 1.5)).toBe('22:31');
    expect(endClock(at(22, 0), 2820, 0.5)).toBe('23:34');
    expect(endClock(at(23, 50), 900, 1)).toBe('00:05'); // past midnight
    expect(endClock(at(9, 5), 0, 1)).toBe('09:05');
    expect(endClock(at(9, 5), -30, 1)).toBe('09:05'); // a playhead past the end
  });

  it('remembers time left, and falls back to time played', () => {
    expect(loadClock()).toBe(false);
    saveClock(true);
    expect(localStorage.getItem(CLOCK_KEY)).toBe('left');
    expect(loadClock()).toBe(true);
    saveClock(false);
    expect(loadClock()).toBe(false);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(loadClock()).toBe(false);
    expect(() => saveClock(true)).not.toThrow();
  });
});
