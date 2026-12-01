/**
 * Payee profile service (Dec 1, 2026): the details a person gave on a
 * reimbursement claim, kept for their next one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockDb, mockStorage, mockLogger } = vi.hoisted(() => ({
  mockDb: {
    payeeProfile: { findUnique: vi.fn(), upsert: vi.fn() },
    speakerReimbursementDocument: { create: vi.fn(), delete: vi.fn() },
    speaker: { findFirst: vi.fn() },
    speakerReimbursement: { findMany: vi.fn(), findFirst: vi.fn() },
    auditLog: { create: vi.fn() },
  },
  mockStorage: { readStoredFile: vi.fn(), uploadFile: vi.fn(), deleteStoredFile: vi.fn() },
  mockLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/lib/db", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({ apiLogger: mockLogger }));
vi.mock("@/lib/storage", () => mockStorage);

import {
  attachSavedPassportToClaim,
  discardAttachedPassport,
  hasPayeeRecord,
  loadPayeeAccountView,
  loadSavedDetailsForClaim,
  payeeEmailKey,
  readOwnPassportCopy,
  savedPartsOffered,
  replacePayeePassportFromAccount,
  savePayeeProfileFromClaim,
  updatePayeeProfileFromAccount,
} from "@/services/payee-profile-service";

const BANK = {
  beneficiaryName: "Jane Doe",
  beneficiaryAddress: null,
  bankName: "Chase Bank",
  bankAddress: null,
  bankCountry: null,
  accountNumber: "12345678",
  iban: null,
  swift: "CHASUS33",
  routingNumber: null,
  sortCode: null,
  intermediaryBank: null,
};
const row = (over: Record<string, unknown> = {}) => ({
  id: "pp1",
  fullName: "JANE MARY DOE",
  nationality: "American",
  passportNumber: " P1234567 ",
  country: " United States ",
  bankDetails: BANK,
  passportUrl: "/uploads/reimbursements/payee/org1/p.pdf",
  passportFilename: "passport.pdf",
  passportMimeType: "application/pdf",
  passportSize: 900,
  passportUpdatedAt: new Date("2026-05-30T00:00:00.000Z"),
  updatedAt: new Date("2026-06-01T00:00:00.000Z"),
  ...over,
});
const speaker = { id: "spk1", email: " Jane@Example.com ", firstName: "Jane", lastName: "Doe" };
const PASSPORT = { url: "/uploads/reimbursements/payee/org1/p.pdf", filename: "passport.pdf", mimeType: "application/pdf", size: 900 };
/** A claim nobody has filled in yet. */
const FRESH = { status: "PENDING", passportNumber: null, bankDetails: null, identityFromFile: false, bankFromFile: false };

beforeEach(() => {
  vi.clearAllMocks();
  mockStorage.readStoredFile.mockResolvedValue(Buffer.from("%PDF-bytes"));
  mockStorage.uploadFile.mockImplementation(async (_b: Buffer, name: string, _m: string, dir: string) => `/uploads/${dir}/${name}`);
  mockStorage.deleteStoredFile.mockResolvedValue(undefined);
  mockDb.auditLog.create.mockResolvedValue({});
});

describe("payeeEmailKey", () => {
  it("trims and lower-cases", () => {
    expect(payeeEmailKey("  Jane@Example.COM ")).toBe("jane@example.com");
  });
});

describe("loadSavedDetailsForClaim", () => {
  it("looks the profile up by organisation and the lower-cased address the link went to", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(row());
    await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: FRESH });
    expect(mockDb.payeeProfile.findUnique.mock.calls[0][0].where).toEqual({
      organizationId_email: { organizationId: "org1", email: "jane@example.com" },
    });
  });

  it("returns the masked summary for the form and the full values for the server", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(row());
    const saved = await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: FRESH });
    expect(saved?.summary.identity).toEqual({ fullName: "JANE MARY DOE", nationality: "American", passportEnding: "567", passportCopyOnFile: true });
    expect(saved?.summary.bank).toEqual({ beneficiaryName: "Jane Doe", bankName: "Chase Bank", accountEnding: "5678" });
    expect(JSON.stringify(saved?.summary)).not.toContain("P1234567");
    expect(saved?.identity).toEqual({ fullName: "JANE MARY DOE", nationality: "American", passportNumber: "P1234567" });
    expect(saved?.bank).toMatchObject({ bankName: "Chase Bank", accountNumber: "12345678", swift: "CHASUS33" });
    expect(saved?.passport).toEqual(PASSPORT);
    expect(saved?.country).toBe("United States");
  });

  it("is null when there is no profile, or nothing usable on it", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    expect(await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: FRESH })).toBeNull();
    mockDb.payeeProfile.findUnique.mockResolvedValue(row({ fullName: null, bankDetails: null }));
    expect(await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: FRESH })).toBeNull();
  });

  it("offers nothing to a differently named speaker on the same address, and says so in the log", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(row());
    const other = { id: "spk2", email: "jane@example.com", firstName: "Mohamed", lastName: "Hassan" };
    expect(await loadSavedDetailsForClaim({ organizationId: "org1", speaker: other, claim: FRESH })).toBeNull();
    expect(mockLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "payee-profile:name-mismatch-not-offered", profileId: "pp1", speakerId: "spk2" }),
    );
  });

  it("matches a bank-only profile by the beneficiary's name", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(row({ fullName: null, passportNumber: null }));
    const saved = await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: FRESH });
    expect(saved?.identity).toBeNull();
    expect(saved?.bank).not.toBeNull();
    // No passport details on file, so the copy is not offered either.
    expect(saved?.passport).toBeNull();
  });

  it("tells the form no copy is on file when the stored copy is incomplete", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(row({ passportMimeType: null }));
    const saved = await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: FRESH });
    expect(saved?.passport).toBeNull();
    expect(saved?.summary.identity?.passportCopyOnFile).toBe(false);
  });
});

