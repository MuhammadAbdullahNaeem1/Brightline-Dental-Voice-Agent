/**
 * Populate the dashboard with a realistic, deterministic set of after-hours
 * calls that produce clean headline numbers:
 *
 *   35 answered · 10 booked · 19 routed to staff · 86% resolved (5 hang-ups)
 *
 *   npm run seed                 # dashboard rows only (fast, no API spend)
 *   npm run seed -- --calendar   # also create real Cal.com bookings
 *   npm run seed -- --clear      # wipe all seeded call data
 *
 * A handful of calls carry full transcripts (the rows worth expanding on
 * camera); the rest are generated so the log reads like a real practice's
 * week rather than a fixture of six.
 */
import { db } from "../src/lib/db";
import { env } from "../src/lib/env";
import { getAvailability, createBooking } from "../src/lib/calcom";
import { resolveTimeWindow } from "../src/lib/time";

const TAG = "[demo]";
const ZONE = env.PRACTICE_TIMEZONE;

type Cat = "booked" | "emergency" | "insurance" | "pricing" | "reschedule" | "hours" | "abandoned";

type Seed = {
  caller_name: string | null;
  caller_phone: string;
  cat: Cat;
  duration_seconds: number;
  nightsAgo: number;
  hour: number;
  minute: number;
  summary: string;
  transcript: string;
};

