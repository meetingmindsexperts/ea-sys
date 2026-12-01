/**
 * The Infra page's "Slowest pages" card (Dec 1, 2026).
 *
 * nginx writes one line per request with how long it took
 * (`/var/log/nginx/ea-sys-timing.log`, the block in deploy/nginx.conf), and the
 * CloudWatch agent ships it as `ea-sys/nginx-timing`. Until this card the only
 * ways to read it were the AWS console and asking; within a day of existing
 * the log had found a 3.5 second Analytics request that stalled every other
 * page while it ran, and a burst of 35 advance fetches on every page load.
 *
 * One Logs Insights query over the last 24 hours: requests grouped by PAGE
 * (an id or a secret link's token is written `{id}`, a public event's address
 * `{event}`), with the median, the 95th percentile and the worst. Percentiles
 * are worked out by CloudWatch, per page, which is why the grouping is done in
 * the query: figures fetched per address could not be combined afterwards.
 *
 * PLATFORM OPERATOR ONLY, like the Traffic card: nginx does not know which
 * organisation a request belonged to.
 *
 * IAM on the instance role: logs:StartQuery on `ea-sys/nginx-timing`
 * (infra/cloudwatch/logs-read-policy.json; README.md, Step 2.1b).
 */
import type { ResultField } from "@aws-sdk/client-cloudwatch-logs";
import { apiLogger } from "@/lib/logger";
import { runInsightsQuery } from "@/lib/infra/cloudwatch-logs";

export const SLOW_PAGES_LOG_GROUP = "ea-sys/nginx-timing";
export const SLOW_PAGES_WINDOW_HOURS = 24;
/** A page asked for fewer times than this has no percentile worth reading. */
export const SLOW_PAGES_MIN_REQUESTS = 5;
export const SLOW_PAGES_LIMIT = 12;
/** The query scans a day of lines; nobody needs it fresher than this. */
const CACHE_MS = 10 * 60_000;

/** One path segment that is an id of ours (a cuid) or a masked token. */
const ID = "/^\\/(c[a-z0-9]{20,30}|<token>)$/";
const seg = (n: number) => `if(s${n} like ${ID}, "/{id}", coalesce(s${n}, ""))`;

/**
 * Left out: health checks, webhooks (machines calling us), the visit beacon,
 * and what answers slowly by nature and would only crowd the top of the list:
 * the assistant's stream, the help chat's stream and an agent run. A line
 * with no path (a malformed request) is dropped before it can take a row.
 */
export const SLOW_PAGES_QUERY = [
  'parse @message "* * * * rt=* urt=* bytes=* ip=*" as at, status, method, path, rt, urt, bytes, ip',
  "| filter ispresent(path) and path like /^\\//",
  "| filter path not like /^\\/(health|worker\\/health|api\\/health|api\\/webhooks\\/|api\\/mcp|api\\/public\\/track|api\\/help-chat)/",
  "| filter path not like /\\/agent\\/execute$/",
  "| parse path /^(?<s1>\\/[^\\/]*)(?<s2>\\/[^\\/]*)?(?<s3>\\/[^\\/]*)?(?<s4>\\/[^\\/]*)?(?<s5>\\/[^\\/]*)?(?<s6>\\/[^\\/]*)?(?<s7>\\/.*)?$/",
  "| fields concat(s1,",
  `    if(s1 = "/e", "/{event}", ${seg(2)}),`,
  `    if(s2 = "/public" and s3 = "/events", "/events", ${seg(3)}),`,
  `    if(s2 = "/public" and s3 = "/events", "/{event}", ${seg(4)}),`,
  `    ${seg(5)},`,
  `    ${seg(6)},`,
  '    if(ispresent(s7), "/…", "")) as page',
  "| stats count(*) as requests, pct(rt, 50) as median, pct(rt, 95) as p95, max(rt) as worst, sum(rt >= 1) as over_1s by method, page",
  `| filter requests >= ${SLOW_PAGES_MIN_REQUESTS}`,
  "| sort p95 desc",
  `| limit ${SLOW_PAGES_LIMIT}`,
].join("\n");

export interface SlowPageRow {
  method: string;
  /** The address with our ids and masked tokens written `{id}`. Other variable segments (a rate's name, a blueprint id) are left as they are. */
  page: string;
  requests: number;
  /** Seconds. */
  median: number;
  p95: number;
  worst: number;
  /** How many of the requests took a second or more. */
  overOneSecond: number;
}

