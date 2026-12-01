/**
 * Payee profile: a person's own payment details, kept for their next
 * reimbursement claim (Dec 1, 2026; docs/SPEAKER_REIMBURSEMENT.md §9).
 *
 * THE rule for the details on file, and the only code that reads or writes
 * the PayeeProfile table:
 *
 *   - One profile per person per organisation, keyed by ADDRESS (lower-cased).
 *     Never by account: most speakers never sign in.
 *   - A claim may use details on file only for the same person
 *     (`loadSavedDetailsForClaim`: the address the link went to, and a name
 *     that matches the speaker), and only for a part the claim has not had
 *     typed into it. The form's GET and its POST both ask this one function,
 *     so a submit can never use what the form would not have offered.
 *   - The full values go from the profile into the claim on the SERVER. A form
 *     link is given the masked summary only (src/lib/reimbursement/saved-details.ts),
 *     and a part a claim took from the file is never sent back to the link
 *     afterwards either (`identityFromFile` / `bankFromFile` on the claim).
 *   - The passport copy is the profile's OWN file. A claim that reuses it gets
 *     its own copy (`attachSavedPassportToClaim`), so deleting a claim never
 *     takes the profile's file, and deleting the profile never takes a claim's.
 *   - A submitted claim writes the profile (`savePayeeProfileFromClaim`).
 *     That write never fails the claim: the claim is already committed.
 *
 * Never import `db.payeeProfile` anywhere else.
 */

import { randomUUID } from "crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { apiLogger } from "@/lib/logger";
import { deleteStoredFile, readStoredFile, uploadFile } from "@/lib/storage";
import { UPLOAD_PREFIX, UPLOAD_SEGMENT } from "@/lib/upload-prefixes";
import {
  formatHonorarium,
  readHonorarium,
  storedBankDetails,
  type BankDetails,
  type PayeeProfileInput,
} from "@/lib/reimbursement/constants";
import { equalsIgnoringCase } from "@/lib/like-escape";
import { reimbursementDocExtension } from "@/lib/reimbursement/document-files";
import { jsonOrNull, sealJson, sealText, textOrNull } from "@/lib/reimbursement/secret-fields";
import {
  readSavedBankDetails,
  savedNameMatchesSpeaker,
  summariseSavedDetails,
  type SavedDetailsSummary,
} from "@/lib/reimbursement/saved-details";

/** How an address is stored and looked up: trimmed, lower case. */
export function payeeEmailKey(email: string): string {
  return email.trim().toLowerCase();
}

/** Where a profile's own passport copy lives: private, under the reimbursements prefix. */
function profileFileDirectory(organizationId: string): string {
  return `${UPLOAD_SEGMENT.reimbursements}/payee/${organizationId}`;
}

const PROFILE_SELECT = {
  id: true,
  fullName: true,
  nationality: true,
  passportNumber: true,
  country: true,
  bankDetails: true,
  passportUrl: true,
  passportFilename: true,
  passportMimeType: true,
  passportSize: true,
  passportUpdatedAt: true,
  updatedAt: true,
} as const;

/**
 * A profile row with its two encrypted columns opened (secret-fields.ts). One
 * that cannot be read is null, as if it were not there: an unreadable value is
 * never offered to a speaker and never copied into a claim.
 */
function opened<T extends { passportNumber: string | null; bankDetails: unknown }>(row: T): T {
  return {
    ...row,
    passportNumber: textOrNull(row.passportNumber, "profile.passportNumber"),
    bankDetails: jsonOrNull(row.bankDetails, "profile.bankDetails") as T["bankDetails"],
  };
}

/**
 * A stored value is there but this machine cannot decrypt it (no key, as on a
 * box restored from the settings backup, or a key rotated away too early).
 * The person's own door must then show "not available right now" and change
 * nothing: blank fields would be retyped and saved over details that are
 * still there, and every retyped value would count as changed.
 */
function hasUnreadableSecret(
  stored: { passportNumber: string | null; bankDetails: unknown },
  open: { passportNumber: string | null; bankDetails: unknown },
): boolean {
  return (stored.passportNumber != null && open.passportNumber == null) || (stored.bankDetails != null && open.bankDetails == null);
}

