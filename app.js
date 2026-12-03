import { TEAMS, SLOTS, DAYS, MIN_RESPONSES, EMAIL_DOMAIN } from './config.js';

const API = '/.netlify/functions';
const LS_PREFIX = 'team-scheduler:v1:';
const LABEL = { yes: 'available', ifneed: 'if needed', no: 'unavailable' };
const SYMBOL = { yes: '✓', ifneed: '~', no: '' };
const AVATARS = [
  ['#C8CBD2', '#232D4B'], ['#F9DCBF', '#7a3d00'], ['#BFE7F7', '#005f8a'], ['#C9F2F4', '#0d585c'],
  ['#D8EED1', '#1a3a10'], ['#FBCFDA', '#8b1a35'], ['#dde0f5', '#2d3a8a'],
];
const EMAIL_RE = new RegExp(`^[^\\s@]+@${EMAIL_DOMAIN.replace(/\./g, '\\.')}$`, 'i');

const byId = Object.fromEntries(TEAMS.map((t) => [t.id, t]));
const state = {};
const $ = (id) => document.getElementById(id);

/* ---------- helpers ---------- */
// All user-supplied text (names, emails, comments) goes through esc() before it
// touches innerHTML.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isValidEmail = (v) => EMAIL_RE.test((v || '').trim());
const cycle = (v) => (v === 'yes' ? 'ifneed' : v === 'ifneed' ? 'no' : 'yes');
const initials = (n) => (n || '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';

const lsKey = (gid) => LS_PREFIX + gid;
function saveMyRecord(gid, rec) { try { localStorage.setItem(lsKey(gid), JSON.stringify(rec)); } catch { /* storage unavailable */ } }
function loadMyRecord(gid) { try { return JSON.parse(localStorage.getItem(lsKey(gid))); } catch { return null; } }
function clearMyRecord(gid) { try { localStorage.removeItem(lsKey(gid)); } catch { /* ignore */ } }

let toastTimer;
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 6000);
}

