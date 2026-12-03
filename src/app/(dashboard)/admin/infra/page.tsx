"use client";

/**
 * Infra / Ops panel — ADMIN + SUPER_ADMIN. On-demand read-only view of the
 * signals that actually bite us: deploys, email (SES) health, CloudWatch
 * alarms, and host metrics. Data + 60s cache come from /api/admin/infra
 * (→ src/lib/infra/aws-ops.ts). Docs: docs/INFRA_OPS.md.
 */

import { NoAccess } from "@/components/permissions/no-access";
import { useCallback, useEffect, useState } from "react";
import {
  RefreshCw, Rocket, Mail, BellRing, Cpu, Loader2, AlertTriangle, CheckCircle2, ExternalLink, Timer, ScrollText, MailWarning,
  Database, Server, Layers, Archive, BellOff, GitCommit, ShieldCheck, ShieldAlert, Radio, Activity, HardDrive,
  Bot, KeyRound,
} from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TrafficCard } from "@/components/infra/traffic-card";
import { SlowPagesCard } from "@/components/infra/slow-pages-card";
import type { UploadsStorage, DrArtifact } from "@/lib/infra/aws-ops";
import { describeDrStaleness } from "@/lib/infra/dr-staleness";
import { UploadsStorageBody } from "@/components/infra/uploads-storage-body";
import { ago, fmtTime, num } from "@/components/infra/format";
import { useCan } from "@/hooks/use-can";

interface Snapshot {
  scope: "platform" | "org";
  generatedAt: string;
  region: string;
  build: { gitSha: string; gitShaShort: string; builtAt: string | null; slot: string | null; hostname: string };
  database: { status: string; error?: string; info: null | { connected: boolean; latencyMs: number | null } };
  worker: { status: string; error?: string; info: null | { reachable: boolean; uptimeSeconds: number | null; gitSha: string | null; jobs: { name: string; schedule: string; lastTickAt: string | null; stale: boolean }[]; staleJobs: string[] } };
  queues: { status: string; error?: string; rows: { label: string; value: number; warnAbove: number; hint: string }[] };
  heartbeat: { status: string; error?: string; info: null | { registrations24h: number; registrations7d: number; payments24h: number; checkIns24h: number; abstracts24h: number; emailsSent24h: number; liveEvents: number; nextEventName: string | null; nextEventStartsAt: string | null } };
  errorTrend: { status: string; error?: string; buckets: { hour: string; errors: number; warns: number }[] };
  abuse: { status: string; error?: string; rows: { label: string; value: number; hint: string }[] };
  dr: { status: string; error?: string; rows: DrArtifact[] };
  uploads: { status: string; error?: string; info: UploadsStorage | null };
  backup: { status: string; error?: string; info: null | { latestKey: string | null; latestAt: string | null; ageHours: number | null; stale: boolean; bucket: string } };
  alerts: { status: string; error?: string; info: null | { silencedUntil: string | null } };
  deploys: { status: string; error?: string; runs: { title: string; status: string; conclusion: string | null; event: string; createdAt: string; url: string }[] };
  ses: { status: string; error?: string; info: null | { sendingEnabled: boolean; sandbox: boolean; max24Hour: number | null; sentLast24Hours: number | null; maxSendRate: number | null; bounceRate: number | null; complaintRate: number | null; send24h: number | null; bounce24h: number | null; complaint24h: number | null } };
  alarms: { status: string; error?: string; inAlarm: { name: string; metric: string; reason: string; since: string | null }[] };
  metrics: { status: string; error?: string; instanceId: string | null; values: { label: string; value: number | null; unit: string }[] };
  jobs: { status: string; error?: string; workerLastSeen: string | null; rows: { job: string; cadence: string; lastStatus: string | null; lastRunAt: string | null; lastDurationMs: number | null; lastError: string | null; ok24h: number; failed24h: number }[] };
  recentErrors: { status: string; error?: string; rows: { level: string; module: string; message: string; at: string }[] };
  accounts?: { status: string; error?: string; info: null | { window: { resetsRequested: number; resetsCompleted: number; resetsThatConfirmedTheAddress: number; accountSignUps: number; addressesConfirmed: number; accountsCreated: number }; last7Days: { resetsRequested: number; resetsCompleted: number } } };
  agent: { status: string; error?: string; info: null | { runs24h: number; failed24h: number; turnLimit24h: number; stuck24h: number; toolCalls24h: number; writes24h: number; refusals24h: number; approvalsRequested24h: number; approvalsRun24h: number; toolErrors24h: number; people24h: number; tokens24h: number; runs7d: number } };
  emailFailures: { status: string; error?: string; rows: { to: string; subject: string; error: string | null; templateSlug: string | null; at: string }[] };
}



// ── The verdict ───────────────────────────────────────────────────────────────
// The page used to present nine equal-weight cards and leave the operator to
// read all of them and decide for themselves whether anything was wrong. At 3am
// that is the wrong job to hand a human. Everything below exists to answer ONE
// question in under a second: is anything broken, and what.
//
// Severity is deliberately blunt:
//   critical — production is degraded RIGHT NOW, or a safety net is gone.
//   warn     — something needs a human today, but nothing is on fire.

type Severity = "critical" | "warn";
interface Issue {
  severity: Severity;
  label: string;
  detail: string;
  /** id of the card to jump to. */
  anchor: string;
}

