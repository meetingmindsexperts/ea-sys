/**
 * A password reset signs the account out everywhere, and "everywhere"
 * includes claude.ai (G6, docs/CUSTOM_ROLES_PLAN.md §2.4). The OAuth rows are
 * revoked INSIDE the reset transaction, so a reset that rolls back leaves the
 * connection as it was and a reset that commits cannot leave it connected.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDb, mockTx, mockLink, mockLinkSpeakers, mockLogger } = vi.hoisted(() => {
  const mockTx = {
    user: { update: vi.fn(), updateMany: vi.fn() },
    verificationToken: { delete: vi.fn() },
    auditLog: { create: vi.fn() },
    mcpOAuthAccessToken: { updateMany: vi.fn() },
    accountProfile: { updateMany: vi.fn(async () => ({ count: 0 })) },
  };
  return {
    mockTx,
    mockLink: vi.fn(),
    mockLinkSpeakers: vi.fn(),
    mockLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    mockDb: {
      verificationToken: { findFirst: vi.fn(), delete: vi.fn() },
      mcpOAuthAccessToken: { updateMany: vi.fn() },
      $transaction: vi.fn(async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)),
    },
  };
});

vi.mock("@/lib/db", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({ apiLogger: mockLogger }));
vi.mock("@/lib/registrant-access", () => ({ linkConfirmedRegistrations: mockLink, linkConfirmedSpeakers: mockLinkSpeakers }));
vi.mock("@/lib/tenant/resolver", () => ({ resolveRequestOrgId: async () => "org-1" }));
vi.mock("@/lib/tenant-lane", () => ({ runWithTenantLane: (_o: unknown, _c: unknown, fn: () => unknown) => fn() }));
vi.mock("@/lib/security", () => ({
  checkRateLimit: () => ({ allowed: true, remaining: 9, retryAfterSeconds: 0 }),
  getClientIp: () => "1.2.3.4",
  hashVerificationToken: (t: string) => `h:${t}`,
}));
vi.mock("@/lib/tenant/user-lookup", () => ({
  scopeFromRequestHost: async () => ({ kind: "master" }),
  findUserByEmail: async () => ({ id: "u-1", organizationId: "org-1" }),
}));
vi.mock("bcryptjs", () => ({ default: { hash: async () => "hashed" } }));

import { POST } from "@/app/api/auth/reset-password/route";
import { sessionsJustRevoked } from "@/lib/session-revocation";

const req = () =>
  new Request("http://localhost/api/auth/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: "t", email: "a@b.com", password: "secret12", confirmPassword: "secret12" }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  mockDb.verificationToken.findFirst.mockResolvedValue({ expires: new Date(Date.now() + 60_000) });
  mockTx.user.update.mockResolvedValue({});
  mockTx.verificationToken.delete.mockResolvedValue({});
  mockTx.auditLog.create.mockResolvedValue({});
  mockTx.mcpOAuthAccessToken.updateMany.mockResolvedValue({ count: 1 });
  mockTx.accountProfile.updateMany.mockResolvedValue({ count: 0 });
  mockTx.user.updateMany.mockResolvedValue({ count: 1 });
  mockLink.mockResolvedValue(2);
  mockLinkSpeakers.mockResolvedValue(1);
});

describe("reset-password and claude.ai connections", () => {
  it("revokes the user's OAuth grants inside the reset transaction", async () => {
    expect((await POST(req())).status).toBe(200);
    expect(mockTx.mcpOAuthAccessToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "u-1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(mockDb.mcpOAuthAccessToken.updateMany).not.toHaveBeenCalled();
  });

  it("revokes nothing when the reset link is invalid", async () => {
    mockDb.verificationToken.findFirst.mockResolvedValue(null);
    expect((await POST(req())).status).toBe(400);
    expect(mockTx.mcpOAuthAccessToken.updateMany).not.toHaveBeenCalled();
  });
});

describe("reset-password and an unconfirmed /signup account", () => {
  it("clears what the account's maker typed (details, consent), inside the reset transaction", async () => {
    expect((await POST(req())).status).toBe(200);
    expect(mockTx.accountProfile.updateMany).toHaveBeenCalledWith({
      where: { userId: expect.any(String), signedUpAt: { not: null }, user: { emailConfirmedAt: null } },
      data: expect.objectContaining({ organization: null, phone: null, marketingConsentAt: null, marketingConsentIp: null }),
    });
  });
});

/**
 * Dec 3, 2026 (owner: "password reset should auto confirm email address"). A
 * reset link goes only to the account's own address and does nothing until a
 * password is typed, so completing one proves the address exactly as
 * accepting an invitation does.
 */
