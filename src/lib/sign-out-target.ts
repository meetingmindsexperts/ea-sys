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
const PORTAL_SIGN_IN = `/login?callbackUrl=${encodeURIComponent("/my-account")}`;

export function signOutCallbackUrl(
  role: string | null | undefined,
  event: SignOutEventRef | null | undefined,
): string {
  if (role !== "SUBMITTER" && role !== "REGISTRANT") return "/login";
  if (!event?.slug) return PORTAL_SIGN_IN;
  // An event that is over or not published has no sign-in page: it showed a
  // red "Event not found" straight after a normal sign-out (Nov 10, 2026).
  if (event.status && !OPEN_STATUSES.has(event.status)) return PORTAL_SIGN_IN;
  if (role === "REGISTRANT") return `/e/${event.slug}/login?redirect=registration`;
  return `/e/${event.slug}/login?redirect=${encodeURIComponent(`/events/${event.id}/my-details`)}`;
}