export interface SlowPages {
  rows: SlowPageRow[];
  windowHours: number;
  minRequests: number;
  /** ISO. The figures are kept for ten minutes. */
  generatedAt: string;
  megabytesScanned: number;
  /** The query ran out of time and was stopped: the figures may be incomplete. */
  partial: boolean;
}

export type SlowPagesStatus = "ok" | "error" | "unconfigured";
export type SlowPagesAnswer = { status: SlowPagesStatus; info: SlowPages | null; error?: string };

const num = (v: string | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Insights rows into the card's rows. A row with no page is dropped, not shown blank. */
export function slowPagesFromResults(rows: ResultField[][]): SlowPageRow[] {
  const out: SlowPageRow[] = [];
  for (const row of rows) {
    const get = (name: string) => row.find((f) => f.field === name)?.value;
    const page = get("page");
    if (!page) continue;
    out.push({
      method: get("method") ?? "GET",
      page,
      requests: num(get("requests")),
      median: num(get("median")),
      p95: num(get("p95")),
      worst: num(get("worst")),
      overOneSecond: num(get("over_1s")),
    });
  }
  return out;
}

let cached: { at: number; answer: SlowPagesAnswer } | null = null;
let inFlight: Promise<SlowPagesAnswer> | null = null;

/** Test seam. */
export function resetSlowPagesCache(): void {
  cached = null;
  inFlight = null;
}

/**
 * The slowest pages, kept ten minutes. `fresh` (the card's Reload button) asks
 * CloudWatch again whatever is kept.
 *
 * Only a good answer is kept. A refusal or a failure is asked again on the
 * next load: kept, the card would go on saying "may not read the log" for ten
 * minutes after the permission had been granted, and a passing CloudWatch
 * error would stick as long (review of 3f78eb005). Requests that arrive while
 * a query is running share it, so two people opening the page start one query.
 */
export function fetchSlowPages(opts: { now?: number; fresh?: boolean } = {}): Promise<SlowPagesAnswer> {
  const now = opts.now ?? Date.now();
  if (!opts.fresh && cached && now - cached.at < CACHE_MS) return Promise.resolve(cached.answer);
  if (inFlight) return inFlight;
  inFlight = readSlowPages(now)
    .then((answer) => {
      cached = answer.status === "ok" ? { at: now, answer } : null;
      return answer;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

async function readSlowPages(now: number): Promise<SlowPagesAnswer> {
  try {
    const result = await runInsightsQuery({
      logGroupName: SLOW_PAGES_LOG_GROUP,
      queryString: SLOW_PAGES_QUERY,
      startMs: now - SLOW_PAGES_WINDOW_HOURS * 3600_000,
      endMs: now,
    });
    return {
      status: "ok",
      info: {
        rows: slowPagesFromResults(result.rows),
        windowHours: SLOW_PAGES_WINDOW_HOURS,
        minRequests: SLOW_PAGES_MIN_REQUESTS,
        generatedAt: new Date(now).toISOString(),
        megabytesScanned: Math.round((result.bytesScanned / 1_048_576) * 10) / 10,
        partial: result.partial,
      },
    };
  } catch (err) {
    return unavailable(err);
  }
}

/** A state to explain (the log or the permission is not there yet), or a failure. */
function unavailable(err: unknown): SlowPagesAnswer {
  const name = (err as { name?: string }).name;
  if (name === "ResourceNotFoundException") {
    apiLogger.warn({ logGroupName: SLOW_PAGES_LOG_GROUP }, "infra-slow-pages:group-missing");
    return { status: "unconfigured", info: null, error: "The request timing log is not in CloudWatch yet. On the server: deploy/nginx.conf's timing block, then infra/cloudwatch/setup.sh." };
  }
  if (name === "AccessDeniedException") {
    apiLogger.warn({ logGroupName: SLOW_PAGES_LOG_GROUP }, "infra-slow-pages:not-permitted");
    return { status: "unconfigured", info: null, error: "This server's role may not read the request timing log yet. Apply infra/cloudwatch/logs-read-policy.json (README, Step 2.1b)." };
  }
  apiLogger.error({ err, logGroupName: SLOW_PAGES_LOG_GROUP }, "infra-slow-pages:query-failed");
  return { status: "error", info: null, error: "Could not read the request timing log." };
}
