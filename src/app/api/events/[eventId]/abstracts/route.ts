import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AbstractStatus, type Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { db, tenantTransaction } from "@/lib/db";
import { findGatedEvent } from "@/lib/tenant/event-tenant";
import { runWithTenant } from "@/lib/tenant-context";
import { getNextAbstractSerialId } from "@/lib/abstract-serial";
import { apiLogger } from "@/lib/logger";
import { requirePermission } from "@/lib/permissions/require-permission";
import { can } from "@/lib/permissions/can";
import { eventFactsOf } from "@/lib/permissions/event-facts";
import { recordExport } from "@/lib/audit-data-transfer";
import { buildEntriesDocx, DOCX_CONTENT_TYPE } from "@/lib/docx-export";
import { abstractToDocxEntry, exportSubtitle } from "@/lib/submission-docx-export";
import { toCsvRow } from "@/lib/csv-escape";
import { formatAbstractSerial } from "@/lib/abstract-serial";
import { getTitleLabel } from "@/lib/utils";
import { abstractListStatusFilter } from "@/lib/abstract-draft-visibility";
import { getClientIp } from "@/lib/security";
import { meanOverallScore } from "@/lib/abstract-review";
import { buildReviewScoresCsv } from "@/lib/abstract-review-scores-report";
import { abstractIntakeClosed } from "@/lib/abstract-intake";
import { readReviewScoreScale } from "@/lib/abstract-score";
import { sendAbstractSubmissionConfirmation } from "@/lib/abstract-notifications";
import { notifyEventAdmins } from "@/lib/notifications";
import { refreshEventStats } from "@/lib/event-stats";
import { coAuthorsSchema, normalizeCoAuthors } from "@/lib/abstract-coauthors";
import { countWords } from "@/lib/abstract-content";
import {
  ABSTRACT_STATUSES_COUNTING_TOWARD_LIMIT,
  LIMIT_ERROR_CODES,
  exceedsAbstractLimit,
  readAbstractLimits,
} from "@/lib/abstract-limits";
import { authorTypeWrite } from "@/lib/abstract-requested-type";
import { presentationTypeKeySchema, isPresentationTypeOffered, offeredPresentationTypeNames } from "@/lib/abstract-presentation-types";
import { loadPresentationTypes, loadPresentationTypesStrict } from "@/lib/abstract-presentation-types-server";
import { isOwnAbstract, linkedRoleAbstractFilter } from "@/lib/abstract-reviewer-access";
import { missingProfileFields, profileIncompletePayload, PROFILE_COMPLETENESS_SELECT } from "@/lib/submitter-profile-completeness";
import { loadEventPersonFieldRules } from "@/lib/person-field-rules";
import {
  isThemeMissing, THEME_REQUIRED_CODE, THEME_REQUIRED_MESSAGE,
  isSubThemeMissing, SUB_THEME_REQUIRED_CODE, SUB_THEME_REQUIRED_MESSAGE,
} from "@/lib/abstract-theme-requirement";

const abstractStatusSchema = z.nativeEnum(AbstractStatus);

// A key of the organisation's list; whether this event offers it is checked
// below, by the rule (abstract-presentation-types.ts).
const presentationTypeSchema = presentationTypeKeySchema;

const createAbstractSchema = z.object({
  speakerId: z.string().min(1).max(100),
  title: z.string().min(1).max(500),
  // Word caps are per-event (settings.abstractLimits) so they cannot live in
  // this static schema; the route enforces them once the event is loaded.
  content: z.string().min(1).max(50000),
  specialty: z.string().max(255).optional(),
  presentationType: presentationTypeSchema.optional(),
  trackId: z.string().max(100).optional(),
  themeId: z.string().max(100).optional(),
  subThemeId: z.string().max(100).optional(),
  coAuthors: coAuthorsSchema.optional(),
  // H2: an abstract may only be BORN as DRAFT or SUBMITTED. Accepting the full
  // enum let a self-service SUBMITTER POST { status: "ACCEPTED" } and mint a
  // pre-accepted abstract with zero reviews, no submittedAt, and no
  // chair-override audit — the review-count gate + notifications only guard
  // TRANSITIONS, never birth status. (The GET filter keeps the full enum.)
  status: z.enum(["DRAFT", "SUBMITTED"]).default("SUBMITTED"),
}).superRefine((data, ctx) => {
  // Presentation type is mandatory to SUBMIT (a DRAFT save can leave it blank).
  if (data.status === "SUBMITTED" && !data.presentationType) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["presentationType"],
      message: "Presentation type is required to submit an abstract",
    });
  }
});