/** A stored file a passport copy is made from, or made into. */
export interface PassportFile {
  url: string;
  filename: string;
  mimeType: string;
  size: number;
}

/** The details on file a claim may use: the masked summary for the form, the values for the server. */
export interface SavedDetailsForClaim {
  summary: SavedDetailsSummary;
  identity: { fullName: string; nationality: string; passportNumber: string } | null;
  bank: BankDetails | null;
  /** The profile's passport copy, when one is on file and the passport details are usable. */
  passport: PassportFile | null;
  /** Country of residence from the last claim: a prefill for a speaker record that has none. */
  country: string | null;
}

/** What of a claim decides which parts of the details on file it may use. */
export interface ClaimForSavedDetails {
  status: string;
  passportNumber: string | null;
  bankDetails: unknown;
  identityFromFile: boolean;
  bankFromFile: boolean;
}

/**
 * Which parts a claim may take from the file: a part nobody has typed into
 * this claim (a claim not yet filled in), or one this claim took from the
 * file before (a reopened claim: the form's link never saw those numbers, so
 * it is offered them masked again, not as a prefill). Nothing once submitted.
 */
export function savedPartsOffered(claim: ClaimForSavedDetails): { identity: boolean; bank: boolean } {
  if (claim.status !== "PENDING") return { identity: false, bank: false };
  return {
    identity: claim.passportNumber == null || claim.identityFromFile,
    bank: claim.bankDetails == null || claim.bankFromFile,
  };
}

/**
 * THE question "may this claim use details on file", for the form's GET and
 * its POST alike. Null when there is no profile on the address the link went
 * to, when nothing on it is usable for this claim, or when the name on it is
 * not this speaker's (one address is sometimes used for two people).
 */
export async function loadSavedDetailsForClaim(input: {
  organizationId: string;
  speaker: { id: string; email: string; firstName: string; lastName: string };
  claim: ClaimForSavedDetails;
}): Promise<SavedDetailsForClaim | null> {
  const offered = savedPartsOffered(input.claim);
  if (!offered.identity && !offered.bank) return null;
  const row = await db.payeeProfile.findUnique({
    where: { organizationId_email: { organizationId: input.organizationId, email: payeeEmailKey(input.speaker.email) } },
    select: PROFILE_SELECT,
  });
  if (!row) return null;
  const profile = opened(row);
  const summary = summariseSavedDetails(profile);
  if (!summary) return null;
  const nameOnFile = summary.identity?.fullName ?? summary.bank?.beneficiaryName ?? null;
  if (!savedNameMatchesSpeaker(input.speaker, nameOnFile)) {
    // Not a refusal of anything asked: the person simply gets the full form.
    apiLogger.info({ msg: "payee-profile:name-mismatch-not-offered", profileId: profile.id, speakerId: input.speaker.id });
    return null;
  }
  const identity = summary.identity && offered.identity
    ? {
        fullName: summary.identity.fullName,
        nationality: summary.identity.nationality,
        // Present whenever the summary has an identity part.
        passportNumber: (profile.passportNumber ?? "").trim(),
      }
    : null;
  const passport =
    identity && profile.passportUrl && profile.passportFilename && profile.passportMimeType
      ? {
          url: profile.passportUrl,
          filename: profile.passportFilename,
          mimeType: profile.passportMimeType,
          size: profile.passportSize ?? 0,
        }
      : null;
  const bank = offered.bank ? readSavedBankDetails(profile.bankDetails) : null;
  if (!identity && !bank) return null;
  // The form is shown only the parts this claim may use, and is told a copy
  // is on file only when this claim can really be given one.
  const shown: SavedDetailsSummary = {
    ...summary,
    identity: identity && summary.identity && { ...summary.identity, passportCopyOnFile: Boolean(passport) },
    bank: bank && summary.bank,
  };
  return { summary: shown, identity, bank, passport, country: profile.country?.trim() || null };
}

/** Whether details are on file for this address. For the one-off backfill, which never overwrites a profile. */
export async function payeeProfileExists(organizationId: string, email: string): Promise<boolean> {
  const row = await db.payeeProfile.findUnique({
    where: { organizationId_email: { organizationId, email: payeeEmailKey(email) } },
    select: { id: true },
  });
  return row !== null;
}

