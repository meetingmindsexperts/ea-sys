/**
 * Conflict-of-interest enforcement on abstract review submission. A reviewer
 * flagged with a COI on an abstract must be blocked from scoring it — their
 * review must never count toward the decision. Previously conflictFlag was
 * advisory only (stored + badged, never enforced).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDb, mockAuth } = vi.hoisted(() => ({
  mockDb: {
    event: { findFirst: vi.fn() },
    abstract: { findFirst: vi.fn() },
    abstractReviewer: { findUnique: vi.fn() },
    abstractReviewSubmission: { upsert: vi.fn(), findMany: vi.fn(), findUnique: vi.fn().mockResolvedValue(null) },
    user: { findUnique: vi.fn() },
    auditLog: { create: vi.fn().mockReturnValue({ catch: () => {} }) },
  },
  mockAuth: vi.fn(),
}));

vi.mock("next/server", () => ({
  NextResponse: { json: (b: unknown, i?: { status?: number }) => ({ status: i?.status ?? 200, json: async () => b }) },
}));
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/db", () => ({ db: mockDb, dbOperator: mockDb }));
vi.mock("@/lib/logger", () => ({ apiLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/security", () => ({ getClientIp: () => "1.2.3.4" }));

import { GET, POST } from "@/app/api/events/[eventId]/abstracts/[abstractId]/submissions/route";

const params = Promise.resolve({ eventId: "ev1", abstractId: "ab1" });
function makeReq(body: Record<string, unknown>) {
  return new Request("http://localhost/sub", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
}

/** Since Nov 10, 2026 the assignment is the review right: "u1" holds one on ab1. */
const assignedTo = (userId: string) => ({ where }: { where: { abstractId_userId: { userId: string } } }) =>
  Promise.resolve(where.abstractId_userId.userId === userId ? { id: "ar1", conflictFlag: false } : null);

beforeEach(() => {
  vi.clearAllMocks();
  mockDb.abstractReviewer.findUnique.mockImplementation(assignedTo("u1"));
  mockAuth.mockResolvedValue({ user: { id: "u1", role: "REVIEWER", organizationId: null } });
  mockDb.event.findFirst.mockResolvedValue({ id: "ev1", organizationId: "org1", settings: { reviewerUserIds: ["u1"] }, reviewCriteria: [] });
  mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status: "UNDER_REVIEW" });
  mockDb.user.findUnique.mockResolvedValue({ id: "u1", email: "u1@example.com", role: "REVIEWER", emailConfirmedAt: new Date() });
  const d = new Date(0);
  mockDb.abstractReviewSubmission.upsert.mockResolvedValue({
    id: "sub1", overallScore: 80, reviewNotes: null, recommendedFormat: null, confidence: null,
    submittedAt: d, updatedAt: d, criteriaScores: null,
  });
});

describe("abstract review — COI enforcement", () => {
  it("blocks a conflicted reviewer with 403 CONFLICT_OF_INTEREST and records no review", async () => {
    mockDb.abstractReviewer.findUnique.mockResolvedValue({ id: "ar1", conflictFlag: true });
    const res = await POST(makeReq({ overallScore: 80 }), { params });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("CONFLICT_OF_INTEREST");
    expect(mockDb.abstractReviewSubmission.upsert).not.toHaveBeenCalled();
  });

  it("allows a non-conflicted assigned reviewer to submit", async () => {
    mockDb.abstractReviewer.findUnique.mockResolvedValue({ id: "ar1", conflictFlag: false });
    const res = await POST(makeReq({ overallScore: 80 }), { params });
    expect(res.status).toBeLessThan(400);
    expect(mockDb.abstractReviewSubmission.upsert).toHaveBeenCalledTimes(1);
  });

  it("refuses a pool reviewer with no assignment: the pool alone grants nothing (Nov 10, 2026)", async () => {
    mockDb.abstractReviewer.findUnique.mockResolvedValue(null);
    const res = await POST(makeReq({ overallScore: 80 }), { params });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("NOT_A_REVIEWER");
    expect(mockDb.abstractReviewSubmission.upsert).not.toHaveBeenCalled();
  });
});

