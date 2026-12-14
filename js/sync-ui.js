// The sign-in button and dialog for email sync (sync-core.js), shared by the Floor planner and the
// Apartment analyzer (the same file is in both repositories: keep them identical). Plain JS, no imports.

const SYNC_CSS = `
.syncx-btn { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line2, #d6d6dc); background: #fff; color: #1d1f24; border-radius: 8px; padding: 5px 10px; font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; max-width: 220px; }
.syncx-btn:hover { background: #f6f6f8; }
.syncx-btn .syncx-dot { width: 8px; height: 8px; border-radius: 50%; background: #b9b9c0; flex: none; }
.syncx-btn.on .syncx-dot { background: #2e9d5b; }
.syncx-btn.busy .syncx-dot { background: #e0a11b; }
.syncx-btn.err .syncx-dot { background: #d64545; }
.syncx-btn span { overflow: hidden; text-overflow: ellipsis; }
.syncx-back { position: fixed; inset: 0; background: rgba(20, 22, 28, .35); display: flex; align-items: center; justify-content: center; z-index: 10000; }
.syncx-box { background: #fff; color: #1d1f24; border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.25); width: min(380px, calc(100vw - 32px)); padding: 18px 20px; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
.syncx-box h2 { margin: 0 0 6px; font-size: 17px; }
.syncx-box p { margin: 6px 0; color: #555a64; font-size: 13px; }
.syncx-box input { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #cfd1d8; border-radius: 8px; font: inherit; margin: 8px 0 4px; }
.syncx-box input.code { letter-spacing: .3em; font-size: 20px; text-align: center; }
.syncx-row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; flex-wrap: wrap; }
.syncx-row button { border: 1px solid #cfd1d8; background: #fff; border-radius: 8px; padding: 7px 14px; font: inherit; cursor: pointer; }
.syncx-row button.primary { background: #1d1f24; border-color: #1d1f24; color: #fff; }
.syncx-row button:disabled { opacity: .5; cursor: default; }
.syncx-msg { min-height: 1.2em; font-size: 12.5px; color: #d64545; margin-top: 4px; }
.syncx-msg.ok { color: #2e7d4f; }
`;

/**
 * Puts a sync button into `host`. opts.appName names the app in the dialog; opts.what says what is synced.
 * Returns update(state), to be passed as onChange to createSync.
 */
export function mountSyncButton(host, sync, opts = {}) {
  if (!document.getElementById('syncx-css')) {
    const s = document.createElement('style');
    s.id = 'syncx-css'; s.textContent = SYNC_CSS;
    document.head.append(s);
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'syncx-btn';
  btn.hidden = true;
  host.append(btn);
  let st = sync.state;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(t).toLocaleString(); };

  function render() {
    btn.hidden = !st.checked || !st.configured;
    btn.classList.toggle('on', !!st.email && !st.error);
    btn.classList.toggle('busy', !!st.busy);
    btn.classList.toggle('err', !!st.error);
    btn.innerHTML = `<i class="syncx-dot"></i><span>${st.email ? (st.busy ? 'Syncing…' : st.error ? 'Sync problem' : 'Synced') : 'Sign in to sync'}</span>`;
    btn.title = st.email ? `Signed in as ${st.email}${st.last ? ` · last synced ${ago(st.last)}` : ''}${st.error ? `\n${st.error}` : ''}` : 'Sign in with your email to keep your data on every device';
  }

  function dialog() {
    const back = document.createElement('div');
    back.className = 'syncx-back';
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    const box = document.createElement('div');
    box.className = 'syncx-box';
    back.append(box);
    document.body.append(back);
    let email = localStorage.getItem('syncx.email') || '';

    const signedIn = () => {
      box.innerHTML = `<h2>Sync is on</h2>
        <p>Signed in as <b>${esc(st.email)}</b>. ${esc(opts.what || 'Your files')} are saved to your account and kept the same on every device where you sign in with this email.</p>
        <p>${st.last ? `Last synced ${ago(st.last)}.` : ''}</p>
        <div class="syncx-msg">${esc(st.error)}</div>
        <div class="syncx-row"><button class="out">Sign out</button><button class="now">Sync now</button><button class="primary done">Done</button></div>`;
      box.querySelector('.done').onclick = close;
      box.querySelector('.now').onclick = async (e) => { e.target.disabled = true; await sync.sync(); signedIn(); };
      box.querySelector('.out').onclick = async () => { await sync.logout(); close(); };
    };
    const askEmail = (msg = '') => {
      box.innerHTML = `<h2>Sync with your email</h2>
        <p>${esc(opts.what || 'Your files')} are kept in this browser. Sign in with your email to save them to your account and open it on any device. We email you a 6-digit code, no password.</p>
        <input type="email" class="email" placeholder="you@example.com" autocomplete="email" value="${esc(email)}">
        <div class="syncx-msg">${esc(msg)}</div>
        <div class="syncx-row"><button class="cancel">Cancel</button><button class="primary send">Email me a code</button></div>`;
      const inp = box.querySelector('.email'), send = box.querySelector('.send');
      box.querySelector('.cancel').onclick = close;
      const go = async () => {
        email = inp.value.trim();
        if (!email) return;
        send.disabled = true; send.textContent = 'Sending…';
        try { await sync.start(email); localStorage.setItem('syncx.email', email); askCode(); }
        catch (e) { askEmail(e.message); }
      };
      send.onclick = go;
      inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
      inp.focus();
    };
    const askCode = (msg = '') => {
      box.innerHTML = `<h2>Check your email</h2>
        <p>We sent a code to <b>${esc(email)}</b>. Type it here (it works for 10 minutes).</p>
        <input class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456">
        <div class="syncx-msg">${esc(msg)}</div>
        <div class="syncx-row"><button class="back">Other email</button><button class="primary ok">Sign in</button></div>`;
      const inp = box.querySelector('.code'), ok = box.querySelector('.ok');
      box.querySelector('.back').onclick = () => askEmail();
      const go = async () => {
        ok.disabled = true; ok.textContent = 'Signing in…';
        try { await sync.verify(email, inp.value); signedIn(); }
        catch (e) { askCode(e.message); }
      };
      ok.onclick = go;
      inp.oninput = () => { if (inp.value.replace(/\D/g, '').length === 6) go(); };
      inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
      inp.focus();
    };
    if (st.email) signedIn(); else askEmail(st.error);
  }

  btn.onclick = dialog;
  render();
  return (s) => { st = s; render(); };
}
