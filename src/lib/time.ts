import { DateTime, Interval } from "luxon";

/**
 * Callers say "Thursday afternoon", not "2026-07-23T13:00:00-07:00".
 *
 * This resolution deliberately lives here rather than in the agent prompt.
 * LLMs do date arithmetic confidently and wrongly, and a receptionist that
 * books someone into last Thursday is worse than one that asks again.
 */

export type TimeWindow = {
  /** Inclusive start, ISO8601 with offset. */
  start: string;
  /** Exclusive end, ISO8601 with offset. */
  end: string;
  /** What we understood, echoed back to the caller for confirmation. */
  label: string;
};

export type ResolveResult =
  | { ok: true; window: TimeWindow }
  | { ok: false; reason: "unparseable" | "in_past" | "too_far_out"; heard: string };

/** Business hours, local to the practice. Slots outside these are never offered. */
export const OPEN_HOUR = 8;
export const CLOSE_HOUR = 17;

/** Named parts of the day, as a caller means them. */
const DAYPARTS: Record<string, [number, number]> = {
  morning: [OPEN_HOUR, 12],
  afternoon: [12, CLOSE_HOUR],
  evening: [15, CLOSE_HOUR],
  lunch: [11, 13],
  "first thing": [OPEN_HOUR, 10],
  "end of day": [15, CLOSE_HOUR],
};

const WEEKDAYS: Record<string, number> = {
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
  sunday: 7, sun: 7,
};

/** Refuse to book more than this far ahead; beyond it the caller misspoke. */
const MAX_DAYS_AHEAD = 90;

/**
 * @param heard   Raw phrase from the transcript, e.g. "thursday afternoon".
 * @param zone    IANA zone of the *practice*, e.g. "America/Los_Angeles".
 * @param now     Injectable for tests. Defaults to real current time.
 */
export function resolveTimeWindow(
  heard: string,
  zone: string,
  now: DateTime = DateTime.now().setZone(zone)
): ResolveResult {
  const text = heard.toLowerCase().trim();
  const today = now.setZone(zone).startOf("day");

  // Past-referring phrases must never fall through to the daypart default,
  // which would silently turn "yesterday morning" into this morning.
  if (/\b(yesterday|last (week|month)|ago)\b/.test(text)) {
    return { ok: false, reason: "in_past", heard };
  }

  let day: DateTime | null = null;

  if (/\btoday\b/.test(text)) {
    day = today;
  } else if (/\btomorrow\b/.test(text)) {
    day = today.plus({ days: 1 });
  } else {
    const weekday = matchWeekday(text);
    if (weekday !== null) {
      day = nextWeekday(today, weekday, /\bnext\b/.test(text));
    } else if (matchDaypart(text)) {
      // "this afternoon" / "first thing" — a daypart with no named day means today.
      day = today;
    }
  }

  if (!day) return { ok: false, reason: "unparseable", heard };

  const [startHour, endHour] = matchDaypart(text) ?? [OPEN_HOUR, CLOSE_HOUR];

  let start = day.set({ hour: startHour, minute: 0, second: 0, millisecond: 0 });
  const end = day.set({ hour: endHour, minute: 0, second: 0, millisecond: 0 });

  // "this afternoon" said at 3pm means the rest of the afternoon, not all of it.
  if (start < now) start = ceilToQuarterHour(now);
  if (start >= end) return { ok: false, reason: "in_past", heard };

  if (day.diff(today, "days").days > MAX_DAYS_AHEAD) {
    return { ok: false, reason: "too_far_out", heard };
  }

  return {
    ok: true,
    window: { start: start.toISO()!, end: end.toISO()!, label: describe(start, end, today) },
  };
}

function matchWeekday(text: string): number | null {
  for (const [name, n] of Object.entries(WEEKDAYS)) {
    if (new RegExp(`\\b${name}\\b`).test(text)) return n;
  }
  return null;
}

function matchDaypart(text: string): [number, number] | null {
  // Longest key first so "end of day" beats a bare "day".
  const keys = Object.keys(DAYPARTS).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (text.includes(key)) return DAYPARTS[key];
  }
  return null;
}

/**
 * Bare "Thursday" means the soonest upcoming Thursday, and today counts only
 * if there is still bookable time left in it. "Next Thursday" always skips a week.
 */
function nextWeekday(today: DateTime, weekday: number, explicitNext: boolean): DateTime {
  let delta = (weekday - today.weekday + 7) % 7;
  if (delta === 0 && explicitNext) delta = 7;
  else if (explicitNext) delta += 7;
  return today.plus({ days: delta });
}

function ceilToQuarterHour(dt: DateTime): DateTime {
  const remainder = dt.minute % 15;
  const bumped = remainder === 0 ? dt : dt.plus({ minutes: 15 - remainder });
  return bumped.set({ second: 0, millisecond: 0 });
}

function describe(start: DateTime, end: DateTime, today: DateTime): string {
  const dayPart = start.hasSame(today, "day")
    ? "today"
    : start.hasSame(today.plus({ days: 1 }), "day")
      ? "tomorrow"
      : start.toFormat("EEEE, MMMM d");
  return `${dayPart} between ${start.toFormat("h:mm a")} and ${end.toFormat("h:mm a")}`;
}

/** Split a window into bookable slots of `minutes`, for offering to the caller. */
export function slotsIn(window: TimeWindow, minutes: number, zone: string): string[] {
  const interval = Interval.fromDateTimes(
    DateTime.fromISO(window.start, { zone }),
    DateTime.fromISO(window.end, { zone })
  );
  return interval
    .splitBy({ minutes })
    .filter((i) => i.length("minutes") >= minutes)
    .map((i) => i.start!.toISO()!);
}