function deriveIssues(s: Snapshot): Issue[] {
  const out: Issue[] = [];

  // ── critical ──
  if (s.database.info && !s.database.info.connected) {
    out.push({ severity: "critical", label: "Database unreachable", detail: s.database.error ?? "The app cannot reach Postgres.", anchor: "system" });
  }
  if (s.worker.info && !s.worker.info.reachable) {
    out.push({ severity: "critical", label: "Worker is down", detail: "No background job is running — no emails, certificates or webinar sync.", anchor: "system" });
  }
  for (const a of s.alarms.inAlarm) {
    out.push({ severity: "critical", label: `Alarm: ${a.name}`, detail: a.reason || a.metric, anchor: "alarms" });
  }
  if (s.backup.info?.stale) {
    out.push({ severity: "critical", label: "Database backup is stale", detail: `Newest dump is ${s.backup.info.ageHours?.toFixed(1)}h old. The backup cron may have stopped — check it BEFORE you need it.`, anchor: "backup" });
  }
  if (s.ses.info && !s.ses.info.sendingEnabled) {
    out.push({ severity: "critical", label: "SES sending is disabled", detail: "No email is going out at all.", anchor: "ses" });
  }
  const statusCheck = s.metrics.values.find((m) => m.label === "Status check");
  if (statusCheck?.value != null && statusCheck.value > 0) {
    out.push({ severity: "critical", label: "EC2 status check failing", detail: "The instance itself is unhealthy.", anchor: "metrics" });
  }

  // ── warn ──
  if (s.alerts.info?.silencedUntil) {
    // Being unable to hear alarms is itself a finding. It must never be quiet.
    out.push({ severity: "warn", label: "Alerts are silenced", detail: `You will not be paged until ${fmtTime(s.alerts.info.silencedUntil)}.`, anchor: "system" });
  }
  if (s.worker.info?.staleJobs.length) {
    out.push({ severity: "warn", label: `${s.worker.info.staleJobs.length} worker job(s) stale`, detail: s.worker.info.staleJobs.join(", "), anchor: "jobs" });
  }
  if (s.worker.info?.gitSha && s.worker.info.gitSha !== s.build.gitSha) {
    out.push({ severity: "warn", label: "Web and worker are on different commits", detail: `Web ${s.build.gitShaShort} · worker ${s.worker.info.gitSha.slice(0, 7)}. A deploy probably half-failed.`, anchor: "system" });
  }
  for (const q of s.queues.rows) {
    if (q.value > q.warnAbove) {
      out.push({ severity: "warn", label: `${q.label}: ${q.value}`, detail: q.hint, anchor: "queues" });
    }
  }
  const failing = s.jobs.rows.filter((j) => j.failed24h > 0);
  if (failing.length) {
    out.push({ severity: "warn", label: `${failing.length} job(s) failing`, detail: failing.map((j) => `${j.job} (${j.failed24h}x)`).join(", "), anchor: "jobs" });
  }
  const lastDeploy = s.deploys.runs[0];
  if (lastDeploy && lastDeploy.status === "completed" && lastDeploy.conclusion === "failure") {
    out.push({ severity: "warn", label: "Last deploy failed", detail: lastDeploy.title, anchor: "deploys" });
  }
  if (s.ses.info?.sandbox) {
    out.push({ severity: "warn", label: "SES is in sandbox mode", detail: "Mail only reaches verified addresses.", anchor: "ses" });
  }
  if (s.ses.info?.bounceRate != null && s.ses.info.bounceRate > 0.05) {
    out.push({ severity: "warn", label: "SES bounce rate is high", detail: `${(s.ses.info.bounceRate * 100).toFixed(2)}% — sending can be suspended above ~5%.`, anchor: "ses" });
  }
  if (s.emailFailures.rows.length > 0) {
    out.push({ severity: "warn", label: `${s.emailFailures.rows.length} recent email failure(s)`, detail: "Someone did not get an email they were promised.", anchor: "email-failures" });
  }
  for (const m of s.metrics.values) {
    const v = m.value;
    if (v == null) continue;
    if (m.label === "Memory" && v > 85) out.push({ severity: "warn", label: `Memory at ${v.toFixed(0)}%`, detail: "INC-001 was an out-of-memory freeze on this box.", anchor: "metrics" });
    if (m.label === "Disk" && v > 80) out.push({ severity: "warn", label: `Disk at ${v.toFixed(0)}%`, detail: "INC-002 was a full disk. Run scripts/docker-prune.sh.", anchor: "metrics" });
    if (m.label === "CPU" && v > 85) out.push({ severity: "warn", label: `CPU at ${v.toFixed(0)}%`, detail: "Sustained high CPU burns t3 credits.", anchor: "metrics" });
    if (m.label === "CPU credits" && v < 40) out.push({ severity: "warn", label: `CPU credits low (${v.toFixed(0)})`, detail: "The box will not crash — it will get SLOW, and it will look like a database problem.", anchor: "metrics" });
  }

  for (const d of s.dr.rows) {
    const staleness = describeDrStaleness(d);
    if (!staleness) continue;
    out.push({
      severity: "critical",
      label: staleness.kind === "sync-failing" ? `DR: ${d.label} sync is failing` : `DR: ${d.label} is stale`,
      detail: staleness.detail,
      anchor: "dr",
    });
  }
  // Product heartbeat: a live event with zero registrations in 24h is an outage
  // that no infra metric on this page would ever notice.
  if (s.heartbeat.info && s.heartbeat.info.liveEvents > 0 && s.heartbeat.info.registrations24h === 0) {
    out.push({ severity: "warn", label: "An event is live and nobody registered in 24h", detail: "The machine can be perfectly healthy while the product is broken. Check the public registration flow.", anchor: "heartbeat" });
  }

  // Critical first, then warnings — the order you want to read them in.
  return out.sort(bySeverity);
}

function bySeverity(a: { severity: string }, b: { severity: string }): number {
  if (a.severity === b.severity) return 0;
  return a.severity === "critical" ? -1 : 1;
}

/** Red above `red`, amber above `amber`, otherwise no tone. */
function thresholdTone(v: number, red: number, amber: number): string {
  if (v > red) return "text-red-600";
  return v > amber ? "text-amber-600" : "";
}

function bannerClass(criticalCount: number, warnCount: number): string {
  if (criticalCount > 0) return "border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900";
  if (warnCount > 0) return "border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900";
  return "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900";
}

function bannerHeadingClass(clean: boolean, criticalCount: number): string {
  if (clean) return "text-emerald-700 dark:text-emerald-400";
  return criticalCount ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400";
}

function bannerHeadline(clean: boolean, criticalCount: number, warnCount: number): string {
  if (clean) return "All systems operational";
  if (criticalCount > 0) {
    return `${criticalCount} critical ${criticalCount === 1 ? "issue" : "issues"}${warnCount ? ` · ${warnCount} warning${warnCount === 1 ? "" : "s"}` : ""}`;
  }
  return `${warnCount} warning${warnCount === 1 ? "" : "s"}`;
}

function deployStateColor(state: string): string {
  if (state === "success") return "text-emerald-600";
  if (state === "failure") return "text-red-600";
  if (state === "cancelled") return "text-muted-foreground";
  return "text-amber-600";
}

function JobStatus({ status, lastError }: { status: string | null; lastError: string | null }) {
  if (status === "OK") return <span className="text-emerald-600 text-xs font-medium">OK</span>;
  if (status === "FAILED") return <span className="text-red-600 text-xs font-medium" title={lastError || ""}>FAILED</span>;
  return <span className="text-muted-foreground text-xs">awaiting first run</span>;
}

