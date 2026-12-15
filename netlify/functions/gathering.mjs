// Opt-ins for the weekly gathering (it opens once NEEDED members opt in), and notes members choose to send to the weekly gathering (with their name, or anonymously).
// POST: any member. GET and DELETE: archive admins only (ARCHIVE_ADMINS env var, comma separated emails).
import { getUser } from '@netlify/identity';
import { getStore } from '@netlify/blobs';
import { json, sameOrigin } from '../lib/http.mjs';

const store = () => getStore({ name: 'archive-of-you', region: 'ap-southeast-2', consistency: 'strong' });
const admins = () => (process.env.ARCHIVE_ADMINS || 'leah.veenhuizen@gmail.com,hello@nuancedco.com.au').toLowerCase().split(',').map((s) => s.trim());
const NEEDED = 5;
const isAdmin = (u) => admins().includes(String(u.email || '').toLowerCase());

export default async (req) => {
  const user = await getUser().catch(() => null);
  if (!user) return json({ error: 'signin' }, 401);
  if (req.method === 'GET') {
    const { blobs: ob } = await store().list({ prefix: 'optin/' });
    const optedIn = ob.some((b) => b.key === `optin/${user.id}`);
    const { blobs: sb } = await store().list({ prefix: 'gsub/' });
    const subs = (await Promise.all(sb.map((b) => store().get(b.key, { type: 'json' })))).filter(Boolean);
    const founding = subs.filter((x) => x.tier === 'founding').length;
    const me = String(user.email || '').toLowerCase();
    const member = subs.some((x) => x.email === me && x.status === 'active');
    const sub = { member, foundingLeft: Math.max(0, NEEDED - founding), active: subs.filter((x) => x.status === 'active').length };
    if (!isAdmin(user)) return json({ admin: false, optedIn, count: ob.length, needed: NEEDED, ...sub });
    const { blobs } = await store().list({ prefix: 'gathering/' });
    const items = (await Promise.all(blobs.map(async (b) => ({ key: b.key, ...(await store().get(b.key, { type: 'json' })) })))).sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    const optins = (await Promise.all(ob.map((b) => store().get(b.key, { type: 'json' })))).filter(Boolean).sort((a, b) => (a.at || '').localeCompare(b.at || ''));
    return json({ admin: true, items, optedIn, count: ob.length, needed: NEEDED, optins, ...sub, subs: subs.sort((a, b) => (a.at || '').localeCompare(b.at || '')) });
  }
  if (!sameOrigin(req)) return json({ error: 'Forbidden' }, 403);
  if (req.method === 'POST') {
    let b; try { b = await req.json(); } catch { return json({ error: 'Bad data' }, 400); }
    if (b.optin !== undefined) {
      const k = `optin/${user.id}`;
      if (b.optin) await store().setJSON(k, { email: user.email || '', name: String(b.name || '').slice(0, 80), at: new Date().toISOString() });
      else await store().delete(k);
      const { blobs: ob } = await store().list({ prefix: 'optin/' });
      return json({ ok: true, optedIn: !!b.optin, count: ob.length, needed: NEEDED });
    }
    const text = String(b.text || '').trim().slice(0, 1200);
    if (!text) return json({ error: 'Empty' }, 400);
    const anon = !!b.anonymous;
    const item = { text, at: new Date().toISOString(), from: anon ? 'Anonymous' : String(b.name || user.email || 'A member').slice(0, 80), email: anon ? '' : user.email || '' };
    await store().setJSON(`gathering/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, item);
    return json({ ok: true });
  }
  if (req.method === 'DELETE') {
    if (!isAdmin(user)) return json({ error: 'Forbidden' }, 403);
    const key = new URL(req.url).searchParams.get('key') || '';
    if (!key.startsWith('gathering/')) return json({ error: 'Bad key' }, 400);
    await store().delete(key);
    return json({ ok: true });
  }
  return json({ error: 'Method not allowed' }, 405);
};

export const config = { path: '/api/gathering' };
