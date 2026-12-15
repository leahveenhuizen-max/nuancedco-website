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
const fresh = () => ({ view: 'welcome', act: {}, welcomed: false, toured: false, hall: 0, lesson: null, last: null, done: {}, ex: {}, entries: [], treasures: [], statement: '', fs: 1, pi: 0 });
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
  $('gate').classList.add('open', 'entering');
  forms.forEach((f) => { $(f).hidden = true; });
  $('gateH').textContent = 'The door is opening...';
  setTimeout(enter, 1900);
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
    const a = $('np1').value, b = $('np2').value, em = $('ne').value.trim();
    if (!em) { err('Please enter your email.'); return; }
    if (a.length < 8) { err('Please use at least 8 characters.'); return; }
    if (a !== b) { err('Those two passwords don\u2019t match.'); return; }
    // An invite link has a token and no account yet; a recovery link has already signed the person in.
    me = pendingToken ? await acceptInvite(pendingToken.token, a) : await updateUser({ password: a });
    // Sign in properly so the members-only pages can see the session cookie.
    try { me = await login((me && me.email) || em, a); } catch (e) { if (!me) throw e; }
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
      if (r.type === 'recovery') { me = r.user || (await getUser()); pendingToken = null; showForm('fSet', 'Choose a new password'); if (me && me.email) $('ne').value = me.email; return; }
    }
  } catch (e) { showForm('fLogin', 'Welcome back'); err(friendly(e)); return; }
  me = await getUser().catch(() => null);
  if (me) { showForm('fWelcome', 'Welcome back'); setTimeout(openDoor, 700); }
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
  ivy(); atmosInit(); keeperInit();
  try {
    const [course, mine] = await Promise.all([api('/api/course'), api('/api/archive')]);
    D = { L: Object.fromEntries(Object.entries(course.lessons).map(([k, v]) => [k, v])), H: course.halls, P: course.prompts };
    let local = null; try { local = JSON.parse(localStorage.getItem(localKey()) || 'null'); } catch (e) {}
    const server = mine.state;
    S = Object.assign(fresh(), (local && server && (local.savedAt || '') > (server.savedAt || '')) ? local : (server || local || {}));
    if (!S.act) S.act = {};
    if (!S.welcomed) S.view = 'welcome'; else S.view = 'map';
    if (!server && local) queueSave();
    render(true);
  } catch (e) {
    if (e.signin) { leave(); showForm('fLogin', 'Welcome back'); err('Please sign in with your email and the password you just chose.'); return; }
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
  h = `<button class="nb supportnb" data-act="helpme"><span>Need support now?</span><small>crisis lines</small></button>` + h;
  h += item('The map', doneAll() + ' of ' + all().length + ' hung', S.view === 'map', 'map');
  h += '<div class="grp">My spaces</div>';
  h += item('Talk with the Keeper', 'your guide', false, 'kopen');
  h += item('The Study', S.entries.length + ' entries', S.view === 'study', 'study');
  h += item('The Treasury', S.treasures.length + ' treasures', S.view === 'treasury', 'treasury');
  h += item('Glossary', 'what words mean', S.view === 'glossary', 'glossary');
  h += item('The Weekly Gathering', gOpt.member ? 'you’re a member' : 'join · ask a question', S.view === 'weekly', 'weekly');
  h += '<div class="grp">The halls</div>';
  D.H.forEach((hl, i) => { h += item(`<span class="muted">${esc(hl.kicker)}</span> · <b>${esc(hl.name)}</b>`, hallDone(hl) + '/' + hl.ids.length, (S.view === 'hall' || S.view === 'lesson') && S.hall === i, 'hall:' + i); });
  h += item('<span class="muted">Finale</span> · <b>Opening Night</b>', '', S.view === 'opening', 'opening');
  h += '<div class="grp">About</div>';
  h += item('How am I arriving?', S.mood && S.mood.date === new Date().toDateString() && MOODS[S.mood.v] ? MOODS[S.mood.v].h : '', S.view === 'arrive', 'arrive');
  h += item('Welcome letter', '', S.view === 'welcome', 'welcome');
  h += item('Meet Leah', '', S.view === 'meet', 'meet');
  h += item('Settings', '', S.view === 'settings', 'settings');
  if (isAdmin) h += item('Leah\u2019s desk', 'testers and notes', S.view === 'gathering', 'gathering');
  h += `<div class="alcove">${cutting(64)}<div><b class="serif" style="font-size:20px">Your cutting</b><p class="muted" style="font-size:14px">${doneAll()} of ${all().length} exhibits hung. ${doneAll() ? 'Roots growing.' : 'Waiting for its first root.'}</p><details class="why"><summary>What is my cutting?</summary><p>A cutting is a small piece of a plant that grows roots in a glass of water before it is planted. Yours grows a new root, and then new leaves, each time you hang an exhibit.</p><p>Most of its growth happens quietly, underneath, where you can't always see it. Healing is often like that too.</p></details></div></div>`;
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
  ${roomCard(S.hall)}
  <section class="panel preface"><span class="lbl">Before you begin</span><p>Some of this hall will be hard. That’s expected, and you don’t have to get it perfect or work it all out on your own. The Keeper can help you talk through what is making it hard, any time. If you would rather talk with a real person, you can book a 1:1 with Leah, or join the Weekly Gathering from the map.</p><div class="row"><button class="btn ghost" data-act="kopen">Talk it through with the Keeper</button><span class="muted" style="font-size:15px">or with a person: <button class="link" data-act="carryg">the weekly gathering</button> · <a class="link" href="/book?from=archive" target="_blank" rel="noopener">a 1:1 with Leah</a></span></div></section>
  <div class="wall">${hl.ids.map((id) => piece(id, false)).join('')}</div>
  <p class="sample" style="background:color-mix(in srgb,var(--parch) 85%,transparent);border-radius:10px;padding:8px 12px;align-self:flex-start">Choose a frame to begin its lesson. A candle lights for each exhibit you hang.</p>`;
}
function viewLesson() {
  const id = S.lesson, L = D.L[id], hl = D.H[S.hall], e = S.ex[id] || {};
  const ids = all(), idx = ids.indexOf(id), prev = ids[idx - 1], next = ids[idx + 1];
  const hung = S.done[id] && e.now, fresh = justHung === id; justHung = null;
  const canSpeak = 'speechSynthesis' in window;
  main.innerHTML = `<div class="title"><span class="kick">${esc(hl.kicker)} · ${esc(hl.name)} · Lesson ${id}</span><h1>${esc(L.title)}</h1><p class="meta">Lesson ${idx + 1} of ${ids.length} · about 15 minutes · <button class="link" data-act="hall:${S.hall}">back to ${esc(hl.name)}</button> · <button class="link" data-act="map">map</button></p><div class="dots" aria-hidden="true">${hl.ids.map((x) => `<i class="${x === id ? 'on' : S.done[x] ? 'done' : ''}"></i>`).join('')}</div></div>
  ${L.key ? `<section class="keycard" style="--hc:${HX[S.hall].c}"><span class="lbl">The key idea</span><p>${esc(L.key)}</p></section>` : ''}
  ${readyPanel(id)}
  <section class="panel">${canSpeak ? `<div class="listen noprint"><button class="btn ghost" data-act="speak">Read this lesson aloud</button><button class="btn ghost" data-act="hush">Stop</button>${voiceControls()}<span class="muted" style="font-size:13px;flex-basis:100%">Voices come from your device. On iPhone or Mac, nicer voices can be downloaded in Settings, Accessibility, Spoken Content.</span></div>` : ''}<div class="prose" id="prose">${bodyHtml(L.body)}${L.more ? `<h3 class="deeper">Going a little deeper</h3>${L.more.map((t) => `<p>${esc(t)}</p>`).join('')}` : ''}</div></section>
  ${L.flip ? `<section class="panel flipwrap noprint"><span class="lbl">Old story, kinder truth · tap the card</span><button class="flip" data-act="flip" aria-pressed="false"><span class="face front"><small>The old story</small><b class="serif">"${esc(L.flip.old)}"</b><em>Tap to turn it over</em></span><span class="face back"><small>A kinder truth</small><b class="serif">${esc(L.flip.kind)}</b></span></button>${hardRow('flip')}</section>` : ''}
  ${L.research ? `<section class="panel research"><span class="lbl">What the research says</span><p>${esc(L.research.f)}</p><p class="cite">${esc(L.research.c)} · <a href="https://doi.org/${esc(L.research.doi)}" target="_blank" rel="noopener">read the study</a></p></section>` : ''}
  ${L.practice ? `<section class="panel practice noprint"><span class="lbl">A ${L.practice.mins}-minute practice</span><h2>${esc(L.practice.h)}</h2><ol>${L.practice.steps.map((t) => `<li>${esc(t)}</li>`).join('')}</ol><div class="row"><button class="btn ghost" data-act="ptimer:${L.practice.mins}">Start a ${L.practice.mins}-minute timer</button><span id="ptime" class="serif" style="font-size:24px" aria-live="polite"></span></div>${hardRow('practice')}</section>` : ''}
  ${activity(id)}
  <section class="panel exhibit" aria-labelledby="exh"><span class="lbl">Your exhibit · about 10 minutes</span><h2 id="exh">${esc(L.exhibit.name)}</h2>
  ${L.note ? `<p class="note">${esc(L.note)}</p>` : ''}<p>${esc(L.exhibit.task)}</p>
  ${hung ? `<div class="both"><div style="display:flex;flex-direction:column;align-items:center;gap:10px"><div class="gilt ${fresh ? 'hang' : ''}" style="max-width:240px"><span class="n" style="font-size:13px">Then: "${esc(e.then)}"</span><span class="cap">${esc(e.now)}</span></div>${candle(true, fresh)}</div><div style="display:flex;flex-direction:column;gap:10px"><p><b>Hung in ${esc(hl.name)}.</b> Both lines stay: what was said then, and what you know now.</p><div class="row"><button class="btn ghost" data-act="unhang">Take it down to edit</button><button class="btn ghost" data-act="hall:${S.hall}">See it on the wall</button></div></div></div>`
  : `<label class="lbl" for="tThen">What was said, or what you used to believe</label><textarea id="tThen" placeholder="${esc(L.exhibit.then)}">${esc(e.then || '')}</textarea>
  <label class="lbl" for="tNow">Your new caption: what you know now</label><textarea id="tNow" placeholder="${esc(L.exhibit.now)}">${esc(e.now || '')}</textarea>
  <p class="sample">The grey words are an example. Write your own, or keep both lines just as they are: both can be true.</p>
  <div class="row"><button class="btn" data-act="hang">Hang this exhibit</button><button class="link" data-act="rest">${e.rest ? 'Resting. Come back when you are ready' : 'Not ready yet'}</button></div>${hardRow('exhibit')}`}
  </section>
  <section class="panel noprint"><span class="lbl">Keep reflecting · goes to your Study</span><p>${esc(D.P[S.hall][S.pi % D.P[S.hall].length])}</p><label class="lbl" for="tStudy">Your entry</label><textarea id="tStudy" placeholder="A sentence is enough."></textarea><div class="row"><button class="btn ghost" data-act="studysave">Save to my Study</button><button class="link" data-act="nextp">Another prompt</button><span id="flash" class="resting" aria-live="polite"></span></div>${hardRow('study')}</section>
  ${treasureAsk()}
  ${closingPanel(id)}
  <div class="pager">${prev ? `<button class="btn ghost" data-act="lesson:${prev}">Previous: ${esc(D.L[prev].title)}</button>` : '<span></span>'}${next ? `<button class="btn" data-act="lesson:${next}">Next: ${esc(D.L[next].title)}</button>` : '<button class="btn" data-act="opening">Go to Opening Night</button>'}</div>`;
}
const HARD = {
  practice: 'The practice in this lesson feels hard or uncomfortable for me.',
  exhibit: 'Writing this exhibit is hard for me.',
  study: 'This reflection prompt is hard for me.',
  flip: 'The old story on this card hits close to home, and it is hard to read.',
};
const GROUND = [
  ['Longer out than in', ['Breathe in through your nose for a count of four.', 'Breathe out slowly for a count of six, like cooling soup.', 'Repeat three times. Longer out-breaths tell your body it is safe.']],
  ['5, 4, 3, 2, 1', ['Name five things you can see.', 'Four things you can feel, like your feet or the chair.', 'Three things you can hear, two you can smell, and one you can taste.']],
  ['Press and release', ['Press your palms together firmly for five seconds.', 'Let go and notice the change in your hands and arms.', 'Do it twice more. Heavy pressure can help a busy nervous system settle.']],
  ['Find the room', ['Slowly turn your head and look around the space you are in.', 'Let your eyes land on three things that are a colour you like.', 'Say to yourself: I am here, in this room, today.']],
  ['Cool and fresh', ['Run cool water over your wrists, or hold something cold.', 'Or step outside and take three breaths of fresh air.', 'Notice the temperature on your skin.']],
  ['Move it through', ['Shake out your hands for ten seconds.', 'Roll your shoulders back three times.', 'Stand up, stretch tall, and let your arms drop.']],
];
const LEAVE = {
  settled: ['Settled', 'Good. Take that steadiness with you, and maybe a glass of water and a stretch on the way out.'],
  stirred: ['A bit stirred', 'This work often stirs things up. Try a grounding practice before you go, and go easy on yourself for the rest of the day.'],
  heavy: ['Heavy', 'Thanks for noticing. You don’t have to carry this on your own. Ground yourself first, then reach for something from your kit or someone you trust. If it feels like too much, the support lines are always there.'],
};
function closingPanel(id) {
  const lv = (S.leave || {})[id], gi = (S.gi || 0) % GROUND.length, [gh, gs] = GROUND[gi];
  const kitSt = (S.act || {})['0.2'] || {}, kit = [...(kitSt.picked || []).map((i) => ACT['0.2'].opts[i]), ...(kitSt.own || [])];
  return `<section class="panel closing noprint"><span class="lbl">Before you go</span><p class="serif" style="font-size:22px">Close the door gently.</p><p>Whatever came up in this room can stay here until you come back. ${S.done[id] ? 'Your exhibit is hung and your candle is lit.' : 'You can come back to the exhibit any time.'}</p>
  <h3 class="leaveh">How are you leaving this room?</h3><div class="chips">${Object.entries(LEAVE).map(([k, [l]]) => `<button class="chip" aria-pressed="${lv === k}" data-act="leave:${k}">${l}</button>`).join('')}</div>
  ${lv ? `<p class="leavenote">${esc(LEAVE[lv][1])}</p>` : ''}
  <div class="ground"><span class="lbl">A grounding practice · ${esc(gh)}</span><ol>${gs.map((t) => `<li>${esc(t)}</li>`).join('')}</ol><button class="link" data-act="gnext">Try a different one</button></div>
  ${kit.length ? `<p class="fromkit"><b>From your Curator's Kit:</b> ${kit.map(esc).join(' · ')}</p>` : `<p class="fromkit muted">Tip: pack your Curator's Kit in the Entrance Hall so your own tools appear here.</p>`}
  <p class="selfcare"><b>Look after yourself today.</b> Drink some water, eat something, move your body a little, and do one kind thing for you. This work is tough, and you are doing it.</p>
  ${lv === 'heavy' ? `<div class="row"><button class="btn ghost" data-act="kopen">Talk it through with the Keeper</button><button class="btn ghost" data-act="helpme">Support lines</button></div>` : ''}
  <div class="row"><button class="btn ghost" data-act="map">Back to the map</button><button class="btn ghost" data-act="study">Write in my Study</button><button class="link" data-act="arrive">How am I doing?</button></div></section>`;
}
const GLOSS = {"Masking": {"alt": ["masking", "masked", "masks", "mask"], "d": "Hiding or changing your natural ways of being so you fit in or stay safe. It often starts in childhood and becomes so automatic that many people do not know they are doing it.", "looks": ["At work: copying how colleagues talk and laugh, and holding back what you really think in meetings.", "At home: being the easy-going one, then crashing once the door closes.", "Inside your head: a constant monitor asking, am I too much? Did that sound normal?"]}, "Camouflaging": {"alt": ["camouflaging", "camouflage"], "d": "A research word for the whole set of strategies people use to hide or blend in, including masking and compensating.", "looks": ["At work: watching others closely before you act, so you can do what they do.", "At home: keeping your interests to yourself because they once got you teased.", "Inside your head: running a quiet background program of rules about how to seem fine."]}, "Compensating": {"alt": ["compensating", "compensation", "compensate"], "d": "Using effort, scripts or workarounds to cover differences, such as learning social rules by study rather than instinct. It can look like coping, but it costs energy.", "looks": ["At work: writing scripts for phone calls or rehearsing small talk before a meeting.", "At home: setting six alarms and lists everywhere so nothing slips.", "Inside your head: working out social moments like a maths problem, step by step."]}, "Unmasking": {"alt": ["unmasking", "unmask", "set the mask down"], "d": "Slowly and safely letting more of your natural self show. It tends to happen in small steps, in places and with people who feel safe, rather than all at once.", "looks": ["At work: wearing headphones in the open office, or saying you think better in writing.", "At home: stimming freely or saying no to plans without a long reason.", "Inside your head: noticing the urge to perform, and choosing, just once, not to."]}, "Autistic burnout": {"alt": ["autistic burnout", "burnout", "burnt out", "burned out"], "d": "Deep exhaustion that builds when demands, masking and sensory load go beyond what you can sustain for a long time. Skills can fade for a while. It runs deeper than everyday tiredness, and it needs real rest rather than more effort.", "looks": ["At work: tasks that were easy become impossible, and sick days stack up.", "At home: no energy to cook, shower or reply to messages.", "Inside your head: fog, flatness, and wondering where the capable version of you went."]}, "Shutdown": {"alt": ["shutdown", "shutdowns", "shut down"], "d": "A response to overload where your system goes quiet. Speaking, moving or deciding can become very hard. It’s a protective response, even though other people sometimes read it as rudeness or sulking.", "looks": ["At work: going silent in a busy meeting and losing the words to answer.", "At home: needing to lie in a dark room and not talk.", "Inside your head: blankness, like the lights dimmed and nobody is answering the door."]}, "Meltdown": {"alt": ["meltdown", "meltdowns"], "d": "An intense, involuntary response when overload becomes too much. People sometimes mistake it for a tantrum, but nobody chooses it. It happens when a nervous system hits its limit.", "looks": ["At work: tears or anger that seem to come from nowhere after a long day of noise.", "At home: snapping, shouting or crying over something that would normally be small.", "Inside your head: everything is too loud and too close, and you cannot think your way out."]}, "Stimming": {"alt": ["stimming", "stims", "stim"], "d": "Repetitive movements, sounds or sensations that help regulate, focus or express feeling. Stimming is natural and helpful. Many people learned to hide it.", "looks": ["At work: jiggling a leg under the desk or clicking a pen to stay focused.", "At home: rocking, humming or rewatching the same show to settle.", "Inside your head: feeling calmer when your hands are busy, and edgy when you hold still."]}, "Rejection sensitivity": {"alt": ["rejection sensitivity", "rejection sensitive", "rsd"], "d": "Strong emotional pain in response to criticism or perceived rejection, often described by people with ADHD. It makes sense after years of being corrected. It is a lived-experience term rather than a formal diagnosis.", "looks": ["At work: a short email from your manager ruining your whole day.", "At home: replaying a friend's late reply and deciding they must be upset with you.", "Inside your head: a sharp drop in your stomach, then a story that you are not wanted."]}, "Executive function": {"alt": ["executive function", "executive dysfunction", "executive functioning"], "d": "The brain skills that help you plan, start, switch, remember and finish tasks. When they work differently, the cause is wiring, and willpower has little to do with it.", "looks": ["At work: knowing exactly what to do but being unable to start it.", "At home: the washing sits in the machine for two days.", "Inside your head: wanting to move, but feeling stuck behind a glass wall."]}, "Demand avoidance": {"alt": ["demand avoidance", "pathological demand avoidance", "pda"], "d": "A strong, automatic resistance to demands, even ones you want to do, often linked to a need for autonomy and safety. Some people describe it as a persistent drive for autonomy.", "looks": ["At work: a task becomes impossible the moment someone asks for it by Friday.", "At home: you wanted to cook dinner until someone asked what is for dinner.", "Inside your head: a wave of panic or refusal the instant something feels like an order."]}, "Alexithymia": {"alt": ["alexithymia"], "d": "Difficulty noticing, naming or describing your own emotions. It is common for autistic people. Feelings are there, but finding the words takes longer.", "looks": ["At work: someone asks how you feel about a change, and you genuinely do not know yet.", "At home: realising days later that you were upset about something.", "Inside your head: a vague sense of 'bad' or 'off' without a clear label."]}, "Interoception": {"alt": ["interoception", "interoceptive"], "d": "The sense of what is happening inside your body, like hunger, thirst, temperature, needing the toilet or rising emotion. It can be louder or quieter for neurodivergent people.", "looks": ["At work: realising at 3pm that you have not eaten or had water.", "At home: not noticing you are cold until you are shivering.", "Inside your head: feelings showing up as body signals you only recognise later."]}, "Monotropism": {"alt": ["monotropism", "monotropic"], "d": "A theory that autistic attention tends to flow deeply into a few things at a time rather than spreading across many. It explains deep focus, and why switching tasks can be so hard. Developed by Dinah Murray, Mike Lesser and Wenn Lawson (2005).", "looks": ["At work: hours of brilliant focus on one problem, and missing the meeting reminder.", "At home: being pulled out of a special interest feels physically jarring.", "Inside your head: a tunnel of attention that is rich inside and hard to leave."]}, "Double empathy": {"alt": ["double empathy", "double empathy problem"], "d": "The idea that misunderstandings between autistic and non-autistic people go both ways. Both sides are working from different communication styles, so neither one is at fault. First described by Damian Milton (2012).", "looks": ["At work: your direct email reads as blunt to others, while their hints feel unclear to you.", "At home: conversations with other neurodivergent people feel easy and natural.", "Inside your head: realising you were never bad at people, just speaking a different dialect."]}, "Spoon theory": {"alt": ["spoon theory", "spoons"], "d": "A way of describing limited daily energy, where each task costs a number of 'spoons'. When they run out, they run out, and borrowing from tomorrow has a cost. Coined by writer Christine Miserandino in 2003.", "looks": ["At work: a long meeting uses most of your spoons before lunch.", "At home: choosing between a shower and cooking dinner, because you cannot do both.", "Inside your head: counting what is left before saying yes to anything."]}, "Late-diagnosis grief": {"alt": ["late-diagnosis grief", "late diagnosis grief"], "d": "The mix of relief, sadness, anger and loss that can follow a diagnosis in adulthood. You may grieve the support you never had and the years spent masking. Grief and relief can sit side by side.", "looks": ["At work: wondering what your career might have looked like with the right support.", "At home: looking at childhood photos and feeling sad for the kid who struggled alone.", "Inside your head: swinging between 'it all makes sense now' and 'why did nobody notice?'"]}};
const LOOKS = ['At work', 'At home', 'Inside your head'];
function glossCard(t) {
  const e = GLOSS[t]; if (!e) return;
  let d = $('glDlg'); if (!d) { d = document.createElement('dialog'); d.id = 'glDlg'; d.className = 'gldlg'; document.body.appendChild(d); d.addEventListener('click', (ev) => { if (ev.target === d) d.close(); }); }
  d.innerHTML = `<span class="lbl">What does this mean?</span><h2 class="serif">${esc(t)}</h2><p>${esc(e.d)}</p><span class="lbl">How it might look</span><ul class="looks">${e.looks.map((x) => { const i = x.indexOf(': '); return `<li><b>${esc(x.slice(0, i))}</b>${esc(x.slice(i + 1))}</li>`; }).join('')}</ul><p class="muted" style="font-size:15px">Not every description will fit you. Take what is useful and leave the rest.</p><div class="row"><button class="btn ghost" data-act="glossary">See the full glossary</button><button class="link" data-act="glk:${esc(t)}">Talk it through with the Keeper</button><button class="link" data-act="glclose">Close</button></div>`;
  d.showModal();
}
function glossLink(root) {
  if (!root) return;
  const done = new Set();
  const pats = Object.entries(GLOSS).flatMap(([t, e]) => [...new Set([t.toLowerCase(), ...e.alt])].map((w) => [t, w])).sort((a, b) => b[1].length - a[1].length);
  const re = new RegExp('\\b(' + pats.map(([, w]) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i');
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement.closest('button,a,input,textarea,label,.gl') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
  nodes.forEach((n) => {
    let node = n, guard = 0;
    while (node && guard++ < 6) {
      const m = node.nodeValue.match(re); if (!m) break;
      const hit = pats.find(([, w]) => w === m[1].toLowerCase()); const t = hit && hit[0];
      if (!t || done.has(t)) { const rest = node.splitText(m.index + m[1].length); node = rest; continue; }
      done.add(t);
      const after = node.splitText(m.index); const rest = after.splitText(m[1].length);
      const b = document.createElement('button'); b.className = 'gl'; b.dataset.act = 'gl:' + t; b.title = 'What does this mean?'; b.textContent = after.nodeValue; after.replaceWith(b); node = rest;
    }
  });
}
function viewGlossary() {
  const q = (S.glq || '').toLowerCase();
  const list = Object.keys(GLOSS).sort().filter((t) => !q || t.toLowerCase().includes(q) || GLOSS[t].d.toLowerCase().includes(q));
  main.innerHTML = `<div class="title"><span class="kick">The reading room</span><h1>Glossary</h1><p class="intro">Plain-language meanings for words you will meet in the archive, with three ways each might show up. Not every description will fit you. Take what is useful.</p></div>
  <section class="panel noprint"><label class="lbl" for="glq">Find a word</label><input type="search" id="glq" value="${esc(S.glq || '')}" placeholder="masking, burnout, spoons..."></section>
  <div class="glist">${list.map((t) => `<article class="panel glentry" id="g-${t.replace(/\W+/g, '-')}"><h2 class="serif">${esc(t)}</h2><p>${esc(GLOSS[t].d)}</p><ul class="looks">${GLOSS[t].looks.map((x) => { const i = x.indexOf(': '); return `<li><b>${esc(x.slice(0, i))}</b>${esc(x.slice(i + 1))}</li>`; }).join('')}</ul><button class="link" data-act="glk:${esc(t)}">Talk this through with the Keeper</button></article>`).join('') || '<p class="panel muted">No words match that yet. Try another, or ask the Keeper.</p>'}</div>`;
}
const READY = {
  '2.2': { q: 'Where are you with masking right now?', opts: [
    ['unsure', 'I am not sure if I mask', 'Lots of people start here. Masking often became automatic so long ago that it just feels like being you. Start with Spotting the mask below, and leave the inventory for another day if you like.'],
    ['stuck', 'I know I mask, but I cannot stop', 'A mask that’s hard to put down has usually worked hard to protect you. Try the inventory and stop at noticing. You don’t have to set anything down today.'],
    ['ready', 'I am ready to experiment', 'Take it slowly. Try the inventory, and if it feels safe, loosen one mask a little, somewhere low-stakes. Notice what happens in your body, and come back to your kit if it gets loud.'] ] },
};
function readyPanel(id) {
  const r = READY[id]; if (!r) return '';
  const pick = (S.ready || {})[id];
  const o = r.opts.find((x) => x[0] === pick);
  return `<section class="panel readyp noprint"><span class="lbl">Choose your way in</span><h2>${esc(r.q)}</h2><div class="chips">${r.opts.map(([k, l]) => `<button class="chip" aria-pressed="${pick === k}" data-act="ready:${k}">${esc(l)}</button>`).join('')}</div>${o ? `<p class="readynote">${esc(o[2])}</p>` : '<p class="muted">There is no right answer. You can change it any time.</p>'}</section>`;
}
const deeperRow = () => `<p class="deeperrow">Want to go deeper? <button class="link" data-act="carryg">Bring it to the weekly gathering</button> or <a class="link" href="/book?from=archive" target="_blank" rel="noopener">book a 1:1 with Leah</a>. <button class="link" data-act="glossary">What do these words mean?</button></p>`;
const NUDGE = {
  practice: 'Try just the first step, then decide.',
  exhibit: 'Write only the first line. The second can wait.',
  study: 'Write one word, and let that count.',
  flip: 'Read the kinder truth out loud once, even if you do not believe it yet.',
  act: 'Add just one, then notice how that feels.',
};
const wKey = (k) => S.lesson + '|' + k;
const isWaiting = (k) => (S.waiting || []).some((w) => w.key === wKey(k));
const hardLabel = (k) => { const L = D.L[S.lesson]; if (k.startsWith('act:')) return (ACT[k.slice(4)] || {}).h || 'An activity'; return ({ practice: L.practice && L.practice.h, exhibit: L.exhibit && L.exhibit.name, study: 'A reflection prompt', flip: 'The old story card' })[k] || 'An activity'; };
const hardRow = (k) => { const open = (S.smaller || {})[wKey(k)]; const tip = NUDGE[k.startsWith('act:') ? 'act' : k] || 'Try the very first part only.'; return `<div class="hardrow"><p class="nudge"><b>If this feels hard,</b> you might be close to something important.</p>${open ? `<p class="smaller"><b>A smaller step:</b> ${esc(tip)}</p>` : ''}<button class="btn ghost sm" data-act="smaller:${k}" aria-expanded="${!!open}">Take a smaller step</button>${isWaiting(k) ? `<span class="wsaved">Saved for later ✓ <button class="link" data-act="unwait:${k}">undo</button></span>` : `<button class="link" data-act="wait:${k}">Not yet, save it for later</button>`}<button class="link" data-act="hard:${k}">This one is hard for me</button><button class="link" data-act="glossary">What do these words mean?</button></div>`; };
const GLINK = { founding: 'https://buy.stripe.com/eVqfZj9oD9M48SI7ES1RC08', standard: 'https://buy.stripe.com/cNibJ3eIX5vOed2gbo1RC09' };
function gatherPanel() {
  const left = gOpt.foundingLeft == null ? 5 : gOpt.foundingLeft, em = me && me.email ? '?prefilled_email=' + encodeURIComponent(me.email) : '';
  if (gOpt.member) return `<section class="panel gatherp noprint"><span class="lbl">The Weekly Gathering</span><h2>You're a member ✓</h2><p>${left > 0 ? `The gathering starts once all five founding places are taken. Only ${left} to go. Leah will email you the day, time and link as soon as it's set.` : 'Leah emails members the day, time and link. If you can’t find it, check your inbox for an email from hello@nuancedco.com.au.'}</p><div class="row"><a class="btn ghost" href="https://billing.stripe.com/p/login/4gM8wR1Wb7DWb0Q0cq1RC00" target="_blank" rel="noopener">Manage or cancel my membership</a></div><p class="muted" style="font-size:15px">Use the email you joined with. To get your 7-day refund, reply to any of Leah's emails.</p></section>`;
  return `<section class="panel gatherp noprint"><span class="lbl">The Weekly Gathering · optional</span><h2>${left > 0 ? `Become a founding member: ${left} of 5 places left` : 'Join the Weekly Gathering'}</h2><p>Leah runs a weekly online gathering for members who'd like to share stories with others walking the same path. Each week you talk through the course content together, and it's your chance to ask the questions that came up for you. It's a monthly membership, separate from the course.</p>${left > 0 ? `<p><b>The first five members get their first 3 months free.</b> After that it's $29 a month, and you can cancel any time before then without paying anything. You'll get a reminder a week before your first payment. The gathering starts once all five founding places are taken.</p>` : '<p>$29 a month, and you can cancel any time. Change your mind within 7 days of joining and Leah will refund your first month, no reason needed.</p>'}<div class="row"><a class="btn" href="${left > 0 ? GLINK.founding : GLINK.standard}${em}" target="_blank" rel="noopener">${left > 0 ? 'Claim a founding place' : 'Join for $29 a month'}</a><span class="muted" style="font-size:15px">Secure checkout by Stripe. Cancel any time yourself, in a couple of clicks.</span></div></section>`;
}
function waitingPanel() {
  const w = S.waiting || []; if (!w.length) return '';
  return `<section class="panel waiting noprint"><span class="lbl">The waiting room · ${w.length} waiting for you</span><p class="muted" style="font-size:15px">Things you saved for later. No rush. When you are ready, take a smaller step with one.</p><ul>${w.map((x, i) => `<li><span><b>${esc(x.label)}</b> <span class="muted">· Lesson ${esc(x.lesson)}</span></span><span><button class="link" data-act="lesson:${esc(x.lesson)}">Go there</button> · <button class="link" data-act="wdone:${i}">Done</button></span></li>`).join('')}</ul></section>`;
}
function returnPanel() {
  const w = S.waiting || [], today = new Date().toDateString();
  if (!w.length || S.retDate === today) return '';
  const old = w.filter((x) => Date.now() - (x.at || 0) > 36e5 * 20).sort((a, b) => (a.at || 0) - (b.at || 0))[0];
  if (!old) return '';
  return `<section class="checkin retpanel" aria-label="Something waiting"><div><b class="serif">Last time, "${esc(old.label)}" felt like a lot.</b><span class="muted">Would you like to take just a smaller step with it today?</span></div><div class="row"><button class="chip" data-act="lesson:${esc(old.lesson)}">Take me there</button><button class="chip" data-act="retno">Not today</button></div></section>`;
}
const TRQ = [
  ['What is one thing you did today that took effort, even if nobody saw it?', 'Today I...'],
  ['What is something about you that you can respect, even if you cannot love it yet?', 'I respect that I...'],
  ['What would someone who really gets you say they appreciate about you?', 'They would say I...'],
  ['What has your brain been quietly good at all along?', 'My brain is good at...'],
  ['What did younger you get right, without knowing it?', 'Younger me...'],
  ['Did you discover something you love about yourself?', 'I love that I...'],
];
function treasureAsk() {
  const i = ((S.tq || 0) + all().indexOf(S.lesson)) % TRQ.length; const [q, ph] = TRQ[i < 0 ? 0 : i];
  return `<section class="panel noprint"><span class="lbl">For your Treasury</span><label class="serif" for="tTr" style="font-size:21px">${esc(q)}</label><p class="muted" style="font-size:15px">Love can come later. For now, noticing or respecting something is plenty, and a blank is fine too.</p><div class="row"><input type="text" id="tTr" placeholder="${esc(ph)}" style="flex:1 1 220px"><button class="btn ghost" data-act="trsave">Add to my Treasury</button></div><div class="row"><button class="link" data-act="trnext">Another way in</button><button class="link" data-act="trhard">This one is hard for me</button></div></section>`;
}
function viewStudy() {
  const pr = D.P.flat();
  main.innerHTML = `<div class="title"><span class="kick">The Study · Only you can see this</span><h1>A desk by the window</h1><p class="intro">Write whenever something comes up, in any hall, on any day. No word counts, no deadlines.</p></div>
  <section class="panel"><span class="lbl">A prompt</span><p class="serif" style="font-size:24px">${esc(pr[S.pi % pr.length])}</p><label class="lbl" for="tStudy">Your entry</label><textarea id="tStudy" placeholder="Start anywhere. A sentence is enough."></textarea><div class="row"><button class="btn" data-act="studysave">Save to my Study</button><button class="link" data-act="nextp">Another prompt</button><span id="flash" class="resting" aria-live="polite"></span></div>${hardRow('study')}</section>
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
  main.innerHTML = `<div class="title"><span class="kick">Finale · Opening Night</span><h1>Your life, re-captioned</h1><div class="row"><button class="btn" data-act="lights">Raise the lights</button></div><p class="intro">Every exhibit you have hung, every treasure you have found. Write your artist statement, then open the doors, even if the only guest is you.</p></div>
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
  <section class="panel"><h2>Daily check-in</h2><p>The map can ask "How are you arriving today?" when you visit. It's always optional.</p><div class="row"><button class="btn ghost" data-act="nocheckin">${S.noCheckin ? 'Turn the check-in back on' : 'Stop asking me each visit'}</button></div></section>
  <section class="panel"><h2>Comfort</h2><p>Use the A- and A+ buttons at the top to change the text size. Sound is always off until you turn it on. If your device is set to reduce motion, the archive moves less.</p></section>
  <section class="panel"><h2>Your words are private</h2><p>Your exhibits, Study and Treasury are saved to your account, stored in Australia, and only you can see them. Nobody else at Nuanced Co. reads them. <a href="/privacy">Privacy policy</a></p><div class="row"><button class="btn ghost" data-act="download">Download a copy of everything</button><button class="btn danger" data-act="wipe">Clear my whole archive</button><span id="flash" class="resting" aria-live="polite"></span></div></section>`;
  if (installEvt) $('installBtn').style.display = 'inline-block';
}

function render(focus) {
  document.documentElement.style.setProperty('--fs', S.fs);
  setRoom();
  side();
  ({ gathering: viewGathering, arrive: viewArrive, map: viewMap, welcome: viewWelcome, hall: viewHall, lesson: viewLesson, study: viewStudy, treasury: viewTreasury, glossary: viewGlossary, weekly: viewWeekly, opening: viewOpening, meet: viewMeet, settings: viewSettings })[S.view]();
  if (S.view === 'lesson') { glossLink($('prose')); glossLink(document.querySelector('.keycard')); }
  if (focus) { main.focus({ preventScroll: true }); try { window.scrollTo(0, 0); } catch (e) {} }
}
function change(focus) { render(focus); queueSave(); }
const flash = (m) => { const s = $('flash'); if (s) s.textContent = m; };
const where = () => S.view === 'lesson' ? D.H[S.hall].name : ({ study: 'The Study', treasury: 'The Treasury', opening: 'Opening Night' }[S.view] || 'The archive');
const archiveText = () => ['The Archive of You', '', S.statement, '', 'THE TREASURY', ...S.treasures.map((t) => '- ' + t.text), '', 'THE EXHIBITS', ...all().filter((id) => S.done[id] && S.ex[id]).map((id) => `${D.L[id].exhibit.name}\nThen: ${S.ex[id].then}\nNow: ${S.ex[id].now}\n`), '', 'MY TOOLS AND MAPS', actText(), '', 'THE STUDY', ...S.entries.map((e) => `${e.when} (${e.where})\n${e.text}\n`)].join('\n');

/* ---------- sound: recorded ambience loops, off by default ---------- */
let ac = null, src = null, gain = null, mode = 0;
const SOUNDS = [null, 'rain', 'fire', 'library'];
const MODES = ['Sound: off', 'Sound: rain on the window', 'Sound: fire in the hearth', 'Sound: quiet library'];
const bufs = {};
function stopSound() {
  if (gain && ac) { try { gain.gain.setTargetAtTime(0, ac.currentTime, 0.25); } catch (e) {} }
  const s0 = src; src = null; setTimeout(() => { try { s0 && s0.stop(); } catch (e) {} }, 900);
}
async function startSound() {
  const name = SOUNDS[mode]; if (!name) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') await ac.resume();
    if (!bufs[name]) { const r = await fetch(`/grief-course/archive/sounds/${name}.mp3`); bufs[name] = await ac.decodeAudioData(await r.arrayBuffer()); }
    if (SOUNDS[mode] !== name) return;
    const b = bufs[name];
    src = ac.createBufferSource(); src.buffer = b; src.loop = true; src.loopStart = 0.06; src.loopEnd = b.duration - 0.06;
    gain = ac.createGain(); gain.gain.value = 0; src.connect(gain).connect(ac.destination);
    src.start(0, 0.06); gain.gain.setTargetAtTime(name === 'fire' ? 0.95 : 0.7, ac.currentTime, 0.8);
  } catch (e) { mode = 0; $('sound').textContent = MODES[0]; }
}
$('sound').onclick = () => { stopSound(); mode = (mode + 1) % SOUNDS.length; $('sound').textContent = MODES[mode]; if (mode) startSound(); };

/* ---------- read aloud ---------- */
const QUALITY = /natural|premium|enhanced|neural|siri|google|online/i;
function voiceList() {
  const all = (window.speechSynthesis ? speechSynthesis.getVoices() : []).filter((x) => /^en/i.test(x.lang));
  const score = (x) => (QUALITY.test(x.name) ? 4 : 0) + (/en-AU/i.test(x.lang) ? 3 : /en-GB|en-NZ|en-IE/i.test(x.lang) ? 2 : 1) - (/compact|novelty|whisper|bells|bubbles|cellos|zarvox|trinoids|bad news|good news|jester|organ|superstar|wobble|albert|boing/i.test(x.name) ? 10 : 0);
  return all.sort((a, b) => score(b) - score(a)).filter((x) => score(x) > 0);
}
function pickVoice() { const vs = voiceList(); return vs.find((x) => x.name === S.voice) || vs[0]; }
function speak() {
  const synth = window.speechSynthesis; synth.cancel();
  const parts = [...document.querySelectorAll('#prose p, #prose h3')].map((p) => p.textContent.trim()).filter(Boolean);
  // Speak paragraph by paragraph: smoother, and avoids long-text cut-offs in some browsers.
  parts.forEach((t) => { const u = new SpeechSynthesisUtterance(t); const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } u.rate = S.rate || 1.1; u.pitch = 1; synth.speak(u); });
}
function voiceControls() {
  const vs = voiceList();
  const rates = [[0.9, 'Slower'], [1.1, 'Normal'], [1.3, 'Faster'], [1.6, 'Fastest']];
  return `<label class="sr" for="voiceSel">Voice</label><select id="voiceSel" class="vsel" aria-label="Choose a voice">${vs.length ? vs.map((v) => `<option value="${esc(v.name)}" ${pickVoice() && pickVoice().name === v.name ? 'selected' : ''}>${esc(v.name.replace(/\s*\(.*\)$/, ''))} · ${esc(v.lang)}</option>`).join('') : '<option>Default voice</option>'}</select>
  <div class="seg" role="group" aria-label="Reading speed">${rates.map(([r, l]) => `<button aria-pressed="${(S.rate || 1.1) === r}" data-act="rate:${r}">${l}</button>`).join('')}</div>`;
}
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => { const el = $('voiceSel'); if (el && S && S.view === 'lesson') { const w = document.createElement('div'); w.innerHTML = voiceControls(); el.replaceWith(w.querySelector('select')); } };
document.addEventListener('change', (e) => { if (e.target.id === 'voiceSel' && S) { S.voice = e.target.value; queueSave(); if (speechSynthesis.speaking) speak(); } });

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
  if (S.view === 'lesson' && ACT[S.lesson] && actClick(a)) return;
  if (a === 'glossary') { const d = $('glDlg'); if (d && d.open) d.close(); }
  if (a === 'cclose') { closeCeremony(); return; }
  if (a === 'cmap') { closeCeremony('map'); return; }
  if (a === 'lights') { raiseLights(); return; }
  if (a.startsWith('rate:')) { S.rate = +a.slice(5); queueSave(); document.querySelectorAll('[data-act^="rate:"]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); if (speechSynthesis.speaking) speak(); return; }
  if (a.startsWith('mood:')) { S.mood = { date: new Date().toDateString(), v: a.slice(5) }; if (S.view !== 'arrive') S.view = 'arrive'; change(true); return; }
  if (a === 'skipin') { S.mood = { date: new Date().toDateString(), v: 'skip' }; change(); return; }
  if (a === 'nocheckin') { S.noCheckin = !S.noCheckin; change(); return; }
  if (a === 'arrive') { S.view = 'arrive'; change(true); return; }
  if (a === 'helpme') { $('dlg').showModal(); return; }
  if (a === 'flip') { const f = b.getAttribute('aria-pressed') === 'true'; b.setAttribute('aria-pressed', String(!f)); return; }
  if (a.startsWith('ptimer:')) { let left = +a.slice(7) * 60; clearInterval(window.__pt); const tk = () => { const el = $('ptime'); if (!el) { clearInterval(window.__pt); return; } el.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Done. Gently back.'; if (left-- <= 0) clearInterval(window.__pt); }; tk(); window.__pt = setInterval(tk, 1000); return; }
  if (a.startsWith('tour:')) { tour(+a.slice(5)); return; }
  if (a === 'welcomed') { const kc = $('kConsent'); if (kc) S.keeperOk = kc.checked; S.welcomed = true; S.view = 'map'; change(true); if (!S.toured) setTimeout(() => tour(0), 500); return; }
  if (a.startsWith('hall:')) { S.view = 'hall'; S.hall = +a.slice(5); change(true); }
  else if (a.startsWith('lesson:')) { if ($('kConsent')) S.keeperOk = $('kConsent').checked; S.welcomed = true; S.lesson = a.slice(7); S.hall = hallOf(S.lesson); S.view = 'lesson'; S.last = S.lesson; S.pi = 0; try { speechSynthesis.cancel(); } catch (e) {} change(true); }
  else if (['map', 'welcome', 'study', 'treasury', 'opening', 'meet', 'settings', 'glossary', 'weekly'].includes(a)) { S.view = a; change(true); }
  else if (a === 'hang') { const L = D.L[S.lesson]; S.ex[S.lesson] = { then: $('tThen').value.trim() || L.exhibit.then, now: $('tNow').value.trim() || L.exhibit.now }; S.done[S.lesson] = true; S.waiting = (S.waiting || []).filter((w) => w.key !== wKey('exhibit')); justHung = S.lesson; change(); ceremonyHang(S.lesson); }
  else if (a === 'unhang') { S.done[S.lesson] = false; change(); }
  else if (a === 'rest') { S.ex[S.lesson] = Object.assign({}, S.ex[S.lesson], { rest: true, then: $('tThen').value, now: $('tNow').value }); S.waiting = S.waiting || []; if (!isWaiting('exhibit')) S.waiting.push({ key: wKey('exhibit'), lesson: S.lesson, label: hardLabel('exhibit'), at: Date.now() }); change(); }
  else if (a === 'nextp') { S.pi++; render(); }
  else if (a.startsWith('hard:')) { const k = a.slice(5); const ac = k.startsWith('act:') && ACT[k.slice(4)]; keeperOpen(ac ? `The "${String(ac.h).replace(/<[^>]*>/g, '')}" activity is hard for me.` : HARD[k] || 'This part is hard for me.'); }
  else if (a.startsWith('gl:')) glossCard(a.slice(3));
  else if (a === 'glclose') { const d = $('glDlg'); if (d) d.close(); }
  else if (a.startsWith('glk:')) { const d = $('glDlg'); if (d && d.open) d.close(); keeperOpen(`Can you help me understand what "${a.slice(4)}" means for me?`); }
  else if (a === 'carryg') keeperOpen('I would like to bring something to the weekly gathering.');
  else if (a.startsWith('ready:')) { S.ready = S.ready || {}; S.ready[S.lesson] = a.slice(6); change(); }
  else if (a.startsWith('smaller:')) { S.smaller = S.smaller || {}; const kk = wKey(a.slice(8)); S.smaller[kk] = !S.smaller[kk]; change(); }
  else if (a.startsWith('wait:')) { const k = a.slice(5); S.waiting = S.waiting || []; if (!isWaiting(k)) S.waiting.push({ key: wKey(k), lesson: S.lesson, label: hardLabel(k), at: Date.now() }); change(); flash('Saved for later. It will wait for you in the waiting room on the map.'); }
  else if (a.startsWith('unwait:')) { const kk = wKey(a.slice(7)); S.waiting = (S.waiting || []).filter((w) => w.key !== kk); change(); }
  else if (a.startsWith('wdone:')) { S.waiting.splice(+a.slice(6), 1); change(); }
  else if (a === 'retno') { S.retDate = new Date().toDateString(); change(); }
  else if (a.startsWith('leave:')) { S.leave = S.leave || {}; const v = a.slice(6); S.leave[S.lesson] = S.leave[S.lesson] === v ? undefined : v; change(); }
  else if (a === 'gnext') { S.gi = (S.gi || 0) + 1; change(); }
  else if (a === 'wqsend') { const t = ($('wqText').value || '').trim(); if (!t) return; b.disabled = true; try { await api('/api/gathering', { method: 'POST', body: JSON.stringify({ text: t, anonymous: $('wqAnon').checked, name: firstName() }) }); $('wqText').value = ''; flash('Sent. Leah will see it before the next gathering.'); } catch (e) { flash('That did not send. Please try again in a moment.'); } b.disabled = false; }
  else if (a === 'trnext') { S.tq = (S.tq || 0) + 1; render(); }
  else if (a === 'trhard') keeperOpen('I find it really hard to name anything I like or love about myself.');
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
  else if (a === 'signout') { K = []; const kp = $('keeper'); if (kp) kp.hidden = true; await flush(); await logout().catch(() => {}); me = null; S = null; leave(); showForm('fLogin', 'Welcome back'); }
  else if (a === 'wipe') { $('confirmDlg').showModal(); }
});
$('confirmNo').onclick = () => $('confirmDlg').close();
$('confirmYes').onclick = async () => {
  $('confirmDlg').close();
  try { await api('/api/archive', { method: 'DELETE' }); } catch (e) {}
  const keep = { fs: S.fs, welcomed: true, toured: true }; S = Object.assign(fresh(), keep);
  try { localStorage.removeItem(localKey()); } catch (e) {}
  S.view = 'settings'; render(true); queueSave(); flash('Your archive has been cleared.');
};
$('smaller').onclick = () => { if (!S) return; S.fs = Math.max(0.9, +(S.fs - 0.1).toFixed(1)); change(); };
$('bigger').onclick = () => { if (!S) return; S.fs = Math.min(1.4, +(S.fs + 0.1).toFixed(1)); change(); };
$('help').onclick = () => $('dlg').showModal();
$('dlgClose').onclick = () => $('dlg').close();
document.addEventListener('input', (ev) => { if (ev.target.id === 'tStmt' && S) { S.statement = ev.target.value; queueSave(); } });

/* ================= Version 2: welcome, map, tour, rooms, activities ================= */
const HX = [
  { c: '#4A5440', time: 'About 30 minutes', feel: 'Practical and steadying. Nothing heavy yet.', care: 'Set up your kit before you go deeper. You will be glad of it later.' },
  { c: '#6B4570', time: 'About 45 minutes', feel: 'Relief, doubt and tiredness, often all at once.', care: 'If the doubt gets loud, that is common. It does not mean your diagnosis is wrong.' },
  { c: '#C07A8A', time: 'About 45 minutes', feel: 'Often the heaviest hall. Sadness is expected here.', care: 'Name one loss, not all of them. Take breaks and keep your Curator’s Kit close.' },
  { c: '#9668A4', time: 'About 45 minutes', feel: 'Anger and frustration, and sometimes relief at finally being angry.', care: 'This hall is for reflection, not confrontation. Move your body when you finish.' },
  { c: '#C4963E', time: 'About an hour, across four lessons', feel: 'Curious, tender and sometimes surprising. Often lighter than the halls before it.', care: 'Unmask slowly and somewhere safe. You choose what to keep.' },
  { c: '#7A8C6E', time: 'About 45 minutes', feel: 'Hopeful, with waves of the old feelings. Both are normal.', care: 'Make your tide chart before you need it.' }
];
const ART = [
  // Entrance: arched door with lanterns
  (c) => `<path d="M240 150V70a60 60 0 0 1 120 0v80Z" fill="#2A1F1A"/><path d="M252 150V74a48 48 0 0 1 96 0v76Z" fill="#C4963E" opacity=".85"/><path d="M300 26v124" stroke="#2A1F1A" stroke-width="3"/><circle cx="292" cy="110" r="3" fill="#2A1F1A"/><circle cx="308" cy="110" r="3" fill="#2A1F1A"/><g fill="#C4963E"><rect x="196" y="72" width="16" height="24" rx="3"/><rect x="388" y="72" width="16" height="24" rx="3"/></g><g fill="#F6F1E9" opacity=".8"><ellipse cx="204" cy="84" rx="16" ry="16" opacity=".25"/><ellipse cx="396" cy="84" rx="16" ry="16" opacity=".25"/></g><path d="M150 150c20-40 40-60 70-70M450 150c-20-40-40-60-70-70" stroke="#4A5440" stroke-width="3" fill="none"/>`,
  // Arrival: envelope with two tags
  (c) => `<rect x="215" y="40" width="170" height="100" rx="6" fill="#F6F1E9" stroke="#4A3830" stroke-width="2"/><path d="M215 46l85 56 85-56" stroke="#4A3830" stroke-width="2" fill="none"/><circle cx="300" cy="100" r="13" fill="#6B4570"/><path d="M385 70c30 0 40 10 60 4M385 90c30 6 40 20 64 22" stroke="#4A3830" stroke-width="1.5" fill="none"/><g font-family="Atkinson Hyperlegible" font-size="13" font-weight="700"><rect x="440" y="58" width="70" height="28" rx="4" fill="#F6F1E9" stroke="#6B4570"/><text x="475" y="77" text-anchor="middle" fill="#6B4570">relief</text><rect x="446" y="100" width="70" height="28" rx="4" fill="#F6F1E9" stroke="#C07A8A"/><text x="481" y="119" text-anchor="middle" fill="#C07A8A">grief</text></g>`,
  // Lost and Found: shelves with tagged boxes
  (c) => `<g fill="#4A3830"><rect x="150" y="60" width="300" height="6"/><rect x="150" y="128" width="300" height="6"/></g>${[170, 230, 300, 370].map((x, i) => `<rect x="${x}" y="${30 + (i % 2) * 6}" width="${44 - (i % 2) * 8}" height="${30 - (i % 2) * 6}" fill="#EDE6D8" stroke="#4A3830" stroke-width="1.5"/><rect x="${x + 10}" y="${96 - (i % 2) * 8}" width="${50 - i * 4}" height="${32 + (i % 2) * 8}" fill="#F6F1E9" stroke="#4A3830" stroke-width="1.5"/>`).join('')}<g stroke="#C07A8A" stroke-width="1.5"><path d="M214 42l20 22M276 108l18 18"/></g><g fill="#C07A8A"><rect x="228" y="60" width="26" height="16" rx="3" transform="rotate(20 241 68)"/><rect x="288" y="122" width="26" height="16" rx="3" transform="rotate(14 301 130)"/></g>`,
  // Things They Said: report card and scrolls
  (c) => `<g transform="rotate(-6 260 80)"><rect x="200" y="28" width="120" height="110" fill="#F6F1E9" stroke="#4A3830" stroke-width="1.5"/><g stroke="#9668A4" stroke-width="2"><path d="M214 52h92M214 70h80M214 88h92M214 106h60"/></g><text x="214" y="46" font-family="Cormorant Garamond" font-size="14" font-weight="700" fill="#2A1F1A">REPORT</text></g><g transform="rotate(8 380 80)"><rect x="340" y="36" width="100" height="84" rx="8" fill="#EDE6D8" stroke="#4A3830" stroke-width="1.5"/><path d="M362 120l-10 18 24-18" fill="#EDE6D8" stroke="#4A3830" stroke-width="1.5"/><text x="390" y="84" text-anchor="middle" font-family="Cormorant Garamond" font-size="30" font-weight="700" fill="#9668A4">"..."</text></g>`,
  // Portrait Gallery: three gilt frames
  (c) => `${[[170, 34, 70, 90], [262, 20, 80, 110], [364, 40, 66, 80]].map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#F6F1E9" stroke="#C4963E" stroke-width="8"/><rect x="${x + 4}" y="${y + 4}" width="${w - 8}" height="${h - 8}" fill="none" stroke="#4A3830" stroke-width="1"/>`).join('')}<circle cx="302" cy="64" r="16" fill="#C07A8A" opacity=".55"/><path d="M276 118c6-24 46-24 52 0" fill="#6B4570" opacity=".55"/><path d="M188 104c10-20 30-30 36-10" stroke="#7A8C6E" stroke-width="3" fill="none"/>`,
  // New Wing: glass windows, plants, sunrise
  (c) => `<circle cx="300" cy="150" r="70" fill="#C4963E" opacity=".35"/>${[200, 270, 340].map((x) => `<path d="M${x} 150V60a30 30 0 0 1 60 0v90Z" fill="#F6F1E9" fill-opacity=".55" stroke="#4A3830" stroke-width="2"/><path d="M${x + 30} 32V150M${x} 96h60" stroke="#4A3830" stroke-width="1.5"/>`).join('')}<g fill="#7A8C6E"><path d="M170 150c-6-30 4-50 20-60-4 24-6 40-6 60Z"/><path d="M430 150c6-30-4-50-20-60 4 24 6 40 6 60Z"/><path d="M160 150c-20-20-24-34-20-48 12 12 20 28 24 48Z"/></g>`
];
const hallArt = (i, h = 120) => `<svg class="hallart" aria-hidden="true" viewBox="0 0 600 150" preserveAspectRatio="xMidYMid meet" style="height:${h}px;background:color-mix(in srgb,${HX[i].c} 16%,transparent)">${ART[i](HX[i].c)}</svg>`;

const nextLesson = () => all().find((id) => !S.done[id]);

/* ---------- the castle map ---------- */
const ROOMS = [
  { act: 'hall:0', x: 365, y: 520, w: 170, h: 78, hall: 0 },
  { act: 'hall:1', x: 120, y: 430, w: 170, h: 78, hall: 1 },
  { act: 'hall:2', x: 50, y: 255, w: 170, h: 78, hall: 2 },
  { act: 'hall:3', x: 195, y: 95, w: 170, h: 78, hall: 3 },
  { act: 'hall:4', x: 535, y: 95, w: 170, h: 78, hall: 4 },
  { act: 'hall:5', x: 680, y: 255, w: 170, h: 78, hall: 5 },
  { act: 'opening', x: 610, y: 430, w: 170, h: 78, name: 'Opening Night', kick: 'Finale', c: '#2A1F1A' }
];
function viewMap() {
  const nx = nextLesson(), nh = nx ? hallOf(nx) : -1, here = S.last ? hallOf(S.last) : -1;
  const centre = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  let path = '';
  for (let i = 0; i < ROOMS.length - 1; i++) {
    const [x1, y1] = centre(ROOMS[i]), [x2, y2] = centre(ROOMS[i + 1]);
    const walked = ROOMS[i].hall !== undefined && hallDone(D.H[ROOMS[i].hall]) === D.H[ROOMS[i].hall].ids.length;
    path += `<path d="M${x1} ${y1}Q450 330 ${x2} ${y2}" stroke="#C4963E" stroke-width="${walked ? 4 : 2.5}" stroke-dasharray="${walked ? '0' : '6 8'}" fill="none" opacity="${walked ? 0.9 : 0.6}"/>`;
  }
  const room = (r) => {
    const hl = r.hall !== undefined ? D.H[r.hall] : null;
    const name = hl ? hl.name : r.name, kick = hl ? hl.kicker : r.kick, c = hl ? HX[r.hall].c : r.c;
    const n = hl ? hl.ids.length : 0, d = hl ? hallDone(hl) : 0;
    const isNext = hl ? r.hall === nh : nh === -1;
    const cand = hl ? hl.ids.map((id, k) => { const cx = r.x + r.w / 2 - (n - 1) * 9 + k * 18, cy = r.y + r.h - 16; return S.done[id] ? `<circle cx="${cx}" cy="${cy}" r="6" fill="#C4963E"/><circle cx="${cx}" cy="${cy}" r="10" fill="#C4963E" opacity=".25"/>` : `<circle cx="${cx}" cy="${cy}" r="5" fill="none" stroke="#4A3830" stroke-width="1.5"/>`; }).join('') : `<text x="${r.x + r.w / 2}" y="${r.y + r.h - 12}" text-anchor="middle" font-size="12" fill="#4A3830">${doneAll()} of ${all().length} exhibits</text>`;
    const label = `${kick}: ${name}. ${hl ? `${d} of ${n} exhibits hung.` : ''}${isNext ? ' Suggested next.' : ''}${hl && r.hall === here ? ' You are here.' : ''}`;
    return `<g class="room${isNext ? ' next' : ''}" role="button" tabindex="0" data-act="${r.act}" aria-label="${esc(label)}">
      ${isNext ? `<rect class="halo" x="${r.x - 8}" y="${r.y - 8}" width="${r.w + 16}" height="${r.h + 16}" rx="22" fill="none" stroke="#C4963E" stroke-width="3"/>` : ''}
      ${hl && d === n ? `<rect class="litglow" x="${r.x - 14}" y="${r.y - 14}" width="${r.w + 28}" height="${r.h + 28}" rx="28" fill="#E8C27A" opacity=".45"/>` : ''}
      <rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="16" fill="${hl && d === n ? '#FFF3D6' : '#F6F1E9'}" stroke="${c}" stroke-width="3"/>
      <rect x="${r.x}" y="${r.y}" width="${r.w}" height="22" rx="16" fill="${c}"/><rect x="${r.x}" y="${r.y + 12}" width="${r.w}" height="10" fill="${c}"/>
      <text x="${r.x + r.w / 2}" y="${r.y + 16}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#F6F1E9">${esc(kick.toUpperCase())}</text>
      <text x="${r.x + r.w / 2}" y="${r.y + 43}" text-anchor="middle" font-family="Cormorant Garamond" font-size="${name.length > 20 ? 16.5 : 19}" font-weight="700" fill="#2A1F1A">${esc(name.replace(/^The /, ''))}</text>
      ${cand}
      ${hl && r.hall === here ? `<g transform="translate(${r.x + r.w - 6} ${r.y - 6})"><path d="M0 0c-10 0-16 8-16 16 0 12 16 26 16 26s16-14 16-26C16 8 10 0 0 0Z" fill="#C07A8A" stroke="#2A1F1A" stroke-width="1.5"/><circle cx="0" cy="15" r="5" fill="#F6F1E9"/></g>` : ''}
    </g>`;
  };
  const leaf = 'M0 0c6-10 18-10 22 0-4 10-16 12-22 0Z';
  const leaves = Array.from({ length: 26 }, (_, i) => { const a = i / 26 * Math.PI * 2, rr = 96 + (i % 3) * 14; return `<path d="${leaf}" fill="${i % 2 ? '#7A8C6E' : '#4A5440'}" transform="translate(${(450 + Math.cos(a) * rr * 1.5).toFixed(0)} ${(330 + Math.sin(a) * rr).toFixed(0)}) rotate(${(i * 53) % 360})"/>`; }).join('');
  const today = new Date().toDateString(), askIn = !S.noCheckin && !(S.mood && S.mood.date === today);
  main.innerHTML = `${askIn ? `<section class="checkin" aria-label="Check in"><div><b class="serif">How are you arriving today?</b><span class="muted">Optional. It helps the archive meet you where you are.</span></div><div class="row">${Object.entries(MOODS).map(([k, v]) => `<button class="chip" data-act="mood:${k}"><span aria-hidden="true">${v.e}</span> ${v.h}</button>`).join('')}</div><button class="kx2" data-act="skipin" aria-label="Skip the check-in for today">×</button></section>` : ''}${askIn ? '' : returnPanel()}<div class="title"><span class="kick">Your map</span><h1>The castle</h1><p class="intro">Walk the halls in order, around the courtyard. Each room shows a candle for every exhibit. ${nx ? `The glowing room is a good place to go next.` : 'Every exhibit is hung. Opening Night is ready for you.'}</p></div>
  ${waitingPanel()}
  <section class="panel mapwrap" id="map">
  <svg class="castle" viewBox="0 0 900 620" role="group" aria-label="Map of the castle. Choose a room to enter it.">
    <defs><pattern id="flag" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="#EDE6D8"/><path d="M0 0H40M0 20H40M20 0V20M0 20V40M40 20V40" stroke="#D9CFBF" stroke-width="1.5"/></pattern></defs>
    <rect x="20" y="20" width="860" height="580" rx="28" fill="url(#flag)" stroke="#4A3830" stroke-width="3"/>
    <ellipse cx="450" cy="330" rx="200" ry="120" fill="#7A8C6E" opacity=".28"/><ellipse cx="450" cy="330" rx="150" ry="84" fill="#7A8C6E" opacity=".25"/>
    ${leaves}
    <circle cx="450" cy="330" r="26" fill="#9DB0C2" stroke="#4A3830" stroke-width="2"/><circle cx="450" cy="330" r="10" fill="#F6F1E9" opacity=".7"/>
    <text x="450" y="390" text-anchor="middle" font-family="Cormorant Garamond" font-size="17" font-style="normal" font-weight="600" fill="#2A1F1A">The courtyard garden</text>
    ${path}
    <g class="room" role="button" tabindex="0" data-act="study" aria-label="The Study: your private journal. ${S.entries.length} entries.">
      <circle cx="80" cy="80" r="52" fill="#F6F1E9" stroke="#6B4570" stroke-width="3"/><path d="M48 70h64v26H48Z" fill="#6B4570" opacity=".15"/><text x="80" y="76" text-anchor="middle" font-size="11" font-weight="700" fill="#6B4570">TOWER</text><text x="80" y="96" text-anchor="middle" font-family="Cormorant Garamond" font-size="18" font-weight="700" fill="#2A1F1A">The Study</text><text x="80" y="114" text-anchor="middle" font-size="11.5" fill="#4A3830">${S.entries.length} entries</text></g>
    <g class="room" role="button" tabindex="0" data-act="treasury" aria-label="The Treasury: things you are discovering that you love about yourself. ${S.treasures.length} treasures.">
      <circle cx="820" cy="80" r="52" fill="#F6F1E9" stroke="#C4963E" stroke-width="3"/><circle cx="820" cy="80" r="${30 + Math.min(S.treasures.length, 10) * 2}" fill="#C4963E" opacity=".22"/><text x="820" y="76" text-anchor="middle" font-size="11" font-weight="700" fill="#8A6420">VAULT</text><text x="820" y="96" text-anchor="middle" font-family="Cormorant Garamond" font-size="18" font-weight="700" fill="#2A1F1A">Treasury</text><text x="820" y="114" text-anchor="middle" font-size="11.5" fill="#4A3830">${S.treasures.length} treasures</text></g>
    ${ROOMS.map(room).join('')}
    <g transform="translate(70 560)" font-size="12" fill="#4A3830"><circle cx="0" cy="0" r="6" fill="#C4963E"/><text x="12" y="4">exhibit hung</text><circle cx="110" cy="0" r="5" fill="none" stroke="#4A3830" stroke-width="1.5"/><text x="122" y="4">waiting</text></g>
  </svg>
  <div class="row">${nx ? `<button class="btn" data-act="lesson:${nx}">${S.last ? 'Continue' : 'Begin'}: ${esc(D.L[nx].title)}</button>` : '<button class="btn" data-act="opening">Go to Opening Night</button>'}<button class="btn ghost" data-act="welcome">Read the welcome letter</button><button class="btn ghost" data-act="tour:0">Show me around</button></div>
  </section>
  <div class="grid3">${D.H.map((hl, i) => `<button class="hallcard" data-act="hall:${i}" style="--hc:${HX[i].c}">${hallArt(i, 70)}<span class="kick">${esc(hl.kicker)}</span><b class="serif">${esc(hl.name)}</b><span class="muted">${esc(HX[i].time)} · ${hallDone(hl)} of ${hl.ids.length} hung</span></button>`).join('')}</div>
  ${gatherPanel()}`;
}

/* ---------- the welcome letter ---------- */
const MOODS = {
  steady: { e: '\u2600\uFE0F', h: 'Steady', r: 'Lovely. A good day to continue where you left off, or to try the next exhibit.' },
  tender: { e: '\uD83C\uDF31', h: 'Tender', r: 'Take it easy today. One lesson is plenty, and the Treasury is a soft place to land.' },
  tired: { e: '\uD83C\uDF19', h: 'Tired', r: 'Rest counts. You could read without writing, or just add one line to your Study and close the door.' },
  heavy: { e: '\uD83C\uDF27\uFE0F', h: 'Heavy', r: 'Thank you for telling the truth. Today might be a day for your Curator\u2019s Kit, not new halls. If you need someone now, support lines are one tap away.' }
};
function viewArrive() {
  const m = S.mood && S.mood.date === new Date().toDateString() && MOODS[S.mood.v] ? S.mood.v : null, M = m && MOODS[m], nx = nextLesson();
  main.innerHTML = `<section class="arrive"><span class="kick">The lantern by the door</span><h1>How are you arriving today?</h1><p class="intro">Pick whatever is closest. The archive will work around it.</p>
  <div class="moods">${Object.entries(MOODS).map(([k, v]) => `<button class="mood" aria-pressed="${m === k}" data-act="mood:${k}"><span aria-hidden="true">${v.e}</span><b>${v.h}</b></button>`).join('')}</div>
  ${M ? `<div class="moodr"><p class="serif" style="font-size:22px">${esc(M.r)}</p><div class="row">${m === 'heavy' ? `<button class="btn" data-act="lesson:0.2">Open my Curator\u2019s Kit</button><button class="btn ghost" data-act="helpme">Need support now?</button>` : m === 'tired' ? `<button class="btn" data-act="study">A line in my Study</button><button class="btn ghost" data-act="treasury">Visit the Treasury</button>` : m === 'tender' ? `<button class="btn" data-act="treasury">Visit the Treasury</button>${nx ? `<button class="btn ghost" data-act="lesson:${nx}">One gentle lesson</button>` : ''}` : `${nx ? `<button class="btn" data-act="lesson:${nx}">${S.last ? 'Continue' : 'Begin'}: ${esc(D.L[nx].title)}</button>` : '<button class="btn" data-act="opening">Opening Night</button>'}`}<button class="btn ghost" data-act="map">Go to the map</button><button class="btn keeperbtn" data-act="kopen">Talk with the Keeper</button></div></div>` : `<div class="row"><button class="btn ghost" data-act="map">Skip for today</button><button class="btn keeperbtn" data-act="kopen">Talk with the Keeper</button></div>`}</section>`;
}
function viewWeekly() {
  main.innerHTML = `<div class="title"><span class="kick">Beyond the castle</span><h1>The Weekly Gathering</h1><p class="intro">A weekly online gathering with Leah and other members walking the same path.</p></div>
  <section class="panel"><span class="lbl">What happens there</span><p>Each week you talk through parts of the course together: what came up in the halls, what landed, and what was hard. It's the place to ask the questions you've been carrying from the lessons, hear how others are finding it, and feel less alone with it.</p><p>You can come with your camera on or off, talk or simply listen. Nobody is put on the spot.</p></section>
  ${gatherPanel()}
  <section class="panel noprint"><span class="lbl">Send Leah a question</span><h2>Ask it here, read out anonymously if you like</h2><p>Have a question from the course but would rather not ask it out loud? Send it here. Leah can read it out at the gathering without your name, and answer it for everyone. You don't need to be a member to send one.</p><label class="lbl" for="wqText">Your question</label><textarea id="wqText" placeholder="Something from the course I keep wondering about is..."></textarea><label class="row" style="gap:8px;align-items:center;font-size:16px"><input type="checkbox" id="wqAnon" checked style="width:22px;height:22px;accent-color:#6B4570"> Keep my name off it (read out anonymously)</label><div class="row"><button class="btn" data-act="wqsend">Send to Leah</button><span id="flash" class="resting" aria-live="polite"></span></div><p class="muted" style="font-size:14px">Questions go to Leah's private desk. This isn't monitored for urgent support. If you need someone now, use the support button in the menu.</p></section>`;
}
function viewWelcome() {
  const first = me && me.user_metadata && me.user_metadata.full_name ? me.user_metadata.full_name.split(' ')[0] : '';
  main.innerHTML = `<article class="letter">
  <div class="seal" aria-hidden="true"><svg viewBox="0 0 80 80" width="80" height="80"><path d="M40 4c8 6 14 2 20 8s2 12 8 20-2 14 4 20-6 10-8 18-12 4-20 8-14-2-20-8-14-4-18-12 4-12-2-20 2-14 8-20 14-2 20-8 4-14 8-6Z" fill="#6B4570"/><circle cx="40" cy="40" r="22" fill="none" stroke="#F6F1E9" stroke-width="2" opacity=".6"/><text x="40" y="47" text-anchor="middle" font-family="Cormorant Garamond" font-size="22" font-weight="700" fill="#F6F1E9">AY</text></svg></div>
  <span class="kick">A letter waiting inside the door</span>
  <h1>Welcome to your archive${first ? ', ' + esc(first) : ''}</h1>
  <p class="big">This castle holds one story, and it’s yours.</p>
  <p>Over six halls you will look at what a late diagnosis changed, name what was lost and what you kept, and re-caption the things that were said about you with what you know now. By the end, the walls hold an exhibition of your life, in your words.</p>
  <p>This course will stretch you, and it’s built so it doesn’t overwhelm you. When something feels hard, you’ll be offered a smaller step rather than a way out, and anything you’re not ready for will wait safely until you are.</p>
  <h2>How the archive works</h2>
  <div class="how">
    <div><b>The halls</b><p>Six halls, walked in order around the courtyard. Each has three or four short lessons of about 15 minutes.</p></div>
    <div><b>Exhibits</b><p>Every lesson ends with an exhibit: a few lines you write and hang on the wall. A candle lights for each one.</p></div>
    <div><b>The Study</b><p>Your private journal, open any time, from any hall. A sentence is enough.</p></div>
    <div><b>The Treasury</b><p>For the things you are discovering that you love about yourself. The chest glows brighter as it fills.</p></div>
    <div><b>Opening Night</b><p>The finale. Everything you made, gathered into one exhibition with your own artist statement.</p></div>
    <div><b>Your cutting</b><p>A cutting in a glass bottle grows roots as you go. Slow growth still counts.</p></div>
  </div>
  <h2>A few promises</h2>
  <ul class="promises">
    <li>There are no deadlines and no streaks, and you can always save something for later.</li>
    <li>Leah runs an optional Weekly Gathering, a monthly membership separate from the course. The first five members get 3 months free, and you can join from the map.</li>
    <li>Your words are private and saved as you go. Nobody else reads them.</li>
    <li>If it gets heavy, the <b>Need support now?</b> button is on every page.</li>
  </ul>
  <h2>Meet the Keeper</h2>
  <p>A lantern glows in the corner of every page. That is the Keeper, a gentle guide who looks after the archive. The Keeper listens, asks one question at a time, helps you find your way, and can carry a note to Leah for the weekly gathering if you ask. The Keeper is an AI, not a person, therapist or crisis service. Your messages go to an AI service (Anthropic) to write each reply, and Nuanced Co. does not save your conversations. <a href="/privacy#archive">Privacy details</a>.</p>
  <label class="consentrow"><input type="checkbox" id="kConsent" ${S.keeperOk ? 'checked' : ''}> Yes, I would like the Keeper to walk with me. I understand it is an AI guide.</label>
  <p class="big">Start in the Entrance Hall. It takes about half an hour and sets up everything else.</p>
  <div class="row"><button class="btn" data-act="welcomed">Show me the map</button><button class="btn ghost" data-act="lesson:0.1">Go straight to the Entrance Hall</button></div>
  <p class="sign">With you at every door,<br><span class="serif">Leah</span> · Nuanced Co.</p>
  </article>`;
}

/* ---------- first-visit tour ---------- */
const TOUR = [
  { t: '#map', h: 'Your map', p: 'Every room is a hall. Candles light as you hang exhibits, and the glowing room is a good place to go next.' },
  { t: '#side', h: 'Your menu', p: 'Every hall, your Study and your Treasury live here, along with "Continue where I left off". On a phone, swipe it sideways.' },
  { t: '.supportnb', h: 'Support, always', p: 'This button is always at the top of your menu, with Australian crisis lines and a reminder that you can stop and come back.' },
  { t: '.tools', h: 'Make it comfortable', p: 'Change the text size here. Sound is off unless you turn it on. Your words save automatically.' }
];
function tour(n) {
  document.querySelectorAll('.tourhi').forEach((e) => e.classList.remove('tourhi'));
  const old = $('tourcard'); if (old) old.remove();
  if (n >= TOUR.length) { S.toured = true; queueSave(); return; }
  const step = TOUR[n], el = document.querySelector(step.t);
  if (el) { el.classList.add('tourhi'); try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} }
  const c = document.createElement('div'); c.id = 'tourcard'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-live', 'polite'); c.setAttribute('aria-label', 'Tour');
  c.innerHTML = `<span class="lbl">Step ${n + 1} of ${TOUR.length}</span><b class="serif">${step.h}</b><p>${step.p}</p><div class="row"><button class="btn" data-act="tour:${n + 1}">${n + 1 < TOUR.length ? 'Next' : 'Finish the tour'}</button><button class="link" data-act="tour:99">Skip</button></div>`;
  document.body.appendChild(c); c.querySelector('.btn').focus();
}

