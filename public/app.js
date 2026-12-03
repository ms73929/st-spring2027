import { TEAMS, SLOTS, DAYS, EMAIL_DOMAIN, rangeLabel } from './config.js';

const API = '/.netlify/functions/api';
const SS_ADMIN = 'team-scheduler:admin';
const EMAIL_RE = new RegExp(`^[^\\s@]+@${EMAIL_DOMAIN.replace(/\./g, '\\.')}$`, 'i');

const $ = (id) => document.getElementById(id);
const teamLabel = (gid) => TEAMS.find((t) => t.id === gid)?.label || gid;
const SLOT_BY_ID = Object.fromEntries(SLOTS.map((s) => [s.id, s]));
const SLOTS_BY_DAY = Object.fromEntries(DAYS.map((d) => [d.id, SLOTS.filter((s) => s.dayId === d.id)]));
const ROWS = SLOTS_BY_DAY[DAYS[0].id].length;

// All user-supplied text (names, emails) is only ever put on the page with textContent.
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'type' || k === 'value' || k === 'checked' || k === 'name' || k === 'id') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat());
  return n;
}

/* ---------- status line (live region) ---------- */
function say(msg, kind = 'info') {
  const s = $('status');
  s.textContent = msg;
  s.className = msg ? `status-msg ${kind}` : 'status-msg';
}

