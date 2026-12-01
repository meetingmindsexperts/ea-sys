/**
 * The one-off payee profile backfill (Dec 1, 2026): which of the claims
 * submitted before profiles existed become a profile.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/logger", () => ({ apiLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }));
vi.mock("@/lib/storage", () => ({}));

import { planBackfill, type BackfillClaim } from "../../scripts/backfill-payee-profiles";

const BANK = { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678", iban: null };
const claim = (id: string, over: Partial<BackfillClaim> = {}): BackfillClaim => ({
  id,
  email: "jane@example.com",
  fullName: "Jane Doe",
  nationality: "American",
  passportNumber: "P1234567",
  country: "United States",
  bankDetails: BANK,
  documents: [],
  ...over,
});

describe("planBackfill", () => {
  it("uses the LATEST claim per address (the list is newest first), whatever the case of the address", () => {
    const plan = planBackfill([claim("newest"), claim("older", { email: " Jane@Example.com " }), claim("other", { email: "sam@example.com" })]);
    expect(plan.use.map((c) => c.id)).toEqual(["newest", "other"]);
    expect(plan.older).toBe(1);
    expect(plan.incomplete).toEqual([]);
  });

  it("skips a claim missing any detail, and falls back to that person's older complete claim", () => {
    const plan = planBackfill([
      claim("no-passport", { passportNumber: " " }),
      claim("complete-older"),
      claim("no-bank", { email: "sam@example.com", bankDetails: { bankName: "X" } }),
      claim("no-email", { email: null }),
    ]);
    expect(plan.use.map((c) => c.id)).toEqual(["complete-older"]);
    expect(plan.incomplete).toEqual(["no-passport", "no-bank", "no-email"]);
  });
});
