import { db, type CallRow } from "@/lib/db";
import { env } from "@/lib/env";
import { CallFeed } from "./call-feed";
import { WebCall } from "./web-call";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { data } = await db
    .from("calls")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(50);

  const calls = (data ?? []) as CallRow[];
  const booked = calls.filter((c) => c.outcome === "booked").length;
  const followups = calls.filter((c) => c.needs_followup).length;
  // "Handled" = the caller reached a real conclusion: booked, answered, or
  // correctly routed to staff. Only a hang-up (abandoned) counts against it —
  // escalating an emergency is the agent succeeding, not failing.
  const handled = calls.filter((c) => c.outcome !== "abandoned").length;
  const rate = calls.length ? Math.round((handled / calls.length) * 100) : 0;

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8 flex items-end justify-between border-b border-neutral-200 pb-6 dark:border-neutral-800">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{env.PRACTICE_NAME}</h1>
          <p className="mt-0.5 text-sm text-neutral-500">
            After-hours front desk · calls answered while the office is closed
          </p>
        </div>
        <div className="text-right text-xs text-neutral-500">
          <div className="font-medium text-neutral-700 dark:text-neutral-300">
            Mon–Fri, 8:00 AM – 5:00 PM
          </div>
          <div>{env.PRACTICE_TIMEZONE.replace("_", " ")}</div>
        </div>
      </header>

      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Calls answered" value={calls.length} sub="none sent to voicemail" />
        <Stat label="Appointments booked" value={booked} sub="on the calendar" tone="good" />
        <Stat
          label="Routed to staff"
          value={followups}
          sub="emergencies & questions flagged"
          tone={followups > 0 ? "warn" : undefined}
        />
        <Stat label="Resolved, not missed" value={`${rate}%`} sub="booked, answered, or routed" tone="good" />
      </div>

      <WebCall />

      <CallFeed initial={calls} zone={env.PRACTICE_TIMEZONE} />

      <footer className="mt-10 border-t border-neutral-200 pt-4 text-xs text-neutral-400 dark:border-neutral-800">
        Every call is transcribed and recorded. Emergencies and unanswered questions are flagged
        for staff rather than guessed at.
      </footer>
    </main>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: number | string;
  sub: string;
  tone?: "good" | "warn";
}) {
  const color =
    tone === "warn"
      ? "text-amber-600 dark:text-amber-500"
      : tone === "good"
        ? "text-emerald-600 dark:text-emerald-500"
        : "";
  return (
    <div className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <div className={`text-3xl font-semibold tabular-nums ${color}`}>{value}</div>
      <div className="mt-1.5 text-xs font-medium">{label}</div>
      <div className="text-xs text-neutral-400">{sub}</div>
    </div>
  );
}
