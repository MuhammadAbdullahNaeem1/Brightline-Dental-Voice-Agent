import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { resolveTimeWindow, slotsIn } from "./time";

const ZONE = "America/Los_Angeles";
/** Wednesday, 2026-07-22, 09:00 local. Fixed so these tests never rot. */
const NOW = DateTime.fromISO("2026-07-22T09:00:00", { zone: ZONE });

const resolve = (heard: string, now = NOW) => resolveTimeWindow(heard, ZONE, now);
const win = (heard: string, now = NOW) => {
  const r = resolve(heard, now);
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r.window;
};

describe("resolveTimeWindow", () => {
  it("resolves a bare weekday to the soonest upcoming one", () => {
    expect(win("thursday").start).toMatch(/^2026-07-23T08:00/);
  });

  it("narrows to the requested daypart", () => {
    const w = win("thursday afternoon");
    expect(w.start).toMatch(/^2026-07-23T12:00/);
    expect(w.end).toMatch(/^2026-07-23T17:00/);
  });

  it("treats 'next thursday' as the following week, not this one", () => {
    expect(win("next thursday").start).toMatch(/^2026-07-30T/);
  });

  it("treats the current weekday as today when time remains", () => {
    expect(win("wednesday afternoon").start).toMatch(/^2026-07-22T12:00/);
  });

  it("clamps a partially elapsed window to now", () => {
    const afternoon = NOW.set({ hour: 14, minute: 7 });
    // 2:07pm is past the 12:00 start, so offer from the next quarter hour.
    expect(win("this afternoon", afternoon).start).toMatch(/^2026-07-22T14:15/);
  });

  it("rejects a window that has fully elapsed", () => {
    const evening = NOW.set({ hour: 19 });
    expect(resolve("this morning", evening)).toMatchObject({ ok: false, reason: "in_past" });
  });

  it("handles today and tomorrow", () => {
    expect(win("today").start).toMatch(/^2026-07-22T09:00/); // clamped from 08:00 to now
    expect(win("tomorrow morning").start).toMatch(/^2026-07-23T08:00/);
  });

  it("accepts common spoken abbreviations", () => {
    expect(win("tues morning").start).toMatch(/^2026-07-28T08:00/);
  });

  it("prefers the longest matching daypart", () => {
    // "end of day" must not be shadowed by a looser match.
    expect(win("thursday end of day").start).toMatch(/^2026-07-23T15:00/);
  });

  it("reports unparseable input rather than guessing", () => {
    expect(resolve("sometime whenever")).toMatchObject({ ok: false, reason: "unparseable" });
  });

  it("produces a label the agent can read back to the caller", () => {
    // Prefers the relative day name when there is one — a receptionist says
    // "tomorrow afternoon", not "Thursday, July 23".
    expect(win("thursday afternoon").label).toBe("tomorrow between 12:00 PM and 5:00 PM");
    expect(win("next thursday afternoon").label).toBe(
      "Thursday, July 30 between 12:00 PM and 5:00 PM"
    );
  });

  it("respects the practice timezone regardless of caller", () => {
    const eastern = resolveTimeWindow(
      "thursday morning",
      "America/New_York",
      NOW.setZone("America/New_York")
    );
    expect(eastern.ok && eastern.window.start).toMatch(/^2026-07-23T08:00:00\.000-04:00$/);
  });
});

describe("slotsIn", () => {
  it("splits a window into bookable slots", () => {
    const slots = slotsIn(win("thursday afternoon"), 30, ZONE);
    expect(slots).toHaveLength(10); // 12:00 to 17:00
    expect(slots[0]).toMatch(/^2026-07-23T12:00/);
  });

  it("drops a trailing partial slot", () => {
    const slots = slotsIn(win("thursday afternoon"), 45, ZONE);
    expect(slots).toHaveLength(6); // 4h45m of usable time in a 5h window
  });
});
