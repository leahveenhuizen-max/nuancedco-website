// Stripe -> The Archive of You.
// When someone pays for the Archive (a payment link listed in ARCHIVE_PAYMENT_LINKS):
//   1. a member account is created in Netlify Identity (invite-only registration),
//   2. Netlify Identity emails them a link to choose their password (the "recovery" email template,
//      worded as "Your key to the Archive of You"),
//   3. they are added to the MailerLite group "Archive of You members", which starts the curator letters.
// When someone subscribes to the Weekly Gathering (payment links with metadata product=weekly-gathering),
// they are recorded in Netlify Blobs (gsub/<subscription>) and added to "Weekly Gathering members".
// Older course payment links still map to their MailerLite groups so nothing is lost.
// Netlify environment variables: STRIPE_WEBHOOK_SECRET, MAILERLITE_API_KEY, ARCHIVE_PAYMENT_LINKS (comma separated plink_ ids)
import crypto from 'node:crypto';
import { admin, getIdentityConfig } from '@netlify/identity';
import { getStore } from '@netlify/blobs';

const OLD_GROUPS = {
  plink_1UcHsgS8QGR6JGvqaDyLkeyL: 'Grief course - full',
  plink_1UcHsiS8QGR6JGvqoUKcrUnT: 'Grief course - lessons only',
};
const ARCHIVE_GROUP = 'Archive of You members';
const GATHERING_GROUP = 'Weekly Gathering members';
const GATHERING_FOUNDING_GROUP = 'Weekly Gathering founding members';
const store = () => getStore({ name: 'archive-of-you', region: 'ap-southeast-2', consistency: 'strong' });
const ML = 'https://connect.mailerlite.com/api';

function validSignature(payload, header, secret) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const t = parts.t;
  const sigs = header.split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - Number(t)) > 600) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

async function ml(path, opts = {}) {
  const res = await fetch(ML + path, {
    ...opts,
    headers: { Authorization: `Bearer ${process.env.MAILERLITE_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json', ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`MailerLite ${path} ${res.status}: ${JSON.stringify(body)}`);
  return body;
}

async function groupId(name) {
  const found = await ml(`/groups?filter[name]=${encodeURIComponent(name)}&limit=25`);
  const g = (found.data || []).find((x) => x.name === name);
  if (g) return g.id;
  return (await ml('/groups', { method: 'POST', body: JSON.stringify({ name }) })).data.id;
}

async function addToGroup(email, name, group) {
  const id = await groupId(group);
  await ml('/subscribers', {
    method: 'POST',
    body: JSON.stringify({
      email,
      fields: { name: name.split(' ')[0] || '', last_name: name.split(' ').slice(1).join(' ') },
      groups: [id],
      status: 'active',
    }),
  });
}

async function grantArchive(email, name, sessionId) {
  try {
    await admin.createUser({
      email,
      password: crypto.randomBytes(32).toString('base64url'),
      data: {
        app_metadata: { roles: ['member'], product: 'archive-of-you', purchased_at: new Date().toISOString(), stripe_session: sessionId },
        user_metadata: { full_name: name },
      },
    });
  } catch (err) {
    // Someone who already has an account (a repeat purchase, or a tester) just gets a fresh key email.
    if (!/already|exist|registered/i.test(String(err && err.message))) throw err;
  }
  const cfg = getIdentityConfig();
  const res = await fetch(`${cfg.url}/recover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) throw new Error(`Identity recover ${res.status}`);
}

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const payload = await req.text();
  if (!validSignature(payload, req.headers.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET)) {
    return new Response('Invalid signature', { status: 400 });
  }
  const event = JSON.parse(payload);
  if (event.type === 'customer.subscription.deleted') {
    const sub = event.data.object;
    if ((sub.metadata || {}).product !== 'weekly-gathering') return new Response('Ignored', { status: 200 });
    const k = `gsub/${sub.id}`, cur = await store().get(k, { type: 'json' });
    if (cur) await store().setJSON(k, { ...cur, status: 'cancelled', ended: new Date().toISOString() });
    return new Response('OK', { status: 200 });
  }
  if (event.type !== 'checkout.session.completed') return new Response('Ignored', { status: 200 });

  const s = event.data.object;
  const email = s.customer_details && s.customer_details.email;
  const name = ((s.customer_details && s.customer_details.name) || '').trim();
  if (!email) return new Response('No email', { status: 200 });

  const archiveLinks = String(process.env.ARCHIVE_PAYMENT_LINKS || '').split(',').map((x) => x.trim()).filter(Boolean);
  try {
    if ((s.metadata || {}).product === 'weekly-gathering') {
      const tier = (s.metadata || {}).tier === 'founding' ? 'founding' : 'standard';
      await store().setJSON(`gsub/${s.subscription || s.id}`, { email: email.toLowerCase(), name, tier, status: 'active', at: new Date().toISOString(), subscription: s.subscription || '' });
      await addToGroup(email, name, tier === 'founding' ? GATHERING_FOUNDING_GROUP : GATHERING_GROUP);
      console.log('Gathering member added', tier);
      return new Response('OK', { status: 200 });
    }
    if (archiveLinks.includes(s.payment_link)) {
      if (s.payment_status && s.payment_status !== 'paid') return new Response('Not paid yet', { status: 200 });
      await grantArchive(email, name, s.id);
      await addToGroup(email, name, ARCHIVE_GROUP);
      console.log('Archive access granted', s.id);
      return new Response('OK', { status: 200 });
    }
    const group = OLD_GROUPS[s.payment_link];
    if (!group) return new Response('Not a course purchase', { status: 200 });
    await addToGroup(email, name, group);
    return new Response('OK', { status: 200 });
  } catch (err) {
    console.error(err);
    return new Response('Error', { status: 500 }); // Stripe will retry
  }
};

export const config = { path: '/api/stripe-webhook' };
