/**
 * registrant-access.ts: which registrations belong to a signed-in person
 * (Nov 5, 2026; docs/ACCOUNT_CONFIRMATION_PLAN.md). An address on a
 * registration is only trusted once the account has proven it owns it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDb } = vi.hoisted(() => ({
  mockDb: { user: { findUnique: vi.fn() }, registration: { updateMany: vi.fn(), findFirst: vi.fn() }, speaker: { updateMany: vi.fn() } },
}));
vi.mock("@/lib/db", () => ({ db: mockDb }));

import { hasUnclaimedRegistrations, linkConfirmedRegistrations, linkConfirmedSpeakers, loadRegistrantScope, ownRegistrationWhere } from "@/lib/registrant-access";

const confirmed = { userId: "u1", email: "anna@example.com", confirmed: true };
const unconfirmed = { ...confirmed, confirmed: false };

beforeEach(() => vi.clearAllMocks());

describe("loadRegistrantScope", () => {
  it("reads the address and the proof from the database, lower-cased", async () => {
    mockDb.user.findUnique.mockResolvedValue({ email: " Anna@Example.com ", emailConfirmedAt: new Date(), tokenVersion: 2 });
    expect(await loadRegistrantScope("u1", { sessionTokenVersion: 2 })).toEqual(confirmed);
    mockDb.user.findUnique.mockResolvedValue({ email: "anna@example.com", emailConfirmedAt: null, tokenVersion: 0 });
    expect((await loadRegistrantScope("u1", { sessionTokenVersion: 0 }))?.confirmed).toBe(false);
    mockDb.user.findUnique.mockResolvedValue(null);
    expect(await loadRegistrantScope("gone", { sessionTokenVersion: 0 })).toBeNull();
  });

  // Dec 3, 2026: a reset confirms the address and attaches the person's
  // earlier registrations, so the unconfirmed view (rows linked by userId)
  // would show them to a session from before the reset. It gets nothing.
  it("a session a reset revoked (its counter behind the database) gets nothing at all", async () => {
    mockDb.user.findUnique.mockResolvedValue({ email: "anna@example.com", emailConfirmedAt: new Date(), tokenVersion: 3 });
    expect(await loadRegistrantScope("u1", { sessionTokenVersion: 2 })).toBeNull();
    // A cookie from before the counter existed reads as 0.
    expect(await loadRegistrantScope("u1", { sessionTokenVersion: undefined })).toBeNull();
    // A password checked in this very request is current by definition.
    expect((await loadRegistrantScope("u1", "password-checked"))?.confirmed).toBe(true);
  });
});

describe("ownRegistrationWhere", () => {
  it("unconfirmed: linked registrations only", () => {
    expect(ownRegistrationWhere(unconfirmed)).toEqual({ userId: "u1" });
  });
  it("confirmed: linked, or carrying the address in any case", () => {
    expect(ownRegistrationWhere(confirmed)).toEqual({
      OR: [{ userId: "u1" }, { userId: null, attendee: { email: { equals: "anna@example.com", mode: "insensitive" } } }],
    });
  });
  it("never matches by a blank address, confirmed or not", () => {
    expect(ownRegistrationWhere({ ...confirmed, email: "" })).toEqual({ userId: "u1" });
  });
});

describe("linkConfirmedRegistrations", () => {
  it("links nothing for an unconfirmed account", async () => {
    expect(await linkConfirmedRegistrations(unconfirmed)).toBe(0);
    expect(mockDb.registration.updateMany).not.toHaveBeenCalled();
  });
  it("links only unlinked registrations on the address for a confirmed one", async () => {
    mockDb.registration.updateMany.mockResolvedValue({ count: 2 });
    expect(await linkConfirmedRegistrations(confirmed)).toBe(2);
    expect(mockDb.registration.updateMany).toHaveBeenCalledWith({
      where: { userId: null, attendee: { email: { equals: "anna@example.com", mode: "insensitive" } } },
      data: { userId: "u1" },
    });
  });
  // Dec 3, 2026. On the platform one address can be two accounts in two
  // organisations; a tenant lane is a wall only where row security is on.
  it("named an organisation, links only that organisation's registrations, through the event", async () => {
    mockDb.registration.updateMany.mockResolvedValue({ count: 1 });
    await linkConfirmedRegistrations(confirmed, "org-a");
    expect(mockDb.registration.updateMany).toHaveBeenCalledWith({
      where: {
        userId: null,
        attendee: { email: { equals: "anna@example.com", mode: "insensitive" } },
        event: { organizationId: "org-a" },
      },
      data: { userId: "u1" },
    });
  });
});

describe("hasUnclaimedRegistrations", () => {
  it("is false for a confirmed account without asking the database", async () => {
    expect(await hasUnclaimedRegistrations(confirmed)).toBe(false);
    expect(mockDb.registration.findFirst).not.toHaveBeenCalled();
  });
  it("looks for one on the address not linked to this account, unlinked rows included", async () => {
    mockDb.registration.findFirst.mockResolvedValue({ id: "r1" });
    expect(await hasUnclaimedRegistrations(unconfirmed)).toBe(true);
    expect(mockDb.registration.findFirst.mock.calls[0][0].where).toEqual({
      OR: [{ userId: null }, { userId: { not: "u1" } }],
      attendee: { email: { equals: "anna@example.com", mode: "insensitive" } },
    });
  });
});

describe("a registration already linked to another account", () => {
  it("is never matched by address, even for a confirmed account", () => {
    const where = ownRegistrationWhere(confirmed) as { OR: Record<string, unknown>[] };
    expect(where.OR[1]).toMatchObject({ userId: null });
  });
});

describe("linkConfirmedSpeakers", () => {
  it("claims nothing for an unconfirmed account", async () => {
    expect(await linkConfirmedSpeakers(unconfirmed)).toBe(0);
    expect(mockDb.speaker.updateMany).not.toHaveBeenCalled();
  });
  it("claims only unclaimed speaker records on the address", async () => {
    mockDb.speaker.updateMany.mockResolvedValue({ count: 1 });
    expect(await linkConfirmedSpeakers(confirmed)).toBe(1);
    expect(mockDb.speaker.updateMany).toHaveBeenCalledWith({
      where: { userId: null, email: { equals: "anna@example.com", mode: "insensitive" } },
      data: { userId: "u1" },
    });
  });
});

describe("an underscore in the address is not a wildcard", () => {
  // Prisma compiles an insensitive `equals` to ILIKE, where `_` matches any
  // character: john_smith@ matched john.smith@ and took their registrations
  // (review of ed074639, Nov 10, 2026; the database half is in
  // tests/integration-db/email-equals-wildcard.db.test.ts).
  const scope = { userId: "u1", email: "john_smith@example.com", confirmed: true };
  const escaped = { equals: "john\\_smith@example.com", mode: "insensitive" };

  it("every rule that matches by address escapes it", async () => {
    expect(ownRegistrationWhere(scope)).toEqual({ OR: [{ userId: "u1" }, { userId: null, attendee: { email: escaped } }] });
    mockDb.registration.updateMany.mockResolvedValue({ count: 0 });
    await linkConfirmedRegistrations(scope);
    expect(mockDb.registration.updateMany.mock.calls[0][0].where).toEqual({ userId: null, attendee: { email: escaped } });
    mockDb.speaker.updateMany.mockResolvedValue({ count: 0 });
    await linkConfirmedSpeakers(scope);
    expect(mockDb.speaker.updateMany.mock.calls[0][0].where).toEqual({ userId: null, email: escaped });
    mockDb.registration.findFirst.mockResolvedValue(null);
    await hasUnclaimedRegistrations({ ...scope, confirmed: false });
    expect(mockDb.registration.findFirst.mock.calls[0][0].where.attendee).toEqual({ email: escaped });
  });
});