/** A document row as the form lists it, plus the stored path the service needs to take it back. */
export interface AttachedPassport {
  id: string;
  kind: string;
  filename: string;
  size: number;
  url: string;
}

export type AttachSavedPassportResult =
  | { ok: true; document: AttachedPassport }
  | { ok: false; code: "PASSPORT_COPY_FAILED"; message: string };

/**
 * Give a claim its own copy of the passport on file, as a PASSPORT document.
 * A copy, never a second row on the same file: each row owns the file it
 * names, so deleting either leaves the other.
 */
export async function attachSavedPassportToClaim(input: {
  organizationId: string;
  eventId: string;
  reimbursementId: string;
  passport: PassportFile;
}): Promise<AttachSavedPassportResult> {
  const extension = reimbursementDocExtension(input.passport.mimeType);
  try {
    if (!extension) throw new Error(`unsupported type ${input.passport.mimeType}`);
    const bytes = await readStoredFile(input.passport.url, UPLOAD_PREFIX.reimbursements);
    const url = await uploadFile(
      bytes,
      `${randomUUID()}.${extension}`,
      input.passport.mimeType,
      `${UPLOAD_SEGMENT.reimbursements}/${input.eventId}`,
    );
    const document = await db.speakerReimbursementDocument.create({
      data: {
        reimbursementId: input.reimbursementId,
        organizationId: input.organizationId,
        kind: "PASSPORT",
        url,
        filename: input.passport.filename,
        mimeType: input.passport.mimeType,
        size: bytes.length,
      },
      select: { id: true, kind: true, filename: true, size: true, url: true },
    });
    return { ok: true, document };
  } catch (err) {
    apiLogger.error({ err, msg: "payee-profile:passport-copy-to-claim-failed", reimbursementId: input.reimbursementId });
    return { ok: false, code: "PASSPORT_COPY_FAILED", message: "The passport copy on file could not be attached." };
  }
}

/** Take back a copy `attachSavedPassportToClaim` made, when the submit it was for did not happen. Never throws. */
export async function discardAttachedPassport(document: { id: string; url: string }): Promise<void> {
  try {
    await db.speakerReimbursementDocument.delete({ where: { id: document.id } });
    await deleteStoredFile(document.url, UPLOAD_PREFIX.reimbursements);
  } catch (err) {
    apiLogger.error({ err, msg: "payee-profile:discard-attached-passport-failed", documentId: document.id });
  }
}

/** Copy a file into the profile's own folder. Null when it could not be copied. */
async function copyIntoProfile(organizationId: string, source: PassportFile): Promise<PassportFile | null> {
  const extension = reimbursementDocExtension(source.mimeType);
  if (!extension) return null;
  const bytes = await readStoredFile(source.url, UPLOAD_PREFIX.reimbursements);
  const url = await uploadFile(bytes, `${randomUUID()}.${extension}`, source.mimeType, profileFileDirectory(organizationId));
  return { url, filename: source.filename, mimeType: source.mimeType, size: bytes.length };
}

export type SavePayeeProfileResult =
  | { ok: true; profileId: string; passportSaved: boolean; skipped?: "NEWER_DETAILS_ON_FILE" }
  | { ok: false; code: "UNKNOWN"; message: string };

/**
 * Keep what a submitted claim said, for the person's next claim. Called after
 * the claim is committed and NEVER throws: a failure here is logged and the
 * claim stands.
 *
 * `newPassport` is the passport copy uploaded ON this claim, or null when the
 * claim reused the one on file (which then stays as it is). When a new copy
 * cannot be saved, the profile is left with none: the passport details just
 * changed, and an older copy beside a newer number would be wrong.
 *
 * `resubmission`: the claim was submitted before, reopened by staff and sent
 * in again. Its details are then as old as the claim, so they are kept only
 * when this same claim wrote the profile last (a correction to it); a profile
 * written since by a newer claim or by the person is left alone.
 */
