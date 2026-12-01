/**
 * What a reimbursement form may show of the details a person gave before
 * (Dec 1, 2026): a summary with the numbers masked, offered only to the
 * person they belong to.
 */
import { describe, it, expect } from "vitest";
import {
  endingOf,
  readSavedBankDetails,
  savedNameMatchesSpeaker,
  summariseSavedDetails,
} from "@/lib/reimbursement/saved-details";
import { reimbursementSubmitInputSchema } from "@/lib/reimbursement/constants";

const profile = (over: Record<string, unknown> = {}) => ({
  fullName: "JANE MARY DOE",
  nationality: "American",
  passportNumber: "P1234567",
  bankDetails: {
    beneficiaryName: "Jane Doe",
    beneficiaryAddress: null,
    bankName: "Chase Bank",
    bankAddress: null,
    bankCountry: null,
    accountNumber: null,
    iban: "AE07 0331 2345 6789 0123 456",
    swift: "CHASUS33",
    routingNumber: null,
    sortCode: null,
    intermediaryBank: null,
  },
  passportUrl: "/uploads/reimbursements/payee/org1/p.pdf",
  updatedAt: new Date("2026-06-01T00:00:00.000Z"),
  ...over,
});

describe("endingOf", () => {
  it("keeps the last characters, ignoring spaces and dashes", () => {
    expect(endingOf("AE07 0331 2345 6789 0123 456", 4)).toBe("3456");
    expect(endingOf("p-1234567", 3)).toBe("567");
  });

  it("never shows more than half of a short number", () => {
    expect(endingOf("1234", 4)).toBe("34");
    expect(endingOf("123", 3)).toBe("3");
    expect(endingOf("1", 3)).toBe("");
    expect(endingOf("", 4)).toBe("");
  });
});

describe("summariseSavedDetails", () => {
  it("masks the passport and account numbers and shows the names in full", () => {
    const summary = summariseSavedDetails(profile());
    expect(summary).toEqual({
      identity: { fullName: "JANE MARY DOE", nationality: "American", passportEnding: "567", passportCopyOnFile: true },
      bank: { beneficiaryName: "Jane Doe", bankName: "Chase Bank", accountEnding: "3456" },
      updatedAt: "2026-06-01T00:00:00.000Z",
    });
    const sent = JSON.stringify(summary);
    expect(sent).not.toContain("P1234567");
    expect(sent).not.toContain("0331");
    expect(sent).not.toContain("CHASUS33");
  });

  it("falls back to the account number when there is no IBAN", () => {
    const bankDetails = { ...profile().bankDetails, iban: null, accountNumber: "0012345678" };
    expect(summariseSavedDetails(profile({ bankDetails }))?.bank?.accountEnding).toBe("5678");
  });

  it("gives each part only when it is complete", () => {
    expect(summariseSavedDetails(profile({ passportNumber: null }))?.identity).toBeNull();
    expect(summariseSavedDetails(profile({ nationality: "  " }))?.identity).toBeNull();
    expect(summariseSavedDetails(profile({ bankDetails: null }))?.bank).toBeNull();
    // Bank details that would not pass the form's own check are not offered.
    expect(summariseSavedDetails(profile({ bankDetails: { beneficiaryName: "Jane Doe", bankName: "Chase" } }))?.bank).toBeNull();
    expect(summariseSavedDetails(profile({ passportUrl: null }))?.identity?.passportCopyOnFile).toBe(false);
  });

  it("is null when nothing on file is usable", () => {
    expect(summariseSavedDetails(profile({ fullName: null, bankDetails: null }))).toBeNull();
  });
});

