/**
 * THE rule for whether an abstract can be given to another author (owner,
 * Dec 1, 2026). An abstract hangs off one speaker record on its event, set
 * when it is created; "Change author" on the abstract's page moves it to
 * another speaker record on the same event, for an organiser who was asked
 * (a colleague submitted on someone's behalf, or under the wrong account).
 *
 * What moves is the one link. The reviews, the reviewer assignments, the
 * number, the co-authors and the status stay with the abstract. The old
 * author stops seeing it and the new one starts, by the ownership rule that
 * already decides both (`isOwnAbstract`).
 *
 * Refused, on purpose:
 *  - a DRAFT: it is its author's private work, and organisers never see one;
 *  - an ACCEPTED abstract: the presenter agreement, a Complimentary
 *    registration given at acceptance and a place on the programme all belong
 *    to the person, not the abstract, and none of them moves with it;
 *  - a WITHDRAWN abstract: withdrawn is final;
 *  - one that already has a place on the programme, whatever its status: a
 *    session of its own, or a topic in a session.
 * Each person's own registration and travel grant stay with them: the old
 * author keeps theirs and the new author is not registered by the move (the
 * dialog says so).
 * The service adds the two checks that need the database: the new author must
 * be a speaker on the same event, and must not be reviewing this abstract.
 *
 * The per-author limit is not asked: an organiser acting for an author is
 * exempt from it, as when they add an abstract on someone's behalf.
 *
 * The page (to offer the button) and `changeAbstractAuthor` (to do it) both
 * ask this file. Never write `Abstract.speakerId` on an existing abstract
 * anywhere else.
 *
 * Client-safe (pure, no imports).
 */

/** The statuses an abstract can change author in. */
export const AUTHOR_CHANGE_STATUSES = ["SUBMITTED", "UNDER_REVIEW", "REVISION_REQUESTED", "REJECTED"] as const;

export type AuthorChangeRefusal = "STATUS_LOCKED" | "ON_PROGRAMME";

export function authorChangeRefusal(abstract: { status: string; onProgramme: boolean }): AuthorChangeRefusal | null {
  if (!(AUTHOR_CHANGE_STATUSES as readonly string[]).includes(abstract.status)) return "STATUS_LOCKED";
  if (abstract.onProgramme) return "ON_PROGRAMME";
  return null;
}

/** What the organiser is told. */
export const AUTHOR_CHANGE_REFUSAL_WORDS: Record<AuthorChangeRefusal, string> = {
  STATUS_LOCKED: "The author of a draft, an accepted or a withdrawn abstract cannot be changed.",
  ON_PROGRAMME: "This abstract already has a session on the programme, so its author cannot be changed.",
};
