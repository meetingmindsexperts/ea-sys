/**
 * The Infra page's Slowest pages card (Dec 1, 2026): the request timing log,
 * grouped by page, read with one Logs Insights query.
 *
 * What these pin: the query groups by page with ids and tokens written out of
 * it, and leaves machines' requests out; CloudWatch's rows become the card's
 * rows; the answer is kept ten minutes; and a log or a permission that is not
 * there yet is a state the card explains, not an error.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { runInsightsQuery, warn, error } = vi.hoisted(() => ({ runInsightsQuery: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/infra/cloudwatch-logs", () => ({ runInsightsQuery }));
vi.mock("@/lib/logger", () => ({ apiLogger: { warn, error, info: vi.fn() } }));

import {
  SLOW_PAGES_QUERY,
  SLOW_PAGES_LOG_GROUP,
  SLOW_PAGES_MIN_REQUESTS,
  slowPagesFromResults,
  fetchSlowPages,
  resetSlowPagesCache,
} from "@/lib/infra/slow-pages";
import { secondsText } from "@/components/infra/slow-pages-card";

const row = (fields: Record<string, string>) => Object.entries(fields).map(([field, value]) => ({ field, value }));
const NOW = Date.UTC(2026, 11, 1, 9, 0, 0);

beforeEach(() => {
  runInsightsQuery.mockReset();
  warn.mockReset();
  error.mockReset();
  resetSlowPagesCache();
});

describe("the query", () => {
  it("reads the timing log's line and groups by method and page", () => {
    expect(SLOW_PAGES_QUERY).toContain('parse @message "* * * * rt=* urt=* bytes=* ip=*"');
    expect(SLOW_PAGES_QUERY).toMatch(/pct\(rt, 50\) as median, pct\(rt, 95\) as p95, max\(rt\) as worst/);
    expect(SLOW_PAGES_QUERY).toMatch(/by method, page/);
    expect(SLOW_PAGES_QUERY).toContain(`filter requests >= ${SLOW_PAGES_MIN_REQUESTS}`);
    expect(SLOW_PAGES_QUERY).toContain("sort p95 desc");
  });

  it("writes an id or a token as {id} in every segment after the first, and a public event's address as {event}", () => {
    // Segments 2 to 6 each go through the same rule: one left raw would list a page once per event.
    const rule = 'like /^\\/(c[a-z0-9]{20,30}|<token>)$/, "/{id}", coalesce(';
    for (const n of [2, 3, 4, 5, 6]) expect(SLOW_PAGES_QUERY, `segment ${n}`).toContain(`if(s${n} ${rule}s${n}, ""))`);
    expect(SLOW_PAGES_QUERY).toContain('if(s1 = "/e", "/{event}"');
    expect(SLOW_PAGES_QUERY).toContain('if(s2 = "/public" and s3 = "/events", "/{event}"');
    // What lies past the sixth segment is never written at all.
    expect(SLOW_PAGES_QUERY).toContain('if(ispresent(s7), "/…", "")');
  });

  it("drops a line with no path before it can take a row", () => {
    expect(SLOW_PAGES_QUERY).toContain("| filter ispresent(path) and path like /^\\//");
  });

  it("leaves out health checks, webhooks, the assistant's stream and the visit beacon", () => {
    const filter = SLOW_PAGES_QUERY.split("\n").find((l) => l.startsWith("| filter path not like /^"));
    for (const part of ["(health|", "worker\\/health", "api\\/health", "api\\/webhooks\\/", "api\\/mcp", "api\\/public\\/track"]) {
      expect(filter, part).toContain(part);
    }
  });

  it("leaves out what answers slowly by nature: the help chat's stream and an agent run", () => {
    expect(SLOW_PAGES_QUERY).toContain("api\\/help-chat");
    expect(SLOW_PAGES_QUERY).toContain("| filter path not like /\\/agent\\/execute$/");
  });
});

describe("slowPagesFromResults", () => {
  it("turns CloudWatch's rows into the card's rows", () => {
    const rows = slowPagesFromResults([
      row({ method: "GET", page: "/api/analytics/traffic", requests: "16", median: "1.191", p95: "3.464", worst: "3.464", over_1s: "9" }),
      row({ method: "POST", page: "/api/public/events/{event}/register", requests: "7", median: "0.61", p95: "1.2", worst: "1.212", over_1s: "1" }),
    ]);
    expect(rows).toEqual([
      { method: "GET", page: "/api/analytics/traffic", requests: 16, median: 1.191, p95: 3.464, worst: 3.464, overOneSecond: 9 },
      { method: "POST", page: "/api/public/events/{event}/register", requests: 7, median: 0.61, p95: 1.2, worst: 1.212, overOneSecond: 1 },
    ]);
  });

  it("drops a row with no page and reads a missing number as zero", () => {
    expect(slowPagesFromResults([row({ method: "GET", requests: "5" }), row({ page: "/events", requests: "x" })])).toEqual([
      { method: "GET", page: "/events", requests: 0, median: 0, p95: 0, worst: 0, overOneSecond: 0 },
    ]);
  });
});

describe("fetchSlowPages", () => {
  it("asks the timing log for the last 24 hours and says how much was scanned", async () => {
    runInsightsQuery.mockResolvedValue({ rows: [row({ method: "GET", page: "/events", requests: "170", median: "0.051", p95: "0.181", worst: "2.165", over_1s: "1" })], partial: false, bytesScanned: 6_308_360 });
    const answer = await fetchSlowPages({ now: NOW });
    expect(runInsightsQuery).toHaveBeenCalledWith({ logGroupName: SLOW_PAGES_LOG_GROUP, queryString: SLOW_PAGES_QUERY, startMs: NOW - 24 * 3600_000, endMs: NOW });
    expect(answer.status).toBe("ok");
    expect(answer.info).toMatchObject({ windowHours: 24, megabytesScanned: 6, partial: false, generatedAt: "2026-12-01T09:00:00.000Z" });
    expect(answer.info?.rows).toHaveLength(1);
  });

  it("keeps the answer for ten minutes, then asks again", async () => {
    runInsightsQuery.mockResolvedValue({ rows: [], partial: false, bytesScanned: 0 });
    await fetchSlowPages({ now: NOW });
    await fetchSlowPages({ now: NOW + 9 * 60_000 });
    expect(runInsightsQuery).toHaveBeenCalledTimes(1);
    await fetchSlowPages({ now: NOW + 11 * 60_000 });
    expect(runInsightsQuery).toHaveBeenCalledTimes(2);
  });

  it("reads again when asked fresh, whatever is kept", async () => {
    runInsightsQuery.mockResolvedValue({ rows: [], partial: false, bytesScanned: 0 });
    await fetchSlowPages({ now: NOW });
    await fetchSlowPages({ now: NOW + 60_000, fresh: true });
    expect(runInsightsQuery).toHaveBeenCalledTimes(2);
  });

  // Kept, the card went on saying "may not read the log" for ten minutes after
  // the permission was granted (review of 3f78eb005).
  it("never keeps a refusal or a failure: the next load asks again", async () => {
    runInsightsQuery.mockRejectedValueOnce(Object.assign(new Error("denied"), { name: "AccessDeniedException" }));
    expect((await fetchSlowPages({ now: NOW })).status).toBe("unconfigured");
    runInsightsQuery.mockResolvedValueOnce({ rows: [], partial: false, bytesScanned: 0 });
    expect((await fetchSlowPages({ now: NOW + 5_000 })).status).toBe("ok");
    expect(runInsightsQuery).toHaveBeenCalledTimes(2);
  });

  it("shares one query between requests that arrive while it runs", async () => {
    let finish: (v: unknown) => void = () => {};
    runInsightsQuery.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const first = fetchSlowPages({ now: NOW });
    const second = fetchSlowPages({ now: NOW });
    finish({ rows: [], partial: false, bytesScanned: 0 });
    expect((await first).status).toBe("ok");
    expect(await second).toBe(await first);
    expect(runInsightsQuery).toHaveBeenCalledTimes(1);
  });

  it("explains a log that is not in CloudWatch yet, and a role that may not read it, without an error", async () => {
    runInsightsQuery.mockRejectedValueOnce(Object.assign(new Error("no group"), { name: "ResourceNotFoundException" }));
    const missing = await fetchSlowPages({ now: NOW });
    expect(missing).toMatchObject({ status: "unconfigured", info: null });
    expect(missing.error).toMatch(/not in CloudWatch yet/);

    resetSlowPagesCache();
    runInsightsQuery.mockRejectedValueOnce(Object.assign(new Error("denied"), { name: "AccessDeniedException" }));
    const denied = await fetchSlowPages({ now: NOW });
    expect(denied).toMatchObject({ status: "unconfigured", info: null });
    expect(denied.error).toMatch(/logs-read-policy\.json/);
    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("answers an error, logged, when the query itself fails", async () => {
    runInsightsQuery.mockRejectedValue(new Error("CloudWatch query Failed"));
    const answer = await fetchSlowPages({ now: NOW });
    expect(answer).toMatchObject({ status: "error", info: null });
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ logGroupName: SLOW_PAGES_LOG_GROUP }), "infra-slow-pages:query-failed");
  });
});

describe("secondsText", () => {
  it("says milliseconds under a second and seconds from there", () => {
    expect(secondsText(0.047)).toBe("47 ms");
    expect(secondsText(0.9994)).toBe("999 ms");
    expect(secondsText(0.9996)).toBe("1.00 s");
    expect(secondsText(1)).toBe("1.00 s");
    expect(secondsText(3.464)).toBe("3.46 s");
  });
});
