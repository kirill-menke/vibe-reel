/* node:fs for the e2e fakes in the browser: the routes that read files (fixture
 * video, trailer segments) are never reached there — the demo serves media
 * through its service worker (demo/public/sw.js). */
const no = () => {
  throw new Error('node:fs is not available in the demo');
};
export const existsSync = () => false;
export const statSync = no;
export const createReadStream = no;
export const readFileSync = no;
export const promises = {};
export default { existsSync, statSync, createReadStream, readFileSync, promises };
