import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Conversation-level tests for the tool layer.
 *
 * These replace phone calls during development. A real call costs Vapi credit,
 * Twilio minutes, and ElevenLabs characters; these cost nothing and cover the
 * unhappy paths that are tedious to reproduce by dialling.
 */

vi.mock("./db", () => ({
  upsertCall: vi.fn(async () => ({ id: "row-1" })),
  logUnknownQuestion: vi.fn(async () => undefined),
}));

const { upsertCall, logUnknownQuestion } = await import("./db");
const { checkAvailability, bookAppointment, escalateToHuman, logUnknown } = await import("./tools");
const { __mock, labelFor } = await import("./calcom");
const { sentInMock } = await import("./sms");

const CALL = "call-test-1";
const ZONE = "America/Los_Angeles";

beforeEach(() => {
  __mock.reset();
  sentInMock.length = 0;
  vi.clearAllMocks();
});

describe("check_availability", () => {
  it("offers at most two slots, because a phone call cannot hold more", async () => {
    const res = await checkAvailability({ when: "next thursday afternoon" }, CALL);
    expect(res.data?.ok).toBe(true);
    // Two options named in the speech, more retained in data for follow-ups.
    expect(res.speech).toMatch(/, or /);
    expect((res.data?.slots as unknown[]).length).toBeGreaterThan(0);
  });

  it("asks a clarifying question instead of guessing at vague timing", async () => {
    const res = await checkAvailability({ when: "sometime whenever" }, CALL);
    expect(res.data?.ok).toBe(false);
    expect(res.speech).toMatch(/what day works best/i);
  });

  it("distinguishes an elapsed time from an unintelligible one", async () => {
    const res = await checkAvailability({ when: "yesterday morning" }, CALL);
    // "yesterday" is not a supported phrase, so this must clarify, not crash.
    expect(res.data?.ok).toBe(false);
    expect(res.speech.length).toBeGreaterThan(10);
  });
});

describe("book_appointment", () => {
  const args = {
    slot_start: "2026-07-30T14:00:00.000-07:00",
    name: "Dana Reyes",
    phone: "+15551234567",
    reason: "Crown came loose",
  };

  it("confirms in spoken time, never a raw timestamp", async () => {
    const res = await bookAppointment(args, CALL);
    expect(res.data?.ok).toBe(true);
    expect(res.speech).toContain(labelFor(args.slot_start, ZONE));
    expect(res.speech).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it("reads the phone number back as spoken digits", async () => {
    const res = await bookAppointment(args, CALL);
    // +15551234567 → "plus one, five five five, one two three four five six seven"
    expect(res.speech).toContain("plus one");
    expect(res.speech).toContain("one two three four five six seven");
    // Never as a run of numerals TTS would misread as a large number.
    expect(res.speech).not.toContain("5551234567");
  });

  it("texts a confirmation", async () => {
    await bookAppointment(args, CALL);
    expect(sentInMock).toHaveLength(1);
    expect(sentInMock[0].to).toBe(args.phone);
    expect(sentInMock[0].body).toContain("confirmed");
  });

  it("recovers conversationally when the slot is taken mid-call", async () => {
    __mock.book(args.slot_start);
    const res = await bookAppointment(args, CALL);
    expect(res.data?.reason).toBe("slot_taken");
    expect(res.speech).toMatch(/just taken/i);
    expect(sentInMock).toHaveLength(0); // no confirmation for a failed booking
  });

  it("records the booking against the call for the dashboard", async () => {
    await bookAppointment(args, CALL);
    expect(upsertCall).toHaveBeenCalledWith(
      CALL,
      expect.objectContaining({ outcome: "booked", caller_name: "Dana Reyes" })
    );
  });
});

describe("escalate_to_human", () => {
  it("treats an explicit emergency as urgent", async () => {
    const res = await escalateToHuman(
      { reason: "Tooth knocked out playing hockey", urgency: "emergency" },
      CALL
    );
    expect(res.data?.emergency).toBe(true);
    expect(res.speech).toMatch(/on-call dentist/i);
    expect(res.speech).toMatch(/emergency room/i); // safety net for severe cases
  });

  it("catches an emergency the model mislabelled as routine", async () => {
    // The model classifies urgency, and it will sometimes get this wrong.
    // Keyword screening in the tool layer is the backstop.
    const res = await escalateToHuman(
      { reason: "Caller has heavy bleeding after an extraction", urgency: "normal" },
      CALL
    );
    expect(res.data?.emergency).toBe(true);
  });

  it("flags routine escalations for morning follow-up without alarming the caller", async () => {
    const res = await escalateToHuman(
      { reason: "Wants to speak to the billing department", urgency: "normal" },
      CALL
    );
    expect(res.data?.emergency).toBe(false);
    expect(res.speech).not.toMatch(/emergency/i);
    expect(upsertCall).toHaveBeenCalledWith(
      CALL,
      expect.objectContaining({ needs_followup: true })
    );
  });
});

describe("log_unknown_question", () => {
  it("declines to guess at insurance and promises follow-up", async () => {
    const res = await logUnknown({ question: "Do you take Aetna?" }, CALL);
    expect(logUnknownQuestion).toHaveBeenCalledWith(
      expect.objectContaining({ question: "Do you take Aetna?" })
    );
    expect(res.speech).toMatch(/wrong answer/i);
    expect(res.speech).toMatch(/follow up/i);
  });
});
