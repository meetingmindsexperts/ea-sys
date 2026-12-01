/**
 * Where sign-out lands (owner reports Aug 5 and Dec 1, 2026).
 *
 * An attendee-side account (SUBMITTER, REGISTRANT) that signs out FROM AN
 * EVENT'S PAGE lands on that event's sign-in page (/e/[slug]/login), with a
 * redirect that brings them straight back: SUBMITTER to the event's My
 * Details (the safe-internal-path branch of the event login), REGISTRANT to
 * the event-scoped My Registration.
 *
 * Signed out from anywhere else (My account, My reviews) it lands on the one
 * sign-in door with My account as the way back. Until Dec 1, 2026 the header
 * passed "the first event the account is linked to" here, so signing out of
 * My account, which covers every event, landed on one event's sign-in and
 * signing in again opened that event's My Details. The header now passes the
 * event on screen or nothing.
 *
 * Staff keep /login. REVIEWER is deliberately NOT event-routed (they may span
 * events and organisations, and the internal login works for them).
 *
 * Client-safe (pure, no imports).
 */

export interface SignOutEventRef {
  id: string;
  slug?: string | null;
  status?: string | null;
}

/** The event sign-in page loads only for these (the public event API's rule). */
const OPEN_STATUSES = new Set(["PUBLISHED", "LIVE"]);

/** The one sign-in door, with My account as the way back. */
export const PORTAL_SIGN_IN = `/login?callbackUrl=${encodeURIComponent("/my-account")}`;

/**
 * Whether an event has a sign-in page to land on. One that is over or not
 * published shows "Event not found" there (Nov 10, 2026). The sign-out
 * buttons on the public event pages (My registration, My group) ask it too.
 */
export function eventHasSignInPage(status: string | null | undefined): boolean {
  return !status || OPEN_STATUSES.has(status);
}

/**
 * The event on screen, for the header: the loaded event, else its row in the
 * list while it is still loading. Never another event of the account.
 */
export function eventOnScreen<T extends SignOutEventRef>(
  eventId: string | null | undefined,
  current: T | null | undefined,
  list: readonly T[],
): T | null {
  if (!eventId) return null;
  return current ?? list.find((e) => e.id === eventId) ?? null;
}

export function signOutCallbackUrl(
  role: string | null | undefined,
  event: SignOutEventRef | null | undefined,
): string {
  if (role !== "SUBMITTER" && role !== "REGISTRANT") return "/login";
  if (!event?.slug) return PORTAL_SIGN_IN;
  // An event that is over or not published has no sign-in page: it showed a
  // red "Event not found" straight after a normal sign-out (Nov 10, 2026).
  if (!eventHasSignInPage(event.status)) return PORTAL_SIGN_IN;
  if (role === "REGISTRANT") return `/e/${event.slug}/login?redirect=registration`;
  return `/e/${event.slug}/login?redirect=${encodeURIComponent(`/events/${event.id}/my-details`)}`;
}