export async function savePayeeProfileFromClaim(input: {
  organizationId: string;
  email: string;
  reimbursementId: string;
  fullName: string;
  nationality: string;
  passportNumber: string;
  country: string;
  bankDetails: Prisma.InputJsonValue;
  newPassport: PassportFile | null;
  resubmission: boolean;
}): Promise<SavePayeeProfileResult> {
  const email = payeeEmailKey(input.email);
  const key = { organizationId_email: { organizationId: input.organizationId, email } };
  try {
    const before = await db.payeeProfile.findUnique({
      where: key,
      select: { id: true, passportUrl: true, sourceReimbursementId: true },
    });
    if (input.resubmission && before && before.sourceReimbursementId !== input.reimbursementId) {
      apiLogger.info({ msg: "payee-profile:kept-newer-details", profileId: before.id, reimbursementId: input.reimbursementId });
      return { ok: true, profileId: before.id, passportSaved: false, skipped: "NEWER_DETAILS_ON_FILE" };
    }

    let copied: PassportFile | null = null;
    if (input.newPassport) {
      copied = await copyIntoProfile(input.organizationId, input.newPassport).catch((err) => {
        apiLogger.error({ err, msg: "payee-profile:passport-copy-to-profile-failed", reimbursementId: input.reimbursementId });
        return null;
      });
    }
    const passportColumns = input.newPassport
      ? {
          passportUrl: copied?.url ?? null,
          passportFilename: copied?.filename ?? null,
          passportMimeType: copied?.mimeType ?? null,
          passportSize: copied?.size ?? null,
          passportUpdatedAt: copied ? new Date() : null,
        }
      : {};
    const details = {
      fullName: input.fullName,
      nationality: input.nationality,
      passportNumber: sealText(input.passportNumber),
      country: input.country,
      bankDetails: sealJson(input.bankDetails),
      updatedVia: "CLAIM",
      sourceReimbursementId: input.reimbursementId,
      ...passportColumns,
    };
    const profile = await db.payeeProfile.upsert({
      where: key,
      create: { organizationId: input.organizationId, email, ...details },
      update: details,
      select: { id: true, passportUrl: true },
    });

    // The copy this one replaced is nobody's now.
    if (input.newPassport && before?.passportUrl && before.passportUrl !== profile.passportUrl) {
      await deleteStoredFile(before.passportUrl, UPLOAD_PREFIX.reimbursements);
    }
    apiLogger.info({
      msg: "payee-profile:saved-from-claim",
      profileId: profile.id,
      reimbursementId: input.reimbursementId,
      created: !before,
      passportSaved: Boolean(copied),
    });
    return { ok: true, profileId: profile.id, passportSaved: Boolean(copied) };
  } catch (err) {
    apiLogger.error({ err, msg: "payee-profile:save-from-claim-failed", reimbursementId: input.reimbursementId });
    return { ok: false, code: "UNKNOWN", message: "The details could not be kept for next time." };
  }
}

// ── The person's own door: My account (Dec 1, 2026) ─────────────────

/** A person's own details in full. Only ever for the account that has PROVEN it owns the address. */
export interface OwnPayeeProfile {
  fullName: string;
  nationality: string;
  passportNumber: string;
  country: string;
  /** Every bank field as text ("" when empty), ready for a form. */
  bankDetails: Record<keyof BankDetails, string>;
  passport: { filename: string; updatedAt: string | null } | null;
  updatedAt: string;
}

/** One of the person's reimbursement claims, with the link to its form. */
export interface AccountClaim {
  id: string;
  eventName: string;
  eventStartDate: string;
  status: "PENDING" | "SUBMITTED";
  submittedAt: string | null;
  honorarium: string | null;
  /** The claim's own form: the same link that was emailed to this address. */
  formPath: string;
}

export type PayeeAccountView =
  /** Not a speaker here and nothing on file: the page shows no payment section. */
  | { available: false }
  /** A speaker, but the account has not proven it owns its address: nothing is shown until it does. */
  | { available: true; confirmed: false }
  | {
      available: true;
      confirmed: true;
      profile: OwnPayeeProfile | null;
      claims: AccountClaim[];
      /** Details are on file but cannot be read on this machine right now: shown as that, never as blanks. */
      detailsUnavailable: boolean;
    };