interface RouteParams {
  params: Promise<{ eventId: string }>;
}

const EXPORT_ROW_CAP = 5000;

interface ExportRow {
  id: string;
  serialId: number | null;
  title: string;
  status: string;
  presentationType: string | null;
  requestedPresentationType: string | null;
  specialty: string | null;
  content: string;
  coAuthors: unknown;
  submittedAt: Date | null;
  createdAt: Date;
  speaker: {
    title: string | null;
    firstName: string;
    lastName: string;
    email: string;
    additionalEmail: string | null;
    organization: string | null;
    country: string | null;
  } | null;
  theme: { name: string } | null;
  subTheme: { name: string } | null;
  track: { name: string } | null;
  submissions: { overallScore: number | null }[];
}

/** "First Last (Organization, Country)" per co-author, joined with "; ". */
function coAuthorsCell(raw: unknown): string {
  return normalizeCoAuthors(raw)
    .map((c) => {
      const name = [c.firstName, c.lastName].filter(Boolean).join(" ");
      const where = [c.organization, c.country].filter(Boolean).join(", ");
      return where ? `${name} (${where})` : name;
    })
    .join("; ");
}

/** What both export formats are handed, so neither can be given a narrower set. */
interface ExportArgs {
  abstracts: ExportRow[];
  eventId: string;
  eventName: string;
  organizationId: string;
  userId: string;
  role: string;
  filters: Record<string, string>;
}

/**
 * The Word document the Abstracts page's Export menu downloads (Sep 10, 2026,
 * organiser request). Same population, same boundary and same audit row as the
 * CSV — only the rendering differs, and that rendering is shared with the
 * session-proposals export through buildEntriesDocx so the two documents keep
 * one layout.
 */
async function exportAbstractsDocx(req: Request, args: ExportArgs): Promise<NextResponse> {
  const types = await loadPresentationTypes(args.organizationId);
  const buffer = await buildEntriesDocx({
    title: `${args.eventName} — Abstracts`,
    subtitle: exportSubtitle(args.abstracts.length, "abstract", new Date()),
    entries: args.abstracts.map((row) => abstractToDocxEntry(row, types)),
  });
  recordExport(req, {
    entityType: "Abstract",
    eventId: args.eventId,
    organizationId: args.organizationId,
    userId: args.userId,
    role: args.role,
    source: "rest",
    rowCount: args.abstracts.length,
    format: "docx",
    filters: args.filters,
  });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": DOCX_CONTENT_TYPE,
      "Content-Disposition": `attachment; filename="abstracts-${args.eventId}.docx"`,
    },
  });
}

/**
 * The CSV the Abstracts page's Export button downloads. Every cell goes
 * through the shared escaper (formula prefixes neutralised, RFC 4180 quoting,
 * so a multi-paragraph abstract body stays one cell), and the pull is audited
 * with who, how many rows and which filters narrowed it.
 */
