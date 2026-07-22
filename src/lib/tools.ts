import { z } from "zod";
import { env } from "./env";
import { resolveTimeWindow } from "./time";
import { createBooking, getAvailability, labelFor } from "./calcom";
import { logUnknownQuestion, upsertCall } from "./db";
import { sendSms } from "./sms";

/**
 * The agent's tools.
 *
 * Every handler returns a `speech` string — the words the agent should say.
 * Leaving phrasing to the model at this boundary produces drift and awkward
 * readbacks of raw timestamps, so the tool layer owns the sentence.
 */

const ZONE = env.PRACTICE_TIMEZONE;

export type ToolResult = { speech: string; data?: Record<string, unknown> };

/** Emergencies never get booked into a routine slot — they go to a human. */
const EMERGENCY_SIGNS = [
  "knocked out", "knocked-out", "avulsed", "bleeding", "swelling", "swollen",
  "abscess", "severe pain", "can't sleep", "cant sleep", "trauma", "broken jaw",
];

export const schemas = {
  check_availability: z.object({
    when: z.string().describe('Caller phrasing, e.g. "Thursday afternoon"'),
  }),
  book_appointment: z.object({
    slot_start: z.string().describe("ISO8601 start returned by check_availability"),
    name: z.string(),
    phone: z.string(),
    reason: z.string().default("General appointment"),
  }),
  reschedule_appointment: z.object({
    phone: z.string(),
    when: z.string(),
  }),
  escalate_to_human: z.object({
    reason: z.string(),
    urgency: z.enum(["emergency", "normal"]).default("normal"),
    name: z.string().optional(),
    phone: z.string().optional(),
  }),
  log_unknown_question: z.object({
    question: z.string(),
    phone: z.string().optional(),
  }),
};

export async function checkAvailability(
  args: z.infer<typeof schemas.check_availability>,
  callId: string
): Promise<ToolResult> {
  const resolved = resolveTimeWindow(args.when, ZONE);

  if (!resolved.ok) {
    // Distinct guidance per failure — "I didn't understand" is useless to a
    // caller who asked for a time that has simply already passed.
    const speech = {
      unparseable: "I want to make sure I get this right — what day works best for you?",
      in_past: "We're closed for the rest of that day. Would the next morning work?",
      too_far_out: "We only book about three months ahead. Could we look at something sooner?",
    }[resolved.reason];
    return { speech, data: { ok: false, reason: resolved.reason } };
  }

  const slots = await getAvailability(resolved.window, ZONE);
  await upsertCall(callId, { intent: "book" });

  if (slots.length === 0) {
    return {
      speech: `I don't have anything ${resolved.window.label.replace(/ between.*/, "")}. Would another day work?`,
      data: { ok: true, slots: [] },
    };
  }

  // Offer two. Reading six options aloud is unusable on a phone call.
  const offer = slots.slice(0, 2);
  const speech =
    offer.length === 1
      ? `I have one opening — ${offer[0].label}. Does that work?`
      : `I have ${offer[0].label}, or ${offer[1].label}. Which works better?`;

  return { speech, data: { ok: true, slots } };
}

export async function bookAppointment(
  args: z.infer<typeof schemas.book_appointment>,
  callId: string
): Promise<ToolResult> {
  const result = await createBooking({
    start: args.slot_start,
    name: args.name,
    phone: args.phone,
    reason: args.reason,
    zone: ZONE,
  });

  if (!result.ok) {
    if (result.reason === "slot_taken") {
      return {
        speech: "That slot was just taken while we were talking. Let me find another — what else works?",
        data: { ok: false, reason: "slot_taken" },
      };
    }
    // Booking system down: take the details, promise a callback, flag it.
    await upsertCall(callId, {
      caller_name: args.name,
      caller_phone: args.phone,
      intent: "book",
      outcome: "escalated",
      needs_followup: true,
      followup_reason: `Booking system error — wants ${labelFor(args.slot_start, ZONE)}`,
    });
    return {
      speech:
        "I'm having trouble reaching the schedule right now. I've written down your details and the office will call you back first thing to confirm.",
      data: { ok: false, reason: "api_error" },
    };
  }

  await upsertCall(callId, {
    caller_name: args.name,
    caller_phone: args.phone,
    intent: "book",
    outcome: "booked",
    booking_id: result.bookingId,
    booking_time: result.start,
  });

  const sms = await sendSms(
    args.phone,
    `${env.PRACTICE_NAME}: your appointment is confirmed for ${result.label}. Reply to this number to change it.`
  );

  // Deterministic number readback. The model is told to confirm the number
  // before booking but does not reliably do it, so the confirmation speaks it
  // back regardless — a wrong digit surfaces here rather than in a no-show.
  return {
    speech: `You're all set for ${result.label}, and I have your number as ${spellDigits(
      args.phone
    )}.${sms.ok ? " I've texted you a confirmation." : ""} Anything else?`,
    data: { ok: true, bookingId: result.bookingId },
  };
}