const BANK_FIELDS: (keyof BankDetails)[] = [
  "beneficiaryName",
  "beneficiaryAddress",
  "bankName",
  "bankAddress",
  "bankCountry",
  "accountNumber",
  "iban",
  "swift",
  "routingNumber",
  "sortCode",
  "intermediaryBank",
];

function bankDetailsAsText(value: unknown): Record<keyof BankDetails, string> {
  const source = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(
    BANK_FIELDS.map((key) => [key, typeof source[key] === "string" ? (source[key] as string) : ""]),
  ) as Record<keyof BankDetails, string>;
}

/** The account My reimbursements is asked about. */
export interface PayeeAccount {
  organizationId: string;
  userId: string;
  email: string;
  /** The account has PROVEN it owns `email` (registrant-access.ts). */
  confirmed: boolean;
}

/** The speaker records that are this person's: linked to the account, and, once the address is proven, on it. */
function ownSpeakerWhere(account: PayeeAccount): Prisma.SpeakerWhereInput {
  if (!account.confirmed) return { userId: account.userId };
  return { OR: [{ userId: account.userId }, { email: equalsIgnoringCase(payeeEmailKey(account.email)) }] };
}

/**
 * THE rule for whether My reimbursements applies to a person: they have a
 * reimbursement CLAIM, or payment details on file. Being a speaker is not
 * enough (review of 99598563e): every abstract author is a speaker record,
 * and most are never paid anything.
 *
 * Asked by the sidebar and the account menu for the link, and by the page for
 * whether it has anything to show, so the link and the page cannot disagree.
 * Two small reads, and it never opens an encrypted value: it runs for every
 * signed-in person.
 *
 * An account that has not proven its address is answered from its own link to
 * a speaker record only: never from what is kept under the address.
 */
export async function hasPayeeRecord(account: PayeeAccount): Promise<boolean> {
  const claim = db.speakerReimbursement.findFirst({
    where: { organizationId: account.organizationId, speaker: ownSpeakerWhere(account) },
    select: { id: true },
  });
  if (!account.confirmed) return (await claim) !== null;
  const [hasClaim, profile] = await Promise.all([
    claim,
    db.payeeProfile.findUnique({
      where: { organizationId_email: { organizationId: account.organizationId, email: payeeEmailKey(account.email) } },
      select: { id: true },
    }),
  ]);
  return hasClaim !== null || profile !== null;
}

/**
 * What My reimbursements shows a person.
 *
 * `confirmed` is the account's proof that it owns its address
 * (registrant-access.ts): the profile is keyed by ADDRESS, and an account
 * anyone can make on someone else's address must never read that person's
 * bank details. Unconfirmed, the answer says at most that the account's own
 * speaker record has a claim.
 */
export async function loadPayeeAccountView(input: PayeeAccount): Promise<PayeeAccountView> {
  const email = payeeEmailKey(input.email);
  if (!(await hasPayeeRecord(input))) return { available: false };
  if (!input.confirmed) return { available: true, confirmed: false };
  const [stored, claims] = await Promise.all([
    db.payeeProfile.findUnique({
      where: { organizationId_email: { organizationId: input.organizationId, email } },
      select: PROFILE_SELECT,
    }),
    db.speakerReimbursement.findMany({
      // The same speaker records the rule above counts.
      where: { organizationId: input.organizationId, speaker: ownSpeakerWhere(input) },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        token: true,
        status: true,
        submittedAt: true,
        event: { select: { name: true, slug: true, startDate: true } },
        speaker: { select: { honorariumAmount: true, honorariumCurrency: true } },
      },
    }),
  ]);
  const openProfile = stored && opened(stored);
  const detailsUnavailable = Boolean(stored && openProfile && hasUnreadableSecret(stored, openProfile));
  const profile = detailsUnavailable ? null : openProfile;
  return {
    available: true,
    confirmed: true,
    detailsUnavailable,
    profile: profile && {
      fullName: profile.fullName ?? "",
      nationality: profile.nationality ?? "",
      passportNumber: profile.passportNumber ?? "",
      country: profile.country ?? "",
      bankDetails: bankDetailsAsText(profile.bankDetails),
      passport: profile.passportUrl && profile.passportFilename
          ? { filename: profile.passportFilename, updatedAt: profile.passportUpdatedAt?.toISOString() ?? null }
          : null,
      updatedAt: profile.updatedAt.toISOString(),
    },
    claims: claims.map((claim) => {
      const honorarium = readHonorarium(claim.speaker);
      return {
        id: claim.id,
        eventName: claim.event.name,
        eventStartDate: claim.event.startDate.toISOString(),
        status: claim.status,
        submittedAt: claim.submittedAt?.toISOString() ?? null,
        honorarium: honorarium ? formatHonorarium(honorarium) : null,
        formPath: `/e/${claim.event.slug}/reimbursement/${claim.token}`,
      };
    }),
  };
}

