/**
 * Push the assistant definition in src/lib/assistant.ts to Vapi.
 *
 *   npm run sync
 *
 * Creates on first run, updates thereafter (id cached in .vapi-assistant-id).
 * Requires PUBLIC_BASE_URL to be reachable — ngrok in dev, Vercel in prod.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { assistantConfig } from "../src/lib/assistant";
import { env } from "../src/lib/env";

const ID_FILE = ".vapi-assistant-id";
const API = "https://api.vapi.ai/assistant";

async function main() {
  if (!env.PUBLIC_BASE_URL) {
    throw new Error("PUBLIC_BASE_URL is not set — start ngrok and put the https URL in .env.local");
  }
  if (env.PUBLIC_BASE_URL.includes("localhost")) {
    throw new Error("PUBLIC_BASE_URL is localhost; Vapi's servers cannot reach it. Use ngrok.");
  }

  const existing = existsSync(ID_FILE) ? readFileSync(ID_FILE, "utf8").trim() : null;
  const config = assistantConfig();

  const res = await fetch(existing ? `${API}/${existing}` : API, {
    method: existing ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${env.VAPI_PRIVATE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(config),
  });

  const body = await res.json();
  if (!res.ok) {
    console.error(JSON.stringify(body, null, 2));
    throw new Error(`Vapi ${res.status}`);
  }

  writeFileSync(ID_FILE, body.id);
  console.log(`${existing ? "Updated" : "Created"} assistant ${body.id}`);
  console.log(`  voice:  ${config.voice.provider} (TTS_PROVIDER=${env.TTS_PROVIDER})`);
  console.log(`  model:  ${config.model.provider}/${config.model.model}`);
  console.log(`  tools:  ${config.model.tools.length} → ${env.PUBLIC_BASE_URL}/api/vapi/tools`);
  console.log(`  mocks:  ${env.USE_MOCKS ? "ON (no real bookings)" : "OFF (live Cal.com + SMS)"}`);
  console.log(`\nAttach your Twilio number to this assistant in the Vapi dashboard.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
