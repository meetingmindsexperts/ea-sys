import { assignedToReviewWhere, isOwnAbstract, linkedRoleAbstractFilter } from "@/lib/abstract-reviewer-access";
import { NextResponse } from "next/server";
import { can } from "@/lib/permissions/can";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db, tenantTransaction } from "@/lib/db";
import { findGatedEvent } from "@/lib/tenant/event-tenant";
import { runWithTenant } from "@/lib/tenant-context";
import { apiLogger } from "@/lib/logger";
import { abstractIntakeClosed } from "@/lib/abstract-intake";
import { requirePermission } from "@/lib/permissions/require-permission";
import { checkRateLimit, getClientIp } from "@/lib/security";
import { refreshEventStats } from "@/lib/event-stats";
import { coAuthorsSchema, normalizeCoAuthors } from "@/lib/abstract-coauthors";
import { countWords } from "@/lib/abstract-content";
import {
  ABSTRACT_STATUSES_COUNTING_TOWARD_LIMIT,
  LIMIT_ERROR_CODES,
  exceedsAbstractLimit,
  readAbstractLimits,
} from "@/lib/abstract-limits";
import {
  changeAbstractStatus,
  type AbstractTransitionStatus,
  type ChangeAbstractStatusErrorCode,
} from "@/services/abstract-service";
import { optimisticLockField } from "@/lib/optimistic-lock";
import { sendAbstractSubmissionConfirmation } from "@/lib/abstract-notifications";
import { notifyEventAdmins } from "@/lib/notifications";
import { editTypeWrite } from "@/lib/abstract-requested-type";
import { presentationTypeKeySchema, isPresentationTypeOffered, offeredPresentationTypeNames } from "@/lib/abstract-presentation-types";
import { loadPresentationTypesStrict } from "@/lib/abstract-presentation-types-server";
import { missingProfileFields, profileIncompletePayload, PROFILE_COMPLETENESS_SELECT } from "@/lib/submitter-profile-completeness";
import { loadEventPersonFieldRules } from "@/lib/person-field-rules";
import {
  isThemeMissing, THEME_REQUIRED_CODE, THEME_REQUIRED_MESSAGE,
  isSubThemeMissing, SUB_THEME_REQUIRED_CODE, SUB_THEME_REQUIRED_MESSAGE,
} from "@/lib/abstract-theme-requirement";

// HTTP status mapping for the service's domain error codes. Kept local to
// the REST caller — the service never knows about HTTP.
const HTTP_STATUS_FOR_ABSTRACT_ERROR: Record<ChangeAbstractStatusErrorCode, number> = {
  ABSTRACT_NOT_FOUND: 404,
  ABSTRACT_WITHDRAWN: 400,
  INSUFFICIENT_REVIEWS: 400,
  INVALID_STATUS: 400,
  STATUS_CHANGED: 409,
  UNKNOWN: 500,
};

// Sprint B: review scoring moved to AbstractReviewSubmission rows.
// This PUT handles abstract metadata + status transitions only.
// Individual reviewer submissions go through POST /submissions.
const updateAbstractSchema = z.object({
  ...optimisticLockField,
  title: z.string().min(1).max(500).optional(),
  // Word caps are per-event (settings.abstractLimits); enforced in the handler
  // once the event and the abstract's CURRENT values are both known, because
  // lowering a cap must never make existing work unsavable.
  content: z.string().min(1).max(50000).optional(),
  trackId: z.string().max(100).nullable().optional(),
  themeId: z.string().max(100).nullable().optional(),
  subThemeId: z.string().max(100).nullable().optional(),
  specialty: z.string().max(255).optional(),
  presentationType: presentationTypeKeySchema.nullable().optional(),
  coAuthors: coAuthorsSchema.optional(),
  status: z.enum(["DRAFT", "SUBMITTED", "UNDER_REVIEW", "ACCEPTED", "REJECTED", "REVISION_REQUESTED", "WITHDRAWN"]).optional(),
  /** Organizer/chair override: bypass the requiredReviewCount gate. Logged. */
  forceStatus: z.boolean().optional(),
});

interface RouteParams {
  params: Promise<{ eventId: string; abstractId: string }>;
}

// An explicit sub-theme wins; otherwise a theme change clears the stale one.
function subThemeUpdate(subThemeId: string | null | undefined, clearStaleSubTheme: boolean) {
  if (subThemeId !== undefined) return { subThemeId };
  return clearStaleSubTheme ? { subThemeId: null } : {};
}

