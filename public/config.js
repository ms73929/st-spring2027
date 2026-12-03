// Single source of truth for teams and time slots.
// Imported by the browser (public/app.js) AND by the Netlify Functions
// (netlify/lib/handlers.mjs), so the server validates against exactly
// what the page displays. Edit here only.

export const EMAIL_DOMAIN = 'virginia.edu';

export const TEAMS = [
  { id: 'captioning', label: 'Captioning' },
  { id: 'pressbooks', label: 'Pressbooks' },
  { id: 'documents', label: 'Documents' },
];

export const DAYS = [
  { id: 'mon', name: 'Monday' },
  { id: 'tue', name: 'Tuesday' },
  { id: 'wed', name: 'Wednesday' },
  { id: 'thu', name: 'Thursday' },
  { id: 'fri', name: 'Friday' },
];

// Slots run from START_HOUR to END_HOUR in STEP_MIN-minute increments.
// 8 to 16 with 30-minute steps = 8:00 AM through the 3:30-4:00 PM slot (16 per day).
export const START_HOUR = 8;
export const END_HOUR = 16;
export const STEP_MIN = 30;

// ---- derived helpers (no need to edit) ----
const pad = (n) => String(n).padStart(2, '0');
const fmt = (min) => {
  const h = Math.floor(min / 60);
  return { t: `${h % 12 === 0 ? 12 : h % 12}:${pad(min % 60)}`, ap: h >= 12 ? 'PM' : 'AM' };
};

// "8:00–8:30 AM" or "11:30 AM–12:00 PM"
function range(startMin, endMin) {
  const a = fmt(startMin), b = fmt(endMin);
  return a.ap === b.ap ? `${a.t}–${b.t} ${b.ap}` : `${a.t} ${a.ap}–${b.t} ${b.ap}`;
}

const STARTS = [];
for (let m = START_HOUR * 60; m < END_HOUR * 60; m += STEP_MIN) STARTS.push(m);

export const SLOTS = DAYS.flatMap((d) =>
  STARTS.map((m) => ({
    id: `${d.id}-${pad(Math.floor(m / 60))}${pad(m % 60)}`,
    day: d.name, dayId: d.id,
    startMin: m, endMin: m + STEP_MIN,
    start: `${fmt(m).t} ${fmt(m).ap}`,      // row label: "8:00 AM"
    time: range(m, m + STEP_MIN),            // "8:00–8:30 AM"
  }))
);

// Label for a window of consecutive slots on one day (a, b are slot objects).
export const rangeLabel = (a, b) => range(a.startMin, b.endMin);