describe("abstract review — H3 cross-org admin bind", () => {
  it("rejects an ADMIN whose org differs from the event's org (no cross-org score injection)", async () => {
    // Org-B admin, not in the pool, no assignment → must NOT be treated as admin.
    mockAuth.mockResolvedValue({ user: { id: "adminB", role: "ADMIN", organizationId: "orgB" } });
    mockDb.event.findFirst.mockResolvedValue({ id: "ev1", organizationId: "orgA", settings: { reviewerUserIds: [] }, reviewCriteria: [] });
    mockDb.abstractReviewer.findUnique.mockResolvedValue(null);
    const res = await POST(makeReq({ overallScore: 90 }), { params });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("NOT_A_REVIEWER");
    expect(mockDb.abstractReviewSubmission.upsert).not.toHaveBeenCalled();
  });

  it("allows a same-org ORGANIZER to submit", async () => {
    mockAuth.mockResolvedValue({ user: { id: "orgz", role: "ORGANIZER", organizationId: "org1" } });
    mockDb.abstractReviewer.findUnique.mockResolvedValue(null);
    const res = await POST(makeReq({ overallScore: 90 }), { params });
    expect(res.status).toBeLessThan(400);
    expect(mockDb.abstractReviewSubmission.upsert).toHaveBeenCalledTimes(1);
  });
});

describe("abstract review — H5 empty payload + H6 reviewable status", () => {
  it("rejects a completely empty payload with 400 EMPTY_REVIEW (would mint an all-null row)", async () => {
    const res = await POST(makeReq({}), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("EMPTY_REVIEW");
    expect(mockDb.abstractReviewSubmission.upsert).not.toHaveBeenCalled();
  });

  it("allows a notes-only update (no score) — real flow, not empty", async () => {
    const res = await POST(makeReq({ reviewNotes: "looks good" }), { params });
    expect(res.status).toBeLessThan(400);
    expect(mockDb.abstractReviewSubmission.upsert).toHaveBeenCalledTimes(1);
  });

  it.each(["DRAFT", "WITHDRAWN", "ACCEPTED", "REJECTED"])(
    "refuses to score a %s abstract with 409 NOT_REVIEWABLE",
    async (status) => {
      mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status });
      const res = await POST(makeReq({ overallScore: 80 }), { params });
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe("NOT_REVIEWABLE");
      expect(mockDb.abstractReviewSubmission.upsert).not.toHaveBeenCalled();
    },
  );

  it.each(["SUBMITTED", "UNDER_REVIEW", "REVISION_REQUESTED"])(
    "allows scoring a %s abstract",
    async (status) => {
      mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status });
      const res = await POST(makeReq({ overallScore: 80 }), { params });
      expect(res.status).toBeLessThan(400);
      expect(mockDb.abstractReviewSubmission.upsert).toHaveBeenCalledTimes(1);
    },
  );
});

// ── H9b (July 13, 2026): the submissions GET view matrix ─────────────────────
// The full per-reviewer view (identities + notes + per-criterion) is for org
// STAFF (ADMIN/SUPER_ADMIN/ORGANIZER) and assigned reviewers only. MEMBER — a
// read-only, documented-as-sponsor-side role — used to receive it via the bare
// org-membership check, breaking blind review sideways. MEMBER (and the
// submitter) now get the anonymized shape.


