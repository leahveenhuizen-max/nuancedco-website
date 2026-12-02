// The Archive of You: members' app.
// Sign-in uses Netlify Identity. Course content comes from /api/course (members only).
// Each member's archive is saved privately to /api/archive, with a copy in this browser as a backup.
import { login, logout, getUser, handleAuthCallback, acceptInvite, requestPasswordRecovery, updateUser } from './identity.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('main');
let D = null; // course data
let me = null; // signed-in user
let S = null; // archive state
let pendingToken = null;
let justHung = null;
const fresh = () => ({ view: 'hall', hall: 0, lesson: null, last: null, done: {}, ex: {}, entries: [], treasures: [], statement: '', fs: 1, pi: 0 });
const localKey = () => 'archive-of-you:' + (me ? me.id : 'guest');

/* ---------- the door ---------- */
const forms = ['fLogin', 'fForgot', 'fSet', 'fWelcome', 'fIn'];
function showForm(id, heading) {
  forms.forEach((f) => { $(f).hidden = f !== id; });
  if (heading) $('gateH').textContent = heading;
  $('gErr').textContent = '';
  const first = $(id).querySelector('input,button');
  if (first) setTimeout(() => first.focus(), 50);
}
const err = (m) => { $('gErr').textContent = m; };
const friendly = (e) => {
  const m = String((e && e.message) || e || '');
  if (/invalid|credentials|password/i.test(m)) return 'That email and password don’t match. Try again, or choose "Forgotten your password?"';
  if (/expired|not found|invalid token/i.test(m)) return 'That link has expired. Choose "Forgotten your password?" and we’ll send a fresh one.';
  if (/network|fetch/i.test(m)) return 'We couldn’t reach the archive. Check your connection and try again.';
  return 'Something went wrong. Please try again, or email hello@nuancedco.com.au.';
};
function openDoor() {
  $('gate').classList.add('open');
  showForm('fIn', 'The door is open');
}
async function busy(btn, fn) {
  btn.disabled = true; const t = btn.textContent; btn.textContent = 'One moment...';
  try { await fn(); } catch (e) { err(friendly(e)); } finally { btn.disabled = false; btn.textContent = t; }
}

$('fLogin').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const b = ev.submitter || $('fLogin').querySelector('button[type=submit]');
  busy(b, async () => {
    const email = $('em').value.trim(), pw = $('pw').value;
    if (!email || !pw) { err('Please enter your email and password.'); return; }
    me = await login(email, pw);
    openDoor();
  });
});
$('toForgot').onclick = () => { $('em2').value = $('em').value; showForm('fForgot', 'A new key'); };
$('toLogin').onclick = () => showForm('fLogin', 'Welcome back');
$('fForgot').addEventListener('submit', (ev) => {
  ev.preventDefault();
  busy(ev.submitter, async () => {
    const email = $('em2').value.trim();
    if (!email) { err('Please enter your email.'); return; }
    try { await requestPasswordRecovery(email); } catch (e) { if (/network|fetch/i.test(String(e))) throw e; }
    showForm('fLogin', 'Check your email');
    $('gErr').textContent = 'If that email has an archive, a new key is on its way. It can take a few minutes, and it may land in spam.';
  });
});
$('fSet').addEventListener('submit', (ev) => {
  ev.preventDefault();
  busy(ev.submitter, async () => {
    const a = $('np1').value, b = $('np2').value;
    if (a.length < 8) { err('Please use at least 8 characters.'); return; }
    if (a !== b) { err('Those two passwords don\u2019t match.'); return; }
    // An invite link has a token and no account yet; a recovery link has already signed the person in.
    me = pendingToken ? await acceptInvite(pendingToken.token, a) : await updateUser({ password: a });
    pendingToken = null;
    openDoor();
  });
});
$('openDoor').onclick = openDoor;
$('notMe').onclick = async () => { await logout().catch(() => {}); me = null; showForm('fLogin', 'Welcome back'); };
$('stepIn').onclick = enter;

