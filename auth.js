/* Sign-in, encrypted cloud vault, auto-lock.
   Your data is encrypted in this browser with a passphrase that never leaves it.
   The server stores only an unreadable blob. */
(() => {
'use strict';
const PB = window.PB; if (!PB) return;
const URL_ = 'https://bazjlrualnmbanmhiuau.supabase.co';
const KEY_ = 'sb_publishable_ez3TVctnbFIUHqr_dMOUeQ_5WpsYEHs'; // publishable key: safe in the browser; row-level security protects the data
const SESS = 'pocketbook.session', CACHE = 'pocketbook.vault', LEGACY = 'pocketbook.v1';
const IDLE_MS = 10 * 60 * 1000, ITER = 310000;
const enc = new TextEncoder(), dec = new TextDecoder();
let session = null, cryptoKey = null, salt = null, idleT = null, saveT = null, status = 'locked';

// ---------- crypto ----------
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function deriveKey(pass, saltBytes) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: saltBytes, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, enc.encode(JSON.stringify(obj)));
  return JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), ct: b64(ct) });
}
async function open_(blob, pass) {
  const j = JSON.parse(blob), s = unb64(j.salt), k = await deriveKey(pass, s);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(j.iv) }, k, unb64(j.ct));
  return { data: JSON.parse(dec.decode(pt)), key: k, salt: s };
}

// ---------- supabase REST ----------
async function api(path, { method = 'GET', body, token, prefer } = {}) {
  const h = { apikey: KEY_, 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  if (prefer) h.Prefer = prefer;
  const r = await fetch(URL_ + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
  if (!r.ok) { const e = new Error((j && (j.msg || j.error_description || j.message)) || 'Request failed'); e.status = r.status; throw e; }
  return j;
}
const keep = s => { session = { access: s.access_token, refresh: s.refresh_token, exp: Date.now() + (s.expires_in - 60) * 1000, uid: s.user.id, email: s.user.email }; try { localStorage.setItem(SESS, JSON.stringify({ refresh: session.refresh, uid: session.uid, email: session.email })); } catch (e) {} };
async function token() {
  if (session && Date.now() < session.exp) return session.access;
  if (!session) return null;
  const s = await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh } });
  keep(s); return session.access;
}
async function restore() {
  let o = null; try { o = JSON.parse(localStorage.getItem(SESS)); } catch (e) {}
  if (!o || !o.refresh) return false;
  try { const s = await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: o.refresh } }); keep(s); return true; }
  catch (e) { if (e.status && e.status < 500) { try { localStorage.removeItem(SESS); } catch (x) {} } return false; }
}
async function pull() { const r = await api('/rest/v1/pocketbook_vault?select=blob,updated_at', { token: await token() }); return r && r[0] ? r[0] : null; }
async function push(blob) { await api('/rest/v1/pocketbook_vault?on_conflict=user_id', { method: 'POST', token: await token(), prefer: 'resolution=merge-duplicates,return=minimal', body: { user_id: session.uid, blob } }); }

// ---------- saving ----------
PB.onSave = state => {
  if (!cryptoKey) return;
  clearTimeout(saveT); setPill('Saving…');
  saveT = setTimeout(async () => {
    try { const blob = await seal(state); try { localStorage.setItem(CACHE + '.' + session.uid, blob); } catch (e) {} await push(blob); setPill('Saved'); }
    catch (e) { setPill('Not synced, will retry'); saveT = setTimeout(() => PB.onSave(PB.S()), 15000); }
  }, 800);
};

