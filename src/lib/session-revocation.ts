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
 * In this process's memory, like the rate limiter: a restart, or a request
 * served by another container during a deploy, forgets the mark and that one
 * session falls back to the five-minute re-check. The attendee doors do not
 * depend on it: `loadRegistrantScope` and `mustConfirmEmailToReview` compare
 * the session's version with the database on every request. An author's own
 * abstracts (reached through `Speaker.userId`) do depend on it.
 *
 * No imports on purpose: the session callback and the account doors both load it.
 */

/** Longer than the periodic re-check (5 minutes), after which every older session has been re-read anyway. */
export const REVOCATION_WATCH_MS = 6 * 60 * 1000;

type Store = Map<string, number>;
const holder = globalThis as { __eaSysRevokedSessions?: Store };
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