/* ---------- room entrances ---------- */
function roomCard(i) {
  const hl = D.H[i], nx = hl.ids.find((id) => !S.done[id]) || hl.ids[0];
  return `<section class="panel roomcard" style="--hc:${HX[i].c}">${sceneHead(i)}
  <div class="roomgrid"><div><span class="lbl">In this room</span><p>${hl.ids.length} lessons · ${esc(HX[i].time)}</p></div><div><span class="lbl">How it might feel</span><p>${esc(HX[i].feel)}</p></div><div><span class="lbl">A care note</span><p>${esc(HX[i].care)}</p></div></div>
  <div class="row"><button class="btn" data-act="lesson:${nx}">${hallDone(hl) ? 'Continue' : 'Begin'} with ${esc(D.L[nx].title)}</button><button class="btn ghost" data-act="map">Back to the map</button></div></section>`;
}

/* ---------- activities ---------- */
const ACT = {
  '0.2': { type: 'kit', h: 'Pack your Curator’s Kit', p: 'Choose what goes in your kit, and add your own. It will be here whenever a hall feels heavy.', opts: ['A slow breath, longer out than in', 'Feet flat, name five things I can see', 'A weighted blanket or heavy jumper', 'Headphones and one safe song', 'A warm drink', 'Stim freely', 'Step outside for fresh air', 'Text one person', 'Close the archive and come back tomorrow'] },
  '0.3': { type: 'stars', h: 'Draw your constellation', p: 'Add the people, pets, places and services that walk with you. Each one becomes a star. One is enough to start.' },
  '1.3': { type: 'weather', h: 'Your weather report', p: 'When grief first showed up, what was the weather in each part of you?', rows: ['Body', 'Energy', 'Mood'], opts: ['Clear', 'Cloudy', 'Foggy', 'Drizzle', 'Storm', 'Heatwave'] },
  '2.1': { type: 'tags', h: 'The lost property office', p: 'Write each loss on a tag and hang it on the rail. One is enough. You can tag something you kept, too.' },
  '2.2': { type: 'spot', h: 'Spotting the mask', p: 'You do not need to know if you mask to start. Tap any clue that sounds familiar, then note where or with whom it happens. You’re only noticing for now. Nothing needs fixing.', opts: ['I feel wiped out after socialising, even when it went well', 'I rehearse conversations before or after', 'I laugh when something is not funny to me', 'I copy how other people talk or move', 'I hold back stimming or fidgeting', 'I force eye contact', 'I feel like a different person at work', 'I hide my interests so I do not seem odd', 'I say yes when I mean no', 'I need to be alone to recover afterwards'] },
  '3.3': { type: 'letter', h: 'The unsent letter', p: 'Write it all. Nobody will read it, not even the archive’s curator. When you are done, seal it, then move your body for five minutes.' },
  '4.1': { type: 'sort', h: 'Brain, mask or shame?', p: 'Sort each old label. There are no right answers, and some belong in more than one place.', cards: ['I lose track of time', 'I rehearse conversations', 'I’m lazy', 'I go quiet in loud rooms', 'I copy how other people laugh', 'I’m too much', 'I forget appointments', 'I hide my stims', 'I’m difficult'] },
  '5.1': { type: 'tide', h: 'Your tide chart', p: 'Fill it in now, while the water is calm, so it is ready when a wave comes.', cols: ['Signs a wave is coming', 'What helps', 'Who I can contact'] },
  '5.2': { type: 'guest', h: 'The guest book', p: 'Who gets an invitation to your life now? Sign them in. Online friends, a dog and a librarian all count.' }
};
const A = (id) => (S.act[id] = S.act[id] || {});
function activity(id) {
  const a = ACT[id]; if (!a) return '';
  const st = A(id);
  let body = '';
  if (a.type === 'kit') {
    const picked = st.picked || [], own = st.own || [];
    body = `<div class="chips">${a.opts.map((o, i) => `<button class="chip" aria-pressed="${picked.includes(i)}" data-act="kit:${i}">${esc(o)}</button>`).join('')}${own.map((o, i) => `<button class="chip" aria-pressed="true" data-act="kitdel:${i}" aria-label="Remove ${esc(o)}">${esc(o)} ×</button>`).join('')}</div>
    <div class="row"><input type="text" id="aIn" placeholder="Something else that helps me" style="flex:1 1 220px"><button class="btn ghost" data-act="kitadd">Add to my kit</button></div>
    <p class="kitbag"><b>In your kit:</b> ${[...picked.map((i) => a.opts[i]), ...own].map(esc).join(' · ') || 'nothing yet'}</p>`;
  } else if (a.type === 'stars' || a.type === 'guest' || a.type === 'tags') {
    const items = st.items || [];
    const vis = a.type === 'stars'
      ? `<svg class="sky2" viewBox="0 0 600 200" role="img" aria-label="Your constellation: ${items.map((x) => esc(x.t)).join(', ') || 'no stars yet'}"><rect width="600" height="200" rx="14" fill="#2A1F1A"/>${Array.from({length:40},(_,k)=>`<circle cx="${(k*97)%600}" cy="${(k*53)%200}" r="${k%3?0.8:1.4}" fill="#EDE6D8" opacity=".5"/>`).join("")}${items.map((x, i) => { const px = 60 + ((i * 137) % 480), py = 40 + ((i * 71) % 120); return `${i ? `<path d="M${60 + (((i - 1) * 137) % 480)} ${40 + (((i - 1) * 71) % 120)}L${px} ${py}" stroke="#C4963E" stroke-width="1" opacity=".5"/>` : ''}<circle cx="${px}" cy="${py}" r="9" fill="#C4963E" opacity=".3"/><circle cx="${px}" cy="${py}" r="4" fill="#F6F1E9"/><text x="${px}" y="${py + 22}" text-anchor="middle" font-size="13" fill="#EDE6D8">${esc(x.t)}</text>`; }).join('')}${items.length ? '' : '<text x="300" y="105" text-anchor="middle" font-size="15" fill="#EDE6D8">Your first star will appear here</text>'}</svg>`
      : a.type === 'guest'
        ? `<div class="guestbook">${items.map((x, i) => `<div class="gline"><span class="serif">${esc(x.t)}</span><button class="link" data-act="itemdel:${i}" aria-label="Remove ${esc(x.t)}">remove</button></div>`).join('') || '<p class="muted">The first page is blank and waiting.</p>'}</div>`
        : `<div class="rail">${items.map((x, i) => `<div class="tag ${x.k === 'kept' ? 'kept' : ''}"><span class="lbl">${x.k === 'kept' ? 'Kept' : 'Lost'}</span><span>${esc(x.t)}</span><button class="link" data-act="itemdel:${i}" aria-label="Remove ${esc(x.t)}">remove</button></div>`).join('') || '<p class="muted">The rail is empty for now.</p>'}</div>`;
    body = `${vis}<div class="row"><input type="text" id="aIn" placeholder="${a.type === 'stars' ? 'A name, a pet, a place, a service' : a.type === 'guest' ? 'Who is invited?' : 'What was lost?'}" style="flex:1 1 220px"><button class="btn ghost" data-act="itemadd:lost">${a.type === 'tags' ? 'Hang a lost tag' : a.type === 'stars' ? 'Add a star' : 'Sign them in'}</button>${a.type === 'tags' ? '<button class="btn ghost" data-act="itemadd:kept">Tag something I kept</button>' : ''}</div>
    ${a.type === 'stars' && items.length ? '<div class="row">' + items.map((x, i) => `<button class="link" data-act="itemdel:${i}">Remove ${esc(x.t)}</button>`).join('') + '</div>' : ''}`;
  } else if (a.type === 'spot') {
    const picked = st.picked || [], items = st.items || [];
    body = `<div class="chips">${a.opts.map((o, i) => `<button class="chip" aria-pressed="${picked.includes(i)}" data-act="kit:${i}">${esc(o)}</button>`).join('')}</div>
    <div class="row"><input type="text" id="aIn" placeholder="Where or with whom? e.g. team meetings, family dinners" style="flex:1 1 220px"><button class="btn ghost" data-act="itemadd:where">Add a place</button></div>
    ${items.length ? `<div class="chips">${items.map((x, i) => `<button class="chip" aria-pressed="true" data-act="itemdel:${i}" aria-label="Remove ${esc(x.t)}">${esc(x.t)} ×</button>`).join('')}</div>` : ''}
    <div class="spotsum"><b>Your mask weather:</b> ${picked.length ? `${picked.length} clue${picked.length === 1 ? '' : 's'} noticed${items.length ? `, showing up most in ${items.map((x) => esc(x.t)).join(', ')}` : ''}. Each clue shows how hard you’ve worked to get by.` : 'nothing noticed yet, and that is fine. Come back after a busy day and see what fits.'}</div>`;
  } else if (a.type === 'weather') {
    const w = st.w || {};
    const icon = { Clear: '☀️', Cloudy: '☁️', Foggy: '🌫️', Drizzle: '🌦️', Storm: '⛈️', Heatwave: '🔥' };
    body = a.rows.map((r) => `<div class="wrow"><b>${r}</b><div class="chips">${a.opts.map((o) => `<button class="chip" aria-pressed="${w[r] === o}" data-act="wx:${r}:${o}"><span aria-hidden="true">${icon[o]}</span> ${o}</button>`).join('')}</div></div>`).join('') + (Object.keys(w).length ? `<p class="kitbag"><b>Your report:</b> ${a.rows.filter((r) => w[r]).map((r) => `${r.toLowerCase()} ${w[r].toLowerCase()}`).join(', ')}. Weather passes. It is not a forecast for the rest of your life.</p>` : '');
  } else if (a.type === 'letter') {
    body = st.sealed
      ? `<div class="sealed"><svg viewBox="0 0 220 140" width="220" height="140" aria-hidden="true"><rect x="10" y="20" width="200" height="110" rx="6" fill="#F6F1E9" stroke="#4A3830" stroke-width="2"/><path d="M10 26l100 64 100-64" stroke="#4A3830" stroke-width="2" fill="none"/><circle class="wax" cx="110" cy="90" r="20" fill="#C07A8A"/><text x="110" y="97" text-anchor="middle" font-family="Cormorant Garamond" font-size="18" font-weight="700" fill="#F6F1E9">AY</text></svg><p><b>Sealed.</b> It said what it needed to. Now move for five minutes: a fast walk, shaking out your arms, dancing in the kitchen.</p><div class="row"><button class="btn" data-act="move">${st.moving ? 'Moving...' : 'Start a 5 minute timer'}</button><span id="mtime" class="serif" style="font-size:26px"></span><button class="link" data-act="unseal">Open the letter again</button></div></div>`
      : `<textarea id="aLetter" class="paper" placeholder="Dear...">${esc(st.text || '')}</textarea><div class="row"><button class="btn ghost" data-act="seal">Seal the letter</button><span class="muted" style="font-size:14px">Saved privately as you type.</span></div>`;
  } else if (a.type === 'sort') {
    const s = st.s || {};
    const bins = ['Brain', 'Mask', 'Shame'];
    body = `<div class="bins">${bins.map((b) => `<div class="bin"><b class="serif">${b}</b><span class="muted" style="font-size:13px">${{ Brain: 'how I am wired', Mask: 'what I learned to perform', Shame: 'what I was told I am' }[b]}</span>${a.cards.map((c, i) => s[i] === b ? `<span class="card in">${esc(c)}</span>` : '').join('')}</div>`).join('')}</div>
    <div class="cards">${a.cards.map((c, i) => `<div class="card"><span>${esc(c)}</span><div class="cbtn">${bins.map((b) => `<button class="chip" aria-pressed="${s[i] === b}" data-act="sort:${i}:${b}">${b}</button>`).join('')}</div></div>`).join('')}</div>
    ${Object.values(s).filter((v) => v === 'Shame').length ? '<p class="kitbag">Notice what landed in Shame. Those are usually things that were said to you, not things that are true about you. The Portrait Gallery is where you repaint them.</p>' : ''}`;
  } else if (a.type === 'tide') {
    const t = st.t || {};
    body = `<svg class="waves" viewBox="0 0 600 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40C60 10 100 10 150 36S240 60 300 30 400 0 450 30 540 56 600 26V60H0Z" fill="#7A8C6E" opacity=".35"/><path d="M0 48C70 26 120 26 170 46S260 60 320 40 420 20 470 40 550 56 600 40V60H0Z" fill="#6B4570" opacity=".25"/></svg>
    <div class="tide">${a.cols.map((c, k) => `<div><label class="lbl" for="tide${k}">${c}</label><textarea id="tide${k}" data-tide="${k}" placeholder="${['I stop replying to messages', 'A walk, an early night', 'My sister, Lifeline 13 11 14'][k]}">${esc(t[k] || '')}</textarea></div>`).join('')}</div><p class="muted" style="font-size:14px">Saved privately as you type. It goes into your Opening Night download.</p>`;
  }
  return `<section class="panel activity noprint" aria-labelledby="actH"><span class="lbl">Try it · interactive</span><h2 id="actH">${a.h}</h2><p>${a.p}</p>${body}<span id="aflash" class="resting" aria-live="polite"></span>${hardRow('act:' + id)}</section>`;
}
let moveTimer = null;
function actClick(a) {
  const id = S.lesson, st = A(id), def = ACT[id];
  if (a.startsWith('kit:')) { const i = +a.slice(4); st.picked = st.picked || []; st.picked = st.picked.includes(i) ? st.picked.filter((x) => x !== i) : [...st.picked, i]; }
  else if (a === 'kitadd') { const v = $('aIn').value.trim(); if (!v) return true; (st.own = st.own || []).push(v); }
  else if (a.startsWith('kitdel:')) st.own.splice(+a.slice(7), 1);
  else if (a.startsWith('itemadd:')) { const v = $('aIn').value.trim(); if (!v) return true; (st.items = st.items || []).push({ t: v, k: a.slice(8) }); }
  else if (a.startsWith('itemdel:')) st.items.splice(+a.slice(8), 1);
  else if (a.startsWith('wx:')) { const [, r, o] = a.split(':'); st.w = st.w || {}; st.w[r] = st.w[r] === o ? undefined : o; }
  else if (a.startsWith('sort:')) { const [, i, b] = a.split(':'); st.s = st.s || {}; st.s[i] = st.s[i] === b ? undefined : b; }
  else if (a === 'seal') { st.text = $('aLetter').value; st.sealed = true; }
  else if (a === 'unseal') { st.sealed = false; }
  else if (a === 'move') { if (moveTimer) return true; let left = 300; st.moving = true; const tick = () => { const m = $('mtime'); if (m) m.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; if (left-- <= 0) { clearInterval(moveTimer); moveTimer = null; st.moving = false; if (m) m.textContent = 'Done. Well moved.'; } }; tick(); moveTimer = setInterval(tick, 1000); return true; }
  else return false;
  change(); return true;
}
function actText() {
  const out = [];
  Object.entries(S.act || {}).forEach(([id, st]) => {
    const a = ACT[id]; if (!a || !st) return;
    if (a.type === 'spot' && ((st.picked || []).length || (st.items || []).length)) out.push(`${a.h}: ${(st.picked || []).map((i) => a.opts[i]).join('; ')}${(st.items || []).length ? '\nWhere: ' + st.items.map((x) => x.t).join('; ') : ''}`);
    if (a.type === 'kit') out.push(`${a.h}: ${[...(st.picked || []).map((i) => a.opts[i]), ...(st.own || [])].join('; ')}`);
    if (['stars', 'guest', 'tags'].includes(a.type) && st.items && st.items.length) out.push(`${a.h}: ${st.items.map((x) => (a.type === 'tags' ? x.k + ': ' : '') + x.t).join('; ')}`);
    if (a.type === 'tide' && st.t) out.push(`${a.h}\n${a.cols.map((c, k) => `${c}: ${st.t[k] || ''}`).join('\n')}`);
  });
  return out.join('\n\n');
}
document.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches && ev.target.matches('g[role=button]')) { ev.preventDefault(); ev.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
document.addEventListener('input', (ev) => {
  if (S && S.view === 'glossary' && ev.target.id === 'glq') { S.glq = ev.target.value; const pos = ev.target.selectionStart; viewGlossary(); const q = $('glq'); q.focus(); try { q.setSelectionRange(pos, pos); } catch (e) {} return; }
  if (!S || S.view !== 'lesson') return;
  if (ev.target.id === 'aLetter') { A(S.lesson).text = ev.target.value; queueSave(); }
  if (ev.target.dataset && ev.target.dataset.tide !== undefined) { const st = A(S.lesson); st.t = st.t || {}; st.t[ev.target.dataset.tide] = ev.target.value; queueSave(); }
});

/* ================= Version 4: atmosphere and ceremony ================= */
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
function atmosInit() {
  if ($('atmos')) return;
  const a = document.createElement('div'); a.id = 'atmos'; a.setAttribute('aria-hidden', 'true');
  a.innerHTML = '<div class="win"></div><div class="beam b1"></div><div class="beam b2"></div><div class="beam b3"></div><div class="glow g1"></div><div class="glow g2"></div><div class="vig"></div><canvas id="motes"></canvas>';
  document.body.prepend(a);
  if (RM) return;
  const c = $('motes'), x = c.getContext('2d'); let W, H; const P = [];
  const size = () => { W = c.width = innerWidth; H = c.height = innerHeight; };
  size(); addEventListener('resize', size);
  for (let i = 0; i < 46; i++) P.push({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8, vx: (Math.random() - 0.3) * 0.00012, vy: -0.00004 - Math.random() * 0.0001, p: Math.random() * 6.28 });
  (function tick(t) {
    x.clearRect(0, 0, W, H);
    for (const m of P) {
      m.x += m.vx; m.y += m.vy; m.p += 0.01; if (m.y < -0.02) { m.y = 1.02; m.x = Math.random(); } if (m.x > 1.02) m.x = -0.02;
      const al = 0.25 + Math.sin(m.p) * 0.2, inBeam = m.x < 0.55 ? 1 : 0.45;
      x.beginPath(); x.arc(m.x * W, m.y * H, m.r, 0, 6.28); x.fillStyle = `rgba(255,236,190,${(al * inBeam).toFixed(3)})`; x.fill();
    }
    requestAnimationFrame(tick);
  })();
  addEventListener('scroll', () => { const y = scrollY; a.style.setProperty('--py', (y * -0.08).toFixed(1) + 'px'); }, { passive: true });
}
function setRoom() {
  const c = (S.view === 'hall' || S.view === 'lesson') ? HX[S.hall].c : S.view === 'opening' ? '#C4963E' : S.view === 'arrive' || S.view === 'welcome' ? '#6B4570' : '#7A8C6E';
  document.documentElement.style.setProperty('--room', c);
}
function sceneHead(i) {
  return `<div class="scene" style="--hc:${HX[i].c}"><div class="sky"></div><div class="rays"></div>${hallArt(i, 150)}<div class="archf"></div><span class="flick f1"></span><span class="flick f2"></span></div>`;
}
/* ceremony: hanging an exhibit */
function burst(host, n = 60, gold = true) {
  if (RM) return;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i'); s.className = 'spark';
    const ang = Math.random() * Math.PI * 2, d = 80 + Math.random() * 260;
    s.style.setProperty('--dx', (Math.cos(ang) * d).toFixed(0) + 'px'); s.style.setProperty('--dy', (Math.sin(ang) * d - 60).toFixed(0) + 'px');
    s.style.animationDelay = (Math.random() * 0.3).toFixed(2) + 's'; s.style.background = gold ? (i % 3 ? '#E8C27A' : '#F6F1E9') : (i % 2 ? '#C07A8A' : '#9668A4');
    host.appendChild(s);
  }
}
function ceremonyHang(id) {
  const L = D.L[id], e = S.ex[id], hi = hallOf(id), hl = D.H[hi], full = hallDone(hl) === hl.ids.length;
  const o = document.createElement('div'); o.id = 'ceremony'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'Your exhibit is hung');
  o.innerHTML = `<div class="spot"></div><div class="stage"><div class="gilt big"><span class="n">${esc(L.exhibit.name)}</span><span class="cap">${esc(e.now)}</span><span class="then">Once: "${esc(e.then)}"</span></div><div class="plinth">${candle(true, true)}</div>
  <p class="serif hungtxt">Hung in ${esc(hl.name)}</p><p class="count">${doneAll()} of ${all().length} exhibits in your archive${full ? `<br><b>${esc(hl.name)} is complete. Its windows are lit.</b>` : ''}</p>
  <div class="row" style="justify-content:center"><button class="btn" data-act="cclose">Return to the hall</button>${full ? '<button class="btn ghost" data-act="cmap">See it glow on the map</button>' : ''}</div></div><div class="sparks"></div>`;
  document.body.appendChild(o);
  requestAnimationFrame(() => o.classList.add('on'));
  setTimeout(() => burst(o.querySelector('.sparks'), full ? 110 : 60), 900);
  setTimeout(() => o.querySelector('.btn').focus(), 1200);
}
function closeCeremony(to) { const o = $('ceremony'); if (o) o.remove(); const f = $('finale'); if (f) f.remove(); if (to) { S.view = to; change(true); } }
/* ceremony: Opening Night */
function raiseLights() {
  const o = document.createElement('div'); o.id = 'finale'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'Opening Night');
  const n = doneAll();
  o.innerHTML = `<div class="chand c1"></div><div class="chand c2"></div><div class="chand c3"></div><div class="finale-in"><span class="kick" style="color:#E8C27A">Opening Night</span><h2 class="serif">The doors are open</h2>
  ${S.statement ? `<blockquote class="serif">${esc(S.statement)}</blockquote>` : '<p>Your exhibition is open, even if the only guest is you.</p>'}
  <p>${n} exhibit${n === 1 ? '' : 's'} on the walls · ${S.treasures.length} treasure${S.treasures.length === 1 ? '' : 's'} in the vault</p><button class="btn" data-act="cclose">Walk through your exhibition</button></div><div class="sparks"></div>`;
  document.body.appendChild(o);
  requestAnimationFrame(() => o.classList.add('on'));
  const sp = o.querySelector('.sparks');
  if (!RM) for (let i = 0; i < 70; i++) { const l = document.createElement('i'); l.className = 'leaf'; l.style.left = (Math.random() * 100).toFixed(1) + '%'; l.style.animationDelay = (1 + Math.random() * 4).toFixed(2) + 's'; l.style.animationDuration = (5 + Math.random() * 5).toFixed(1) + 's'; l.style.background = ['#C4963E', '#E8C27A', '#7A8C6E', '#C07A8A'][i % 4]; sp.appendChild(l); }
  setTimeout(() => o.querySelector('.btn').focus(), 1500);
}
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && ($('ceremony') || $('finale'))) closeCeremony(); });

