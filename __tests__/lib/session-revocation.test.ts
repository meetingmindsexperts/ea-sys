/**
 * A session a password reset or an accepted invitation revoked is signed out
 * on its next request, not within five minutes (Dec 3, 2026). Both doors
 * confirm the address and attach the person's earlier records; a session from
 * before may be whoever made the account on someone else's address.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LAST_SEEN_STAMP_INTERVAL_MS } from "@/lib/active-users";
import { PROCESS_STARTED_AT, REVOCATION_WATCH_MS, markSessionsRevoked, sessionsJustRevoked } from "@/lib/session-revocation";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

describe("the mark", () => {
  it("is set for the account revoked and nobody else", () => {
    markSessionsRevoked("rev-a", 1_000);
    expect(sessionsJustRevoked("rev-a", 1_001)).toBe(true);
    expect(sessionsJustRevoked("rev-other", 1_001)).toBe(false);
  });

  it("lasts longer than the periodic re-check, then goes", () => {
    // After the periodic interval every older session has been re-read anyway,
    // so a shorter watch would leave a gap between the two.
    expect(REVOCATION_WATCH_MS).toBeGreaterThan(LAST_SEEN_STAMP_INTERVAL_MS);
    markSessionsRevoked("rev-b", 0);
    expect(sessionsJustRevoked("rev-b", REVOCATION_WATCH_MS - 1)).toBe(true);
    expect(sessionsJustRevoked("rev-b", REVOCATION_WATCH_MS)).toBe(false);
  });

  it("a later revocation drops the marks that have run out", () => {
    markSessionsRevoked("rev-old", 0);
    markSessionsRevoked("rev-new", REVOCATION_WATCH_MS + 1);
    const store = (globalThis as { __eaSysRevokedSessions?: Map<string, number> }).__eaSysRevokedSessions;
    expect(store?.has("rev-old")).toBe(false);
    expect(store?.has("rev-new")).toBe(true);
  });
});

describe("who sets it and who asks", () => {
  it("the session callback re-reads a just-revoked account on that request", () => {
    const auth = read("src/lib/auth.ts");
    expect(auth).toContain("const justRevoked = !!token.id && sessionsJustRevoked(token.id as string);");
    expect(auth).toContain("if (token.id && (isStaff || dueForPeriodicCheck || justRevoked)) {");
  });

  // A restart or a deploy forgets every mark. A cookie last re-read before
  // this process started is therefore due on its next request.
  it("a cookie last re-read by an earlier process is re-read at once", () => {
    expect(PROCESS_STARTED_AT).toBeLessThanOrEqual(Date.now());
    expect(read("src/lib/auth.ts")).toContain(
      "const dueForPeriodicCheck = Date.now() - lastChecked > ROLE_CHECK_INTERVAL || lastChecked < PROCESS_STARTED_AT;",
    );
  });

  // An email whose body is the credential must never be stored: a stored body
  // is shown to everyone who may read the organisation's email log, and the
  // link in it sets the account's password (review of 887630ae8).
  it.each([
    ["src/app/api/auth/forgot-password/route.ts", 'templateSlug: "password-reset"'],
    ["src/app/api/organization/users/route.ts", 'templateSlug: "user-invitation"'],
  ])("%s does not store the email that carries a set-password link", (file, slug) => {
    const src = read(file);
    const context = src.slice(src.indexOf(slug), src.indexOf("}", src.indexOf(slug)));
    expect(context).toContain("storeBody: false");
  });

  // The two doors that set a password from a link sent to the address. Each
  // bumps tokenVersion and confirms the address; each must set the mark.
  it.each(["src/app/api/auth/reset-password/route.ts", "src/app/api/auth/accept-invitation/route.ts"])("%s sets it", (file) => {
    const src = read(file);
    expect(src).toContain("tokenVersion: { increment: 1 }");
    expect(src).toContain("markSessionsRevoked(user.id);");
    // After the transaction that revoked, before anything is attached.
    expect(src.indexOf("markSessionsRevoked(user.id);")).toBeLessThan(src.indexOf("claimRecordsOnProvenAddress(req"));
    expect(src.indexOf("$transaction")).toBeLessThan(src.indexOf("markSessionsRevoked(user.id);"));
  });
});
