import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

/**
 * Server-side Supabase client. Uses the service role key, so it must never be
 * imported into a client component.
 */
export const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

export type CallRow = {
  id: string;
  vapi_call_id: string | null;
  caller_phone: string | null;
  caller_name: string | null;
  intent: string | null;
  outcome: string | null;
  needs_followup: boolean;
  followup_reason: string | null;
  booking_id: string | null;
  booking_time: string | null;
  transcript: string | null;
  summary: string | null;
  recording_url: string | null;
  duration_seconds: number | null;
  started_at: string;
  ended_at: string | null;
};

/**
 * Tools fire mid-call and may arrive before any row exists, so every write
 * upserts on the Vapi call id rather than assuming an insert already happened.
 */
export async function upsertCall(
  vapiCallId: string,
  patch: Partial<Omit<CallRow, "id" | "vapi_call_id">>
): Promise<CallRow | null> {
  const { data, error } = await db
    .from("calls")
    .upsert({ vapi_call_id: vapiCallId, ...patch }, { onConflict: "vapi_call_id" })
    .select()
    .single();

  if (error) {
    // A failed log must never fail the call — the caller is still on the line.
    console.error("[db] upsertCall failed", error.message);
    return null;
  }
  return data as CallRow;
}

export async function logUnknownQuestion(input: {
  vapiCallId: string;
  question: string;
  callerPhone?: string;
}) {
  const call = await upsertCall(input.vapiCallId, {
    needs_followup: true,
    followup_reason: "Unanswered question",
  });

  const { error } = await db.from("unknown_questions").insert({
    call_id: call?.id ?? null,
    question: input.question,
    caller_phone: input.callerPhone ?? null,
  });
  if (error) console.error("[db] logUnknownQuestion failed", error.message);
}