async function boot() {
  try {
    const r = await handleAuthCallback();
    if (r && (r.type === 'invite' || r.type === 'recovery')) {
      if (r.type === 'invite' && r.token) { pendingToken = { type: 'invite', token: r.token }; showForm('fSet', 'Welcome to the Archive'); return; }
      if (r.type === 'recovery') { me = r.user || (await getUser()); pendingToken = null; showForm('fSet', 'Choose your password'); return; }
    }
  } catch (e) { showForm('fLogin', 'Welcome back'); err(friendly(e)); return; }
  me = await getUser().catch(() => null);
  if (me) { $('welcomeTxt').textContent = `Welcome back${me.name ? ', ' + me.name.split(' ')[0] : ''}. Your archive is just as you left it.`; showForm('fWelcome', 'Welcome back'); }
  else showForm('fLogin', 'Welcome back');
}
/* ---------- loading and saving ---------- */
async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (res.status === 401) { throw Object.assign(new Error('signin'), { signin: true }); }
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}
async function enter() {
  $('gate').style.display = 'none'; $('app').style.display = 'block';
  ivy();
  try {
    const [course, mine] = await Promise.all([api('/api/course'), api('/api/archive')]);
    D = { L: Object.fromEntries(Object.entries(course.lessons).map(([k, v]) => [k, v])), H: course.halls, P: course.prompts };
    let local = null; try { local = JSON.parse(localStorage.getItem(localKey()) || 'null'); } catch (e) {}
    const server = mine.state;
    S = Object.assign(fresh(), (local && server && (local.savedAt || '') > (server.savedAt || '')) ? local : (server || local || {}));
    if (!server && local) queueSave();
    render(true);
  } catch (e) {
    if (e.signin) { leave(); err('Please sign in again.'); return; }
    main.innerHTML = '<div class="panel"><h2>The archive didn’t open properly</h2><p>Check your connection and refresh the page. If it keeps happening, email <a href="mailto:hello@nuancedco.com.au">hello@nuancedco.com.au</a>.</p></div>';
  }
}
let saveTimer = null, saving = false, dirty = false;
function queueSave() {
  dirty = true;
  try { localStorage.setItem(localKey(), JSON.stringify(Object.assign({}, S, { savedAt: new Date().toISOString() }))); } catch (e) {}
  $('saved').textContent = 'Saving...';
  clearTimeout(saveTimer); saveTimer = setTimeout(flush, 900);
}
async function flush() {
  if (saving || !dirty || !S) return;
  saving = true; dirty = false;
  try {
    const r = await api('/api/archive', { method: 'PUT', body: JSON.stringify(S) });
    S.savedAt = r.savedAt;
    $('saved').textContent = 'All changes saved';
  } catch (e) {
    dirty = true;
    $('saved').textContent = e.signin ? 'Signed out: sign in to save' : 'Not saved yet, retrying...';
    if (!e.signin) saveTimer = setTimeout(flush, 5000);
  } finally { saving = false; if (dirty) { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 1500); } }
}
window.addEventListener('pagehide', () => {
  if (dirty && S) fetch('/api/archive', { method: 'PUT', body: JSON.stringify(S), keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } }).catch(() => {});
});

/* ---------- drawing ---------- */
const hallOf = (id) => D.H.findIndex((h) => h.ids.includes(id));
const all = () => D.H.flatMap((h) => h.ids);
const hallDone = (h) => h.ids.filter((id) => S.done[id]).length;
const doneAll = () => all().filter((id) => S.done[id]).length;

