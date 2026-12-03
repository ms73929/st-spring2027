// The whole server side in one Netlify Function. Browser calls
//   /.netlify/functions/api?op=<operation>
// Operations: get-response (GET), save-response (POST), admin-responses (GET), admin-delete (POST).
// The handlers are exported so api.test.mjs can run them against an in-memory store.
import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { TEAMS, SLOTS, EMAIL_DOMAIN } from '../../public/config.js';

const GROUP_IDS = new Set(TEAMS.map((t) => t.id));
const SLOT_ORDER = new Map(SLOTS.map((s, i) => [s.id, i]));
const EMAIL_RE = new RegExp(`^[^\\s@]+@${EMAIL_DOMAIN.replace(/\./g, '\\.')}$`, 'i');
const MAX_BODY_BYTES = 20_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

const keyFor = (gid, email) => `${gid}/${encodeURIComponent(email)}`;
const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

async function readBody(req) {
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return { error: json({ error: 'Request too large' }, 413) };
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object') throw new Error('not an object');
    return { body };
  } catch {
    return { error: json({ error: 'Invalid JSON' }, 400) };
  }
}

// ---- participant endpoints ----

// One person's own entry: needs the team and the exact UVA email.
export async function handleGetOne(req, store) {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  const params = new URL(req.url).searchParams;
  const gid = params.get('gid');
  const email = norm(params.get('email'));
  if (!GROUP_IDS.has(gid)) return json({ error: 'Unknown team' }, 400);
  if (!EMAIL_RE.test(email)) return json({ error: `A valid @${EMAIL_DOMAIN} email is required` }, 400);
  const participant = await store.get(keyFor(gid, email), { type: 'json' });
  return json({ participant: participant || null });
}

export async function handleSave(req, store) {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const { body, error } = await readBody(req);
  if (error) return error;

  const { gid } = body;
  if (!GROUP_IDS.has(gid)) return json({ error: 'Unknown team' }, 400);

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = norm(body.email);
  if (!name || name.length > 60) return json({ error: 'Name is required (60 characters max)' }, 400);
  if (email.length > 80 || !EMAIL_RE.test(email)) {
    return json({ error: `A valid @${EMAIL_DOMAIN} email is required` }, 400);
  }

  // Keep only known slot ids, de-duplicated, in grid order.
  const slots = Array.isArray(body.slots)
    ? [...new Set(body.slots.filter((s) => typeof s === 'string' && SLOT_ORDER.has(s)))]
        .sort((a, b) => SLOT_ORDER.get(a) - SLOT_ORDER.get(b))
    : [];
  if (slots.length === 0) return json({ error: 'Mark at least one block as free' }, 400);

  const key = keyFor(gid, email);
  const existing = await store.get(key, { type: 'json' });
  const now = new Date().toISOString();
  const participant = { gid, name, email, slots, createdAt: existing?.createdAt || now, updatedAt: now };
  await store.setJSON(key, participant);
  return json({ ok: true, participant });
}

// ---- admin endpoints ----
// opts.adminCode comes from the ADMIN_CODE environment variable. If it is not set,
// admin access is off (there is no default code).
async function checkAdmin(req, { adminCode, failDelayMs = 400 } = {}) {
  if (!adminCode) return json({ error: 'Admin access is not configured on this site' }, 503);
  const given = req.headers.get('x-admin-code') || '';
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(String(adminCode)).digest();
  if (!timingSafeEqual(a, b)) {
    await sleep(failDelayMs); // slows down guessing
    return json({ error: 'Incorrect admin code' }, 401);
  }
  return null;
}

export async function handleAdminList(req, store, opts) {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  const denied = await checkAdmin(req, opts);
  if (denied) return denied;

  const { blobs } = await store.list();
  const records = await Promise.all(blobs.map((b) => store.get(b.key, { type: 'json' })));
  const participants = records.filter((r) => r && GROUP_IDS.has(r.gid) && Array.isArray(r.slots));
  return json({ participants });
}

export async function handleAdminDelete(req, store, opts) {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const denied = await checkAdmin(req, opts);
  if (denied) return denied;
  const { body, error } = await readBody(req);
  if (error) return error;
  const email = norm(body.email);
  if (!GROUP_IDS.has(body.gid) || !EMAIL_RE.test(email)) return json({ error: 'Unknown entry' }, 400);
  await store.delete(keyFor(body.gid, email));
  return json({ ok: true });
}

// ---- Netlify wiring ----
// Strong consistency so a person sees their own save (and the admin sees everyone's)
// immediately; the default is eventual (https://docs.netlify.com/build/data-and-storage/netlify-blobs).
// The "-v2" name keeps this data separate from the first version of the tool.
const responseStore = () => getStore({ name: 'team-scheduler-responses-v2', consistency: 'strong' });
const adminOpts = () => ({ adminCode: process.env.ADMIN_CODE });

export default async (req) => {
  const op = new URL(req.url).searchParams.get('op');
  switch (op) {
    case 'get-response': return handleGetOne(req, responseStore());
    case 'save-response': return handleSave(req, responseStore());
    case 'admin-responses': return handleAdminList(req, responseStore(), adminOpts());
    case 'admin-delete': return handleAdminDelete(req, responseStore(), adminOpts());
    default: return json({ error: 'Unknown operation' }, 404);
  }
};
