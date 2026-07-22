# After-Hours Front Desk

A voice AI receptionist for a dental practice. It answers calls after the office closes, identifies what the caller needs, checks a real calendar, books the appointment, texts a confirmation, and escalates anything it should not handle alone.

Built because missed after-hours calls are missed revenue: a practice that closes at 5pm loses every booking attempt made between 5pm and 8am.

## What it does

- **Books appointments** against live calendar availability, confirming by SMS
- **Triages emergencies** — a knocked-out tooth or heavy bleeding is never routed into a routine slot
- **Refuses to guess** on insurance, pricing, and clinical questions; logs them for staff instead
- **Escalates on failure** — if the booking system is unreachable it takes details and promises a callback rather than dropping the caller
- **Logs every call** to a live dashboard: caller, intent, outcome, transcript, follow-up flag

## Stack

| Layer | Choice |
|---|---|
| Orchestration | Vapi |
| LLM | Groq `llama-3.3-70b` (OpenAI-compatible — swap to OpenAI with one env change) |
| TTS | ElevenLabs Flash v2.5 |
| STT | Deepgram Nova-2 |
| Telephony / SMS | Twilio |
| Calendar | Cal.com API v2 |
| Data | Supabase (Postgres + realtime) |
| App | Next.js 15 on Vercel |

## Design notes

**Time resolution lives in code, not the prompt.** Callers say "Thursday afternoon"; the calendar needs `2026-07-23T12:00:00-07:00`. LLMs do date arithmetic confidently and wrongly, so the agent passes the caller's raw phrasing to a tool and never converts a date itself. See [`src/lib/time.ts`](src/lib/time.ts).

**The tool layer owns the wording.** Every tool returns the exact sentence the agent should speak. Leaving phrasing to the model at this boundary produces drift and raw timestamps read aloud.

**Emergency detection is defence-in-depth.** The model classifies urgency, and keyword screening in the tool layer independently catches what it mislabels.

**Failures stay conversational.** A database outage, a Cal.com error, or a slot taken mid-call all produce a natural spoken recovery. Nothing returns a 500 to someone on the phone.

**Latency:** streaming end-to-end, ~0.2s response delay, barge-in after two words.

## Running it

```bash
npm install
cp .env.example .env.local     # fill in keys
npm test                       # 25 tests, no API calls, no cost
```

Then create the database by pasting `supabase/schema.sql` into the Supabase SQL Editor.

Development runs against mocks (`USE_MOCKS=true`) so the full conversation — including unhappy paths — is testable without spending API credit or creating real calendar entries.

```bash
npm run dev
npm run smoke                  # replay a full conversation, no phone call
```

To go live:

```bash
ngrok http 3000                # copy the https URL into PUBLIC_BASE_URL
npm run sync                   # push the assistant definition to Vapi
```

Then attach your Twilio number to the assistant in the Vapi dashboard and call it.

## Cost control

`USE_MOCKS=true` and `TTS_PROVIDER=vapi` are the development defaults. ElevenLabs' free tier is ~10k characters per month — roughly 15 minutes of speech — so premium voice is reserved for demo recordings. Logic changes are verified with `npm test` and `npm run smoke`, both free.

## Scope

MVP. Rescheduling captures the request for staff rather than mutating the calendar directly, and there is no patient-record lookup or HIPAA posture — both are deliberate boundaries, not oversights.
