<script module>
  /* Set by a caller that opens Login specifically to change the server (Home's
   * "Can't reach Jellyfin" card): the Server URL field starts out showing and
   * focused. Read once per mount. */
  export const loginOpts = { server: false };
</script>

<script>
  import { onMount, onDestroy, tick } from 'svelte';
  import Wordmark from '../components/Wordmark.svelte';
  import Scene from '../components/Scene.svelte';
  import { cfg, saveCfg } from '../lib/config.js';
  import { api, qs, errText } from '../lib/api.js';
  import { S, openHome } from '../lib/nav.svelte.js';
  import { toast } from '../lib/toast.svelte.js';
  import { focusNow, focusKey, hasKey } from '../lib/focus.js';
  import { rememberCurrent } from '../lib/account.svelte.js';

  let username = $state('');
  let password = $state('');
  let err = $state('');
  let qcCode = $state('');
  let qcNote = $state('');
  let qcAvailable = $state(true);
  /* the code in qcCode stopped working (expired, or the server stopped
   * answering the poll) — offer a fresh one instead of showing it forever */
  let qcDead = $state('');
  let busy = $state(false);
  // no server yet (a build without VITE_JELLYFIN_URL): ask for it first
  let showServer = $state(loginOpts.server || !cfg.server);
  const serverFirst = loginOpts.server || !cfg.server;
  loginOpts.server = false;
  let serverUrl = $state(cfg.server);
  /* The server the header names. cfg is a plain object, so the template can't
   * see changeServer() write it — this copy is what re-renders. */
  let server = $state(cfg.server);
  /** @type {ReturnType<typeof setInterval> | null} */
  let qcTimer = null;
  /* Bumped by every new code and by leaving the screen: an Initiate answer
   * that lands after either must not start a poll. (Back out of Login while a
   * slow server is still handing out a code used to leave a 2 s poll running
   * behind the next screen for the code's full 10 minutes.) */
  let qcGen = 0;

  /* Adding an account (avatar menu): the session underneath stays signed in
   * until this one succeeds, so a server change made here — which writes cfg —
   * is undone if the screen is left with Back. */
  const before = S.addingAccount ? { ...cfg } : null;
  let authed = false;
  /* Set once the screen is gone. A sign-in answer (password, or the Quick
   * Connect exchange) landing after Back out of "Add an account" must not
   * switch accounts behind the user's back — nor pair the new token with the
   * server URL onDestroy just restored, which booted into a 401 and saved a
   * broken entry in the account list. */
  let gone = false;

  /** A successful sign-in (both routes answer 200 only then) always carries the user and a token.
   * @param {Jf.AuthenticationResult & { User: Jf.UserDto & { Name: string }, AccessToken: string }} res */
  function onAuthed(res) {
    if (gone) return;
    clearInterval(qcTimer);
    authed = true;
    cfg.token = res.AccessToken;
    cfg.userId = res.User.Id;
    cfg.userName = res.User.Name;
    saveCfg();
    rememberCurrent();
    // a second account: boot clean into it rather than carry the first one's caches
    if (before) location.reload();
    else openHome();
  }

  /* Jellyfin forgets a Quick Connect secret after ~10 minutes; polling it
   * then answers 404 (or 400/401). A dead poll used to be swallowed, leaving a
   * code on screen that could never work. Now an HTTP rejection, a string of
   * network failures, or the 10-minute mark ends the poll and says so. */
  const QC_MAX_AGE = 10 * 60 * 1000;
  const QC_MAX_NET_FAILS = 5;   // ×2 s poll = ~10 s of no answer at all

  /** @param {string} why the line shown in place of the code */
  function qcStop(why) {
    clearInterval(qcTimer);
    qcTimer = null;
    qcDead = why;
    // nobody has started on the password: the next OK gets a new code
    if (at() === 'login' && !username) focusKey('qc-new');
  }

  /* The two ways to sign in stand side by side and share no row, so geometry
   * finds no way from one to the other: ◀ from the form (in a field, once the
   * cursor is at its start) goes to the Quick Connect button when there is one,
   * ▶ from that back to Sign in. */
  const at = () => /** @type {HTMLElement | null} */ (document.activeElement)?.dataset.focus;
  /** @param {KeyboardEvent} e */
  function across(e) {
    const field = /** @type {HTMLInputElement} */ (e.target);
    const to =
      e.keyCode === 39 && at() === 'qc-new' ? 'login'
      : e.keyCode === 37 && (at() === 'login' || (field.tagName === 'INPUT' && !field.selectionEnd)) ? 'qc-new'
      : '';
    if (!to || !hasKey(to)) return;
    e.preventDefault();
    e.stopPropagation();
    focusNow(to);
  }

  function startQuickConnect() {
    clearInterval(qcTimer);
    qcCode = '';
    qcDead = '';
    qcAvailable = true;
    qcNote = 'Asking for a code…';
    const g = ++qcGen;
    if (!cfg.server) {
      qcNote = 'Enter the address of your Jellyfin server first, e.g. http://192.168.1.10:8096';
      return;
    }
    /** @type {Promise<Jf.QuickConnectResult>} */ (api('/QuickConnect/Initiate', { method: 'POST' }))
      .then((r) => {
        if (g !== qcGen) return;
        qcCode = r.Code;
        qcNote = '';
        const secret = r.Secret;
        const born = Date.now();
        let netFails = 0;
        let polling = false;
        const timer = (qcTimer = setInterval(() => {
          if (Date.now() - born > QC_MAX_AGE) {
            qcStop('This code has expired.');
            return;
          }
          if (polling) return;
          polling = true;
          /** @type {Promise<Jf.QuickConnectResult>} */ (api('/QuickConnect/Connect' + qs({ Secret: secret })))
            .then((st) => {
              if (qcTimer !== timer) return;   // superseded by a new code
              netFails = 0;
              if (st && st.Authenticated) {
                clearInterval(qcTimer);
                qcTimer = null;
                /** @type {Promise<Parameters<typeof onAuthed>[0]>} */ (api('/Users/AuthenticateWithQuickConnect', { method: 'POST', body: { Secret: secret } }))
                  .then(onAuthed)
                  .catch((e) => qcStop('Quick Connect sign-in failed: ' + errText(e)));
              }
            })
            .catch((e) => {
              if (qcTimer !== timer) return;
              if (e.status >= 500) qcStop(errText(e) + '.');
              else if (e.status) qcStop('This code has expired.');
              else if (++netFails >= QC_MAX_NET_FAILS) qcStop(errText(e) + '.');
            })
            .finally(() => (polling = false));
        }, 2000));
      })
      .catch(() => {
        if (g === qcGen) qcAvailable = false;
      });
  }

  function doLogin() {
    if (busy) return;   // Enter on the password field and OK on the button both land here
    const u = username.trim();
    if (!u) {
      err = 'Enter your username';
      focusNow('u');
      return;
    }
    busy = true;
    err = '';
    /** @type {Promise<Parameters<typeof onAuthed>[0]>} */ (api('/Users/AuthenticateByName', { method: 'POST', body: { Username: u, Pw: password } }))
      .then(onAuthed)
      .catch((e) => {
        err = e.status === 401 ? 'Wrong username or password' : errText(e);
      })
      .finally(() => (busy = false));
  }

  /* Enter on the username field moves on to the password (Keys.svelte submits
   * on Enter in the password field). Stopped here so the global handler doesn't
   * also see it — by then focus would already be on the password field. */
  /** @param {KeyboardEvent} e */
  function userKey(e) {
    if (e.keyCode !== 13) return;
    e.preventDefault();
    e.stopPropagation();
    focusNow('p');
  }

  async function newCode() {
    startQuickConnect();
    await tick();
    // the button just went away with the dead code
    if (!document.activeElement || document.activeElement === document.body) focusNow('login');
  }

  /* First press reveals the field, second applies it — same two-step as before. */
  async function changeServer() {
    if (!showServer) {
      showServer = true;
      await tick();
      focusNow('srv');
      return;
    }
    cfg.server = (serverUrl || cfg.server).trim();
    server = cfg.server;
    saveCfg();
    toast('Server: ' + cfg.server);
    startQuickConnect();
  }

  /* Focus starts on the Sign in button, not in a field: the moment a field takes
   * it, webOS raises its keyboard over the lower half of the screen — and the way
   * in that needs no typing is the code. OK on it asks for the username. */
  onMount(() => {
    startQuickConnect();
    S.ready = true;
    focusKey(serverFirst ? 'srv' : 'login');
  });

  onDestroy(() => {
    gone = true;
    qcGen++;
    clearInterval(qcTimer);
    if (before && !authed && cfg.server !== before.server) {
      Object.assign(cfg, before);
      saveCfg();
    }
  });