const candle = (lit, fresh) => `<svg aria-hidden="true" width="40" height="64" viewBox="0 0 40 64"><ellipse cx="20" cy="60" rx="16" ry="4" fill="#2A1F1A" opacity=".35"/><rect x="13" y="22" width="14" height="38" rx="2" fill="#F6F1E9" stroke="#4A3830" stroke-width="1.5"/><path d="M20 22v-6" stroke="#2A1F1A" stroke-width="1.5"/>${lit ? `<g class="${fresh ? 'ignite' : ''}"><g class="flame"><ellipse cx="20" cy="8" rx="13" ry="13" fill="#C4963E" opacity=".25"/><path d="M20 0c6 7 6 12 0 17-6-5-6-10 0-17Z" fill="#C4963E"/><path d="M20 7c2 3 2 5 0 7-2-2-2-4 0-7Z" fill="#F6F1E9"/></g></g>` : ''}</svg>`;
function cutting(size) {
  const p = doneAll() / all().length;
  const r = (len, st) => Math.round(len * (1 - Math.max(0, Math.min(1, (p - st) / (1 - st)))));
  const leaves = [['M100 70c-24-16-48-12-58 6 20 10 42 10 58-6Z', 0], ['M100 52c22-18 48-16 58 2-20 12-42 12-58-2Z', 0], ['M100 96c18-12 38-8 44 6-16 8-32 8-44-6Z', 0.3], ['M100 36c-16-14-34-14-42-2 14 8 30 8 42 2Z', 0.6], ['M100 24c14-14 32-14 40-2-14 8-28 8-40 2Z', 0.85]];
  return `<svg aria-hidden="true" width="${size}" height="${size * 1.5}" viewBox="0 0 200 300"><path d="M100 150V${p > 0.6 ? 20 : 40}" stroke="#4A5440" stroke-width="4"/>${leaves.filter((l) => p >= l[1]).map((l) => `<path d="${l[0]}" fill="#7A8C6E"/>`).join('')}<path d="M82 118h36v26c22 12 34 32 34 58v80c0 8-6 14-14 14H62c-8 0-14-6-14-14v-80c0-26 12-46 34-58Z" fill="#F6F1E9" fill-opacity=".4" stroke="#4A3830" stroke-width="2.5"/><path d="M50 200h100v80c0 8-6 14-14 14H64c-8 0-14-6-14-14Z" fill="#7A8C6E" opacity=".3"/><path d="M62 150c-4 30-4 60 2 90" stroke="#F6F1E9" stroke-width="4" opacity=".6" fill="none" stroke-linecap="round"/><g stroke="#C4963E" fill="none" stroke-linecap="round"><path class="root" d="M100 150C98 190 86 220 74 262" stroke-width="2.5" stroke-dasharray="130" stroke-dashoffset="${r(130, 0)}"/><path class="root" d="M100 150C104 200 120 230 128 270" stroke-width="2.5" stroke-dasharray="130" stroke-dashoffset="${r(130, 0.2)}"/><path class="root" d="M100 150C100 200 100 240 102 282" stroke-width="2" stroke-dasharray="140" stroke-dashoffset="${r(140, 0.35)}"/><path class="root" d="M100 190C88 200 80 210 70 214M100 210C112 220 122 226 134 228" stroke-width="1.5" stroke-dasharray="80" stroke-dashoffset="${r(80, 0.55)}"/></g></svg>`;
}
const chest = (size) => { const g = Math.min(0.75, 0.1 + S.treasures.length * 0.08); return `<svg aria-hidden="true" width="${size}" height="${size * 0.7}" viewBox="0 0 170 120"><ellipse cx="85" cy="70" rx="84" ry="50" fill="#C4963E" opacity="${g.toFixed(2)}"/><rect x="20" y="52" width="130" height="58" rx="6" fill="#4A3830"/><path d="M20 58c0-34 130-34 130 0" fill="#2A1F1A" stroke="#C4963E" stroke-width="3"/><path d="M20 58H150M52 30V110M118 30V110" stroke="#C4963E" stroke-width="3"/><rect x="76" y="62" width="18" height="22" rx="3" fill="#C4963E"/></svg>`; };
function ivy() {
  const W = 1600, pts = []; let d = 'M0 18';
  for (let x = 0; x <= W; x += 80) { const y = 18 + Math.sin(x / 130) * 10; d += ` L${x} ${y.toFixed(1)}`; pts.push([x, y]); }
  const leaf = 'M0 0c6-10 18-10 22 0-4 10-16 12-22 0Z';
  const ls = pts.flatMap(([x, y], i) => [`<path d="${leaf}" transform="translate(${x + 8} ${y.toFixed(1)}) rotate(${(i * 47) % 70 - 35})" fill="${i % 3 ? '#7A8C6E' : '#4A5440'}"/>`, i % 2 ? `<path d="${leaf}" transform="translate(${x + 40} ${(y + 14).toFixed(1)}) rotate(${80 + (i * 31) % 40}) scale(.8)" fill="#7A8C6E" opacity=".85"/>` : '']).join('');
  $('ivy').setAttribute('viewBox', `0 0 ${W} 70`);
  $('ivy').innerHTML = `<path d="${d}" stroke="#4A5440" stroke-width="3" fill="none"/>${ls}`;
}