/* ---------- network ---------- */
async function fetchResponses(gid) {
  const r = await fetch(`${API}/get-responses?gid=${encodeURIComponent(gid)}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()).participants || [];
}
async function postResponse(gid, rec) {
  const r = await fetch(`${API}/save-response`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gid, ...rec }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d.participant;
}

/* ---------- state ---------- */
function newState() {
  return { participants: [], myIndex: -1, votes: {}, nameDraft: '', emailDraft: '',
           dirty: false, saving: false, justSubmitted: false, loadError: false };
}

// Merge server data into state. Unsaved edits (dirty) are never overwritten.
function applyServer(gid, participants) {
  const s = state[gid];
  s.participants = participants;
  const local = loadMyRecord(gid);
  const email = (local?.email || '').toLowerCase();
  s.myIndex = email ? participants.findIndex((p) => (p.email || '').toLowerCase() === email) : -1;
  if (s.dirty) return;
  const src = s.myIndex >= 0 ? participants[s.myIndex] : local;
  if (src) {
    s.votes = { ...(src.votes || {}) };
    s.nameDraft = src.name || '';
    s.emailDraft = src.email || '';
  }
}

async function refresh(gid) {
  const s = state[gid];
  try {
    applyServer(gid, await fetchResponses(gid));
    s.loadError = false;
  } catch (e) {
    console.warn('Could not load responses for', gid, e);
    s.loadError = true;
    applyServer(gid, s.participants);
  }
}

const votesOf = (gid, i) => (i === state[gid].myIndex ? state[gid].votes : state[gid].participants[i].votes || {});

function scoreSlot(gid, sid) {
  let yes = 0, ifneed = 0;
  state[gid].participants.forEach((_, i) => {
    const v = votesOf(gid, i)[sid];
    if (v === 'yes') yes++; else if (v === 'ifneed') ifneed++;
  });
  return { yes, ifneed, total: yes + ifneed * 0.5 };
}

function canSubmit(gid) {
  const s = state[gid];
  const hasYes = Object.values(s.votes).includes('yes');
  if (s.myIndex >= 0) {
    return hasYes
      ? { ok: true, hint: 'Update your votes above, then save' }
      : { ok: false, hint: 'Mark at least one slot as available (✓) to save changes' };
  }
  const hasName = s.nameDraft.trim().length > 0;
  const hasEmail = isValidEmail(s.emailDraft);
  if (!hasName && !hasEmail) return { ok: false, hint: 'Enter your name and UVA email above to vote' };
  if (!hasName) return { ok: false, hint: 'Please enter your full name' };
  if (!hasEmail) return { ok: false, hint: `Please enter a valid @${EMAIL_DOMAIN} email` };
  if (!hasYes) return { ok: false, hint: 'Mark at least one slot as available (✓) to submit' };
  return { ok: true, hint: 'Ready. Select Add my availability to save' };
}

// Updates the submit button + email error without re-rendering (keeps focus/typing intact).
function updateSubmitState(gid) {
  const s = state[gid];
  const btn = $('submit-' + gid), hint = $('hint-' + gid);
  if (!btn) return;
  const { ok, hint: text } = canSubmit(gid);
  btn.setAttribute('aria-disabled', String(!ok));
  if (hint) hint.textContent = text;
  const eEl = $('email-' + gid), err = $('email-err-' + gid);
  if (eEl && err) {
    const bad = s.myIndex < 0 && s.emailDraft.trim().length > 0 && !isValidEmail(s.emailDraft);
    eEl.classList.toggle('input-error', bad);
    eEl.setAttribute('aria-invalid', String(bad));
    err.textContent = bad ? `Please enter a valid @${EMAIL_DOMAIN} email address.` : '';
  }
}

/* ---------- rendering ---------- */
const vicon = (v) => `<span class="vicon v-${v}" aria-hidden="true">${SYMBOL[v]}</span>`;

function captureFocus(panel) {
  const a = document.activeElement;
  if (!a || !panel.contains(a)) return null;
  let sel = null;
  if (a.id) sel = '#' + a.id;
  else if (a.dataset.slot) sel = `[data-slot="${a.dataset.slot}"]`;
  else if (a.dataset.action) sel = `[data-action="${a.dataset.action}"]`;
  if (!sel) return null;
  return { sel, s: a.selectionStart, e: a.selectionEnd };
}
function restoreFocus(panel, info) {
  const el = info && panel.querySelector(info.sel);
  if (!el) return;
  el.focus({ preventScroll: true });
  if (typeof info.s === 'number' && el.setSelectionRange) { try { el.setSelectionRange(info.s, info.e); } catch { /* not a text field */ } }
}

function renderGroup(gid) {
  const t = byId[gid], s = state[gid], panel = $('panel-' + gid);
  const PP = s.participants, n = PP.length, mine = s.myIndex >= 0;

  const focusInfo = captureFocus(panel);
  const oldWrap = panel.querySelector('.table-wrap');
  const scrollLeft = oldWrap?.scrollLeft || 0, scrollTop = oldWrap?.scrollTop || 0;

  const scores = Object.fromEntries(SLOTS.map((sl) => [sl.id, scoreSlot(gid, sl.id)]));
  let top = [];
  if (n >= MIN_RESPONSES) {
    top = SLOTS.map((sl) => ({ slot: sl, ...scores[sl.id] }))
      .filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total || b.yes - a.yes)
      .slice(0, 3);
  }
  const topScore = top[0]?.total || 0;
  const highlight = new Set(top.filter((x) => x.total === topScore).map((x) => x.slot.id));
  const dayHasBest = (dayId) => SLOTS.some((sl) => sl.dayId === dayId && highlight.has(sl.id));
  const isFirst = (i) => i === 0 || SLOTS[i - 1].dayId !== SLOTS[i].dayId;
  const isCurr = (id) => t.currentSlot === id;
  const cellCls = (i, ...extra) => ['v-cell', isFirst(i) ? 'day-start' : '', ...extra].filter(Boolean).join(' ');
  const slotName = (sl) => `${sl.day} ${sl.time}`;

  const colgroups = '<colgroup><col></colgroup>' +
    DAYS.map((d) => `<colgroup span="${SLOTS.filter((s2) => s2.dayId === d.id).length}"></colgroup>`).join('');

  const bannerHtml = top.length ? `
    <div class="best-banner">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 2l1.6 3.2 3.5.5-2.5 2.5.6 3.5L8 10l-3.2 1.7.6-3.5L3 5.7l3.5-.5z"/></svg>
      <div><strong>Best time so far</strong>
        <ol>${top.map((x, i) => {
          const pct = Math.round((x.yes / n) * 100);
          const ifn = x.ifneed > 0 ? `, ${x.ifneed} if needed` : '';
          return `<li>${['1st', '2nd', '3rd'][i]}: ${esc(slotName(x.slot))} — ${x.yes}/${n} available (${pct}%)${ifn}</li>`;
        }).join('')}</ol>
      </div>
    </div>` : '';

  let html = `
  <div class="poll-header">
    <div class="group-label" style="color:${t.labelColor};background:${t.labelBg}" aria-hidden="true">${esc(t.label)}</div>
    <h2 class="poll-title">Availability poll — ${esc(t.label)}</h2>
    <p class="poll-desc">${esc(t.desc)}</p>
  </div>

  <div class="input-fields">
    <div class="input-field-row">
      <label for="name-${gid}">Name <span class="sr-only">(required)</span></label>
      <input id="name-${gid}" class="name-input" type="text" data-field="name" placeholder="e.g. Jane Doe"
        maxlength="60" autocomplete="name" aria-required="true"
        ${mine ? 'disabled' : ''} value="${esc(s.nameDraft)}">
    </div>
    <div class="input-field-row">
      <label for="email-${gid}">UVA email <span class="sr-only">(required)</span></label>
      <input id="email-${gid}" class="name-input" type="email" data-field="email" placeholder="e.g. abc1de@${esc(EMAIL_DOMAIN)}"
        maxlength="80" autocomplete="email" aria-required="true" aria-invalid="false" aria-describedby="email-err-${gid}"
        ${mine ? 'disabled' : ''} value="${esc(s.emailDraft)}">
    </div>
    <span class="input-error-msg" id="email-err-${gid}" aria-live="polite"></span>
  </div>

  ${s.loadError ? `<p class="load-error" role="alert">Could not load the latest responses. What you see may be out of date. <button type="button" class="link-btn" data-action="retry" style="color:var(--error)">Try again</button></p>` : ''}
  ${bannerHtml}
  ${mine ? `
  <div class="confirmation-banner">
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="9" stroke="#1a3a10" stroke-width="1.5"/><path d="M6 10l3 3 5-5" stroke="#1a3a10" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <span>${s.justSubmitted ? `Thanks, ${esc((PP[s.myIndex].name || '').split(' ')[0])}! Your response has been saved.` : 'Your response is saved.'} To make changes, edit your row and select Save changes.</span>
    <button type="button" class="link-btn" data-action="forget">Not you? Respond as someone else</button>
  </div>` : ''}

  <p class="resp-count"><strong>${n}</strong> response${n !== 1 ? 's' : ''} so far</p>
  <p class="table-hint">${mine ? 'Edit your row' : 'Use the “Your availability” row'}: activate a cell to cycle available, if needed, unavailable.</p>

  <div class="table-wrap" role="region" aria-label="${esc(t.label)} availability table, scrollable" tabindex="0">
  <table>
  <caption class="sr-only">${esc(t.label)} availability by participant, day and time</caption>
  ${colgroups}
  <thead>
    <tr class="day-row">
      <th class="sticky" scope="col"><span class="sr-only">Participant</span></th>
      ${DAYS.map((d) => `<th class="day-cell${dayHasBest(d.id) ? ' day-best' : ''}" colspan="${SLOTS.filter((x) => x.dayId === d.id).length}" scope="colgroup">${d.name}</th>`).join('')}
    </tr>
    <tr class="head-row">
      <th class="th-name sticky" scope="col">Participant</th>
      ${SLOTS.map((sl, i) => {
        const cls = ['th-slot', isFirst(i) ? 'day-start' : '', highlight.has(sl.id) ? 'best-col' : '', isCurr(sl.id) ? 'curr-hdr' : ''].filter(Boolean).join(' ');
        return `<th class="${cls}" scope="col">${sl.time}${highlight.has(sl.id) ? '<span aria-hidden="true"> ★</span><span class="sr-only"> (best time so far)</span>' : ''}${isCurr(sl.id) ? '<span class="sr-only"> (current meeting time)</span>' : ''}</th>`;
      }).join('')}
    </tr>
    <tr class="tally-row">
      <td class="tally-lbl sticky">Votes</td>
      ${SLOTS.map((sl, i) => {
        const sc = scores[sl.id];
        const pct = n > 0 ? Math.round((sc.yes / n) * 100) : 0;
        const cls = [isFirst(i) ? 'day-start' : '', isCurr(sl.id) ? 'curr-cell' : ''].filter(Boolean).join(' ');
        return `<td${cls ? ` class="${cls}"` : ''}><div class="tally-inner"><span class="tally-n">${sc.yes}<span class="sr-only"> available for ${esc(slotName(sl))}</span></span><div class="tally-bar" aria-hidden="true"><div class="tally-fill" style="width:${pct}%;background:${t.tally}"></div></div></div></td>`;
      }).join('')}
    </tr>
  </thead>
  <tbody>`;

  PP.forEach((p, pi) => {
    const isMine = pi === s.myIndex;
    const [abg, afg] = AVATARS[pi % AVATARS.length];
    const votes = votesOf(gid, pi);
    html += `<tr class="p-row">
      <th scope="row" class="p-name sticky"><span class="who"><span class="avatar" style="background:${abg};color:${afg}" aria-hidden="true">${esc(initials(p.name))}</span><span>${esc(p.name)}${isMine ? ' <span class="you">(you)</span>' : ''}</span></span>${p.email ? `<span class="p-email">${esc(p.email)}</span>` : ''}</th>
      ${SLOTS.map((sl, i) => {
        const v = votes[sl.id] || 'no';
        const cls = cellCls(i, isCurr(sl.id) ? 'curr-cell' : '', isMine ? 'mine' : '');
        return isMine
          ? `<td class="${cls}"><button type="button" class="vcell-btn" data-slot="${sl.id}" aria-label="${esc(slotName(sl))}: ${LABEL[v]}">${vicon(v)}</button></td>`
          : `<td class="${cls}">${vicon(v)}<span class="sr-only">${esc(slotName(sl))}: ${LABEL[v]}</span></td>`;
      }).join('')}
    </tr>`;
  });

  if (!mine) {
    html += `<tr class="input-row">
      <th scope="row" class="in-lbl sticky">Your availability</th>
      ${SLOTS.map((sl, i) => {
        const v = s.votes[sl.id] || 'no';
        const cls = cellCls(i, isCurr(sl.id) ? 'curr-cell' : '');
        return `<td class="${cls}"><button type="button" class="vcell-btn" data-slot="${sl.id}" aria-label="${esc(slotName(sl))}: ${LABEL[v]}">${vicon(v)}</button></td>`;
      }).join('')}
    </tr>`;
  }

  html += `</tbody></table></div>

  <div class="legend">
    <span class="leg"><span class="vicon v-yes" aria-hidden="true">✓</span> Available</span>
    <span class="leg"><span class="vicon v-ifneed" aria-hidden="true">~</span> If needed</span>
    <span class="leg"><span class="vicon v-no leg-no" aria-hidden="true"></span> Unavailable</span>
    ${top.length ? '<span class="leg"><span class="vicon v-ifneed" aria-hidden="true" style="font-size:13px">★</span> Best time so far</span>' : ''}
    ${t.currentSlot ? '<span class="leg"><span class="leg-curr" aria-hidden="true"></span> Current meeting time</span>' : ''}
  </div>

  <div class="submit-row">
    <button type="button" class="btn-submit" id="submit-${gid}" aria-describedby="hint-${gid}" ${s.saving ? 'aria-disabled="true"' : ''}>
      ${s.saving ? 'Saving…' : mine ? 'Save changes' : 'Add my availability'}
    </button>
    <span class="submit-hint" id="hint-${gid}"></span>
  </div>
  <p class="storage-note">Responses are visible to anyone with this page's link.</p>`;

  panel.innerHTML = html;

  const newWrap = panel.querySelector('.table-wrap');
  if (newWrap) { newWrap.scrollLeft = scrollLeft; newWrap.scrollTop = scrollTop; }
  restoreFocus(panel, focusInfo);
  updateSubmitState(gid);
}

/* ---------- actions ---------- */
function toggleVote(gid, slotId) {
  const s = state[gid];
  const next = cycle(s.votes[slotId] || 'no');
  if (next === 'no') delete s.votes[slotId]; else s.votes[slotId] = next;
  s.dirty = true;
  renderGroup(gid);
}

function forget(gid) {
  clearMyRecord(gid);
  Object.assign(state[gid], { myIndex: -1, votes: {}, nameDraft: '', emailDraft: '', dirty: false });
  renderGroup(gid);
  $('name-' + gid)?.focus();
}

async function submit(gid) {
  const s = state[gid];
  const { ok, hint } = canSubmit(gid);
  if (s.saving) return;
  if (!ok) { showToast(hint); return; }
  const rec = s.myIndex >= 0 ? s.participants[s.myIndex] : null;
  const name = rec ? rec.name : s.nameDraft.trim();
  const email = (rec ? rec.email : s.emailDraft.trim()).toLowerCase();

  s.saving = true;
  renderGroup(gid);
  try {
    const saved = await postResponse(gid, { name, email, votes: s.votes });
    saveMyRecord(gid, saved);
    s.dirty = false;
    s.justSubmitted = true;
    const idx = s.participants.findIndex((p) => (p.email || '').toLowerCase() === saved.email);
    if (idx >= 0) s.participants[idx] = saved; else s.participants.push(saved);
    applyServer(gid, s.participants);
    showToast(`Thanks, ${name.split(' ')[0]}! Your response has been saved.`);
    await refresh(gid); // pick up other people's latest votes; keeps our copy if the fetch fails
  } catch (err) {
    showToast(`Could not save: ${err.message}. Please try again.`);
  } finally {
    s.saving = false;
    renderGroup(gid);
    s.justSubmitted = false;
  }
}

function wirePanel(gid) {
  const panel = $('panel-' + gid);
  panel.addEventListener('click', (e) => {
    const slotBtn = e.target.closest('.vcell-btn');
    if (slotBtn) { toggleVote(gid, slotBtn.dataset.slot); return; }
    if (e.target.closest('.btn-submit')) { submit(gid); return; }
    const act = e.target.closest('[data-action]')?.dataset.action;
    if (act === 'forget') forget(gid);
    if (act === 'retry') refresh(gid).then(() => renderGroup(gid));
  });
  panel.addEventListener('input', (e) => {
    const f = e.target.dataset?.field;
    if (!f) return;
    const s = state[gid];
    if (f === 'name') s.nameDraft = e.target.value;
    else if (f === 'email') s.emailDraft = e.target.value;
    s.dirty = true;
    updateSubmitState(gid);
  });
}

/* ---------- tabs ---------- */
function selectTeam(id, { focusTab = false, updateHash = true, fetchFresh = true } = {}) {
  TEAMS.forEach((t) => {
    const sel = t.id === id;
    const tab = $('tab-' + t.id);
    tab.setAttribute('aria-selected', String(sel));
    tab.tabIndex = sel ? 0 : -1;
    $('panel-' + t.id).hidden = !sel;
  });
  if (focusTab) $('tab-' + id).focus();
  if (updateHash) history.replaceState(null, '', '#' + id);
  if (fetchFresh) refresh(id).then(() => renderGroup(id));
}

function buildShell() {
  $('tablist').innerHTML = TEAMS.map((t) =>
    `<button type="button" class="group-tab" role="tab" id="tab-${t.id}" data-team="${t.id}" aria-selected="false" aria-controls="panel-${t.id}" tabindex="-1"><span class="dot" style="background:${t.dot}" aria-hidden="true"></span>${esc(t.label)}</button>`).join('');
  $('panels').innerHTML = TEAMS.map((t) =>
    `<div id="panel-${t.id}" class="panel" role="tabpanel" aria-labelledby="tab-${t.id}" hidden></div>`).join('');

  const ids = TEAMS.map((t) => t.id);
  $('tablist').addEventListener('click', (e) => {
    const b = e.target.closest('[data-team]');
    if (b) selectTeam(b.dataset.team);
  });
  $('tablist').addEventListener('keydown', (e) => {
    const cur = ids.indexOf(document.activeElement?.dataset?.team);
    if (cur < 0) return;
    const next = { ArrowRight: (cur + 1) % ids.length, ArrowLeft: (cur + ids.length - 1) % ids.length, Home: 0, End: ids.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    selectTeam(ids[next], { focusTab: true });
  });
  ids.forEach(wirePanel);
}

/* ---------- boot ---------- */
async function boot() {
  buildShell();
  TEAMS.forEach((t) => { state[t.id] = newState(); });
  const loader = $('app-loader');
  loader.hidden = false;
  await Promise.all(TEAMS.map((t) => refresh(t.id)));
  loader.hidden = true;
  TEAMS.forEach((t) => renderGroup(t.id));
  const fromHash = location.hash.slice(1);
  selectTeam(byId[fromHash] ? fromHash : TEAMS[0].id, { updateHash: false, fetchFresh: false });
}

boot();
