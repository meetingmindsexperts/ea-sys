/**
 * How many password resets and account sign-ups happened, for the platform
 * operator's log summary (`get_system_log_summary`, Dec 3, 2026).
 *
 * WHY. The stored log holds warnings and errors only, so it shows a reset that
 * went wrong and never one that worked. A silent failure (people ask for a
 * reset, the email never arrives or the link is dead, nothing is logged) is
 * invisible there. The database already records each step, so the answer is a
 * handful of counts: asked for, completed, signed up, confirmed.
 *
 * NUMBERS ONLY. Six counts for the window and two for the last seven days.
 * Never a name, an address, an id or any text from a row: the reader is an
 * assistant that holds write tools (the rule of operator-log-tool.ts).
 *
 * THE LANE. `dbOperator`, the privileged cross-organisation lane, and that is
 * a deliberate entry in the allow-list of scripts/check-tenant-als.sh. A
 * password reset writes its `AuditLog` row with the person's organisation, and
 * most of the people who reset (attendees, reviewers, authors) belong to none:
 * under row security no organisation's lane can read those rows, so a count
 * through one would be zero. The question is about the whole deployment, like
 * the log table itself.
 *
 * TWO WALLS, both here (platform-operator.ts): the caller must be the platform
 * operator signed in as a person, AND the read is on the privileged lane.
 * Anyone else gets null and nothing is read.
 *
 * IT NEVER THROWS, AND NEVER ANSWERS A FALSE ZERO (review of 99f05b898). The
 * counts are an addition to a health check whose caller reads a failed tool as
 * "the application may be down": a failed count must not fail the log summary
 * beside it, so the answer is then `unavailable` with a short reason. The same
 * answer is given where the "privileged" lane is in fact bound by row security
 * (a database with policies and no operator connection): every reset would
 * count as zero there, under a note that says "the whole deployment".
 */

import { dbOperator, operatorSeesEveryTenant } from "@/lib/db";
import { apiLogger } from "@/lib/logger";
import { canActAsPlatformOperator } from "@/lib/platform-operator";

/** The audit actions the two reset routes write (forgot-password and reset-password). */
const RESET_REQUESTED = "FORGOT_PASSWORD_REQUESTED";
const RESET_COMPLETED = "PASSWORD_RESET";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export interface AccountActivityCounts {
  /** Reset emails asked for, for an account that exists. */
  resetsRequested: number;
  /** New passwords set through a reset link. */
  resetsCompleted: number;
  /** Of those, the resets that also confirmed the account's email address (since Dec 3, 2026). */
  resetsThatConfirmedTheAddress: number;
  /** Accounts made at /signup. */
  accountSignUps: number;
  /**
   * Accounts whose address is confirmed, by the DATE it carries now: a confirmation link, an
   * invitation, or a reset. A date, not an event: a later confirmation of the same account moves it
   * to the later window, a staff change of the address clears it, and the one-off
   * scripts/confirm-proven-accounts.ts stamps many at once.
   */
  addressesConfirmed: number;
  /** Accounts created through any door: sign-up, registration, an abstract, an invitation. */
  accountsCreated: number;
}

export interface AccountActivity {
  note: string;
  /** The same window as the log summary. */
  window: AccountActivityCounts;
  /** Seven days to the end of the window: asked for against completed shows a silent failure a short window cannot. */
  last7Days: Pick<AccountActivityCounts, "resetsRequested" | "resetsCompleted">;
}

/** The counts could not be given. A short code, never the cause in words. */
export interface AccountActivityUnavailable {
  unavailable: true;
  /** `read-failed`: a count failed. `lane-bound`: this database hides other organisations' rows from the read. */
  reason: "read-failed" | "lane-bound";
}

export interface AccountActivityCaller {
  role: string | null;
  fromApiKey: boolean;
  organizationId: string;
}

const NOTE =
  "Counts from the database, for the whole deployment. Numbers only. A reset asked for and never completed is usually a person who did not follow the link; " +
  "several asked for and none completed over seven days MAY mean the email or the link is failing: anyone can ask for a reset of an address they know, so read it beside the log's own failures.";

const count = (action: string, since: Date, until: Date, extra: Record<string, unknown> = {}) =>
  dbOperator.auditLog.count({ where: { action, createdAt: { gte: since, lte: until }, ...extra } });

/**
 * The counts; `unavailable` when they could not be read; or null (and nothing
 * read) for anyone who is not the platform operator signed in as a person.
 * Never throws.
 */
export async function readAccountActivity(
  caller: AccountActivityCaller,
  window: { windowStart: Date; windowEnd: Date },
): Promise<AccountActivity | AccountActivityUnavailable | null> {
  if (caller.fromApiKey || !canActAsPlatformOperator({ role: caller.role, organizationId: caller.organizationId })) return null;
  return readAccountActivityAsOperator(window);
}

/**
 * The same counts for a caller that holds no role to show: the infra snapshot
 * built for the PLATFORM scope (`isOperator` in aws-ops.ts). That scope has two
 * makers, and only two: the Admin, Infra route, which sets it only after
 * `canActAsPlatformOperator` (src/app/api/admin/infra/route.ts), and the
 * worker's daily digest, a system caller that reads other sections of the
 * snapshot and never this one. This half has ONE wall, the lane: never call it
 * from anywhere that serves a tenant. Never throws.
 */
export async function readAccountActivityAsOperator(window: {
  windowStart: Date;
  windowEnd: Date;
}): Promise<AccountActivity | AccountActivityUnavailable> {
  try {
    if (!(await operatorSeesEveryTenant("AuditLog"))) {
      // Named for the read, not for one of its two doors (the MCP tool and the Infra page).
      apiLogger.error({ msg: "account-activity:lane-bound" });
      return { unavailable: true, reason: "lane-bound" };
    }
    return await countAccountActivity(window);
  } catch (err) {
    apiLogger.error({ err, msg: "account-activity:read-failed" });
    return { unavailable: true, reason: "read-failed" };
  }
}

async function countAccountActivity(window: { windowStart: Date; windowEnd: Date }): Promise<AccountActivity> {
  const { windowStart, windowEnd } = window;
  const weekStart = new Date(windowEnd.getTime() - SEVEN_DAYS_MS);
  const inWindow = { gte: windowStart, lte: windowEnd };
  const [resetsRequested, resetsCompleted, resetsThatConfirmedTheAddress, accountSignUps, addressesConfirmed, accountsCreated, weekRequested, weekCompleted] =
    await Promise.all([
      count(RESET_REQUESTED, windowStart, windowEnd),
      count(RESET_COMPLETED, windowStart, windowEnd),
      count(RESET_COMPLETED, windowStart, windowEnd, { changes: { path: ["addressConfirmed"], equals: true } }),
      dbOperator.accountProfile.count({ where: { signedUpAt: inWindow } }),
      dbOperator.user.count({ where: { emailConfirmedAt: inWindow } }),
      dbOperator.user.count({ where: { createdAt: inWindow } }),
      count(RESET_REQUESTED, weekStart, windowEnd),
      count(RESET_COMPLETED, weekStart, windowEnd),
    ]);
  return {
    note: NOTE,
    window: { resetsRequested, resetsCompleted, resetsThatConfirmedTheAddress, accountSignUps, addressesConfirmed, accountsCreated },
    last7Days: { resetsRequested: weekRequested, resetsCompleted: weekCompleted },
  };
}
