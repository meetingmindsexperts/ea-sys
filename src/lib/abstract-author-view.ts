/**
 * THE rule for what an abstract's AUTHOR is shown of its review (owner, Dec 1,
 * 2026): the status the organisers set, and nothing of the reviewing behind it.
 *
 *  - Never a score: not the mean, not one review's, not on a page and not in
 *    an email.
 *  - Never how many reviews or reviewers the abstract has: a count says how
 *    far the reviewing has got before anyone has decided.
 *  - The reviewers' written notes only while a revision is requested, where
 *    the author needs them to know what to change.
 *
 * Until that day an author read the mean score and every reviewer's notes on
 * their own abstract as soon as a reviewer wrote them: 112 MEHF2027 abstracts
 * showed both while still awaiting a decision.
 *
 * The author's list (`GET abstracts`), the reviews read (`GET abstracts/[id]/
 * submissions`) and the status email's values (`buildAbstractDecisionVars`)
 * all ask it. Staff and assigned reviewers are not its subject. Never send an
 * author a score or a review count from a new place, and never decide "may
 * the author read the notes" anywhere else.
 *
 * Client-safe (pure, no imports).
 */

/** The one status in which the reviewers' notes are the author's to read. */
const NOTES_STATUS = "REVISION_REQUESTED";

export function authorSeesReviewNotes(status: string | null | undefined): boolean {
  return status === NOTES_STATUS;
}

/** The notes as the author gets them: theirs to read, or nothing. */
export function reviewNotesForAuthor(
  status: string | null | undefined,
  notes: string | null | undefined,
): string | null {
  if (!authorSeesReviewNotes(status)) return null;
  return notes?.trim() ? notes : null;
}