describe("which parts a claim may take from the file (review of ba1a91f6c)", () => {
  const typed = { ...FRESH, passportNumber: "P999", bankDetails: { bankName: "X" } };

  it("a claim not yet filled in may take both; a submitted claim nothing", () => {
    expect(savedPartsOffered(FRESH)).toEqual({ identity: true, bank: true });
    expect(savedPartsOffered({ ...FRESH, status: "SUBMITTED" })).toEqual({ identity: false, bank: false });
  });

  it("a reopened claim may take again only the part it took from the file before", () => {
    expect(savedPartsOffered(typed)).toEqual({ identity: false, bank: false });
    expect(savedPartsOffered({ ...typed, identityFromFile: true })).toEqual({ identity: true, bank: false });
    expect(savedPartsOffered({ ...typed, bankFromFile: true })).toEqual({ identity: false, bank: true });
  });

  it("the service gives only the offered part, in the values AND in the summary the form is shown", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(row());
    const saved = await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: { ...typed, bankFromFile: true } });
    expect(saved?.identity).toBeNull();
    expect(saved?.passport).toBeNull();
    expect(saved?.summary.identity).toBeNull();
    expect(saved?.bank).not.toBeNull();
    expect(saved?.summary.bank).toEqual({ beneficiaryName: "Jane Doe", bankName: "Chase Bank", accountEnding: "5678" });
  });

  it("does not even read the profile for a claim that may use none of it", async () => {
    expect(await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: typed })).toBeNull();
    expect(await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: { ...FRESH, status: "SUBMITTED" } })).toBeNull();
    expect(mockDb.payeeProfile.findUnique).not.toHaveBeenCalled();
  });
});

describe("attachSavedPassportToClaim", () => {
  const input = { organizationId: "org1", eventId: "evt1", reimbursementId: "reimb1", passport: PASSPORT };

  it("gives the claim its OWN copy of the file, as a PASSPORT document", async () => {
    mockDb.speakerReimbursementDocument.create.mockResolvedValue({ id: "doc9", url: "/uploads/reimbursements/evt1/x.pdf" });
    const result = await attachSavedPassportToClaim(input);
    expect(result).toEqual({ ok: true, document: { id: "doc9", url: "/uploads/reimbursements/evt1/x.pdf" } });
    // The row comes back as the form lists a document, with its stored path for a take-back.
    expect(mockDb.speakerReimbursementDocument.create.mock.calls[0][0].select).toEqual({ id: true, kind: true, filename: true, size: true, url: true });

    expect(mockStorage.readStoredFile).toHaveBeenCalledWith(PASSPORT.url, "/uploads/reimbursements/");
    const [, name, mime, dir] = mockStorage.uploadFile.mock.calls[0];
    expect(name).toMatch(/^[0-9a-f-]{36}\.pdf$/);
    expect(mime).toBe("application/pdf");
    expect(dir).toBe("reimbursements/evt1");

    const data = mockDb.speakerReimbursementDocument.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ reimbursementId: "reimb1", organizationId: "org1", kind: "PASSPORT", filename: "passport.pdf", mimeType: "application/pdf" });
    // A new file, never a second row on the profile's own.
    expect(data.url).not.toBe(PASSPORT.url);
  });

  it("answers PASSPORT_COPY_FAILED, and logs, when the file cannot be read", async () => {
    mockStorage.readStoredFile.mockRejectedValue(new Error("gone"));
    expect(await attachSavedPassportToClaim(input)).toMatchObject({ ok: false, code: "PASSPORT_COPY_FAILED" });
    expect(mockDb.speakerReimbursementDocument.create).not.toHaveBeenCalled();
    expect(mockLogger.error).toHaveBeenCalledWith(expect.objectContaining({ msg: "payee-profile:passport-copy-to-claim-failed" }));
  });

  it("refuses a file type the form does not take", async () => {
    const result = await attachSavedPassportToClaim({ ...input, passport: { ...PASSPORT, mimeType: "text/html" } });
    expect(result.ok).toBe(false);
    expect(mockStorage.uploadFile).not.toHaveBeenCalled();
  });
});