export type UpdatePayeeProfileResult =
  | {
      ok: true;
      profileId: string;
      created: boolean;
      changed: string[];
      /** The passport number changed, so the copy of the old passport was taken off the file. */
      passportCopyRemoved: boolean;
    }
  | { ok: false; code: "DETAILS_UNAVAILABLE"; message: string };

/**
 * The person saves their own details from My account. The caller has already
 * established that the account owns the address. Applies to the NEXT claim:
 * a claim already submitted keeps the snapshot that was signed.
 */
export async function updatePayeeProfileFromAccount(input: {
  organizationId: string;
  email: string;
  userId: string;
  details: PayeeProfileInput;
  ipAddress: string | null;
}): Promise<UpdatePayeeProfileResult> {
  const email = payeeEmailKey(input.email);
  const key = { organizationId_email: { organizationId: input.organizationId, email } };
  const next = {
    fullName: input.details.fullName.trim(),
    nationality: input.details.nationality.trim(),
    passportNumber: input.details.passportNumber.trim(),
    country: input.details.country?.trim() || null,
    bankDetails: storedBankDetails(input.details.bankDetails),
  };
  const storedBefore = await db.payeeProfile.findUnique({
    where: key,
    select: { fullName: true, nationality: true, passportNumber: true, country: true, bankDetails: true, passportUrl: true },
  });
  // Compared as plain values: the stored forms differ on every write.
  const before = storedBefore && opened(storedBefore);
  if (storedBefore && before && hasUnreadableSecret(storedBefore, before)) {
    apiLogger.error({ msg: "payee-profile:save-refused-unreadable", userId: input.userId });
    return { ok: false, code: "DETAILS_UNAVAILABLE", message: "Your saved details are not available right now. Nothing was changed." };
  }
  // The NAMES of what changed, for the log and the audit row. Never a value.
  // Bank details field by field: the database hands a stored object back with
  // its keys in its own order, so comparing the two as text said "changed" on
  // every save (review of 504a6704c).
  const bankBefore = bankDetailsAsText(before?.bankDetails);
  const bankChanged = !before?.bankDetails || BANK_FIELDS.some((key) => bankBefore[key] !== (next.bankDetails[key] ?? ""));
  const changed = [
    ...(["fullName", "nationality", "passportNumber", "country"] as const).filter((field) => (before?.[field] ?? null) !== next[field]),
    ...(bankChanged ? ["bankDetails"] : []),
  ];
  // A different passport number is a different passport: the copy on file is
  // of the old one, and the next claim must not attach it.
  const staleCopy = before?.passportUrl && changed.includes("passportNumber") ? before.passportUrl : null;
  const noCopy = { passportUrl: null, passportFilename: null, passportMimeType: null, passportSize: null, passportUpdatedAt: null };
  const details = {
    ...next,
    passportNumber: sealText(next.passportNumber),
    bankDetails: sealJson(next.bankDetails),
    updatedVia: "ACCOUNT",
    sourceReimbursementId: null,
  };
  const profile = await db.payeeProfile.upsert({
    where: key,
    create: { organizationId: input.organizationId, email, ...details },
    update: { ...details, ...(staleCopy ? noCopy : {}) },
    select: { id: true },
  });
  if (staleCopy) await deleteStoredFile(staleCopy, UPLOAD_PREFIX.reimbursements);
  await recordAccountChange({ ...input, profileId: profile.id, changes: { fields: changed, created: !before } });
  apiLogger.info({ msg: "payee-profile:saved-from-account", profileId: profile.id, userId: input.userId, created: !before, changed });
  return { ok: true, profileId: profile.id, created: !before, changed, passportCopyRemoved: Boolean(staleCopy) };
}

