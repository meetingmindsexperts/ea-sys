import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Mocks ────────────────────────────────────────────────────────────────────

const {
  mockAuth,
  mockDb,
  mockUpdateEventSettings,
  mockCascadeUpdateSession,
  mockApplyShift,
  mockSyncZoom,
  mockReschedule,
} = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockCascadeUpdateSession: vi.fn(),
  // Postponement shift (Sep 2, 2026): the service has its own unit suite;
  // here we pin the ROUTE's wiring around it.
  mockApplyShift: vi.fn(),
  mockSyncZoom: vi.fn(),
  mockReschedule: vi.fn(),
  mockDb: {
    event: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    auditLog: { create: vi.fn().mockReturnValue({ catch: () => {} }) },
    // Financial-records guard on event DELETE — default to "none" so existing
    // delete tests proceed; the guard's own behavior is covered in
    // event-delete-financial-guard.test.ts.
    invoice: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
    payment: { count: vi.fn().mockResolvedValue(0) },
    dtcmOrder: { count: vi.fn().mockResolvedValue(0) },
    zoomMeeting: { findMany: vi.fn().mockResolvedValue([]) },
    // M9 date-narrowing guard on PUT — default to "no sessions" so tests
    // that change dates proceed unless they set this up explicitly.
    eventSession: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn() },
  },
  // Settings now merge through the atomic helper (its own test covers the merge);
  // here we just assert the route hands it the right patch.
  mockUpdateEventSettings: vi.fn().mockResolvedValue({}),
}));

vi.mock("next/server", () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
      headers: new Map<string, string>(),
    }),
  },
}));

vi.mock("@/lib/logger", () => ({
  apiLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));

vi.mock("@/lib/db", () => ({
  db: mockDb, dbOperator: mockDb,
  // As the real one on master: `db.$transaction`. A test that fakes the
  // transaction (the seat cap) sets `mockDb.$transaction`; the others run on mockDb.
  tenantTransaction: (fn: (tx: unknown) => Promise<unknown>) => {
    const fake = (mockDb as unknown as { $transaction?: (cb: (t: unknown) => unknown) => Promise<unknown> }).$transaction;
    return fake ? fake(fn) : fn(mockDb);
  },
}));

// The settings half of a save is written inside the same transaction as the
// columns (mergeSettingsInTransaction, review of d3e669030). The fake records
// (eventId, patch) as the old helper did, so the assertions on the patch hold.
vi.mock("@/lib/event-settings", () => ({
  updateEventSettings: (...args: unknown[]) => mockUpdateEventSettings(...args),
  // The transaction's client is recorded third, so a test can check the merge ran on it.
  mergeSettingsInTransaction: (tx: unknown, _table: string, id: string, patch: unknown, opts: unknown) => mockUpdateEventSettings(id, patch, tx, opts),
  updateOrganizationSettings: vi.fn(),
}));

vi.mock("@/lib/event-access", () => ({
  buildEventAccessWhere: vi.fn(
    (user: { role: string; organizationId?: string | null }, eventId?: string) => ({
      ...(eventId && { id: eventId }),
      organizationId: user.organizationId,
    })
  ),
}));

vi.mock("@/lib/security", () => ({
  getClientIp: vi.fn(() => "127.0.0.1"),
}));

// The WEBINAR anchor cascade delegates to the session service (which carries
// the Zoom sync + email-sequence reschedule) — mocked here; its own behavior
// is covered in __tests__/services/session-service.test.ts.
vi.mock("@/services/session-service", () => ({
  updateSession: (...a: unknown[]) => mockCascadeUpdateSession(...a),
  syncZoomMeetingTimes: (...a: unknown[]) => mockSyncZoom(...a),
}));
vi.mock("@/lib/webinar-email-sequence", () => ({
  rescheduleWebinarSequenceForEvent: (...a: unknown[]) => mockReschedule(...a),
}));
// Keep the REAL error class so the route's instanceof branch is exercised.
vi.mock("@/services/event-schedule-shift", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/event-schedule-shift")>();
  return { ...actual, applyScheduleShift: (...a: unknown[]) => mockApplyShift(...a) };
});

// Import route AFTER mocks
import { GET, PUT, DELETE } from "@/app/api/events/[eventId]/route";

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeParams(eventId: string) {
  return { params: Promise.resolve({ eventId }) };
}

function makeGetRequest() {
  return new Request("http://localhost/api/events/evt-1", { method: "GET" });
}