/** Colour a metric by what the number MEANS, not just print it. */
function metricTone(label: string, v: number | null): string {
  if (v == null) return "";
  if (label === "Memory") return thresholdTone(v, 85, 70);
  if (label === "Disk") return thresholdTone(v, 80, 65);
  if (label === "CPU") return thresholdTone(v, 85, 60);
  if (label === "CPU credits") return v < 40 ? "text-amber-600" : "";
  if (label === "Status check") return v > 0 ? "text-red-600" : "";
  return "";
}

function StatusNote({ status, error, unconfiguredHint }: { status: string; error?: string; unconfiguredHint: string }) {
  if (status === "error")
    return <p className="text-sm text-amber-600 flex items-start gap-1.5"><AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />{error}</p>;
  if (status === "unconfigured")
    return <p className="text-sm text-muted-foreground">{unconfiguredHint}</p>;
  // The panel exists, this audience may not see it. Said out loud rather than
  // rendered as an empty card, because an empty "recent errors" panel reads as
  // "nothing is wrong" and that is the wrong thing to tell someone.
  if (status === "operator-only")
    return (
      <p className="text-sm text-muted-foreground">
        Platform operator only. This panel spans every organization, so it is
        not shown in an organization-scoped view.
      </p>
    );
  return null;
}

/** One of the two cards stacked beside Uploads storage: half the row, tighter padding than a full card. */
const HALF_CARD = "lg:flex-1 lg:min-h-0 lg:gap-3 lg:py-4";
/** Its body: whatever does not fit scrolls inside the half. */
const HALF_CARD_BODY = "lg:flex-1 lg:min-h-0 lg:overflow-y-auto";