function exportAbstractsCsv(req: Request, args: ExportArgs): NextResponse {
  const header = toCsvRow([
    "Abstract #", "Title", "Status", "Presentation Type", "Requested Type", "Theme", "Sub-theme", "Track",
    "Author Title", "Author First Name", "Author Last Name", "Email", "Additional Email", "Organization", "Country", "Specialty", "Co-authors",
    "Submitted At", "Reviews", "Mean Score", "Abstract",
  ]);
  const rows = args.abstracts.map((a) =>
    toCsvRow([
      formatAbstractSerial(a.serialId),
      a.title,
      a.status,
      a.presentationType ?? "",
      a.requestedPresentationType ?? "",
      a.theme?.name ?? "",
      a.subTheme?.name ?? "",
      a.track?.name ?? "",
      getTitleLabel(a.speaker?.title),
      a.speaker?.firstName ?? "",
      a.speaker?.lastName ?? "",
      a.speaker?.email ?? "",
      a.speaker?.additionalEmail ?? "",
      a.speaker?.organization ?? "",
      a.speaker?.country ?? "",
      a.specialty ?? "",
      coAuthorsCell(a.coAuthors),
      (a.submittedAt ?? a.createdAt).toISOString(),
      a.submissions.length,
      meanOverallScore(a.submissions.map((s) => s.overallScore)) ?? "",
      a.content,
    ]),
  );
  recordExport(req, {
    entityType: "Abstract",
    eventId: args.eventId,
    organizationId: args.organizationId,
    userId: args.userId,
    role: args.role,
    source: "rest",
    rowCount: args.abstracts.length,
    format: "csv",
    filters: args.filters,
  });
  return new NextResponse([header, ...rows].join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="abstracts-${args.eventId}.csv"`,
    },
  });
}

/**
 * `?export=review-scores` (owner, Nov 20, 2026): who scored which abstract, and
 * what they gave under each criterion. One row per reviewer per abstract, the
 * assignments with no review yet included (abstract-review-scores-report.ts).
 * The abstracts export's boundary (`abstracts.export`) AND `abstracts.decide`,
 * both judged on this event by the caller: it names who scored what, which the
 * on-screen reviews show only to the people who decide. The same status rule
 * (never a draft) and the same audit row, with `report: "review-scores"` so the
 * two pulls can be told apart.
 */
async function exportReviewScoresCsv(
  req: Request,
  args: {
    eventId: string;
    organizationId: string;
    eventSettings: unknown;
    where: Prisma.AbstractWhereInput;
    userId: string;
    role: string;
    filters: Record<string, string>;
  },
): Promise<NextResponse> {
  const [criteria, abstracts] = await Promise.all([
    db.reviewCriterion.findMany({
      where: { eventId: args.eventId },
      select: { id: true, name: true, weight: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    db.abstract.findMany({
      where: args.where,
      select: {
        serialId: true,
        title: true,
        status: true,
        presentationType: true,
        theme: { select: { name: true } },
        speaker: { select: { title: true, firstName: true, lastName: true } },
        reviewers: { select: { userId: true, role: true, conflictFlag: true }, orderBy: { assignedAt: "asc" } },
        submissions: {
          select: {
            reviewerUserId: true, criteriaScores: true, overallScore: true,
            recommendedFormat: true, confidence: true, reviewNotes: true, updatedAt: true,
          },
          orderBy: { submittedAt: "asc" },
        },
      },
      orderBy: [{ serialId: "asc" }, { createdAt: "asc" }],
      take: EXPORT_ROW_CAP,
    }),
  ]);
  // Reviewer accounts belong to no organisation: named by the ids these rows carry, nothing wider.
  const reviewerIds = [...new Set(abstracts.flatMap((a) => [...a.reviewers.map((r) => r.userId), ...a.submissions.map((r) => r.reviewerUserId)]))];
  const people = reviewerIds.length
    ? await db.user.findMany({ where: { id: { in: reviewerIds } }, select: { id: true, firstName: true, lastName: true, email: true } })
    : [];
  const { csv, rowCount } = buildReviewScoresCsv({
    scale: readReviewScoreScale(args.eventSettings),
    criteria,
    people: new Map(people.map((u) => [u.id, u])),
    abstracts: abstracts.map((a) => ({
      serialId: a.serialId,
      title: a.title,
      status: a.status,
      presentationType: a.presentationType,
      themeName: a.theme?.name ?? null,
      author: a.speaker,
      assigned: a.reviewers,
      reviews: a.submissions,
    })),
  });
  recordExport(req, {
    entityType: "Abstract",
    eventId: args.eventId,
    organizationId: args.organizationId,
    userId: args.userId,
    role: args.role,
    source: "rest",
    rowCount,
    format: "csv",
    filters: { ...args.filters, report: "review-scores" },
  });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="review-scores-${args.eventId}.csv"`,
    },
  });
}

