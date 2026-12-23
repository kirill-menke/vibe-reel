/* genreart.js (phone + web): Search's genre cards have the pictures the TV's
 * have, each app its own cut of them; a list without one keeps its poster fan. */
import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import { genreArt } from '../../phone/src/lib/genreart.js';

describe('genreArt', () => {
  it('every genre the TV has a picture of has one here, and no other', () => {
    const tv = readdirSync('public/genres').sort();
    expect(tv.length).toBeGreaterThan(15);
    expect(readdirSync('phone/src/genres').sort()).toEqual(tv);
    for (const f of tv) expect(genreArt('genre-' + f.replace('.webp', ''))).toContain(f);
  });
  it.each(['genre-Film-Noir', 'top-movie', 'imdb-lowest'])('%s has none', (key) => {
    expect(genreArt(key)).toBe(null);
  });
});
