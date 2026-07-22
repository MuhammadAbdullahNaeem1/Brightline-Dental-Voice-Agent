/**
 * Replay a full conversation against the running tool endpoint — the same
 * payload shape Vapi sends, without placing a call.
 *
 *   npm run dev          # in one terminal
 *   npm run smoke        # in another
 */
import { env } from "../src/lib/env";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";

const TURNS: Array<{ label: string; tool: string; args: Record<string, unknown> }> = [
  {
    label: 'Caller: "do you have anything Thursday afternoon?"',
    tool: "check_availability",
    args: { when: "thursday afternoon" },
  },
  {
    label: 'Caller: "my crown fell out and it really hurts"',
    tool: "escalate_to_human",
    args: { reason: "Crown fell out, severe pain", urgency: "emergency", name: "Dana Reyes", phone: "+15551234567" },
  },
  {
    label: 'Caller: "do you take Aetna?"',
    tool: "log_unknown_question",
    args: { question: "Do you take Aetna?", phone: "+15551234567" },
  },
  {
    label: 'Caller: "sometime, whenever works"',
    tool: "check_availability",
    args: { when: "sometime whenever" },
  },
  {
    label: 'Caller: "yesterday morning" (misheard input)',
    tool: "check_availability",
    args: { when: "yesterday morning" },
  },
];

async function call(tool: string, args: Record<string, unknown>) {
  const res = await fetch(`${BASE}/api/vapi/tools`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
    body: JSON.stringify({
      message: {
        type: "tool-calls",
        call: { id: `smoke-${Date.now()}` },
        toolCalls: [{ id: "tc-1", function: { name: tool, arguments: JSON.stringify(args) } }],
      },
    }),
  });

  if (!res.ok) return `HTTP ${res.status}`;
  const body = await res.json();
  return JSON.parse(body.results[0].result).speech;
}

async function main() {
  console.log(`Smoke-testing ${BASE}\n`);

  const unauth = await fetch(`${BASE}/api/vapi/tools`, { method: "POST", body: "{}" });
  console.log(`  auth guard: ${unauth.status === 401 ? "✓ rejects unsigned" : `✗ got ${unauth.status}`}\n`);

  for (const turn of TURNS) {
    console.log(turn.label);
    console.log(`  → ${await call(turn.tool, turn.args)}\n`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