describe("discardAttachedPassport", () => {
  it("removes the row and its file, and never throws", async () => {
    await discardAttachedPassport({ id: "doc9", url: "/uploads/reimbursements/evt1/x.pdf" });
    expect(mockDb.speakerReimbursementDocument.delete).toHaveBeenCalledWith({ where: { id: "doc9" } });
    expect(mockStorage.deleteStoredFile).toHaveBeenCalledWith("/uploads/reimbursements/evt1/x.pdf", "/uploads/reimbursements/");

    mockDb.speakerReimbursementDocument.delete.mockRejectedValue(new Error("gone"));
    await expect(discardAttachedPassport({ id: "doc9", url: "/u" })).resolves.toBeUndefined();
    expect(mockLogger.error).toHaveBeenCalled();
  });
});

describe("savePayeeProfileFromClaim", () => {
  const input = {
    organizationId: "org1",
    email: " Jane@Example.com ",
    reimbursementId: "reimb1",
    fullName: "JANE MARY DOE",
    nationality: "American",
    passportNumber: "P1234567",
    country: "United States",
    bankDetails: BANK,
    newPassport: null,
    resubmission: false,
  };
  const claimPassport = { url: "/uploads/reimbursements/evt1/claim.pdf", filename: "new-passport.pdf", mimeType: "application/pdf", size: 5 };

  it("creates the profile on the lower-cased address, marked as written by a claim", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1", passportUrl: null });

    expect(await savePayeeProfileFromClaim(input)).toEqual({ ok: true, profileId: "pp1", passportSaved: false });
    const call = mockDb.payeeProfile.upsert.mock.calls[0][0];
    expect(call.where).toEqual({ organizationId_email: { organizationId: "org1", email: "jane@example.com" } });
    expect(call.create).toMatchObject({
      organizationId: "org1",
      email: "jane@example.com",
      fullName: "JANE MARY DOE",
      passportNumber: "P1234567",
      country: "United States",
      bankDetails: BANK,
      updatedVia: "CLAIM",
      sourceReimbursementId: "reimb1",
    });
  });

  it("leaves the passport copy on file alone when the claim reused it", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue({ passportUrl: PASSPORT.url });
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1", passportUrl: PASSPORT.url });

    await savePayeeProfileFromClaim(input);
    expect(mockDb.payeeProfile.upsert.mock.calls[0][0].update).not.toHaveProperty("passportUrl");
    expect(mockStorage.uploadFile).not.toHaveBeenCalled();
    expect(mockStorage.deleteStoredFile).not.toHaveBeenCalled();
  });

  it("copies a passport uploaded on the claim into the profile's own folder and deletes the copy it replaces", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue({ passportUrl: PASSPORT.url });
    mockDb.payeeProfile.upsert.mockImplementation(async (args: { update: { passportUrl: string } }) => ({ id: "pp1", passportUrl: args.update.passportUrl }));

    const result = await savePayeeProfileFromClaim({ ...input, newPassport: claimPassport });
    expect(result).toMatchObject({ ok: true, passportSaved: true });

    expect(mockStorage.readStoredFile).toHaveBeenCalledWith(claimPassport.url, "/uploads/reimbursements/");
    expect(mockStorage.uploadFile.mock.calls[0][3]).toBe("reimbursements/payee/org1");
    const update = mockDb.payeeProfile.upsert.mock.calls[0][0].update;
    expect(update.passportUrl).toMatch(/^\/uploads\/reimbursements\/payee\/org1\/[0-9a-f-]{36}\.pdf$/);
    expect(update.passportFilename).toBe("new-passport.pdf");
    expect(update.passportUpdatedAt).toBeInstanceOf(Date);
    // The profile's OLD file goes; the claim's own file is never touched.
    expect(mockStorage.deleteStoredFile).toHaveBeenCalledTimes(1);
    expect(mockStorage.deleteStoredFile).toHaveBeenCalledWith(PASSPORT.url, "/uploads/reimbursements/");
  });

  it("keeps the details and drops the older copy when a new passport cannot be copied", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue({ passportUrl: PASSPORT.url });
    mockStorage.readStoredFile.mockRejectedValue(new Error("gone"));
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1", passportUrl: null });

    const result = await savePayeeProfileFromClaim({ ...input, newPassport: claimPassport });
    expect(result).toEqual({ ok: true, profileId: "pp1", passportSaved: false });
    const update = mockDb.payeeProfile.upsert.mock.calls[0][0].update;
    expect(update).toMatchObject({ passportNumber: "P1234567", passportUrl: null, passportFilename: null, passportUpdatedAt: null });
    expect(mockLogger.error).toHaveBeenCalledWith(expect.objectContaining({ msg: "payee-profile:passport-copy-to-profile-failed" }));
    // An older copy beside a newer number would be wrong: it is removed.
    expect(mockStorage.deleteStoredFile).toHaveBeenCalledWith(PASSPORT.url, "/uploads/reimbursements/");
  });

  it("a reopened claim sent in again does not overwrite details written since by another claim or by the person", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue({ id: "pp1", passportUrl: PASSPORT.url, sourceReimbursementId: "newer-claim" });
    const result = await savePayeeProfileFromClaim({ ...input, resubmission: true, newPassport: claimPassport });
    expect(result).toEqual({ ok: true, profileId: "pp1", passportSaved: false, skipped: "NEWER_DETAILS_ON_FILE" });
    expect(mockDb.payeeProfile.upsert).not.toHaveBeenCalled();
    expect(mockStorage.uploadFile).not.toHaveBeenCalled();
    expect(mockStorage.deleteStoredFile).not.toHaveBeenCalled();

    // Written from My account (no source claim): left alone too.
    mockDb.payeeProfile.findUnique.mockResolvedValue({ id: "pp1", passportUrl: null, sourceReimbursementId: null });
    expect(await savePayeeProfileFromClaim({ ...input, resubmission: true })).toMatchObject({ skipped: "NEWER_DETAILS_ON_FILE" });
    expect(mockDb.payeeProfile.upsert).not.toHaveBeenCalled();
  });

  it("a reopened claim sent in again DOES correct a profile it wrote itself, or make one where there is none", async () => {
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1", passportUrl: null });
    mockDb.payeeProfile.findUnique.mockResolvedValue({ id: "pp1", passportUrl: null, sourceReimbursementId: "reimb1" });
    expect(await savePayeeProfileFromClaim({ ...input, resubmission: true })).toEqual({ ok: true, profileId: "pp1", passportSaved: false });
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    expect(await savePayeeProfileFromClaim({ ...input, resubmission: true })).toMatchObject({ ok: true });
    expect(mockDb.payeeProfile.upsert).toHaveBeenCalledTimes(2);
  });

  it("never throws: a failed write is an error value and a log line", async () => {
    mockDb.payeeProfile.findUnique.mockRejectedValue(new Error("db down"));
    expect(await savePayeeProfileFromClaim(input)).toMatchObject({ ok: false, code: "UNKNOWN" });
    expect(mockLogger.error).toHaveBeenCalledWith(expect.objectContaining({ msg: "payee-profile:save-from-claim-failed", reimbursementId: "reimb1" }));
  });

  it("logs the save without any of the details", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1", passportUrl: null });
    await savePayeeProfileFromClaim(input);
    const logged = JSON.stringify(mockLogger.info.mock.calls);
    expect(logged).toContain("payee-profile:saved-from-claim");
    expect(logged).not.toContain("P1234567");
    expect(logged).not.toContain("12345678");
    expect(logged).not.toContain("jane@example.com");
  });
});