</script>

<div class="screen login">
  <Scene art="reel" />
  <div class="loginbody">
    <div class="brand"><Wordmark size={50} /></div>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="cols" onkeydown={across}>
      <div id="qc">
        <h1>{before ? 'Add an account' : 'Sign in'}</h1>
        {#if !qcAvailable}
          <div class="sub">Quick Connect is not available on this server. Use a password instead.</div>
          <button class="btn focus" data-focus="qc-new" onclick={newCode}>Try Quick Connect again</button>
        {:else}
          <div class="sub">With your phone or computer, no typing here</div>
          {#if qcCode && qcDead}
            <div class="qc-dead">{qcDead}</div>
            <button class="btn focus" data-focus="qc-new" onclick={newCode}>Get a new code</button>
          {:else if qcCode}
            <ol class="qcsteps">
              <li>Open Jellyfin where you are signed in</li>
              <li>Tap your picture, then Quick Connect</li>
              <li>Enter this code</li>
            </ol>
            <div class="qc-code"><span>{qcCode.slice(0, 3)}</span><span>{qcCode.slice(3)}</span></div>
          {:else}
            <div class="loading">{qcNote}</div>
          {/if}
        {/if}
      </div>

      <div class="pw">
        <h2>Or with a password</h2>
        {#if showServer}
          <div class="field">
            <label for="srv">Server</label>
            <input id="srv" class="focus" data-focus="srv" bind:value={serverUrl} />
          </div>
        {/if}
        <div class="field">
          <label for="u">Username</label>
          <input id="u" class="focus" data-focus="u" autocomplete="off" enterkeyhint="next" onkeydown={userKey} bind:value={username} />
        </div>
        <div class="field">
          <label for="p">Password</label>
          <input id="p" type="password" class="focus" data-focus="p" enterkeyhint="go" bind:value={password} />
        </div>
        <div class="err">{err}</div>
        <div class="row">
          <button class="btn primary focus" class:busy data-focus="login" aria-disabled={busy} onclick={doLogin}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <button class="btn focus" data-focus="server" onclick={changeServer}>{showServer ? 'Use this server' : 'Change server'}</button>
        </div>
      </div>
    </div>
    <div class="serverline">{#if server}Server <b>{server}</b>{/if}</div>
  </div>
</div>
