/* chartart.js (phone + web): Search's cards have the pictures the TV's have,
 * each app its own cut of them; a list without one keeps its poster fan. */
import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import { chartArt } from '../../phone/src/lib/chartart.js';

describe('chartArt', () => {
  it('every list the TV has a picture of has one here, and no other', () => {
    const tv = readdirSync('public/charts').sort();
    expect(tv.length).toBeGreaterThan(20);
    expect(readdirSync('phone/src/charts').sort()).toEqual(tv);
    for (const f of tv) expect(chartArt(f.replace('.webp', ''))).toContain(f);
  });
  it.each(['genre-Film-Noir', 'top-movie'])('%s has none', (key) => {
    expect(chartArt(key)).toBe(null);
  });
});