describe("hasPayeeRecord: who My reimbursements applies to (review of 99598563e)", () => {
  const account = { organizationId: "org1", userId: "u1", email: " Jane@Example.com ", confirmed: true };

  it("a claim, or details on file, and nothing else: being a speaker is not enough", async () => {
    // Every abstract author is a speaker record. With no claim and no profile, the page is not theirs.
    mockDb.speakerReimbursement.findFirst.mockResolvedValue(null);
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    expect(await hasPayeeRecord(account)).toBe(false);
    expect(mockDb.speaker.findFirst).not.toHaveBeenCalled();

    mockDb.speakerReimbursement.findFirst.mockResolvedValue({ id: "reimb1" });
    expect(await hasPayeeRecord(account)).toBe(true);

    mockDb.speakerReimbursement.findFirst.mockResolvedValue(null);
    mockDb.payeeProfile.findUnique.mockResolvedValue({ id: "pp1" });
    expect(await hasPayeeRecord(account)).toBe(true);
  });

  it("a confirmed account counts claims on speaker records linked to it or on its proven address, in this organisation", async () => {
    mockDb.speakerReimbursement.findFirst.mockResolvedValue(null);
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    await hasPayeeRecord(account);
    expect(mockDb.speakerReimbursement.findFirst.mock.calls[0][0].where).toEqual({
      organizationId: "org1",
      speaker: { OR: [{ userId: "u1" }, { email: { equals: "jane@example.com", mode: "insensitive" } }] },
    });
    expect(mockDb.payeeProfile.findUnique.mock.calls[0][0].where).toEqual({ organizationId_email: { organizationId: "org1", email: "jane@example.com" } });
  });

  it("an account that has NOT proven its address is answered from its own linked speaker record only, never from the address", async () => {
    mockDb.speakerReimbursement.findFirst.mockResolvedValue({ id: "reimb1" });
    expect(await hasPayeeRecord({ ...account, confirmed: false })).toBe(true);
    expect(mockDb.speakerReimbursement.findFirst.mock.calls[0][0].where).toEqual({ organizationId: "org1", speaker: { userId: "u1" } });
    // What is kept under the address is not even looked at.
    expect(mockDb.payeeProfile.findUnique).not.toHaveBeenCalled();

    mockDb.speakerReimbursement.findFirst.mockResolvedValue(null);
    expect(await hasPayeeRecord({ ...account, confirmed: false })).toBe(false);
  });

  it("reads ids only: it runs for every signed-in person and never opens an encrypted value", async () => {
    mockDb.speakerReimbursement.findFirst.mockResolvedValue(null);
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    await hasPayeeRecord(account);
    expect(mockDb.speakerReimbursement.findFirst.mock.calls[0][0].select).toEqual({ id: true });
    expect(mockDb.payeeProfile.findUnique.mock.calls[0][0].select).toEqual({ id: true });
  });
});