function side() {
  const item = (label, small, cur, act) => `<button class="nb" data-act="${act}" aria-current="${cur}"><span>${label}</span><small>${small}</small></button>`;
  let h = '';
  if (S.last && D.L[S.last]) h += `<button class="cont" data-act="lesson:${S.last}"><b>Continue where I left off</b><span>${esc(D.L[S.last].exhibit.name)} · Lesson ${S.last}</span></button>`;
  h += '<div class="grp">My spaces</div>';
  h += item('The Study', S.entries.length + ' entries', S.view === 'study', 'study');
  h += item('The Treasury', S.treasures.length + ' treasures', S.view === 'treasury', 'treasury');
  h += '<div class="grp">The halls</div>';
  D.H.forEach((hl, i) => { h += item(`<span class="muted">${esc(hl.kicker)}</span> · <b>${esc(hl.name)}</b>`, hallDone(hl) + '/' + hl.ids.length, (S.view === 'hall' || S.view === 'lesson') && S.hall === i, 'hall:' + i); });
  h += item('<span class="muted">Finale</span> · <b>Opening Night</b>', '', S.view === 'opening', 'opening');
  h += '<div class="grp">About</div>';
  h += item('Meet Leah', '', S.view === 'meet', 'meet');
  h += `<div class="alcove">${cutting(64)}<div><b class="serif" style="font-size:20px">Your cutting</b><p class="muted" style="font-size:14px">${doneAll()} of ${all().length} exhibits hung. Roots growing.</p></div></div>`;
  h += `<button class="alcove" data-act="treasury" style="border:0;border-top:1px solid var(--line);background:none;text-align:left;padding:12px 0 0;width:100%">${chest(64)}<div><b class="serif" style="font-size:20px">The Treasury</b><p class="muted" style="font-size:14px">Glowing with ${S.treasures.length} treasures</p></div></button>`;
  $('side').innerHTML = h;
}

function bodyHtml(t) {
  return t.split(/\n\n+/).map((p) => {
    const m = p.match(/^\[\[pause: ([\s\S]+)\]\]$/);
    if (m) return `<div class="pause"><b>Pause here</b><p>${esc(m[1])}</p></div>`;
    return `<p>${esc(p)}</p>`;
  }).join('');
}
const piece = (id, fresh) => {
  const L = D.L[id], e = S.ex[id];
  const art = S.done[id] && e ? `<div class="gilt ${fresh ? 'hang' : ''}"><span class="n">${esc(L.exhibit.name)}</span><span class="cap">${esc(e.now)}</span></div>` : `<div class="empty"><span class="n">Lesson ${id} · waiting to be hung</span><span class="t">${esc(L.exhibit.name)}</span>${e && e.rest ? '<span class="resting">Resting</span>' : ''}</div>`;
  return `<button class="piece" data-act="lesson:${id}" aria-label="${esc(L.title)}${S.done[id] ? ', exhibit hung' : ''}">${art}<span class="n">${esc(L.title)}</span>${candle(!!S.done[id], fresh)}</button>`;
};

