/* node:path for the e2e fakes in the browser (only reached by file routes the demo never serves). */
const join = (...p) => p.join('/').replace(/\/+/g, '/');
const extname = (f) => /(\.[^./]*)$/.exec(f)?.[1] || '';
const path = { join, resolve: join, extname, dirname: (f) => f.replace(/\/[^/]*$/, ''), sep: '/' };
export default path;
