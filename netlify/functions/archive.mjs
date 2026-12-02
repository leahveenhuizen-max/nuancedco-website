// The Archive of You: each member's private archive (exhibits, Study entries, Treasury, statement).
// Stored in Netlify Blobs in Sydney (ap-southeast-2), keyed by the member's account id, so a person
// can only ever read or change their own archive. Nothing here is public.
import { getUser } from '@netlify/identity';
import { getStore } from '@netlify/blobs';
import { json, sameOrigin } from '../lib/http.mjs';

const store = () => getStore({ name: 'archive-of-you', region: 'ap-southeast-2', consistency: 'strong' });
const MAX = 500_000; // about 500 KB of writing per person

export default async (req) => {
  const user = await getUser().catch(() => null);
  if (!user) return json({ error: 'signin' }, 401);
  const key = `members/${user.id}`;

  if (req.method === 'GET') {
    const state = await store().get(key, { type: 'json' });
    return json({ state: state || null, email: user.email || '', name: user.name || '' });
  }
  if (!sameOrigin(req)) return json({ error: 'Forbidden' }, 403);

  if (req.method === 'PUT') {
    const text = await req.text();
    if (text.length > MAX) return json({ error: 'Your archive is too large to save. Please contact hello@nuancedco.com.au.' }, 413);
    let state;
    try {
      state = JSON.parse(text);
    } catch {
      return json({ error: 'Bad data' }, 400);
    }
    if (!state || typeof state !== 'object' || Array.isArray(state)) return json({ error: 'Bad data' }, 400);
    state.savedAt = new Date().toISOString();
    await store().setJSON(key, state);
    return json({ ok: true, savedAt: state.savedAt });
  }
  if (req.method === 'DELETE') {
    await store().delete(key);
    return json({ ok: true });
  }
  return json({ error: 'Method not allowed' }, 405);
};

export const config = { path: '/api/archive' };
