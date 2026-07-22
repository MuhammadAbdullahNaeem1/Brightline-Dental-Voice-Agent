import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import {
  bookAppointment,
  checkAvailability,
  escalateToHuman,
  logUnknown,
  rescheduleAppointment,
  schemas,
  type ToolResult,
} from "@/lib/tools";

/**
 * Single endpoint Vapi calls for every tool.
 *
 * Vapi batches tool calls and expects `{ results: [{ toolCallId, result }] }`
 * back. Anything else and the agent stalls mid-sentence.
 */

export const runtime = "nodejs";
export const maxDuration = 20;

type VapiToolCall = {
  id: string;
  function: { name: string; arguments: string | Record<string, unknown> };
};

export async function POST(req: Request) {
  if (req.headers.get("x-vapi-secret") !== env.VAPI_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const message = body?.message ?? {};
  const callId: string = message?.call?.id ?? "unknown";
  const toolCalls: VapiToolCall[] = message?.toolCalls ?? message?.toolCallList ?? [];

  const results = await Promise.all(
    toolCalls.map(async (call) => {
      const name = call.function?.name;
      const args =
        typeof call.function?.arguments === "string"
          ? safeParse(call.function.arguments)
          : (call.function?.arguments ?? {});

      try {
        const result = await dispatch(name, args, callId);
        return { toolCallId: call.id, result: JSON.stringify(result) };
      } catch (err) {
        // The caller is mid-conversation. Return speakable recovery, not a 500.
        console.error(`[tools] ${name} threw`, err);
        return {
          toolCallId: call.id,
          result: JSON.stringify({
            speech:
              "I'm having a little trouble with our system right now. Let me take your number and have the office call you back.",
            data: { ok: false, reason: "internal_error" },
          } satisfies ToolResult),
        };
      }
    })
  );

  return NextResponse.json({ results });
}

async function dispatch(
  name: string,
  raw: Record<string, unknown>,
  callId: string
): Promise<ToolResult> {
  switch (name) {
    case "check_availability":
      return checkAvailability(schemas.check_availability.parse(raw), callId);
    case "book_appointment":
      return bookAppointment(schemas.book_appointment.parse(raw), callId);
    case "reschedule_appointment":
      return rescheduleAppointment(schemas.reschedule_appointment.parse(raw), callId);
    case "escalate_to_human":
      return escalateToHuman(schemas.escalate_to_human.parse(raw), callId);
    case "log_unknown_question":
      return logUnknown(schemas.log_unknown_question.parse(raw), callId);
    default:
      throw new Error(`unknown tool: ${name}`);
  }
}

function safeParse(s: string): Record<string, unknown> {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}