export async function rescheduleAppointment(
  args: z.infer<typeof schemas.reschedule_appointment>,
  callId: string
): Promise<ToolResult> {
  // Cal.com lookup-by-phone is unreliable for voice-created bookings, so the
  // honest MVP behaviour is to capture the request and hand it to staff.
  const resolved = resolveTimeWindow(args.when, ZONE);
  await upsertCall(callId, {
    caller_phone: args.phone,
    intent: "reschedule",
    outcome: "escalated",
    needs_followup: true,
    followup_reason: resolved.ok
      ? `Reschedule requested for ${resolved.window.label}`
      : `Reschedule requested — preferred time unclear ("${args.when}")`,
  });

  return {
    speech:
      "I've got your reschedule request. The office will call you back in the morning to confirm the new time. Is this the best number to reach you?",
    data: { ok: true },
  };
}

export async function escalateToHuman(
  args: z.infer<typeof schemas.escalate_to_human>,
  callId: string
): Promise<ToolResult> {
  const emergency = args.urgency === "emergency" || looksLikeEmergency(args.reason);

  await upsertCall(callId, {
    caller_name: args.name ?? null,
    caller_phone: args.phone ?? null,
    intent: emergency ? "emergency" : "other",
    outcome: "escalated",
    needs_followup: true,
    followup_reason: `${emergency ? "EMERGENCY" : "Escalation"}: ${args.reason}`,
  });

  if (emergency && env.PRACTICE_FALLBACK_PHONE) {
    await sendSms(
      env.PRACTICE_FALLBACK_PHONE,
      `URGENT — after-hours call: ${args.reason}. Caller: ${args.name ?? "unknown"} ${args.phone ?? ""}`
    );
  }

  return {
    speech: emergency
      ? "That does sound urgent. I'm flagging this for the on-call dentist right now — someone will call you back within the hour. If the pain is severe or there's heavy bleeding, please go to an emergency room."
      : "Let me get a person on that for you. I've passed your details to the office and they'll call you back first thing in the morning.",
    data: { ok: true, emergency },
  };
}

export async function logUnknown(
  args: z.infer<typeof schemas.log_unknown_question>,
  callId: string
): Promise<ToolResult> {
  await logUnknownQuestion({
    vapiCallId: callId,
    question: args.question,
    callerPhone: args.phone,
  });

  return {
    speech:
      "That's a good question and I don't want to give you the wrong answer — I've noted it and the office will follow up with you on it. Was there anything else I can help with?",
    data: { ok: true },
  };
}

/**
 * Render a phone number as spoken digits so TTS reads "four one five", not
 * "four hundred fifteen". Groups for a natural cadence and says the country
 * code as "plus one".
 */
function spellDigits(phone: string): string {
  const names: Record<string, string> = {
    "0": "oh", "1": "one", "2": "two", "3": "three", "4": "four",
    "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine",
  };
  let digits = phone.replace(/\D/g, "");
  let prefix = "";
  if (digits.length === 11 && digits.startsWith("1")) {
    prefix = "plus one, ";
    digits = digits.slice(1);
  }
  const spoken = digits
    .split("")
    .map((d) => names[d] ?? d)
    .join(" ");
  return prefix + spoken;
}

function looksLikeEmergency(text: string): boolean {
  const lower = text.toLowerCase();
  return EMERGENCY_SIGNS.some((sign) => lower.includes(sign));
}
