/**
 * One-off backfill: payee profiles from the reimbursement claims submitted
 * before profiles existed (Dec 1, 2026; docs/SPEAKER_REIMBURSEMENT.md §9).
 *
 * A profile is normally written when a claim is submitted. The people who
 * claimed BEFORE that code shipped have none, so their next claim would ask
 * for everything again. This gives each of them a profile from their LATEST
 * submitted claim, through the same service function a submit calls
 * (`savePayeeProfileFromClaim`), passport copy included.
 *
 * It never overwrites: an address that already has a profile is skipped, so a
 * re-run adds only what is missing, and a profile a newer claim or the person
 * wrote is left alone. A claim missing any of the details is skipped too.
 *
 * The output is counts and claim ids only: never a name, an address or a number.
 *
 * Run once after the deploy that ships migration 20261201100000_add_payee_profile:
 *
 *   docker exec ea-sys-worker npx tsx scripts/backfill-payee-profiles.ts          # dry run
 *   docker exec ea-sys-worker npx tsx scripts/backfill-payee-profiles.ts --write  # apply
 */
import type { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { runWithTenant } from "../src/lib/tenant-context";
import { payeeEmailKey, payeeProfileExists, savePayeeProfileFromClaim } from "../src/services/payee-profile-service";
import { readSavedBankDetails } from "../src/lib/reimbursement/saved-details";
import { jsonOrNull, textOrNull } from "../src/lib/reimbursement/secret-fields";

export interface BackfillClaim {
  id: string;
  email: string | null;
  fullName: string | null;
  nationality: string | null;
  passportNumber: string | null;
  country: string | null;
  bankDetails: unknown;
  documents: { url: string; filename: string; mimeType: string; size: number }[];
}

export interface BackfillPlan {
  /** The latest complete claim per address. */
  use: BackfillClaim[];
  /** Claims passed over because a newer claim on the same address is used. */
  older: number;
  /** Claims with a detail missing: nothing to keep. */
  incomplete: string[];
}

/** Which claims to make profiles from. `claims` must be newest first. */
export function planBackfill(claims: readonly BackfillClaim[]): BackfillPlan {
  const plan: BackfillPlan = { use: [], older: 0, incomplete: [] };
  const seen = new Set<string>();
  for (const claim of claims) {
    const complete =
      claim.email?.trim() &&
      claim.fullName?.trim() &&
      claim.nationality?.trim() &&
      claim.passportNumber?.trim() &&
      readSavedBankDetails(claim.bankDetails);
    if (!complete) {
      plan.incomplete.push(claim.id);
      continue;
    }
    const key = payeeEmailKey(claim.email as string);
    if (seen.has(key)) {
      plan.older += 1;
      continue;
    }
    seen.add(key);
    plan.use.push(claim);
  }
  return plan;
}

async function backfillOrganization(organizationId: string, write: boolean) {
  const claims = await db.speakerReimbursement.findMany({
    where: { organizationId, status: "SUBMITTED" },
    orderBy: { submittedAt: "desc" },
    select: {
      id: true,
      // The address the link went to. Never the claim's own snapshot: before
      // Sep 2, 2026 the speaker could retype that one.
      speaker: { select: { email: true } },
      fullName: true,
      nationality: true,
      passportNumber: true,
      country: true,
      bankDetails: true,
      documents: {
        where: { kind: "PASSPORT" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { url: true, filename: true, mimeType: true, size: true },
      },
    },
  });
  // The claim's two encrypted columns, opened. One that cannot be read is
  // null, so that claim counts as incomplete and is skipped.
  const plan = planBackfill(
    claims.map(({ speaker, ...claim }) => ({
      ...claim,
      email: speaker.email,
      passportNumber: textOrNull(claim.passportNumber, "claim.passportNumber"),
      bankDetails: jsonOrNull(claim.bankDetails, "claim.bankDetails"),
    })),
  );
  const counts = { created: 0, withPassport: 0, existing: 0, failed: [] as string[] };
  for (const claim of plan.use) {
    const email = claim.email as string;
    if (await payeeProfileExists(organizationId, email)) {
      counts.existing += 1;
      continue;
    }
    if (!write) {
      counts.created += 1;
      if (claim.documents[0]) counts.withPassport += 1;
      continue;
    }
    const result = await savePayeeProfileFromClaim({
      organizationId,
      email,
      reimbursementId: claim.id,
      fullName: (claim.fullName as string).trim(),
      nationality: (claim.nationality as string).trim(),
      passportNumber: (claim.passportNumber as string).trim(),
      country: claim.country?.trim() ?? "",
      bankDetails: claim.bankDetails as Prisma.InputJsonValue,
      newPassport: claim.documents[0] ?? null,
      // Only ever reached for an address with no profile: nothing to protect.
      resubmission: false,
    });
    if (!result.ok) {
      counts.failed.push(claim.id);
      continue;
    }
    counts.created += 1;
    if (result.passportSaved) counts.withPassport += 1;
  }
  return { submitted: claims.length, plan, counts };
}

async function main() {
  const write = process.argv.includes("--write");
  const organizations = await db.organization.findMany({ select: { id: true } });
  for (const { id } of organizations) {
    const { submitted, plan, counts } = await runWithTenant(id, () => backfillOrganization(id, write));
    if (submitted === 0) continue;
    console.log(`organisation ${id}`);
    console.log(`  submitted claims:               ${submitted}`);
    console.log(`  older claims of the same person: ${plan.older}`);
    console.log(`  incomplete, skipped:            ${plan.incomplete.length}${plan.incomplete.length ? ` (${plan.incomplete.join(", ")})` : ""}`);
    console.log(`  already have a profile:         ${counts.existing}`);
    console.log(`  profiles ${write ? "created" : "to create"}:             ${counts.created}`);
    console.log(`  ${write ? "with a passport copy" : "whose claim has a passport"}:      ${counts.withPassport}`);
    if (counts.failed.length) console.log(`  FAILED (see the log):           ${counts.failed.join(", ")}`);
  }
  console.log(write ? "Done." : "Dry run: nothing was written. Re-run with --write to apply.");
}

if (process.argv[1]?.endsWith("backfill-payee-profiles.ts")) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
