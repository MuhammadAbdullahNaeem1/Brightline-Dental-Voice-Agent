"use client";

import { useEffect, useRef, useState } from "react";
import Vapi from "@vapi-ai/web";

/**
 * Browser mic call to the same assistant that answers the phone.
 *
 * This exists because dialling the US Twilio number from outside the US means
 * international charges and the trial interstitial. A web call hits the exact
 * same assistant, tools, and Cal.com booking flow with no telephony leg — and
 * records cleanly for the demo.
 */

const ASSISTANT_ID = "1390a7ba-5f50-4413-9741-27d8d7834b91";

type Line = { role: "assistant" | "user"; text: string };

export function WebCall() {
  const vapiRef = useRef<Vapi | null>(null);
  const [state, setState] = useState<"idle" | "connecting" | "live">("idle");
  const [speaking, setSpeaking] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);

  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY;
    if (!key) return;
    const vapi = new Vapi(key);
    vapiRef.current = vapi;

    vapi.on("call-start", () => setState("live"));
    vapi.on("call-end", () => {
      setState("idle");
      setSpeaking(false);
    });
    vapi.on("speech-start", () => setSpeaking(true));
    vapi.on("speech-end", () => setSpeaking(false));
    vapi.on("message", (msg: { type?: string; role?: string; transcriptType?: string; transcript?: string }) => {
      // Only final transcripts, so the log doesn't flicker word-by-word.
      if (msg.type === "transcript" && msg.transcriptType === "final") {
        setLines((prev) => [
          ...prev,
          { role: msg.role === "assistant" ? "assistant" : "user", text: msg.transcript ?? "" },
        ]);
      }
    });
    vapi.on("error", (e: unknown) => console.error("[vapi]", e));

    return () => {
      vapi.stop();
    };
  }, []);

  const start = () => {
    setLines([]);
    setState("connecting");
    // A browser call has no caller ID, so give the agent a number to confirm —
    // otherwise the demo falls back to reciting digits, the exact failure mode
    // caller ID is meant to avoid. Mirrors what Twilio provides on a real call.
    vapiRef.current?.start(ASSISTANT_ID, {
      variableValues: { "customer.number": "+14155550123" },
    } as Record<string, unknown>);
  };

  const stop = () => vapiRef.current?.stop();

  return (
    <div className="mb-8 rounded-xl border border-neutral-200 bg-neutral-50/50 p-4 dark:border-neutral-800 dark:bg-neutral-900/40">
      <div className="flex items-center gap-4">
        {state === "idle" ? (
          <button
            onClick={start}
            className="flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            <span className="text-base">📞</span> Talk to the front desk
            <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide dark:bg-black/10">
              Live demo
            </span>
          </button>
        ) : (
          <button
            onClick={stop}
            className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-500"
          >
            <span className="h-2.5 w-2.5 rounded-sm bg-white" /> End call
          </button>
        )}

        <div className="text-sm text-neutral-500">
          {state === "idle" &&
            "Try it yourself — speak with the live agent right in your browser, no phone needed. It books into a real calendar."}
          {state === "connecting" && "Connecting…"}
          {state === "live" && (
            <span className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                <span
                  className={`absolute inline-flex h-full w-full rounded-full bg-emerald-400 ${
                    speaking ? "animate-ping" : ""
                  }`}
                />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
              </span>
              {speaking ? "Agent speaking…" : "Listening…"}
            </span>
          )}
        </div>
      </div>

      {lines.length > 0 && (
        <div className="mt-4 max-h-48 space-y-2 overflow-y-auto rounded-lg border border-neutral-200 bg-white p-3 text-sm dark:border-neutral-800 dark:bg-neutral-950">
          {lines.map((line, i) => (
            <div key={i} className={line.role === "assistant" ? "" : "text-neutral-500"}>
              <span className="font-medium">{line.role === "assistant" ? "Agent" : "You"}:</span>{" "}
              {line.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