export default function InfraPage() {
  const isAdmin = useCan("org.settings") === "allowed";

  // A tenant's ADMIN reaches this page too, and sees a different thing: their
  // own service health, not our infrastructure. The snapshot says which it is,
  // and the panels below are hidden rather than stubbed, because a column of
  // "not for you" placeholders is not a page anyone wants. The three LOG panels
  // deliberately keep their stub — an empty "recent errors" reads as "nothing
  // is wrong", which is the one wrong thing to tell somebody.
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const isOperator = snap?.scope !== "org";
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [silencing, setSilencing] = useState(false);
  // Off by default, and 2 minutes when on. The snapshot is cached 60s server-side
  // and the route allows 60 requests/hour — a 30s poll would 429 you out of your
  // own dashboard mid-incident.
  const [autoRefresh, setAutoRefresh] = useState(false);

  const load = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    try {
      const res = await fetch(`/api/admin/infra${force ? "?refresh=1" : ""}`);
      const json = await res.json();
      if (!res.ok) {
        console.error("infra:load-failed", res.status, json?.error);
        setError(json.error || "Failed to load infra snapshot");
        return;
      }
      setSnap(json);
      setError(null);
    } catch (err) {
      console.error("infra:load-error", err);
      setError("Failed to load infra snapshot");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Stop paging yourself while you fix the thing that is paging you. Every
  // .error() in the app emails the operator, so an incident IS a burst of
  // alerts — and the person remediating it was getting mailed by their own
  // restarts and replays. Time-boxed on the server (max 4h) on purpose: a
  // silence that never expires is how prod stays broken since Tuesday.
  const setSilence = useCallback(async (minutes: number) => {
    setSilencing(true);
    try {
      const res = await fetch("/api/admin/alerts/silence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minutes, reason: minutes > 0 ? "silenced from /admin/infra" : "unsilenced" }),
      });
      const json = await res.json();
      if (!res.ok) {
        console.error("infra:silence-failed", res.status, json?.error);
        toast.error(json?.error || "Could not change alert silence");
        return;
      }
      toast.success(minutes > 0 ? `Alerts silenced for ${minutes} minutes` : "Alerts resumed");
      await load(true);
    } catch (err) {
      console.error("infra:silence-error", err);
      toast.error("Could not change alert silence");
    } finally {
      setSilencing(false);
    }
  }, [load]);

  useEffect(() => {
    if (isAdmin) load();
    else setLoading(false);
  }, [isAdmin, load]);

  useEffect(() => {
    if (!autoRefresh || !isAdmin) return;
    const t = setInterval(() => load(true), 120_000);
    return () => clearInterval(t);
  }, [autoRefresh, isAdmin, load]);

  if (!isAdmin) {
    return <NoAccess what="Infra / Ops" back={{ href: "/dashboard", label: "Back to Dashboard" }} />;
  }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2.5"><Cpu className="h-6 w-6 text-primary" /> {isOperator ? "Infra / Ops" : "Service health"}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {isOperator
              ? "Deploys, email health, alarms and host metrics"
              : "Your queued sends, failed emails and live events"}
            {snap ? ` · updated ${fmtTime(snap.generatedAt)}` : ""}.
          </p>
          {/* "What is actually running?" — the first question of every incident,
              and one this system could not answer until the SHA was baked into
              the image. */}
          {snap && (
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5 font-mono">
              <GitCommit className="h-3.5 w-3.5" />
              {snap.build.gitShaShort}
              {snap.build.slot && <span className="px-1.5 py-0.5 rounded bg-muted">{snap.build.slot}</span>}
              {snap.build.builtAt && <span className="text-muted-foreground/70">built {fmtTime(snap.build.builtAt)}</span>}
              {snap.worker.info?.gitSha && snap.worker.info.gitSha !== snap.build.gitSha && (
                <span className="text-amber-600" title="The worker is running a different commit from the web tier. A deploy probably half-failed.">
                  ⚠ worker on {snap.worker.info.gitSha.slice(0, 7)}
                </span>
              )}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={autoRefresh ? "default" : "outline"}
            onClick={() => setAutoRefresh((v) => !v)}
            title="Poll every 2 minutes"
          >
            <Radio className={`h-4 w-4 mr-1 ${autoRefresh ? "animate-pulse" : ""}`} />
            {autoRefresh ? "Live" : "Auto"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => load(true)} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />} Refresh
          </Button>
        </div>
      </div>

      {loading && (
        <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
      )}
      {!loading && !!error && (
        <p className="text-sm text-red-600">{error}</p>
      )}
      {!loading && !error && snap && (
        <>
        {(() => {
          const issues = deriveIssues(snap);
          const criticals = issues.filter((i) => i.severity === "critical");
          const warns = issues.filter((i) => i.severity === "warn");
          const clean = issues.length === 0;
          return (
            <div
              className={`rounded-lg border-2 p-4 ${bannerClass(criticals.length, warns.length)}`}
            >
              <div className="flex items-start gap-3">
                {clean ? (
                  <ShieldCheck className="h-8 w-8 text-emerald-600 shrink-0" />
                ) : (
                  <ShieldAlert className={`h-8 w-8 shrink-0 ${criticals.length ? "text-red-600" : "text-amber-600"}`} />
                )}
                <div className="min-w-0 flex-1">
                  <h2 className={`text-lg font-bold leading-tight ${bannerHeadingClass(clean, criticals.length)}`}>
                    {bannerHeadline(clean, criticals.length, warns.length)}
                  </h2>

                  {clean ? (
                    <p className="text-sm text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
                      Database, worker, backups, queues, alarms and email all check out.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {issues.map((i, n) => (
                        <li key={n}>
                          <a
                            href={`#${i.anchor}`}
                            className="flex items-start gap-2 text-sm rounded px-1.5 py-1 -mx-1.5 hover:bg-black/5 dark:hover:bg-white/5"
                          >
                            <span
                              className={`mt-1.5 h-1.5 w-1.5 rounded-full shrink-0 ${i.severity === "critical" ? "bg-red-600" : "bg-amber-500"}`}
                            />
                            <span className="min-w-0">
                              <span className="font-medium">{i.label}</span>
                              <span className="text-muted-foreground"> — {i.detail}</span>
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Layout rule (Sep 7, 2026): full-width cards stand alone; the rest are
            grouped into rows of SIMILAR HEIGHT, three-up for the short ones. A grid
            row is as tall as its tallest card, so pairing a three-line card with a
            thirty-line one stretched the short card over a pit of empty space, and
            an odd run of single cards left one card alone in its row. Operator-only
            rows are gated as a whole so a tenant view gets no empty row. */}
        <div className="space-y-4">
          {/* ── Is the system alive? ──────────────────────────────────────────
              These four go first because they are what you check before you
              look at anything else. Previously none of them existed: you could
              see that a job RAN, but not whether the database was up, whether
              the worker was actually alive, whether work was piling up behind
              it, or whether a backup had been taken this century. */}
          {/* System status — DB + worker + alerts, one row */}
          {isOperator && (
          <Card id="system" className="scroll-mt-4">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Server className="h-4 w-4 text-primary" /> System status
              </CardTitle>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-3 gap-3">
              {/* Database */}
              <div className="rounded border p-3">
                <div className="text-xs text-muted-foreground flex items-center gap-1.5 mb-1"><Database className="h-3.5 w-3.5" /> Database</div>
                {snap.database.info?.connected ? (
                  <div className="text-emerald-600 font-medium flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4" /> Connected
                    <span className="text-xs text-muted-foreground font-normal">{snap.database.info.latencyMs}ms</span>
                  </div>
                ) : (
                  <div className="text-red-600 font-medium flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" /> Unreachable
                  </div>
                )}
                {snap.database.error && <p className="text-xs text-red-600 mt-1 break-all">{snap.database.error}</p>}
              </div>

              {/* Worker — LIVE, not inferred from JobRun rows */}
              <div className="rounded border p-3">
                <div className="text-xs text-muted-foreground flex items-center gap-1.5 mb-1"><Timer className="h-3.5 w-3.5" /> Worker</div>
                {snap.worker.info?.reachable ? (
                  <>
                    <div className="text-emerald-600 font-medium flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" /> Alive
                      <span className="text-xs text-muted-foreground font-normal">
                        up {Math.floor((snap.worker.info.uptimeSeconds ?? 0) / 60)}m
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {snap.worker.info.jobs.length} jobs registered
                      {snap.worker.info.staleJobs.length > 0 && (
                        <span className="text-amber-600 font-medium"> · {snap.worker.info.staleJobs.length} stale</span>
                      )}
                    </p>
                    {snap.worker.info.staleJobs.length > 0 && (
                      <p className="text-xs text-amber-600 mt-0.5 break-words" title="Registered, but has not ticked within 3x its cadence.">
                        {snap.worker.info.staleJobs.join(", ")}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <div className="text-red-600 font-medium flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4" /> Unreachable
                    </div>
                    <p className="text-xs text-red-600 mt-1">{snap.worker.error}</p>
                  </>
                )}
              </div>

              {/* Alerts — with the silence control */}
              <div className="rounded border p-3">
                <div className="text-xs text-muted-foreground flex items-center gap-1.5 mb-1"><BellRing className="h-3.5 w-3.5" /> Alerts</div>
                {snap.alerts.info?.silencedUntil ? (
                  <>
                    <div className="text-amber-600 font-medium flex items-center gap-1.5">
                      <BellOff className="h-4 w-4" /> Silenced
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">until {fmtTime(snap.alerts.info.silencedUntil)}</p>
                    <Button size="sm" variant="outline" className="mt-2 h-7 text-xs" disabled={silencing} onClick={() => setSilence(0)}>
                      Resume alerts
                    </Button>
                  </>
                ) : (
                  <>
                    <div className="text-emerald-600 font-medium flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" /> Live
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">Every error emails the operator.</p>
                    <div className="flex gap-1.5 mt-2">
                      <Button size="sm" variant="outline" className="h-7 text-xs" disabled={silencing} onClick={() => setSilence(30)}>
                        Silence 30m
                      </Button>
                      <Button size="sm" variant="outline" className="h-7 text-xs" disabled={silencing} onClick={() => setSilence(120)}>
                        2h
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </CardContent>
          </Card>
          )}

          {/* Product heartbeat — everything else on this page measures the MACHINE.
              None of it would notice that the box is green, the worker is
              ticking, CPU is 4% — and nobody has been able to register for
              eleven hours because a Stripe key expired. */}
          <Card id="heartbeat" className="scroll-mt-4">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Activity className="h-4 w-4 text-primary" /> Product heartbeat
                {snap.heartbeat.info && snap.heartbeat.info.liveEvents > 0 && (
                  <span className="ml-auto text-xs font-medium px-2 py-0.5 rounded-full bg-red-100 text-red-700 flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-600 animate-pulse" />
                    {snap.heartbeat.info.liveEvents} event{snap.heartbeat.info.liveEvents === 1 ? "" : "s"} LIVE now
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <StatusNote status={snap.heartbeat.status} error={snap.heartbeat.error} unconfiguredHint="No activity data." />
              {snap.heartbeat.status === "ok" && snap.heartbeat.info && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {[
                      { label: "Registrations 24h", value: snap.heartbeat.info.registrations24h, sub: `${snap.heartbeat.info.registrations7d} in 7d` },
                      { label: "Payments 24h", value: snap.heartbeat.info.payments24h, sub: "captured" },
                      { label: "Check-ins 24h", value: snap.heartbeat.info.checkIns24h, sub: "scanned in" },
                      { label: "Abstracts 24h", value: snap.heartbeat.info.abstracts24h, sub: "submitted" },
                      { label: "Emails sent 24h", value: snap.heartbeat.info.emailsSent24h, sub: "accepted by the mail service" },
                      { label: "Live events", value: snap.heartbeat.info.liveEvents, sub: "running now" },
                    ].map((k) => (
                      <div key={k.label} className="rounded border p-3">
                        <div className="text-xs text-muted-foreground">{k.label}</div>
                        <div className="text-xl font-bold tabular-nums">{k.value.toLocaleString()}</div>
                        <div className="text-xs text-muted-foreground">{k.sub}</div>
                      </div>
                    ))}
                  </div>
                  {snap.heartbeat.info.nextEventName && (
                    <p className="text-xs text-muted-foreground mt-3">
                      Next event: <span className="font-medium text-foreground">{snap.heartbeat.info.nextEventName}</span>
                      {snap.heartbeat.info.nextEventStartsAt && ` · ${fmtTime(snap.heartbeat.info.nextEventStartsAt)}`}
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Error rate over 24h. The list of recent errors tells you WHAT is
              broken; only a shape tells you whether this is normal. A cliff at
              14:00 is a deploy. A rising ramp is a leak. A spike at 02:00 is a
              cron. */}
          <Card id="trend" className="scroll-mt-4">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Activity className="h-4 w-4 text-primary" /> Error rate — last 24h
                {snap.errorTrend.status === "ok" && (
                  <span className="ml-auto text-xs font-normal text-muted-foreground">
                    {snap.errorTrend.buckets.reduce((a, b) => a + b.errors, 0)} errors ·{" "}
                    {snap.errorTrend.buckets.reduce((a, b) => a + b.warns, 0)} warnings
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <StatusNote status={snap.errorTrend.status} error={snap.errorTrend.error} unconfiguredHint="No log history." />
              {snap.errorTrend.status === "ok" && (() => {
                const peak = Math.max(1, ...snap.errorTrend.buckets.map((b) => b.errors + b.warns));
                return (
                  <div className="flex items-end gap-[3px] h-24">
                    {snap.errorTrend.buckets.map((b) => {
                      const total = b.errors + b.warns;
                      const h = Math.round((total / peak) * 100);
                      const hour = new Date(b.hour).getHours();
                      return (
                        <div
                          key={b.hour}
                          className="flex-1 flex flex-col justify-end h-full group relative"
                          title={`${String(hour).padStart(2, "0")}:00 — ${b.errors} errors, ${b.warns} warnings`}
                        >
                          {total === 0 ? (
                            <div className="w-full h-[2px] bg-muted rounded-sm" />
                          ) : (
                            <>
                              <div
                                className="w-full bg-red-500/80 rounded-t-sm"
                                style={{ height: `${(b.errors / Math.max(total, 1)) * h}%` }}
                              />
                              <div
                                className="w-full bg-amber-400/70"
                                style={{ height: `${(b.warns / Math.max(total, 1)) * h}%` }}
                              />
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
              <div className="flex justify-between text-[10px] text-muted-foreground mt-1 font-mono">
                <span>24h ago</span>
                <span className="flex items-center gap-2">
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-red-500/80" /> errors</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-amber-400/70" /> warnings</span>
                </span>
                <span>now</span>
              </div>
            </CardContent>
          </Card>

          {/* Recent errors and warnings: full width, straight under the error rate (owner, Dec 1,
              2026). The chart says how many; this says which. The list scrolls inside its own height. */}
          <Card id="errors" className="scroll-mt-4 min-w-0">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <ScrollText className="h-4 w-4 text-primary" /> Recent errors &amp; warnings
                <Link href="/logs" className="text-xs font-normal text-primary hover:underline ml-auto">View all in /logs →</Link>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <StatusNote status={snap.recentErrors.status} error={snap.recentErrors.error} unconfiguredHint="No logs." />
              {snap.recentErrors.status === "ok" && (snap.recentErrors.rows.length === 0 ? (
                <p className="text-sm text-emerald-600 flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> No recent errors or warnings.</p>
              ) : (
                <div className="space-y-1 font-mono text-xs max-h-80 overflow-y-auto">
                  {snap.recentErrors.rows.map((l, i) => (
                    // Clicking an error should take you to that error, not to a
                    // log viewer you then have to re-search by hand.
                    <Link
                      key={i}
                      href={`/logs?level=${l.level}&search=${encodeURIComponent(l.message.slice(0, 80))}`}
                      className="flex items-start gap-2 border-b border-slate-100 pb-1 last:border-0 hover:bg-muted/50 rounded px-1 -mx-1"
                    >
                      <span className={`shrink-0 px-1.5 rounded ${l.level === "error" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>{l.level}</span>
                      <span className="shrink-0 text-muted-foreground">{l.module}</span>
                      <span className="shrink-0 text-muted-foreground">{ago(l.at)}</span>
                      <span className="text-slate-700 dark:text-slate-300 break-all">{l.message}</span>
                    </Link>
                  ))}
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Slowest pages (owner, Dec 1, 2026): what failed is above, what was slow is here. From
              the request timing log, by its own endpoint: one CloudWatch query kept ten minutes,
              not something to run on every poll of this page. Operator only, like Traffic. */}
          {isOperator && <SlowPagesCard />}

          {/* Short status cards, three-up */}
          {isOperator && (
          <div className="grid gap-4 md:grid-cols-3">
          {/* Last backup — nothing had EVER read back from the DR bucket. A
              backup nobody verifies is a backup you find out about at restore
              time, which is the worst possible moment. */}
          <Card id="backup" className="scroll-mt-4">
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Archive className="h-4 w-4 text-primary" /> Last database backup</CardTitle></CardHeader>
            <CardContent>
              <StatusNote status={snap.backup.status} error={snap.backup.error} unconfiguredHint="DR bucket not configured." />
              {snap.backup.status === "ok" && snap.backup.info && (
                <div className="space-y-1">
                  <div className={`text-xl font-bold ${snap.backup.info.stale ? "text-red-600" : "text-emerald-600"}`}>
                    {snap.backup.info.ageHours == null ? "—" : `${snap.backup.info.ageHours.toFixed(1)}h ago`}
                  </div>
                  {snap.backup.info.stale && (
                    <p className="text-sm text-red-600 flex items-start gap-1.5">
                      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                      Stale. The dump cron may have stopped — check it on the box before you need it.
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground break-all">
                    s3://{snap.backup.info.bucket}/{snap.backup.info.latestKey}
                  </p>
                  {snap.backup.info.latestAt && (
                    <p className="text-xs text-muted-foreground">{fmtTime(snap.backup.info.latestAt)}</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Disaster recovery — all THREE streams, not just the database. A
              restore needs the dump AND the uploads AND the .env. Checking only
              one lets you believe you are covered while another has been dead
              for a month — which you would discover mid-restore. */}
          <Card id="dr" className="scroll-mt-4">
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Archive className="h-4 w-4 text-primary" /> Disaster recovery</CardTitle></CardHeader>
            <CardContent>
              <StatusNote status={snap.dr.status} error={snap.dr.error} unconfiguredHint="DR bucket not reachable." />
              {snap.dr.status === "ok" && (
                <div className="space-y-2">
                  {snap.dr.rows.map((d) => (
                    <div key={d.prefix} className="flex items-center justify-between gap-2 text-sm">
                      <span className={d.stale ? "font-medium" : "text-muted-foreground"}>{d.label}</span>
                      <span className={`font-mono text-xs ${d.stale ? "text-red-600 font-bold" : "text-emerald-600"}`}>
                        {d.ageHours == null ? "MISSING" : `${d.ageHours.toFixed(1)}h ago`}
                      </span>
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground pt-1">
                    A restore needs all three. Singapore bucket.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Alarms */}
          <Card id="alarms" className="scroll-mt-4">
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><BellRing className="h-4 w-4 text-primary" /> Alarms</CardTitle></CardHeader>
            <CardContent>
              <StatusNote status={snap.alarms.status} error={snap.alarms.error} unconfiguredHint="No alarms configured." />
              {snap.alarms.status === "ok" && (snap.alarms.inAlarm.length === 0 ? (
                <p className="text-sm text-emerald-600 flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> All clear — nothing in ALARM.</p>
              ) : (
                <div className="space-y-2">
                  {snap.alarms.inAlarm.map((a) => (
                    <div key={a.name} className="rounded border border-red-200 bg-red-50 p-2 text-sm">
                      <div className="font-medium text-red-700">{a.name}</div>
                      <div className="text-xs text-red-600">{a.metric}{a.since ? ` · since ${fmtTime(a.since)}` : ""}</div>
                      {a.reason && <div className="text-xs text-muted-foreground mt-0.5">{a.reason}</div>}
                    </div>
                  ))}
                </div>
              ))}
            </CardContent>
          </Card>
          </div>
          )}

          <div className="grid gap-4 md:grid-cols-3">
          {/* Queues — "is work piling up?" You could always see that a job ran.
              You could never see that it was falling behind. */}
          <Card id="queues" className="scroll-mt-4">
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Layers className="h-4 w-4 text-primary" /> Queues</CardTitle></CardHeader>
            <CardContent>
              <StatusNote status={snap.queues.status} error={snap.queues.error} unconfiguredHint="No queue data." />
              {snap.queues.status === "ok" && (
                <div className="space-y-1.5">
                  {snap.queues.rows.map((q) => {
                    const bad = q.value > q.warnAbove;
                    return (
                      <div key={q.label} className="flex items-center justify-between gap-2 text-sm" title={q.hint}>
                        <span className={bad ? "font-medium" : "text-muted-foreground"}>{q.label}</span>
                        <span className={`font-mono ${bad ? "text-red-600 font-bold" : "text-muted-foreground"}`}>{q.value}</span>
                      </div>
                    );
                  })}
                  {snap.queues.rows.every((q) => q.value <= q.warnAbove) && (
                    <p className="text-sm text-emerald-600 flex items-center gap-1.5 pt-1"><CheckCircle2 className="h-4 w-4" /> Nothing backing up.</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Abuse / auth — the only place a brute-force attempt or a client stuck
              in a retry loop would ever surface on this page. */}
          <div className="flex flex-col gap-4">
          <Card id="abuse" className={`scroll-mt-4 ${isOperator ? "" : "flex-1"}`}>
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-primary" /> Abuse &amp; auth (24h)</CardTitle></CardHeader>
            <CardContent>
              <StatusNote status={snap.abuse.status} error={snap.abuse.error} unconfiguredHint="No log history." />
              {snap.abuse.status === "ok" && (
                <div className="space-y-1.5">
                  {snap.abuse.rows.map((r) => (
                    <div key={r.label} className="flex items-center justify-between gap-2 text-sm" title={r.hint}>
                      <span className="text-muted-foreground">{r.label}</span>
                      <span className="font-mono tabular-nums">{r.value.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Password resets and account sign-ups (Dec 3, 2026): what the log cannot
              show, since it holds only what went wrong. Counts for the whole
              deployment, so the operator's view only. Numbers, never a person.
              Under Abuse & auth, in its column: a fourth card would sit alone on a row. */}
          {isOperator && (
          <Card id="accounts" className="flex-1 scroll-mt-4">
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><KeyRound className="h-4 w-4 text-primary" /> Password resets &amp; sign-ups (24h)</CardTitle></CardHeader>
            <CardContent>
              {/* `?.`: a snapshot from a server one version back (a rollback while this page is
                  open) has no such section, and the page must not fall over on the next refresh. */}
              <StatusNote status={snap.accounts?.status ?? "unconfigured"} error={snap.accounts?.error} unconfiguredHint="No counts from this server yet." />
              {snap.accounts?.status === "ok" && snap.accounts.info && (
                <div className="space-y-1.5">
                  {(
                    [
                      ["Resets asked for", snap.accounts.info.window.resetsRequested, "Reset emails asked for, for an account that exists."],
                      ["Resets completed", snap.accounts.info.window.resetsCompleted, `New passwords set through a reset link. ${snap.accounts.info.window.resetsThatConfirmedTheAddress} of them also confirmed the email address.`],
                      ["Asked for / completed, 7 days", `${snap.accounts.info.last7Days.resetsRequested} / ${snap.accounts.info.last7Days.resetsCompleted}`, "Several asked for and none completed may mean the reset email or its link is failing. Some people never follow the link."],
                      ["Account sign-ups", snap.accounts.info.window.accountSignUps, "Accounts made on the sign-up page."],
                      ["Addresses confirmed", snap.accounts.info.window.addressesConfirmed, "Accounts whose email address was confirmed: a confirmation link, an invitation or a reset."],
                      ["New accounts", snap.accounts.info.window.accountsCreated, "Created through any door: sign-up, registration, an abstract, an invitation."],
                    ] as const
                  ).map(([label, value, hint]) => (
                    <div key={label} className="flex items-center justify-between gap-2 text-sm" title={hint}>
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-mono tabular-nums">{typeof value === "number" ? value.toLocaleString() : value}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          )}
          </div>

          {/* AI agent usage: what the stored runs say. Counts only; nothing
              here names a person, an event or a message. */}
          <Card id="agent" className="scroll-mt-4">
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Bot className="h-4 w-4 text-primary" /> AI agent (24h)</CardTitle></CardHeader>
            <CardContent>
              <StatusNote status={snap.agent.status} error={snap.agent.error} unconfiguredHint="No runs recorded." />
              {snap.agent.status === "ok" && snap.agent.info && (
                <div className="space-y-1.5">
                  {(
                    [
                      ["Runs", snap.agent.info.runs24h, `${snap.agent.info.runs7d} in the last 7 days.`],
                      ["Failed runs", snap.agent.info.failed24h, "Provider or unexpected errors. Each one also reached the error log."],
                      ["Stopped at the step limit", snap.agent.info.turnLimit24h, "The model kept calling tools until the cap. Usually a request that should be split."],
                      ["Never finished", snap.agent.info.stuck24h, "Still marked running an hour later: the process died mid-request."],
                      ["Tool calls", snap.agent.info.toolCalls24h, `${snap.agent.info.writes24h} writes, ${snap.agent.info.toolErrors24h} errors.`],
                      ["Refused by the gate", snap.agent.info.refusals24h, "Read-only role, finance, roster or the write cap."],
                      ["Approvals asked / approved", `${snap.agent.info.approvalsRequested24h} / ${snap.agent.info.approvalsRun24h}`, "Calls that paused for the person, and the ones the person approved."],
                      ["People", snap.agent.info.people24h, "Distinct signed-in users who sent a request."],
                      ["Tokens", snap.agent.info.tokens24h, "Input, output and cache tokens across every run."],
                    ] as const
                  ).map(([label, value, hint]) => (
                    <div key={label} className="flex items-center justify-between gap-2 text-sm" title={hint}>
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-mono tabular-nums">{typeof value === "number" ? value.toLocaleString() : value}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          </div>

          {/* Medium cards, two-up */}
          {isOperator && (
          <div className="grid gap-4 lg:grid-cols-2">
          {/* Host metrics */}
          <Card id="metrics" className="scroll-mt-4">
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Cpu className="h-4 w-4 text-primary" /> Host metrics</CardTitle></CardHeader>
            <CardContent>
              <StatusNote status={snap.metrics.status} error={snap.metrics.error} unconfiguredHint="Instance metrics unavailable (no instance id / not on EC2)." />
              {snap.metrics.status === "ok" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    {snap.metrics.values.map((m) => {
                      const tone = metricTone(m.label, m.value);
                      return (
                        <div key={m.label} className={`rounded border p-3 ${tone ? "border-current/30" : ""}`}>
                          <div className="text-xs text-muted-foreground">{m.label}</div>
                          {/* A number nobody can judge is not a metric, it is decoration.
                              Colour it by what it MEANS. */}
                          <div className={`text-xl font-bold tabular-nums ${tone}`}>
                            {num(m.value, 1)}
                            <span className="text-sm font-normal text-muted-foreground">{m.unit}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {snap.metrics.instanceId && <p className="text-xs text-muted-foreground mt-2">{snap.metrics.instanceId}</p>}
                </>
              )}
            </CardContent>
          </Card>

          {/* Email / SES */}
          <Card id="ses" className="scroll-mt-4">
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Mail className="h-4 w-4 text-primary" /> Email (SES)</CardTitle></CardHeader>
            <CardContent>
              <StatusNote status={snap.ses.status} error={snap.ses.error} unconfiguredHint="SES not configured." />
              {snap.ses.status === "ok" && snap.ses.info && (
                <div className="space-y-2 text-sm">
                  <div className="flex flex-wrap gap-2">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${snap.ses.info.sendingEnabled ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
                      {snap.ses.info.sendingEnabled ? "Sending enabled" : "Sending DISABLED"}
                    </span>
                    {snap.ses.info.sandbox && <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">Sandbox mode</span>}
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                    <span className="text-muted-foreground">24h quota</span>
                    <span>{num(snap.ses.info.sentLast24Hours)} / {num(snap.ses.info.max24Hour)}</span>
                    <span className="text-muted-foreground">Max rate</span>
                    <span>{num(snap.ses.info.maxSendRate, 1)}/s</span>
                    <span className="text-muted-foreground">Bounce rate</span>
                    <span className={snap.ses.info.bounceRate != null && snap.ses.info.bounceRate > 0.05 ? "text-red-600 font-medium" : ""}>{snap.ses.info.bounceRate == null ? "—" : `${(snap.ses.info.bounceRate * 100).toFixed(2)}%`}</span>
                    <span className="text-muted-foreground">Complaint rate</span>
                    <span className={snap.ses.info.complaintRate != null && snap.ses.info.complaintRate > 0.001 ? "text-red-600 font-medium" : ""}>{snap.ses.info.complaintRate == null ? "—" : `${(snap.ses.info.complaintRate * 100).toFixed(3)}%`}</span>
                    <span className="text-muted-foreground">24h send / bounce / complaint</span>
                    <span>{num(snap.ses.info.send24h)} / {num(snap.ses.info.bounce24h)} / {num(snap.ses.info.complaint24h)}</span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
          </div>
          )}

          {/* Uploads storage on the left; Email failures over Deploys on the right, each half the
              Uploads card's height (owner, Dec 1, 2026). The right column takes its height from the
              row, never the other way: its two cards are laid over it, and each list scrolls inside
              its own half. A floor keeps the halves usable when Uploads is only a line or two. Below
              the wide breakpoint all three stack at their own height. Uploads and Deploys are the
              operator's: without them Email failures is one full-width card. */}
          <div className={isOperator ? "grid gap-4 lg:grid-cols-2" : undefined}>
          {isOperator && (
          <>
          {/* Uploads storage — the S3 bucket behind /uploads (Sep 7, 2026). Two
              counts on purpose: our own listing is exact and immediate, S3's
              storage metrics are free but a day behind. */}
          <Card id="uploads" className="scroll-mt-4">
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><HardDrive className="h-4 w-4 text-primary" /> Uploads storage</CardTitle></CardHeader>
            <CardContent>
              <StatusNote status={snap.uploads.status} error={snap.uploads.error} unconfiguredHint="Uploads are on the local disk (STORAGE_PROVIDER is not s3), so there is no bucket to read." />
              {snap.uploads.status === "ok" && snap.uploads.info && (
                <UploadsStorageBody
                  u={snap.uploads.info}
                  mirror={snap.dr.status === "ok" ? snap.dr.rows.find((r) => r.prefix === "uploads/") ?? null : null}
                />
              )}
            </CardContent>
          </Card>
          </>
          )}

          {/* min-w-0 on the CELL: it is the grid item now, so a long subject or error must not widen
              the one-column grid below the wide breakpoint (review of b1796c9d7). */}
          <div className={isOperator ? "relative min-w-0 lg:min-h-[20rem]" : undefined}>
          <div className={isOperator ? "flex flex-col gap-4 lg:absolute lg:inset-0" : undefined}>
          {/* Email failures */}
          <Card id="email-failures" className={`scroll-mt-4 min-w-0${isOperator ? ` ${HALF_CARD}` : ""}`}>
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><MailWarning className="h-4 w-4 text-primary" /> Email failures <span className="text-xs font-normal text-muted-foreground">(last 7 days)</span></CardTitle></CardHeader>
            {/* Reachable by keyboard: its rows are not links, and a half shows only a few of them. */}
            <CardContent className={isOperator ? HALF_CARD_BODY : undefined} tabIndex={isOperator ? 0 : undefined} role={isOperator ? "region" : undefined} aria-label={isOperator ? "Email failures, last 7 days" : undefined}>
              <StatusNote status={snap.emailFailures.status} error={snap.emailFailures.error} unconfiguredHint="No email log." />
              {snap.emailFailures.status === "ok" && (snap.emailFailures.rows.length === 0 ? (
                <p className="text-sm text-emerald-600 flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> No send failures in the last 7 days.</p>
              ) : (
                <div className={isOperator ? "space-y-1.5 max-h-80 overflow-y-auto lg:max-h-none lg:overflow-visible" : "space-y-1.5 max-h-80 overflow-y-auto"}>
                  {snap.emailFailures.rows.map((e, i) => (
                    <div key={i} className="text-sm border-b pb-1.5 last:border-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">{e.to}</span>
                        <span className="text-xs text-muted-foreground whitespace-nowrap">{ago(e.at)}</span>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">{e.subject}</div>
                      {e.error && <div className="text-xs text-red-600 truncate">{e.error}</div>}
                    </div>
                  ))}
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Deploys */}
          {isOperator && (
          <Card id="deploys" className={`scroll-mt-4 min-w-0 ${HALF_CARD}`}>
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Rocket className="h-4 w-4 text-primary" /> Deploys</CardTitle></CardHeader>
            <CardContent className={HALF_CARD_BODY}>
              <StatusNote status={snap.deploys.status} error={snap.deploys.error} unconfiguredHint="Set GITHUB_OPS_TOKEN (read-only Actions) to show GitHub deploy runs." />
              {snap.deploys.status === "ok" && (
                <div className="space-y-1.5">
                  {snap.deploys.runs.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No recent runs.</p>
                  ) : snap.deploys.runs.map((r, i) => {
                    const state = r.status !== "completed" ? r.status : (r.conclusion || "");
                    const color = deployStateColor(state);
                    return (
                      <a key={i} href={r.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-2 py-1 hover:bg-muted/40 rounded px-1 text-sm">
                        <span className="truncate flex-1">{r.title}</span>
                        <span className={`text-xs font-medium ${color} whitespace-nowrap`}>{state}</span>
                        <span className="text-xs text-muted-foreground whitespace-nowrap">{fmtTime(r.createdAt)}</span>
                        <ExternalLink className="h-3 w-3 text-muted-foreground shrink-0" />
                      </a>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
          )}
          </div>
          </div>
          </div>

          {/* Cron / Jobs — full width */}
          {isOperator && (
          <Card id="jobs" className="scroll-mt-4">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Timer className="h-4 w-4 text-primary" /> Cron / Jobs
                {snap.jobs.status === "ok" && (
                  <span className="text-xs font-normal text-muted-foreground ml-auto">
                    worker last seen {ago(snap.jobs.workerLastSeen)}
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <StatusNote status={snap.jobs.status} error={snap.jobs.error} unconfiguredHint="No job runs recorded yet." />
              {snap.jobs.status === "ok" && (snap.jobs.rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No worker runs recorded yet (deploy the worker + wait for the first tick).</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr><th className="p-1.5">Job</th><th className="p-1.5">Schedule</th><th className="p-1.5">Last run</th><th className="p-1.5">Status</th><th className="p-1.5 text-right">Duration</th><th className="p-1.5 text-right">24h OK</th><th className="p-1.5 text-right">24h fail</th></tr>
                    </thead>
                    <tbody>
                      {snap.jobs.rows.map((j) => (
                        <tr key={j.job} className="border-t align-top">
                          <td className="p-1.5 font-medium">{j.job}</td>
                          <td className="p-1.5 text-xs text-muted-foreground whitespace-nowrap">{j.cadence || "—"}</td>
                          <td className="p-1.5 text-muted-foreground whitespace-nowrap">{ago(j.lastRunAt)}</td>
                          <td className="p-1.5">
                            <JobStatus status={j.lastStatus} lastError={j.lastError} />
                          </td>
                          <td className="p-1.5 text-right text-muted-foreground whitespace-nowrap">{j.lastDurationMs == null ? "—" : `${j.lastDurationMs} ms`}</td>
                          <td className="p-1.5 text-right">{j.ok24h}</td>
                          <td className={`p-1.5 text-right ${j.failed24h > 0 ? "text-red-600 font-medium" : "text-muted-foreground"}`}>{j.failed24h}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </CardContent>
          </Card>
          )}

          {/* Traffic. Sits beside the error rate because they are the two
              halves of one question: how much came in, and how much of it
              failed. Loads from its own endpoint rather than the shared
              snapshot: hundreds of hourly buckets would bloat every poll of
              this page, and it refreshes hourly rather than every 60s. */}
          {isOperator && <TrafficCard />}
        </div>
        </>
      )}
    </div>
  );
}

