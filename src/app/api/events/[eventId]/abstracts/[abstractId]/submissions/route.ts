import { NextResponse } from "next/server";
import { can } from "@/lib/permissions/can";
import { eventFactsOf } from "@/lib/permissions/event-facts";
import { z } from "zod";
import { MAX_REVIEW_SCORE_SCALE, readReviewScoreScale } from "@/lib/abstract-score";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { findGatedEvent, resolveEventTenant } from "@/lib/tenant/event-tenant";
import { runWithTenant } from "@/lib/tenant-context";
import { apiLogger } from "@/lib/logger";
import { getClientIp } from "@/lib/security";
import { computeSubmissionAggregates } from "@/lib/abstract-review";
import {
  submitAbstractReview,
  type SubmitAbstractReviewErrorCode,
} from "@/services/abstract-service";
import { requirePermission } from "@/lib/permissions/require-permission";
import { isOwnAbstract, mustConfirmEmailToReview } from "@/lib/abstract-reviewer-access";
import { authorSeesReviewNotes, reviewNotesForAuthor } from "@/lib/abstract-author-view";
import { recommendedFormatSchema } from "@/lib/recommended-formats";

/**
 * Per-reviewer abstract review submissions.
 *
 * GET — list all submissions for an abstract + computed aggregates. Anyone
 * with event access can read (reviewers see their own + others' for context,
 * organizers see all to make the final call).
 *
 * POST — upsert the CURRENT USER's submission. Auth requires an
 * `AbstractReviewer` row for the user (the event's pool alone is not enough). Upserts on `(abstractId, reviewerUserId)` so
 * reviewers can edit their own scores without creating duplicates.
 */

interface RouteParams {
  params: Promise<{ eventId: string; abstractId: string }>;
}

// The event's own scale (5, 10 or 100) is checked by the service, which has
// the event; the schema only bounds the number by the largest scale there is.
const criterionScoreSchema = z.object({
  criterionId: z.string(),
  score: z.number().int().min(0).max(MAX_REVIEW_SCORE_SCALE),
});

const submissionSchema = z.object({
  criteriaScores: z.array(criterionScoreSchema).max(50).optional(),
  // The scale the form showed when these were typed: the service refuses the
  // review if the event has moved to another one since (SCALE_MISMATCH).
  scoreScale: z.number().int().min(1).max(MAX_REVIEW_SCORE_SCALE).optional(),
  overallScore: z.number().int().min(0).max(100).optional(),
  reviewNotes: z.string().max(5000).optional(),
  // A key's shape; whether this event allows it is the review service's question.
  recommendedFormat: recommendedFormatSchema.optional(),
  confidence: z.number().int().min(1).max(5).optional(),
});