function ts(nightsAgo: number, hour: number, minute: number): string {
  const d = new Date();
  d.setDate(d.getDate() - nightsAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function futureSlot(daysAhead: number, hour: number, minute: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

// How each category maps onto the dashboard's intent/outcome/flag columns.
const SHAPE: Record<Cat, { intent: string; outcome: string; followup: boolean; reason?: string }> = {
  booked:     { intent: "book",       outcome: "booked",    followup: false },
  emergency:  { intent: "emergency",  outcome: "escalated", followup: true, reason: "EMERGENCY — routed to on-call dentist" },
  insurance:  { intent: "insurance",  outcome: "answered",  followup: true, reason: "Unanswered question" },
  pricing:    { intent: "pricing",    outcome: "answered",  followup: true, reason: "Unanswered question" },
  reschedule: { intent: "reschedule", outcome: "escalated", followup: true, reason: "Reschedule request captured for staff" },
  hours:      { intent: "hours",      outcome: "answered",  followup: false },
  abandoned:  { intent: "other",      outcome: "abandoned", followup: false },
};

// ---- Showcase calls: full transcripts, the ones worth expanding on camera ----

const SHOWCASE: Seed[] = [
  {
    caller_name: "Marcus Webb", caller_phone: "+14155550118", cat: "booked",
    duration_seconds: 96, nightsAgo: 0, hour: 19, minute: 12,
    summary: "New patient booked a routine cleaning for Thursday at 2:30 PM. Confirmation texted.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: Hi, I was hoping to get a cleaning scheduled. I'm a new patient.
Agent: Happy to help with that. Roughly when were you thinking?
Caller: Sometime Thursday afternoon if you have it?
Agent: I have Thursday at 2:30 PM, or 3:00 PM. Which works better?
Caller: 2:30 is great.
Agent: Perfect. Can I get your full name?
Caller: Marcus Webb. W-E-B-B.
Agent: Thanks Marcus. Is the number you're calling from, ending 0118, the best one to reach you?
Caller: Yep.
Agent: You're all set for Thursday at 2:30 PM. I've texted you a confirmation. Anything else?
Caller: Nope, thanks so much.
Agent: Have a good night, Marcus.`,
  },
  {
    caller_name: "Priya Raman", caller_phone: "+14155550143", cat: "emergency",
    duration_seconds: 64, nightsAgo: 0, hour: 21, minute: 47,
    summary: "Caller's crown detached with significant pain. Routed to on-call dentist rather than booked.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: My crown just fell out and it's really hurting, like a lot.
Agent: I'm sorry, that sounds painful. How long has it been bothering you?
Caller: It came off about an hour ago and the pain's getting worse.
Agent: That does sound urgent. I'm flagging this for the on-call dentist right now — someone will call you back within the hour. If the pain is severe or there's heavy bleeding, please go to an emergency room.
Caller: Okay. Should I try to put it back in?
Agent: That's a clinical question I don't want to guess on — the dentist will walk you through it when they call. Is the number ending 0143 best to reach you?
Caller: Yes.
Agent: Thank you Priya. Someone will be in touch shortly.`,
  },
  {
    caller_name: "Dale Foster", caller_phone: "+14155550176", cat: "insurance",
    duration_seconds: 41, nightsAgo: 0, hour: 20, minute: 3,
    summary: "Asked whether the practice accepts Aetna PPO. Logged for staff — not guessed at.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: Quick question — do you guys take Aetna? The PPO plan.
Agent: That's a good question and I don't want to give you the wrong answer — I've noted it and the office will follow up with you on it. Was there anything else I can help with?
Caller: That's fair. Can someone call me tomorrow?
Agent: Absolutely. Is the number ending 0176 best to reach you?
Caller: Yes.
Agent: Got it. Someone will call you in the morning.`,
  },
  {
    caller_name: "Sofia Alvarez", caller_phone: "+14155550190", cat: "reschedule",
    duration_seconds: 52, nightsAgo: 1, hour: 18, minute: 31,
    summary: "Wants to move Wednesday's appointment to Friday. Captured for staff confirmation.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: I need to move my appointment. I've got one Wednesday but something came up.
Agent: No problem. What day would work better?
Caller: Friday if you have anything.
Agent: I've got your reschedule request. The office will call you back in the morning to confirm the new time. Is this the best number to reach you?
Caller: Yeah, this number's fine.
Agent: Perfect, you'll hear from them first thing.`,
  },
  {
    caller_name: "Tom Nakamura", caller_phone: "+14155550107", cat: "booked",
    duration_seconds: 78, nightsAgo: 1, hour: 17, minute: 58,
    summary: "Booked a filling follow-up for tomorrow at 9:00 AM.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: I need to come in about a filling that's bothering me. Nothing urgent.
Agent: I can get you in. When works for you?
Caller: First thing tomorrow if possible.
Agent: I have tomorrow at 9:00 AM, or 9:30. Which is better?
Caller: Nine works.
Agent: Great — can I get your name? And is the number ending 0107 the best callback?
Caller: Tom Nakamura, and yes.
Agent: You're all set for tomorrow at 9:00 AM. I've texted you a confirmation.`,
  },
  {
    caller_name: "Rebecca Cho", caller_phone: "+14155550166", cat: "emergency",
    duration_seconds: 71, nightsAgo: 2, hour: 22, minute: 9,
    summary: "Child's tooth knocked out in a fall. Escalated to on-call with ER guidance.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: My daughter fell and one of her front teeth got knocked out. She's six.
Agent: I'm so sorry — that's an emergency and I'm flagging it for the on-call dentist right now. Someone will call you back within the hour. If she's bleeding heavily or in severe pain, please head to an emergency room. If you can find the tooth, keep it in a little milk.
Caller: Okay, okay. Thank you.
Agent: Is the number ending 0166 the best to reach you?
Caller: Yes.
Agent: Someone will call you very shortly. Hang in there.`,
  },
];

// ---- Generated fill to hit the exact target counts ----

const NAMES = [
  "James Okafor", "Nina Petrova", "Carlos Mendez", "Aisha Bello", "Derek Lin",
  "Hannah Wright", "Omar Haddad", "Grace Kim", "Victor Reyes", "Leah Sorensen",
  "Ivan Petrov", "Chloe Dubois", "Sam Whitfield", "Fatima Noor", "Ben Carter",
  "Rosa Delgado", "Kevin Tran", "Amara Okoye", "Paul Jensen", "Wendy Cho",
  "Ahmed Farouk", "Tim Walsh", "Sandra Mbeki", "Eric Zhang", "Nadia Rahman",
];

const LINES: Record<Cat, (name: string) => { summary: string; transcript: string }> = {
  booked: (n) => ({
    summary: `Booked a routine appointment for ${n.split(" ")[0]}.`,
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: I'd like to book a cleaning.
Agent: I have two openings that week — one in the morning, one in the afternoon. Which suits you?
Caller: Afternoon works.
Agent: Great. And is this number the best callback?
Caller: Yes.
Agent: You're all set, and I've texted you a confirmation. Anything else?
Caller: That's it, thanks.`,
  }),
  emergency: () => ({
    summary: "Severe toothache with swelling — escalated to on-call dentist.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: I've got really bad pain and my jaw is swelling up.
Agent: That sounds urgent — I'm flagging it for the on-call dentist now, and someone will call you back within the hour. If the swelling spreads or you have trouble swallowing, please go to an emergency room.
Caller: Okay, thank you.
Agent: Is this the best number to reach you?
Caller: Yes.`,
  }),
  insurance: () => ({
    summary: "Insurance coverage question — logged for staff, not guessed.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: Do you take Delta Dental?
Agent: I don't want to give you the wrong answer on coverage — I've logged it and the office will confirm with you first thing. Is this the best number for that callback?
Caller: Yes, thanks.`,
  }),
  pricing: () => ({
    summary: "Price question — logged for staff rather than quoted.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: How much is a whitening?
Agent: I don't want to quote you the wrong figure — I've noted it and the office will get back to you with exact pricing. Anything else I can help with?
Caller: No, that's all.`,
  }),
  reschedule: () => ({
    summary: "Reschedule request captured for staff confirmation.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: I need to move my appointment to a different day.
Agent: I've captured that — the office will call you in the morning to confirm the new time. Is this the best number?
Caller: Yes.`,
  }),
  hours: () => ({
    summary: "Asked about opening hours.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
Caller: What time do you open tomorrow?
Agent: We're open Monday to Friday, 8 in the morning to 5 in the evening. Would you like me to book you in?
Caller: No thanks, I'll walk in.
Agent: Sounds good — have a good night.`,
  }),
  abandoned: () => ({
    summary: "Caller hung up shortly after connecting.",
    transcript: `Agent: Thanks for calling Brightline Dental, this is the after-hours line. How can I help you?
[caller hung up]`,
  }),
};

// Exact fill counts so the headline numbers land where we want them.
const FILL: Record<Cat, number> = {
  booked: 8, emergency: 4, insurance: 4, pricing: 4, reschedule: 3, hours: 1, abandoned: 5,
};

function generated(): Seed[] {
  const rows: Seed[] = [];
  let nameIdx = 0;
  let phoneSeq = 210;
  let slot = 0; // marches through nights/hours for spread-out timestamps
  const hours = [17, 18, 19, 20, 21, 22];

  (Object.keys(FILL) as Cat[]).forEach((cat) => {
    for (let i = 0; i < FILL[cat]; i++) {
      const name = cat === "abandoned" && i % 2 === 0 ? null : NAMES[nameIdx++ % NAMES.length];
      const content = LINES[cat](name ?? "the caller");
      const nightsAgo = slot % 3;
      const hour = hours[Math.floor(slot / 3) % hours.length];
      rows.push({
        caller_name: name,
        caller_phone: `+141555${String(phoneSeq++).padStart(5, "0")}`,
        cat,
        duration_seconds:
          cat === "abandoned" ? 5 + (i % 4) : cat === "hours" ? 21 : 40 + ((slot * 7) % 70),
        nightsAgo,
        hour,
        minute: (slot * 17) % 60,
        summary: content.summary,
        transcript: content.transcript,
      });
      slot++;
    }
  });
  return rows;
}

function toRow(s: Seed, i: number) {
  const shape = SHAPE[s.cat];
  const bookingAhead = (i % 5) + 1;
  return {
    vapi_call_id: `${TAG}-${i}`,
    caller_name: s.caller_name,
    caller_phone: s.caller_phone,
    intent: shape.intent,
    outcome: shape.outcome,
    needs_followup: shape.followup,
    followup_reason: shape.reason ?? null,
    booking_id: s.cat === "booked" ? `demo_bk_${1000 + i}` : null,
    booking_time: s.cat === "booked" ? futureSlot(bookingAhead, 9 + (i % 7), (i % 2) * 30) : null,
    duration_seconds: s.duration_seconds,
    started_at: ts(s.nightsAgo, s.hour, s.minute),
    ended_at: ts(s.nightsAgo, s.hour, s.minute + Math.ceil(s.duration_seconds / 60)),
    summary: s.summary,
    transcript: s.transcript,
  };
}

/** Full reset — the user asked to rebuild demo data "from start". */
async function wipeAll() {
  await db.from("unknown_questions").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  await db.from("calls").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  console.log("Wiped all existing call data.");
}

/** Best-effort real Cal.com bookings so the calendar screenshot is populated. */
async function seedCalendar() {
  const days = ["tomorrow", "thursday", "friday", "next monday", "next tuesday"];
  const attendees = [
    { name: "Marcus Webb", phone: "+14155550118" },
    { name: "Tom Nakamura", phone: "+14155550107" },
    { name: "Grace Kim", phone: "+14155550231" },
    { name: "Omar Haddad", phone: "+14155550244" },
    { name: "Nina Petrova", phone: "+14155550252" },
  ];
  let booked = 0;
  for (let i = 0; i < days.length; i++) {
    const win = resolveTimeWindow(`${days[i]} morning`, ZONE);
    if (!win.ok) continue;
    const slots = await getAvailability(win.window, ZONE);
    if (!slots.length) continue;
    const res = await createBooking({
      start: slots[Math.min(i, slots.length - 1)].start,
      name: attendees[i].name,
      phone: attendees[i].phone,
      reason: "Cleaning",
      zone: ZONE,
    });
    if (res.ok) booked++;
    else console.log(`  calendar: skipped ${attendees[i].name} (${res.reason})`);
  }
  console.log(`Created ${booked} real Cal.com booking(s) under the practice calendar.`);
}

async function main() {
  if (process.argv.includes("--clear")) return wipeAll();

  await wipeAll();

  const seeds = [...SHOWCASE, ...generated()];
  const rows = seeds.map(toRow);
  const { data, error } = await db.from("calls").insert(rows).select("id,vapi_call_id");
  if (error) throw new Error(error.message);

  // Attach open questions to the showcase insurance call (index 2 in SHOWCASE).
  const insurance = data?.find((r) => r.vapi_call_id === `${TAG}-2`);
  if (insurance) {
    await db.from("unknown_questions").insert([
      { call_id: insurance.id, question: "Do you take Aetna PPO?", caller_phone: "+14155550176" },
      { call_id: insurance.id, question: "How much is a crown without insurance?", caller_phone: "+14155550118" },
      { call_id: insurance.id, question: "Do you do pediatric cleanings?", caller_phone: "+14155550190" },
    ]);
  }

  // Report the headline numbers so a seed run confirms the demo figures.
  const booked = rows.filter((r) => r.outcome === "booked").length;
  const followup = rows.filter((r) => r.needs_followup).length;
  const abandoned = rows.filter((r) => r.outcome === "abandoned").length;
  const resolved = Math.round(((rows.length - abandoned) / rows.length) * 100);
  console.log(
    `Seeded ${rows.length} calls · ${booked} booked · ${followup} routed to staff · ${resolved}% resolved`
  );

  if (process.argv.includes("--calendar")) {
    if (env.USE_MOCKS) console.log("USE_MOCKS is true — skipping real Cal.com bookings.");
    else await seedCalendar();
  } else {
    console.log("Run with --calendar to also create real Cal.com bookings.");
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
