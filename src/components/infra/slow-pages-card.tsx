"use client";

/**
 * Slowest pages card for /admin/infra (Dec 1, 2026).
 *
 * The request timing log, grouped by page, for the last 24 hours: how many
 * times each was asked for, its usual time (the median), its slow end (the
 * 95th percentile) and the worst. See src/lib/infra/slow-pages.ts for where
 * the figures come from.
 *
 * The types are declared here, not imported from the reader: the reader is
 * server-only (the AWS SDK, the pino logger), and a value import of it would
 * bundle that into the browser. traffic-card.tsx does the same.
 */

import { useCallback, useEffect, useState } from "react";
import { Timer, Loader2, AlertTriangle, RefreshCw, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface SlowPageRow {
  method: string;
  page: string;
  requests: number;
  median: number;
  p95: number;
  worst: number;
  overOneSecond: number;
}

interface SlowPages {
  rows: SlowPageRow[];
  windowHours: number;
  minRequests: number;
  generatedAt: string;
  megabytesScanned: number;
  partial: boolean;
}

type Payload = { status: "ok" | "error" | "unconfigured" | "operator-only"; info: SlowPages | null; error?: string };

/** A second or more is slow, half a second is worth a look. One rule for all three time columns. */
function tone(seconds: number): string {
  if (seconds >= 1) return "text-red-600 dark:text-red-400 font-medium";
  if (seconds >= 0.5) return "text-amber-600 dark:text-amber-400";
  return "";
}

/** 0.047 reads as "47 ms", 1.86 as "1.86 s": the unit a person would say. */
export function secondsText(seconds: number): string {
  // 0.9996 would round to "1000 ms".
  if (seconds < 0.9995) return `${Math.round(seconds * 1000)} ms`;
  return `${seconds.toFixed(2)} s`;
}

function minutesAgo(iso: string): number {
  return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
}

export function SlowPagesCard() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);

  // `fresh`: the Reload button reads the log again; opening the page takes what the server kept.
  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/infra/slow-pages${fresh ? "?fresh=1" : ""}`);
      if (!res.ok) {
        // A failed fetch must not render as "nothing was slow".
        setData({ status: "error", info: null, error: `Request failed (${res.status})` });
        return;
      }
      setData((await res.json()) as Payload);
    } catch {
      setData({ status: "error", info: null, error: "Could not reach the server." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const info = data?.status === "ok" ? data.info : null;

  return (
    <Card id="slow-pages" className="scroll-mt-4 min-w-0">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Timer className="h-4 w-4 text-primary" /> Slowest pages
          <span className="text-xs font-normal text-muted-foreground">last 24 hours</span>
          <span className="ml-auto flex items-center gap-2">
            {info && (
              <span className="text-xs font-normal text-muted-foreground">
                read {minutesAgo(info.generatedAt)}m ago
              </span>
            )}
            <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => void load(true)} disabled={loading} aria-label="Reload the slowest pages">
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            </Button>
          </span>
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-3">
        {loading && !data && (
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Reading the request timing log…
          </p>
        )}

        {data?.status === "error" && (
          <p className="text-sm text-amber-600 flex items-start gap-1.5">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            {data.error}
          </p>
        )}

        {data?.status === "unconfigured" && <p className="text-sm text-muted-foreground">{data.error}</p>}

        {data?.status === "operator-only" && (
          <p className="text-sm text-muted-foreground">
            Platform operator only. nginx cannot tell which organization a request belonged to, so these
            figures span every tenant on the instance.
          </p>
        )}

        {info && info.rows.length === 0 && info.partial && (
          <p className="text-sm text-muted-foreground">The reading ran out of time before it had any figures. Reload to try again.</p>
        )}

        {info && info.rows.length === 0 && !info.partial && (
          <p className="text-sm text-emerald-600 flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4" /> No page was asked for {info.minRequests} times or more in the last {info.windowHours} hours.
          </p>
        )}

        {info && info.rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-1.5 pr-3 font-medium">Page</th>
                  <th scope="col" className="py-1.5 px-3 text-right font-medium">Requests</th>
                  <th scope="col" className="py-1.5 px-3 text-right font-medium">Usual</th>
                  <th scope="col" className="py-1.5 px-3 text-right font-medium">Slow end</th>
                  <th scope="col" className="py-1.5 px-3 text-right font-medium">Worst</th>
                  <th scope="col" className="py-1.5 pl-3 text-right font-medium">Over 1 s</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {info.rows.map((r) => (
                  <tr key={`${r.method} ${r.page}`} className="border-b last:border-0">
                    <td className="py-1.5 pr-3 font-mono text-xs break-all">
                      {r.method !== "GET" && <span className="mr-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-sans font-medium">{r.method}</span>}
                      {r.page}
                    </td>
                    <td className="py-1.5 px-3 text-right text-muted-foreground">{r.requests.toLocaleString()}</td>
                    <td className={`py-1.5 px-3 text-right ${tone(r.median)}`}>{secondsText(r.median)}</td>
                    <td className={`py-1.5 px-3 text-right ${tone(r.p95)}`}>{secondsText(r.p95)}</td>
                    <td className={`py-1.5 px-3 text-right ${tone(r.worst)}`}>{secondsText(r.worst)}</td>
                    <td className="py-1.5 pl-3 text-right text-muted-foreground">{r.overOneSecond > 0 ? r.overOneSecond.toLocaleString() : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {info && info.rows.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Ranked by the slow end, the 95th percentile: about 19 requests in 20 were faster (for a page asked for only a
            few times it is close to the worst). Usual is the middle request. Left out: pages asked for fewer than{" "}
            {info.minRequests} times, health checks, webhooks, and the assistant and the help chat, which answer slowly by
            nature. An id in an address is written {"{id}"}. Time is measured at the server, so a slow connection on the
            person&apos;s side adds to it.{info.partial ? " The reading ran out of time, so these figures may be incomplete." : ""}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
