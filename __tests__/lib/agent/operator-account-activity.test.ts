/**
 * The counts of password resets and account sign-ups behind
 * `get_system_log_summary`'s `accounts: true` (Dec 3, 2026). Pinned here:
 *  - WHO: the platform operator signed in as a person. Anyone else gets null
 *    and NOTHING is read: the read is on the privileged lane, which no row
 *    policy guards;
 *  - WHAT is asked of the database: the two reset actions, the sign-up mark
 *    and the two account dates, each inside the window; the week's two counts
 *    over seven days to the window's end;
 *  - WHAT leaves: numbers and one fixed note. No id, name or address.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { operator } = vi.hoisted(() => ({
  operator: {
    auditLog: { count: vi.fn() },
    accountProfile: { count: vi.fn() },
    user: { count: vi.fn() },
  },
}));
vi.mock("@/lib/db", () => ({ db: {}, dbOperator: operator, tenantTransaction: vi.fn() }));
vi.mock("@/lib/logger", () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  return { apiLogger: logger, authLogger: logger, dbLogger: logger, eventLogger: logger };
});

import { readAccountActivity } from "@/lib/agent/operator-account-activity";

const OPERATOR = { role: "SUPER_ADMIN", fromApiKey: false, organizationId: "org-1" };
const WINDOW = { windowStart: new Date("2026-12-03T05:00:00.000Z"), windowEnd: new Date("2026-12-03T10:00:00.000Z") };
const WEEK_START = new Date("2026-11-26T10:00:00.000Z");

type AuditWhere = { action: string; createdAt: { gte: Date; lte: Date }; changes?: unknown };

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PLATFORM_ORG_ID;
  // Each count answers from what it was asked, so a swapped argument shows.
  operator.auditLog.count.mockImplementation(async ({ where }: { where: AuditWhere }) => {
    const week = where.createdAt.gte.getTime() === WEEK_START.getTime();
    if (where.action === "FORGOT_PASSWORD_REQUESTED") return week ? 9 : 3;
    if (where.changes) return 1;
    return week ? 7 : 2;
  });
  operator.accountProfile.count.mockResolvedValue(4);
  operator.user.count.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => ("emailConfirmedAt" in where ? 5 : 6));
});
afterEach(() => {
  delete process.env.PLATFORM_ORG_ID;
});

describe("who may read the counts", () => {
  it.each([
    ["an API key, whatever its role", { ...OPERATOR, fromApiKey: true }],
    ["an admin", { ...OPERATOR, role: "ADMIN" }],
    ["a caller with no role", { ...OPERATOR, role: null }],
  ])("%s gets null and nothing is read", async (_who, caller) => {
    expect(await readAccountActivity(caller, WINDOW)).toBeNull();
    expect(operator.auditLog.count).not.toHaveBeenCalled();
    expect(operator.accountProfile.count).not.toHaveBeenCalled();
    expect(operator.user.count).not.toHaveBeenCalled();
  });

  it("on the platform, a tenant's SUPER_ADMIN is refused and the operator organisation's is not", async () => {
    process.env.PLATFORM_ORG_ID = "org-operator";
    expect(await readAccountActivity(OPERATOR, WINDOW)).toBeNull();
    expect(operator.auditLog.count).not.toHaveBeenCalled();
    expect(await readAccountActivity({ ...OPERATOR, organizationId: "org-operator" }, WINDOW)).not.toBeNull();
  });
});

describe("what it counts", () => {
  it("six counts for the window and two for the seven days to its end", async () => {
    const activity = await readAccountActivity(OPERATOR, WINDOW);
    expect(activity?.window).toEqual({
      resetsRequested: 3,
      resetsCompleted: 2,
      resetsThatConfirmedTheAddress: 1,
      accountSignUps: 4,
      addressesConfirmed: 5,
      accountsCreated: 6,
    });
    expect(activity?.last7Days).toEqual({ resetsRequested: 9, resetsCompleted: 7 });
  });

  it("asks for the two reset actions inside the window, and the confirmed ones by the audit row's own flag", async () => {
    await readAccountActivity(OPERATOR, WINDOW);
    const wheres = operator.auditLog.count.mock.calls.map(([arg]) => (arg as { where: AuditWhere }).where);
    const inWindow = { gte: WINDOW.windowStart, lte: WINDOW.windowEnd };
    expect(wheres).toContainEqual({ action: "FORGOT_PASSWORD_REQUESTED", createdAt: inWindow });
    expect(wheres).toContainEqual({ action: "PASSWORD_RESET", createdAt: inWindow });
    expect(wheres).toContainEqual({ action: "PASSWORD_RESET", createdAt: inWindow, changes: { path: ["addressConfirmed"], equals: true } });
    const week = { gte: WEEK_START, lte: WINDOW.windowEnd };
    expect(wheres).toContainEqual({ action: "FORGOT_PASSWORD_REQUESTED", createdAt: week });
    expect(wheres).toContainEqual({ action: "PASSWORD_RESET", createdAt: week });
    expect(wheres).toHaveLength(5);
  });

  it("sign-ups by the sign-up mark, confirmations and new accounts by their own dates", async () => {
    await readAccountActivity(OPERATOR, WINDOW);
    const inWindow = { gte: WINDOW.windowStart, lte: WINDOW.windowEnd };
    expect(operator.accountProfile.count).toHaveBeenCalledWith({ where: { signedUpAt: inWindow } });
    expect(operator.user.count).toHaveBeenCalledWith({ where: { emailConfirmedAt: inWindow } });
    expect(operator.user.count).toHaveBeenCalledWith({ where: { createdAt: inWindow } });
  });
});

describe("what leaves", () => {
  it("numbers and one fixed note: every value under the two blocks is a number", async () => {
    const activity = await readAccountActivity(OPERATOR, WINDOW);
    expect(Object.keys(activity ?? {}).sort()).toEqual(["last7Days", "note", "window"]);
    for (const value of [...Object.values(activity!.window), ...Object.values(activity!.last7Days)]) {
      expect(typeof value).toBe("number");
    }
    expect(activity?.note).toMatch(/^Counts from the database/);
  });

  it("only ever counts: no row is fetched, so no row can leave", async () => {
    await readAccountActivity(OPERATOR, WINDOW);
    // The mock has nothing but `count`: a findMany or findFirst would have thrown above.
    expect(Object.keys(operator.auditLog)).toEqual(["count"]);
    expect(Object.keys(operator.user)).toEqual(["count"]);
    expect(Object.keys(operator.accountProfile)).toEqual(["count"]);
  });
});
