/**
 * Every file that names the two encrypted columns (Dec 1, 2026; review of
 * 504a6704c). `passportNumber` and `bankDetails` on a reimbursement claim or a
 * payee profile are encrypted where stored, and a reader that takes them
 * straight from a row would show `enc:v1:...` to finance or copy it into a
 * claim. This lists the files that touch those tables and name those columns:
 * a new one fails here until it is added, which is the moment to send it
 * through src/lib/reimbursement/secret-fields.ts.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(ROOT, rel)).isDirectory()) return name === "node_modules" ? [] : sourceFiles(rel);
    return /\.(ts|tsx)$/.test(name) ? [rel] : [];
  });
}

const QUERIES_THE_TABLES = /\b(speakerReimbursement|payeeProfile)\.(find|update|upsert|create)/;
const NAMES_A_COLUMN = /\b(passportNumber|bankDetails)\b/;

/** Server code that queries one of the two tables and names one of the two columns. */
const READERS_AND_WRITERS = ["src", "worker", "scripts"]
  .flatMap(sourceFiles)
  .filter((file) => {
    const text = readFileSync(path.join(ROOT, file), "utf8");
    return QUERIES_THE_TABLES.test(text) && NAMES_A_COLUMN.test(text);
  })
  .sort();

describe("the files that read or write the encrypted reimbursement columns", () => {
  it("are exactly these", () => {
    expect(READERS_AND_WRITERS).toEqual([
      "scripts/backfill-payee-profiles.ts",
      "scripts/encrypt-reimbursement-details.ts",
      "src/app/api/events/[eventId]/reimbursements/[reimbursementId]/pdf/route.ts",
      "src/app/api/events/[eventId]/reimbursements/route.ts",
      "src/app/api/public/events/[slug]/reimbursement/[token]/route.ts",
      "src/lib/reimbursement/server.ts",
      "src/services/payee-profile-service.ts",
    ]);
  });

  it("each goes through secret-fields.ts", () => {
    for (const file of READERS_AND_WRITERS) {
      expect(readFileSync(path.join(ROOT, file), "utf8"), file).toMatch(/reimbursement\/secret-fields|\.\/secret-fields/);
    }
  });

  it("the claim detail route, which returns the whole row without naming a column, opens it for display", () => {
    const detail = readFileSync(path.join(ROOT, "src/app/api/events/[eventId]/reimbursements/[reimbursementId]/route.ts"), "utf8");
    expect(detail).toContain("reimbursement: claimForDisplay(reimbursement)");
  });

  it("the console list opens every row before the JSON and the CSV are made from it", () => {
    const list = readFileSync(path.join(ROOT, "src/app/api/events/[eventId]/reimbursements/route.ts"), "utf8");
    expect(list).toContain("const reimbursements = stored.map(claimForDisplay);");
    // Nothing reads the rows as stored after that line.
    expect(list.split("const reimbursements = stored.map(claimForDisplay);")[1]).not.toMatch(/\bstored\b/);
  });
});
