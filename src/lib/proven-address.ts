/**
 * What happens when a link sent to an account's address is completed with a
 * new password: an accepted invitation, and since Dec 3, 2026 a password reset
 * (owner: "password reset should auto confirm email address").
 *
 * Both prove the same thing as the confirmation link: the person holding the
 * password now is the person who reads that mailbox. So the address is
 * confirmed (`User.emailConfirmedAt`) and what was made on it earlier is
 * attached. A reset link goes only to the account's own address, lasts an
 * hour and does nothing until a password is typed, so a mail scanner opening
 * it confirms nothing.
 *
 * What it never does: set `emailVerified` or attach an organisation. Those
 * stay with the confirmation link (`verify-email`), which is the only door
 * that makes an internal-domain address a member of the organisation.
 *
 * TENANCY. Everything here is by account id or inside the host's tenant: on
 * the platform one address can be two accounts in two organisations, and the
 * link's own domain says which one this is. The confirmation is written by id;
 * the records attached are the host organisation's, named explicitly on top of
 * the tenant lane. The link's token is keyed on the address alone, so a link
 * asked for on one organisation's site and completed on another's confirms
 * that other account: the same mailbox proved the same address.
 *
 * Every door that calls this also bumps `tokenVersion` and calls
 * `markSessionsRevoked`, so a session from before the link was completed is
 * signed out on its next request and never sees what is attached here.
 */
import type { Prisma } from "@prisma/client";
import { apiLogger } from "@/lib/logger";
import { equalsIgnoringCase } from "@/lib/like-escape";
import { clearUnconfirmedSignupProfile } from "@/lib/registrant-details";
import { linkConfirmedRegistrations, linkConfirmedSpeakers } from "@/lib/registrant-access";
import { resolveRequestOrgId } from "@/lib/tenant/resolver";
import { runWithTenantLane } from "@/lib/tenant-lane";

/**
 * Mark the address proven, inside the caller's transaction.
 *
 * THE ORDER IS THE RULE. An account made at /signup carries details and a
 * marketing consent typed by whoever signed up, who may not own the address.
 * `clearUnconfirmedSignupProfile` wipes them only while the account is
 * unconfirmed, so it runs FIRST: confirm first and the wipe finds nothing to
 * do, and a stranger's consent comes into force under the owner's name.
 *
 * The write is guarded: only an account that is still unconfirmed (so the
 * first confirmation's date is kept) and still on the address the link was
 * sent to (a staff email change in between leaves the new address unproven).
 */
export async function confirmProvenAddress(
  tx: Prisma.TransactionClient,
  userId: string,
  email: string,
): Promise<{ confirmed: boolean; profileCleared: boolean }> {
  const cleared = await clearUnconfirmedSignupProfile(tx, userId);
  const { count } = await tx.user.updateMany({
    where: { id: userId, emailConfirmedAt: null, email: equalsIgnoringCase(email) },
    data: { emailConfirmedAt: new Date() },
  });
  return { confirmed: count === 1, profileCleared: cleared > 0 };
}

/**
 * Attach what was made on the proven address before the account could claim
 * it: the unlinked registrations and the speaker records the organisers
 * added. Inside the host's tenant lane, as every registrant read is. Call it
 * only after the confirmation has committed. Best-effort: the password is
 * already set, so a failure here is logged and never fails the request.
 *
 * `door` names the caller in the lane and the logs ("accept-invitation",
 * "reset-password").
 */
export async function claimRecordsOnProvenAddress(
  req: Request,
  args: { userId: string; email: string; door: string },
): Promise<{ registrations: number; speakers: number }> {
  const proven = { userId: args.userId, email: args.email, confirmed: true };
  const hostOrgId = await resolveRequestOrgId(req).catch((err) => {
    apiLogger.error({ err, msg: `${args.door}:host-org-resolve-failed`, userId: args.userId });
    return null;
  });
  const [registrations, speakers] = await runWithTenantLane(
    hostOrgId,
    { route: `auth/${args.door}`, userId: args.userId },
    () => Promise.all([linkConfirmedRegistrations(proven, hostOrgId), linkConfirmedSpeakers(proven, hostOrgId)]),
  ).catch((err) => {
    apiLogger.error({ err, msg: `${args.door}:link-confirmed-failed`, userId: args.userId });
    return [0, 0];
  });
  return { registrations, speakers };
}