/* ================= Version 5: the Keeper ================= */
let K = [], keeperBusy = false, isAdmin = false, gatherItems = [], gOpt = { optedIn: false, count: 0, needed: 5, optins: [] };
const firstName = () => { const n = (me && ((me.user_metadata && me.user_metadata.full_name) || me.name)) || ''; return n.split(' ')[0]; };
const whereNow = () => S.view === 'lesson' ? `${D.H[S.hall].name}, lesson "${D.L[S.lesson].title}"` : S.view === 'hall' ? D.H[S.hall].name : ({ map: 'the castle map', study: 'the Study', treasury: 'the Treasury', opening: 'Opening Night', arrive: 'the front door', welcome: 'the welcome letter' }[S.view] || 'the archive');
const lantern = (s = 28) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 32 32"><path d="M16 2v4M11 6h10l2 4H9z" stroke="#2A1F1A" stroke-width="1.6" fill="#C4963E"/><rect x="9" y="10" width="14" height="16" rx="3" fill="#FFF3D6" stroke="#2A1F1A" stroke-width="1.6"/><path d="M16 14c3 3 3 6 0 9-3-3-3-6 0-9Z" fill="#E8A43E"/><path d="M8 26h16v3H8z" fill="#2A1F1A"/></svg>`;
function keeperInit() {
  if (/joined=gathering/.test(location.search)) { try { history.replaceState(null, '', location.pathname); } catch (e) {} setTimeout(() => { const f = $('flash'); }, 0); }
  if ($('keeperBtn')) return;
  const b = document.createElement('button'); b.id = 'keeperBtn'; b.className = 'btn'; b.innerHTML = `<svg class="hl" aria-hidden="true" viewBox="0 0 80 130" width="74" height="120"><path d="M40 0v18" stroke="#2A1F1A" stroke-width="2.5"/><circle cx="40" cy="22" r="5" fill="none" stroke="#2A1F1A" stroke-width="2.5"/><ellipse class="halo2" cx="40" cy="74" rx="38" ry="38" fill="#E8A43E"/><path d="M22 34h36l6 10H16z" fill="#2A1F1A"/><path d="M20 44h40v56H20z" fill="#FFF3D6" opacity=".92"/><path d="M20 44h40v56H20z" fill="none" stroke="#2A1F1A" stroke-width="3"/><path d="M40 44v56M20 72h40" stroke="#2A1F1A" stroke-width="2" opacity=".5"/><g class="flame2"><path d="M40 56c9 10 9 19 0 28-9-9-9-18 0-28Z" fill="#E8A43E"/><path d="M40 66c4 5 4 9 0 13-4-4-4-8 0-13Z" fill="#FFF3D6"/></g><path d="M16 100h48l-6 10H22z" fill="#2A1F1A"/></svg><span>Talk with the Keeper</span>`; b.className = 'lanternBtn'; b.setAttribute('aria-haspopup', 'dialog'); b.onclick = () => keeperOpen();
  document.body.appendChild(b);
  const p = document.createElement('aside'); p.id = 'keeper'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-labelledby', 'kH'); p.hidden = true;
  document.body.appendChild(p);
  api('/api/gathering').then((r) => { isAdmin = !!r.admin; gatherItems = r.items || []; gOpt = { optedIn: !!r.optedIn, count: r.count || 0, needed: r.needed || 5, optins: r.optins || [], member: !!r.member, foundingLeft: r.foundingLeft, active: r.active || 0, subs: r.subs || [] }; if (S) { side(); if (S.view === 'map') render(); } }).catch(() => {});
}
function keeperOpen(prefill) {
  const p = $('keeper'); p.hidden = false; document.body.classList.add('keeper-open');
  if (!S.keeperOk) { keeperConsent(); return; }
  if (!K.length) { const n = firstName(); K.push({ role: 'assistant', content: `${n ? `Hello, ${n}.` : 'Hello.'} I'm the Keeper. I look after the archive and anyone walking through it. I see you're in ${whereNow()}.\n\nWould you like to (a) tell me what's on your mind, (b) have me just listen, or (c) get help choosing where to go next?` }); }
  keeperDraw(); if (prefill) { $('kIn').value = prefill; }
  setTimeout(() => $('kIn') && $('kIn').focus(), 60);
}
function keeperClose() { $('keeper').hidden = true; document.body.classList.remove('keeper-open'); $('keeperBtn').focus(); }
function keeperConsent() {
  $('keeper').innerHTML = `<div class="khead">${lantern(34)}<div><b class="serif" id="kH">The Keeper</b><span>your guide in the archive</span></div><button class="kx" data-act="kclose" aria-label="Close the Keeper">×</button></div>
  <div class="kbody consent"><p class="serif" style="font-size:22px;margin:0">Before we talk</p>
  <ul><li>The Keeper is an <b>AI guide</b>, not a person. It isn't Leah, and it isn't a therapist, counsellor or crisis service.</li>
  <li>It listens, reflects back, asks gentle questions one at a time, and can help you find your way around the archive.</li>
  <li>Your messages are sent to an AI service (Anthropic) to write each reply. Nuanced Co. <b>does not save</b> your conversation. It disappears when you close the archive.</li>
  <li>If you ask, the Keeper can carry a note to the weekly gathering. You choose whether it goes with your name, anonymously, or not at all.</li>
  <li>If you are not safe, please call <b>000</b> or Lifeline on <b>13 11 14</b>.</li></ul>
  <div class="row"><button class="btn" data-act="kok">I understand, let's talk</button><button class="btn ghost" data-act="kclose">Not now</button></div><p class="muted" style="font-size:13px;margin:0">More in the <a href="/privacy#archive">privacy policy</a>.</p></div>`;
}
function keeperDraw() {
  const msgs = K.map((m, i) => {
    if (m.role === 'user') return `<div class="km me"><p>${esc(m.content)}</p></div>`;
    const carry = (m.content.match(/\[\[CARRY:\s*([\s\S]+?)\]\]/) || [])[1];
    const text = m.content.replace(/\[\[CARRY:[\s\S]+?\]\]/g, '').trim();
    return `<div class="km k">${text.split(/\n+/).map((t) => `<p>${esc(t)}</p>`).join('')}${m.crisis ? '<button class="btn" data-act="helpme">Show support lines</button>' : ''}${carry ? (m.sent ? `<div class="carry sent"><b>Carried to the gathering${m.sent === 'anon' ? ' anonymously' : ''}.</b><p>${esc(carry)}</p></div>` : `<div class="carry"><span class="lbl">A note for the weekly gathering</span><p>${esc(carry)}</p><div class="row"><button class="btn" data-act="kcarry:${i}:name">Send with my name</button><button class="btn ghost" data-act="kcarry:${i}:anon">Send anonymously</button><button class="link" data-act="kcarry:${i}:no">Not now</button></div></div>`) : ''}</div>`;
  }).join('');
  $('keeper').innerHTML = `<div class="khead">${lantern(34)}<div><b class="serif" id="kH">The Keeper</b><span>an AI guide · not a person or therapist</span></div><button class="kx" data-act="kclose" aria-label="Close the Keeper">×</button></div>
  <div class="kbody" id="kLog" aria-live="polite">${msgs}${keeperBusy ? '<div class="km k typing"><p><i></i><i></i><i></i> <span class="sr">The Keeper is thinking</span></p></div>' : ''}</div>
  <div class="kchips">${['Just listen', 'Ask me something', 'Where next?', 'For the circle'].map((c) => `<button class="chip" data-act="kchip:${c}">${c}</button>`).join('')}</div>
  <form class="kform" id="kForm"><label class="sr" for="kIn">Message the Keeper</label><textarea id="kIn" rows="2" placeholder="Type here. Enter to send, Shift+Enter for a new line."></textarea><button class="btn" type="submit" ${keeperBusy ? 'disabled' : ''}>Send</button></form>
  ${K.filter((m) => m.role === 'user').length >= 2 ? `<div class="kreal">Prefer real talk? <button class="link" data-act="carryg">Bring it to the weekly gathering</button> · <a class="link" href="/book?from=archive" target="_blank" rel="noopener">Book a 1:1 with Leah</a></div>` : ''}
  <div class="kfoot">Need a person now? <button class="link" data-act="helpme">Support lines</button> · <button class="link" data-act="kclear">Clear this chat</button></div>`;
  const log = $('kLog'); log.scrollTop = log.scrollHeight;
  $('kForm').onsubmit = (e) => { e.preventDefault(); keeperSend($('kIn').value); };
  $('kIn').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); keeperSend($('kIn').value); } if (e.key === 'Escape') keeperClose(); };
}
async function keeperSend(text) {
  text = String(text || '').trim(); if (!text || keeperBusy) return;
  K.push({ role: 'user', content: text }); keeperBusy = true; keeperDraw();
  try {
    const r = await api('/api/keeper', { method: 'POST', body: JSON.stringify({ messages: K.map(({ role, content }) => ({ role, content })), context: { name: firstName(), where: whereNow(), mood: S.mood && S.mood.date === new Date().toDateString() ? S.mood.v : '', done: doneAll(), waiting: (S.waiting || []).map((w) => w.label).slice(0, 8) } }) });
    K.push({ role: 'assistant', content: r.reply || 'I am here.', crisis: !!r.crisis });
  } catch (e) {
    K.push({ role: 'assistant', content: e.signin ? 'You have been signed out. Please sign in again to keep talking.' : 'I could not reach the archive just then. Please try again in a moment. If you need someone now, Lifeline is on 13 11 14.' });
  } finally { keeperBusy = false; keeperDraw(); setTimeout(() => $('kIn') && $('kIn').focus(), 30); }
}
async function keeperCarry(i, how) {
  const m = K[i]; const carry = (m.content.match(/\[\[CARRY:\s*([\s\S]+?)\]\]/) || [])[1]; if (!carry) return;
  if (how === 'no') { m.content = m.content.replace(/\[\[CARRY:[\s\S]+?\]\]/g, ''); K.push({ role: 'assistant', content: 'That is completely fine. It stays between us, and it disappears when you close the archive.' }); keeperDraw(); return; }
  try { await api('/api/gathering', { method: 'POST', body: JSON.stringify({ text: carry, anonymous: how === 'anon', name: firstName() }) }); m.sent = how; }
  catch (e) { K.push({ role: 'assistant', content: 'I could not deliver that just now. Please try again in a moment.' }); }
  keeperDraw();
}
function viewGathering() {
  main.innerHTML = `<section class="panel"><span class="lbl">For Leah only</span><h2>Give someone a key</h2><p>Type a tester's or guest's email. They'll get "Your key to the Archive of You" from hello@nuancedco.com.au and choose their own password.</p><div class="row"><input type="email" id="invEm" placeholder="name@example.com" style="flex:1 1 240px"><button class="btn" data-act="invite">Send their key</button></div><span id="flash" class="resting" aria-live="polite"></span></section><div class="title"><span class="kick">For Leah only</span><h1>Notes for the gathering</h1><p class="intro">Notes members chose to send to the weekly circle. Anonymous notes have no name or email attached.</p></div>
  <section class="panel"><span class="lbl">Weekly Gathering members</span><h2>${gOpt.active || 0} active · ${5 - (gOpt.foundingLeft == null ? 5 : gOpt.foundingLeft)} of 5 founding places taken</h2>${(gOpt.subs || []).length ? `<ul>${gOpt.subs.map((x) => `<li>${esc(x.name || '')} ${esc(x.email)} · ${esc(x.tier)} · ${esc(x.status)} · ${esc(new Date(x.at).toLocaleDateString('en-AU'))}</li>`).join('')}</ul>` : '<p>No members yet.</p>'}<p class="muted">Earlier interest list:</p><h3>${gOpt.count} interested</h3><p>${gOpt.count >= gOpt.needed ? 'You have enough people to open the gathering. Email them the details when you are ready.' : 'The gathering opens once ' + gOpt.needed + ' members opt in.'}</p>${gOpt.optins.length ? `<ul>${gOpt.optins.map((o) => `<li>${esc(o.name || '')} ${esc(o.email || '')} · ${esc(new Date(o.at).toLocaleDateString('en-AU'))}</li>`).join('')}</ul>` : ''}</section>
  <div class="grid">${gatherItems.length ? gatherItems.map((g) => `<article class="treasure"><span class="lbl">${esc(new Date(g.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }))} · ${esc(g.from)}${g.email ? ' · ' + esc(g.email) : ''}</span><p>${esc(g.text)}</p><button class="link" data-act="gdel:${esc(g.key)}" style="align-self:flex-start">Remove</button></article>`).join('') : '<p class="panel muted">No notes yet.</p>'}</div>`;
}
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-act]'); if (!b || !S) return;
  const a = b.dataset.act;
  if (a === 'kclose') keeperClose();
  else if (a === 'kok') { S.keeperOk = true; queueSave(); keeperOpen(); }
  else if (a === 'kopen') keeperOpen();
  else if (a === 'kclear') { K = []; keeperOpen(); }
  else if (a.startsWith('kchip:')) keeperSend(a.slice(6));
  else if (a.startsWith('kcarry:')) { const [, i, how] = a.split(':'); keeperCarry(+i, how); }
  else if (a.startsWith('gdel:')) { try { await api('/api/gathering?key=' + encodeURIComponent(a.slice(5)), { method: 'DELETE' }); gatherItems = gatherItems.filter((g) => g.key !== a.slice(5)); viewGathering(); } catch (e) {} }
  else if (a === 'optin' || a === 'optout') { b.disabled = true; try { const r = await api('/api/gathering', { method: 'POST', body: JSON.stringify({ optin: a === 'optin', name: firstName() }) }); gOpt.optedIn = !!r.optedIn; gOpt.count = r.count || 0; gOpt.needed = r.needed || 5; } catch (e) {} render(); }
  else if (a === 'invite') { const em = $('invEm').value.trim(); if (!em) return; b.disabled = true; try { await api('/api/invite', { method: 'POST', body: JSON.stringify({ email: em }) }); $('flash').textContent = 'Key sent to ' + em + '. It can take a few minutes, and may land in spam.'; $('invEm').value = ''; } catch (e) { $('flash').textContent = 'That did not send. Check the email and try again.'; } b.disabled = false; }
  else if (a === 'gathering') { try { const r = await api('/api/gathering'); gatherItems = r.items || []; gOpt = { optedIn: !!r.optedIn, count: r.count || 0, needed: r.needed || 5, optins: r.optins || [], member: !!r.member, foundingLeft: r.foundingLeft, active: r.active || 0, subs: r.subs || [] }; } catch (e) {} S.view = 'gathering'; render(true); }
});

/* ---------- phone menu ---------- */
function menu(open) { document.body.classList.toggle('menu-open', open); $('menuBtn').setAttribute('aria-expanded', String(open)); $('scrim').hidden = !open; if (open) { const f = $('side').querySelector('button'); f && f.focus(); } }
$('menuBtn').onclick = () => menu(!document.body.classList.contains('menu-open'));
$('scrim').onclick = () => menu(false);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) menu(false); });
$('side').addEventListener('click', (e) => { if (e.target.closest('[data-act]') && matchMedia('(max-width: 860px)').matches) setTimeout(() => menu(false), 50); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/grief-course/archive/sw.js', { scope: '/grief-course/archive/' }).catch(() => {});
boot();