export type ReplacePayeePassportResult =
  | { ok: true; passport: { filename: string; updatedAt: string } }
  | { ok: false; code: "UNSUPPORTED_TYPE"; message: string };

/**
 * The person gives a new passport copy from My account. The bytes were checked
 * by the caller (type, size, signature). The copy it replaces is deleted.
 */
export async function replacePayeePassportFromAccount(input: {
  organizationId: string;
  email: string;
  userId: string;
  file: { bytes: Buffer; filename: string; mimeType: string };
  ipAddress: string | null;
}): Promise<ReplacePayeePassportResult> {
  const extension = reimbursementDocExtension(input.file.mimeType);
  if (!extension) return { ok: false, code: "UNSUPPORTED_TYPE", message: "Only PDF, JPG and PNG files are allowed." };
  const email = payeeEmailKey(input.email);
  const key = { organizationId_email: { organizationId: input.organizationId, email } };
  const before = await db.payeeProfile.findUnique({ where: key, select: { passportUrl: true } });
  const url = await uploadFile(input.file.bytes, `${randomUUID()}.${extension}`, input.file.mimeType, profileFileDirectory(input.organizationId));
  const now = new Date();
  const passport = {
    passportUrl: url,
    passportFilename: input.file.filename.slice(0, 255),
    passportMimeType: input.file.mimeType,
    passportSize: input.file.bytes.length,
    passportUpdatedAt: now,
    updatedVia: "ACCOUNT",
  };
  const profile = await db.payeeProfile.upsert({
    where: key,
    create: { organizationId: input.organizationId, email, ...passport },
    update: passport,
    select: { id: true },
  });
  if (before?.passportUrl) await deleteStoredFile(before.passportUrl, UPLOAD_PREFIX.reimbursements);
  await recordAccountChange({ ...input, profileId: profile.id, changes: { fields: ["passportCopy"], created: !before } });
  apiLogger.info({ msg: "payee-profile:passport-replaced-from-account", profileId: profile.id, userId: input.userId, size: input.file.bytes.length });
  return { ok: true, passport: { filename: passport.passportFilename, updatedAt: now.toISOString() } };
}

/**
 * The person's own passport copy, for My account to show it back to them
 * (owner, Dec 1, 2026). Null when none is on file. The caller has already
 * established that the account owns the address. Throws a StorageError when
 * the file cannot be read: the caller maps it.
 */
export async function readOwnPassportCopy(input: {
  organizationId: string;
  email: string;
}): Promise<{ bytes: Buffer; filename: string; mimeType: string } | null> {
  const profile = await db.payeeProfile.findUnique({
    where: { organizationId_email: { organizationId: input.organizationId, email: payeeEmailKey(input.email) } },
    select: { passportUrl: true, passportFilename: true, passportMimeType: true },
  });
  if (!profile?.passportUrl || !profile.passportMimeType) return null;
  // Only ever a type the upload accepts: the browser is told this type.
  if (!reimbursementDocExtension(profile.passportMimeType)) return null;
  const bytes = await readStoredFile(profile.passportUrl, UPLOAD_PREFIX.reimbursements);
  return { bytes, filename: profile.passportFilename ?? "passport", mimeType: profile.passportMimeType };
}

/** The audit row for a change the person made themselves. Never fails the change, never holds a value. */
async function recordAccountChange(input: {
  organizationId: string;
  userId: string;
  profileId: string;
  ipAddress: string | null;
  changes: { fields: string[]; created: boolean };
}): Promise<void> {
  await db.auditLog
    .create({
      data: {
        organizationId: input.organizationId,
        userId: input.userId,
        action: "UPDATE",
        entityType: "PAYEE_PROFILE",
        entityId: input.profileId,
        changes: { source: "rest", via: "ACCOUNT", ...input.changes },
        ipAddress: input.ipAddress,
      },
    })
    .catch((err) => apiLogger.error({ err, msg: "payee-profile:audit-failed", profileId: input.profileId }));
}
