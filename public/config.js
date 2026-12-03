// Single source of truth for teams and time slots.
// Imported by the browser (public/app.js) AND by the Netlify Functions
// (netlify/lib/handlers.mjs), so the server validates against exactly
// what the page displays. Edit here only.

export const EMAIL_DOMAIN = 'virginia.edu';

// Best-time banner appears once a team has at least this many responses.
export const MIN_RESPONSES = 3;

export const DAYS = [
  { id: 'mon', name: 'Monday' },
  { id: 'tue', name: 'Tuesday' },
  { id: 'thu', name: 'Thursday' },
  { id: 'fri', name: 'Friday' },
];

// Start hour (24h) of each one-hour slot. 9 = 9-10 AM, 14 = 2-3 PM.
export const HOURS = [9, 10, 11, 12, 13, 14];

// currentSlot: optional slot id such as 'mon-9' to mark an existing meeting
// time. null = none.
// Colors: label* = pill on the panel; dot = tab marker; tally = vote bar.
// All pairs were checked for WCAG 2.1 AA contrast.
export const TEAMS = [
  {
    id: 'captioning',
    label: 'Captioning',
    desc: 'Availability poll for the Captioning team.',
    currentSlot: null,
    labelColor: '#ffffff', labelBg: '#495E9D', dot: '#495E9D', tally: '#495E9D',
  },
  {
    id: 'pressbooks',
    label: 'Pressbooks',
    desc: 'Availability poll for the Pressbooks team.',
    currentSlot: null,
    labelColor: '#1a3a10', labelBg: '#D8EED1', dot: '#2F7A1F', tally: '#2F7A1F',
  },
  {
    id: 'documents',
    label: 'Documents',
    desc: 'Availability poll for the Documents team.',
    currentSlot: null,
    labelColor: '#232D4B', labelBg: '#BFE7F7', dot: '#00688F', tally: '#00688F',
  },
];

// ---- derived helpers (no need to edit) ----
const fmt = (h) => ({ n: h % 12 === 0 ? 12 : h % 12, ap: h >= 12 ? 'PM' : 'AM' });

export function slotTime(h) {
  const a = fmt(h), b = fmt(h + 1);
  return a.ap === b.ap ? `${a.n}–${b.n} ${b.ap}` : `${a.n} ${a.ap}–${b.n} ${b.ap}`;
}

export const SLOTS = DAYS.flatMap((d) =>
  HOURS.map((h) => ({ id: `${d.id}-${h}`, day: d.name, dayId: d.id, time: slotTime(h) }))
);