describe("loadPayeeAccountView (My reimbursements)", () => {
  const account = { organizationId: "org1", userId: "u1", email: " Jane@Example.com ", confirmed: true };
  const claim = (over: Record<string, unknown> = {}) => ({
    id: "reimb1",
    token: "tok123",
    status: "PENDING",
    submittedAt: null,
    event: { name: "ESH Monthly", slug: "esh-monthly", startDate: new Date("2027-01-10T00:00:00.000Z") },
    speaker: { honorariumAmount: 1500, honorariumCurrency: "USD" },
    ...over,
  });

  it("an account that has NOT proven its address is told nothing kept under that address", async () => {
    mockDb.speakerReimbursement.findFirst.mockResolvedValue({ id: "reimb1" });
    expect(await loadPayeeAccountView({ ...account, confirmed: false })).toEqual({ available: true, confirmed: false });
    expect(mockDb.payeeProfile.findUnique).not.toHaveBeenCalled();
    expect(mockDb.speakerReimbursement.findMany).not.toHaveBeenCalled();

    mockDb.speakerReimbursement.findFirst.mockResolvedValue(null);
    expect(await loadPayeeAccountView({ ...account, confirmed: false })).toEqual({ available: false });
  });

  it("is not available to a speaker with no claim and nothing on file: the same answer the link is given", async () => {
    mockDb.speakerReimbursement.findFirst.mockResolvedValue(null);
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    mockDb.speaker.findFirst.mockResolvedValue({ id: "spk1" });
    expect(await loadPayeeAccountView(account)).toEqual({ available: false });
    expect(mockDb.speakerReimbursement.findMany).not.toHaveBeenCalled();
  });

  it("gives a confirmed account its own details in full and its claims with the link to each form", async () => {
    mockDb.speakerReimbursement.findFirst.mockResolvedValue({ id: "reimb1" });
    mockDb.payeeProfile.findUnique.mockResolvedValue(row());
    mockDb.speakerReimbursement.findMany.mockResolvedValue([claim(), claim({ id: "reimb0", token: "tok000", status: "SUBMITTED", submittedAt: new Date("2026-06-01T00:00:00.000Z"), speaker: { honorariumAmount: null, honorariumCurrency: null } })]);

    const view = await loadPayeeAccountView(account);
    expect(view).toMatchObject({ available: true, confirmed: true });
    if (!view.available || !view.confirmed) throw new Error("unreachable");
    expect(view.profile).toMatchObject({
      fullName: "JANE MARY DOE",
      passportNumber: " P1234567 ",
      country: " United States ",
      passport: { filename: "passport.pdf", updatedAt: "2026-05-30T00:00:00.000Z" },
    });
    // Every bank field is text for the form: a stored null is "".
    expect(view.profile?.bankDetails).toMatchObject({ bankName: "Chase Bank", accountNumber: "12345678", iban: "", intermediaryBank: "" });
    expect(view.claims).toEqual([
      expect.objectContaining({ id: "reimb1", eventName: "ESH Monthly", status: "PENDING", honorarium: "USD 1,500.00", formPath: "/e/esh-monthly/reimbursement/tok123" }),
      expect.objectContaining({ id: "reimb0", status: "SUBMITTED", honorarium: null, submittedAt: "2026-06-01T00:00:00.000Z" }),
    ]);

    // The claims listed are on the same speaker records the rule counted.
    expect(mockDb.speakerReimbursement.findMany.mock.calls[0][0].where).toEqual(mockDb.speakerReimbursement.findFirst.mock.calls[0][0].where);
  });

  it("is available to someone invited to claim who has nothing on file yet: their claim, and an empty form", async () => {
    mockDb.speakerReimbursement.findFirst.mockResolvedValue({ id: "reimb1" });
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    mockDb.speakerReimbursement.findMany.mockResolvedValue([claim()]);
    expect(await loadPayeeAccountView(account)).toMatchObject({ available: true, confirmed: true, detailsUnavailable: false, profile: null, claims: [expect.objectContaining({ id: "reimb1" })] });
  });
});