function makePutRequest(body: unknown) {
  return new Request("http://localhost/api/events/evt-1", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makeDeleteRequest() {
  return new Request("http://localhost/api/events/evt-1?confirm=true", { method: "DELETE" });
}

const adminSession = { user: { id: "user-1", role: "ADMIN", organizationId: "org-1" } };
const reviewerSession = { user: { id: "rev-1", role: "REVIEWER", organizationId: null } };
const submitterSession = { user: { id: "sub-1", role: "SUBMITTER", organizationId: null } };

const sampleEvent = {
  id: "evt-1",
  organizationId: "org-1",
  name: "Test Event",
  slug: "test-event",
  description: "A test event",
  status: "DRAFT",
  startDate: new Date("2026-06-01"),
  endDate: new Date("2026-06-03"),
  settings: {},
  _count: { registrations: 10, speakers: 5, eventSessions: 3, tracks: 2 },
};

// ── GET Tests ────────────────────────────────────────────────────────────────

describe("GET /api/events/[eventId]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await GET(makeGetRequest(), makeParams("evt-1"));
    expect(res.status).toBe(401);
  });

  it("returns 404 when event not found", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(null);
    const res = await GET(makeGetRequest(), makeParams("evt-1"));
    expect(res.status).toBe(404);
  });

  it("returns event data for authenticated user", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(sampleEvent);
    const res = await GET(makeGetRequest(), makeParams("evt-1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe("Test Event");
    expect(body._count.registrations).toBe(10);
  });

  it("returns 500 on database error", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockRejectedValue(new Error("DB error"));
    const res = await GET(makeGetRequest(), makeParams("evt-1"));
    expect(res.status).toBe(500);
  });

  // ── Org-null read access (Aug 6, 2026 warning-triage fix) ─────────────────
  // The July 24 requireOrgId sweep 403'd every SUBMITTER/REVIEWER page for 13
  // days (event name/dates/guidelines/deadlines never loaded). The GET now
  // authorizes ONLY via buildEventAccessWhere — these pins stop the next
  // guard sweep from re-breaking org-null readers.

  it("a linked SUBMITTER (org-null) reads the event — never 403", async () => {
    mockAuth.mockResolvedValue(submitterSession);
    mockDb.event.findFirst.mockResolvedValue(sampleEvent);
    const res = await GET(makeGetRequest(), makeParams("evt-1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe("Test Event");
  });

  it("a REVIEWER (org-null) reads the event — never 403", async () => {
    mockAuth.mockResolvedValue(reviewerSession);
    mockDb.event.findFirst.mockResolvedValue(sampleEvent);
    const res = await GET(makeGetRequest(), makeParams("evt-1"));
    expect(res.status).toBe(200);
  });

  it("an UNLINKED org-null user 404s (buildEventAccessWhere finds nothing)", async () => {
    mockAuth.mockResolvedValue(submitterSession);
    mockDb.event.findFirst.mockResolvedValue(null);
    const res = await GET(makeGetRequest(), makeParams("evt-1"));
    expect(res.status).toBe(404);
  });

  it("SUBMITTER never fetches finance (or any other organiser) columns", async () => {
    // This used to assert the redactor stripped taxRate/bankDetails from a full
    // row. The row is no longer fetched: an org-null role gets a narrow select,
    // which also withholds everything the redactor never covered (settings JSON,
    // internal CC list, badge + seat config). Asserting on the SELECT is the
    // honest test — a mock returns whatever it is told regardless of `select`,
    // so asserting on the response body would pass against a widened query.
    mockAuth.mockResolvedValue(submitterSession);
    mockDb.event.findFirst.mockResolvedValue(sampleEvent);

    const res = await GET(makeGetRequest(), makeParams("evt-1"));
    expect(res.status).toBe(200);

    // Two reads since Event RLS step 2: a submitter has no organisation, so the
    // event is found first (id and organisation only), then read inside its
    // organisation's lane. NEITHER may fetch an organiser column.
    const selects = mockDb.event.findFirst.mock.calls.map(([args]) => args.select);
    expect(selects).toHaveLength(2);
    for (const select of selects) {
      expect(select).toBeDefined();
      for (const column of ["taxRate", "taxLabel", "bankDetails", "emailCcAddresses"]) {
        expect(select).not.toHaveProperty(column);
      }
    }
    expect(selects[0]).toEqual({ id: true, organizationId: true });
    expect(selects[1]).toHaveProperty("name");
  });
});

// ── PUT Tests ────────────────────────────────────────────────────────────────

