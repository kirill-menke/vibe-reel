/* The demo's servers, inside the page: the e2e fake Jellyfin and fake reel-api
 * (e2e/server/jellyfin.mjs, reelapi.mjs — the fakes 202 end-to-end tests hold
 * to Jellyfin's and reel-api's real API specs) behind a window.fetch that
 * answers <base>jf/… and <base>ml/… from them. Their state lives as long as
 * the page: a reload starts the demo afresh.
 *
 * Only fetch() is answered here. What the browser loads by itself — artwork in
 * <img>, the trailer in <video> — goes to the service worker (public/sw.js),
 * which maps those URLs onto static files. Every other request is refused: the
 * demo talks to nothing but its own files. */
import { qget } from '../../e2e/server/http.mjs';
import { createJellyfin, parseAuthHeader } from '../../e2e/server/jellyfin.mjs';
import { createReelApi, reelUser, tokenFrom } from '../../e2e/server/reelapi.mjs';
import { applyDemoRoutes } from './routes.js';

const SENT = Symbol('sent');

function jsonResponse(status, obj) {
  return new Response(obj === undefined ? null : JSON.stringify(obj), {
    status,
    headers: obj === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

/** @param {any} world createDemoWorld()'s @param {string} base e.g. '/vibe-reel-demo/' */
export function createServers(world) {
  const srv = { world, events: [], urls: { jf: location.origin + world.ml.base + 'jf', ml: location.origin + world.ml.base + 'ml' }, media: {} };
  const jf = createJellyfin(srv);
  const ml = createReelApi(srv);
  applyDemoRoutes(srv, { jf: jf.router, ml: ml.router });

  function makeCtx(r) {
    let out = null; // the Response, once a route has answered
    const ctx = {
      ...r, params: {}, auth: null, token: null, userId: null, user: null,
      q: (n) => qget(r.query, n),
      qb: (n, def) => {
        const v = qget(r.query, n);
        return v == null ? def : /^true$/i.test(v);
      },
      status(code, text = '') {
        out = new Response(code === 204 ? null : text, { status: code, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        return SENT;
      },
      json(code, obj) {
        out = jsonResponse(code, obj);
        return SENT;
      },
      raw(code, body, type) {
        out = new Response(body ?? '', { status: code, headers: { 'Content-Type': type } });
        return SENT;
      },
      // artwork and video are the service worker's (public/sw.js); nothing routes here for them
      image: () => ctx.status(404, 'Image not found'),
      file: () => ctx.status(404, 'not found'),
      video: () => ctx.status(404, 'not found'),
      violation: (msg) => console.warn('[demo] fake:', msg),
      note() {},
      get response() {
        return out;
      }
    };
    return ctx;
  }

  async function finish(ctx, value) {
    if (value instanceof Promise) value = await value;
    if (value === SENT) return ctx.response;
    if (value === undefined) return new Response(null, { status: 204 });
    return jsonResponse(200, value);
  }

  /** @param {'jf' | 'ml'} origin @param {Request} req @param {string} pathname (without the /jf or /ml prefix) */
  async function handle(origin, req, pathname) {
    const url = new URL(req.url);
    const headers = {};
    req.headers.forEach((v, k) => (headers[k] = v));
    const rawBody = req.method === 'GET' || req.method === 'HEAD' ? '' : await req.text();
    let body;
    if (rawBody) {
      try {
        body = JSON.parse(rawBody);
      } catch {}
    }
    const r = { method: req.method, url, pathname, query: url.searchParams, headers, rawBody, body, req: { method: req.method, headers } };
    const ctx = makeCtx(r);
    try {
      if (origin === 'jf') {
        ctx.auth = parseAuthHeader(headers.authorization);
        const token = ctx.auth?.Token || ctx.q('ApiKey') || ctx.q('api_key');
        const rec = token ? world.tokens.get(token) : null;
        ctx.token = token || null;
        if (rec) ctx.userId = rec.userId;
        if (!rec && !jf.anonymous(pathname, undefined)) return new Response('Unauthorized', { status: 401 });
        const hit = jf.router.match(req.method, pathname);
        if (!hit || !hit.route) return new Response('', { status: 404 });
        ctx.params = hit.params;
        return await finish(ctx, hit.route.fn(ctx));
      }
      // reel-api's guard: a signed-in user's Jellyfin token on every route but /health
      const token = tokenFrom(headers, url.searchParams);
      if (pathname !== '/health' && !(token && world.tokens.has(token))) return jsonResponse(401, { error: 'unauthorized', detail: 'sign in to Jellyfin first' });
      ctx.user = reelUser(srv, r.req, r);
      const hit = ml.router.match(req.method, pathname);
      if (!hit || !hit.route) return jsonResponse(404, { error: 'not_found', detail: 'Not Found' });
      ctx.params = hit.params;
      return await finish(ctx, hit.route.fn(ctx));
    } catch (e) {
      console.error('[demo] fake crashed on', req.method, pathname, e);
      return new Response('fake crashed', { status: 500 });
    }
  }

  return { srv, handle };
}

/** Route this page's fetch() through the fakes. @param {any} world @param {string} base */
export function installFetch(world, base) {
  const servers = createServers(world);
  const realFetch = window.fetch.bind(window);
  const jfPrefix = base + 'jf';
  const mlPrefix = base + 'ml';
  window.fetch = async function demoFetch(input, init) {
    const req = new Request(input, init);
    const u = new URL(req.url);
    if (u.origin === location.origin) {
      const p = u.pathname;
      // artwork and video fetched by script: the service worker's files, as for <img> and <video>
      if (p.startsWith(jfPrefix + '/') && /\/Images\/[^/]+(\/\d+)?$|\/Videos\/[^/]+\/stream(\.\w+)?$/i.test(p)) return realFetch(req);
      for (const [origin, prefix] of /** @type {const} */ ([['jf', jfPrefix], ['ml', mlPrefix]])) {
        if (p === prefix || p.startsWith(prefix + '/')) {
          if (req.signal.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
          // a server round trip is never instant; a few ms keeps the app's loading states honest
          await new Promise((r) => setTimeout(r, 12));
          return servers.handle(origin, req, p.slice(prefix.length) || '/');
        }
      }
      if (p.startsWith(base)) return realFetch(req);
    }
    throw new TypeError('Failed to fetch (the demo makes no requests outside itself)');
  };
  return servers;
}
