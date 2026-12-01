/**
 * changeAbstractAuthor (Dec 1, 2026): an abstract given to another speaker
 * record on the same event. Pins the rule (abstract-author-change.ts), the two
 * checks that need the database, the guarded write and the audit row.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDb, mockApiLogger } = vi.hoisted(() => ({
  mockDb: {
    abstract: { findFirst: vi.fn(), updateMany: vi.fn() },
    speaker: { findFirst: vi.fn() },
    abstractReviewer: { findMany: vi.fn() },
    abstractReviewSubmission: { findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
  mockApiLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/lib/db", () => ({ db: mockDb, tenantTransaction: vi.fn() }));
vi.mock("@/lib/logger", () => ({ apiLogger: mockApiLogger }));
vi.mock("@/lib/abstract-review", () => ({
  computeSubmissionAggregates: vi.fn(),
  computeWeightedOverallScore: vi.fn(),
  consolidateReviewNotes: vi.fn(),
  readRequiredReviewCount: vi.fn(),
}));
vi.mock("@/lib/abstract-notifications", () => ({ notifyAbstractStatusChange: vi.fn() }));
vi.mock("@/lib/event-stats", () => ({ refreshEventStats: vi.fn() }));
vi.mock("@/lib/abstract-presentation-types-server", () => ({ loadPresentationTypesStrict: vi.fn() }));

import { changeAbstractAuthor } from "@/services/abstract-service";
import { AUTHOR_CHANGE_STATUSES, authorChangeRefusal } from "@/lib/abstract-author-change";

const BASE = { eventId: "ev1", organizationId: "org1", userId: "org-user", abstractId: "ab1", speakerId: "sp-new", source: "rest" as const };
const OLD_AUTHOR = { firstName: "Dina", lastName: "O", email: "dina@example.com" };
const ABSTRACT = { id: "ab1", serialId: 178, status: "REJECTED", speakerId: "sp-old", eventSession: null, sessionTopic: null, speaker: OLD_AUTHOR };
const NEW_AUTHOR = { id: "sp-new", firstName: "Zaid", lastName: "G", email: "zaid@example.com", userId: "u-zaid" };

beforeEach(() => {
  vi.clearAllMocks();
  mockDb.abstract.findFirst.mockResolvedValue(ABSTRACT);
  mockDb.speaker.findFirst.mockResolvedValue(NEW_AUTHOR);
  mockDb.abstractReviewer.findMany.mockResolvedValue([]);
  mockDb.abstractReviewSubmission.findMany.mockResolvedValue([]);
  mockDb.abstract.updateMany.mockResolvedValue({ count: 1 });
  mockDb.auditLog.create.mockResolvedValue({});
});

describe("the rule: which abstracts can change author", () => {
  it("submitted, under review, revision requested and not accepted can; a draft, an accepted and a withdrawn one cannot", () => {
    expect([...AUTHOR_CHANGE_STATUSES]).toEqual(["SUBMITTED", "UNDER_REVIEW", "REVISION_REQUESTED", "REJECTED"]);
    for (const status of AUTHOR_CHANGE_STATUSES) expect(authorChangeRefusal({ status, onProgramme: false })).toBeNull();
    for (const status of ["DRAFT", "ACCEPTED", "WITHDRAWN", "SOMETHING_NEW"]) {
      expect(authorChangeRefusal({ status, onProgramme: false }), status).toBe("STATUS_LOCKED");
    }
  });

  it("an abstract with a session on the programme cannot, whatever its status", () => {
    expect(authorChangeRefusal({ status: "SUBMITTED", onProgramme: true })).toBe("ON_PROGRAMME");
  });
});

describe("changeAbstractAuthor", () => {
  it("moves the one link, guarded on the author and status it read, and writes the audit row", async () => {
    const result = await changeAbstractAuthor({ ...BASE, requestIp: "1.2.3.4" });
    expect(result).toEqual({
      ok: true,
      abstract: { id: "ab1", serialId: 178, speakerId: "sp-new" },
      previousSpeakerId: "sp-old",
      author: { id: "sp-new", firstName: "Zaid", lastName: "G" },
    });
    expect(mockDb.abstract.updateMany).toHaveBeenCalledWith({
      // Also guarded on having no place on the programme, by either link.
      where: { id: "ab1", eventId: "ev1", speakerId: "sp-old", status: "REJECTED", eventSession: { is: null }, sessionTopic: { is: null } },
      data: { speakerId: "sp-new" },
    });
    expect(mockDb.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventId: "ev1",
        userId: "org-user",
        action: "CHANGE_AUTHOR",
        entityType: "Abstract",
        entityId: "ab1",
        // Names and addresses too: the old record can be deleted afterwards.
        changes: {
          source: "rest", fromSpeakerId: "sp-old", toSpeakerId: "sp-new",
          from: { name: "Dina O", email: "dina@example.com" }, to: { name: "Zaid G", email: "zaid@example.com" },
          status: "REJECTED", ip: "1.2.3.4",
        },
      }),
    });
  });

  it("both people are looked up on this event of this organisation, never by id alone", async () => {
    await changeAbstractAuthor(BASE);
    expect(mockDb.abstract.findFirst.mock.calls[0][0].where).toEqual({ id: "ab1", eventId: "ev1", event: { organizationId: "org1" } });
    expect(mockDb.speaker.findFirst.mock.calls[0][0].where).toEqual({ id: "sp-new", eventId: "ev1", event: { organizationId: "org1" } });
  });

  it.each([
    ["ABSTRACT_NOT_FOUND", () => mockDb.abstract.findFirst.mockResolvedValue(null)],
    ["SPEAKER_NOT_FOUND", () => mockDb.speaker.findFirst.mockResolvedValue(null)],
    ["SAME_AUTHOR", () => mockDb.abstract.findFirst.mockResolvedValue({ ...ABSTRACT, speakerId: "sp-new" })],
    ["STATUS_LOCKED", () => mockDb.abstract.findFirst.mockResolvedValue({ ...ABSTRACT, status: "ACCEPTED" })],
    ["STATUS_LOCKED", () => mockDb.abstract.findFirst.mockResolvedValue({ ...ABSTRACT, status: "DRAFT" })],
    ["ON_PROGRAMME", () => mockDb.abstract.findFirst.mockResolvedValue({ ...ABSTRACT, eventSession: { id: "s1" } })],
    // A topic in a session is the programme too (review of ab9445101).
    ["ON_PROGRAMME", () => mockDb.abstract.findFirst.mockResolvedValue({ ...ABSTRACT, status: "SUBMITTED", sessionTopic: { id: "t1" } })],
  ] as const)("%s is refused, logged, and nothing is written", async (code, arrange) => {
    arrange();
    const result = await changeAbstractAuthor(BASE);
    expect(result).toMatchObject({ ok: false, code });
    expect(mockDb.abstract.updateMany).not.toHaveBeenCalled();
    expect(mockDb.auditLog.create).not.toHaveBeenCalled();
    expect(mockApiLogger.warn).toHaveBeenCalledWith(expect.objectContaining({ msg: "abstract-author:change-rejected", code }));
  });

  it("a reviewer assigned to the abstract cannot become its author, by account or by address", async () => {
    mockDb.abstractReviewer.findMany.mockResolvedValue([{ userId: "u-zaid", user: { email: "other@example.com" } }]);
    expect(await changeAbstractAuthor(BASE)).toMatchObject({ ok: false, code: "NEW_AUTHOR_REVIEWS_IT" });

    mockDb.abstractReviewer.findMany.mockResolvedValue([{ userId: "someone", user: { email: "ZAID@example.com" } }]);
    expect(await changeAbstractAuthor(BASE)).toMatchObject({ ok: false, code: "NEW_AUTHOR_REVIEWS_IT" });
    expect(mockDb.abstract.updateMany).not.toHaveBeenCalled();
  });

  it("nor can someone who has already submitted a review of it", async () => {
    mockDb.abstractReviewSubmission.findMany.mockResolvedValue([{ reviewerUserId: "u-zaid", reviewer: { email: "x@example.com" } }]);
    expect(await changeAbstractAuthor(BASE)).toMatchObject({ ok: false, code: "NEW_AUTHOR_REVIEWS_IT" });
    expect(mockDb.abstract.updateMany).not.toHaveBeenCalled();
  });

  it("another reviewer on the abstract does not stop the move", async () => {
    mockDb.abstractReviewer.findMany.mockResolvedValue([{ userId: "u-other", user: { email: "other@example.com" } }]);
    expect(await changeAbstractAuthor(BASE)).toMatchObject({ ok: true });
  });

  it("a status change or another move in between matches nothing: told to reload, no audit row", async () => {
    mockDb.abstract.updateMany.mockResolvedValue({ count: 0 });
    expect(await changeAbstractAuthor(BASE)).toMatchObject({ ok: false, code: "CHANGED_MEANWHILE" });
    expect(mockDb.auditLog.create).not.toHaveBeenCalled();
  });

  it("a database failure answers UNKNOWN and is logged as an error", async () => {
    mockDb.abstract.findFirst.mockRejectedValue(new Error("down"));
    expect(await changeAbstractAuthor(BASE)).toMatchObject({ ok: false, code: "UNKNOWN" });
    expect(mockApiLogger.error).toHaveBeenCalled();
  });
});