describe("PUT /api/events/[eventId]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await PUT(makePutRequest({ name: "Updated" }), makeParams("evt-1"));
    expect(res.status).toBe(401);
  });

  it("returns 403 for REVIEWER role", async () => {
    mockAuth.mockResolvedValue(reviewerSession);
    const res = await PUT(makePutRequest({ name: "Updated" }), makeParams("evt-1"));
    expect(res.status).toBe(403);
  });

  it("returns 403 for SUBMITTER role", async () => {
    mockAuth.mockResolvedValue(submitterSession);
    const res = await PUT(makePutRequest({ name: "Updated" }), makeParams("evt-1"));
    expect(res.status).toBe(403);
  });

  it("returns 404 when event not found", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(null);
    const res = await PUT(makePutRequest({ name: "Updated" }), makeParams("evt-1"));
    expect(res.status).toBe(404);
  });

  it("returns 400 for invalid input", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({ id: "evt-1", slug: "test", settings: {} });
    const res = await PUT(makePutRequest({ name: "x" }), makeParams("evt-1")); // too short
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toHaveProperty("error", "Invalid input");
  });

  it("updates event successfully", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({ id: "evt-1", slug: "test", settings: {} });
    mockDb.event.update.mockResolvedValue({ ...sampleEvent, name: "Updated Event" });
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

    const res = await PUT(makePutRequest({ name: "Updated Event" }), makeParams("evt-1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe("Updated Event");
  });

  // M9 (program/agenda review): narrowing the event's dates used to silently
  // orphan out-of-range sessions — they kept rendering on the public agenda
  // while any edit to them was rejected. The PUT now blocks with a clear
  // error naming the sessions.
  it("blocks a date change that would orphan out-of-range sessions", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      settings: {},
      startDate: new Date("2026-06-01T00:00:00Z"),
      endDate: new Date("2026-06-03T00:00:00Z"),
      timezone: "Asia/Dubai",
    });
    // A day-3 session (June 3, Dubai) that the shortened window drops.
    mockDb.eventSession.findMany.mockResolvedValue([
      {
        id: "sess-3",
        name: "Day 3 Closing",
        startTime: new Date("2026-06-03T05:00:00Z"),
        endTime: new Date("2026-06-03T06:00:00Z"),
      },
    ]);

    const res = await PUT(
      makePutRequest({
        startDate: "2026-06-01T00:00:00.000Z",
        endDate: "2026-06-02T00:00:00.000Z", // 3 days → 2
      }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("SESSIONS_OUTSIDE_NEW_DATES");
    expect(body.error).toContain("Day 3 Closing");
    expect(body.sessions).toHaveLength(1);
    expect(mockDb.event.update).not.toHaveBeenCalled();
    // The start date did not move, so the UI must NOT offer "move the agenda".
    expect(body.dayDelta).toBe(0);
  });

  it("allows a date change when every session still fits the new window", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      settings: {},
      startDate: new Date("2026-06-01T00:00:00Z"),
      endDate: new Date("2026-06-03T00:00:00Z"),
      timezone: "Asia/Dubai",
    });
    mockDb.eventSession.findMany.mockResolvedValue([
      {
        id: "sess-1",
        name: "Day 1 Opening",
        startTime: new Date("2026-06-01T05:00:00Z"),
        endTime: new Date("2026-06-01T06:00:00Z"),
      },
    ]);
    mockDb.event.update.mockResolvedValue(sampleEvent);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

    const res = await PUT(
      makePutRequest({
        startDate: "2026-06-01T00:00:00.000Z",
        endDate: "2026-06-02T00:00:00.000Z",
      }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    expect(mockDb.event.update).toHaveBeenCalled();
  });

  it("does not run the session check when dates are untouched", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({ id: "evt-1", slug: "test", settings: {} });
    mockDb.event.update.mockResolvedValue(sampleEvent);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

    const res = await PUT(makePutRequest({ name: "Renamed Event" }), makeParams("evt-1"));
    expect(res.status).toBe(200);
    expect(mockDb.eventSession.findMany).not.toHaveBeenCalled();
  });

  // Review H1: the Settings → General form always sends startDate/endDate/
  // timezone, so the guard must key on a COMPUTED change, not field presence —
  // otherwise a legacy out-of-range session locks every General save.
  it("skips the session check when dates are sent but unchanged (General-tab save)", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      settings: {},
      startDate: new Date("2026-06-01T00:00:00Z"),
      endDate: new Date("2026-06-03T00:00:00Z"),
      timezone: "Asia/Dubai",
    });
    mockDb.event.update.mockResolvedValue(sampleEvent);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

    const res = await PUT(
      makePutRequest({
        name: "Renamed Event",
        // Same values the form echoes back on every save.
        startDate: "2026-06-01T00:00:00.000Z",
        endDate: "2026-06-03T00:00:00.000Z",
        timezone: "Asia/Dubai",
      }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    expect(mockDb.eventSession.findMany).not.toHaveBeenCalled();
    expect(mockDb.event.update).toHaveBeenCalled();
  });

  it("excludes CANCELLED sessions from the date-narrowing guard", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      settings: {},
      startDate: new Date("2026-06-01T00:00:00Z"),
      endDate: new Date("2026-06-03T00:00:00Z"),
      timezone: "Asia/Dubai",
    });
    // The query itself filters cancelled rows out — assert the where clause.
    mockDb.eventSession.findMany.mockResolvedValue([]);
    mockDb.event.update.mockResolvedValue(sampleEvent);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

    const res = await PUT(
      makePutRequest({
        startDate: "2026-06-01T00:00:00.000Z",
        endDate: "2026-06-02T00:00:00.000Z", // real narrowing
      }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    const where = mockDb.eventSession.findMany.mock.calls[0][0].where;
    expect(where).toEqual({ eventId: "evt-1", status: { not: "CANCELLED" } });
  });

  it("rejects duplicate slug", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst
      .mockResolvedValueOnce({ id: "evt-1", slug: "old-slug", settings: {} }) // existing event
      .mockResolvedValueOnce({ id: "evt-2" }); // slug already taken

    const res = await PUT(makePutRequest({ slug: "taken-slug" }), makeParams("evt-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("SLUG_TAKEN");
    expect(body.error).toContain("already used by another event");
  });

  describe("the slug is cleaned when it changes (Nov 16, 2026: a pasted name broke every link to a webinar)", () => {
    const savedScalars = () => mockDb.event.update.mock.calls[0]?.[0]?.data ?? {};

    it("a pasted name becomes a safe address, Greek letters written out", async () => {
      mockAuth.mockResolvedValue(adminSession);
      mockDb.event.findFirst
        .mockResolvedValueOnce({ id: "evt-1", slug: "old-slug", settings: {} })
        .mockResolvedValueOnce(null); // the cleaned slug is free
      mockDb.event.update.mockResolvedValue(sampleEvent);
      mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

      const res = await PUT(makePutRequest({ slug: "Improving Outcomes in β-Thalassemia" }), makeParams("evt-1"));
      expect(res.status).toBe(200);
      expect(savedScalars().slug).toBe("Improving-Outcomes-in-beta-Thalassemia");
      // Checked against the saved one whatever its case (review of 0da5457b).
      expect(mockDb.event.findFirst.mock.calls[1][0].where.slug).toEqual({ equals: "Improving-Outcomes-in-beta-Thalassemia", mode: "insensitive" });
      const audit = mockDb.auditLog.create.mock.calls[0]?.[0]?.data?.changes;
      expect(audit).toMatchObject({ slugFrom: "old-slug", slugTo: "Improving-Outcomes-in-beta-Thalassemia" });
    });

    it("an unchanged slug is left exactly as it is, so a save never moves a link already sent", async () => {
      mockAuth.mockResolvedValue(adminSession);
      mockDb.event.findFirst.mockResolvedValue({ id: "evt-1", slug: "MEHF2027", settings: {} });
      mockDb.event.update.mockResolvedValue(sampleEvent);
      mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

      await PUT(makePutRequest({ slug: "MEHF2027", name: "Renamed" }), makeParams("evt-1"));
      expect(savedScalars()).not.toHaveProperty("slug");
    });

    it("a slug with no letters or digits left is refused and logged", async () => {
      mockAuth.mockResolvedValue(adminSession);
      mockDb.event.findFirst.mockResolvedValueOnce({ id: "evt-1", slug: "old-slug", settings: {} });

      const res = await PUT(makePutRequest({ slug: "!! ??" }), makeParams("evt-1"));
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("INVALID_SLUG");
      expect(mockDb.event.update).not.toHaveBeenCalled();
    });
  });

  it("writes the settings and the columns in ONE transaction, settings first (review of d3e669030)", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({ id: "evt-1", slug: "test", settings: {} });
    mockDb.event.update.mockResolvedValue(sampleEvent);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });
    const tx = { event: { update: vi.fn().mockResolvedValue(sampleEvent) } };
    const txRun = vi.fn(async (cb: (t: unknown) => unknown) => cb(tx));
    (mockDb as unknown as { $transaction: unknown }).$transaction = txRun;
    try {
      const res = await PUT(makePutRequest({ name: "Renamed", settings: { registrationOpen: false } }), makeParams("evt-1"));
      expect(res.status).toBe(200);
      expect(txRun).toHaveBeenCalledTimes(1);
      // Both halves inside that one transaction: the column update on its client, not the plain one.
      expect(tx.event.update).toHaveBeenCalledWith({ where: { id: "evt-1" }, data: expect.objectContaining({ name: "Renamed" }) });
      expect(mockDb.event.update).not.toHaveBeenCalled();
      // The merge ran on that same transaction's client, inside the organisation (the second wall).
      expect(mockUpdateEventSettings.mock.calls[0][2]).toBe(tx);
      expect(mockUpdateEventSettings.mock.calls[0][3]).toMatchObject({ organizationId: expect.any(String) });
      expect(mockUpdateEventSettings.mock.invocationCallOrder[0]).toBeLessThan(tx.event.update.mock.invocationCallOrder[0]);
    } finally {
      delete (mockDb as unknown as { $transaction?: unknown }).$transaction;
    }
  });

  it("merges settings with existing settings", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      settings: { registrationOpen: true, maxAttendees: 100 },
    });
    mockDb.event.update.mockResolvedValue(sampleEvent);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

    await PUT(
      makePutRequest({ settings: { registrationOpen: false, waitlistEnabled: true } }),
      makeParams("evt-1")
    );

    // Settings now merge atomically via updateEventSettings (row-locked) instead
    // of an inline spread on db.event.update. The route hands it the incoming
    // patch; the helper merges it over the locked-current settings (covered in
    // event-settings.test.ts). The general PUT must NOT carry the settings on
    // the scalar db.event.update anymore.
    // Function form since Oct 6, 2026 (webinar handouts are kept from the
    // locked current); applied to the current settings it merges the patch.
    const [eventIdArg, patch] = mockUpdateEventSettings.mock.calls[0];
    expect(eventIdArg).toBe("evt-1");
    expect(typeof patch).toBe("function");
    expect(patch({ registrationOpen: true, maxAttendees: 100 })).toEqual({
      registrationOpen: false,
      waitlistEnabled: true,
      maxAttendees: 100,
    });
    const scalarUpdate = mockDb.event.update.mock.calls[0]?.[0];
    if (scalarUpdate) {
      expect(scalarUpdate.data).not.toHaveProperty("settings");
    }
  });

  it("refuses setting a NEW session-proposal deadline in the past (400 DEADLINE_IN_PAST)", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({ id: "evt-1", slug: "test", settings: {} });
    const res = await PUT(
      makePutRequest({ settings: { sessionProposalDeadline: "2020-01-01T10:00:00.000Z" } }),
      makeParams("evt-1")
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("DEADLINE_IN_PAST");
    expect(mockUpdateEventSettings).not.toHaveBeenCalled();
  });

  it("an UNCHANGED already-past deadline still saves (unrelated settings edits never blocked)", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      settings: { sessionProposalDeadline: "2020-01-01T10:00:00.000Z" },
    });
    mockDb.event.update.mockResolvedValue(sampleEvent);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });
    const res = await PUT(
      makePutRequest({
        settings: { sessionProposalDeadline: "2020-01-01T10:00:00.000Z", registrationOpen: false },
      }),
      makeParams("evt-1")
    );
    expect(res.status).toBe(200);
    expect(mockUpdateEventSettings).toHaveBeenCalled();
  });

  it("a FUTURE deadline (extension) saves; clearing (null) always allowed", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      settings: { sessionProposalDeadline: "2020-01-01T10:00:00.000Z" },
    });
    mockDb.event.update.mockResolvedValue(sampleEvent);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });
    const future = new Date(Date.now() + 86400_000).toISOString();
    const res = await PUT(makePutRequest({ settings: { sessionProposalDeadline: future } }), makeParams("evt-1"));
    expect(res.status).toBe(200);

    const res2 = await PUT(makePutRequest({ settings: { sessionProposalDeadline: null } }), makeParams("evt-1"));
    expect(res2.status).toBe(200);
  });

  it("creates audit log on successful update", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({ id: "evt-1", slug: "test", settings: {} });
    mockDb.event.update.mockResolvedValue(sampleEvent);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

    await PUT(makePutRequest({ name: "New Name" }), makeParams("evt-1"));
    expect(mockDb.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventId: "evt-1",
          action: "UPDATE",
          entityType: "Event",
        }),
      })
    );
  });
});

