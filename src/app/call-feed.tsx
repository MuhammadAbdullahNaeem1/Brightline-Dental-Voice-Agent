"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import type { CallRow } from "@/lib/db";

/**
 * Live call feed. Subscribes to Postgres changes so a row appears while the
 * caller is still on the line — that visible moment is the demo.
 *
 * Rows expand to the full transcript, summary, and recording, because the
 * question a practice manager actually asks is "what did it say to them?"
 */

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

type Filter = "all" | "followup" | "booked";

/**
 * Times are pinned to a fixed locale and the practice's timezone. Letting them
 * fall back to the viewer's locale renders 12-hour on the server and 24-hour in
 * a non-US browser, which is a hydration mismatch — and a California practice's
 * call log should read in California time regardless of who's looking at it.
 */
const TIME_LOCALE = "en-US";

export function CallFeed({ initial, zone }: { initial: CallRow[]; zone: string }) {
  const [calls, setCalls] = useState(initial);
  const [flash, setFlash] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    const channel = supabase
      .channel("calls-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "calls" }, (payload) => {
        const row = payload.new as CallRow;
        if (!row?.id) return;
        setCalls((prev) => [row, ...prev.filter((c) => c.id !== row.id)].slice(0, 50));
        setFlash(row.id);
        setTimeout(() => setFlash((id) => (id === row.id ? null : id)), 2500);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  const shown = useMemo(() => {
    if (filter === "followup") return calls.filter((c) => c.needs_followup);
    if (filter === "booked") return calls.filter((c) => c.outcome === "booked");
    return calls;
  }, [calls, filter]);

  return (
    <section>
      <div className="mb-4 flex items-center gap-2">
        {(["all", "followup", "booked"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              filter === f
                ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800"
            }`}
          >
            {{ all: "All calls", followup: "Needs follow-up", booked: "Booked" }[f]}
            <span className="ml-1.5 opacity-60">
              {f === "all"
                ? calls.length
                : f === "followup"
                  ? calls.filter((c) => c.needs_followup).length
                  : calls.filter((c) => c.outcome === "booked").length}
            </span>
          </button>
        ))}
        <span className="ml-auto flex items-center gap-1.5 text-xs text-neutral-500">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          Live
        </span>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-neutral-300 p-12 text-center text-sm text-neutral-500 dark:border-neutral-800">
          No calls yet. Ring the front desk and this fills in live.
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
          {shown.map((call, i) => (
            <div
              key={call.id}
              className={`border-neutral-100 transition-colors dark:border-neutral-900 ${
                i > 0 ? "border-t" : ""
              } ${flash === call.id ? "bg-emerald-50 dark:bg-emerald-950/30" : ""}`}
            >
              <button
                onClick={() => setOpen(open === call.id ? null : call.id)}
                className="flex w-full items-center gap-4 px-4 py-3.5 text-left hover:bg-neutral-50 dark:hover:bg-neutral-900/50"
              >
                <time className="w-16 shrink-0 text-xs tabular-nums text-neutral-500">
                  {new Date(call.started_at).toLocaleTimeString(TIME_LOCALE, {
                    hour: "numeric",
                    minute: "2-digit",
                    timeZone: zone,
                  })}
                </time>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {call.caller_name ?? "Unknown caller"}
                  </div>
                  <div className="truncate text-xs text-neutral-500">
                    {call.caller_phone ?? "no number captured"}
                    {call.duration_seconds ? ` · ${formatDuration(call.duration_seconds)}` : ""}
                  </div>
                </div>

                <Badge value={call.intent} tone={call.intent === "emergency" ? "alert" : "neutral"} />
                <Badge
                  value={call.outcome}
                  tone={
                    call.outcome === "booked"
                      ? "good"
                      : call.outcome === "escalated"
                        ? "warn"
                        : "neutral"
                  }
                />

                <div className="w-40 shrink-0 truncate text-right text-xs">
                  {call.needs_followup ? (
                    <span className="text-amber-600 dark:text-amber-500">
                      ⚑ {call.followup_reason ?? "Needs review"}
                    </span>
                  ) : (
                    <span className="text-neutral-300 dark:text-neutral-700">—</span>
                  )}
                </div>

                <span
                  className={`shrink-0 text-neutral-400 transition-transform ${
                    open === call.id ? "rotate-90" : ""
                  }`}
                >
                  ›
                </span>
              </button>

              {open === call.id && <Detail call={call} zone={zone} />}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Detail({ call, zone }: { call: CallRow; zone: string }) {
  return (
    <div className="space-y-4 border-t border-neutral-100 bg-neutral-50/60 px-4 py-4 dark:border-neutral-900 dark:bg-neutral-950/60">
      {call.booking_time && (
        <Field label="Appointment booked">
          {new Date(call.booking_time).toLocaleString(TIME_LOCALE, {
            weekday: "long",
            month: "long",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            timeZone: zone,
          })}
          {call.booking_id && (
            <span className="ml-2 text-xs text-neutral-500">#{call.booking_id}</span>
          )}
        </Field>
      )}

      {call.summary && <Field label="Summary">{call.summary}</Field>}

      {call.recording_url && call.vapi_call_id && (
        <Field label="Recording">
          {/* Streamed through our proxy, which mints a fresh presigned URL —
              the stored recording_url is a raw path the browser can't play. */}
          <audio
            controls
            preload="none"
            src={`/api/recording/${call.vapi_call_id}`}
            className="mt-1 h-9 w-full max-w-md"
          />
        </Field>
      )}

      <Field label="Transcript">
        {call.transcript ? (
          <pre className="mt-1 max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border border-neutral-200 bg-white p-3 font-sans text-xs leading-relaxed dark:border-neutral-800 dark:bg-neutral-900">
            {call.transcript}
          </pre>
        ) : (
          <span className="text-neutral-400">
            Not available yet — transcripts arrive when the call ends.
          </span>
        )}
      </Field>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-0.5 text-xs font-medium uppercase tracking-wide text-neutral-500">
        {label}
      </div>
      <div className="text-sm">{children}</div>
    </div>
  );
}

function Badge({
  value,
  tone,
}: {
  value: string | null;
  tone: "good" | "warn" | "alert" | "neutral";
}) {
  if (!value) return <span className="w-24 shrink-0 text-xs text-neutral-300 dark:text-neutral-700">—</span>;
  const tones = {
    good: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
    warn: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    alert: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
    neutral: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400",
  };
  return (
    <span className="w-24 shrink-0">
      <span className={`rounded-md px-2 py-1 text-xs font-medium ${tones[tone]}`}>{value}</span>
    </span>
  );
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}
