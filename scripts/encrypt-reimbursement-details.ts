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
 *   - `--rekey` is for a key rotation: a value still encrypted under the
 *     PREVIOUS key is decrypted and encrypted again under the current one, in
 *     ONE write, so nothing is ever plain in between. Every mode reports how
 *     many values are still under another key: the previous key may be removed
 *     only when that count is zero.
 *
 * The output is counts and row ids only: never a value.
 *
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts           # dry run
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --write   # encrypt
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --undo    # dry run of the way back
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --undo --write
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --rekey          # dry run of a rotation
 *   docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --rekey --write
 */
import { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { runWithTenant } from "../src/lib/tenant-context";
import { isSealed, openText, sealNow, sealedWithCurrentKey, sealingEnabled } from "../src/lib/reimbursement/secret-fields";

/** encrypt: plain to encrypted. undo: encrypted to plain. rekey: the previous key's values to the current key. */
export type Mode = "encrypt" | "undo" | "rekey";

export interface SecretRow {
  id: string;
  passportNumber: string | null;
  bankDetails: unknown;
  updatedAt: Date;
}

export type RowPlan =
  /**
   * Nothing to do: both values are already in the wanted form, or absent.
   * `otherKey`: a value is encrypted under a key that is not the current one.
   */
  | { action: "leave"; otherKey: boolean }
  /** A stored value could not be decrypted with the key on this machine. */
  | { action: "unreadable" }
  | { action: "write"; passportNumber: string | null; bankDetails: Prisma.InputJsonValue | null };

type Converted<T> = { ok: true; unchanged: boolean; value: T; otherKey: boolean } | { ok: false };

/**
 * The stored form one value should have. `toText` / `fromText` carry it to and
 * from the text that is encrypted (a passport number is its own text, bank
 * details are their JSON).
 */
function convert<T>(value: T | null, mode: Mode, what: string, toText: (v: T) => string, fromText: (text: string) => T): Converted<T | string | null> {
  if (value == null) return { ok: true, unchanged: true, value: null, otherKey: false };
  if (!isSealed(value)) {
    if (mode !== "encrypt") return { ok: true, unchanged: true, value, otherKey: false };
    const plain = toText(value);
    const sealed = sealNow(plain);
    const back = openText(sealed, what);
    return back.ok && back.value === plain ? { ok: true, unchanged: false, value: sealed, otherKey: false } : { ok: false };
  }
  // Encrypted. Under which key?
  const otherKey = !sealedWithCurrentKey(value);
  if (mode === "encrypt" || (mode === "rekey" && !otherKey)) return { ok: true, unchanged: true, value, otherKey };
  const opened = openText(value, what);
  if (!opened.ok || opened.value === null) return { ok: false };
  if (mode === "undo") return { ok: true, unchanged: false, value: fromText(opened.value), otherKey: false };
  // rekey: one write, never plain in between.
  const sealed = sealNow(opened.value);
  const back = openText(sealed, what);
  return back.ok && back.value === opened.value ? { ok: true, unchanged: false, value: sealed, otherKey: false } : { ok: false };
}

/** What to do with one row. Pure: reads the keys from the environment, writes nothing. */
export function planRow(row: SecretRow, mode: Mode): RowPlan {
  const passportNumber = convert<string>(row.passportNumber, mode, "convert.passportNumber", (v) => v, (text) => text);
  const bankDetails = convert<unknown>(row.bankDetails, mode, "convert.bankDetails", (v) => JSON.stringify(v), (text) => JSON.parse(text) as unknown);
  if (!passportNumber.ok || !bankDetails.ok) return { action: "unreadable" };
  if (passportNumber.unchanged && bankDetails.unchanged) {
    return { action: "leave", otherKey: passportNumber.otherKey || bankDetails.otherKey };
  }
  return {
    action: "write",
    passportNumber: passportNumber.value as string | null,
    bankDetails: bankDetails.value as Prisma.InputJsonValue | null,
  };
}

interface Counts {
  rows: number;
  converted: number;
  alreadyDone: number;
  /** Rows left alone that hold a value encrypted under a key that is not the current one. */
  underOtherKey: number;
  changedMeanwhile: string[];
  unreadable: string[];
}

async function convertTable(
  rows: SecretRow[],
  update: (row: SecretRow, plan: Extract<RowPlan, { action: "write" }>) => Promise<number>,
  mode: Mode,
  write: boolean,
): Promise<Counts> {
  const counts: Counts = { rows: rows.length, converted: 0, alreadyDone: 0, underOtherKey: 0, changedMeanwhile: [], unreadable: [] };
  for (const row of rows) {
    const plan = planRow(row, mode);
    if (plan.action === "leave") {
      counts.alreadyDone += 1;
      if (plan.otherKey) counts.underOtherKey += 1;
    }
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

async function convertOrganization(organizationId: string, mode: Mode, write: boolean) {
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
      mode,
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
      mode,
      write,
    ),
  };
}

function modeFrom(undo: boolean, rekey: boolean): Mode {
  if (rekey) return "rekey";
  return undo ? "undo" : "encrypt";
}

const VERB: Record<Mode, string> = { encrypt: "encrypted", undo: "made plain", rekey: "moved to the current key" };
const DONE: Record<Mode, string> = { encrypt: "already encrypted", undo: "already plain", rekey: "nothing to move" };

function report(label: string, c: Counts, mode: Mode, write: boolean) {
  console.log(`  ${label}: ${c.rows} rows`);
  console.log(`    ${write ? VERB[mode] : `to be ${VERB[mode]}`}: ${c.converted}`);
  console.log(`    ${DONE[mode]}, or holding neither value: ${c.alreadyDone}`);
  if (c.underOtherKey) console.log(`    STILL UNDER ANOTHER KEY (run --rekey before removing the previous key): ${c.underOtherKey}`);
  if (c.changedMeanwhile.length) console.log(`    changed while this ran, run again: ${c.changedMeanwhile.join(", ")}`);
  if (c.unreadable.length) console.log(`    COULD NOT BE DECRYPTED with this key: ${c.unreadable.join(", ")}`);
}

async function main() {
  const write = process.argv.includes("--write");
  const undo = process.argv.includes("--undo");
  const rekey = process.argv.includes("--rekey");
  if (undo && rekey) {
    console.error("Choose one of --undo and --rekey. Nothing was read or written.");
    process.exitCode = 1;
    return;
  }
  const mode = modeFrom(undo, rekey);
  if (!process.env.PII_ENCRYPTION_KEY?.trim()) {
    console.error("PII_ENCRYPTION_KEY is not set: nothing can be encrypted or decrypted. Nothing was read or written.");
    process.exitCode = 1;
    return;
  }
  if (mode === "encrypt" && !sealingEnabled()) {
    console.log("NOTE: PII_ENCRYPTION_WRITE is not \"true\", so new claims are still stored plain. Turn it on first, or run this again afterwards.");
  }
  if (undo && sealingEnabled()) {
    console.log("NOTE: PII_ENCRYPTION_WRITE is still \"true\", so new claims are still stored encrypted. Turn it off first, or run this again afterwards.");
  }
  const organizations = await db.organization.findMany({ select: { id: true } });
  for (const { id } of organizations) {
    const result = await runWithTenant(id, () => convertOrganization(id, mode, write));
    if (result.claims.rows + result.profiles.rows === 0) continue;
    console.log(`organisation ${id}`);
    report("claims", result.claims, mode, write);
    report("payee profiles", result.profiles, mode, write);
  }
  // A claim with no organisation is in no organisation's pass above. There
  // were none on Dec 1, 2026; say so if that ever changes.
  const orphans = await db.speakerReimbursement.count({ where: { organizationId: null, OR: [{ passportNumber: { not: null } }, { NOT: { bankDetails: { equals: Prisma.DbNull } } }] } });
  if (orphans) console.log(`NOT CONVERTED: ${orphans} claims with no organisation hold details. They need converting by hand.`);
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