describe("readSavedBankDetails", () => {
  it("reads stored details whose optional fields are null", () => {
    expect(readSavedBankDetails(profile().bankDetails)).toMatchObject({ bankName: "Chase Bank", swift: "CHASUS33" });
  });

  it("is null for anything that is not complete bank details", () => {
    expect(readSavedBankDetails(null)).toBeNull();
    expect(readSavedBankDetails("x")).toBeNull();
    expect(readSavedBankDetails([])).toBeNull();
    expect(readSavedBankDetails({ beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33" })).toBeNull();
  });
});

describe("savedNameMatchesSpeaker", () => {
  const jane = { firstName: "Jane", lastName: "Doe" };

  it("matches a passport name that is longer, upper case, accented or reordered", () => {
    expect(savedNameMatchesSpeaker(jane, "DOE JANE MARY")).toBe(true);
    expect(savedNameMatchesSpeaker({ firstName: "José", lastName: "Núñez" }, "NUNEZ GARCIA, JOSE")).toBe(true);
    expect(savedNameMatchesSpeaker({ firstName: "Ahmed", lastName: "Al-Hashmi" }, "AHMED MOHAMED ALHASHMI")).toBe(true);
    expect(savedNameMatchesSpeaker({ firstName: "Ahmed", lastName: "Alhashmi" }, "AHMED AL HASHMI")).toBe(true);
    expect(savedNameMatchesSpeaker({ firstName: "Wei", lastName: "Li" }, "LI WEI")).toBe(true);
  });

  it("refuses another person's details on the same address", () => {
    expect(savedNameMatchesSpeaker(jane, "MOHAMED ALI HASSAN")).toBe(false);
    expect(savedNameMatchesSpeaker(jane, null)).toBe(false);
    expect(savedNameMatchesSpeaker(jane, "")).toBe(false);
  });

  it("one shared word is not enough: a given name AND a family name must both be found (review of ba1a91f6c)", () => {
    // Two doctors on one assistant's mailbox who share a given name.
    expect(savedNameMatchesSpeaker({ firstName: "Mohamed", lastName: "Hassan" }, "MOHAMED ALI SALEH")).toBe(false);
    // A given name that is the other person's family name.
    expect(savedNameMatchesSpeaker({ firstName: "Ali", lastName: "Khan" }, "FATIMA ALI HUSSAIN")).toBe(false);
    // Two people of one family.
    expect(savedNameMatchesSpeaker({ firstName: "Sara", lastName: "Khan" }, "IMRAN KHAN")).toBe(false);
  });

  it("particles and titles never make a match, and a name it cannot read is refused", () => {
    expect(savedNameMatchesSpeaker({ firstName: "Jan", lastName: "van der Berg" }, "PIET VAN DER MERWE")).toBe(false);
    expect(savedNameMatchesSpeaker({ firstName: "Dr", lastName: "Doe" }, "DR JOHN DOE")).toBe(false);
    expect(savedNameMatchesSpeaker({ firstName: "J.", lastName: "Doe" }, "JANE DOE")).toBe(false);
    expect(savedNameMatchesSpeaker({ firstName: "محمد", lastName: "علي" }, "MOHAMED ALI")).toBe(false);
  });
});

describe("reimbursementSubmitInputSchema", () => {
  const base = {
    country: "United States",
    roleAtEvent: "Speaker",
    claimLines: [],
    signedName: "Jane Doe",
    declarationAccepted: true,
  };
  const identity = { fullName: "Jane Doe", nationality: "American", passportNumber: "P1234567" };
  const bankDetails = { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678" };

  it("takes the whole form as before", () => {
    expect(reimbursementSubmitInputSchema.safeParse({ ...base, ...identity, bankDetails }).success).toBe(true);
  });

  it("takes a form with either part left to the details on file", () => {
    expect(reimbursementSubmitInputSchema.safeParse({ ...base, useSavedIdentity: true, useSavedBank: true }).success).toBe(true);
    expect(reimbursementSubmitInputSchema.safeParse({ ...base, useSavedIdentity: true, bankDetails }).success).toBe(true);
    expect(reimbursementSubmitInputSchema.safeParse({ ...base, ...identity, useSavedBank: true }).success).toBe(true);
  });

  it("names the missing field when a part is neither sent nor left to the file", () => {
    const noBank = reimbursementSubmitInputSchema.safeParse({ ...base, ...identity });
    expect(noBank.success).toBe(false);
    expect(noBank.error?.flatten().fieldErrors).toHaveProperty("bankDetails");

    const noPassport = reimbursementSubmitInputSchema.safeParse({ ...base, fullName: "Jane Doe", nationality: "American", bankDetails });
    expect(noPassport.error?.flatten().fieldErrors).toHaveProperty("passportNumber");
  });

  it("refuses a typed passport number that looks like a stored encrypted value", () => {
    // It would be taken for one, read as unreadable for ever and never converted.
    const looksSealed = reimbursementSubmitInputSchema.safeParse({ ...base, ...identity, passportNumber: "enc:v1:abc.def.ghi", bankDetails });
    expect(looksSealed.error?.flatten().fieldErrors).toHaveProperty("passportNumber");
    expect(reimbursementSubmitInputSchema.safeParse({ ...base, ...identity, passportNumber: "ENC:whatever", bankDetails }).success).toBe(false);
  });

  it("still checks a part that IS sent", () => {
    const short = reimbursementSubmitInputSchema.safeParse({ ...base, ...identity, passportNumber: "P", bankDetails });
    expect(short.error?.flatten().fieldErrors).toHaveProperty("passportNumber");
    const noAccount = reimbursementSubmitInputSchema.safeParse({
      ...base,
      ...identity,
      bankDetails: { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33" },
    });
    expect(noAccount.success).toBe(false);
  });
});
