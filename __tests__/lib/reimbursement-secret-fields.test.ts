/**
 * Passport numbers and bank details, encrypted where they are stored
 * (Dec 1, 2026): the module every reader and writer goes through, and the
 * one-off conversion of the rows written before it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockLogger } = vi.hoisted(() => ({ mockLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }));
vi.mock("@/lib/logger", () => ({ apiLogger: mockLogger }));
vi.mock("@/lib/db", () => ({ db: {} }));

import {
  UNREADABLE,
  bankForDisplay,
  claimForDisplay,
  isSealed,
  jsonOrNull,
  openJson,
  openText,
  sealJson,
  sealNow,
  sealText,
  sealingEnabled,
  textForDisplay,
  textOrNull,
} from "@/lib/reimbursement/secret-fields";
import { planRow } from "../../scripts/encrypt-reimbursement-details";

const BANK = { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678", iban: null };
const ENV = ["PII_ENCRYPTION_KEY", "PII_ENCRYPTION_KEY_PREVIOUS", "PII_ENCRYPTION_WRITE"] as const;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.PII_ENCRYPTION_KEY = "test-key-one";
  process.env.PII_ENCRYPTION_WRITE = "true";
  delete process.env.PII_ENCRYPTION_KEY_PREVIOUS;
});
afterEach(() => {
  for (const name of ENV) delete process.env[name];
});

describe("writing", () => {
  it("encrypts when the switch is on, and never stores the value in a readable form", () => {
    const text = sealText("P1234567");
    const json = sealJson(BANK);
    expect(isSealed(text)).toBe(true);
    expect(isSealed(json)).toBe(true);
    expect(text).not.toContain("P1234567");
    expect(String(json)).not.toContain("12345678");
    expect(String(json)).not.toContain("CHASUS33");
  });

  it("gives a different stored form each time, so equal values cannot be matched in a copy of the database", () => {
    expect(sealText("P1234567")).not.toBe(sealText("P1234567"));
  });

  it("writes plain while the switch is off (step one of the rollout), and while there is no key", () => {
    process.env.PII_ENCRYPTION_WRITE = "false";
    expect(sealingEnabled()).toBe(false);
    expect(sealText("P1234567")).toBe("P1234567");
    expect(sealJson(BANK)).toBe(BANK);

    process.env.PII_ENCRYPTION_WRITE = "true";
    delete process.env.PII_ENCRYPTION_KEY;
    expect(sealingEnabled()).toBe(false);
    expect(sealText("P1234567")).toBe("P1234567");
  });
});

describe("reading", () => {
  it("reads both forms: what was encrypted, and what was stored plain before", () => {
    expect(openText(sealText("P1234567"), "t")).toEqual({ ok: true, value: "P1234567" });
    expect(openText("P1234567", "t")).toEqual({ ok: true, value: "P1234567" });
    expect(openText(null, "t")).toEqual({ ok: true, value: null });
    expect(openJson(sealJson(BANK), "t")).toEqual({ ok: true, value: BANK });
    expect(openJson(BANK, "t")).toEqual({ ok: true, value: BANK });
    expect(openJson(null, "t")).toEqual({ ok: true, value: null });
  });

  it("still reads encrypted values after the switch is turned off again (a rollback of the setting)", () => {
    const stored = sealText("P1234567");
    process.env.PII_ENCRYPTION_WRITE = "false";
    expect(textOrNull(stored, "t")).toBe("P1234567");
  });

  it("reads a value encrypted under the previous key during a rotation, and writes with the new one", () => {
    const old = sealText("P1234567");
    process.env.PII_ENCRYPTION_KEY_PREVIOUS = "test-key-one";
    process.env.PII_ENCRYPTION_KEY = "test-key-two";
    expect(textOrNull(old, "t")).toBe("P1234567");
    const fresh = sealText("P7654321");
    delete process.env.PII_ENCRYPTION_KEY_PREVIOUS;
    expect(textOrNull(fresh, "t")).toBe("P7654321");
    expect(textOrNull(old, "t")).toBeNull();
  });

  it("cannot read with a wrong key, no key, or a value that was altered, and says so in the log without the value", () => {
    const text = sealText("P1234567");
    const json = sealJson(BANK);

    process.env.PII_ENCRYPTION_KEY = "another-key";
    expect(openText(text, "claim.passportNumber")).toEqual({ ok: false });
    expect(openJson(json, "claim.bankDetails")).toEqual({ ok: false });
    expect(mockLogger.error).toHaveBeenCalledWith({ msg: "secret-fields:unreadable", what: "claim.passportNumber", hasKey: true });

    delete process.env.PII_ENCRYPTION_KEY;
    expect(openText(text, "t")).toEqual({ ok: false });
    expect(mockLogger.error).toHaveBeenLastCalledWith({ msg: "secret-fields:unreadable", what: "t", hasKey: false });

    process.env.PII_ENCRYPTION_KEY = "test-key-one";
    const tampered = text.slice(0, -2) + (text.endsWith("A") ? "B" : "A") + text.slice(-1);
    expect(openText(tampered, "t")).toEqual({ ok: false });
    expect(openText("enc:v1:not-a-real-value", "t")).toEqual({ ok: false });
    expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain("P1234567");
  });

  it("LOGIC treats an unreadable value as not there; a SCREEN shows a marker, never a blank", () => {
    const text = sealText("P1234567");
    const json = sealJson(BANK);
    delete process.env.PII_ENCRYPTION_KEY;

    expect(textOrNull(text, "t")).toBeNull();
    expect(jsonOrNull(json, "t")).toBeNull();
    expect(textForDisplay(text, "t")).toBe(UNREADABLE);
    expect(bankForDisplay(json, "t")).toEqual({ beneficiaryName: UNREADABLE, bankName: UNREADABLE, accountNumber: UNREADABLE, swift: UNREADABLE });
    // A value that is simply absent stays absent on a screen.
    expect(textForDisplay(null, "t")).toBeNull();
    expect(bankForDisplay(null, "t")).toBeNull();
  });

  it("claimForDisplay opens both fields of a row and leaves the rest alone", () => {
    const row = { id: "r1", fullName: "Jane Doe", passportNumber: sealText("P1234567"), bankDetails: sealJson(BANK) };
    expect(claimForDisplay(row)).toEqual({ id: "r1", fullName: "Jane Doe", passportNumber: "P1234567", bankDetails: BANK });
    const plain = { id: "r2", fullName: "Sam", passportNumber: "P9", bankDetails: BANK };
    expect(claimForDisplay(plain)).toEqual(plain);
  });
});

describe("the one-off conversion (scripts/encrypt-reimbursement-details.ts)", () => {
  const row = (over: Record<string, unknown> = {}) => ({ id: "r1", passportNumber: "P1234567", bankDetails: BANK, updatedAt: new Date(), ...over });

  it("encrypts a plain row, and what it writes decrypts to exactly what was there", () => {
    const plan = planRow(row(), false);
    if (plan.action !== "write") throw new Error("expected a write");
    expect(isSealed(plan.passportNumber)).toBe(true);
    expect(isSealed(plan.bankDetails)).toBe(true);
    expect(textOrNull(plan.passportNumber, "t")).toBe("P1234567");
    expect(jsonOrNull(plan.bankDetails, "t")).toEqual(BANK);
  });

  it("is idempotent: an encrypted row, or one holding neither value, is left alone", () => {
    expect(planRow(row({ passportNumber: sealNow("P1"), bankDetails: sealNow(JSON.stringify(BANK)) }), false)).toEqual({ action: "leave" });
    expect(planRow(row({ passportNumber: null, bankDetails: null }), false)).toEqual({ action: "leave" });
  });

  it("converts only the value that is still plain on a half-converted row", () => {
    const sealedPassport = sealNow("P1234567");
    const plan = planRow(row({ passportNumber: sealedPassport }), false);
    if (plan.action !== "write") throw new Error("expected a write");
    expect(plan.passportNumber).toBe(sealedPassport);
    expect(isSealed(plan.bankDetails)).toBe(true);
  });

  it("--undo writes the plain values back, and leaves a plain row alone", () => {
    const sealed = row({ passportNumber: sealNow("P1234567"), bankDetails: sealNow(JSON.stringify(BANK)) });
    expect(planRow(sealed, true)).toEqual({ action: "write", passportNumber: "P1234567", bankDetails: BANK });
    expect(planRow(row(), true)).toEqual({ action: "leave" });
  });

  it("--undo with the wrong key writes nothing for the row", () => {
    const sealed = row({ passportNumber: sealNow("P1234567") });
    process.env.PII_ENCRYPTION_KEY = "another-key";
    expect(planRow(sealed, true)).toEqual({ action: "unreadable" });
  });

  it("works whatever the write switch says: converting is a deliberate act", () => {
    process.env.PII_ENCRYPTION_WRITE = "false";
    expect(planRow(row(), false).action).toBe("write");
  });
});