describe("submissions GET — per-reviewer visibility (H9b)", () => {
  const getReq = new Request("http://localhost/sub");

  beforeEach(() => {
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status: "UNDER_REVIEW", speaker: { userId: "speaker-user" } });
    (mockDb as unknown as { abstractReviewSubmission: { findMany: ReturnType<typeof vi.fn> } }).abstractReviewSubmission.findMany = vi
      .fn()
      .mockResolvedValue([
        {
          id: "sub1", reviewerUserId: "rev1", overallScore: 80, reviewNotes: "Solid work",
          recommendedFormat: "ORAL", confidence: 4, criteriaScores: { c1: 8 },
          submittedAt: new Date(0), updatedAt: new Date(0),
          reviewer: { firstName: "Alice", lastName: "Chen" },
        },
      ]);
  });

  it("MEMBER gets the ANONYMIZED view — no reviewer identity, no per-criterion", async () => {
    mockAuth.mockResolvedValue({ user: { id: "member1", role: "MEMBER", organizationId: "org1" } });
    const res = await GET(getReq, { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain("Alice");
    expect(body.submissions[0].reviewerName).toBeUndefined();
    expect(body.submissions[0].reviewNotes).toBe("Solid work"); // feedback itself stays visible
    expect(body.aggregates.perCriterion).toBeUndefined();
  });

  it("org ADMIN keeps the full per-reviewer view", async () => {
    mockAuth.mockResolvedValue({ user: { id: "admin1", role: "ADMIN", organizationId: "org1" } });
    const res = await GET(getReq, { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(JSON.stringify(body)).toContain("Alice");
  });

  it("an assigned REVIEWER keeps the full view; a pool member with no assignment and an outsider 403", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role: "REVIEWER", organizationId: null } });
    const reviewerRes = await GET(getReq, { params });
    expect(reviewerRes.status).toBe(200);
    expect(JSON.stringify(await reviewerRes.json())).toContain("Alice");

    mockAuth.mockResolvedValue({ user: { id: "stranger", role: "REVIEWER", organizationId: null } });
    mockDb.event.findFirst.mockResolvedValue({ id: "ev1", organizationId: "org1", settings: { reviewerUserIds: ["u1"] }, reviewCriteria: [] });
    const strangerRes = await GET(getReq, { params });
    expect(strangerRes.status).toBe(403);

    // On the pool, not assigned to this abstract: no names, no scores.
    mockAuth.mockResolvedValue({ user: { id: "pool-only", role: "REVIEWER", organizationId: null } });
    mockDb.event.findFirst.mockResolvedValue({ id: "ev1", organizationId: "org1", settings: { reviewerUserIds: ["u1", "pool-only"] }, reviewCriteria: [] });
    const poolOnlyRes = await GET(getReq, { params });
    expect(poolOnlyRes.status).toBe(403);
  });

  // Owner, Dec 1, 2026 (abstract-author-view.ts): an author read the mean score
  // and every reviewer's notes on their own abstract before any decision.
  it.each(["SUBMITTED", "UNDER_REVIEW", "ACCEPTED", "REJECTED"])(
    "the author of a %s abstract is sent nothing of the reviewing: no score, no notes, no count",
    async (status) => {
      mockAuth.mockResolvedValue({ user: { id: "speaker-user", role: "SUBMITTER", organizationId: null } });
      mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status, speaker: { userId: "speaker-user" } });
      const res = await GET(getReq, { params });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ authorView: true, submissions: [], aggregates: null });
      // Nothing is even read for them.
      expect(mockDb.abstractReviewSubmission.findMany).not.toHaveBeenCalled();
    },
  );

  it("while a revision is requested the author is sent the reviewers' notes, and still no score, name, format or count", async () => {
    mockAuth.mockResolvedValue({ user: { id: "speaker-user", role: "SUBMITTER", organizationId: null } });
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status: "REVISION_REQUESTED", speaker: { userId: "speaker-user" } });
    const res = await GET(getReq, { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ authorView: true, submissions: [{ reviewNotes: "Solid work" }], aggregates: null });
    expect(JSON.stringify(body)).not.toMatch(/Alice|80|ORAL|rev1/);
  });

  // Review of ca53e96fe: an author on an internal address is attached to the
  // organisation, and that alone opened every abstract's scores and notes.
  it.each(["SUBMITTER", "REVIEWER"])("an organisation-attached %s with no assignment is refused someone else's reviews", async (role) => {
    mockAuth.mockResolvedValue({ user: { id: "internal", role, organizationId: "org1" } });
    const res = await GET(getReq, { params });
    expect(res.status).toBe(403);
    expect(mockDb.abstractReviewSubmission.findMany).not.toHaveBeenCalled();
  });

  it("an author who is also assigned to review on the event still gets the author's view of their own abstract", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role: "SUBMITTER", organizationId: null } });
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status: "UNDER_REVIEW", speaker: { userId: "u1" } });
    const res = await GET(getReq, { params });
    expect(await res.json()).toEqual({ authorView: true, submissions: [], aggregates: null });
  });
});

