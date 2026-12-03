/**
 * The counts of password resets and account sign-ups behind
 * `get_system_log_summary`'s `accounts: true` (Dec 3, 2026). Pinned here:
 *  - WHO: the platform operator signed in as a person. Anyone else gets null
 *    and NOTHING is read: the read is on the privileged lane, which no row
 *    policy guards;
 *  - WHAT is asked of the database: the two reset actions, the sign-up mark
 *    and the two account dates, each inside the window; the week's two counts
 *    over seven days to the window's end;
 *  - WHAT leaves: numbers and one fixed note. No id, name or address;
 *  - IT NEVER THROWS and never answers a false zero: a failed count, or a
 *    lane that row security binds, is `unavailable` with a short code, so the
 *    log summary beside it still stands (review of 99f05b898).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const { operator, seesEveryTenant, logger } = vi.hoisted(() => ({
  operator: {
    auditLog: { count: vi.fn() },
    accountProfile: { count: vi.fn() },
    user: { count: vi.fn() },
  },
  seesEveryTenant: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: {}, dbOperator: operator, operatorSeesEveryTenant: seesEveryTenant, tenantTransaction: vi.fn() }));
vi.mock("@/lib/logger", () => ({ apiLogger: logger, authLogger: logger, dbLogger: logger, eventLogger: logger }));

import { readAccountActivity, readAccountActivityAsOperator, type AccountActivity } from "@/lib/agent/operator-account-activity";

const OPERATOR = { role: "SUPER_ADMIN", fromApiKey: false, organizationId: "org-1" };
const WINDOW = { windowStart: new Date("2026-12-03T05:00:00.000Z"), windowEnd: new Date("2026-12-03T10:00:00.000Z") };
const WEEK_START = new Date("2026-11-26T10:00:00.000Z");

type AuditWhere = { action: string; createdAt: { gte: Date; lte: Date }; changes?: unknown };

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PLATFORM_ORG_ID;
  seesEveryTenant.mockResolvedValue(true);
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
    expect(seesEveryTenant).not.toHaveBeenCalled();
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
    const activity = (await readAccountActivity(OPERATOR, WINDOW)) as AccountActivity;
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
  // The mock client has nothing but `count`: a findMany or findFirst added to the
  // file would throw, and the answer here would be `unavailable`, not the counts.
  it("numbers and one fixed note: every value under the two blocks is a number, and no row was fetched", async () => {
    const activity = (await readAccountActivity(OPERATOR, WINDOW)) as AccountActivity;
    expect(Object.keys(activity).sort()).toEqual(["last7Days", "note", "window"]);
    for (const value of [...Object.values(activity.window), ...Object.values(activity.last7Days)]) {
      expect(typeof value).toBe("number");
    }
    expect(activity.note).toMatch(/^Counts from the database/);
    // A diagnosis the numbers cannot carry is not stated as one.
    expect(activity.note).toMatch(/MAY mean/);
  });
});

describe("it never throws and never answers a false zero", () => {
  it("a count that fails is `unavailable`, logged, and the cause stays out of the answer", async () => {
    operator.user.count.mockRejectedValue(new Error("connection refused to 10.0.0.5"));
    const answer = await readAccountActivity(OPERATOR, WINDOW);
    expect(answer).toEqual({ unavailable: true, reason: "read-failed" });
    expect(JSON.stringify(answer)).not.toContain("10.0.0.5");
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ msg: "account-activity:read-failed" }));
  });

  it("where row security binds the privileged lane, it says so and counts nothing: zero resets would be a lie", async () => {
    seesEveryTenant.mockResolvedValue(false);
    expect(await readAccountActivity(OPERATOR, WINDOW)).toEqual({ unavailable: true, reason: "lane-bound" });
    expect(seesEveryTenant).toHaveBeenCalledWith("AuditLog");
    expect(operator.auditLog.count).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ msg: "account-activity:lane-bound" }));
  });

  it("a failure of that question itself is `unavailable` too", async () => {
    seesEveryTenant.mockRejectedValue(new Error("boom"));
    expect(await readAccountActivity(OPERATOR, WINDOW)).toEqual({ unavailable: true, reason: "read-failed" });
  });
});

/**
 * The second entry has ONE wall, the lane: its caller must already have passed
 * the operator check. So who calls it is pinned here, and how.
 */
describe("the entry for a caller that already passed the operator wall (the Admin, Infra page)", () => {
  it("gives the same counts, and the same `unavailable` when they cannot be read", async () => {
    const activity = (await readAccountActivityAsOperator(WINDOW)) as AccountActivity;
    expect(activity.window.resetsRequested).toBe(3);
    expect(activity.last7Days).toEqual({ resetsRequested: 9, resetsCompleted: 7 });
    seesEveryTenant.mockResolvedValue(false);
    expect(await readAccountActivityAsOperator(WINDOW)).toEqual({ unavailable: true, reason: "lane-bound" });
  });

  /** Every .ts / .tsx file under these folders that names `needle`. */
  const filesNaming = (needle: string): string[] => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === "node_modules" || name.startsWith(".")) continue;
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && readFileSync(path, "utf8").includes(needle)) found.push(path);
      }
    };
    for (const root of ["src", "worker", "scripts"]) walk(root);
    return found.sort();
  };

  it("is called from one file, and there only for the platform view", () => {
    expect(filesNaming("readAccountActivityAsOperator")).toEqual(["src/lib/agent/operator-account-activity.ts", "src/lib/infra/aws-ops.ts"]);
    const source = readFileSync("src/lib/infra/aws-ops.ts", "utf8");
    // Once to import it, once to call it, inside the one fetcher.
    expect(source.match(/readAccountActivityAsOperator/g)).toHaveLength(2);
    // That fetcher is not exported (an exported one is how fetchDr reached a second
    // route), and it is called from exactly one place: the platform branch.
    expect(filesNaming("fetchAccountActivity")).toEqual(["src/lib/infra/aws-ops.ts"]);
    expect(source).toContain("\nasync function fetchAccountActivity(");
    expect(source.match(/fetchAccountActivity\(/g)).toHaveLength(2); // its definition and its one call
    expect(source).toContain("isOperator ? fetchAccountActivity() : notForTenants({ info: null })");
    // What `isOperator` means, and that the scope is never taken by default.
    expect(source).toContain('const isOperator = scope.kind === "platform";');
    expect(source).toContain("export async function getInfraSnapshot(force: boolean, scope: InfraScope): Promise<InfraSnapshot> {");
  });
});