/* ---------- network ---------- */
async function api(path, { method = 'GET', body, admin = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (admin) headers['x-admin-code'] = adminCode || '';
  const [op, qs] = path.split('?');
  const r = await fetch(`${API}?op=${op}${qs ? '&' + qs : ''}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `Request failed (${r.status})`), { status: r.status });
  return data;
}

/* ---------- tabs ---------- */
const TABS = ['mine', 'overlap', 'admin'];
const visibleTabs = () => TABS.filter((t) => !$(`tab-btn-${t}`).hidden);

function selectTab(name, focusTab = false) {
  TABS.forEach((t) => {
    const sel = t === name;
    const btn = $(`tab-btn-${t}`);
    btn.setAttribute('aria-selected', String(sel));
    btn.tabIndex = sel ? 0 : -1;
    $(`tab-${t}`).hidden = !sel;
  });
  if (focusTab) $(`tab-btn-${name}`).focus();
  if (name === 'overlap') renderOverlap();
  if (name === 'admin' && adminCode) refreshAdmin().then(renderRoster).catch(() => {});
}
$('tablist').addEventListener('click', (e) => {
  const b = e.target.closest('[role="tab"]');
  if (b) selectTab(b.id.replace('tab-btn-', ''));
});
$('tablist').addEventListener('keydown', (e) => {
  const tabs = visibleTabs();
  const cur = tabs.indexOf(document.activeElement.id.replace('tab-btn-', ''));
  if (cur < 0) return;
  const next = { ArrowRight: (cur + 1) % tabs.length, ArrowLeft: (cur + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  selectTab(tabs[next], true);
});

/* ---------- shared grid builder + keyboard navigation ---------- */
// Rows = 30-minute times, columns = days. Real table so row/column headers are announced.
function buildGrid(table, caption, makeCell) {
  table.replaceChildren(
    el('caption', { class: 'sr-only', text: caption }),
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col', class: 'corner', text: 'Time' }),
      DAYS.map((d) => el('th', { scope: 'col' }, el('span', { class: 'd-full', text: d.name }), el('span', { class: 'd-short', 'aria-hidden': 'true', text: d.name.slice(0, 3) }))))),
    el('tbody', {}, SLOTS_BY_DAY[DAYS[0].id].map((first, r) =>
      el('tr', { class: first.startMin % 60 === 0 ? 'hour-start' : '' },
        el('th', { scope: 'row', text: first.start }),
        DAYS.map((d, c) => el('td', {}, makeCell(SLOTS_BY_DAY[d.id][r], r, c)))))));
  resetRoving(table);
}

// Roving tabindex: one tab stop per grid, arrow keys move between cells.
function resetRoving(table) {
  const btns = [...table.querySelectorAll('.cell-btn')];
  btns.forEach((b, i) => { b.tabIndex = i === 0 ? 0 : -1; });
}
function attachRoving(table) {
  table.addEventListener('focusin', (e) => {
    const b = e.target.closest('.cell-btn');
    if (!b) return;
    table.querySelectorAll('.cell-btn').forEach((x) => { x.tabIndex = x === b ? 0 : -1; });
  });
  table.addEventListener('keydown', (e) => {
    const b = e.target.closest('.cell-btn');
    if (!b) return;
    let r = +b.dataset.row, c = +b.dataset.col;
    if (e.key === 'ArrowRight') c = Math.min(c + 1, DAYS.length - 1);
    else if (e.key === 'ArrowLeft') c = Math.max(c - 1, 0);
    else if (e.key === 'ArrowDown') r = Math.min(r + 1, ROWS - 1);
    else if (e.key === 'ArrowUp') r = Math.max(r - 1, 0);
    else if (e.key === 'Home') c = 0;
    else if (e.key === 'End') c = DAYS.length - 1;
    else return;
    e.preventDefault();
    table.querySelector(`.cell-btn[data-row="${r}"][data-col="${c}"]`)?.focus();
  });
}

/* ================= MY AVAILABILITY ================= */
const editor = { active: false, gid: null, email: null, avail: new Set(), dirty: false };
const editorGrid = $('editor-grid');
attachRoving(editorGrid);

function buildIdentityControls() {
  $('team-radios').replaceChildren(...TEAMS.map((t) =>
    el('label', {}, el('input', { type: 'radio', name: 'team', value: t.id }), t.label)));
  $('qf-days').replaceChildren(...DAYS.map((d) => el('div', { class: 'qf-day' },
    el('span', { class: 'qf-name', text: d.name }),
    el('button', { type: 'button', class: 'qf-btn qf-free', 'data-day': d.id, 'data-free': '1', 'aria-label': `Mark all of ${d.name} free`, text: 'Free' }),
    el('button', { type: 'button', class: 'qf-btn qf-busy', 'data-day': d.id, 'data-free': '0', 'aria-label': `Mark all of ${d.name} busy`, text: 'Busy' }))));
}

function setDirty(v) {
  editor.dirty = v;
  $('unsaved-flag').hidden = !v;
  if (v) $('saved-flag').hidden = true;
}
window.addEventListener('beforeunload', (e) => { if (editor.dirty) { e.preventDefault(); e.returnValue = ''; } });

function renderEditorCell(b) {
  const slot = SLOT_BY_ID[b.dataset.slot];
  const free = editor.avail.has(slot.id);
  b.classList.toggle('available', free);
  b.textContent = free ? 'Free' : 'Busy';
  b.setAttribute('aria-label', `${slot.day} ${slot.time}: ${free ? 'free' : 'busy'}`);
}
function setCell(b, free) {
  const id = b.dataset.slot;
  if (editor.avail.has(id) === free) return;
  if (free) editor.avail.add(id); else editor.avail.delete(id);
  renderEditorCell(b);
  setDirty(true);
}
function syncEditorGrid() {
  editorGrid.querySelectorAll('.cell-btn').forEach(renderEditorCell);
}

function drawEditorGrid() {
  buildGrid(editorGrid, 'Availability, 30-minute blocks by day. Each button switches one block between free and busy.', (slot, r, c) => {
    const b = el('button', { type: 'button', class: 'cell-btn', 'data-slot': slot.id, 'data-row': r, 'data-col': c });
    renderEditorCell(b);
    return b;
  });
}

// Mouse/pen: press and drag to paint. Touch and keyboard: activate toggles one block.
let dragging = false, dragValue = false, suppressClick = false;
editorGrid.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' || e.button !== 0) return;
  const b = e.target.closest('.cell-btn');
  if (!b) return;
  e.preventDefault();
  dragging = true; suppressClick = true;
  dragValue = !editor.avail.has(b.dataset.slot);
  setCell(b, dragValue);
  b.focus();
});
editorGrid.addEventListener('pointerover', (e) => {
  if (!dragging) return;
  const b = e.target.closest('.cell-btn');
  if (b) setCell(b, dragValue);
});
const endDrag = () => { if (dragging) { dragging = false; setTimeout(() => { suppressClick = false; }, 0); } };
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);
editorGrid.addEventListener('click', (e) => {
  if (suppressClick) return;
  const b = e.target.closest('.cell-btn');
  if (b) setCell(b, !editor.avail.has(b.dataset.slot));
});

// Quick fill: one day at a time.
$('qf-days').addEventListener('click', (e) => {
  const b = e.target.closest('.qf-btn');
  if (!b || !editor.active) return;
  const day = DAYS.find((d) => d.id === b.dataset.day);
  const free = b.dataset.free === '1';
  SLOTS_BY_DAY[day.id].forEach((s) => (free ? editor.avail.add(s.id) : editor.avail.delete(s.id)));
  syncEditorGrid();
  setDirty(true);
  say(`${day.name}: all blocks marked ${free ? 'free' : 'busy'}. Remember to save.`);
});

function identityFields() {
  return {
    name: $('name-input').value.trim(),
    email: $('email-input').value.trim().toLowerCase(),
    gid: document.querySelector('input[name="team"]:checked')?.value || null,
  };
}
function setIdentityError(msg, ...invalid) {
  $('identity-error').textContent = msg;
  ['name-input', 'email-input'].forEach((id) => $(id).setAttribute('aria-invalid', String(invalid.includes(id))));
}
['name-input', 'email-input'].forEach((id) => $(id).addEventListener('input', () => setIdentityError('')));
$('team-radios').addEventListener('change', () => setIdentityError(''));

function lockIdentity(locked) {
  $('email-input').disabled = locked;
  document.querySelectorAll('input[name="team"]').forEach((r) => { r.disabled = locked; });
  $('load-entry-btn').hidden = locked;
  $('start-over-btn').hidden = !locked;
}

function openEditor({ gid, email, name, slots, existing, asAdmin }) {
  editor.active = true; editor.gid = gid; editor.email = email;
  editor.avail = new Set((slots || []).filter((id) => SLOT_BY_ID[id]));
  $('name-input').value = name;
  $('email-input').value = email;
  const radio = document.querySelector(`input[name="team"][value="${gid}"]`);
  if (radio) radio.checked = true;
  lockIdentity(true);
  setIdentityError('');
  $('editor-heading').textContent = `Availability for ${name} (${teamLabel(gid)})`;
  $('editor-subheading').textContent = asAdmin
    ? 'You are editing this response as an admin.'
    : existing ? 'Your saved availability is loaded. Changes are not saved until you select Save my availability.'
               : 'New response. Every block starts as Busy until you mark it Free.';
  $('editor-card').hidden = false;
  $('saved-flag').hidden = true;
  setDirty(false);
  drawEditorGrid();
}

$('load-entry-btn').addEventListener('click', async () => {
  const { name, email, gid } = identityFields();
  if (!name) return setIdentityError('Enter your full name.', 'name-input'), $('name-input').focus();
  if (!EMAIL_RE.test(email)) return setIdentityError(`Enter a valid @${EMAIL_DOMAIN} email address.`, 'email-input'), $('email-input').focus();
  if (!gid) return setIdentityError('Choose your project team.'), document.querySelector('input[name="team"]').focus();
  const btn = $('load-entry-btn');
  btn.setAttribute('aria-disabled', 'true'); btn.textContent = 'Loading…';
  try {
    const { participant } = await api(`get-response?gid=${encodeURIComponent(gid)}&email=${encodeURIComponent(email)}`);
    openEditor({ gid, email, name: participant?.name || name, slots: participant?.slots, existing: !!participant });
    say(participant ? 'Loaded your saved availability.' : 'Started a new response.');
    $('editor-heading').focus();
  } catch (err) {
    say(`Could not load: ${err.message}`, 'error');
  } finally {
    btn.removeAttribute('aria-disabled'); btn.textContent = 'Load my grid';
  }
});

$('start-over-btn').addEventListener('click', () => {
  if (editor.dirty && !window.confirm('You have unsaved changes. Discard them?')) return;
  editor.active = false; editor.dirty = false; editor.avail = new Set();
  $('editor-card').hidden = true;
  lockIdentity(false);
  setDirty(false);
  say('');
  $('email-input').focus();
});

$('save-entry-btn').addEventListener('click', async () => {
  if (!editor.active) return;
  const name = $('name-input').value.trim();
  if (!name) { say('Enter your full name before saving.', 'error'); $('name-input').focus(); return; }
  if (editor.avail.size === 0) { say('Mark at least one block as Free before saving.', 'error'); return; }
  const btn = $('save-entry-btn');
  btn.setAttribute('aria-disabled', 'true'); btn.textContent = 'Saving…';
  try {
    const { participant } = await api('save-response', { method: 'POST', body: { gid: editor.gid, name, email: editor.email, slots: [...editor.avail] } });
    setDirty(false);
    const flag = $('saved-flag');
    flag.textContent = `Saved at ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    flag.hidden = false;
    $('editor-heading').textContent = `Availability for ${participant.name} (${teamLabel(editor.gid)})`;
    say(`Saved ${participant.slots.length} free blocks for ${participant.name}.`);
  } catch (err) {
    say(`Could not save: ${err.message}. Your changes are still on this page; try again.`, 'error');
  } finally {
    btn.removeAttribute('aria-disabled'); btn.textContent = 'Save my availability';
  }
});