describe("abstract review: the right follows the assignment, not the role", () => {
  const author = { userId: "someone-else", email: "author@example.com" };

  it.each(["SUBMITTER", "REGISTRANT"])("an assigned %s may submit", async (role) => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role, organizationId: null } });
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status: "SUBMITTED", speaker: author });
    const res = await POST(makeReq({ overallScore: 80 }), { params });
    expect(res.status).toBeLessThan(400);
    expect(mockDb.abstractReviewSubmission.upsert).toHaveBeenCalledTimes(1);
  });

  it.each(["SUBMITTER", "REGISTRANT"])("a %s neither on the pool nor assigned is refused", async (role) => {
    mockAuth.mockResolvedValue({ user: { id: "stranger", role, organizationId: null } });
    const res = await POST(makeReq({ overallScore: 80 }), { params });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("NOT_A_REVIEWER");
    expect(mockDb.abstractReviewSubmission.upsert).not.toHaveBeenCalled();
  });

  it("an account that has not proven its address is refused, and nothing is stored", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role: "SUBMITTER", organizationId: null } });
    mockDb.user.findUnique.mockResolvedValue({ id: "u1", email: "u1@example.com", role: "SUBMITTER", emailConfirmedAt: null });
    const res = await POST(makeReq({ overallScore: 80 }), { params });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("EMAIL_NOT_CONFIRMED");
    expect(mockDb.abstractReviewSubmission.upsert).not.toHaveBeenCalled();
  });

  it("a session revoked by the confirmation is refused, and reads no names", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role: "SUBMITTER", organizationId: null, tokenVersion: 1 } });
    mockDb.user.findUnique.mockResolvedValue({ id: "u1", email: "u1@example.com", role: "SUBMITTER", emailConfirmedAt: new Date(), tokenVersion: 2 });
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status: "SUBMITTED", speaker: { userId: "x", email: "a@example.com" } });
    const res = await POST(makeReq({ overallScore: 80 }), { params });
    expect((await res.json()).code).toBe("EMAIL_NOT_CONFIRMED");
    mockDb.abstractReviewSubmission.findMany.mockResolvedValue([
      { id: "s1", overallScore: 70, reviewNotes: "Fine", recommendedFormat: null, criteriaScores: null, confidence: null, submittedAt: new Date(0), updatedAt: new Date(0), reviewerUserId: "other", reviewer: { firstName: "Named", lastName: "Reviewer", email: "named@example.com" } },
    ]);
    const read = await GET(makeReq({}), { params });
    expect(JSON.stringify(await read.json())).not.toContain("Named");
  });

  it("an assigned colleague without abstracts.decide may submit too", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role: "ONSITE", organizationId: "org1" } });
    mockDb.user.findUnique.mockResolvedValue({ id: "u1", email: "u1@example.com", role: "ONSITE", emailConfirmedAt: null });
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status: "SUBMITTED", speaker: { userId: "x", email: "a@example.com" } });
    const res = await POST(makeReq({ overallScore: 80 }), { params });
    expect(res.status).toBeLessThan(400);
  });

  it("a conflicted assigned reviewer reads the anonymised view", async () => {
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", speaker: { userId: "x", email: "a@example.com" } });
    mockDb.abstractReviewer.findUnique.mockResolvedValue({ id: "ar1", conflictFlag: true });
    mockDb.abstractReviewSubmission.findMany.mockResolvedValue([
      { id: "s1", overallScore: 70, reviewNotes: "Fine", recommendedFormat: null, criteriaScores: null, confidence: null, submittedAt: new Date(0), updatedAt: new Date(0), reviewerUserId: "other", reviewer: { firstName: "Named", lastName: "Reviewer", email: "named@example.com" } },
    ]);
    const text = JSON.stringify(await (await GET(makeReq({}), { params })).json());
    expect(text).toContain("Fine");
    expect(text).not.toContain("Named");
  });

  it("the author matched only by address reads the anonymised view", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", email: "me@example.com", role: "REVIEWER", organizationId: null } });
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", speaker: { userId: null, email: "ME@example.com" } });
    mockDb.abstractReviewSubmission.findMany.mockResolvedValue([
      { id: "s1", overallScore: 70, reviewNotes: "Fine", recommendedFormat: null, criteriaScores: null, confidence: null, submittedAt: new Date(0), updatedAt: new Date(0), reviewerUserId: "other", reviewer: { firstName: "Named", lastName: "Reviewer", email: "named@example.com" } },
    ]);
    const text = JSON.stringify(await (await GET(makeReq({}), { params })).json());
    expect(text).not.toContain("Named");
  });

  it("the author is refused even when assigned", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role: "SUBMITTER", organizationId: null } });
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status: "SUBMITTED", speaker: { userId: "u1", email: "me@example.com" } });
    const res = await POST(makeReq({ overallScore: 80 }), { params });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("OWN_ABSTRACT");
    expect(mockDb.abstractReviewSubmission.upsert).not.toHaveBeenCalled();
  });

  it("an assigned author reads their own abstract's notes, when a revision is requested, without names or scores", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role: "SUBMITTER", organizationId: null } });
    mockDb.abstract.findFirst.mockResolvedValue({ id: "ab1", status: "REVISION_REQUESTED", speaker: { userId: "u1" } });
    mockDb.abstractReviewSubmission.findMany.mockResolvedValue([
      { id: "s1", overallScore: 70, reviewNotes: "Fine", recommendedFormat: null, criteriaScores: null, confidence: null, submittedAt: new Date(0), updatedAt: new Date(0), reviewerUserId: "other", reviewer: { firstName: "Named", lastName: "Reviewer", email: "named@example.com" } },
    ]);
    const res = await GET(makeReq({}), { params });
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).toContain("Fine");
    expect(text).not.toContain("Named");
    expect(text).not.toContain("other");
    expect(text).not.toContain("70");
  });
});