// ── DELETE Tests ──────────────────────────────────────────────────────────────

// ── Postponement shift (Sep 2, 2026) ─────────────────────────────────────────
//
// Two guards produced a deadlock: this PUT refuses a date change that leaves a
// session outside the new dates, and the session service refuses to move a
// session outside the CURRENT dates. `shiftSchedule: true` moves the event
// and every session (plus future tier windows + deadlines) in one transaction.

describe("PUT /api/events/[eventId] — DTCM performance code (Nov 3, 2026)", () => {
  beforeEach(() => vi.clearAllMocks());

  const stored = (over: Record<string, unknown> = {}) => ({
    id: "evt-1",
    slug: "test",
    settings: {},
    requiresDtcmBarcode: false,
    dtcmPerformanceCode: null,
    ...over,
  });

  it("refuses turning DTCM on without a performance code, and writes nothing", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(stored());
    const res = await PUT(makePutRequest({ requiresDtcmBarcode: true }), makeParams("evt-1"));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("DTCM_PERFORMANCE_CODE_REQUIRED");
    expect(mockDb.event.update).not.toHaveBeenCalled();
  });

  it("saves DTCM on with the code, normalised", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(stored());
    mockDb.event.update.mockResolvedValue({ ...sampleEvent, requiresDtcmBarcode: true });
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });
    const res = await PUT(
      makePutRequest({ requiresDtcmBarcode: true, dtcmPerformanceCode: " pdub01dec2026a " }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    expect(mockDb.event.update.mock.calls[0][0].data).toMatchObject({
      requiresDtcmBarcode: true,
      dtcmPerformanceCode: "PDUB01DEC2026A",
    });
  });

  it("does not block an unrelated edit on an event that had DTCM on before the code existed", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(stored({ requiresDtcmBarcode: true }));
    mockDb.event.update.mockResolvedValue({ ...sampleEvent, name: "Renamed" });
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });
    const res = await PUT(makePutRequest({ name: "Renamed" }), makeParams("evt-1"));
    expect(res.status).toBe(200);
  });

  it("lets that event's Settings tab save, which re-sends DTCM on with no code", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(stored({ requiresDtcmBarcode: true }));
    mockDb.event.update.mockResolvedValue({ ...sampleEvent, name: "Renamed" });
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });
    const res = await PUT(
      makePutRequest({ name: "Renamed", requiresDtcmBarcode: true, dtcmPerformanceCode: null }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
  });
});