export async function GET(req: Request, { params }: RouteParams) {
  try {
    const [session, { eventId, abstractId }] = await Promise.all([auth(), params]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Staff holding `abstracts.read`, reviewers (assigned to it) and authors
    // (their own). Not registrants.
    const gate = requirePermission(session, "abstracts.read", {
      route: "events/[eventId]/abstracts/[abstractId]:GET",
      eventId,
      onMissing: "hide",
      linkedRoles: ["REVIEWER", "SUBMITTER"],
    });
    if (!gate.ok) return gate.response;

    // Resolve the event FIRST — its org opens the tenant wrap (RESOURCE org,
    // so an org-null SUBMITTER caller works). The swept abstract read runs
    // INSIDE the wrap.
    const event = await findGatedEvent(gate, {
      select: { id: true, organizationId: true },
    });

    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    return await runWithTenant(event.organizationId, async () => {
    const abstract = await db.abstract.findFirst({
      where: {
        id: abstractId,
        eventId,
        ...linkedRoleAbstractFilter(session.user),
      },
      include: {
        speaker: true,
        track: true,
        theme: { select: { id: true, name: true } },
        subTheme: { select: { id: true, name: true } },
        eventSession: {
          include: {
            track: true,
            speakers: {
              include: {
                speaker: true,
              },
            },
          },
        },
        // The other way onto the programme: a topic in a session. The page asks
        // both before it offers Change author (abstract-author-change.ts).
        sessionTopic: { select: { id: true } },
      },
    });

    if (!abstract) {
      return NextResponse.json({ error: "Abstract not found" }, { status: 404 });
    }

    if (
      session.user.role === "SUBMITTER" &&
      abstract.speaker?.userId !== session.user.id
    ) {
      return NextResponse.json({ error: "Abstract not found" }, { status: 404 });
    }

    // A secret minted per abstract; no reader of this page needs it.
    const payload: Partial<typeof abstract> = { ...abstract };
    delete payload.managementToken;
    return NextResponse.json(payload);
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error fetching abstract" });
    return NextResponse.json(
      { error: "Failed to fetch abstract" },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request, { params }: RouteParams) {
  try {
    const [session, { eventId, abstractId }] = await Promise.all([auth(), params]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Staff who may edit abstracts; reviewers (review status only, below) and
    // authors (their own, below). Not registrants, not read-only staff.
    const gate = requirePermission(session, "abstracts.update", {
      route: "events/[eventId]/abstracts/[abstractId]:PUT",
      eventId,
      linkedRoles: ["REVIEWER", "SUBMITTER"],
    });
    if (!gate.ok) return gate.response;

    // Resolve the event FIRST — its org opens the tenant wrap (RESOURCE org,
    // so an org-null REVIEWER/SUBMITTER caller works). The swept abstract read +
    // all downstream swept writes run INSIDE the wrap.
    const event = await findGatedEvent(gate, {
      select: { id: true, organizationId: true, name: true, settings: true, eventType: true },
    });

    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    return await runWithTenant(event.organizationId, async () => {
    // A reviewer sets the status only of an abstract assigned to them; the
    // event's reviewer pool alone is not enough (Nov 10, 2026).
    const existingAbstract = await db.abstract.findFirst({
      where: {
        id: abstractId,
        eventId,
        ...(session.user.role === "REVIEWER" ? assignedToReviewWhere(session.user.id) : {}),
      },
      include: { speaker: { select: { userId: true, email: true, ...PROFILE_COMPLETENESS_SELECT } } },
    });

    if (!existingAbstract) {
      return NextResponse.json({ error: "Abstract not found" }, { status: 404 });
    }

    const body = await req.json();
    const validated = updateAbstractSchema.safeParse(body);

    if (!validated.success) {
      const details = validated.error.flatten();
      apiLogger.warn({ msg: "Abstract update validation failed", eventId, abstractId, userId: session.user.id, errors: details });
      return NextResponse.json(
        { error: "Invalid input", details },
        { status: 400 }
      );
    }

    const data = validated.data;

    // A reviewer decides; they do not rewrite the author's work. Until Oct 2,
    // 2026 a reviewer could change any field of an abstract in their pool.
    if (session.user.role === "REVIEWER") {
      const contentFields = Object.keys(data).filter((k) => k !== "status" && k !== "expectedUpdatedAt");
      if (contentFields.length > 0) {
        apiLogger.warn({ msg: "abstracts:reviewer-content-edit-refused", eventId, abstractId, userId: session.user.id, fields: contentFields });
        return NextResponse.json({ error: "Reviewers can change the review status only", code: "REVIEWER_STATUS_ONLY" }, { status: 403 });
      }
    }

    // Staff who may set any status: holders of abstracts.update (a reviewer or
    // submitter reaches this route through their assignment or authorship, with no grant).
    const isAdmin = can(gate.principal, "abstracts.update");
    const isReviewer = session.user.role === "REVIEWER";
    const canReview = isAdmin || isReviewer;
    const reviewStatuses = ["UNDER_REVIEW", "ACCEPTED", "REJECTED", "REVISION_REQUESTED"];

    // SUBMITTER restrictions: own abstracts only; can act ONLY while DRAFT
    // (edit + submit). Once submitted, editing + withdrawal are locked — the
    // author must contact the organizer team. Can never set review statuses.
    if (session.user.role === "SUBMITTER") {
      if (existingAbstract.speaker?.userId !== session.user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (data.status && reviewStatuses.includes(data.status)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      // Withdrawal is an organizer action — authors can't withdraw.
      if (data.status === "WITHDRAWN") {
        return NextResponse.json(
          {
            error: "To withdraw an abstract, please contact the organizer team.",
            code: "WITHDRAW_NOT_ALLOWED",
          },
          { status: 403 }
        );
      }
      // Only a DRAFT is editable/submittable by its author. Any submitted (or
      // later) abstract is locked to the author.
      if (existingAbstract.status !== "DRAFT") {
        return NextResponse.json(
          {
            error: "This abstract has already been submitted. To edit or withdraw it, please contact the organizer team.",
            code: "SUBMITTED_LOCKED",
          },
          { status: 403 }
        );
      }
      // Submitters can't force status transitions
      if (data.forceStatus) {
        return NextResponse.json({ error: "Only admins can force status" }, { status: 403 });
      }
      // An AUTHOR cannot send in a draft once the event has stopped taking
      // abstracts (abstract-intake.ts). Staff still can, on someone's behalf.
      // An author's only submission is DRAFT to SUBMITTED (anything later was
      // refused just above). Asked BEFORE the profile gate, as in POST: an
      // author must not be sent to complete My Details and then be told the
      // deadline has passed.
      if (data.status === "SUBMITTED") {
        const closed = abstractIntakeClosed(event);
        if (closed) {
          apiLogger.warn({ msg: "abstracts:intake-closed", eventId, abstractId, userId: session.user.id, code: closed.code, door: "submit-draft" });
          return NextResponse.json({ error: closed.message, code: closed.code }, { status: 403 });
        }
      }
      // Hard gate (Aug 5, 2026): submitting (DRAFT → SUBMITTED) requires a
      // complete profile. Draft edits stay allowed — only the submission is
      // blocked. The edit page redirects to My Details first; this covers a
      // direct API call.
      if (data.status === "SUBMITTED" && existingAbstract.speaker) {
        const missing = missingProfileFields(existingAbstract.speaker, await loadEventPersonFieldRules(event));
        if (missing.length > 0) {
          apiLogger.warn({ msg: "abstract-submit:profile-incomplete-block", eventId, abstractId, userId: session.user.id, missing });
          return NextResponse.json(profileIncompletePayload(missing), { status: 403 });
        }
      }
    }

    // A reviewer does not decide their own abstract. Staff are not stopped here:
    // a small team may have one organiser, and what they do is on the audit trail.
    if (isReviewer && data.status && isOwnAbstract(existingAbstract.speaker, session.user)) {
      apiLogger.warn({ msg: "abstracts:own-abstract-status-refused", eventId, abstractId, userId: session.user.id, status: data.status });
      return NextResponse.json({ error: "This is your own abstract, so you cannot decide it.", code: "OWN_ABSTRACT" }, { status: 403 });
    }

    // Nor one on which they have a declared conflict.
    if (isReviewer && data.status) {
      const assignment = await db.abstractReviewer.findUnique({
        where: { abstractId_userId: { abstractId, userId: session.user.id } },
        select: { conflictFlag: true },
      });
      if (assignment?.conflictFlag) {
        apiLogger.warn({ msg: "abstracts:conflict-status-refused", eventId, abstractId, userId: session.user.id, status: data.status });
        return NextResponse.json({ error: "A conflict of interest is recorded for you on this abstract.", code: "CONFLICT_OF_INTEREST" }, { status: 403 });
      }
    }

    // Only ADMIN/SUPER_ADMIN/ORGANIZER/REVIEWER can set review statuses
    if (!canReview && data.status && reviewStatuses.includes(data.status)) {
      return NextResponse.json(
        { error: "Only reviewers and admins can set review status" },
        { status: 403 }
      );
    }

    // forceStatus override is admin-only
    if (data.forceStatus && !isAdmin) {
      return NextResponse.json(
        { error: "Only admins can bypass the review-count gate" },
        { status: 403 }
      );
    }

    // Verify track exists if provided
    if (data.trackId) {
      const track = await db.track.findFirst({
        where: { id: data.trackId, eventId },
      });
      if (!track) {
        return NextResponse.json({ error: "Track not found" }, { status: 404 });
      }
    }

    // Verify theme belongs to this event if provided
    if (data.themeId) {
      const theme = await db.abstractTheme.findFirst({
        where: { id: data.themeId, eventId },
        select: { id: true },
      });
      if (!theme) {
        return NextResponse.json({ error: "Theme not found" }, { status: 404 });
      }
    }

    // A sub-theme must belong to the theme the abstract will END UP on, not
    // merely to the event — otherwise changing the theme while keeping an old
    // sub-theme would leave a mismatched pair.
    const resultingThemeIdForSub =
      data.themeId !== undefined ? data.themeId : existingAbstract.themeId;
    if (data.subThemeId) {
      const subTheme = await db.abstractSubTheme.findFirst({
        where: { id: data.subThemeId, eventId, themeId: resultingThemeIdForSub ?? undefined },
        select: { id: true },
      });
      if (!subTheme) {
        apiLogger.warn({ msg: "abstract-update:sub-theme-not-in-theme", eventId, abstractId, subThemeId: data.subThemeId, userId: session.user.id });
        return NextResponse.json({ error: "Sub-theme not found for that theme" }, { status: 404 });
      }
    }
    // Changing theme without restating the sub-theme would strand the old one
    // under the new theme, so clear it unless the caller set one explicitly.
    const themeChanged =
      data.themeId !== undefined && data.themeId !== existingAbstract.themeId;
    const clearStaleSubTheme = themeChanged && data.subThemeId === undefined;

    const isReview = data.status && reviewStatuses.includes(data.status);
    // A (re)submission = moving the abstract INTO SUBMITTED from one of its
    // EDITABLE states — DRAFT (first submit) OR REVISION_REQUESTED (resubmit
    // after addressing feedback). Both re-stamp submittedAt and re-notify.
    // Crucially, →SUBMITTED from a DECIDED/terminal state (ACCEPTED / REJECTED /
    // WITHDRAWN / UNDER_REVIEW) is NOT a submission — it's an un-decision, and
    // must be refused by the H1 guard below rather than silently treated as a
    // resubmission (which the old `!== "SUBMITTED"` definition did).
    const isSubmission =
      data.status === "SUBMITTED" &&
      (existingAbstract.status === "DRAFT" || existingAbstract.status === "REVISION_REQUESTED");
    // Per-event limits, with the grandfathering rule: a value already over a
    // newly-lowered cap may be kept or trimmed, never grown. Passing the
    // EXISTING count as the third argument is what encodes that.
    const limits = readAbstractLimits(event.settings);

    if (data.title !== undefined) {
      const nextWords = countWords(data.title);
      if (exceedsAbstractLimit(nextWords, limits.maxTitleWords, countWords(existingAbstract.title))) {
        apiLogger.warn({ msg: "abstract-update:title-too-long", eventId, abstractId, userId: session.user.id, nextWords, cap: limits.maxTitleWords });
        return NextResponse.json(
          { error: `The title must be ${limits.maxTitleWords} words or fewer (yours is ${nextWords}).`, code: LIMIT_ERROR_CODES.title },
          { status: 400 },
        );
      }
    }

    if (data.content !== undefined) {
      const nextWords = countWords(data.content);
      if (exceedsAbstractLimit(nextWords, limits.maxContentWords, countWords(existingAbstract.content))) {
        apiLogger.warn({ msg: "abstract-update:content-too-long", eventId, abstractId, userId: session.user.id, nextWords, cap: limits.maxContentWords });
        return NextResponse.json(
          { error: `The abstract must be ${limits.maxContentWords} words or fewer (yours is ${nextWords}).`, code: LIMIT_ERROR_CODES.content },
          { status: 400 },
        );
      }
    }

    if (data.coAuthors !== undefined) {
      const nextCount = normalizeCoAuthors(data.coAuthors).length;
      const existingCount = normalizeCoAuthors(existingAbstract.coAuthors).length;
      if (exceedsAbstractLimit(nextCount, limits.maxCoAuthors, existingCount)) {
        apiLogger.warn({ msg: "abstract-update:too-many-co-authors", eventId, abstractId, userId: session.user.id, nextCount, cap: limits.maxCoAuthors });
        return NextResponse.json(
          { error: `This event allows up to ${limits.maxCoAuthors} co-authors per abstract.`, code: LIMIT_ERROR_CODES.coAuthors },
          { status: 400 },
        );
      }
    }

    // Pool limit, on the DRAFT/REVISION_REQUESTED -> SUBMITTED transition only.
    // THIS abstract is excluded from the count: it is the one being submitted,
    // and it is not yet in a counting status.
    if (
      isSubmission &&
      session.user.role === "SUBMITTER" &&
      limits.maxAbstractsPerSubmitter !== null &&
      existingAbstract.speakerId
    ) {
      const held = await db.abstract.count({
        where: {
          eventId,
          speakerId: existingAbstract.speakerId,
          id: { not: abstractId },
          status: { in: ABSTRACT_STATUSES_COUNTING_TOWARD_LIMIT },
        },
      });
      if (held >= limits.maxAbstractsPerSubmitter) {
        apiLogger.warn({ msg: "abstract-update:submitter-limit-reached", eventId, abstractId, userId: session.user.id, held, cap: limits.maxAbstractsPerSubmitter });
        return NextResponse.json(
          {
            error: `You have reached this event's limit of ${limits.maxAbstractsPerSubmitter} abstract${limits.maxAbstractsPerSubmitter === 1 ? "" : "s"}. Withdraw one before submitting another, or contact the organizing team.`,
            code: LIMIT_ERROR_CODES.perSubmitter,
            meta: { held, limit: limits.maxAbstractsPerSubmitter },
          },
          { status: 400 },
        );
      }
    }

    // Presentation type is mandatory to submit (a DRAFT can have it blank).
    if (isSubmission && !(data.presentationType ?? existingAbstract.presentationType)) {
      return NextResponse.json(
        { error: "Presentation type is required to submit an abstract", code: "PRESENTATION_TYPE_REQUIRED" },
        { status: 400 }
      );
    }
    // Theme is mandatory to submit when the event HAS themes (owner, Aug 7
    // 2026) — the same conditional shape as the create path, and exempt for
    // drafts. Reads the RESULTING theme so an abstract that already carries one
    // is not asked again on a resubmission.
    if (isSubmission) {
      const resultingThemeId = data.themeId !== undefined ? data.themeId : existingAbstract.themeId;
      if (!resultingThemeId) {
        const themeCount = await db.abstractTheme.count({ where: { eventId } });
        if (isThemeMissing(themeCount > 0, resultingThemeId)) {
          apiLogger.warn({ msg: "abstract-update:theme-required", eventId, abstractId, userId: session.user.id });
          return NextResponse.json(
            { error: THEME_REQUIRED_MESSAGE, code: THEME_REQUIRED_CODE },
            { status: 400 },
          );
        }
      }
    }
    // Sub-theme required to submit when the RESULTING theme has any.
    if (isSubmission) {
      let resultingSubThemeId = data.subThemeId !== undefined ? data.subThemeId : existingAbstract.subThemeId;
      if (clearStaleSubTheme) resultingSubThemeId = null;
      if (!resultingSubThemeId && resultingThemeIdForSub) {
        const subCount = await db.abstractSubTheme.count({ where: { themeId: resultingThemeIdForSub } });
        if (isSubThemeMissing(subCount > 0, resultingSubThemeId)) {
          apiLogger.warn({ msg: "abstract-update:sub-theme-required", eventId, abstractId, userId: session.user.id });
          return NextResponse.json(
            { error: SUB_THEME_REQUIRED_MESSAGE, code: SUB_THEME_REQUIRED_CODE },
            { status: 400 },
          );
        }
      }
    }
    // The event only offers the presentation types it ticked from its
    // organisation's list. Enforced on a CHANGE only: an abstract may always
    // KEEP its existing type after the organizer narrows the offering, so an
    // unrelated edit is never forced to change it.
    const choosesNewType = !!data.presentationType && data.presentationType !== existingAbstract.presentationType;
    const presentationTypes = choosesNewType ? await loadPresentationTypesStrict(event.organizationId) : [];
    if (choosesNewType && !isPresentationTypeOffered(event.settings, presentationTypes, data.presentationType!)) {
      apiLogger.warn({ msg: "abstract-update:presentation-type-not-offered", eventId, abstractId, presentationType: data.presentationType, userId: session.user.id });
      return NextResponse.json(
        {
          error: `This event does not offer ${data.presentationType} presentations. Offered: ${offeredPresentationTypeNames(event.settings, presentationTypes)}.`,
          code: "PRESENTATION_TYPE_NOT_OFFERED",
        },
        { status: 400 },
      );
    }
    // WITHDRAWN transitions aren't in `reviewStatuses` (reviewers don't set
    // that) but still need the service's terminal-state bookkeeping.
    const isTerminal = data.status === "WITHDRAWN" && existingAbstract.status !== "WITHDRAWN";

    // The type is the author's request only while it is their draft or their own
    // edit; otherwise it is the organiser's decision and the request is kept.
    const typeWrite = editTypeWrite(data.presentationType, existingAbstract);
    const typeChanged = "presentationType" in typeWrite;

    // Review + terminal transitions go through the service so the gate
    // check, audit log, notification, and stats refresh are identical to
    // the MCP agent path. Field-only updates (title/content/trackId/etc.)
    // and DRAFT → SUBMITTED transitions stay inline — they aren't exposed
    // via MCP and have no drift risk.
    if ((isReview || isTerminal) && data.status) {
      const result = await changeAbstractStatus({
        eventId,
        // Use the EVENT's org (always set), not the caller's — a REVIEWER is
        // org-independent (organizationId = null), which previously produced a
        // Prisma validation error inside changeAbstractStatus's org-scoped where.
        organizationId: event.organizationId,
        userId: session.user.id,
        abstractId,
        newStatus: data.status as AbstractTransitionStatus,
        forceStatus: data.forceStatus === true,
        // A type set with the decision is written and recorded by the service
        // in the same claim, so the history keeps the type it replaced.
        ...(data.presentationType && { presentationType: data.presentationType }),
        source: "rest",
        requestIp: getClientIp(req),
      });

      if (!result.ok) {
        const status = HTTP_STATUS_FOR_ABSTRACT_ERROR[result.code] ?? 500;
        return NextResponse.json(
          { error: result.message, code: result.code, ...(result.meta ?? {}) },
          { status },
        );
      }

      // Apply any concurrent field updates in the same request. The service
      // already persisted `status` + `reviewedAt`; this pass handles the
      // other fields so a single PUT can set e.g. track + ACCEPTED together
      // (matching the pre-refactor behaviour).
      const fieldUpdates = {
        ...(data.title && { title: data.title }),
        ...(data.content && { content: data.content }),
        ...(data.trackId !== undefined && { trackId: data.trackId }),
        ...(data.themeId !== undefined && { themeId: data.themeId }),
        ...subThemeUpdate(data.subThemeId, clearStaleSubTheme),
        ...(data.specialty !== undefined && { specialty: data.specialty || null }),
        ...(data.presentationType === null && typeWrite),
        ...(data.coAuthors !== undefined && { coAuthors: normalizeCoAuthors(data.coAuthors) }),
      };
      const hasFieldUpdates = Object.keys(fieldUpdates).length > 0;

      const include = {
        speaker: true,
        track: true,
        eventSession: true,
        event: { select: { slug: true, name: true } },
      };
      // Only one DB round-trip on each branch — if field updates are present,
      // `update` returns the post-write row; otherwise `findFirst` returns
      // the post-service-write row.
      const abstract = hasFieldUpdates
        ? await db.abstract.update({ where: { id: abstractId }, data: fieldUpdates, include })
        : await db.abstract.findFirst({ where: { id: abstractId }, include });
      return NextResponse.json(abstract);
    }

    // H1: the field-only path must NEVER perform an arbitrary status
    // transition. Review + terminal transitions already routed to the gated
    // service above (which validates them + audits + notifies). The ONLY
    // status write allowed on this blind path is a (re)submission INTO
    // SUBMITTED, or a status equal to the current one (a no-op re-save). Any
    // other value — e.g. a REVIEWER or a REGISTRANT PUTting {status:"DRAFT"}
    // or {status:"SUBMITTED"} to un-decide an ACCEPTED/WITHDRAWN abstract —
    // would slip past every gate and blindly write, reversing the decision
    // and (for SUBMITTED) re-firing the submission email. Refuse it.
    if (data.status && !isSubmission && data.status !== existingAbstract.status) {
      apiLogger.warn({
        msg: "abstract:invalid-status-transition-on-field-path",
        abstractId, eventId, userId: session.user.id, role: session.user.role,
        from: existingAbstract.status, to: data.status,
      });
      return NextResponse.json(
        {
          error: "That status change can't be made here — use the review decision or withdraw actions.",
          code: "INVALID_STATUS_TRANSITION",
        },
        { status: 400 },
      );
    }

    // Non-status-change path: field-only updates (optionally with a
    // DRAFT → SUBMITTED transition by the submitter).
    //
    // Optimistic lock (W2-F8). When supplied, the conditional updateMany
    // rejects stale writes — multiple reviewers/chair editing the same
    // abstract simultaneously is a real concurrency hazard.
    const expectedUpdatedAt = data.expectedUpdatedAt;
    if (!expectedUpdatedAt) {
      apiLogger.warn({
        msg: "optimistic-lock:missing-expectedUpdatedAt",
        resource: "abstract",
        resourceId: abstractId,
      });
    }

    const updateRes = await db.abstract.updateMany({
      where: {
        id: abstractId,
        ...(expectedUpdatedAt && { updatedAt: new Date(expectedUpdatedAt) }),
      },
      data: {
        ...(data.title && { title: data.title }),
        ...(data.content && { content: data.content }),
        ...(data.trackId !== undefined && { trackId: data.trackId }),
        ...(data.themeId !== undefined && { themeId: data.themeId }),
        ...subThemeUpdate(data.subThemeId, clearStaleSubTheme),
        ...(data.specialty !== undefined && { specialty: data.specialty || null }),
        ...typeWrite,
        ...(data.coAuthors !== undefined && { coAuthors: normalizeCoAuthors(data.coAuthors) }),
        ...(data.status && { status: data.status }),
        ...(isSubmission && { submittedAt: new Date() }),
        updatedAt: new Date(),
      },
    });

    if (updateRes.count === 0) {
      const stillExists = await db.abstract.findFirst({
        where: { id: abstractId, eventId },
        select: { id: true },
      });
      if (!stillExists) {
        return NextResponse.json({ error: "Abstract not found" }, { status: 404 });
      }
      apiLogger.info({ msg: "abstract:stale-write-rejected", abstractId, eventId, userId: session.user.id });
      return NextResponse.json(
        {
          error: "This abstract was modified by someone else after you opened it. Reload the latest version and try again.",
          code: "STALE_WRITE",
        },
        { status: 409 }
      );
    }

    const abstract = await db.abstract.findUniqueOrThrow({
      where: { id: abstractId },
      include: {
        speaker: true,
        track: true,
        eventSession: true,
        event: { select: { slug: true, name: true } },
      },
    });

    refreshEventStats(eventId);

    db.auditLog.create({
      data: {
        eventId,
        userId: session.user.id,
        action: "UPDATE",
        entityType: "Abstract",
        entityId: abstract.id,
        changes: {
          before: { status: existingAbstract.status, ...(typeChanged && { presentationType: existingAbstract.presentationType }) },
          after: { status: abstract.status, ...(typeChanged && { presentationType: abstract.presentationType }) },
          source: "api",
          fieldsChanged: Object.keys(data),
          ip: getClientIp(req),
        },
      },
    }).catch((err) => apiLogger.error({ err, eventId, abstractId }, "abstract-update:audit-log-failed"));

    // (Re)submission notification — the PUT path was previously silent on
    // submit, so a REVISION_REQUESTED→SUBMITTED resubmit went unnoticed by
    // reviewers/organizers and unconfirmed to the author. Mirror the create
    // POST: confirm to the submitter + notify organizers the abstract is back
    // for review. Both non-blocking.
    if (isSubmission && abstract.speaker) {
      const isResubmit = existingAbstract.status === "REVISION_REQUESTED";
      // Shared helper (also used by the create POST + the manual resend route)
      // — fixes the drift where this path's inline copy dropped
      // presentationType/theme/authorName/coAuthorNames from the email vars.
      sendAbstractSubmissionConfirmation({
        eventId,
        organizationId: session.user.organizationId ?? null,
        eventName: abstract.event?.name || "",
        eventSlug: abstract.event?.slug ?? null,
        abstractId: abstract.id,
        abstractTitle: abstract.title,
        serialId: abstract.serialId,
        speaker: abstract.speaker,
        triggeredByUserId: session.user.id,
      }).catch((err) => apiLogger.error({ err, msg: "Failed to send abstract resubmission confirmation email" }));

      notifyEventAdmins(eventId, {
        type: "ABSTRACT",
        title: isResubmit ? "Abstract Resubmitted" : "New Abstract Submitted",
        setting: "notifyOnAbstractSubmission" as const,
        message: `"${abstract.title}" ${isResubmit ? "resubmitted (revision)" : "submitted"} by ${abstract.speaker.firstName} ${abstract.speaker.lastName}`,
        link: `/events/${eventId}/abstracts`,
      }).catch((err) => apiLogger.error({ err, msg: "Failed to send abstract submission notification" }));
    }

    return NextResponse.json(abstract);
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error updating abstract" });
    return NextResponse.json(
      { error: "Failed to update abstract" },
      { status: 500 }
    );
  }
}

/** How many abstracts one person may delete in an hour. In CLAUDE.md's rate limit table. */
const ABSTRACT_DELETE_LIMIT = 60;
const ABSTRACT_DELETE_WINDOW_SECONDS = 60 * 60;

export async function DELETE(req: Request, { params }: RouteParams) {
  try {
    const [session, { eventId, abstractId }] = await Promise.all([auth(), params]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // `abstracts.delete`: the super admin and admins among the built-in roles
    // (admins since Nov 17, 2026), plus any custom role that ticks it. Never an
    // organizer, never an API key.
    const gate = requirePermission(session, "abstracts.delete", {
      route: "events/[eventId]/abstracts/[abstractId]:DELETE",
      eventId,
    });
    if (!gate.ok) return gate.response;

    // Per person, after the permission check so a refused caller spends none
    // of it. It counts ATTEMPTS (a 404 or a refused linked abstract spends one
    // too). A delete is one abstract at a time and permanent; 60 an hour is
    // room for clearing out test and duplicate submissions by hand, and slows
    // a script to that pace with a log line for each refusal. It does not stop
    // one: the counter is per container and starts again on a deploy
    // (review of 35e73eae).
    const rl = checkRateLimit({
      key: `abstract-delete:${session.user.id}`,
      limit: ABSTRACT_DELETE_LIMIT,
      windowMs: ABSTRACT_DELETE_WINDOW_SECONDS * 1000,
    });
    if (!rl.allowed) {
      apiLogger.warn({ msg: "abstracts:delete-rate-limited", eventId, abstractId, userId: session.user.id, retryAfterSeconds: rl.retryAfterSeconds });
      return NextResponse.json(
        {
          error: "Too many delete attempts in a short time. Try again later.",
          code: "RATE_LIMITED",
          retryAfterSeconds: rl.retryAfterSeconds,
          limit: ABSTRACT_DELETE_LIMIT,
          windowSeconds: ABSTRACT_DELETE_WINDOW_SECONDS,
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
      );
    }

    // Resolve the event FIRST — its org opens the tenant wrap. The swept
    // abstract read + delete run INSIDE the wrap.
    const event = await findGatedEvent(gate, {
      select: { id: true, organizationId: true },
    });

    if (!event) {
      apiLogger.warn({ msg: "abstracts:delete-event-not-found", eventId, abstractId, userId: session.user.id });
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    return await runWithTenant(event.organizationId, async () => {
    const abstract = await db.abstract.findFirst({
      where: {
        id: abstractId,
        eventId,
      },
      include: {
        eventSession: true,
        // Deleting the abstract deletes these with it (both cascade), and the
        // audit row below is the only copy left: the reviewer assignments and
        // every submitted review, with its scores and notes. Until Nov 17,
        // 2026 the copy held the abstract's own row alone, so the reviews of
        // a deleted abstract were gone for good (review of 35e73eae).
        reviewers: true,
        submissions: true,
      },
    });

    if (!abstract) {
      apiLogger.warn({ msg: "abstracts:delete-abstract-not-found", eventId, abstractId, userId: session.user.id });
      return NextResponse.json({ error: "Abstract not found" }, { status: 404 });
    }

    // Don't allow deletion if linked to a session
    if (abstract.eventSession) {
      apiLogger.warn({ msg: "abstracts:delete-refused-linked-to-session", eventId, abstractId, sessionId: abstract.eventSession.id, userId: session.user.id });
      return NextResponse.json(
        { error: "Cannot delete abstract that is linked to a session" },
        { status: 400 }
      );
    }

    // One transaction: the abstract is not deleted unless its copy is written.
    await tenantTransaction(async (tx) => {
      await tx.abstract.delete({
        where: { id: abstractId },
      });
      await tx.auditLog.create({
        data: {
          eventId,
          userId: session.user.id,
          action: "DELETE",
          entityType: "Abstract",
          entityId: abstractId,
          changes: { deleted: abstract, ip: getClientIp(req) },
        },
      });
    });

    apiLogger.info({
      msg: "Abstract deleted",
      eventId,
      abstractId,
      title: abstract.title,
      status: abstract.status,
      reviewersDeleted: abstract.reviewers.length,
      reviewsDeleted: abstract.submissions.length,
      userId: session.user.id,
    });

    // The event's abstract counts by status are a stored total, read by the
    // agent's `get_event_stats` tool (nothing on screen reads it). Create and
    // update refresh it; the delete did not, so the agent's count stayed one
    // too high until the next abstract changed.
    refreshEventStats(eventId);

    return NextResponse.json({ success: true });
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error deleting abstract" });
    return NextResponse.json(
      { error: "Failed to delete abstract" },
      { status: 500 }
    );
  }
}
