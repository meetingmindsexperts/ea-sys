/**
 * Passport numbers and bank details, encrypted where they are stored
 * (Dec 1, 2026; docs/SPEAKER_REIMBURSEMENT.md §10).
 *
 * THE way to read or write `passportNumber` and `bankDetails` on a
 * reimbursement claim (`SpeakerReimbursement`) and on a payee profile
 * (`PayeeProfile`). Server-only (Node crypto): never import it from a page.
 *
 * WHY. These columns were plain text, so every copy of the database carried
 * them in the clear: the hourly dumps in the DR bucket, a read-only SQL
 * session, and every developer's local copy of production. Encrypted here,
 * a copy without the key shows nothing. It does not protect against the app
 * itself (it holds the key) or against staff who may see reimbursements.
 *
 * THE KEY is `PII_ENCRYPTION_KEY`, its own setting, deliberately NOT the
 * login secret: rotating `NEXTAUTH_SECRET` must never touch bank data.
 * `PII_ENCRYPTION_KEY_PREVIOUS` is read for decryption only, for a rotation.
 * Lose the key and the stored details are gone for good.
 *
 * TWO STEPS, so a rollback never shows finance scrambled text:
 *   1. This code reads BOTH forms and writes plain text.
 *   2. With `PII_ENCRYPTION_WRITE=true` it writes encrypted; the existing rows
 *      are converted by scripts/encrypt-reimbursement-details.ts.
 *
 * READING answers `Opened`: a caller must say what it does with a value that
 * cannot be read (no key on this machine, a wrong key). A SCREEN or a file
 * shows a marker (`textForDisplay`, `bankForDisplay`); LOGIC treats it as not
 * there (`textOrNull`, `jsonOrNull`), so an unreadable value is never offered
 * to a speaker or copied into a claim.
 */

import crypto from "crypto";
import type { Prisma } from "@prisma/client";
import { apiLogger } from "@/lib/logger";

const PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";

/** What a screen or a file shows in place of a value this machine cannot decrypt. */
export const UNREADABLE = "[cannot be read]";

export type Opened<T> = { ok: true; value: T } | { ok: false };

function keyFrom(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret).digest();
}

/** The key new values are encrypted with, or null when none is configured. */
function primaryKey(): Buffer | null {
  const secret = process.env.PII_ENCRYPTION_KEY?.trim();
  return secret ? keyFrom(secret) : null;
}

/** Keys to try when decrypting: the current one, then the previous one during a rotation. */
function decryptionKeys(): Buffer[] {
  return [process.env.PII_ENCRYPTION_KEY, process.env.PII_ENCRYPTION_KEY_PREVIOUS]
    .map((secret) => secret?.trim())
    .filter((secret): secret is string => Boolean(secret))
    .map(keyFrom);
}

let warnedSwitchWithoutKey = false;

/**
 * New values are written encrypted: the switch is on AND there is a key to do
 * it with. The switch on WITHOUT a key is a broken setup, not a choice (a box
 * restored from the settings backup starts exactly so: the backup carries the
 * switch and, on purpose, not the key). Values are then written plain, and
 * that is said once, loudly, instead of happening unnoticed.
 */
export function sealingEnabled(): boolean {
  if (process.env.PII_ENCRYPTION_WRITE !== "true") return false;
  if (primaryKey() !== null) return true;
  if (!warnedSwitchWithoutKey) {
    warnedSwitchWithoutKey = true;
    apiLogger.error({ msg: "secret-fields:switch-on-without-key" });
  }
  return false;
}

/** Whether a stored value is in the encrypted form. */
export function isSealed(stored: unknown): stored is string {
  return typeof stored === "string" && stored.startsWith(PREFIX);
}

function encrypt(plain: string, key: Buffer): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const parts = [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url"));
  return PREFIX + parts.join(".");
}

const IV_BYTES = 12;
const TAG_BYTES = 16;

function decrypt(sealed: string, keys: Buffer[] = decryptionKeys()): Opened<string> {
  const parts = sealed.slice(PREFIX.length).split(".");
  if (parts.length !== 3) return { ok: false };
  const [iv, tag, data] = parts.map((p) => Buffer.from(p, "base64url"));
  // A shortened tag would still verify (Node accepts 4 bytes): only the full one counts.
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) return { ok: false };
  for (const key of keys) {
    try {
      const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      decipher.setAuthTag(tag);
      return { ok: true, value: Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8") };
    } catch {
      // A wrong key fails the authentication tag: try the next one.
    }
  }
  return { ok: false };
}