/* ================= ADMIN ================= */
let adminCode = null;
let adminRows = [];
const sort = { key: 'gid', dir: 'asc' };

const storedCode = () => { try { return sessionStorage.getItem(SS_ADMIN); } catch { return null; } };
const storeCode = (c) => { try { c ? sessionStorage.setItem(SS_ADMIN, c) : sessionStorage.removeItem(SS_ADMIN); } catch { /* ignore */ } };

async function refreshAdmin() {
  try {
    adminRows = (await api('admin-responses', { admin: true })).participants;
  } catch (err) {
    if (err.status === 401) lockAdmin('Admin session ended. Enter the code again.');
    throw err;
  }
}

function showAdmin(on) {
  $('admin-gate-card').hidden = on;
  $('admin-panel').hidden = !on;
  $('tab-btn-overlap').hidden = !on;
}

async function unlock(code, silent = false) {
  adminCode = code;
  try {
    await refreshAdmin();
  } catch (err) {
    adminCode = null;
    if (!silent) $('admin-error').textContent = err.status === 401 ? 'That code is not correct.' : err.message;
    return false;
  }
  storeCode(code);
  $('admin-error').textContent = '';
  $('admin-code-input').value = '';
  showAdmin(true);
  renderRoster();
  say('Admin view unlocked.');
  return true;
}