describe("updatePayeeProfileFromAccount", () => {
  const input = {
    organizationId: "org1",
    email: " Jane@Example.com ",
    userId: "u1",
    ipAddress: "127.0.0.1",
    details: {
      fullName: " JANE MARY DOE ",
      nationality: "American",
      passportNumber: "P7654321",
      country: "",
      bankDetails: { beneficiaryName: "Jane Doe", bankName: " Chase Bank ", swift: "CHASUS33", accountNumber: "12345678", iban: "" },
    },
  };

  it("saves the trimmed details in the stored shape, marked as written from the account", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue({ fullName: "JANE MARY DOE", nationality: "American", passportNumber: "P1234567", country: null, bankDetails: BANK });
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1" });

    const result = await updatePayeeProfileFromAccount(input);
    expect(result).toEqual({ ok: true, profileId: "pp1", created: false, changed: ["passportNumber"], passportCopyRemoved: false });
    const call = mockDb.payeeProfile.upsert.mock.calls[0][0];
    expect(call.where).toEqual({ organizationId_email: { organizationId: "org1", email: "jane@example.com" } });
    expect(call.update).toMatchObject({ fullName: "JANE MARY DOE", passportNumber: "P7654321", country: null, bankDetails: BANK, updatedVia: "ACCOUNT", sourceReimbursementId: null });
    // The passport copy is not this door's to touch.
    expect(call.update).not.toHaveProperty("passportUrl");
  });

  it("saving the same bank details again is not a change, whatever order the database returns their keys in", async () => {
    const reordered = { swift: "CHASUS33", iban: null, bankName: "Chase Bank", accountNumber: "12345678", beneficiaryName: "Jane Doe", sortCode: null, bankAddress: null, bankCountry: null, routingNumber: null, intermediaryBank: null, beneficiaryAddress: null };
    mockDb.payeeProfile.findUnique.mockResolvedValue({ fullName: "JANE MARY DOE", nationality: "American", passportNumber: "P7654321", country: null, bankDetails: reordered, passportUrl: null });
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1" });
    expect(await updatePayeeProfileFromAccount(input)).toMatchObject({ ok: true, changed: [] });

    mockDb.payeeProfile.findUnique.mockResolvedValue({ fullName: "JANE MARY DOE", nationality: "American", passportNumber: "P7654321", country: null, bankDetails: { ...reordered, bankName: "Another Bank" }, passportUrl: null });
    expect(await updatePayeeProfileFromAccount(input)).toMatchObject({ ok: true, changed: ["bankDetails"] });
  });

  it("a changed passport number takes the copy of the OLD passport off the file", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue({ fullName: "JANE MARY DOE", nationality: "American", passportNumber: "P1234567", country: null, bankDetails: BANK, passportUrl: PASSPORT.url });
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1" });

    const result = await updatePayeeProfileFromAccount(input);
    if (!result.ok) throw new Error("unreachable");
    expect(result.passportCopyRemoved).toBe(true);
    expect(mockDb.payeeProfile.upsert.mock.calls[0][0].update).toMatchObject({ passportNumber: "P7654321", passportUrl: null, passportFilename: null, passportUpdatedAt: null });
    expect(mockStorage.deleteStoredFile).toHaveBeenCalledWith(PASSPORT.url, "/uploads/reimbursements/");
  });

  it("an unchanged passport number keeps the copy on file", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue({ fullName: "X", nationality: "American", passportNumber: "P7654321", country: null, bankDetails: BANK, passportUrl: PASSPORT.url });
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1" });

    expect(await updatePayeeProfileFromAccount(input)).toMatchObject({ ok: true, passportCopyRemoved: false });
    expect(mockDb.payeeProfile.upsert.mock.calls[0][0].update).not.toHaveProperty("passportUrl");
    expect(mockStorage.deleteStoredFile).not.toHaveBeenCalled();
  });

  it("audits and logs WHICH fields changed, never a value", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1" });
    await updatePayeeProfileFromAccount(input);

    const audit = mockDb.auditLog.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ organizationId: "org1", userId: "u1", action: "UPDATE", entityType: "PAYEE_PROFILE", entityId: "pp1", ipAddress: "127.0.0.1" });
    expect(audit.changes).toEqual({ source: "rest", via: "ACCOUNT", fields: ["fullName", "nationality", "passportNumber", "bankDetails"], created: true });
    const written = JSON.stringify([mockDb.auditLog.create.mock.calls, mockLogger.info.mock.calls]);
    expect(written).not.toContain("P7654321");
    expect(written).not.toContain("12345678");
    expect(written).not.toContain("CHASUS33");
  });

  it("a failed audit row never fails the save", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1" });
    mockDb.auditLog.create.mockRejectedValue(new Error("audit down"));
    await expect(updatePayeeProfileFromAccount(input)).resolves.toMatchObject({ ok: true });
    expect(mockLogger.error).toHaveBeenCalledWith(expect.objectContaining({ msg: "payee-profile:audit-failed" }));
  });
});

