import test from 'node:test';
import assert from 'node:assert/strict';
import { handleGet, handleSave } from '../netlify/lib/handlers.mjs';

function memStore() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async list({ prefix }) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
}
const post = (body) => new Request('http://x/save', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
const get = (gid) => new Request(`http://x/get?gid=${gid}`);
const ok = { gid: 'captioning', name: 'Ada L', email: 'Ada@virginia.edu', votes: { 'mon-9': 'yes', 'fri-14': 'ifneed' } };

test('saves, lowercases email, round-trips', async () => {
  const s = memStore();
  assert.equal((await handleSave(post(ok), s)).status, 200);
  const { participants } = await (await handleGet(get('captioning'), s)).json();
  assert.equal(participants.length, 1);
  assert.equal(participants[0].email, 'ada@virginia.edu');
  assert.deepEqual(participants[0].votes, ok.votes);
});

test('upsert by email keeps createdAt, replaces votes', async () => {
  const s = memStore();
  await handleSave(post(ok), s);
  const first = (await (await handleGet(get('captioning'), s)).json()).participants[0];
  await handleSave(post({ ...ok, email: 'ADA@virginia.edu', votes: { 'tue-10': 'yes' } }), s);
  const { participants } = await (await handleGet(get('captioning'), s)).json();
  assert.equal(participants.length, 1);
  assert.equal(participants[0].createdAt, first.createdAt);
  assert.deepEqual(participants[0].votes, { 'tue-10': 'yes' });
});

test('teams are isolated', async () => {
  const s = memStore();
  await handleSave(post(ok), s);
  const { participants } = await (await handleGet(get('pressbooks'), s)).json();
  assert.equal(participants.length, 0);
});

test('rejects bad input', async () => {
  const s = memStore();
  const bad = async (o, status) => assert.equal((await handleSave(post(o), s)).status, status, JSON.stringify(o));
  await bad({ ...ok, gid: 'nope' }, 400);
  await bad({ ...ok, email: 'a@gmail.com' }, 400);
  await bad({ ...ok, email: 'a@virginia.edu.evil.com' }, 400);
  await bad({ ...ok, name: '   ' }, 400);
  await bad({ ...ok, votes: { 'sat-9': 'yes' } }, 400);          // unknown slot dropped -> no yes
  await bad({ ...ok, votes: { 'mon-9': 'ifneed' } }, 400);        // needs >=1 yes
  await bad('{not json', 400);
  await bad({ ...ok, name: 'x'.repeat(30000) }, 413);
  assert.equal((await handleSave(new Request('http://x', { method: 'GET' }), s)).status, 405);
  assert.equal((await handleGet(get('bogus'), s)).status, 400);
});

test('drops unknown slots and "no" values, ignores __proto__ tricks', async () => {
  const s = memStore();
  await handleSave(post(`{"gid":"documents","name":"B","email":"b@virginia.edu","votes":{"mon-9":"yes","mon-10":"no","zzz":"yes","__proto__":"yes"}}`), s);
  const { participants } = await (await handleGet(get('documents'), s)).json();
  assert.deepEqual(participants[0].votes, { 'mon-9': 'yes' });
});