export async function GET(_req: Request, { params }: RouteParams) {
  try {
    const [{ eventId, abstractId }, session] = await Promise.all([params, auth()]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Who may read an abstract's reviews: staff holding `abstracts.read` on
    // this event, reviewers (assigned to it, below) and the author (their own, below).
    // Until Oct 2, 2026 this lookup was by id alone, so any account in the
    // organisation (CRM, HR, a desk temp on another event) read the
    // anonymised reviews of any abstract whose id it held.
    const gate = requirePermission(session, "abstracts.read", {
      route: "events/[eventId]/abstracts/[abstractId]/submissions:GET",
      eventId,
      onMissing: "hide",
      linkedRoles: ["REVIEWER", "SUBMITTER"],
    });
    if (!gate.ok) return gate.response;

    // Resolve the event FIRST — its org opens the tenant wrap (RESOURCE org, so
    // an org-null reviewer/submitter caller works). The swept abstract read +
    // computeSubmissionAggregates run INSIDE the wrap.
    const event = await findGatedEvent(gate, {
      select: { id: true, organizationId: true, settings: true, eventType: true, staffAssignments: { select: { userId: true } } },
    });
    if (!event) return NextResponse.json({ error: "Event not found" }, { status: 404 });

    return await runWithTenant(event.organizationId, async () => {
    const abstract = await db.abstract.findFirst({
      where: { id: abstractId, eventId },
      select: { id: true, status: true, speaker: { select: { userId: true, email: true } } },
    });
    if (!abstract) return NextResponse.json({ error: "Abstract not found" }, { status: 404 });

    // Access matrix for reading reviewer feedback (tightened July 13 — review H9):
    //   - org STAFF (ADMIN/SUPER_ADMIN/ORGANIZER) → full per-reviewer view
    //   - reviewers ASSIGNED to this abstract (the pool alone is not enough
    //     since Nov 10, 2026) → full view
    //   - the abstract's author → the reviewers' notes while a revision is
    //     requested, otherwise nothing; never a score or a count
    //     (abstract-author-view.ts; owner, Dec 1, 2026)
    //   - other staff who hold `abstracts.read` here (MEMBER, ONSITE) → an
    //     anonymized view: scores and notes, no reviewer identity.
    //     They used to get the full per-reviewer identities/notes/criteria via
    //     the bare isOrgMember check, which broke blind review sideways.
    //   - everyone else → 403
    // An assignment counts only on the terms reviewing itself does.
    const [assignment, account] = await Promise.all([
      db.abstractReviewer.findUnique({
        where: { abstractId_userId: { abstractId, userId: session.user.id } },
        select: { conflictFlag: true },
      }),
      db.user.findUnique({ where: { id: session.user.id }, select: { role: true, emailConfirmedAt: true, tokenVersion: true } }),
    ]);
    const isEventReviewer = !!assignment && !mustConfirmEmailToReview(account, session.user.tokenVersion ?? 0);
    const isOrgMember = event.organizationId === session.user.organizationId;
    // Who-said-what is for the people who decide (abstracts.decide).
    // Asked on THIS event: a grant scoped to webinars must not unmask reviewer
    // identities on a conference abstract (Phase 6 review, Oct 7, 2026).
    const facts = eventFactsOf({ ...event, staffUserIds: (event.staffAssignments ?? []).map((a) => a.userId) });
    const isOrgStaff = isOrgMember && facts !== null && can(gate.principal, "abstracts.decide", { event: facts });
    const isAbstractSpeaker = isOwnAbstract(abstract.speaker, session.user);
    // The organisation's own readers hold `abstracts.read` on this event. Being
    // attached to the organisation is not enough: an author or a reviewer on an
    // internal address is attached too, reached this route through the linked
    // role, and until Dec 1, 2026 read the scores and notes of any abstract on
    // the event whose id they held.
    const isOrgReader = isOrgMember && facts !== null && can(gate.principal, "abstracts.read", { event: facts });
    if (!isOrgReader && !isEventReviewer && !isAbstractSpeaker) {
      apiLogger.warn(
        { eventId, abstractId, userId: session.user.id, role: session.user.role },
        "list-submissions:forbidden",
      );
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // The author, even one who reviews on this event too: the notes while a
    // revision is requested, and nothing else of the reviewing. Asked before
    // the aggregates are read, so an undecided abstract costs its author no query.
    if (isAbstractSpeaker && !isOrgStaff) {
      const notes = authorSeesReviewNotes(abstract.status)
        ? (await computeSubmissionAggregates(abstractId)).submissions
            .map((s) => reviewNotesForAuthor(abstract.status, s.reviewNotes))
            .filter((n): n is string => n !== null)
        : [];
      return NextResponse.json({
        authorView: true,
        submissions: notes.map((reviewNotes) => ({ reviewNotes })),
        aggregates: null,
      });
    }

    const aggregate = await computeSubmissionAggregates(abstractId);

    // Anonymized view (non-staff org roles): strip reviewer identity +
    // per-criterion detail so the reader sees consolidated feedback without
    // learning who-said-what.
    // So does a reviewer with a declared conflict: the review stops at the name.
    const conflicted = assignment?.conflictFlag === true;
    if (!isOrgStaff && (!isEventReviewer || conflicted)) {
      return NextResponse.json({
        submissions: aggregate.submissions.map((s) => ({
          id: s.id,
          overallScore: s.overallScore,
          reviewNotes: s.reviewNotes,
          recommendedFormat: s.recommendedFormat,
          submittedAt: s.submittedAt,
          updatedAt: s.updatedAt,
        })),
        aggregates: {
          count: aggregate.aggregates.count,
          meanOverall: aggregate.aggregates.meanOverall,
          medianOverall: aggregate.aggregates.medianOverall,
          minOverall: aggregate.aggregates.minOverall,
          maxOverall: aggregate.aggregates.maxOverall,
          // perCriterion intentionally omitted — could reveal which criteria
          // drove a low score in a way that identifies individual reviewers.
        },
      });
    }

    return NextResponse.json({
      submissions: aggregate.submissions,
      aggregates: aggregate.aggregates,
      // What the criterion scores and their means are out of on this event.
      scoreScale: readReviewScoreScale(event.settings),
    });
    });
  } catch (err) {
    apiLogger.error({ err, msg: "list-submissions:failed" });
    return NextResponse.json(
      { error: "Failed to list submissions", code: "LIST_SUBMISSIONS_FAILED" },
      { status: 500 },
    );
  }
}

/** Map submitAbstractReview error codes to HTTP statuses. */
const HTTP_STATUS_FOR_SUBMIT_CODE: Record<SubmitAbstractReviewErrorCode, number> = {
  EVENT_NOT_FOUND: 404,
  ABSTRACT_NOT_FOUND: 404,
  USER_NOT_FOUND: 404,
  NOT_A_REVIEWER: 403,
  NOT_REVIEWABLE: 409,
  OWN_ABSTRACT: 403,
  EMAIL_NOT_CONFIRMED: 403,
  INCOMPLETE_CRITERIA: 400,
  CONFLICT_OF_INTEREST: 403,
  EMPTY_REVIEW: 400,
  INVALID_OVERALL_SCORE: 400,
  INVALID_CRITERION_ID: 400,
  DUPLICATE_CRITERION_ID: 400,
  INVALID_CRITERION_SCORE: 400,
  SCALE_MISMATCH: 409,
  INVALID_RECOMMENDED_FORMAT: 400,
  INVALID_CONFIDENCE: 400,
  INVALID_REVIEW_NOTES: 400,
  UNKNOWN: 500,
};

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const [{ eventId, abstractId }, session, body] = await Promise.all([
      params,
      auth(),
      req.json().catch(() => null),
    ]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Staff holding `abstracts.decide` score on the events it reaches. Everyone
    // else goes through the service's own rule (assigned to this abstract, and
    // not its author), whatever their account's role: a
    // reviewer is usually a speaker already, so a SUBMITTER, and a colleague can
    // be asked too. That rule is wider than the events a grant or `linked`
    // resolves to, so their lookup stays by id.
    const gate = requirePermission(session, "abstracts.decide", {
      route: "events/[eventId]/abstracts/[abstractId]/submissions:POST",
      eventId,
      onMissing: "hide",
      linkedRoles: "linked",
    });
    if (!gate.ok) return gate.response;
    const decides = can(gate.principal, "abstracts.decide");

    if (!body) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const validated = submissionSchema.safeParse(body);
    if (!validated.success) {
        apiLogger.warn({ msg: "events/abstracts/submissions:zod-validation-failed", errors: validated.error.flatten() });
      return NextResponse.json(
        { error: "Invalid input", details: validated.error.flatten() },
        { status: 400 },
      );
    }
    const data = validated.data;

    // Resolve the event FIRST — its org opens the tenant wrap (RESOURCE org, so
    // an org-null reviewer caller works). submitAbstractReview reads/writes
    // swept tables, so the service call runs INSIDE the wrap.
    // Someone who decides reads the event behind their gate. Anyone else is
    // here by ASSIGNMENT to this abstract, which the service judges: the event
    // may belong to another organisation than their account's (a colleague
    // asked to review), so it is found by the sanctioned discovery, by id,
    // and never read in the caller's own lane (review of 231e5ce0).
    const event = decides
      ? await findGatedEvent(gate, { select: { id: true, organizationId: true } })
      : await resolveEventTenant({ id: eventId });
    if (!event) return NextResponse.json({ error: "Event not found" }, { status: 404 });

    return await runWithTenant(event.organizationId, async () => {
    // Domain logic — auth matrix (assignment / H3 org-bound admin),
    // the H6 reviewable-status + COI + empty-payload gates, criteria
    // validation, the upsert, and the audit row — lives in
    // abstract-service.submitAbstractReview (review H7: this route + two MCP
    // executors used to carry three drifting copies). This route keeps
    // session auth, Zod shape validation, and HTTP mapping.
    const result = await submitAbstractReview({
      eventId,
      abstractId,
      reviewerUserId: session.user.id,
      actor: {
        userId: session.user.id,
        role: session.user.role,
        organizationId: session.user.organizationId,
        tokenVersion: session.user.tokenVersion ?? 0,
      },
      overallScore: data.overallScore,
      criteriaScores: data.criteriaScores,
      scoreScale: data.scoreScale,
      reviewNotes: data.reviewNotes,
      recommendedFormat: data.recommendedFormat,
      confidence: data.confidence,
      source: "rest",
      requestIp: getClientIp(req),
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.message, code: result.code },
        { status: HTTP_STATUS_FOR_SUBMIT_CODE[result.code] },
      );
    }

    return NextResponse.json(
      { success: true, submission: result.submission },
      { status: result.wasCreate ? 201 : 200 },
    );
    });
  } catch (err) {
    apiLogger.error({ err, msg: "submit-review:failed" });
    return NextResponse.json(
      {
        error: "Failed to submit review",
        code: "SUBMIT_REVIEW_FAILED",
        details: err instanceof Error ? err.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}