describe("replacePayeePassportFromAccount", () => {
  const input = {
    organizationId: "org1",
    email: "Jane@Example.com",
    userId: "u1",
    ipAddress: null,
    file: { bytes: Buffer.from("%PDF-new"), filename: "new.pdf", mimeType: "application/pdf" },
  };

  it("stores the new copy in the profile's own folder and deletes the one it replaces", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue({ passportUrl: PASSPORT.url });
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1" });

    const result = await replacePayeePassportFromAccount(input);
    expect(result).toMatchObject({ ok: true, passport: { filename: "new.pdf" } });
    expect(mockStorage.uploadFile.mock.calls[0][3]).toBe("reimbursements/payee/org1");
    const update = mockDb.payeeProfile.upsert.mock.calls[0][0].update;
    expect(update.passportUrl).toMatch(/^\/uploads\/reimbursements\/payee\/org1\/[0-9a-f-]{36}\.pdf$/);
    expect(update).toMatchObject({ passportFilename: "new.pdf", passportMimeType: "application/pdf", passportSize: 8, updatedVia: "ACCOUNT" });
    // The details themselves are left as they are.
    expect(update).not.toHaveProperty("bankDetails");
    expect(mockStorage.deleteStoredFile).toHaveBeenCalledWith(PASSPORT.url, "/uploads/reimbursements/");
    expect(mockDb.auditLog.create.mock.calls[0][0].data.changes).toMatchObject({ via: "ACCOUNT", fields: ["passportCopy"] });
  });

  it("refuses a type the claim form does not take, before anything is stored", async () => {
    const result = await replacePayeePassportFromAccount({ ...input, file: { ...input.file, mimeType: "image/gif" } });
    expect(result).toMatchObject({ ok: false, code: "UNSUPPORTED_TYPE" });
    expect(mockStorage.uploadFile).not.toHaveBeenCalled();
    expect(mockDb.payeeProfile.upsert).not.toHaveBeenCalled();
  });
});

describe("readOwnPassportCopy (My account's View)", () => {
  const who = { organizationId: "org1", email: " Jane@Example.com " };

  it("reads the profile's own file, looked up by the lower-cased address in this organisation", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue({ passportUrl: PASSPORT.url, passportFilename: "passport.pdf", passportMimeType: "application/pdf" });
    const copy = await readOwnPassportCopy(who);
    expect(copy).toMatchObject({ filename: "passport.pdf", mimeType: "application/pdf" });
    expect(copy?.bytes.toString()).toBe("%PDF-bytes");
    expect(mockDb.payeeProfile.findUnique.mock.calls[0][0].where).toEqual({ organizationId_email: { organizationId: "org1", email: "jane@example.com" } });
    expect(mockStorage.readStoredFile).toHaveBeenCalledWith(PASSPORT.url, "/uploads/reimbursements/");
  });

  it("is null when there is no profile, no copy, or a stored type the upload would not take", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    expect(await readOwnPassportCopy(who)).toBeNull();
    mockDb.payeeProfile.findUnique.mockResolvedValue({ passportUrl: null, passportFilename: null, passportMimeType: null });
    expect(await readOwnPassportCopy(who)).toBeNull();
    mockDb.payeeProfile.findUnique.mockResolvedValue({ passportUrl: PASSPORT.url, passportFilename: "x.html", passportMimeType: "text/html" });
    expect(await readOwnPassportCopy(who)).toBeNull();
    expect(mockStorage.readStoredFile).not.toHaveBeenCalled();
  });
});

