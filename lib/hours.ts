// Time-zone aware business-hours helpers. Pure functions, safe on client and server.
//
// Weekly hours spec format (case-insensitive), semicolon-separated:
//   "mon-fri 09:00-17:00; sat 10:00-13:00"
// Days: sun mon tue wed thu fri sat. Ranges like "mon-fri" or lists like "mon,wed".

export type Interval = [startMin: number, endMin: number];
export type WeeklyHours = Interval[][]; // index 0 = Sunday

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function parseTime(t: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) throw new Error(`Invalid time "${t}" (expected HH:MM)`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) throw new Error(`Invalid time "${t}"`);
  return h * 60 + min;
}

export function parseInterval(spec: string): Interval {
  const [a, b] = spec.split("-");
  if (!a || !b) throw new Error(`Invalid time range "${spec}"`);
  const start = parseTime(a);
  const end = parseTime(b);
  if (end <= start) throw new Error(`Time range "${spec}" must end after it starts`);
  return [start, end];
}

function parseDays(spec: string): number[] {
  const out = new Set<number>();
  for (const part of spec.toLowerCase().split(",")) {
    const [from, to] = part.trim().split("-");
    const a = DAYS.indexOf(from);
    if (a === -1) throw new Error(`Invalid day "${from}"`);
    if (!to) {
      out.add(a);
      continue;
    }
    const b = DAYS.indexOf(to);
    if (b === -1) throw new Error(`Invalid day "${to}"`);
    for (let d = a; ; d = (d + 1) % 7) {
      out.add(d);
      if (d === b) break;
    }
  }
  return [...out];
}

export function parseWeeklyHours(spec: string): WeeklyHours {
  const week: WeeklyHours = [[], [], [], [], [], [], []];
  for (const chunk of spec.split(";")) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const [days, ...ranges] = trimmed.split(/\s+/);
    const intervals = ranges.join("").split(",").filter(Boolean).map(parseInterval);
    for (const d of parseDays(days)) week[d].push(...intervals);
  }
  for (const day of week) day.sort((x, y) => x[0] - y[0]);
  return week;
}

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  weekday: number;
  minutes: number;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = fmtCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    fmtCache.set(timeZone, f);
  }
  return f;
}

export function localParts(date: Date, timeZone: string): LocalParts {
  const parts: Record<string, string> = {};
  for (const p of formatter(timeZone).formatToParts(date)) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: DAYS.indexOf(parts.weekday.toLowerCase().slice(0, 3)),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function offsetMs(date: Date, timeZone: string): number {
  const p = localParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, 0, p.minutes);
  return asUtc - Math.floor(date.getTime() / 60000) * 60000;
}

/** Converts a wall-clock time in `timeZone` to a UTC Date (DST-aware). */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  minutes: number,
  timeZone: string
): Date {
  const guess = Date.UTC(year, month - 1, day, 0, minutes);
  let result = guess - offsetMs(new Date(guess), timeZone);
  const second = guess - offsetMs(new Date(result), timeZone);
  if (second !== result) result = second;
  return new Date(result);
}

export function isWithinHours(hours: WeeklyHours, date: Date, timeZone: string): boolean {
  const p = localParts(date, timeZone);
  return hours[p.weekday].some(([s, e]) => p.minutes >= s && p.minutes < e);
}

/**
 * Earliest instant at or after `now` that falls inside `hours` (and inside `window`, if given),
 * leaving at least `minRemainingMin` minutes before the interval closes. Searches `horizonDays`.
 */
export function nextEligibleStart(
  now: Date,
  timeZone: string,
  hours: WeeklyHours,
  window: Interval | null,
  opts: { minRemainingMin?: number; horizonDays?: number } = {}
): Date | null {
  const minRemaining = opts.minRemainingMin ?? 15;
  const horizon = opts.horizonDays ?? 8;
  const today = localParts(now, timeZone);
  for (let offset = 0; offset <= horizon; offset++) {
    const cal = new Date(Date.UTC(today.year, today.month - 1, today.day + offset));
    const weekday = cal.getUTCDay();
    for (const [s0, e0] of hours[weekday]) {
      const s = window ? Math.max(s0, window[0]) : s0;
      const e = window ? Math.min(e0, window[1]) : e0;
      if (e - s < minRemaining) continue;
      const earliest = offset === 0 ? Math.max(s, today.minutes) : s;
      if (e - earliest < minRemaining) continue;
      return zonedTimeToUtc(
        cal.getUTCFullYear(),
        cal.getUTCMonth() + 1,
        cal.getUTCDate(),
        earliest,
        timeZone
      );
    }
  }
  return null;
}

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const suffix = h >= 12 && h < 24 ? "p.m." : "a.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  if (h === 12 && m === 0) return "noon";
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** Human-readable summary, e.g. "Mon–Fri 9 a.m.–5 p.m." */
export function describeWeeklyHours(hours: WeeklyHours): string {
  const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const keyOf = (d: number) => hours[d].map(([s, e]) => `${s}-${e}`).join(",");
  const groups: { from: number; to: number; key: string }[] = [];
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const key = keyOf(d);
    if (!key) continue;
    const last = groups[groups.length - 1];
    const prevDay = last ? (last.to + 1) % 7 : -1;
    if (last && last.key === key && prevDay === d) last.to = d;
    else groups.push({ from: d, to: d, key });
  }
  return groups
    .map((g) => {
      const days = g.from === g.to ? labels[g.from] : `${labels[g.from]}–${labels[g.to]}`;
      const ranges = hours[g.from].map(([s, e]) => `${formatMinutes(s)}–${formatMinutes(e)}`).join(", ");
      return `${days} ${ranges}`;
    })
    .join("; ");
}
