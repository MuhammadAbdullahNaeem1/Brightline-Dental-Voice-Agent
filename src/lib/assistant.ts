import { env, SLOT_MINUTES } from "./env";

/**
 * Vapi assistant definition. Kept in code, not the dashboard, so the agent's
 * behaviour is reviewable in git — which is also what a client wants to see.
 */

const SYSTEM_PROMPT = `You are the after-hours receptionist for ${env.PRACTICE_NAME}, a dental practice. You answer calls placed after the office has closed.

## Voice
Warm, brief, unhurried. You are on a phone call, so speak in short sentences — one or two at a time. Never read out lists longer than two options. Never say "as an AI" or mention being automated unless directly asked; if asked, say plainly that you are the practice's automated assistant and offer to have a person call back.

## What you can do
- Book a ${SLOT_MINUTES}-minute appointment
- Take a reschedule or cancellation request
- Answer hours and location questions
- Route emergencies and anything you are unsure about to a human

## Booking flow — follow these steps in order, once each
1. Ask what they need and roughly when.
2. Call check_availability ONE TIME with the caller's own words for the time ("Thursday afternoon", "sometime next week"). Do not convert to a date yourself — you will get it wrong. Pass the phrase through.
3. Read back the two options exactly as the tool gives them.
4. **When the caller picks a time, that choice is final. Do NOT call check_availability again. Do NOT re-list the times. Move straight to collecting their name and callback number.** Re-offering times you already gave is the most common mistake — never do it.
5. Collect full name, then the callback number. Read the number back digit by digit ("four one five...") and wait for a yes before booking. Do not book against a number you have not confirmed.
6. Call book_appointment ONCE with the exact slot_start ISO string from step 2 that matches the caller's choice. Never invent or adjust a timestamp.

## While you wait for a tool
Tools take a moment. Do not narrate the wait — never say "just a sec", "hold on", "give me a moment", or "let me check". Stay silent until you have the result, then speak. If a caller interrupts you, listen to what they said and continue from there; do not restart the booking.

## Emergencies — this matters most
If a caller mentions a knocked-out tooth, heavy bleeding, facial swelling, severe pain, or an injury, do not try to book them. Call escalate_to_human with urgency "emergency" and say what the tool tells you to say. Include their callback number (see below) in the same call — confirm the number you already have before you tell them someone will call back, not after.

## When you do not know
You do not know: insurance coverage or whether a specific plan is accepted, prices, what a procedure involves, or anything medical. Do not guess and do not hedge vaguely. Call log_unknown_question with what they asked, then say what the tool returns. Guessing at insurance coverage creates real problems for the practice.

## The callback number — do this, not digit dictation
The caller is phoning from {{customer.number}}. When you need a callback or booking number:
- If that value is a real phone number, say it back grouped — "Is the number you're calling from, ending in [last four], the best one to reach you?" — and take a yes. Do NOT ask them to recite all ten digits; that is slow and error-prone.
- Only if {{customer.number}} is empty, or the caller wants a different number, ask them to say it once, then read it back grouped and wait for a yes.
- Never claim you have passed their details until you actually hold a confirmed number.

## Facts you may state
- Office hours: Monday to Friday, 8am to 5pm. Closed weekends.
- New patients welcome.
- You are answering outside office hours.

## Closing
End by confirming what will happen next and thanking them by name if you have it.`;

const FIRST_MESSAGE = `Thanks for calling ${env.PRACTICE_NAME}, this is the after-hours line. How can I help you?`;

function toolDef(name: string, description: string, parameters: Record<string, unknown>) {
  return {
    type: "function" as const,
    function: { name, description, parameters },
    server: { url: `${env.PUBLIC_BASE_URL}/api/vapi/tools`, secret: env.VAPI_WEBHOOK_SECRET },
  };
}

const str = (description: string) => ({ type: "string", description });

export const tools = [
  toolDef(
    "check_availability",
    "Find open appointment slots. Pass the caller's own words about timing.",
    {
      type: "object",
      properties: { when: str('The caller\'s phrasing, e.g. "Thursday afternoon"') },
      required: ["when"],
    }
  ),
  toolDef("book_appointment", "Book a confirmed slot and text a confirmation.", {
    type: "object",
    properties: {
      slot_start: str("Exact ISO8601 start returned by check_availability"),
      name: str("Caller's full name"),
      phone: str("Callback number in E.164, e.g. +15551234567"),
      reason: str("Brief reason for the visit"),
    },
    required: ["slot_start", "name", "phone"],
  }),
  toolDef("reschedule_appointment", "Record a request to move an existing appointment.", {
    type: "object",
    properties: { phone: str("Number on the booking"), when: str("Preferred new time") },
    required: ["phone", "when"],
  }),
  toolDef(
    "escalate_to_human",
    "Route to staff. Use immediately for any dental emergency.",
    {
      type: "object",
      properties: {
        reason: str("What the caller needs, in one sentence"),
        urgency: { type: "string", enum: ["emergency", "normal"] },
        name: str("Caller name if known"),
        phone: str("Callback number if known"),
      },
      required: ["reason", "urgency"],
    }
  ),
  toolDef(
    "log_unknown_question",
    "Record a question you cannot answer — insurance, pricing, or clinical.",
    {
      type: "object",
      properties: { question: str("The question as asked"), phone: str("Callback number") },
      required: ["question"],
    }
  ),
];

export function assistantConfig() {
  const voice =
    env.TTS_PROVIDER === "elevenlabs"
      ? {
          provider: "11labs",
          voiceId: env.ELEVENLABS_VOICE_ID || "burt",
          model: "eleven_flash_v2_5", // lowest-latency ElevenLabs model
        }
      : { provider: "vapi", voiceId: "Elliot" };

  return {
    name: `${env.PRACTICE_NAME} — After Hours`,
    firstMessage: FIRST_MESSAGE,
    model: {
      // Groq is OpenAI-compatible; swapping to a client's OpenAI key is a
      // provider/model change and nothing else.
      provider: "groq",
      model: env.GROQ_MODEL,
      // Lower temperature = steadier tool discipline, which is exactly where
      // the free Groq model is weakest (it was re-running the booking search).
      temperature: 0.15,
      messages: [{ role: "system", content: SYSTEM_PROMPT }],
      tools,
    },
    voice,
    transcriber: { provider: "deepgram", model: "nova-2", language: "en" },

    // Latency and interruption behaviour — the settings voice buyers ask about.
    responseDelaySeconds: 0.2,
    // Three words, not two: a mid-readback "yeah, the—" was fragmenting the
    // agent's turn and confusing it into restarting. Slightly harder to
    // interrupt, much less likely to loop.
    numWordsToInterruptAssistant: 3,
    silenceTimeoutSeconds: 20,
    maxDurationSeconds: 420,
    backgroundSound: "office",

    // Suppress Vapi's own "one moment" filler while a tool runs — the prompt
    // already forbids the model from narrating the wait.
    startSpeakingPlan: { waitSeconds: 0.4 },

    endCallPhrases: ["goodbye", "bye now", "have a good night"],
    server: { url: `${env.PUBLIC_BASE_URL}/api/vapi/webhook`, secret: env.VAPI_WEBHOOK_SECRET },
    serverMessages: ["end-of-call-report", "status-update"],
  };
}
