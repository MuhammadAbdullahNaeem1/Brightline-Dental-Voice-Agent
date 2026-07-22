import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { upsertCall } from "@/lib/db";

/**
 * Lifecycle events from Vapi. The one that matters is `end-of-call-report`,
 * which carries the transcript, recording, and summary.
 */

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (req.headers.get("x-vapi-secret") !== env.VAPI_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const message = (await req.json())?.message ?? {};
  const callId: string | undefined = message?.call?.id;
  if (!callId) return NextResponse.json({ ok: true });

  switch (message.type) {
    case "status-update":
      if (message.status === "in-progress") {
        await upsertCall(callId, {
          caller_phone: message?.call?.customer?.number ?? null,
          started_at: new Date().toISOString(),
        });
      }
      break;

    case "end-of-call-report": {
      const durationSeconds = Math.round(message?.durationSeconds ?? 0);
      await upsertCall(callId, {
        transcript: message?.transcript ?? null,
        summary: message?.summary ?? null,
        recording_url: message?.recordingUrl ?? message?.stereoRecordingUrl ?? null,
        duration_seconds: durationSeconds,
        ended_at: new Date().toISOString(),
        // A very short call with no prior outcome means nobody was helped.
        ...(durationSeconds < 8 ? { outcome: "abandoned" as const } : {}),
      });
      break;
    }
  }

  return NextResponse.json({ ok: true });
}
