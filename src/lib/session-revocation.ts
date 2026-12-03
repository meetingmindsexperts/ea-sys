/**
 * Accounts whose sessions were revoked a moment ago (Dec 3, 2026).
 *
 * Sessions are stateless JWTs. Bumping `User.tokenVersion` revokes them, but a
 * non-staff session reads that counter only every five minutes (the periodic
 * re-check in `auth.ts`; staff are re-read on every request). So a session a
 * password reset or an accepted invitation revoked went on working for up to
 * five minutes, and it may be whoever made the account on someone else's
 * address. A reset and an invitation both CONFIRM the address and attach the
 * person's earlier registrations and speaker records, so those five minutes
 * would show them to the wrong person.
 *
 * The door that revokes calls `markSessionsRevoked(userId)`; the session
 * callback asks `sessionsJustRevoked(userId)` and, on a yes, re-reads the
 * account on THAT request instead of waiting for the clock. The older session
 * fails the version check and is signed out at once, on every door.
 *
 * In this process's memory, like the rate limiter, so three things can miss it:
 *   - a restart or a deploy. Covered: a cookie last re-read before this
 *     process started (`PROCESS_STARTED_AT`) is re-read on its next request.
 *   - the session callback's own read failing (it keeps the cached session on
 *     a database blip, on purpose), and
 *   - a request served by another server that shares the database (the Vercel
 *     copy), which never saw the mark.
 * In the last two the older session falls back to the five-minute re-check.
 * The doors that ask `loadRegistrantScope` or `mustConfirmEmailToReview` are
 * safe even then: they compare the session's version with the database on
 * every request. The doors that read by `userId` alone are not (a
 * registration's own page, invoices, quote and barcode by id, an author's
 * profile and abstracts, the webinar room): ROADMAP, "Password reset confirms
 * the address: what the Dec 3 review left".
 *
 * No imports on purpose: the session callback and the account doors both load it.
 */

/** Longer than the periodic re-check (5 minutes), after which every older session has been re-read anyway. */
export const REVOCATION_WATCH_MS = 6 * 60 * 1000;

type Store = Map<string, number>;
const holder = globalThis as { __eaSysRevokedSessions?: Store; __eaSysProcessStartedAt?: number };
/** When this process first loaded the module: marks set before then were another process's. */
export const PROCESS_STARTED_AT: number = (holder.__eaSysProcessStartedAt ??= Date.now());
// On globalThis so every bundle in the process shares one map.
const revoked: Store = (holder.__eaSysRevokedSessions ??= new Map());

/** Call after the write that bumped `tokenVersion` has committed. */
export function markSessionsRevoked(userId: string, now: number = Date.now()): void {
  for (const [id, until] of revoked) {
    if (until <= now) revoked.delete(id);
  }
  revoked.set(userId, now + REVOCATION_WATCH_MS);
}

/** True while this account's older sessions may not have been re-read yet. */
export function sessionsJustRevoked(userId: string, now: number = Date.now()): boolean {
  const until = revoked.get(userId);
  if (until === undefined) return false;
  if (until > now) return true;
  revoked.delete(userId);
  return false;
}