// ---------- UI ----------
const el = (h) => { const d = document.createElement('div'); d.innerHTML = h.trim(); return d.firstChild; };
let gate = null, pill = null;
function setPill(t) { if (pill) { pill.textContent = t; pill.dataset.err = /Not synced/.test(t) ? 'true' : 'false'; } }
function mountBar() {
  const top = document.querySelector('header.top'); if (!top || document.getElementById('acctbar')) return;
  const b = el(`<div id="acctbar" class="acctbar"><span id="syncpill" class="note"></span><button class="iconbtn" id="lockbtn" aria-label="Lock now" title="Lock now">${PB.ic('lock', 18)}</button><button class="iconbtn" id="outbtn" aria-label="Sign out" title="Sign out">${PB.ic('out', 18)}</button></div>`);
  top.appendChild(b); pill = b.querySelector('#syncpill');
  b.querySelector('#lockbtn').onclick = lock; b.querySelector('#outbtn').onclick = signOut;
}
function showGate(html, raw) {
  if (!gate) { gate = el('<div id="gate" role="dialog" aria-modal="true" aria-label="Pocketbook"></div>'); document.body.appendChild(gate); }
  gate.className = raw ? 'lp' : 'auth';
  gate.innerHTML = raw ? html : `<div class="gate-card"><div class="brand"><span class="mark"></span>Pocketbook</div>${html}</div>`;
  const shell = document.querySelector('.shell'); shell.setAttribute('inert', ''); shell.style.visibility = 'hidden';
  ['tabbar', 'sheet'].forEach(id => { const n = document.getElementById(id); if (n) n.style.display = 'none'; });
  gate.scrollTop = 0; const f = raw ? null : gate.querySelector('input'); if (f) f.focus();
  return gate;
}
function hideGate() { if (gate) { gate.remove(); gate = null; } const s = document.querySelector('.shell'); s.removeAttribute('inert'); s.style.visibility = ''; ['tabbar', 'sheet'].forEach(id => { const n = document.getElementById(id); if (n) n.style.display = ''; }); }
const msg = t => { const m = gate && gate.querySelector('.err'); if (m) m.textContent = t || ''; };
const busy = (btn, on, txt) => { btn.disabled = on; btn.dataset.t = btn.dataset.t || btn.textContent; btn.textContent = on ? (txt || btn.dataset.t) : btn.dataset.t; };

function signInScreen(mode = 'in', note = '') {
  const up = mode === 'up';
  const g = showGate(`<h1>${up ? 'Create account' : 'Sign in'}</h1>${note ? `<p class="okmsg">${note}</p>` : ''}
  <form id="gf" autocomplete="on"><label for="g_e">Email</label><input id="g_e" type="email" autocomplete="username" required>
  <label for="g_p">Password</label><input id="g_p" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="${up ? 12 : 1}" ${up ? 'placeholder="12+ characters"' : ''} required>
  <p class="err" role="alert"></p><button class="btn" id="g_go">${up ? 'Create account' : 'Sign in'}</button></form>
  <p class="alt">${up ? 'Have an account? <button class="link" id="g_sw">Sign in</button>' : 'New here? <button class="link" id="g_sw">Create account</button>'} &nbsp;·&nbsp; <button class="link" id="g_bk" style="color:var(--mute)">Back</button></p>`);
  g.querySelector('#g_bk').onclick = landing;
  g.querySelector('#g_sw').onclick = () => signInScreen(up ? 'in' : 'up');
  g.querySelector('#gf').onsubmit = async e => {
    e.preventDefault(); const em = g.querySelector('#g_e').value.trim(), pw = g.querySelector('#g_p').value, btn = g.querySelector('#g_go');
    busy(btn, true, 'Working…'); msg('');
    try {
      if (up) {
        const r = await api('/auth/v1/signup', { method: 'POST', body: { email: em, password: pw } });
        if (r && r.access_token) { keep(r); return vaultScreen(true); }
        return signInScreen('in', 'Confirm your email, then sign in.');
      }
      const s = await api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: em, password: pw } });
      keep(s); await vaultScreen();
    } catch (er) { busy(btn, false); msg(er.status === 400 || er.status === 401 ? 'That email or password did not work.' : er.message); }
  };
}

async function vaultScreen(forceNew) {
  let row = null;
  try { row = forceNew ? null : await pull(); } catch (e) { return signInScreen('in', 'Could not reach the server. Try again.'); }
  const first = !row;
  const g = showGate(`<h1>${first ? 'Create vault key' : 'Unlock'}</h1>
  ${first ? '<p class="note" style="margin:6px 0 0">Encrypts your data on this device. If you lose it, your data cannot be recovered.</p>' : ''}
  <form id="gf"><label for="g_v">${first ? 'Passphrase' : 'Vault passphrase'}</label><input id="g_v" type="password" autocomplete="off" minlength="${first ? 10 : 1}" required>
  ${first ? '<label for="g_v2">Confirm</label><input id="g_v2" type="password" autocomplete="off" placeholder="10+ characters" required>' : ''}
  <p class="err" role="alert"></p><button class="btn" id="g_go">${first ? 'Create vault' : 'Unlock'}</button></form>
  <p class="alt"><button class="link" id="g_out" style="color:var(--mute)">Sign out</button></p>`);
  g.querySelector('#g_out').onclick = signOut;
  g.querySelector('#gf').onsubmit = async e => {
    e.preventDefault(); const pass = g.querySelector('#g_v').value, btn = g.querySelector('#g_go'); msg('');
    if (first && pass !== g.querySelector('#g_v2').value) return msg('The two passphrases do not match.');
    busy(btn, true, first ? 'Creating…' : 'Unlocking…');
    try {
      let state;
      if (first) {
        salt = crypto.getRandomValues(new Uint8Array(16)); cryptoKey = await deriveKey(pass, salt);
        let legacy = null; try { legacy = JSON.parse(localStorage.getItem(LEGACY)); } catch (x) {}
        state = legacy && legacy.accounts ? legacy : PB.sample();
        const blob = await seal(state); await push(blob); try { localStorage.setItem(CACHE + '.' + session.uid, blob); if (legacy) localStorage.removeItem(LEGACY); } catch (x) {}
      } else {
        const o = await open_(row.blob, pass); state = o.data; cryptoKey = o.key; salt = o.salt;
        try { localStorage.setItem(CACHE + '.' + session.uid, row.blob); } catch (x) {}
      }
      PB.setS(state); status = 'open'; hideGate(); mountBar(); setPill('Saved'); if(PB.repairAccountTypes?.(state))PB.save(); PB.render(); armIdle();
    } catch (er) { cryptoKey = null; busy(btn, false); msg(first ? 'Could not create vault: ' + er.message : 'Wrong passphrase.'); }
  };
}

