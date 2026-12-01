/**
 * One-off conversion: encrypt the passport numbers and bank details already
 * stored on reimbursement claims and payee profiles (Dec 1, 2026;
 * docs/SPEAKER_REIMBURSEMENT.md §10).
 *
 * New values are encrypted as they are written once `PII_ENCRYPTION_WRITE=true`.
 * This converts the rows written before that. It needs `PII_ENCRYPTION_KEY`.
 *
 *   - Idempotent: a value already encrypted is left alone, so a re-run converts
 *     only what is still plain.
 *   - Every value is decrypted again and compared BEFORE its row is written;
 *     a mismatch stops the run with nothing written for that row.
 *   - A row somebody changed while this was running is skipped (the update is
 *     conditional on the row being as it was read) and picked up by a re-run.
 *   - `updatedAt` is kept as it was: on a profile it is the version a claim
 *     form echoes back, and a conversion is not a change of details.
 *   - `--undo` writes the plain values back, for a rollback. It needs the key.
 *
 * The output is counts and row ids only: never a value.
 *
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts           # dry run
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --write   # encrypt
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --undo    # dry run of the way back
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --undo --write
 */
import type { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { runWithTenant } from "../src/lib/tenant-context";
import { isSealed, openJson, openText, sealNow, sealingEnabled } from "../src/lib/reimbursement/secret-fields";

export interface SecretRow {
  id: string;
  passportNumber: string | null;
  bankDetails: unknown;
  updatedAt: Date;
}

export type RowPlan =
  /** Nothing to do: both values are already in the wanted form, or absent. */
  | { action: "leave" }
  /** A stored value could not be decrypted with the key on this machine. */
  | { action: "unreadable" }
  | { action: "write"; passportNumber: string | null; bankDetails: Prisma.InputJsonValue | null };

/** The stored form `value` should have, or `unchanged` when it already has it. */
function convertText(value: string | null, undo: boolean): { ok: true; unchanged: boolean; value: string | null } | { ok: false } {
  if (value == null || isSealed(value) === !undo) return { ok: true, unchanged: true, value };
  if (undo) {
    const opened = openText(value, "convert.passportNumber");
    return opened.ok ? { ok: true, unchanged: false, value: opened.value } : { ok: false };
  }
  const sealed = sealNow(value);
  const back = openText(sealed, "convert.passportNumber");
  return back.ok && back.value === value ? { ok: true, unchanged: false, value: sealed } : { ok: false };
}

function convertJson(
  value: unknown,
  undo: boolean,
): { ok: true; unchanged: boolean; value: Prisma.InputJsonValue | null } | { ok: false } {
  if (value == null || isSealed(value) === !undo) return { ok: true, unchanged: true, value: value as Prisma.InputJsonValue | null };
  if (undo) {
    const opened = openJson(value, "convert.bankDetails");
    return opened.ok ? { ok: true, unchanged: false, value: opened.value as Prisma.InputJsonValue | null } : { ok: false };
  }
  const plain = JSON.stringify(value);
  const sealed = sealNow(plain);
  const back = openJson(sealed, "convert.bankDetails");
  return back.ok && JSON.stringify(back.value) === plain ? { ok: true, unchanged: false, value: sealed } : { ok: false };
}

/** What to do with one row. Pure: reads the key from the environment, writes nothing. */
export function planRow(row: SecretRow, undo: boolean): RowPlan {
  const passportNumber = convertText(row.passportNumber, undo);
  const bankDetails = convertJson(row.bankDetails, undo);
  if (!passportNumber.ok || !bankDetails.ok) return { action: "unreadable" };
  if (passportNumber.unchanged && bankDetails.unchanged) return { action: "leave" };
  return { action: "write", passportNumber: passportNumber.value, bankDetails: bankDetails.value };
}

interface Counts {
  rows: number;
  converted: number;
  alreadyDone: number;
  changedMeanwhile: string[];
  unreadable: string[];
}

async function convertTable(
  rows: SecretRow[],
  update: (row: SecretRow, plan: Extract<RowPlan, { action: "write" }>) => Promise<number>,
  undo: boolean,
  write: boolean,
): Promise<Counts> {
  const counts: Counts = { rows: rows.length, converted: 0, alreadyDone: 0, changedMeanwhile: [], unreadable: [] };
  for (const row of rows) {
    const plan = planRow(row, undo);
    if (plan.action === "leave") counts.alreadyDone += 1;
    if (plan.action === "unreadable") counts.unreadable.push(row.id);
    if (plan.action !== "write") continue;
    if (!write) {
      counts.converted += 1;
      continue;
    }
    const updated = await update(row, plan);
    if (updated === 1) counts.converted += 1;
    else counts.changedMeanwhile.push(row.id);
  }
  return counts;
}

/** Prisma needs its own null for a JSON column. */
function jsonData(value: Prisma.InputJsonValue | null) {
  return value === null ? undefined : value;
}

async function convertOrganization(organizationId: string, undo: boolean, write: boolean) {
  const select = { id: true, passportNumber: true, bankDetails: true, updatedAt: true } as const;
  const [claims, profiles] = await Promise.all([
    db.speakerReimbursement.findMany({ where: { organizationId }, select }),
    db.payeeProfile.findMany({ where: { organizationId }, select }),
  ]);
  return {
    claims: await convertTable(
      claims,
      async (row, plan) =>
        (
          await db.speakerReimbursement.updateMany({
            where: { id: row.id, updatedAt: row.updatedAt },
            data: { passportNumber: plan.passportNumber, bankDetails: jsonData(plan.bankDetails), updatedAt: row.updatedAt },
          })
        ).count,
      undo,
      write,
    ),
    profiles: await convertTable(
      profiles,
      async (row, plan) =>
        (
          await db.payeeProfile.updateMany({
            where: { id: row.id, updatedAt: row.updatedAt },
            data: { passportNumber: plan.passportNumber, bankDetails: jsonData(plan.bankDetails), updatedAt: row.updatedAt },
          })
        ).count,
      undo,
      write,
    ),
  };
}

function report(label: string, c: Counts, undo: boolean, write: boolean) {
  const verb = undo ? "made plain" : "encrypted";
  console.log(`  ${label}: ${c.rows} rows`);
  console.log(`    ${write ? verb : `to be ${verb}`}: ${c.converted}`);
  console.log(`    already ${undo ? "plain" : "encrypted"}, or holding neither value: ${c.alreadyDone}`);
  if (c.changedMeanwhile.length) console.log(`    changed while this ran, run again: ${c.changedMeanwhile.join(", ")}`);
  if (c.unreadable.length) console.log(`    COULD NOT BE DECRYPTED with this key: ${c.unreadable.join(", ")}`);
}

async function main() {
  const write = process.argv.includes("--write");
  const undo = process.argv.includes("--undo");
  if (!process.env.PII_ENCRYPTION_KEY?.trim()) {
    console.error("PII_ENCRYPTION_KEY is not set: nothing can be encrypted or decrypted. Nothing was read or written.");
    process.exitCode = 1;
    return;
  }
  if (!undo && !sealingEnabled()) {
    console.log("NOTE: PII_ENCRYPTION_WRITE is not \"true\", so new claims are still stored plain. Turn it on first, or run this again afterwards.");
  }
  if (undo && sealingEnabled()) {
    console.log("NOTE: PII_ENCRYPTION_WRITE is still \"true\", so new claims are still stored encrypted. Turn it off first, or run this again afterwards.");
  }
  const organizations = await db.organization.findMany({ select: { id: true } });
  for (const { id } of organizations) {
    const result = await runWithTenant(id, () => convertOrganization(id, undo, write));
    if (result.claims.rows + result.profiles.rows === 0) continue;
    console.log(`organisation ${id}`);
    report("claims", result.claims, undo, write);
    report("payee profiles", result.profiles, undo, write);
  }
  console.log(write ? "Done." : "Dry run: nothing was written. Re-run with --write to apply.");
}

if (process.argv[1]?.endsWith("encrypt-reimbursement-details.ts")) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
