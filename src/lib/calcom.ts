import { DateTime } from "luxon";
import { env, SLOT_MINUTES } from "./env";
import { slotsIn, type TimeWindow } from "./time";

/**
 * Cal.com booking, with a deterministic in-memory mock behind USE_MOCKS.
 *
 * The mock exists so the whole conversational flow — including the unhappy
 * paths — can be exercised without burning API quota or creating real
 * calendar entries. Same interface either way, so nothing downstream knows.
 */

export type Slot = { start: string; label: string };

export type BookingResult =
  | { ok: true; bookingId: string; start: string; label: string }
  | { ok: false; reason: "slot_taken" | "api_error"; message: string };

const CAL_API = "https://api.cal.com/v2";

/** Mock calendar: which ISO starts are already spoken for. Reset per process. */
const mockBooked = new Set<string>();

export async function getAvailability(window: TimeWindow, zone: string): Promise<Slot[]> {
  const candidates = slotsIn(window, SLOT_MINUTES, zone);

  if (env.USE_MOCKS) {
    // Pseudo-realistic: a real calendar is not wide open. Block a stable
    // ~40% by hashing the timestamp so tests and demos stay reproducible.
    return candidates
      .filter((iso) => !mockBooked.has(iso) && hash(iso) % 10 >= 4)
      .slice(0, 6)
      .map((iso) => ({ start: iso, label: labelFor(iso, zone) }));
  }

  const url = new URL(`${CAL_API}/slots`);
  url.searchParams.set("eventTypeId", env.CALCOM_EVENT_TYPE_ID ?? "");
  url.searchParams.set("start", window.start);
  url.searchParams.set("end", window.end);
  url.searchParams.set("timeZone", zone);

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, "cal-api-version": "2024-09-04" },
  });
  if (!res.ok) throw new Error(`Cal.com slots ${res.status}: ${await res.text()}`);

  const body = (await res.json()) as { data?: Record<string, Array<{ start: string }>> };
  return Object.values(body.data ?? {})
    .flat()
    .map((s) => ({ start: s.start, label: labelFor(s.start, zone) }))
    .slice(0, 6);
}

export async function createBooking(input: {
  start: string;
  name: string;
  phone: string;
  reason: string;
  zone: string;
}): Promise<BookingResult> {
  if (env.USE_MOCKS) {
    if (mockBooked.has(input.start)) {
      return { ok: false, reason: "slot_taken", message: "That time was just taken." };
    }
    mockBooked.add(input.start);
    return {
      ok: true,
      bookingId: `mock_${hash(input.start + input.phone).toString(36)}`,
      start: input.start,
      label: labelFor(input.start, input.zone),
    };
  }

  const res = await fetch(`${CAL_API}/bookings`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.CALCOM_API_KEY}`,
      "cal-api-version": "2024-08-13",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      eventTypeId: Number(env.CALCOM_EVENT_TYPE_ID),
      start: input.start,
      attendee: {
        name: input.name,
        email: attendeeEmail(input.phone),
        timeZone: input.zone,
        phoneNumber: input.phone,
      },
      metadata: { source: "voice-agent", reason: input.reason, phone: input.phone },
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    // Cal.com signals a double-booking with a 400 and a message, not a 409.
    // Treating it as a generic error would tell the caller our system is
    // broken when in fact they just need to pick another time.
    const taken =
      res.status === 409 || /already has booking|not available/i.test(detail);
    return taken
      ? { ok: false, reason: "slot_taken", message: "That time was just taken." }
      : { ok: false, reason: "api_error", message: `Cal.com ${res.status}: ${detail.slice(0, 200)}` };
  }

  const body = (await res.json()) as { data?: { uid?: string; id?: number } };
  return {
    ok: true,
    bookingId: String(body.data?.uid ?? body.data?.id ?? "unknown"),
    start: input.start,
    label: labelFor(input.start, input.zone),
  };
}

/**
 * Cal.com requires an attendee email and rejects domains that cannot receive
 * mail, so a synthetic `@phone.invalid` address fails validation. Phone
 * callers have no email, so we plus-address the practice's own inbox: the
 * booking is traceable to the number, and confirmations land somewhere real.
 */
function attendeeEmail(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const [user, domain] = env.BOOKING_EMAIL_BASE.split("@");
  return `${user}+${digits}@${domain}`;
}

/** Spoken form: "tomorrow at 2:30 PM". Agents read this verbatim. */
export function labelFor(iso: string, zone: string): string {
  const dt = DateTime.fromISO(iso, { zone });
  const today = DateTime.now().setZone(zone).startOf("day");
  const day = dt.hasSame(today, "day")
    ? "today"
    : dt.hasSame(today.plus({ days: 1 }), "day")
      ? "tomorrow"
      : dt.toFormat("EEEE, MMMM d");
  return `${day} at ${dt.toFormat("h:mm a")}`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Test seam: let suites control which mock slots are already taken. */
export const __mock = {
  book: (iso: string) => mockBooked.add(iso),
  reset: () => mockBooked.clear(),
};
