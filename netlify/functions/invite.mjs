// Lets an archive admin (Leah) give a tester or guest a key from inside the archive.
// Creates their account if needed, then sends the "Your key to the Archive of You" email.
import crypto from 'node:crypto';
import { getUser, admin, getIdentityConfig } from '@netlify/identity';
import { json, sameOrigin } from '../lib/http.mjs';

const admins = () => (process.env.ARCHIVE_ADMINS || 'leah.veenhuizen@gmail.com,hello@nuancedco.com.au').toLowerCase().split(',').map((s) => s.trim());

export default async (req) => {
  const user = await getUser().catch(() => null);
  if (!user) return json({ error: 'signin' }, 401);
  if (!admins().includes(String(user.email || '').toLowerCase())) return json({ error: 'Forbidden' }, 403);
  if (req.method !== 'POST' || !sameOrigin(req)) return json({ error: 'Forbidden' }, 403);
  let b; try { b = await req.json(); } catch { return json({ error: 'Bad data' }, 400); }
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'That email address doesn\'t look right.' }, 400);
  try {
    await admin.createUser({ email, password: crypto.randomBytes(32).toString('base64url'), data: { app_metadata: { roles: ['member', 'tester'], invited_by: user.email, invited_at: new Date().toISOString() } } });
  } catch (err) {
    if (!/already|exist|registered/i.test(String(err && err.message))) { console.error('invite', err); return json({ error: 'Could not create the account.' }, 500); }
  }
  const res = await fetch(`${getIdentityConfig().url}/recover`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
  if (!res.ok) return json({ error: 'The account exists but the key email did not send. Try again shortly.' }, 502);
  return json({ ok: true });
};

export const config = { path: '/api/invite' };
