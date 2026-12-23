/* words.js (TV): names, countdowns and initials as the TV words them. */
import { describe, it, expect } from 'vitest';
import { etaWords, initials, plainTitle } from '../../src/lib/words.js';

describe('plainTitle', () => {
  it.each([
    ['the year the facts line opens with goes', 'Legends (2026)', 2026, 'Legends'],
    ['as a string too', 'Legends (2026)', '2026', 'Legends'],
    ['another year is part of the name', 'Class of 1984 (1982)', 1984, 'Class of 1984 (1982)'],
    ['only at the end', 'Legends (2026) Reborn', 2026, 'Legends (2026) Reborn'],
    ['no year known: the name as it is', 'Legends (2026)', null, 'Legends (2026)']
  ])('%s', (_, title, year, want) => expect(plainTitle(title, year)).toBe(want));
});

describe('etaWords', () => {
  it.each([
    ['43% · 7.4 MB/s · 1:11:24 left', '43% · 7.4 MB/s · 1h 11m left'],
    ['12% · 42:05 left', '12% · 42m left'],
    ['1:00:20 left', '1h 0m left'],
    ['0:45 left', 'under a minute left'],
    ['00:00:30 left', 'under a minute left'],
    ['2.03:10:00 left', '2d 3h left'],
    ['Queued', 'Queued'],
    ['Problem: 4:30 was left out', 'Problem: 4:30 was left out']
  ])('%s → %s', (line, want) => expect(etaWords(line)).toBe(want));
});

describe('initials', () => {
  it.each([
    ['Cillian Murphy', 'CM'],
    ['Zendaya', 'Z'],
    ['  anya   taylor-joy ', 'AT'],
    ['Robert Downey Jr.', 'RJ'],
    ['', ''],
    [null, '']
  ])('%s → %s', (name, want) => expect(initials(name)).toBe(want));
});
