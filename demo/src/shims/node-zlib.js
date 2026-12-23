/* node:zlib for the e2e fakes in the browser: png.mjs's placeholder artwork is
 * never drawn there (real artwork comes from the snapshot). */
export function deflateSync() {
  throw new Error('node:zlib is not available in the demo');
}
export default { deflateSync };
