-- After-Hours Front Desk — call logging schema.
-- Run in Supabase SQL Editor.

create table if not exists calls (
  id uuid primary key default gen_random_uuid(),
  vapi_call_id text unique,
  caller_phone text,
  caller_name text,

  -- What the caller wanted. Set by the agent mid-call, refined at end-of-call.
  intent text check (intent in (
    'book', 'reschedule', 'cancel', 'hours', 'pricing',
    'insurance', 'emergency', 'other'
  )),
  -- How the call actually ended.
  outcome text check (outcome in (
    'booked', 'rescheduled', 'cancelled', 'answered',
    'escalated', 'abandoned', 'failed'
  )),

  -- Emergencies and anything the agent could not confidently handle.
  -- The dashboard sorts on this: it is the practice's morning to-do list.
  needs_followup boolean not null default false,
  followup_reason text,

  booking_id text,
  booking_time timestamptz,

  transcript text,
  summary text,
  recording_url text,

  duration_seconds int,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

-- Questions the agent was asked but had no answer for. Every row here is a gap
-- in the practice's knowledge base, and reviewing them is how the agent improves.
create table if not exists unknown_questions (
  id uuid primary key default gen_random_uuid(),
  call_id uuid references calls(id) on delete cascade,
  question text not null,
  caller_phone text,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists calls_started_at_idx on calls (started_at desc);
create index if not exists calls_followup_idx on calls (needs_followup) where needs_followup;
create index if not exists unknown_open_idx on unknown_questions (resolved) where not resolved;

-- The dashboard reads through the anon key and writes only via service role,
-- so anon gets read access and nothing else.
alter table calls enable row level security;
alter table unknown_questions enable row level security;

drop policy if exists "public read calls" on calls;
create policy "public read calls" on calls for select using (true);

drop policy if exists "public read unknowns" on unknown_questions;
create policy "public read unknowns" on unknown_questions for select using (true);

-- Realtime: the dashboard row that appears live during the demo.
alter publication supabase_realtime add table calls;