/** One line per failure, never the value: which field of which kind of row could not be read. */
function reportUnreadable(what: string): void {
  apiLogger.error({ msg: "secret-fields:unreadable", what, hasKey: decryptionKeys().length > 0 });
}

// ── Writing ─────────────────────────────────────────────────────────

/** A text value as it is stored: encrypted when the switch is on, as given otherwise. */
export function sealText(plain: string): string {
  const key = sealingEnabled() ? primaryKey() : null;
  return key ? encrypt(plain, key) : plain;
}

/** A JSON value as it is stored: one encrypted string when the switch is on, as given otherwise. */
export function sealJson(value: Prisma.InputJsonValue): Prisma.InputJsonValue {
  const key = sealingEnabled() ? primaryKey() : null;
  return key ? encrypt(JSON.stringify(value), key) : value;
}

/**
 * Whether an encrypted value opens with the CURRENT key alone. False for one
 * still under the previous key: it reads today, and stops reading the day the
 * previous key is removed. For the conversion script's key rotation.
 */
export function sealedWithCurrentKey(sealed: string): boolean {
  const key = primaryKey();
  return key !== null && decrypt(sealed, [key]).ok;
}

/** Encrypt whatever the switch says: for the one-off conversion of existing rows. Throws without a key. */
export function sealNow(plain: string): string {
  const key = primaryKey();
  if (!key) throw new Error("PII_ENCRYPTION_KEY is not set");
  return encrypt(plain, key);
}

// ── Reading ─────────────────────────────────────────────────────────

/** A stored text value, whichever form it is in. */
export function openText(stored: string | null | undefined, what: string): Opened<string | null> {
  if (stored == null) return { ok: true, value: null };
  if (!isSealed(stored)) return { ok: true, value: stored };
  const opened = decrypt(stored);
  if (!opened.ok) reportUnreadable(what);
  return opened;
}

/** A stored JSON value, whichever form it is in. */
export function openJson(stored: unknown, what: string): Opened<unknown> {
  if (stored == null) return { ok: true, value: null };
  if (!isSealed(stored)) return { ok: true, value: stored };
  const opened = decrypt(stored);
  if (!opened.ok) {
    reportUnreadable(what);
    return opened;
  }
  try {
    return { ok: true, value: JSON.parse(opened.value) };
  } catch {
    reportUnreadable(what);
    return { ok: false };
  }
}

/** For LOGIC: the value, or null when there is none OR it cannot be read. */
export function textOrNull(stored: string | null | undefined, what: string): string | null {
  const opened = openText(stored, what);
  return opened.ok ? opened.value : null;
}

/** For LOGIC: the value, or null when there is none OR it cannot be read. */
export function jsonOrNull(stored: unknown, what: string): unknown {
  const opened = openJson(stored, what);
  return opened.ok ? opened.value : null;
}

/** For a SCREEN or a file: the value, or a marker when it cannot be read. Never blank for a value that exists. */
export function textForDisplay(stored: string | null | undefined, what: string): string | null {
  const opened = openText(stored, what);
  return opened.ok ? opened.value : UNREADABLE;
}

/**
 * A claim as STAFF see it (the console, the finance CSV, the claim PDF): both
 * secret fields opened, with the marker where one cannot be read.
 */
export function claimForDisplay<T extends { passportNumber: string | null; bankDetails: unknown }>(row: T): T {
  return {
    ...row,
    passportNumber: textForDisplay(row.passportNumber, "claim.passportNumber"),
    bankDetails: bankForDisplay(row.bankDetails, "claim.bankDetails") as T["bankDetails"],
  };
}

/**
 * For a SCREEN or a file: bank details, or an object whose required fields
 * carry the marker when they cannot be read. A blank would read as "no bank
 * details given", which is a different thing to tell finance.
 */
export function bankForDisplay(stored: unknown, what: string): unknown {
  const opened = openJson(stored, what);
  if (opened.ok) return opened.value;
  return { beneficiaryName: UNREADABLE, bankName: UNREADABLE, accountNumber: UNREADABLE, swift: UNREADABLE };
}