function viewHall() {
  const hl = D.H[S.hall];
  main.innerHTML = `<div class="title"><span class="kick">${esc(hl.kicker)} · ${esc(hl.module)}</span><h1>${esc(hl.name)}</h1><p class="intro">${esc(hl.intro)}</p></div>
  <div class="wall">${hl.ids.map((id) => piece(id, false)).join('')}</div>
  <p class="sample" style="background:color-mix(in srgb,var(--parch) 85%,transparent);border-radius:10px;padding:8px 12px;align-self:flex-start">Choose a frame to begin its lesson. A candle lights for each exhibit you hang.</p>`;
}
function viewLesson() {
  const id = S.lesson, L = D.L[id], hl = D.H[S.hall], e = S.ex[id] || {};
  const ids = all(), idx = ids.indexOf(id), prev = ids[idx - 1], next = ids[idx + 1];
  const hung = S.done[id] && e.now, fresh = justHung === id; justHung = null;
  const canSpeak = 'speechSynthesis' in window;
  main.innerHTML = `<div class="title"><span class="kick">${esc(hl.kicker)} · ${esc(hl.name)} · Lesson ${id}</span><h1>${esc(L.title)}</h1></div>
  <section class="panel">${canSpeak ? `<div class="listen noprint"><button class="btn ghost" data-act="speak">Read this lesson aloud</button><button class="btn ghost" data-act="hush">Stop</button><span class="muted" style="font-size:14px">Uses your device's own voice.</span></div>` : ''}<div class="prose" id="prose">${bodyHtml(L.body)}</div></section>
  <section class="panel exhibit" aria-labelledby="exh"><span class="lbl">Your exhibit · about 10 minutes</span><h2 id="exh">${esc(L.exhibit.name)}</h2>
  ${L.note ? `<p class="note">${esc(L.note)}</p>` : ''}<p>${esc(L.exhibit.task)}</p>
  ${hung ? `<div class="both"><div style="display:flex;flex-direction:column;align-items:center;gap:10px"><div class="gilt ${fresh ? 'hang' : ''}" style="max-width:240px"><span class="n" style="font-size:13px">Then: "${esc(e.then)}"</span><span class="cap">${esc(e.now)}</span></div>${candle(true, fresh)}</div><div style="display:flex;flex-direction:column;gap:10px"><p><b>Hung in ${esc(hl.name)}.</b> Both lines stay: what was said then, and what you know now.</p><div class="row"><button class="btn ghost" data-act="unhang">Take it down to edit</button><button class="btn ghost" data-act="hall:${S.hall}">See it on the wall</button></div></div></div>`
  : `<label class="lbl" for="tThen">What was said, or what you used to believe</label><textarea id="tThen" placeholder="${esc(L.exhibit.then)}">${esc(e.then || '')}</textarea>
  <label class="lbl" for="tNow">Your new caption: what you know now</label><textarea id="tNow" placeholder="${esc(L.exhibit.now)}">${esc(e.now || '')}</textarea>
  <p class="sample">The grey words are an example. Write your own, or keep both lines just as they are: both can be true.</p>
  <div class="row"><button class="btn" data-act="hang">Hang this exhibit</button><button class="link" data-act="rest">${e.rest ? 'Resting. Come back when you are ready' : 'Not ready yet'}</button></div>`}
  </section>
  <section class="panel noprint"><span class="lbl">Keep reflecting · goes to your Study</span><p>${esc(D.P[S.hall][S.pi % D.P[S.hall].length])}</p><label class="lbl" for="tStudy">Your entry</label><textarea id="tStudy" placeholder="A sentence is enough."></textarea><div class="row"><button class="btn ghost" data-act="studysave">Save to my Study</button><button class="link" data-act="nextp">Another prompt</button><span id="flash" class="resting" aria-live="polite"></span></div></section>
  <section class="panel noprint"><label class="lbl" for="tTr">Did you discover something you love about yourself?</label><div class="row"><input type="text" id="tTr" placeholder="I love that I..." style="flex:1 1 220px"><button class="btn ghost" data-act="trsave">Add to my Treasury</button></div></section>
  <div class="pager">${prev ? `<button class="btn ghost" data-act="lesson:${prev}">Previous: ${esc(D.L[prev].title)}</button>` : '<span></span>'}${next ? `<button class="btn" data-act="lesson:${next}">Next: ${esc(D.L[next].title)}</button>` : '<button class="btn" data-act="opening">Go to Opening Night</button>'}</div>`;
}
function viewStudy() {
  const pr = D.P.flat();
  main.innerHTML = `<div class="title"><span class="kick">The Study · Only you can see this</span><h1>A desk by the window</h1><p class="intro">Write whenever something comes up, in any hall, on any day. No word counts, no deadlines.</p></div>
  <section class="panel"><span class="lbl">A prompt</span><p class="serif" style="font-size:24px">${esc(pr[S.pi % pr.length])}</p><label class="lbl" for="tStudy">Your entry</label><textarea id="tStudy" placeholder="Start anywhere. A sentence is enough."></textarea><div class="row"><button class="btn" data-act="studysave">Save to my Study</button><button class="link" data-act="nextp">Another prompt</button><span id="flash" class="resting" aria-live="polite"></span></div></section>
  <section class="panel"><h2>Your entries</h2>${S.entries.length ? S.entries.map((e, i) => `<article class="entry"><span class="lbl">${esc(e.when)} · ${esc(e.where)}</span><p>${esc(e.text)}</p><button class="link" data-act="delentry:${i}" style="align-self:flex-start;font-size:14px">Remove this entry</button></article>`).join('') : '<p class="muted">Nothing here yet. Your first entry will appear here.</p>'}</section>`;
}
function viewTreasury() {
  main.innerHTML = `<div class="title" style="flex-direction:row;flex-wrap:wrap;align-items:center;gap:20px">${chest(150)}<div style="flex:1 1 280px;display:flex;flex-direction:column;gap:6px"><span class="kick">The Treasury · Things I am discovering about myself that I love</span><h1>The good stuff gets a room too</h1><p class="intro">Grief is not the whole story. Every treasure you add makes the chest glow a little brighter. At Opening Night, it is the centrepiece.</p></div></div>
  <section class="panel"><label class="lbl" for="tTr">Something I am discovering that I love about me</label><div class="row"><input type="text" id="tTr" placeholder="I love that I..." style="flex:1 1 240px"><button class="btn" data-act="trsave">Add to my Treasury</button></div>
  <div class="row"><span class="muted" style="font-size:15px">Need a nudge?</span>${['Something my brain does brilliantly', 'Something I used to hide that I now like', 'A compliment I am finally believing'].map((n) => `<button class="btn ghost" data-nudge="${esc(n)}" style="border-color:var(--sage);color:var(--ink)">${n}</button>`).join('')}</div><span id="flash" class="resting" aria-live="polite"></span></section>
  <div class="grid">${S.treasures.length ? S.treasures.map((t, i) => `<article class="treasure"><span style="width:20px;height:20px;border-radius:50%;background:var(--gold)" aria-hidden="true"></span><p>${esc(t.text)}</p><span class="lbl">Found in ${esc(t.where)}</span><button class="link" data-act="deltr:${i}" style="align-self:flex-start;font-size:14px">Remove</button></article>`).join('') : '<p class="panel muted">Your first treasure will shine here.</p>'}</div>`;
}
function viewOpening() {
  const hungIds = all().filter((id) => S.done[id] && S.ex[id]);
  main.innerHTML = `<div class="title"><span class="kick">Finale · Opening Night</span><h1>Your life, re-captioned</h1><p class="intro">Every exhibit you have hung, every treasure you have found. Write your artist statement, then open the doors, even if the only guest is you.</p></div>
  <section class="panel"><label class="lbl" for="tStmt">Your artist statement</label><textarea id="tStmt" placeholder="Here is who I am, in my own words...">${esc(S.statement)}</textarea><div class="row noprint"><button class="btn ghost" data-act="stmt">Save my statement</button><button class="btn ghost" data-act="print">Print or save as PDF</button><button class="btn ghost" data-act="download">Download as a text file</button><span id="flash" class="resting" aria-live="polite"></span></div>${S.statement ? `<p class="serif" style="font-size:22px;display:none" id="stmtPrint">${esc(S.statement)}</p>` : ''}</section>
  <section class="panel" style="flex-direction:row;flex-wrap:wrap;align-items:center;gap:18px">${chest(110)}<div style="flex:1 1 260px"><h2>The Treasury</h2><div class="grid" style="margin-top:10px">${S.treasures.map((t) => `<article class="treasure"><p>${esc(t.text)}</p></article>`).join('') || '<p class="muted">Treasures you add will be shown here.</p>'}</div></div></section>
  <div class="title"><h2>The exhibition · ${hungIds.length} of ${all().length} hung</h2></div>
  <div class="wall">${hungIds.map((id) => piece(id, false)).join('') || '<p class="panel muted">Exhibits you hang in the halls will be shown here.</p>'}</div>`;
}
function viewMeet() {
  main.innerHTML = `<div class="title"><span class="kick">About · Meet Leah</span><h1>The person who built the castle</h1></div>
  <section class="panel meet"><img src="/leah-headshot-warm.jpg" alt="Leah Veenhuizen, smiling"><div class="prose">
  <p>The Archive of You was made by Leah Veenhuizen, founder of Nuanced Co. in Geelong, Victoria.</p>
  <p>Leah is AuDHD and was diagnosed as an adult. She knows the relief, the grief and the questions that follow a late diagnosis, because she has lived them too.</p>
  <p>She built this archive as a place where you can do that work at your own pace, with your own words at the centre. It is about you, not her.</p>
  <p>Leah is a registered nurse with more than a decade of experience across hospital, community, rural and public health settings, a Mental Health First Aid facilitator, and a Master of Counselling student. Inside the archive she isn't your nurse or your counsellor. This course is education and reflection from lived experience, and it isn't therapy.</p>
  <p>If you'd like to share stories with other people walking the same path, look out for Leah's community circles.</p>
  <p><a href="/about">Read more about Leah and Nuanced Co.</a></p></div></section>`;
}
function viewSettings() {
  main.innerHTML = `<div class="title"><span class="kick">Settings</span><h1>Your archive, your way</h1></div>
  <section class="panel"><h2>Signed in</h2><p>${esc(me && me.email)}</p><div class="row"><button class="btn ghost" data-act="signout">Sign out</button></div></section>
  <section class="panel"><h2>Keep the archive on your home screen</h2><p>On iPhone or iPad: open this page in Safari, tap the Share button, then choose <b>Add to Home Screen</b>. On Android or a computer: use your browser's <b>Install</b> or <b>Add to Home screen</b> option.</p><div class="row"><button class="btn ghost install" id="installBtn" data-act="install">Install the archive</button></div></section>
  <section class="panel"><h2>Comfort</h2><p>Use the A- and A+ buttons at the top to change the text size. Sound is always off until you turn it on. If your device is set to reduce motion, the archive moves less.</p></section>
  <section class="panel"><h2>Your words are private</h2><p>Your exhibits, Study and Treasury are saved to your account, stored in Australia, and only you can see them. Nobody else at Nuanced Co. reads them. <a href="/privacy">Privacy policy</a></p><div class="row"><button class="btn ghost" data-act="download">Download a copy of everything</button><button class="btn danger" data-act="wipe">Clear my whole archive</button><span id="flash" class="resting" aria-live="polite"></span></div></section>`;
  if (installEvt) $('installBtn').style.display = 'inline-block';
}

function render(focus) {
  document.documentElement.style.setProperty('--fs', S.fs);
  side();
  ({ hall: viewHall, lesson: viewLesson, study: viewStudy, treasury: viewTreasury, opening: viewOpening, meet: viewMeet, settings: viewSettings })[S.view]();
  if (focus) { main.focus({ preventScroll: true }); try { window.scrollTo(0, 0); } catch (e) {} }
}
function change(focus) { render(focus); queueSave(); }
const flash = (m) => { const s = $('flash'); if (s) s.textContent = m; };
const where = () => S.view === 'lesson' ? D.H[S.hall].name : ({ study: 'The Study', treasury: 'The Treasury', opening: 'Opening Night' }[S.view] || 'The archive');
const archiveText = () => ['The Archive of You', '', S.statement, '', 'THE TREASURY', ...S.treasures.map((t) => '- ' + t.text), '', 'THE EXHIBITS', ...all().filter((id) => S.done[id] && S.ex[id]).map((id) => `${D.L[id].exhibit.name}\nThen: ${S.ex[id].then}\nNow: ${S.ex[id].now}\n`), '', 'THE STUDY', ...S.entries.map((e) => `${e.when} (${e.where})\n${e.text}\n`)].join('\n');

/* ---------- sound: synthesised, off by default ---------- */
let ac = null, timer = null, mode = 0;
const MODES = ['Sound: off', 'Sound: rain on glass', 'Sound: fire in the hall'];
function stopSound() { if (timer) clearInterval(timer); timer = null; if (ac) { try { ac.close(); } catch (e) {} } ac = null; }
function noise(sec) { const b = ac.createBuffer(1, Math.floor(ac.sampleRate * sec), ac.sampleRate), d = b.getChannelData(0); let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = mode === 2 ? last * 3.5 : w; } return b; }
function layer(type, freq, vol) { const s = ac.createBufferSource(); s.buffer = noise(3); s.loop = true; const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = ac.createGain(); g.gain.value = vol; s.connect(f).connect(g).connect(ac.destination); s.start(); }
function startSound() {
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    if (mode === 1) { layer('lowpass', 900, 0.06); layer('highpass', 3500, 0.012); }
    else { layer('lowpass', 420, 0.18); const burst = noise(0.03); timer = setInterval(() => { if (!ac || Math.random() > 0.45) return; const s = ac.createBufferSource(); s.buffer = burst; const g = ac.createGain(); g.gain.value = 0.05 + Math.random() * 0.12; const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500; s.connect(f).connect(g).connect(ac.destination); s.start(); }, 120); }
  } catch (e) { mode = 0; }
}
$('sound').onclick = () => { stopSound(); mode = (mode + 1) % 3; if (mode) startSound(); $('sound').textContent = MODES[mode]; };

/* ---------- read aloud ---------- */
function speak() {
  const synth = window.speechSynthesis; synth.cancel();
  const text = [...document.querySelectorAll('#prose p')].map((p) => p.textContent).join('\n\n');
  const u = new SpeechSynthesisUtterance(text);
  const v = synth.getVoices().find((x) => /en-AU/i.test(x.lang)) || synth.getVoices().find((x) => /^en/i.test(x.lang));
  if (v) u.voice = v; u.rate = 0.95; synth.speak(u);
}

/* ---------- install prompt (Android and desktop) ---------- */
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; const b = $('installBtn'); if (b) b.style.display = 'inline-block'; });

/* ---------- actions ---------- */
function leave() {
  stopSound(); mode = 0; $('sound').textContent = MODES[0];
  try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
  $('app').style.display = 'none'; $('gate').style.display = 'grid'; $('gate').classList.remove('open');
}
document.addEventListener('click', async (ev) => {
  const nud = ev.target.closest('[data-nudge]'); if (nud) { $('tTr').value = nud.dataset.nudge + ': '; $('tTr').focus(); return; }
  const b = ev.target.closest('[data-act]'); if (!b || !S) return;
  const a = b.dataset.act;
  if (a.startsWith('hall:')) { S.view = 'hall'; S.hall = +a.slice(5); change(true); }
  else if (a.startsWith('lesson:')) { S.lesson = a.slice(7); S.hall = hallOf(S.lesson); S.view = 'lesson'; S.last = S.lesson; S.pi = 0; try { speechSynthesis.cancel(); } catch (e) {} change(true); }
  else if (['study', 'treasury', 'opening', 'meet', 'settings'].includes(a)) { S.view = a; change(true); }
  else if (a === 'hang') { const L = D.L[S.lesson]; S.ex[S.lesson] = { then: $('tThen').value.trim() || L.exhibit.then, now: $('tNow').value.trim() || L.exhibit.now }; S.done[S.lesson] = true; justHung = S.lesson; change(); }
  else if (a === 'unhang') { S.done[S.lesson] = false; change(); }
  else if (a === 'rest') { S.ex[S.lesson] = Object.assign({}, S.ex[S.lesson], { rest: true, then: $('tThen').value, now: $('tNow').value }); change(); }
  else if (a === 'nextp') { S.pi++; render(); }
  else if (a === 'studysave') { const v = $('tStudy').value.trim(); if (!v) return; S.entries.unshift({ when: new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }), where: where(), text: v }); change(); flash('Saved to your Study'); }
  else if (a === 'trsave') { const v = $('tTr').value.trim(); if (!v) return; S.treasures.unshift({ text: v, where: where() }); change(); flash('Added. The chest glows a little brighter.'); }
  else if (a.startsWith('delentry:')) { S.entries.splice(+a.slice(9), 1); change(); }
  else if (a.startsWith('deltr:')) { S.treasures.splice(+a.slice(6), 1); change(); }
  else if (a === 'stmt') { S.statement = $('tStmt').value; change(); flash('Statement saved'); }
  else if (a === 'print') { window.print(); }
  else if (a === 'download') { const url = URL.createObjectURL(new Blob([archiveText()], { type: 'text/plain' })); const l = document.createElement('a'); l.href = url; l.download = 'my-archive-of-you.txt'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); flash('Downloaded'); }
  else if (a === 'speak') speak();
  else if (a === 'hush') { try { speechSynthesis.cancel(); } catch (e) {} }
  else if (a === 'install' && installEvt) { installEvt.prompt(); installEvt = null; }
  else if (a === 'signout') { await flush(); await logout().catch(() => {}); me = null; S = null; leave(); showForm('fLogin', 'Welcome back'); }
  else if (a === 'wipe') { $('confirmDlg').showModal(); }
});
$('confirmNo').onclick = () => $('confirmDlg').close();
$('confirmYes').onclick = async () => {
  $('confirmDlg').close();
  try { await api('/api/archive', { method: 'DELETE' }); } catch (e) {}
  const keep = { fs: S.fs }; S = Object.assign(fresh(), keep);
  try { localStorage.removeItem(localKey()); } catch (e) {}
  S.view = 'settings'; render(true); queueSave(); flash('Your archive has been cleared.');
};
$('smaller').onclick = () => { if (!S) return; S.fs = Math.max(0.9, +(S.fs - 0.1).toFixed(1)); change(); };
$('bigger').onclick = () => { if (!S) return; S.fs = Math.min(1.4, +(S.fs + 0.1).toFixed(1)); change(); };
$('help').onclick = () => $('dlg').showModal();
$('dlgClose').onclick = () => $('dlg').close();
document.addEventListener('input', (ev) => { if (ev.target.id === 'tStmt' && S) { S.statement = ev.target.value; queueSave(); } });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/grief-course/archive/sw.js', { scope: '/grief-course/archive/' }).catch(() => {});
boot();
