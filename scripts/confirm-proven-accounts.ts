/**
 * One-off catch-up: accounts that proved their address BEFORE proving it was
 * recorded (Dec 3, 2026; docs/ACCOUNT_CONFIRMATION_PLAN.md).
 *
 * `User.emailConfirmedAt` is set when a link sent to the address is completed
 * with a new password: an accepted invitation (since Nov 5, 2026) and a
 * password reset (since Dec 3, 2026). People who did either before those dates
 * gave the same proof and were never marked: 46 on production, 24 of them
 * with a registration on their address that their account could not show.
 *
 * An account is caught up when its LATEST password reset or invitation
 * acceptance (the audit log) was on the address the account still has. A
 * staff email change since then leaves the new address unproven, so that
 * account is skipped. Nothing is asked of sessions: whoever holds the password
 * today is the person who completed that link.
 *
 * Each account goes through `confirmProvenAddress`, the function the reset
 * route calls (an unconfirmed /signup account's typed details are wiped
 * before it is confirmed), then has the registrations and speaker records on
 * its address attached, and gets one audit row.
 *
 * TENANCY. An account that carries an organisation (every account on the
 * platform, staff on master) has only that organisation's records attached;
 * an account without one (attendees on master, where an address is one
 * account) has every organisation's. Written for a database WITHOUT row
 * security, which is production today: with it switched on, the audit read
 * below finds nothing outside a lane and the script confirms nobody.
 *
 * Safe to re-run: a confirmed account is no longer a candidate.
 * The output is counts and account ids only: never a name or an address.
 *
 *   docker exec ea-sys-worker npx tsx scripts/confirm-proven-accounts.ts          # dry run
 *   docker exec ea-sys-worker npx tsx scripts/confirm-proven-accounts.ts --write  # apply
 */
import { db } from "../src/lib/db";
import { runWithTenant } from "../src/lib/tenant-context";
import { confirmProvenAddress } from "../src/lib/proven-address";
import { linkConfirmedRegistrations, linkConfirmedSpeakers } from "../src/lib/registrant-access";

const PROOF_ACTIONS = ["PASSWORD_RESET", "ACCEPT_INVITATION"];

export interface UnconfirmedAccount {
  id: string;
  email: string;
  organizationId: string | null;
}

export interface ProofRow {
  /** The account the audit row is about. */
  entityId: string;
  /** `changes.email`: the address the link was sent to. */
  email: unknown;
}

/**
 * Which accounts to confirm. `proofs` must be newest first: only an account's
 * latest proof counts, and only when it was on the address the account has now.
 */
export function planConfirmations(accounts: readonly UnconfirmedAccount[], proofs: readonly ProofRow[]): { confirm: UnconfirmedAccount[]; addressChanged: string[] } {
  const latest = new Map<string, unknown>();
  for (const proof of proofs) {
    if (!latest.has(proof.entityId)) latest.set(proof.entityId, proof.email);
  }
  const plan = { confirm: [] as UnconfirmedAccount[], addressChanged: [] as string[] };
  for (const account of accounts) {
    if (!latest.has(account.id)) continue;
    const provenOn = latest.get(account.id);
    const same = typeof provenOn === "string" && provenOn.trim().toLowerCase() === account.email.trim().toLowerCase();
    if (same) plan.confirm.push(account);
    else plan.addressChanged.push(account.id);
  }
  return plan;
}

async function main() {
  const write = process.argv.includes("--write");
  const accounts = await db.user.findMany({ where: { emailConfirmedAt: null }, select: { id: true, email: true, organizationId: true } });
  const proofs = await db.auditLog.findMany({
    where: { action: { in: PROOF_ACTIONS }, entityType: "User", entityId: { in: accounts.map((a) => a.id) } },
    orderBy: { createdAt: "desc" },
    select: { entityId: true, changes: true },
  });
  const plan = planConfirmations(
    accounts,
    proofs.map((p) => ({ entityId: p.entityId, email: (p.changes as { email?: unknown } | null)?.email })),
  );
  console.log(`unconfirmed accounts:                         ${accounts.length}`);
  console.log(`  proved their address by reset or invitation: ${plan.confirm.length}`);
  console.log(`  address changed since, skipped:              ${plan.addressChanged.length}${plan.addressChanged.length ? ` (${plan.addressChanged.join(", ")})` : ""}`);
  if (!write) {
    console.log("Dry run: nothing was written. Re-run with --write to apply.");
    return;
  }

  const organizations = await db.organization.findMany({ select: { id: true } });
  const counts = { confirmed: 0, skipped: [] as string[], registrations: 0, speakers: 0 };
  for (const account of plan.confirm) {
    const email = account.email.trim().toLowerCase();
    const proven = await db.$transaction(async (tx) => {
      const result = await confirmProvenAddress(tx, account.id, email);
      if (!result.confirmed) return result;
      await tx.auditLog.create({
        data: {
          userId: null,
          organizationId: account.organizationId,
          action: "EMAIL_CONFIRMED",
          entityType: "User",
          entityId: account.id,
          changes: { source: "script", script: "confirm-proven-accounts", reason: "an earlier password reset or invitation proved the address" },
        },
      });
      return result;
    });
    // Confirmed or changed between the read and this write: leave it.
    if (!proven.confirmed) {
      counts.skipped.push(account.id);
      continue;
    }
    counts.confirmed += 1;
    const scope = { userId: account.id, email, confirmed: true };
    // The account's own organisation when it has one; otherwise each in turn.
    const tenants = account.organizationId ? [account.organizationId] : organizations.map((o) => o.id);
    for (const id of tenants) {
      const [registrations, speakers] = await runWithTenant(id, () =>
        Promise.all([linkConfirmedRegistrations(scope, id), linkConfirmedSpeakers(scope, id)]),
      );
      counts.registrations += registrations;
      counts.speakers += speakers;
    }
  }
  console.log(`confirmed:                                    ${counts.confirmed}`);
  console.log(`  registrations attached:                      ${counts.registrations}`);
  console.log(`  speaker records attached:                    ${counts.speakers}`);
  if (counts.skipped.length) console.log(`  no longer candidates, left alone:            ${counts.skipped.join(", ")}`);
  console.log("Done.");
}

if (process.argv[1]?.endsWith("confirm-proven-accounts.ts")) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