describe("PUT /api/events/[eventId] — shiftSchedule (postponement)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(adminSession);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      status: "PUBLISHED",
      eventType: "CONFERENCE",
      settings: { abstractDeadline: "2026-10-01T19:59:00.000Z" },
      startDate: new Date("2026-10-15T05:00:00Z"),
      endDate: new Date("2026-10-17T14:00:00Z"),
      timezone: "Asia/Dubai",
    });
    mockDb.event.update.mockResolvedValue({ ...sampleEvent, startDate: new Date("2026-11-05T05:00:00Z") });
    // A session that WOULD trip the guard if it ran.
    mockDb.eventSession.findMany.mockResolvedValue([
      {
        id: "s1",
        name: "Keynote",
        startTime: new Date("2026-10-15T05:00:00Z"),
        endTime: new Date("2026-10-15T06:00:00Z"),
      },
    ]);
    mockApplyShift.mockResolvedValue({
      dayDelta: 21,
      sessionsMoved: 3,
      tiersMoved: 2,
      ticketTypesMoved: 1,
      keptOpen: 0,
      deadlinesMoved: ["abstractDeadline"],
      zoomSessions: [
        {
          sessionId: "s1",
          zoomMeeting: { id: "zm1", zoomMeetingId: "999", meetingType: "MEETING" },
          startTime: new Date("2026-11-05T05:00:00Z"),
          endTime: new Date("2026-11-05T06:00:00Z"),
        },
      ],
    });
    mockSyncZoom.mockResolvedValue("synced");
    mockReschedule.mockResolvedValue({ ok: true, created: 4, skipped: null, cleared: 4 });
  });

  const postponed = {
    startDate: "2026-11-05T05:00:00.000Z",
    endDate: "2026-11-07T14:00:00.000Z",
  };

  it("a shift that also saves settings merges them in the SAME transaction as the shift (review of d78d5ca60)", async () => {
    const tx = { event: { update: vi.fn().mockResolvedValue(sampleEvent) } };
    (mockDb as unknown as { $transaction: unknown }).$transaction = vi.fn(async (cb: (t: unknown) => unknown) => cb(tx));
    try {
      const res = await PUT(makePutRequest({ ...postponed, shiftSchedule: true, settings: { registrationOpen: false } }), makeParams("evt-1"));
      expect(res.status).toBe(200);
      expect(mockUpdateEventSettings.mock.calls[0][2]).toBe(tx);
      expect(mockApplyShift.mock.calls[0][0]).toBe(tx);
      expect(mockUpdateEventSettings.mock.invocationCallOrder[0]).toBeLessThan(mockApplyShift.mock.invocationCallOrder[0]);
    } finally {
      delete (mockDb as unknown as { $transaction?: unknown }).$transaction;
    }
  });

  it("runs the read-only pre-check, then the shift in the transaction, and reports it", async () => {
    const res = await PUT(makePutRequest({ ...postponed, shiftSchedule: true }), makeParams("evt-1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    // The pre-check read DID run (the session fits after +21 days) and then
    // the transaction applied the shift.
    expect(mockDb.eventSession.findMany).toHaveBeenCalledTimes(1);
    expect(mockApplyShift).toHaveBeenCalledTimes(1);
    expect(mockApplyShift.mock.calls[0][1]).toMatchObject({
      eventId: "evt-1",
      dayDelta: 21,
      timeZone: "Asia/Dubai",
      newStart: new Date(postponed.startDate),
      newEnd: new Date(postponed.endDate),
    });
    expect(body.scheduleShift).toMatchObject({
      dayDelta: 21,
      sessionsMoved: 3,
      salesWindowsMoved: 3, // tiers + ticket types, one number for the toast
      deadlinesMoved: ["abstractDeadline"],
      keptOpen: 0,
      zoomSynced: 1,
      zoomFailed: [],
    });
    // Zoom re-sync happened post-commit, with the shifted times.
    expect(mockSyncZoom).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: "s1", startTime: new Date("2026-11-05T05:00:00Z") }),
    );
    // Not a webinar: no sequence reschedule.
    expect(mockReschedule).not.toHaveBeenCalled();
  });

  it("a same-day time change is a plain save: no shift, the ordinary guard runs", async () => {
    const res = await PUT(
      makePutRequest({ startDate: "2026-10-15T06:00:00.000Z", shiftSchedule: true }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    expect(mockApplyShift).not.toHaveBeenCalled();
    expect(mockDb.eventSession.findMany).toHaveBeenCalled();
  });

  it("without shiftSchedule the guard refuses and its body carries dayDelta so the UI can offer the shift", async () => {
    const res = await PUT(makePutRequest(postponed), makeParams("evt-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("SESSIONS_OUTSIDE_NEW_DATES");
    expect(body.dayDelta).toBe(21);
    expect(mockApplyShift).not.toHaveBeenCalled();
  });

  it("the transaction backstop: a session that appeared after the pre-check still rolls back to 400", async () => {
    const { ScheduleShiftBlockedError } = await import("@/services/event-schedule-shift");
    mockApplyShift.mockRejectedValue(
      new ScheduleShiftBlockedError([
        {
          id: "late",
          name: "Day 3 Closing",
          startTime: new Date("2026-11-07T06:00:00Z"),
          endTime: new Date("2026-11-07T07:00:00Z"),
        },
      ]),
    );
    const res = await PUT(makePutRequest({ ...postponed, shiftSchedule: true }), makeParams("evt-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("SESSIONS_OUTSIDE_NEW_DATES");
    expect(body.shifted).toBe(true);
    expect(body.dayDelta).toBe(21);
    expect(body.error).toContain("Day 3 Closing");
    expect(mockDb.auditLog.create).not.toHaveBeenCalled();
    expect(mockSyncZoom).not.toHaveBeenCalled();
  });

  it("on a WEBINAR the shift moves the anchor with everything else (no cascade) and reschedules the sequence", async () => {
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      status: "PUBLISHED",
      eventType: "WEBINAR",
      settings: { webinar: { sessionId: "anchor" } },
      startDate: new Date("2026-10-15T05:00:00Z"),
      endDate: new Date("2026-10-15T07:00:00Z"),
      timezone: "Asia/Dubai",
    });
    const res = await PUT(
      makePutRequest({
        startDate: "2026-11-05T05:00:00.000Z",
        endDate: "2026-11-05T07:00:00.000Z",
        shiftSchedule: true,
      }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(mockCascadeUpdateSession).not.toHaveBeenCalled();
    expect(mockReschedule).toHaveBeenCalledWith("evt-1", "user-1");
    expect(body.scheduleShift.sequenceSync).toBe("rescheduled");
    expect(body.webinarTimeCascade).toBeUndefined();
  });

  it("reports a failed Zoom re-sync per session instead of failing the save", async () => {
    mockSyncZoom.mockResolvedValue("failed");
    const res = await PUT(makePutRequest({ ...postponed, shiftSchedule: true }), makeParams("evt-1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.scheduleShift.zoomSynced).toBe(0);
    expect(body.scheduleShift.zoomFailed).toEqual(["s1"]);
  });

  it("derives explicitlyChangedDeadlines from a changed VALUE, not from key presence", async () => {
    // The General tab echoes both deadlines on every save. An echoed value is
    // not a decision; a different value is.
    await PUT(
      makePutRequest({
        ...postponed,
        shiftSchedule: true,
        settings: {
          abstractDeadline: "2026-10-01T19:59:00.000Z", // echoed: same as stored
          sessionProposalDeadline: "2099-12-01T19:59:00.000Z", // new: organiser set it (far ahead: a past deadline is refused)
        },
      }),
      makeParams("evt-1"),
    );
    expect(mockApplyShift.mock.calls[0][1].explicitlyChangedDeadlines).toEqual({
      abstract: false,
      sessionProposal: true,
    });
  });
});

describe("PUT /api/events/[eventId] — shiftSchedule, review round (Sep 2, 2026)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(adminSession);
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      status: "PUBLISHED",
      eventType: "CONFERENCE",
      settings: { abstractDeadline: "2026-10-01T19:59:00.000Z" },
      startDate: new Date("2026-10-15T05:00:00Z"),
      endDate: new Date("2026-10-17T14:00:00Z"),
      timezone: "Asia/Dubai",
    });
    mockDb.event.update.mockResolvedValue({ ...sampleEvent });
    // clearAllMocks keeps implementations, so an earlier test's out-of-range
    // session would leak into the pre-check here; start from none.
    mockDb.eventSession.findMany.mockResolvedValue([]);
    mockApplyShift.mockResolvedValue({
      dayDelta: 21,
      sessionsMoved: 1,
      tiersMoved: 0,
      ticketTypesMoved: 0,
      keptOpen: 0,
      deadlinesMoved: [],
      zoomSessions: [],
    });
    mockReschedule.mockResolvedValue({ ok: true, created: 4, skipped: null, cleared: 4 });
  });

  it("refuses a shift that cannot fit BEFORE the settings write, so a retry is not poisoned", async () => {
    // A day-3 session: after +21 days it lands on Nov 7, but the new window
    // is only Nov 5–6. Before the review this was caught inside the
    // transaction, AFTER updateEventSettings had committed the request's
    // abstractDeadline, so the retry read that deadline as "stored" and
    // shifted the date the organiser had deliberately set.
    mockDb.eventSession.findMany.mockResolvedValue([
      {
        id: "late",
        name: "Day 3 Closing",
        startTime: new Date("2026-10-17T06:00:00Z"),
        endTime: new Date("2026-10-17T07:00:00Z"),
      },
    ]);
    const res = await PUT(
      makePutRequest({
        startDate: "2026-11-05T05:00:00.000Z",
        endDate: "2026-11-06T14:00:00.000Z",
        shiftSchedule: true,
        settings: { abstractDeadline: "2026-12-01T19:59:00.000Z" }, // organiser's own change
      }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("SESSIONS_OUTSIDE_NEW_DATES");
    expect(body.shifted).toBe(true);
    expect(body.error).toContain("Day 3 Closing");
    // Named at the SHIFTED date (Nov 7), not where it is today.
    expect(new Date(body.sessions[0].startTime).toISOString()).toBe("2026-11-07T06:00:00.000Z");
    // Nothing was written: not the settings, not the event, not the shift.
    expect(mockUpdateEventSettings).not.toHaveBeenCalled();
    expect(mockDb.event.update).not.toHaveBeenCalled();
    expect(mockApplyShift).not.toHaveBeenCalled();
  });

  it("reports sequenceSync 'failed' when the reschedule returns ok:false without throwing", async () => {
    mockDb.event.findFirst.mockResolvedValue({
      id: "evt-1",
      slug: "test",
      status: "PUBLISHED",
      eventType: "WEBINAR",
      settings: { webinar: { sessionId: "anchor" } },
      startDate: new Date("2026-10-15T05:00:00Z"),
      endDate: new Date("2026-10-15T07:00:00Z"),
      timezone: "Asia/Dubai",
    });
    mockReschedule.mockResolvedValue({ ok: false, created: 0, skipped: "no-anchor-session", cleared: 0 });
    const res = await PUT(
      makePutRequest({
        startDate: "2026-11-05T05:00:00.000Z",
        endDate: "2026-11-05T07:00:00.000Z",
        shiftSchedule: true,
      }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).scheduleShift.sequenceSync).toBe("failed");
  });

  it("an absent deadline key is NOT an explicit change: a partial patch still shifts the deadline", async () => {
    await PUT(
      makePutRequest({
        startDate: "2026-11-05T05:00:00.000Z",
        endDate: "2026-11-07T14:00:00.000Z",
        shiftSchedule: true,
        settings: { registrationOpen: true }, // no deadline key at all
      }),
      makeParams("evt-1"),
    );
    expect(mockApplyShift.mock.calls[0][1].explicitlyChangedDeadlines).toEqual({
      abstract: false,
      sessionProposal: false,
    });
  });

  it("passes maxWait alongside timeout to the shift transaction", async () => {
    // Pinned at the source: the mocked tenantTransaction discards its options,
    // so the only place this can be asserted is the call site.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/api/events/[eventId]/route.ts", "utf8");
    expect(src).toMatch(/\{ timeout: 30_000, maxWait: 10_000 \}/);
  });
});

describe("PUT /api/events/[eventId] — maxAttendees (event-wide cap, Option B)", () => {
  beforeEach(() => vi.clearAllMocks());

  // The faked transaction is this block's only: the tests after it run on mockDb again.
  afterEach(() => {
    delete (mockDb as unknown as { $transaction?: unknown }).$transaction;
  });

  /** tx mock for the cap block: row lock ($queryRaw) → registration.count →
   *  event.update, all inside the tenant transaction (`db.$transaction` on master). */
  function setupCapTx(currentCount: number) {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "evt-1" }]),
      registration: { count: vi.fn().mockResolvedValue(currentCount) },
      event: { update: vi.fn().mockResolvedValue({}) },
    };
    (mockDb as unknown as { $transaction: unknown }).$transaction = vi.fn(
      async (cb: (t: unknown) => unknown) => cb(tx),
    );
    return tx;
  }

  it("sets the cap and RECOMPUTES seatCount from row-truth in the same tx", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(sampleEvent);
    mockDb.event.update.mockResolvedValue(sampleEvent);
    const tx = setupCapTx(40);

    const res = await PUT(makePutRequest({ maxAttendees: 100 }), makeParams("evt-1"));
    expect(res.status).toBe(200);
    expect(tx.event.update).toHaveBeenCalledWith({
      where: { id: "evt-1" },
      data: { maxAttendees: 100, seatCount: 40 },
    });
    // Recount excludes cancelled / virtual / companions and keeps null-source rows.
    expect(tx.registration.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        eventId: "evt-1",
        status: { not: "CANCELLED" },
        attendanceMode: "IN_PERSON",
        ticketTypeId: { not: null },
        OR: [{ createdSource: null }, { createdSource: { notIn: ["SPEAKER_COMPANION", "FACULTY_ADMIN"] } }],
      }),
    });
  });

  it("rejects a cap below the current attendee count with 400 + the count", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(sampleEvent);
    const tx = setupCapTx(150);

    const res = await PUT(makePutRequest({ maxAttendees: 100 }), makeParams("evt-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("EVENT_CAP_BELOW_COUNT");
    expect(body.currentCount).toBe(150);
    expect(tx.event.update).not.toHaveBeenCalled();
  });

  it("maxAttendees 0 clears the cap to null (unlimited) — never blocked by the count", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(sampleEvent);
    mockDb.event.update.mockResolvedValue(sampleEvent);
    const tx = setupCapTx(5000);

    const res = await PUT(makePutRequest({ maxAttendees: 0 }), makeParams("evt-1"));
    expect(res.status).toBe(200);
    expect(tx.event.update).toHaveBeenCalledWith({
      where: { id: "evt-1" },
      data: { maxAttendees: null, seatCount: 5000 },
    });
  });

  it("a PUT without maxAttendees never touches the cap tx", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst
      .mockResolvedValueOnce(sampleEvent) // existing event
      .mockResolvedValueOnce(null); // slug dup check
    mockDb.event.update.mockResolvedValue(sampleEvent);
    const tx = setupCapTx(0);

    const res = await PUT(makePutRequest({ name: "Renamed Event" }), makeParams("evt-1"));
    expect(res.status).toBe(200);
    expect(tx.registration.count).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/events/[eventId]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await DELETE(makeDeleteRequest(), makeParams("evt-1"));
    expect(res.status).toBe(401);
  });

  it("returns 403 for REVIEWER role", async () => {
    mockAuth.mockResolvedValue(reviewerSession);
    const res = await DELETE(makeDeleteRequest(), makeParams("evt-1"));
    expect(res.status).toBe(403);
  });

  it("returns 403 for SUBMITTER role", async () => {
    mockAuth.mockResolvedValue(submitterSession);
    const res = await DELETE(makeDeleteRequest(), makeParams("evt-1"));
    expect(res.status).toBe(403);
  });

  it("returns 404 when event not found", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(null);
    const res = await DELETE(makeDeleteRequest(), makeParams("evt-1"));
    expect(res.status).toBe(404);
  });

  it("deletes event successfully", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({ id: "evt-1", name: "Test Event" });
    mockDb.event.delete.mockResolvedValue({});
    mockDb.auditLog.create.mockReturnValue({ catch: () => {} });

    const res = await DELETE(makeDeleteRequest(), makeParams("evt-1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true });
    expect(mockDb.event.delete).toHaveBeenCalledWith({ where: { id: "evt-1" } });
  });

  it("returns 500 on database error", async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue({ id: "evt-1", name: "Test" });
    mockDb.event.delete.mockRejectedValue(new Error("FK constraint"));

    const res = await DELETE(makeDeleteRequest(), makeParams("evt-1"));
    expect(res.status).toBe(500);
  });
});

