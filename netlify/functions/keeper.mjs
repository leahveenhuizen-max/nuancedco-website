// The Keeper: a conversational guide inside the Archive of You.
// Members only. Conversations are not stored. Messages go to Anthropic's API to generate replies.
import { getUser } from '@netlify/identity';
import { getStore } from '@netlify/blobs';
import { json, sameOrigin } from '../lib/http.mjs';
import { CRISIS, CRISIS_REPLY, system } from '../lib/keeper-prompt.mjs';

const store = () => getStore({ name: 'archive-of-you', region: 'ap-southeast-2', consistency: 'strong' });
const DAILY = 80;
const MODEL = process.env.KEEPER_MODEL || 'claude-sonnet-5-5';
const clean = (t) => String(t || '').replace(/[–—]/g, ', ').slice(0, 4000);

export default async (req) => {
  const user = await getUser().catch(() => null);
  if (!user) return json({ error: 'signin' }, 401);
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!sameOrigin(req)) return json({ error: 'Forbidden' }, 403);
  let body; try { body = await req.json(); } catch { return json({ error: 'Bad data' }, 400); }
  const msgs = Array.isArray(body.messages) ? body.messages.slice(-24).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').map((m) => ({ role: m.role, content: m.content.slice(0, 2000) })) : [];
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return json({ error: 'Bad data' }, 400);
  const last = msgs[msgs.length - 1].content;
  if (CRISIS.test(last)) return json({ reply: CRISIS_REPLY, crisis: true });

  // Gentle daily limit per member.
  const day = new Date().toISOString().slice(0, 10), k = `keeper-usage/${user.id}/${day}`;
  const used = (await store().get(k, { type: 'json' })) || 0;
  if (used >= DAILY) return json({ reply: 'We have talked a lot today, and that is a good thing. Let\'s rest here and pick this up tomorrow. If you need someone now, Lifeline is on 13 11 14.' });
  await store().setJSON(k, used + 1);

  const c = body.context || {};
  const ctx = [`Their first name: ${String(c.name || 'not given').slice(0, 40)}`, `Where they are in the archive: ${String(c.where || 'the map').slice(0, 120)}`, `How they said they are arriving today: ${String(c.mood || 'not shared').slice(0, 20)}`, `Things they saved for later: ${Array.isArray(c.waiting) && c.waiting.length ? c.waiting.slice(0, 8).map((x) => String(x).slice(0, 60)).join('; ') : 'none'}`, `Exhibits hung so far: ${Number(c.done) || 0} of 19`].join('\n');
  if (!msgs[0] || msgs[0].role !== 'user') msgs.unshift({ role: 'user', content: '(The member has opened the Keeper.)' });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 450, system: system(ctx), messages: msgs }),
    });
    const d = await r.json();
    if (!r.ok) { console.error('keeper api', r.status, JSON.stringify(d).slice(0, 300)); return json({ reply: 'The Keeper has stepped away for a moment. Please try again shortly. If you need someone now, Lifeline is on 13 11 14.', error: true }); }
    const text = clean((d.content || []).filter((x) => x.type === 'text').map((x) => x.text).join('\n'));
    return json({ reply: text });
  } catch (e) {
    console.error('keeper', e);
    return json({ reply: 'The Keeper has stepped away for a moment. Please try again shortly.', error: true });
  }
};

export const config = { path: '/api/keeper' };
