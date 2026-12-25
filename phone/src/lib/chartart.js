/* The pictures of Search's list cards (made for this app; the TV has its own
 * cut of them in public/charts), by reel-api's chart key: "genre-Sci-Fi" →
 * charts/genre-Sci-Fi.webp. A list without one keeps the fan of its posters. */
const files = /** @type {Record<string, string>} */ (import.meta.glob('../charts/*.webp', { eager: true, query: '?url', import: 'default' }));

/** @param {string} key @returns {string | null} */
export const chartArt = (key) => files['../charts/' + key + '.webp'] || null;