describe("reset-password confirms the address", () => {
  const proven = { userId: "u-1", email: "a@b.com", confirmed: true };

  it("confirms inside the transaction, after the sign-up details are wiped, and records it", async () => {
    expect((await POST(req())).status).toBe(200);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith({
      where: { id: "u-1", emailConfirmedAt: null, email: { equals: "a@b.com", mode: "insensitive" } },
      data: { emailConfirmedAt: expect.any(Date) },
    });
    // The wipe matches only an unconfirmed account, so it must run first.
    expect(mockTx.accountProfile.updateMany.mock.invocationCallOrder[0]).toBeLessThan(mockTx.user.updateMany.mock.invocationCallOrder[0]);
    expect(mockTx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "PASSWORD_RESET", changes: { email: "a@b.com", ip: "1.2.3.4", addressConfirmed: true } }),
    });
  });

  it("the password write sets no confirmation, no emailVerified and no organisation", async () => {
    await POST(req());
    expect(Object.keys(mockTx.user.update.mock.calls[0][0].data).sort()).toEqual(["passwordHash", "tokenVersion"]);
    expect(mockTx.user.update.mock.calls[0][0].data.tokenVersion).toEqual({ increment: 1 });
  });

  it("attaches the registrations and speaker records made on the address, once the transaction is done", async () => {
    await POST(req());
    // The host's organisation, named on top of the lane: on the platform the same
    // address can be another organisation's account, and its records are not this one's.
    expect(mockLink).toHaveBeenCalledWith(proven, "org-1");
    expect(mockLinkSpeakers).toHaveBeenCalledWith(proven, "org-1");
    expect(mockDb.$transaction.mock.invocationCallOrder[0]).toBeLessThan(mockLink.mock.invocationCallOrder[0]);
    expect(mockLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "auth/reset-password:done", addressConfirmed: true, linkedRegistrations: 2, claimedSpeakers: 1 }),
    );
  });

  it("marks the account's older sessions for sign-out on their next request", async () => {
    await POST(req());
    expect(sessionsJustRevoked("u-1")).toBe(true);
  });

  it("an account confirmed before, or moved to another address meanwhile, has nothing attached", async () => {
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });
    expect((await POST(req())).status).toBe(200);
    expect(mockLink).not.toHaveBeenCalled();
    expect(mockLinkSpeakers).not.toHaveBeenCalled();
    expect(mockTx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ changes: expect.objectContaining({ addressConfirmed: false }) }),
    });
  });

  it("a failure while attaching is logged and the reset still succeeds", async () => {
    mockLink.mockRejectedValue(new Error("db blip"));
    expect((await POST(req())).status).toBe(200);
    expect(mockLogger.error).toHaveBeenCalledWith(expect.objectContaining({ msg: "reset-password:link-confirmed-failed", userId: "u-1" }));
  });

  it("an invalid link confirms nothing", async () => {
    mockDb.verificationToken.findFirst.mockResolvedValue(null);
    expect((await POST(req())).status).toBe(400);
    expect(mockTx.user.updateMany).not.toHaveBeenCalled();
    expect(mockLink).not.toHaveBeenCalled();
  });
});
