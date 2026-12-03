import test from 'node:test';
import assert from 'node:assert/strict';
import { handleGetOne, handleSave, handleAdminList, handleAdminDelete } from '../netlify/lib/handlers.mjs';
import { SLOTS, rangeLabel } from '../public/config.js';

function memStore() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = '' } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
}
const post = (body, headers = {}) => new Request('http://x/save', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
const getOne = (gid, email) => new Request(`http://x/get?gid=${gid}&email=${encodeURIComponent(email)}`);
const adminGet = (code) => new Request('http://x/admin', { headers: code ? { 'x-admin-code': code } : {} });
const ADMIN = { adminCode: 'right-code', failDelayMs: 0 };
const ok = { gid: 'captioning', name: 'Ada L', email: 'Ada@virginia.edu', slots: ['mon-0900', 'fri-1430', 'mon-0830'] };

test('slot grid: 5 days x 16 half-hour slots, 8:00 AM to 4:00 PM, Wednesday included', () => {
  assert.equal(SLOTS.length, 80);
  const mon = SLOTS.filter((s) => s.dayId === 'mon');
  assert.equal(mon.length, 16);
  assert.equal(mon[0].id, 'mon-0800');
  assert.equal(mon[0].start, '8:00 AM');
  assert.equal(mon[0].time, '8:00–8:30 AM');
  assert.equal(mon[7].time, '11:30 AM–12:00 PM');
  assert.equal(mon[8].time, '12:00–12:30 PM');
  assert.equal(mon[15].id, 'mon-1530');
  assert.equal(mon[15].time, '3:30–4:00 PM');
  assert.ok(SLOTS.some((s) => s.id === 'wed-1000'));
  assert.equal(rangeLabel(mon[2], mon[3]), '9:00–10:00 AM');
});

test('saves, lowercases email, sorts slots, reads back one entry', async () => {
  const s = memStore();
  const r = await handleSave(post(ok), s);
  assert.equal(r.status, 200);
  const { participant } = await (await handleGetOne(getOne('captioning', 'ADA@virginia.edu'), s)).json();
  assert.equal(participant.email, 'ada@virginia.edu');
  assert.equal(participant.gid, 'captioning');
  assert.deepEqual(participant.slots, ['mon-0830', 'mon-0900', 'fri-1430']);
});

test('upsert by email keeps createdAt, replaces slots', async () => {
  const s = memStore();
  await handleSave(post(ok), s);
  const first = (await (await handleGetOne(getOne('captioning', 'ada@virginia.edu'), s)).json()).participant;
  await handleSave(post({ ...ok, email: 'ADA@virginia.edu', slots: ['wed-1000'] }), s);
  const next = (await (await handleGetOne(getOne('captioning', 'ada@virginia.edu'), s)).json()).participant;
  assert.equal(next.createdAt, first.createdAt);
  assert.deepEqual(next.slots, ['wed-1000']);
});

test('same person can respond for two teams; entries are separate', async () => {
  const s = memStore();
  await handleSave(post(ok), s);
  await handleSave(post({ ...ok, gid: 'pressbooks', slots: ['tue-1100'] }), s);
  const a = (await (await handleGetOne(getOne('captioning', ok.email), s)).json()).participant;
  const b = (await (await handleGetOne(getOne('pressbooks', ok.email), s)).json()).participant;
  const c = (await (await handleGetOne(getOne('documents', ok.email), s)).json()).participant;
  assert.equal(a.slots.length, 3);
  assert.deepEqual(b.slots, ['tue-1100']);
  assert.equal(c, null);
});

test('rejects bad input', async () => {
  const s = memStore();
  const bad = async (o, status) => assert.equal((await handleSave(post(o), s)).status, status, JSON.stringify(o));
  await bad({ ...ok, gid: 'nope' }, 400);
  await bad({ ...ok, email: 'a@gmail.com' }, 400);
  await bad({ ...ok, email: 'a@virginia.edu.evil.com' }, 400);
  await bad({ ...ok, name: '   ' }, 400);
  await bad({ ...ok, slots: [] }, 400);
  await bad({ ...ok, slots: 'mon-0900' }, 400);
  await bad({ ...ok, slots: ['sat-0900'] }, 400);
  await bad({ ...ok, slots: ['mon-9'] }, 400);
  await bad({ ...ok, slots: ['mon-1600'] }, 400);
  await bad({ ...ok, slots: ['mon-0730'] }, 400);
  await bad({ ...ok, slots: ['__proto__', 5, null] }, 400);
  await bad('{not json', 400);
  await bad({ ...ok, name: 'x'.repeat(30000) }, 413);
  assert.equal((await handleSave(new Request('http://x', { method: 'GET' }), s)).status, 405);
  assert.equal((await handleGetOne(getOne('bogus', ok.email), s)).status, 400);
  assert.equal((await handleGetOne(getOne('captioning', 'x@gmail.com'), s)).status, 400);
});

test('drops unknown slots and duplicates, keeps the valid ones', async () => {
  const s = memStore();
  await handleSave(post({ ...ok, slots: ['mon-0900', 'mon-0900', 'zzz', 'thu-1330'] }), s);
  const { participant } = await (await handleGetOne(getOne('captioning', ok.email), s)).json();
  assert.deepEqual(participant.slots, ['mon-0900', 'thu-1330']);
});

test('admin list: off without a configured code, 401 for wrong code, no code in URL', async () => {
  const s = memStore();
  await handleSave(post(ok), s);
  assert.equal((await handleAdminList(adminGet('anything'), s, { adminCode: undefined })).status, 503);
  assert.equal((await handleAdminList(adminGet('anything'), s, { adminCode: '' })).status, 503);
  assert.equal((await handleAdminList(adminGet('wrong'), s, ADMIN)).status, 401);
  assert.equal((await handleAdminList(adminGet(''), s, ADMIN)).status, 401);
  assert.equal((await handleAdminList(new Request('http://x/admin?code=right-code'), s, ADMIN)).status, 401);
  assert.equal((await handleAdminList(new Request('http://x/admin', { method: 'POST', headers: { 'x-admin-code': 'right-code' } }), s, ADMIN)).status, 405);
});

test('admin list returns every team; ignores records from the old format', async () => {
  const s = memStore();
  await handleSave(post(ok), s);
  await handleSave(post({ ...ok, gid: 'documents', email: 'bo@virginia.edu', name: 'Bo', slots: ['tue-0800'] }), s);
  await s.setJSON('captioning/old', { name: 'Old', votes: { 'mon-9': 'yes' } });
  const res = await handleAdminList(adminGet('right-code'), s, ADMIN);
  assert.equal(res.status, 200);
  const { participants } = await res.json();
  assert.equal(participants.length, 2);
  assert.deepEqual(participants.map((p) => p.gid).sort(), ['captioning', 'documents']);
});

test('admin delete needs the code, then removes only that entry', async () => {
  const s = memStore();
  await handleSave(post(ok), s);
  await handleSave(post({ ...ok, gid: 'pressbooks' }), s);
  const del = (code) => handleAdminDelete(post({ gid: 'captioning', email: 'ada@virginia.edu' }, code ? { 'x-admin-code': code } : {}), s, ADMIN);
  assert.equal((await del('')).status, 401);
  assert.equal((await del('wrong')).status, 401);
  assert.equal((await handleGetOne(getOne('captioning', ok.email), s).then((r) => r.json())).participant.slots.length, 3);
  assert.equal((await del('right-code')).status, 200);
  assert.equal((await handleGetOne(getOne('captioning', ok.email), s).then((r) => r.json())).participant, null);
  assert.ok((await handleGetOne(getOne('pressbooks', ok.email), s).then((r) => r.json())).participant);
  assert.equal((await handleAdminDelete(post({ gid: 'nope', email: 'a@virginia.edu' }, { 'x-admin-code': 'right-code' }), s, ADMIN)).status, 400);
});
