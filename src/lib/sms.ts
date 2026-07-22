import { env } from "./env";

/**
 * SMS confirmations. Mocked by default — Twilio trial credit is finite and
 * most development runs never need a real text to go out.
 */

export const sentInMock: Array<{ to: string; body: string }> = [];

export async function sendSms(to: string, body: string): Promise<{ ok: boolean; error?: string }> {
  if (env.USE_MOCKS || !env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) {
    sentInMock.push({ to, body });
    console.log(`[sms:mock] → ${to}: ${body}`);
    return { ok: true };
  }

  try {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization:
            "Basic " +
            Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64"),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: to, From: env.TWILIO_PHONE_NUMBER ?? "", Body: body }),
      }
    );

    if (!res.ok) {
      const detail = await res.text();
      console.error("[sms] twilio error", res.status, detail);
      return { ok: false, error: `twilio_${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    // Never let a failed text break the call flow.
    console.error("[sms] send failed", err);
    return { ok: false, error: "network" };
  }
}
