# After-Hours Front Desk — AI Voice Receptionist

A voice AI agent that answers a dental practice's phone once the office
closes. It works out what the caller needs, checks a **real calendar**, books
the appointment, texts a confirmation, and escalates anything it should not
handle alone. Every call is transcribed, recorded, and logged to a live
dashboard so staff can see in the morning exactly what happened overnight.

Built because missed after-hours calls are missed revenue: a practice that
closes at 5pm loses every booking attempt made between 5pm and 8am, and most
of those callers never ring back.

- **Frontend / app:** Next.js 16 (App Router) + React 19 + Tailwind CSS 4 (dark theme)
- **Voice orchestration:** Vapi
- **LLM:** Groq (`llama-3.3-70b-versatile`) — OpenAI-compatible, so swapping providers is one env change
- **TTS:** ElevenLabs Flash v2.5 (dev falls back to Vapi's bundled voice to protect quota)
- **STT:** Deepgram Nova-2
- **Telephony / SMS:** Twilio
- **Calendar:** Cal.com API v2
- **Data:** Supabase (Postgres + Realtime + row-level security)
- **Validation:** Zod (env + every tool argument)
- **Date handling:** Luxon (`src/lib/time.ts` — deliberately *not* the LLM)
- **Tests:** Vitest — 26 tests, fully mocked, no API spend

---

## Demo



https://github.com/user-attachments/assets/0a34135e-cefc-4d76-ace9-7e55407b7701



<!-- Optional, for the nicest GitHub embed: drag demo.mp4 into a GitHub
     issue or PR comment and swap in the user-attachments URL it generates. The
     relative paths above already work once this folder is committed. -->

## Screenshots

**Live dashboard — headline numbers, browser test call, and the night's call feed:**

<img width="1905" height="896" alt="Brightline-Dental-Voice-Agent-1" src="https://github.com/user-attachments/assets/ba5b3c33-ca4e-4516-9170-859d8d4f8b96" />


**Every call expands into outcome, summary, recording, and full transcript:**

<img width="1833" height="818" alt="Brightline-Dental-Voice-Agent-3" src="https://github.com/user-attachments/assets/b93762fb-624f-457f-9e21-2a01adc01875" />


**Bookings land on the real Cal.com calendar, not a mock:**

<img width="1920" height="938" alt="Brightline-Dental-Voice-Agent-2" src="https://github.com/user-attachments/assets/a66055d6-d339-47b5-8f04-711fc83b5f7d" />


---

## How it's built

```
   ☎ Caller  ──── Twilio number ────►┌──────────────────────────────────────────┐
                                     │                  Vapi                     │
                                     │  Deepgram Nova-2 (STT) → Groq LLM →       │
                                     │  ElevenLabs (TTS)  ·  barge-in, streaming │
                                     └──────┬─────────────────────────┬─────────┘
                                            │ tool calls              │ lifecycle
                                            │ (x-vapi-secret)         │ events
                                            ▼                         ▼
                          ┌──────────────────────────┐  ┌──────────────────────────┐
                          │ POST /api/vapi/tools      │  │ POST /api/vapi/webhook    │
                          │ batched dispatch → speech │  │ status-update,            │
                          └────────────┬─────────────┘  │ end-of-call-report        │
                                       │                 └────────────┬─────────────┘
                                       ▼                              │
        ┌────────────────────────────────────────────────────┐        │
        │              src/lib/tools.ts (5 tools)             │        │
        │  check_availability · book_appointment              │        │
        │  reschedule_appointment · escalate_to_human         │        │
        │  log_unknown_question                               │        │
        │  every handler returns the exact sentence to speak  │        │
        └───┬──────────────┬───────────────┬─────────────┬───┘        │
            │              │               │             │            │
            ▼              ▼               ▼             ▼            ▼
     ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌──────────────────────────┐
     │  time.ts   │ │ calcom.ts  │ │   sms.ts   │ │  Supabase (db.ts)         │
     │ "Thursday  │ │ availability│ │  Twilio    │ │  calls · unknown_questions│
     │ afternoon" │ │ + booking   │ │  confirm   │ │  RLS: anon read-only      │
     │  → ISO8601 │ │  (mockable) │ │            │ └────────────┬─────────────┘
     └────────────┘ └────────────┘ └────────────┘              │ realtime
                                                                ▼
                                          ┌──────────────────────────────────┐
                                          │  Next.js dashboard (/)            │
                                          │  stats · call feed · web test call│
                                          │  GET /api/recording/[callId]      │
                                          └──────────────────────────────────┘

  USE_MOCKS=true swaps Cal.com and Twilio for deterministic in-memory fakes,
  so the whole conversation — including unhappy paths — runs at zero cost.
```

**How a call flows through the system:** Twilio hands the call to Vapi, which
streams audio through Deepgram, the Groq LLM, and ElevenLabs. Whenever the
agent needs something factual it calls a tool, and every tool hits a single
authenticated endpoint that dispatches to a handler, validates the arguments
with Zod, and returns the literal sentence the agent should speak. When the
call ends, Vapi posts an end-of-call report carrying the transcript, summary,
and recording, which is written to Supabase and appears on the dashboard in
real time.

---

## Design notes

**Time resolution lives in code, not the prompt.** Callers say "Thursday
afternoon"; the calendar needs `2026-07-23T12:00:00-07:00`. LLMs do date
arithmetic confidently and wrongly, so the agent is instructed to pass the
caller's raw phrasing straight through and never convert a date itself.
`resolveTimeWindow()` handles weekdays, dayparts, "next", past-referring
phrases, and a 90-day horizon, returning a typed failure the agent knows how
to speak. See `src/lib/time.ts`.

**The tool layer owns the wording.** Every handler returns a `speech` string.
Leaving phrasing to the model at this boundary produces drift and raw
timestamps read aloud to callers.

**Phone numbers are read back deterministically.** The prompt asks the model to
confirm the number, but it does not reliably comply — so `book_appointment`
spells the digits back in the confirmation regardless. A wrong digit surfaces
on the call rather than as a no-show.

**Emergency detection is defence in depth.** The model classifies urgency, and
a keyword screen in the tool layer independently catches what it mislabels.
Either path routes to a human and, if configured, SMS-alerts the on-call
number.

**Failures stay conversational.** A Cal.com outage, a slot taken mid-call, or
an unhandled exception all produce a natural spoken recovery. Nothing returns
a 500 to someone holding a phone.

**The assistant definition is code, not dashboard state.** `src/lib/assistant.ts`
holds the system prompt, tool schemas, voice, and latency settings, and
`npm run sync` pushes it to Vapi — so the agent's behaviour is reviewable in
git.

**Latency:** streaming end to end, ~0.2s response delay, barge-in after three
words.

---

## Project layout

```
after-hours-front-desk/
├── src/
│   ├── app/
│   │   ├── page.tsx                     # dashboard: stats + feed (server component)
│   │   ├── call-feed.tsx                # realtime call list, expandable rows
│   │   ├── web-call.tsx                 # browser test call via @vapi-ai/web
│   │   ├── layout.tsx  ·  globals.css
│   │   └── api/
│   │       ├── vapi/tools/route.ts      # single batched tool endpoint
│   │       ├── vapi/webhook/route.ts    # status-update + end-of-call-report
│   │       └── recording/[callId]/route.ts  # streams a fresh presigned recording
│   └── lib/
│       ├── assistant.ts                 # Vapi assistant: prompt, tools, voice
│       ├── tools.ts                     # the 5 tool handlers
│       ├── time.ts                      # caller phrasing → ISO8601 window
│       ├── calcom.ts                    # availability + booking (mockable)
│       ├── sms.ts                        # Twilio confirmations
│       ├── db.ts                         # Supabase client + CallRow
│       ├── env.ts                        # Zod-validated env, fails at boot
│       ├── time.test.ts                  # 14 tests
│       └── tools.test.ts                 # 12 tests
├── scripts/
│   ├── sync-assistant.ts                # push assistant definition to Vapi
│   ├── smoke.ts                         # replay a full conversation, no phone call
│   └── seed-demo.ts                     # populate the dashboard with realistic calls
├── supabase/schema.sql                  # calls + unknown_questions + RLS + realtime
├── .env.example
└── vitest.config.ts
```

---

## Getting set up

### You'll need

- Node.js 20+
- A Supabase project → https://supabase.com
- A Vapi account → https://vapi.ai
- A Groq API key → https://console.groq.com/keys
- *(optional, for real calls)* Twilio, Cal.com, and ElevenLabs keys

### 1. Install and configure

```bash
npm install
cp .env.example .env.local     # then fill in the keys
```

`src/lib/env.ts` validates everything with Zod at boot, so a missing key fails
immediately instead of mid-call.

### 2. Create the database

Paste `supabase/schema.sql` into the Supabase **SQL Editor** and run it. That
creates the `calls` and `unknown_questions` tables, the indexes the dashboard
sorts on, read-only RLS policies for the anon key, and adds `calls` to the
realtime publication.

### 3. Run it against mocks (free)

```bash
npm test                       # 26 tests, no API calls, no cost
npm run dev                    # dashboard at http://localhost:3000
npm run smoke                  # replay a full conversation in another terminal
```

`USE_MOCKS=true` is the default. Cal.com and Twilio are replaced with
deterministic in-memory fakes, so the entire conversation — including slot
collisions, API outages, and emergency escalation — is testable without
spending credit or creating real calendar entries.

Want the dashboard populated for a demo?

```bash
npm run seed                   # dashboard rows only, no API spend
npm run seed -- --calendar     # also create real Cal.com bookings
npm run seed -- --clear        # wipe seeded data
```

---

## Going live on a real phone number

```bash
ngrok http 3000                # copy the https URL into PUBLIC_BASE_URL
npm run sync                   # push the assistant definition to Vapi
```

Then attach your Twilio number to the assistant in the Vapi dashboard and call
it. Set `USE_MOCKS=false` once the Cal.com and Twilio keys are filled in, and
flip `TTS_PROVIDER=elevenlabs` for the demo-quality voice.

---

## Configuration

| Variable | Purpose |
|---|---|
| `VAPI_PRIVATE_KEY` / `NEXT_PUBLIC_VAPI_PUBLIC_KEY` | Vapi server + browser SDK |
| `VAPI_WEBHOOK_SECRET` | Shared secret; both webhook routes reject anything else |
| `GROQ_API_KEY` / `GROQ_MODEL` | LLM (OpenAI-compatible endpoint) |
| `TTS_PROVIDER` | `vapi` (cheap, default) or `elevenlabs` |
| `ELEVENLABS_API_KEY` / `ELEVENLABS_VOICE_ID` | Premium voice |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_PHONE_NUMBER` | Number + SMS |
| `CALCOM_API_KEY` / `CALCOM_EVENT_TYPE_ID` / `BOOKING_EMAIL_BASE` | Real availability and booking |
| `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Call logging |
| `PUBLIC_BASE_URL` | Where Vapi calls back — ngrok in dev, Vercel in prod. No trailing slash |
| `PRACTICE_NAME` / `PRACTICE_TIMEZONE` / `PRACTICE_FALLBACK_PHONE` | Practice config + emergency SMS target |
| `USE_MOCKS` | `true` (default) runs the whole flow with no API spend |

---

## The agent's tools

| Tool | What it does |
|---|---|
| `check_availability` | Resolves the caller's phrasing to a window, returns at most **two** spoken options |
| `book_appointment` | Creates the Cal.com booking, texts a confirmation, spells the number back |
| `reschedule_appointment` | Captures the request and flags it for staff (does not mutate the calendar) |
| `escalate_to_human` | Routes to staff; emergencies also SMS the on-call number |
| `log_unknown_question` | Records insurance / pricing / clinical questions instead of guessing |

---

## Things to try

Call the number (or use the in-browser test call on the dashboard) and try:

- "I'd like to book an appointment for Thursday afternoon." — the happy path
- "Do you take Delta Dental?" — logged as an unknown question, never guessed at
- "My tooth got knocked out." — skips booking entirely, escalates as an emergency
- "How much is a cleaning?" — pricing is out of scope by design; staff follow up
- "Can I move my appointment to next week?" — captured for staff, calendar untouched
- Interrupt it mid-sentence — barge-in resumes rather than restarting the booking

---

## Cost control

`USE_MOCKS=true` and `TTS_PROVIDER=vapi` are the development defaults.
ElevenLabs' free tier is roughly 10k characters per month — about 15 minutes of
speech — so premium voice is reserved for demo recordings. Logic changes are
verified with `npm test` and `npm run smoke`, both free.

---

## Scope

This is an MVP with deliberate boundaries, not oversights:

- Rescheduling captures the request for staff rather than mutating the calendar
  (Cal.com lookup-by-phone is unreliable for voice-created bookings)
- No patient-record lookup and no HIPAA posture
- Insurance, pricing, and clinical questions are always routed to a human

Recordings are fetched through `/api/recording/[callId]`, which mints a fresh
presigned URL from Vapi on each request — stored URLs expire, and a demo that
still plays months later is worth the extra hop.


https://github.com/user-attachments/assets/b96abacc-e5f8-4a89-9d2f-aa8a74945ec6

