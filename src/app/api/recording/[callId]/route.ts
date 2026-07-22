import { NextResponse } from "next/server";
import { env } from "@/lib/env";

/**
 * Streams a call recording.
 *
 * Vapi's stored `recordingUrl` is a raw R2 path that requires Vapi's own
 * credentials, so a browser cannot play it. Vapi also mints presigned URLs,
 * but those expire. Rather than store a URL that goes stale, we keep the Vapi
 * call id and fetch a fresh presigned URL on demand here — so a recording in
 * the portfolio still plays months later.
 */

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ callId: string }> }) {
  const { callId } = await ctx.params;

  const callRes = await fetch(`https://api.vapi.ai/call/${callId}`, {
    headers: { Authorization: `Bearer ${env.VAPI_PRIVATE_KEY}` },
    cache: "no-store",
  });
  if (!callRes.ok) {
    return NextResponse.json({ error: "call not found" }, { status: 404 });
  }

  const artifact = (await callRes.json())?.artifact ?? {};
  const url: string | undefined = artifact.presignedMonoUrl ?? artifact.presignedStereoUrl;
  if (!url) {
    return NextResponse.json({ error: "no recording" }, { status: 404 });
  }

  const audio = await fetch(url, { cache: "no-store" });
  if (!audio.ok || !audio.body) {
    return NextResponse.json({ error: "recording unavailable" }, { status: 502 });
  }

  return new NextResponse(audio.body, {
    headers: {
      "Content-Type": audio.headers.get("content-type") ?? "audio/wav",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
