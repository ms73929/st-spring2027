// Request handling, separated from Netlify Blobs so it can be unit-tested
// with an in-memory store. `store` needs: get(key,{type:'json'}), setJSON, list({prefix}).
import { TEAMS, SLOTS, EMAIL_DOMAIN } from '../../public/config.js';

const GROUP_IDS = new Set(TEAMS.map((t) => t.id));
const SLOT_IDS = new Set(SLOTS.map((s) => s.id));
const VOTE_VALUES = new Set(['yes', 'ifneed']);
const EMAIL_RE = new RegExp(`^[^\\s@]+@${EMAIL_DOMAIN.replace(/\./g, '\\.')}$`, 'i');
const MAX_BODY_BYTES = 20_000;

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

const keyFor = (gid, email) => `${gid}/${encodeURIComponent(email)}`;

export async function handleGet(req, store) {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  const gid = new URL(req.url).searchParams.get('gid');
  if (!GROUP_IDS.has(gid)) return json({ error: 'Unknown team' }, 400);

  const { blobs } = await store.list({ prefix: `${gid}/` });
  const records = await Promise.all(blobs.map((b) => store.get(b.key, { type: 'json' })));
  const participants = records
    .filter(Boolean)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '') || a.email.localeCompare(b.email));
  return json({ participants });
}

export async function handleSave(req, store) {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: 'Request too large' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid JSON' }, 400); }
  if (!body || typeof body !== 'object') return json({ error: 'Invalid body' }, 400);

  const { gid } = body;
  if (!GROUP_IDS.has(gid)) return json({ error: 'Unknown team' }, 400);

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!name || name.length > 60) return json({ error: 'Name is required (60 characters max)' }, 400);
  if (email.length > 80 || !EMAIL_RE.test(email)) {
    return json({ error: `A valid @${EMAIL_DOMAIN} email is required` }, 400);
  }

  // Keep only known slots with known non-"no" values; unknown input is dropped.
  const votes = {};
  if (body.votes && typeof body.votes === 'object') {
    for (const [slot, v] of Object.entries(body.votes)) {
      if (SLOT_IDS.has(slot) && VOTE_VALUES.has(v)) votes[slot] = v;
    }
  }
  if (!Object.values(votes).includes('yes')) {
    return json({ error: 'Mark at least one slot as available' }, 400);
  }

  const key = keyFor(gid, email);
  const existing = await store.get(key, { type: 'json' });
  const now = new Date().toISOString();
  const participant = {
    name, email, votes,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await store.setJSON(key, participant);
  return json({ ok: true, participant });
}
