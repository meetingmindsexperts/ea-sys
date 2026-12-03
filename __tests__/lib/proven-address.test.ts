/**
 * A link sent to the account's address, completed with a new password, proves
 * the address (Dec 3, 2026; owner: "password reset should auto confirm email
 * address"). `confirmProvenAddress` is the one write, shared by the reset
 * route and the catch-up script.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

const { tx } = vi.hoisted(() => ({
  tx: {
    accountProfile: { updateMany: vi.fn() },
    user: { updateMany: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/db", () => ({ db: {}, tenantTransaction: vi.fn() }));
vi.mock("@/lib/logger", () => ({ apiLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/contact-sync", () => ({ syncToContact: vi.fn() }));
vi.mock("@/lib/tenant/resolver", () => ({ resolveRequestOrgId: vi.fn() }));
vi.mock("@/lib/tenant-lane", () => ({ runWithTenantLane: vi.fn() }));

import { confirmProvenAddress } from "@/lib/proven-address";

type Tx = Parameters<typeof confirmProvenAddress>[0];

beforeEach(() => {
  vi.clearAllMocks();
  tx.accountProfile.updateMany.mockResolvedValue({ count: 0 });
  tx.user.updateMany.mockResolvedValue({ count: 1 });
});

describe("confirmProvenAddress", () => {
  it("wipes an unconfirmed sign-up's typed details BEFORE it confirms", async () => {
    // The wipe matches only an unconfirmed account. Confirm first and it finds
    // nothing, and a stranger's marketing consent comes into force.
    tx.accountProfile.updateMany.mockResolvedValue({ count: 1 });
    expect(await confirmProvenAddress(tx as unknown as Tx, "u1", "anna@example.com")).toEqual({ confirmed: true, profileCleared: true });
    expect(tx.accountProfile.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1", signedUpAt: { not: null }, user: { emailConfirmedAt: null } } }),
    );
    expect(tx.accountProfile.updateMany.mock.invocationCallOrder[0]).toBeLessThan(tx.user.updateMany.mock.invocationCallOrder[0]);
  });

  it("confirms only an account still unconfirmed and still on the address the link went to", async () => {
    await confirmProvenAddress(tx as unknown as Tx, "u1", "anna_b@example.com");
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      // The underscore is escaped: an ILIKE wildcard otherwise (like-escape.ts).
      where: { id: "u1", emailConfirmedAt: null, email: { equals: "anna\\_b@example.com", mode: "insensitive" } },
      data: { emailConfirmedAt: expect.any(Date) },
    });
  });

  it("sets nothing but the confirmation: never emailVerified, never an organisation", async () => {
    await confirmProvenAddress(tx as unknown as Tx, "u1", "anna@example.com");
    expect(Object.keys(tx.user.updateMany.mock.calls[0][0].data)).toEqual(["emailConfirmedAt"]);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("an account already confirmed, or moved to another address, is left as it is", async () => {
    tx.user.updateMany.mockResolvedValue({ count: 0 });
    expect(await confirmProvenAddress(tx as unknown as Tx, "u1", "anna@example.com")).toEqual({ confirmed: false, profileCleared: false });
  });
});