describe("stored encrypted (secret-fields.ts)", () => {
  const ENV = ["PII_ENCRYPTION_KEY", "PII_ENCRYPTION_WRITE"] as const;
  beforeEach(() => {
    process.env.PII_ENCRYPTION_KEY = "test-key-one";
    process.env.PII_ENCRYPTION_WRITE = "true";
  });
  afterEach(() => {
    for (const name of ENV) delete process.env[name];
  });
  const sealedRow = async () => {
    const { sealJson, sealText } = await import("@/lib/reimbursement/secret-fields");
    return row({ passportNumber: sealText("P1234567"), bankDetails: sealJson(BANK) });
  };

  it("a claim is offered, and given, the decrypted details of an encrypted profile", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(await sealedRow());
    const saved = await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: FRESH });
    expect(saved?.identity?.passportNumber).toBe("P1234567");
    expect(saved?.summary.identity?.passportEnding).toBe("567");
    expect(saved?.bank).toMatchObject({ accountNumber: "12345678", swift: "CHASUS33" });
    expect(saved?.summary.bank?.accountEnding).toBe("5678");
  });

  it("a profile this machine cannot decrypt is offered to nobody and copied nowhere", async () => {
    const stored = await sealedRow();
    delete process.env.PII_ENCRYPTION_KEY;
    mockDb.payeeProfile.findUnique.mockResolvedValue(stored);
    expect(await loadSavedDetailsForClaim({ organizationId: "org1", speaker, claim: FRESH })).toBeNull();
  });

  it("My account on a machine that cannot decrypt says so, shows no blanks, and a save changes NOTHING (review of 504a6704c)", async () => {
    const stored = await sealedRow();
    delete process.env.PII_ENCRYPTION_KEY;

    mockDb.payeeProfile.findUnique.mockResolvedValue(stored);
    mockDb.speakerReimbursement.findFirst.mockResolvedValue(null);
    mockDb.speakerReimbursement.findMany.mockResolvedValue([]);
    const view = await loadPayeeAccountView({ organizationId: "org1", userId: "u1", email: "jane@example.com", confirmed: true });
    expect(view).toMatchObject({ available: true, confirmed: true, detailsUnavailable: true, profile: null });

    // The person retypes the SAME number: before the fix this counted as changed and deleted the passport copy.
    mockDb.payeeProfile.findUnique.mockResolvedValue({
      fullName: "JANE MARY DOE", nationality: "American", passportNumber: stored.passportNumber, country: null, bankDetails: stored.bankDetails, passportUrl: PASSPORT.url,
    });
    const result = await updatePayeeProfileFromAccount({
      organizationId: "org1", email: "jane@example.com", userId: "u1", ipAddress: null,
      details: { fullName: "JANE MARY DOE", nationality: "American", passportNumber: "P1234567", country: "", bankDetails: { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678" } },
    });
    expect(result).toMatchObject({ ok: false, code: "DETAILS_UNAVAILABLE" });
    expect(mockDb.payeeProfile.upsert).not.toHaveBeenCalled();
    expect(mockStorage.deleteStoredFile).not.toHaveBeenCalled();
    expect(mockDb.auditLog.create).not.toHaveBeenCalled();
  });

  it("a submitted claim writes the profile encrypted", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(null);
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1", passportUrl: null });
    await savePayeeProfileFromClaim({
      organizationId: "org1", email: "jane@example.com", reimbursementId: "reimb1", fullName: "JANE MARY DOE", nationality: "American",
      passportNumber: "P1234567", country: "United States", bankDetails: BANK, newPassport: null, resubmission: false,
    });
    const written = mockDb.payeeProfile.upsert.mock.calls[0][0].create;
    expect(written.fullName).toBe("JANE MARY DOE");
    const text = JSON.stringify({ passportNumber: written.passportNumber, bankDetails: written.bankDetails });
    expect(text).toContain("enc:v1:");
    expect(text).not.toContain("P1234567");
    expect(text).not.toContain("12345678");
  });

  it("My account shows the owner the decrypted details, and a save compares against them", async () => {
    mockDb.payeeProfile.findUnique.mockResolvedValue(await sealedRow());
    mockDb.speakerReimbursement.findFirst.mockResolvedValue(null);
    mockDb.speakerReimbursement.findMany.mockResolvedValue([]);
    const view = await loadPayeeAccountView({ organizationId: "org1", userId: "u1", email: "jane@example.com", confirmed: true });
    if (!view.available || !view.confirmed) throw new Error("unreachable");
    expect(view.profile?.passportNumber).toBe("P1234567");
    expect(view.profile?.bankDetails.accountNumber).toBe("12345678");

    // Saving the same values again is "nothing changed", although the stored forms differ.
    const { sealJson, sealText } = await import("@/lib/reimbursement/secret-fields");
    mockDb.payeeProfile.findUnique.mockResolvedValue({
      fullName: "JANE MARY DOE", nationality: "American", passportNumber: sealText("P1234567"), country: null, bankDetails: sealJson(BANK), passportUrl: PASSPORT.url,
    });
    mockDb.payeeProfile.upsert.mockResolvedValue({ id: "pp1" });
    const result = await updatePayeeProfileFromAccount({
      organizationId: "org1", email: "jane@example.com", userId: "u1", ipAddress: null,
      details: { fullName: "JANE MARY DOE", nationality: "American", passportNumber: "P1234567", country: "", bankDetails: { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678" } },
    });
    expect(result).toMatchObject({ ok: true, changed: [], passportCopyRemoved: false });
    const update = mockDb.payeeProfile.upsert.mock.calls[0][0].update;
    expect(String(update.passportNumber)).toContain("enc:v1:");
    expect(JSON.stringify(update.bankDetails)).not.toContain("12345678");
  });
});