export async function GET(req: Request, { params }: RouteParams) {
  try {
    // Parallelize params and auth for faster response
    const [{ eventId }, session] = await Promise.all([params, auth()]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status");
    const parsedStatus = statusParam ? abstractStatusSchema.safeParse(statusParam) : null;
    const status = parsedStatus?.success ? parsedStatus.data : undefined;
    const trackId = searchParams.get("trackId");
    const speakerId = searchParams.get("speakerId");
    // Cap the result set so a large CFP can't return an unbounded payload
    // (mirrors the MCP list_abstracts cap). Default 200, max 500.
    const limitParam = Number(searchParams.get("limit"));
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 500) : 200;

    // `?export=csv` (Sep 9, 2026, owner: "abstracts can be exported by admins
    // and organizers only"). Export is a NARROWER boundary than read: the list
    // serves reviewers, submitters and MEMBER, the file goes to org staff only.
    // denyReviewer with no allow-list IS that set (SUPER_ADMIN / ADMIN /
    // ORGANIZER). Checked before any query, so a refused export costs nothing.
    // Word joins CSV on the SAME boundary and the same row cap (Sep 10, 2026,
    // organiser request) — it is a second output format on one call, so the two
    // files can never disagree about who may pull them or which rows they hold.
    const exportParam = searchParams.get("export");
    const wantsCsv = exportParam === "csv";
    const wantsDocx = exportParam === "docx";
    // The review scores report: the same boundary, a different sheet.
    const wantsScores = exportParam === "review-scores";
    const wantsExport = wantsCsv || wantsDocx || wantsScores;
    if (wantsExport) {
      const exportGate = requirePermission(session, "abstracts.export", { route: "events/[eventId]/abstracts:GET", eventId });
      if (!exportGate.ok) {
        apiLogger.warn(
          { eventId, userId: session.user.id, role: session.user.role, format: exportParam },
          "abstracts:export-refused",
        );
        return exportGate.response;
      }
    }

    // Who may list: staff holding `abstracts.read` on this event, and the two
    // outside identities the abstracts flow serves, reviewers (their pool's
    // events, assigned abstracts only) and authors (their own, filtered below). NOT registrants: until
    // Oct 2, 2026 any delegate with an account could list, read and edit every
    // abstract on an event they had registered for.
    const gate = requirePermission(session, "abstracts.read", {
      route: "events/[eventId]/abstracts:GET",
      eventId,
      onMissing: "hide",
      linkedRoles: ["REVIEWER", "SUBMITTER"],
    });
    if (!gate.ok) return gate.response;

    // A SUBMITTER lists their own abstracts; a REVIEWER the ones assigned to
    // them, never the whole event their pool membership opens (Nov 10, 2026).
    const roleFilter = linkedRoleAbstractFilter(session.user);

    // A DRAFT is the submitter's private work-in-progress. Never surface drafts
    // to organizers / admins / reviewers — only the owning SUBMITTER (via
    // roleFilter above) sees their own drafts.
    const statusFilter = abstractListStatusFilter({
      canSeeDrafts: session.user.role === "SUBMITTER",
      requestedStatus: status,
    });

    // Resolve the event FIRST — its org opens the tenant wrap. buildEventAccessWhere
    // scopes by role (a SUBMITTER → their own linked event), so event.organizationId
    // is the RESOURCE org even for an org-null submitter/reviewer caller.
    const event = await findGatedEvent(gate, {
      select: {
        id: true, name: true, organizationId: true, settings: true,
        // What an event-bound key is judged by, for the export check below.
        eventType: true, staffAssignments: { select: { userId: true } },
      },
    });

    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // An export is judged on THIS event (review of cd9f9a40). The gate above
    // asked whether the caller holds the key somewhere, and the event was found
    // through abstracts.read, so a grant scoped to webinars or to assigned
    // events reached every event the caller could read. And the review scores
    // report names who scored what: that is for the people who decide
    // (abstracts.decide), the same key the on-screen reviews ask before they
    // show a reviewer's name.
    if (wantsExport) {
      const facts = eventFactsOf({ ...event, staffUserIds: (event.staffAssignments ?? []).map((a) => a.userId) });
      const holdsHere = (key: "abstracts.export" | "abstracts.decide") =>
        facts !== null && can(gate.principal, key, { event: facts });
      const missing = [
        ...(holdsHere("abstracts.export") ? [] : ["abstracts.export"]),
        ...(wantsScores && !holdsHere("abstracts.decide") ? ["abstracts.decide"] : []),
      ];
      if (missing.length > 0) {
        apiLogger.warn(
          { eventId, userId: session.user.id, role: session.user.role, format: exportParam, missing },
          "abstracts:export-refused-on-event",
        );
        return NextResponse.json({ error: "You do not have access to this export on this event." }, { status: 403 });
      }
    }

    return await runWithTenant(event.organizationId, async () => {
    const listWhere: Prisma.AbstractWhereInput = {
      eventId,
      ...(statusFilter !== undefined && { status: statusFilter }),
      ...(trackId && { trackId }),
      ...(speakerId && { speakerId }),
      ...roleFilter,
    };
    if (wantsScores) {
      return exportReviewScoresCsv(req, {
        eventId,
        organizationId: event.organizationId,
        eventSettings: event.settings,
        where: listWhere,
        userId: session.user.id,
        role: session.user.role,
        filters: {
          ...(status ? { status } : {}),
          ...(trackId ? { trackId } : {}),
          ...(speakerId ? { speakerId } : {}),
        },
      });
    }
    const abstracts = await db.abstract.findMany({
      where: listWhere,
      include: {
        speaker: true,
        track: true,
        theme: { select: { id: true, name: true } },
        subTheme: { select: { id: true, name: true } },
        eventSession: true,
        // Sprint B: fold submission rollup into the list response so the
        // dashboard card can render meanOverallScore + reviewCount without
        // an extra per-row fetch. Only pick fields needed for the mean.
        submissions: { select: { overallScore: true } },
        _count: { select: { reviewers: true } },
      },
      orderBy: { submittedAt: "desc" },
      // The list cap bounds a JSON payload; an export is the whole call for
      // papers, so it takes its own, larger ceiling.
      take: wantsExport ? EXPORT_ROW_CAP : limit,
    });

    if (wantsExport) {
      const exportArgs = {
        abstracts,
        eventId,
        eventName: event.name,
        organizationId: event.organizationId,
        userId: session.user.id,
        role: session.user.role,
        filters: {
          ...(status ? { status } : {}),
          ...(trackId ? { trackId } : {}),
          ...(speakerId ? { speakerId } : {}),
        },
      };
      return wantsDocx ? exportAbstractsDocx(req, exportArgs) : exportAbstractsCsv(req, exportArgs);
    }

    // An author is shown the status and nothing of the reviewing behind it: no
    // score, no count of reviews or reviewers (abstract-author-view.ts; owner,
    // Dec 1, 2026). A SUBMITTER's list is their own abstracts (roleFilter
    // above). Anyone else reads their OWN abstract's row as its author unless
    // they are one of the people who decide on this event, the same line the
    // reviews read draws (review of ca53e96fe: a Member who had submitted still
    // got the score on their own row).
    const listFacts = eventFactsOf({ ...event, staffUserIds: (event.staffAssignments ?? []).map((s) => s.userId) });
    const decidesHere =
      event.organizationId === session.user.organizationId &&
      listFacts !== null &&
      can(gate.principal, "abstracts.decide", { event: listFacts });
    const isSubmitter = session.user.role === "SUBMITTER";
    const enriched = abstracts.map((a) => {
      const readsAsAuthor = isSubmitter || (!decidesHere && isOwnAbstract(a.speaker, session.user));
      const rest: Omit<typeof a, "submissions" | "managementToken" | "_count"> & {
        submissions?: typeof a.submissions;
        managementToken?: string | null;
        _count?: (typeof a)["_count"];
      } = { ...a };
      delete rest.submissions;
      // A secret minted per abstract; no reader of this list needs it.
      delete rest.managementToken;
      if (readsAsAuthor) {
        delete rest._count;
        return rest;
      }
      return {
        ...rest,
        reviewCount: a.submissions.length,
        assignedReviewerCount: a._count.reviewers,
        // Shared rounding so the list mean matches the detail aggregate.
        meanOverallScore: meanOverallScore(a.submissions.map((s) => s.overallScore)),
      };
    });

    // Never from the browser's cache (Nov 12, 2026): the page refetches this
    // right after reviewers are assigned, and with stale-while-revalidate the
    // browser answered that refetch with the OLD list for up to 30 seconds. A
    // bulk assign then still showed every abstract under "No reviewer yet" with
    // no count on its Reviewers button, which invites assigning them again
    // (found in the browser; the reviewers list had the same fault on Nov 10).
    // React Query is the cache here.
    const response = NextResponse.json(enriched);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error fetching abstracts" });
    return NextResponse.json(
      { error: "Failed to fetch abstracts" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    // Parallelize params, auth, and body parsing
    const [{ eventId }, session, body] = await Promise.all([
      params,
      auth(),
      req.json(),
    ]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Staff who may edit abstracts create them on an author's behalf; an
    // author (SUBMITTER) creates their own, bound to their own speaker row
    // below. Reviewers, registrants and read-only staff are refused.
    const gate = requirePermission(session, "abstracts.update", {
      route: "events/[eventId]/abstracts:POST",
      eventId,
      linkedRoles: ["SUBMITTER"],
    });
    if (!gate.ok) return gate.response;

    const validated = createAbstractSchema.safeParse(body);

    if (!validated.success) {
      const details = validated.error.flatten();
      apiLogger.warn({ msg: "Abstract create validation failed", eventId, userId: session.user.id, errors: details });
      return NextResponse.json(
        { error: "Invalid input", details },
        { status: 400 }
      );
    }

    const { speakerId, title, content, specialty, presentationType, trackId, themeId, subThemeId, coAuthors, status } = validated.data;

    // SUBMITTER can only submit for their own speaker record
    const speakerWhere = session.user.role === "SUBMITTER"
      ? { id: speakerId, eventId, userId: session.user.id }
      : { id: speakerId, eventId };

    // Resolve the event FIRST — its org opens the tenant wrap (RESOURCE org, so a
    // SUBMITTER creating their own abstract works even though their session org is
    // null). The theme lookup below reads a swept table, so it must run INSIDE.
    const event = await findGatedEvent(gate, {
      select: { id: true, settings: true, organizationId: true, eventType: true },
    });

    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // An AUTHOR creates nothing once the event has stopped taking abstracts,
    // draft or submitted (abstract-intake.ts). Staff are exempt: an entry on
    // someone's behalf after the deadline is a deliberate act.
    if (session.user.role === "SUBMITTER") {
      const closed = abstractIntakeClosed(event);
      if (closed) {
        apiLogger.warn({ msg: "abstracts:intake-closed", eventId, userId: session.user.id, code: closed.code, door: "create" });
        return NextResponse.json({ error: closed.message, code: closed.code }, { status: 403 });
      }
    }

    return await runWithTenant(event.organizationId, async () => {
    // Parallelize speaker, track, and theme validation
    const [speaker, track, theme] = await Promise.all([
      db.speaker.findFirst({
        where: speakerWhere,
        select: { id: true, ...PROFILE_COMPLETENESS_SELECT },
      }),
      trackId
        ? db.track.findFirst({
            where: { id: trackId, eventId },
            select: { id: true },
          })
        : Promise.resolve(null),
      themeId
        ? db.abstractTheme.findFirst({
            where: { id: themeId, eventId },
            // Children come along so the sub-theme gate and the "does this
            // sub-theme belong to this theme?" check share one query.
            select: { id: true, subThemes: { select: { id: true } } },
          })
        : Promise.resolve(null),
    ]);

    if (!speaker) {
      return NextResponse.json(
        { error: session.user.role === "SUBMITTER" ? "Forbidden" : "Speaker not found" },
        { status: session.user.role === "SUBMITTER" ? 403 : 404 }
      );
    }

    // Hard gate (Aug 5, 2026): a SUBMITTER must complete their profile
    // (role/specialty/org/job title/phone/city/country) before creating an
    // abstract. The form redirects to My Details first — this refusal covers
    // a direct API call. Staff creating on a speaker's behalf are exempt.
    if (session.user.role === "SUBMITTER") {
      const missing = missingProfileFields(speaker, await loadEventPersonFieldRules(event));
      if (missing.length > 0) {
        apiLogger.warn({ msg: "abstract-create:profile-incomplete-block", eventId, userId: session.user.id, missing });
        return NextResponse.json(profileIncompletePayload(missing), { status: 403 });
      }
    }

    if (trackId && !track) {
      return NextResponse.json({ error: "Track not found" }, { status: 404 });
    }

    if (themeId && !theme) {
      return NextResponse.json({ error: "Theme not found" }, { status: 404 });
    }

    // Theme is mandatory to SUBMIT when the event HAS themes (owner, Aug 7
    // 2026). Conditional by necessity: an event whose organiser created none
    // would otherwise be unsubmittable. Drafts are exempt, same as
    // presentation type. The count runs only on the submit path.
    if (status === "SUBMITTED" && !themeId) {
      const themeCount = await db.abstractTheme.count({ where: { eventId } });
      if (isThemeMissing(themeCount > 0, themeId)) {
        apiLogger.warn({ msg: "abstract-create:theme-required", eventId, userId: session.user.id });
        return NextResponse.json(
          { error: THEME_REQUIRED_MESSAGE, code: THEME_REQUIRED_CODE },
          { status: 400 },
        );
      }
    }

    // Sub-theme: belongs to the chosen theme, and is required to SUBMIT when
    // that theme has any. Ownership first — a sub-theme id from another theme
    // is a 404, not a silently accepted classification.
    if (subThemeId && !theme?.subThemes.some((st) => st.id === subThemeId)) {
      apiLogger.warn({ msg: "abstract-create:sub-theme-not-in-theme", eventId, themeId, subThemeId, userId: session.user.id });
      return NextResponse.json({ error: "Sub-theme not found for that theme" }, { status: 404 });
    }
    if (status === "SUBMITTED" && isSubThemeMissing((theme?.subThemes.length ?? 0) > 0, subThemeId)) {
      apiLogger.warn({ msg: "abstract-create:sub-theme-required", eventId, themeId, userId: session.user.id });
      return NextResponse.json(
        { error: SUB_THEME_REQUIRED_MESSAGE, code: SUB_THEME_REQUIRED_CODE },
        { status: 400 },
      );
    }

    // Per-event submission limits (settings.abstractLimits). Title and body
    // word caps and the co-author cap are FORMAT rules, so they apply to drafts
    // too; the per-submitter cap is a POOL rule and only bites at Submit.
    const limits = readAbstractLimits(event.settings);

    const titleWords = countWords(title);
    if (exceedsAbstractLimit(titleWords, limits.maxTitleWords)) {
      apiLogger.warn({ msg: "abstract-create:title-too-long", eventId, userId: session.user.id, titleWords, cap: limits.maxTitleWords });
      return NextResponse.json(
        { error: `The title must be ${limits.maxTitleWords} words or fewer (yours is ${titleWords}).`, code: LIMIT_ERROR_CODES.title },
        { status: 400 },
      );
    }

    const contentWords = countWords(content);
    if (exceedsAbstractLimit(contentWords, limits.maxContentWords)) {
      apiLogger.warn({ msg: "abstract-create:content-too-long", eventId, userId: session.user.id, contentWords, cap: limits.maxContentWords });
      return NextResponse.json(
        { error: `The abstract must be ${limits.maxContentWords} words or fewer (yours is ${contentWords}).`, code: LIMIT_ERROR_CODES.content },
        { status: 400 },
      );
    }

    const coAuthorCount = normalizeCoAuthors(coAuthors).length;
    if (exceedsAbstractLimit(coAuthorCount, limits.maxCoAuthors)) {
      apiLogger.warn({ msg: "abstract-create:too-many-co-authors", eventId, userId: session.user.id, coAuthorCount, cap: limits.maxCoAuthors });
      return NextResponse.json(
        { error: `This event allows up to ${limits.maxCoAuthors} co-authors per abstract.`, code: LIMIT_ERROR_CODES.coAuthors },
        { status: 400 },
      );
    }

    // How many abstracts one person may hold in the review pool. Counted per
    // SPEAKER row, which is the identity an abstract hangs off. Staff creating
    // on someone's behalf are exempt, matching the deadline and profile gates:
    // an organizer entering a late or extra abstract is a deliberate act.
    if (
      status === "SUBMITTED" &&
      session.user.role === "SUBMITTER" &&
      limits.maxAbstractsPerSubmitter !== null
    ) {
      const held = await db.abstract.count({
        where: {
          eventId,
          speakerId,
          status: { in: ABSTRACT_STATUSES_COUNTING_TOWARD_LIMIT },
        },
      });
      if (held >= limits.maxAbstractsPerSubmitter) {
        apiLogger.warn({ msg: "abstract-create:submitter-limit-reached", eventId, speakerId, userId: session.user.id, held, cap: limits.maxAbstractsPerSubmitter });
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

    // The event only offers the presentation types it ticked from its
    // organisation's list (abstract-presentation-types.ts). The forms filter
    // their dropdowns, but a form can be bypassed, so enforce here too.
    const presentationTypes = presentationType ? await loadPresentationTypesStrict(event.organizationId) : [];
    if (presentationType && !isPresentationTypeOffered(event.settings, presentationTypes, presentationType)) {
      apiLogger.warn({ msg: "abstract-create:presentation-type-not-offered", eventId, presentationType, userId: session.user.id });
      return NextResponse.json(
        {
          error: `This event does not offer ${presentationType} presentations. Offered: ${offeredPresentationTypeNames(event.settings, presentationTypes)}.`,
          code: "PRESENTATION_TYPE_NOT_OFFERED",
        },
        { status: 400 },
      );
    }

    // Serial + create share one transaction so a failed insert rolls the
    // counter back (registration-serial pattern — no gaps from failures).
    const abstract = await tenantTransaction(async (tx) => {
      const serialId = await getNextAbstractSerialId(tx, eventId, event.organizationId);
      return tx.abstract.create({
        data: {
          eventId,
          organizationId: event.organizationId, // tenancy: the event's org (resource)
          speakerId,
          title,
          content,
          specialty: specialty || null,
          ...authorTypeWrite(presentationType || null),
          trackId: trackId || null,
          themeId: themeId || null,
          subThemeId: subThemeId || null,
          coAuthors: normalizeCoAuthors(coAuthors),
          status,
          serialId,
          managementToken: crypto.randomBytes(32).toString("hex"),
          submittedAt: status === "SUBMITTED" ? new Date() : undefined,
        },
        include: {
          speaker: true,
          track: true,
          theme: { select: { name: true } },
          subTheme: { select: { name: true } },
        },
      });
    });

    // Send abstract submission confirmation email (non-blocking). Only on an
    // actual SUBMITTED — a DRAFT save must NOT email "your abstract was
    // submitted" (it isn't yet, and it's invisible to reviewers).
    // ONE implementation shared with the resubmit PUT + the manual resend
    // route: sendAbstractSubmissionConfirmation (never throws).
    if (abstract.speaker && status === "SUBMITTED") {
      db.event.findUnique({ where: { id: eventId }, select: { name: true, slug: true } })
        .then((ev) =>
          sendAbstractSubmissionConfirmation({
            eventId,
            organizationId: session.user.organizationId ?? null,
            eventName: ev?.name || "",
            // Drives the branded /e/{slug}/login CTA. Null falls back to the
            // internal login rather than minting a broken /e//login URL.
            eventSlug: ev?.slug ?? null,
            abstractId: abstract.id,
            abstractTitle: abstract.title,
            serialId: abstract.serialId,
            speaker: abstract.speaker!,
            triggeredByUserId: session.user.id,
          }),
        )
        .catch((err) => apiLogger.error({ err, msg: "Failed to send abstract submission confirmation email" }));
    }

    // Refresh denormalized event stats (fire-and-forget)
    refreshEventStats(eventId);

    // Notify admins/organizers (non-blocking) — only on an actual submission,
    // not a DRAFT save (a draft isn't actionable + "New Abstract Submitted"
    // would be misleading).
    if (status === "SUBMITTED") {
      notifyEventAdmins(eventId, {
        type: "ABSTRACT",
        title: "New Abstract Submitted",
        setting: "notifyOnAbstractSubmission" as const,
        message: `"${title}" submitted by ${abstract.speaker?.firstName} ${abstract.speaker?.lastName}`,
        link: `/events/${eventId}/abstracts`,
      }).catch((err) => apiLogger.error({ err, msg: "Failed to send abstract submission notification" }));
    }

    // Log the action (non-blocking for better response time)
    db.auditLog.create({
      data: {
        eventId,
        userId: session.user.id,
        action: "CREATE",
        entityType: "Abstract",
        entityId: abstract.id,
        changes: { ...JSON.parse(JSON.stringify({ abstract })), ip: getClientIp(req) },
      },
    }).catch((err) => apiLogger.error({ err, msg: "Failed to create audit log" }));

    apiLogger.info({ msg: "Abstract created", eventId, abstractId: abstract.id, speakerId, title, userId: session.user.id });

    return NextResponse.json(abstract, { status: 201 });
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error creating abstract" });
    return NextResponse.json(
      { error: "Failed to create abstract" },
      { status: 500 }
    );
  }
}
