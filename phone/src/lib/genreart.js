/* The pictures of Search's genre cards (made for this app; the TV has its own
 * cut of them in public/genres), by reel-api's chart key: "genre-Sci-Fi" →
 * genres/Sci-Fi.webp. A genre without one keeps the fan of its posters. */
const files = /** @type {Record<string, string>} */ (import.meta.glob('../genres/*.webp', { eager: true, query: '?url', import: 'default' }));

/** @param {string} key @returns {string | null} */
export const genreArt = (key) => (key.startsWith('genre-') && files['../genres/' + key.slice(6) + '.webp']) || null;