function lockAdmin(msg) {
  adminCode = null; adminRows = []; storeCode(null);
  showAdmin(false);
  if (!$('tab-overlap').hidden) selectTab('admin');
  if (msg) $('admin-error').textContent = msg;
}

$('admin-login-btn').addEventListener('click', async () => {
  const code = $('admin-code-input').value;
  if (!code) { $('admin-error').textContent = 'Enter the admin code.'; return; }
  const btn = $('admin-login-btn');
  btn.setAttribute('aria-disabled', 'true');
  await unlock(code);
  btn.removeAttribute('aria-disabled');
  if (adminCode) $('admin-team-filter').focus(); else $('admin-code-input').focus();
});
$('admin-code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('admin-login-btn').click(); });
$('admin-lock-btn').addEventListener('click', () => { lockAdmin(''); say('Admin view locked.'); $('admin-code-input').focus(); });
$('admin-refresh-btn').addEventListener('click', async () => {
  try { await refreshAdmin(); renderRoster(); say('Responses refreshed.'); } catch (err) { say(`Could not refresh: ${err.message}`, 'error'); }
});
$('admin-team-filter').addEventListener('change', renderRoster);

const SORT_NAMES = { gid: 'project team', name: 'name', updatedAt: 'last updated', count: 'free blocks' };
function sortedRows() {
  const filter = $('admin-team-filter').value;
  const teamIdx = (g) => TEAMS.findIndex((t) => t.id === g);
  const by = {
    gid: (a, b) => teamIdx(a.gid) - teamIdx(b.gid),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    updatedAt: (a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''),
    count: (a, b) => a.slots.length - b.slots.length,
  };
  const dir = sort.dir === 'asc' ? 1 : -1;
  return adminRows
    .filter((r) => filter === 'all' || r.gid === filter)
    .sort((a, b) => dir * by[sort.key](a, b) || by.gid(a, b) || by.name(a, b));
}

function renderRoster() {
  const rows = sortedRows();
  // summary (always across all teams)
  const counts = TEAMS.map((t) => `${t.label}: ${adminRows.filter((r) => r.gid === t.id).length}`).join(' · ');
  const unique = new Set(adminRows.map((r) => r.email)).size;
  $('admin-summary').textContent = `${adminRows.length} responses from ${unique} people. ${counts}.`;

  // headers
  document.querySelectorAll('#roster-table th[data-key]').forEach((th) => {
    const on = th.dataset.key === sort.key;
    th.setAttribute('aria-sort', on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    th.querySelector('.sort-ind').textContent = on ? (sort.dir === 'asc' ? '▲' : '▼') : '';
  });

  const body = $('roster-body');
  if (rows.length === 0) {
    body.replaceChildren(el('tr', {}, el('td', { colspan: '6', text: 'No responses yet.' })));
    return;
  }
  body.replaceChildren(...rows.map((r) => el('tr', {},
    el('td', {}, el('span', { class: 'team-chip', text: teamLabel(r.gid) })),
    el('td', { text: r.name }),
    el('td', { text: r.email }),
    el('td', { text: r.updatedAt ? new Date(r.updatedAt).toLocaleString() : '' }),
    el('td', { text: `${r.slots.length} of ${SLOTS.length}` }),
    el('td', { class: 'actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', 'data-act': 'edit', 'data-gid': r.gid, 'data-email': r.email, 'aria-label': `Edit availability for ${r.name}, ${teamLabel(r.gid)}`, text: 'Edit' }),
      el('button', { type: 'button', class: 'btn btn-danger', 'data-act': 'delete', 'data-gid': r.gid, 'data-email': r.email, 'aria-label': `Delete response for ${r.name}, ${teamLabel(r.gid)}`, text: 'Delete' })))));
}

$('roster-table').addEventListener('click', async (e) => {
  const s = e.target.closest('.sort-btn');
  if (s) {
    const key = s.dataset.sort;
    sort.dir = sort.key === key && sort.dir === 'asc' ? 'desc' : 'asc';
    sort.key = key;
    renderRoster();
    say(`Sorted by ${SORT_NAMES[key]}, ${sort.dir === 'asc' ? 'ascending' : 'descending'}.`);
    document.querySelector(`.sort-btn[data-sort="${key}"]`).focus();
    return;
  }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const row = adminRows.find((r) => r.gid === b.dataset.gid && r.email === b.dataset.email);
  if (!row) return;
  if (b.dataset.act === 'edit') {
    if (editor.dirty && !window.confirm('You have unsaved changes on the My availability tab. Discard them?')) return;
    openEditor({ gid: row.gid, email: row.email, name: row.name, slots: row.slots, existing: true, asAdmin: true });
    selectTab('mine');
    $('editor-heading').focus();
  } else if (b.dataset.act === 'delete') {
    if (!window.confirm(`Delete ${row.name}'s ${teamLabel(row.gid)} response? This cannot be undone.`)) return;
    try {
      await api('admin-delete', { method: 'POST', admin: true, body: { gid: row.gid, email: row.email } });
      await refreshAdmin();
      renderRoster();
      say(`Deleted ${row.name}'s ${teamLabel(row.gid)} response.`);
      $('admin-team-filter').focus();
    } catch (err) {
      say(`Could not delete: ${err.message}`, 'error');
    }
  }
});

/* ================= TEAM OVERLAP (admin) ================= */
const ov = { team: 'all', excluded: new Set(), selectedSlot: null };
const ovGrid = $('ov-grid');
attachRoving(ovGrid);

// "All teams": a person on several teams counts once (their most recent response).
function overlapEntries() {
  const rows = ov.team === 'all'
    ? [...adminRows.reduce((m, r) => {
        const prev = m.get(r.email);
        if (!prev || (r.updatedAt || '') > (prev.updatedAt || '')) m.set(r.email, r);
        return m;
      }, new Map()).values()]
    : adminRows.filter((r) => r.gid === ov.team);
  return rows
    .map((r) => ({
      name: r.name, email: r.email,
      teams: adminRows.filter((x) => x.email === r.email).map((x) => teamLabel(x.gid)),
      set: new Set(r.slots),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

async function renderOverlap() {
  if (!adminCode) return;
  try { await refreshAdmin(); } catch { return; }
  drawPeople();
  drawOverlap();
}

function fillOverlapSelects() {
  const opts = (allLabel) => [el('option', { value: 'all', text: allLabel }), ...TEAMS.map((t) => el('option', { value: t.id, text: t.label }))];
  $('ov-team').replaceChildren(...opts('All teams (whole group)'));
  $('admin-team-filter').replaceChildren(...opts('All teams'));
}

function drawPeople() {
  const entries = overlapEntries();
  const box = $('ov-people');
  if (entries.length === 0) { box.replaceChildren(el('span', { class: 'muted', text: 'No responses yet.' })); return; }
  box.replaceChildren(...entries.map((p) => {
    const cb = el('input', { type: 'checkbox', value: p.email });
    cb.checked = !ov.excluded.has(p.email);
    return el('label', {}, cb, ov.team === 'all' ? `${p.name} (${p.teams.join(', ')})` : p.name);
  }));
}

function windowsFor(included, k) {
  const out = [];
  DAYS.forEach((d) => {
    const daySlots = SLOTS_BY_DAY[d.id];
    for (let i = 0; i + k <= daySlots.length; i++) {
      const win = daySlots.slice(i, i + k);
      const free = included.filter((p) => win.every((s) => p.set.has(s.id)));
      if (free.length) out.push({ day: d, first: win[0], last: win[k - 1], free, order: out.length });
    }
  });
  return out.sort((a, b) => b.free.length - a.free.length || a.order - b.order);
}

function drawOverlap() {
  const all = overlapEntries();
  const included = all.filter((p) => !ov.excluded.has(p.email));
  const n = included.length;
  const k = +$('ov-length').value;
  const lengthText = $('ov-length').selectedOptions[0].textContent;

  $('ov-note').textContent = `${n} of ${all.length} ${all.length === 1 ? 'person' : 'people'} included.` +
    (ov.team === 'all' ? ' People on more than one team are counted once.' : '');
  $('ov-results-heading').textContent = `Best times for a ${lengthText} meeting`;

  // grid of per-block counts
  const count = (id) => included.filter((p) => p.set.has(id)).length;
  buildGrid(ovGrid, 'Number of people free in each 30-minute block, by day.', (slot, r, c) => {
    const cnt = count(slot.id);
    const bin = cnt === 0 || n === 0 ? '' : String(Math.ceil((cnt / n) * 4));
    const b = el('button', {
      type: 'button', class: `cell-btn heat${bin ? '-' + bin : ''}`,
      'data-slot': slot.id, 'data-row': r, 'data-col': c,
      'aria-label': `${slot.day} ${slot.time}: ${cnt} of ${n} free`,
      text: cnt ? String(cnt) : '–',
    });
    return b;
  });
  $('slot-detail').textContent = '';

  // best windows
  const list = $('ov-results');
  if (n === 0) { list.replaceChildren(el('li', { text: 'No responses in this selection yet.' })); return; }
  const wins = windowsFor(included, k).slice(0, 12);
  list.replaceChildren(...wins.map((w) => {
    const missing = included.filter((p) => !w.free.includes(p)).map((p) => p.name);
    const who = w.free.length === n ? `Everyone free (${n} of ${n})`
      : `${w.free.length} of ${n} free. Not free: ${missing.join(', ')}`;
    return el('li', {}, el('span', { class: 'when', text: `${w.day.name} ${rangeLabel(w.first, w.last)}` }), el('span', { class: 'who', text: who }));
  }));
}

$('ov-team').addEventListener('change', () => { ov.team = $('ov-team').value; ov.excluded.clear(); drawPeople(); drawOverlap(); });
$('ov-length').addEventListener('change', drawOverlap);
$('ov-people').addEventListener('change', (e) => {
  const cb = e.target.closest('input[type="checkbox"]');
  if (!cb) return;
  if (cb.checked) ov.excluded.delete(cb.value); else ov.excluded.add(cb.value);
  drawOverlap();
});
ovGrid.addEventListener('click', (e) => {
  const b = e.target.closest('.cell-btn');
  if (!b) return;
  const slot = SLOT_BY_ID[b.dataset.slot];
  const included = overlapEntries().filter((p) => !ov.excluded.has(p.email));
  const free = included.filter((p) => p.set.has(slot.id)).map((p) => p.name);
  const busy = included.filter((p) => !p.set.has(slot.id)).map((p) => p.name);
  ovGrid.querySelectorAll('.selected').forEach((x) => x.classList.remove('selected'));
  b.classList.add('selected');
  $('slot-detail').textContent = `${slot.day} ${slot.time}. Free (${free.length}): ${free.join(', ') || 'no one'}. Busy (${busy.length}): ${busy.join(', ') || 'no one'}.`;
});

/* ================= boot ================= */
buildIdentityControls();
fillOverlapSelects();
selectTab('mine');
const saved = storedCode();
if (saved) unlock(saved, true);
