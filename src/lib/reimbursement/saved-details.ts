/**
 * What a reimbursement form may SHOW of the payment details a person gave
 * before (Dec 1, 2026). Client-safe: no Node imports, the public form page
 * imports the type.
 *
 * The form's link is emailed and gets forwarded (a secretary, a shared
 * mailbox), so the link never receives a full account or passport number from
 * an earlier claim: it gets this summary, and the server copies the real
 * values into the claim when the person says "use these". The values
 * themselves are read only by src/services/payee-profile-service.ts.
 */

import { bankDetailsSchema, type BankDetails } from "./constants";

/** The part of a saved profile a link holder is shown. Never a full number. */
export interface SavedDetailsSummary {
  /** Passport details on file, or null when they are incomplete. */
  identity: {
    /** The name as on the passport: shown in full, so a wrong person's details are noticed. */
    fullName: string;
    nationality: string;
    /** The last characters of the passport number. */
    passportEnding: string;
    /** A passport copy is on file, so this claim needs no new upload. */
    passportCopyOnFile: boolean;
  } | null;
  /** Bank details on file, or null when there are none that would pass the form's own check. */
  bank: {
    beneficiaryName: string;
    bankName: string;
    /** The last characters of the IBAN, or of the account number when there is no IBAN. */
    accountEnding: string;
  } | null;
  /** When the details were last saved (ISO). */
  updatedAt: string;
}

/** The columns of a PayeeProfile the summary is made from. */
export interface SavedDetailsSource {
  fullName: string | null;
  nationality: string | null;
  passportNumber: string | null;
  bankDetails: unknown;
  passportUrl: string | null;
  updatedAt: Date;
}

/**
 * The tail of a number, for "ending 4321". At most `keep` characters and never
 * more than half of it, so a short number is not given away whole.
 */
export function endingOf(value: string, keep: number): string {
  const compact = value.replace(/[^0-9a-z]/gi, "");
  const shown = Math.min(keep, Math.floor(compact.length / 2));
  return shown > 0 ? compact.slice(-shown).toUpperCase() : "";
}

/** Saved bank details that still pass the form's own check, or null. */
export function readSavedBankDetails(value: unknown): BankDetails | null {
  // Stored optionals are null; the form's schema takes "" or absent.
  const withoutNulls =
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null))
      : value;
  const parsed = bankDetailsSchema.safeParse(withoutNulls);
  return parsed.success ? parsed.data : null;
}

/** Words that join a name without being one: never enough to say two names are the same. */
const NAME_PARTICLES = new Set(["al", "el", "bin", "ibn", "abu", "abd", "de", "da", "di", "du", "la", "le", "van", "von", "der", "den", "dr", "mr", "mrs", "ms", "prof"]);

/**
 * The words of a name, for comparing: letters only, without accents, lower
 * case, particles dropped, and a joined "al"/"el" taken off so "Al-Hashmi"
 * and "ALHASHMI" are one name.
 */
function nameTokens(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((t) => t.length >= 2 && !NAME_PARTICLES.has(t))
    .map((t) => t.replace(/^(al|el)(?=.{4,})/, ""));
}

/**
 * Whether details saved under an address belong to THIS speaker. One address
 * is sometimes used for two people (an assistant's mailbox: on production, 4
 * of 52 addresses with more than one speaker record carried different
 * surnames), and their bank details must never be offered to each other.
 *
 * A given name AND a family name must both be found in the name on file. One
 * shared word is not enough (review of ba1a91f6c): two doctors on one mailbox
 * who share a given name, or a family name, are two people. A name the rule
 * cannot read (an initial only, a non-Latin script) is refused, which costs
 * that person the full form and nothing else.
 */
export function savedNameMatchesSpeaker(
  speaker: { firstName: string; lastName: string },
  savedFullName: string | null,
): boolean {
  if (!savedFullName) return false;
  const saved = new Set(nameTokens(savedFullName));
  const found = (name: string) => nameTokens(name).some((t) => saved.has(t));
  return found(speaker.firstName) && found(speaker.lastName);
}

/** The summary a form may show, or null when nothing on file is usable. */
export function summariseSavedDetails(profile: SavedDetailsSource): SavedDetailsSummary | null {
  const fullName = profile.fullName?.trim();
  const nationality = profile.nationality?.trim();
  const passportNumber = profile.passportNumber?.trim();
  const identity =
    fullName && nationality && passportNumber
      ? {
          fullName,
          nationality,
          passportEnding: endingOf(passportNumber, 3),
          passportCopyOnFile: Boolean(profile.passportUrl),
        }
      : null;
  const savedBank = readSavedBankDetails(profile.bankDetails);
  const bank = savedBank
    ? {
        beneficiaryName: savedBank.beneficiaryName,
        bankName: savedBank.bankName,
        accountEnding: endingOf(savedBank.iban?.trim() || savedBank.accountNumber?.trim() || "", 4),
      }
    : null;
  if (!identity && !bank) return null;
  return { identity, bank, updatedAt: profile.updatedAt.toISOString() };
}
