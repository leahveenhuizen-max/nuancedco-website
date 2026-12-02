// The Archive of You: returns the course content to signed-in members only.
// Registration in Netlify Identity is invite-only, so every account is either a buyer
// (created by the Stripe webhook) or someone Leah invited (testers, guests).
import { getUser } from '@netlify/identity';
import base from '../lib/course-data.mjs';
import extra from '../lib/course-extra.mjs';

const course = { ...base, lessons: Object.fromEntries(Object.entries(base.lessons).map(([id, l]) => [id, { ...l, ...(extra[id] || {}) }])) };
import { json } from '../lib/http.mjs';

export default async (req) => {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  const user = await getUser().catch(() => null);
  if (!user) return json({ error: 'signin' }, 401);
  return json(course);
};

export const config = { path: '/api/course' };
