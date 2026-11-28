/* phone/src/lib/dlgroups.js: the Downloads list in sections. What a user
 * relies on: a show's episodes stand together under its name in watch order,
 * however they were saved; movies stand together, newest first; what was
 * saved last is on top; a copy from an older version (no `series`, no
 * `seriesId`) is not split from its show. */
import { describe, it, expect, beforeEach } from 'vitest';
import { freshImport } from '../helpers/modules.js';

let n = 0;
const ep = (show, code, added, o = {}) => ({ id: 'e' + ++n, type: 'Episode', title: show + ' ' + code, line: show + ' · ' + code, series: show, seriesId: 'id-' + show, added, ...o });
const movie = (title, added) => ({ id: 'm' + ++n, type: 'Movie', title, line: '1990', series: null, seriesId: null, added });
const titles = (g) => g.entries.map((e) => e.title);

/** @type {any} */
let G;
beforeEach(async () => {
  ({ G } = await freshImport({ modules: { G: 'phone/src/lib/dlgroups.js' } }));
});

describe('groupDownloads', () => {
  it('one section per show and one for movies, the section saved to last on top', () => {
    const groups = G.groupDownloads([ep('Northern Line', 'S1E1', 10), movie('Glass Meridian', 20), ep('Harbor', 'S1E1', 30), movie('Old Film', 5), ep('Northern Line', 'S1E2', 40)]);
    expect(groups.map((g) => g.label)).toEqual(['Northern Line', 'Harbor', 'Movies']);
    expect(new Set(groups.map((g) => g.key)).size).toBe(3);
  });

  it('a show’s episodes by season and episode, not by when they were saved', () => {
    const [g] = G.groupDownloads([ep('Harbor', 'S2E1', 50), ep('Harbor', 'S1E10', 40), ep('Harbor', 'S1E9', 30), ep('Harbor', 'S1E2', 60)]);
    expect(titles(g)).toEqual(['Harbor S1E2', 'Harbor S1E9', 'Harbor S1E10', 'Harbor S2E1']);
  });

  it('movies newest first; one batch keeps its order', () => {
    const [g] = G.groupDownloads([movie('A', 1), movie('B', 3), movie('C', 2), movie('D', 3)]);
    expect(titles(g)).toEqual(['B', 'D', 'C', 'A']);
  });

  it('an episode without a number goes last in its show', () => {
    const [g] = G.groupDownloads([ep('Harbor', 'S?E?', 1), ep('Harbor', 'S1E1', 2)]);
    expect(titles(g)).toEqual(['Harbor S1E1', 'Harbor S?E?']);
  });

  it('an older copy without series and seriesId joins its show’s section by name', () => {
    const groups = G.groupDownloads([ep('Harbor', 'S1E2', 1, { series: null, seriesId: null }), ep('Harbor', 'S1E1', 2)]);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe('Harbor');
    expect(titles(groups[0])).toEqual(['Harbor S1E1', 'Harbor S1E2']);
  });

  it('two shows of one name stay apart when both have an id', () => {
    const groups = G.groupDownloads([ep('Harbor', 'S1E1', 1, { seriesId: 'a' }), ep('Harbor', 'S1E1', 2, { seriesId: 'b' })]);
    expect(groups).toHaveLength(2);
  });

  it('an episode without a show name gets the section "Episodes", not "Movies"', () => {
    const nameless = { id: 'n1', type: 'Episode', title: 'Pilot', line: 'S1E3', series: null, seriesId: null, added: 2 };
    const groups = G.groupDownloads([movie('A', 1), nameless]);
    expect(groups.map((g) => g.label)).toEqual(['Episodes', 'Movies']);
    expect(groups[0].entries).toEqual([nameless]);
    expect(G.episodeCode(nameless)).toBe('S1E3');
  });

  it('nothing saved: no section', () => {
    expect(G.groupDownloads([])).toEqual([]);
  });
});

describe('episodeCode', () => {
  it('the code without the show, also when the show’s name holds a " · "', () => {
    expect(G.episodeCode(ep('Harbor', 'S1E3', 1))).toBe('S1E3');
    expect(G.episodeCode(ep('A · B', 'S2E11', 1))).toBe('S2E11');
  });

  it('a line without a show stays as it is', () => {
    expect(G.episodeCode({ line: 'S1E3' })).toBe('S1E3');
  });
});

/* The player's roll-on between saved copies: what plays after an episode must
 * be the episode a viewer expects next, or nothing. */
describe('nextSaved', () => {
  const done = (show, code, o = {}) => ep(show, code, 1, { user: 'u1', state: 'done', ...o });

  it('the next episode of the season, wherever it stands in the list', () => {
    const e1 = done('Harbor', 'S1E1');
    const e3 = done('Harbor', 'S1E3');
    const e2 = done('Harbor', 'S1E2');
    expect(G.nextSaved([e3, e1, e2], e1)).toBe(e2);
    expect(G.nextSaved([e3, e1, e2], e2)).toBe(e3);
    expect(G.nextSaved([e3, e1, e2], e3)).toBeNull();
  });

  it('after the last saved episode of a season: the first of the season after it', () => {
    const last = done('Harbor', 'S1E8');
    const first = done('Harbor', 'S2E1');
    expect(G.nextSaved([first, last], last)).toBe(first);
    // not a later episode of that season, and not a season further on
    expect(G.nextSaved([last, done('Harbor', 'S2E2')], last)).toBeNull();
    expect(G.nextSaved([last, done('Harbor', 'S3E1')], last)).toBeNull();
  });

  it('never across an episode that is not saved, or not finished', () => {
    const e1 = done('Harbor', 'S1E1');
    expect(G.nextSaved([e1, done('Harbor', 'S1E3')], e1)).toBeNull();
    expect(G.nextSaved([e1, done('Harbor', 'S1E2', { state: 'downloading' }), done('Harbor', 'S1E3')], e1)).toBeNull();
    expect(G.nextSaved([e1, done('Harbor', 'S1E2', { state: 'failed' })], e1)).toBeNull();
  });

  it('only this account’s copies of this show', () => {
    const e1 = done('Harbor', 'S1E1');
    expect(G.nextSaved([e1, done('Harbor', 'S1E2', { user: 'u2' })], e1)).toBeNull();
    expect(G.nextSaved([e1, done('Northern Line', 'S1E2')], e1)).toBeNull();
  });

  it('a copy from before `seriesId` existed follows by the show’s name', () => {
    const e1 = done('Harbor', 'S1E1');
    const old = done('Harbor', 'S1E2', { series: null, seriesId: null });
    expect(G.nextSaved([e1, old], e1)).toBe(old);
    expect(G.nextSaved([e1, old], old)).toBeNull();
  });

  it('nothing after a movie or an episode without a code', () => {
    const film = { ...movie('Glass Meridian', 1), user: 'u1', state: 'done' };
    expect(G.nextSaved([film, done('Harbor', 'S1E1')], film)).toBeNull();
    const odd = done('Harbor', 'S1E1', { line: 'Harbor' });
    expect(G.nextSaved([odd, done('Harbor', 'S1E2')], odd)).toBeNull();
  });
});