// ── WEBINAR anchor cascade (Aug 4, 2026) ─────────────────────────────────────

describe("PUT /api/events/[eventId] — WEBINAR Settings date change cascades to the anchor", () => {
  const ANCHOR = {
    id: "anchor1",
    startTime: new Date("2026-06-01T10:00:00Z"),
    endTime: new Date("2026-06-01T11:30:00Z"), // 90 min
    updatedAt: new Date("2026-05-01T00:00:00Z"),
  };
  const webinarEvent = {
    ...sampleEvent,
    eventType: "WEBINAR",
    startDate: new Date("2026-06-01T10:00:00Z"),
    endDate: new Date("2026-06-01T11:30:00Z"),
    timezone: "Asia/Dubai",
    settings: { webinar: { sessionId: "anchor1" } },
  };

  beforeEach(() => {
    // This suite has no global clearAllMocks — reset the state these tests
    // depend on explicitly so calls/fixtures don't leak between cases.
    mockCascadeUpdateSession.mockReset();
    mockDb.event.update.mockClear();
    mockDb.eventSession.findMany.mockResolvedValue([]);
    mockAuth.mockResolvedValue(adminSession);
    mockDb.event.findFirst.mockResolvedValue(webinarEvent);
    mockDb.event.update.mockResolvedValue({ ...webinarEvent, id: "evt-1" });
    mockDb.eventSession.findFirst.mockResolvedValue(ANCHOR);
    mockCascadeUpdateSession.mockResolvedValue({ ok: true, session: { id: "anchor1" }, zoomSync: "synced", sequenceSync: "rescheduled" });
  });

  it("moves the anchor to the new start (duration preserved) and reports the cascade", async () => {
    const newStart = "2026-06-05T14:00:00.000Z";
    const res = await PUT(makePutRequest({ startDate: newStart, endDate: "2026-06-05T15:30:00.000Z" }), makeParams("evt-1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.webinarTimeCascade).toEqual({ anchorMoved: true, zoomSync: "synced", sequenceSync: "rescheduled" });
    expect(mockCascadeUpdateSession).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "evt-1",
        sessionId: "anchor1",
        startTime: new Date(newStart),
        // 90-minute anchor duration preserved at the new start.
        endTime: new Date(new Date(newStart).getTime() + 90 * 60_000),
        expectedUpdatedAt: ANCHOR.updatedAt,
        source: "rest",
      }),
    );
  });

  it("the anchor is exempt from the M9 out-of-range guard (it is about to be moved)", async () => {
    // The anchor still sits at the OLD date — without the exemption the guard
    // would 400 SESSIONS_OUTSIDE_NEW_DATES and the retime would be impossible.
    mockDb.eventSession.findMany.mockResolvedValue([
      { id: "anchor1", name: "Webinar", startTime: ANCHOR.startTime, endTime: ANCHOR.endTime },
    ]);
    const res = await PUT(
      makePutRequest({ startDate: "2026-06-05T14:00:00.000Z", endDate: "2026-06-05T15:30:00.000Z" }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
  });

  it("OTHER out-of-range sessions still block the date change (guard intact)", async () => {
    mockDb.eventSession.findMany.mockResolvedValue([
      { id: "rogue-2", name: "Second Session", startTime: ANCHOR.startTime, endTime: ANCHOR.endTime },
    ]);
    const res = await PUT(
      makePutRequest({ startDate: "2026-06-05T14:00:00.000Z", endDate: "2026-06-05T15:30:00.000Z" }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("SESSIONS_OUTSIDE_NEW_DATES");
    expect(mockCascadeUpdateSession).not.toHaveBeenCalled();
  });

  it("a CONFERENCE date change never cascades", async () => {
    mockDb.event.findFirst.mockResolvedValue({ ...webinarEvent, eventType: "CONFERENCE" });
    mockDb.event.update.mockResolvedValue({ ...webinarEvent, eventType: "CONFERENCE" });
    const res = await PUT(
      makePutRequest({ startDate: "2026-06-05T14:00:00.000Z", endDate: "2026-06-05T15:30:00.000Z" }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    expect(mockCascadeUpdateSession).not.toHaveBeenCalled();
    expect((await res.json()).webinarTimeCascade).toBeUndefined();
  });

  it("an unchanged start instant never cascades (General saves echo the same dates)", async () => {
    const res = await PUT(
      makePutRequest({ name: "Renamed", startDate: "2026-06-01T10:00:00.000Z", endDate: "2026-06-01T11:30:00.000Z" }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    expect(mockCascadeUpdateSession).not.toHaveBeenCalled();
  });

  it("400s ANCHOR_OUTSIDE_NEW_DATES BEFORE saving when the anchor's new window crosses past the new end date", async () => {
    // New start 23:30 Dubai on the event's last day; the anchor's preserved
    // 90-min duration ends it on the NEXT local day → the exemption + cascade
    // must not diverge, so the save is refused up front (review M4).
    const res = await PUT(
      makePutRequest({ startDate: "2026-06-05T19:30:00.000Z", endDate: "2026-06-05T19:59:00.000Z" }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("ANCHOR_OUTSIDE_NEW_DATES");
    expect(mockDb.event.update).not.toHaveBeenCalled();
    expect(mockCascadeUpdateSession).not.toHaveBeenCalled();
  });

  it("a failed cascade is isolated: event saves, response reports anchorMoved false", async () => {
    mockCascadeUpdateSession.mockResolvedValue({ ok: false, code: "STALE_WRITE", message: "conflict" });
    const res = await PUT(
      makePutRequest({ startDate: "2026-06-05T14:00:00.000Z", endDate: "2026-06-05T15:30:00.000Z" }),
      makeParams("evt-1"),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).webinarTimeCascade).toEqual({ anchorMoved: false, reason: "STALE_WRITE" });
  });
});