// ---------- lock / sign out / idle ----------
function wipe() { cryptoKey = null; salt = null; clearTimeout(saveT); PB.setS(PB.sample()); status = 'locked'; }
function lock() { if (cryptoKey && saveT) { /* flush is not needed: saves are debounced <1s and cached */ } wipe(); PB.render(); vaultScreen(); }
async function signOut() {
  try { if (session) await api('/auth/v1/logout', { method: 'POST', token: session.access }); } catch (e) {}
  wipe(); session = null; try { localStorage.removeItem(SESS); } catch (e) {} PB.render(); landing();
}
let idleArmed = false;
function armIdle() {
  const bump = () => { clearTimeout(idleT); if (status === 'open') idleT = setTimeout(() => { if (status === 'open') lock(); }, IDLE_MS); };
  if (!idleArmed) { idleArmed = true; ['click', 'keydown', 'touchstart', 'scroll'].forEach(ev => addEventListener(ev, bump, { passive: true })); }
  bump();
}
document.addEventListener('visibilitychange', () => { if (document.hidden && status === 'open') { clearTimeout(idleT); idleT = setTimeout(() => status === 'open' && lock(), 2 * 60 * 1000); } });

// ---------- landing ----------
function landing() {
  // A made-up month, so the first screen shows the app instead of describing it.
  const sampleMonth = () => {
    const rows = [['Home', 1450], ['Groceries', 157], ['Utilities', 88], ['Dining', 54]], top = 1450;
    return `<figure class="lp-month" aria-label="Sample month"><figcaption>A sample month</figcaption>
      <div class="split"><div><span>In</span><b class="num pos">$3,400</b></div><div><span>Spent</span><b class="num">$1,749</b></div><div><span>Left</span><b class="num">$1,651</b></div></div>
      ${rows.map(([k, v]) => `<div class="lp-bar"><span>${k}</span><b class="num">$${v.toLocaleString('en-US')}</b><i style="width:${Math.max(4, v / top * 100)}%"></i></div>`).join('')}
      <p>A $16 subscription costs <b>$192 a year</b></p></figure>`;
  };
  const feats = [['chart', 'Spending'], ['credit', 'Credit report'], ['fix', 'Debt fix'], ['link', 'Bank sync']];
  const html = `<div class="lp"><div class="lp-nav"><div class="brand"><span class="mark"></span>Pocketbook</div><button class="btn ghost" id="lp_in">Sign in</button></div>
  <div class="lp-wrap"><section class="lp-hero"><div><h1>Your money,<br>in one place.</h1><div class="lp-cta"><button class="btn" id="lp_up">Get started</button></div></div>${sampleMonth()}</section>
  <div class="lp-feats">${feats.map(f => `<div class="lp-feat">${PB.ic(f[0], 20)}${f[1]}</div>`).join('')}</div>
  <div class="lp-foot">${PB.ic('lock', 14)} Encrypted on your device</div></div></div>`;
  const g2 = showGate(html, true);
  g2.querySelector('#lp_up').onclick = () => signInScreen('up'); g2.querySelector('#lp_in').onclick = () => signInScreen('in');
}

PB.fn = async (name, body) => {
  const r = await fetch(URL_ + '/functions/v1/' + name, { method: 'POST', headers: { apikey: KEY_, Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || j.message || 'Request failed'); return j;
};
PB.lock = lock; PB.signOut = signOut; PB.isOpen = () => status === 'open';
// ---------- start ----------
showGate('<div style="min-height:100vh;display:grid;place-items:center"><span class="mark"></span></div>', true);
restore().then(ok => ok ? vaultScreen() : landing());
})();
