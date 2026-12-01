import { abstractStatusLabel } from "@/lib/abstract-status-label";
import { reviewNotesForAuthor } from "@/lib/abstract-author-view";
import { apiLogger } from "@/lib/logger";
import { resolveTravelGrantBlock } from "@/lib/travel-grant/server";
import { templateUsesTravelGrantBlock } from "@/lib/travel-grant/block";
import {
  sendEmail,
  getEventTemplate,
  getDefaultTemplate,
  renderAndWrap,
  getAbstractStatusInfo,
  brandingFrom,
  brandingCc,
} from "@/lib/email";
import { notifyEventAdmins } from "@/lib/notifications";
import { db } from "@/lib/db";
import { getTitleLabel, formatPersonName } from "@/lib/utils";
import { formatCoAuthorNames } from "@/lib/abstract-coauthors";
import { formatAbstractSerial } from "@/lib/abstract-serial";
import { presentationTypeLabel } from "@/lib/abstract-presentation-types";
import { loadPresentationTypesForEvent } from "@/lib/abstract-presentation-types-server";

const REVIEW_STATUSES = new Set(["UNDER_REVIEW", "ACCEPTED", "REJECTED", "REVISION_REQUESTED"]);

/**
 * The "View Your Abstract" destination for BOTH abstract emails.
 *
 * One builder because the two senders in this file had already drifted: the
 * status-update email used the branded event login while the submission
 * confirmation hardcoded the INTERNAL staff sign-in
 * (`/login?callbackUrl=/events`), so a submitter clicking a button labelled
 * "View Your Abstract" landed on an unbranded staff screen and, if they signed
 * in, on the events list rather than their abstract. That is the same defect
 * fixed for session proposals on Aug 6, 2026; abstracts were missed.
 *
 * `?redirect=abstracts` is a NAMED branch of the event login, which routes a
 * SUBMITTER to My Details and fails safe for a REGISTRANT or a session that
 * has not propagated yet (both go to the public register page rather than
 * dead-ending on /my-registration).
 *
 * The slug-less fallback is deliberate and must stay: a missing slug would
 * otherwise mint a broken `/e//login` URL, which is worse than the internal
 * login it falls back to.
 */
export function buildAbstractManagementLink(eventSlug: string | null | undefined): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
  return eventSlug
    ? `${appUrl}/e/${eventSlug}/login?redirect=abstracts`
    : `${appUrl}/login?callbackUrl=${encodeURIComponent("/events")}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface SendAbstractSubmissionConfirmationParams {
  eventId: string;
  /** Organization that owns the event — threaded into the EmailLog row. */
  organizationId?: string | null;
  eventName: string;
  /**
   * Public event slug, for the branded `/e/{slug}/login` CTA. Optional so a
   * caller that genuinely has no slug still sends (falling back to the
   * internal login) rather than skipping the email.
   */
  eventSlug?: string | null;
  abstractId: string;
  abstractTitle: string;
  /** Per-event serial (A-###); null on pre-migration legacy rows → renders blank. */
  serialId: number | null;
  speaker: {
    id: string;
    email: string | null;
    additionalEmail?: string | null;
    firstName: string;
    lastName: string;
    title?: string | null;
  };
  triggeredByUserId?: string;
  /**
   * Manual-resend only: the resending organizer's saved signature HTML
   * ({{organizerSignature}} renders empty on the automated sends, per the
   * July-16 rule — automated paths never fabricate a signature).
   */
  organizerSignature?: string | null;
}

export interface AbstractConfirmationVarInput {
  abstractTitle: string;
  serialId: number | null;
  /**
   * The type's NAME, as the organisation calls it (`presentationTypeLabel`),
   * never its key: the caller loads the organisation's list. "" for none.
   */
  presentationTypeName: string;
  themeName: string | null;
  coAuthors: unknown;
  speaker: { title?: string | null; firstName: string; lastName: string };
}

/**
 * The abstract-scoped variable set of the `abstract-submission-confirmation`
 * email. Shared by the sender below AND the email-preview route's
 * `abstractId` override, so preview == send by construction (the July-29
 * preview-accuracy rule).
 */
export function buildAbstractConfirmationVars(input: AbstractConfirmationVarInput): Record<string, string> {
  return {
    title: getTitleLabel(input.speaker.title),
    firstName: input.speaker.firstName,
    lastName: input.speaker.lastName,
    // "" (not "—") on legacy serial-less rows — the template hides the row.
    abstractNumber: input.serialId != null ? formatAbstractSerial(input.serialId) : "",
    abstractTitle: input.abstractTitle,
    presentationType: input.presentationTypeName,
    theme: input.themeName ?? "",
    authorName: formatPersonName(input.speaker.title, input.speaker.firstName, input.speaker.lastName),
    coAuthorNames: formatCoAuthorNames(input.coAuthors),
  };
}

export interface AbstractDecisionVarInput {
  /** The abstract's CURRENT status; the heading and message come from it. */
  status: string;
  reviewNotes: string | null;
  /** Taken and never sent: an author is not shown a score (abstract-author-view.ts). */
  reviewScore: number | null;
  /** Notes/score changed without a status transition. */
  feedbackOnly?: boolean;
}

/**
 * The decision-scoped variable set of the `abstract-status-update` email
 * (status label, heading, message, the reviewer-notes block; the score token
 * is always empty).
 * Shared by the automatic status-change sender and the bulk "Resend
 * decision" type (Sep 8, 2026), so the two cannot drift. Reviewer notes are
 * author-visible free text from reviewers, escaped here; the block itself is
 * our markup and must render raw (register `reviewNotes` as a raw key).
 */
export function buildAbstractDecisionVars(
  input: AbstractDecisionVarInput,
): Record<string, string | number | undefined> {
  const statusInfo = getAbstractStatusInfo(input.status);
  // The author's rule (abstract-author-view.ts; owner, Dec 1, 2026): the
  // reviewers' notes only while a revision is requested, and never a score.
  const authorNotes = reviewNotesForAuthor(input.status, input.reviewNotes);
  const reviewNotesHtml = authorNotes
    ? `<div style="background: #e0f2fe; padding: 15px; border-radius: 8px; border-left: 4px solid #0ea5e9; margin: 20px 0;"><strong>Reviewer Notes:</strong><br><span style="white-space: pre-wrap;">${escapeHtml(authorNotes)}</span></div>`
    : "";
  return {
    // The word the author reads: REJECTED is "NOT ACCEPTED" (abstract-status-label.ts).
    newStatus: abstractStatusLabel(input.status),
    statusHeading: input.feedbackOnly ? "Reviewer Feedback Received" : statusInfo.heading,
    statusMessage: input.feedbackOnly
      ? "A reviewer has provided feedback on your abstract. Log in to view the details."
      : statusInfo.message,
    reviewNotes: reviewNotesHtml,
    // Always empty: an author is never sent a score. Empty and not undefined,
    // so a saved template that still names the token sends (renderTemplate
    // treats undefined as an unknown token, and that is a refused send).
    reviewScore: "",
  };
}

/**
 * Sends the `abstract-submission-confirmation` email to the submitting
 * speaker. ONE implementation for all three callers (create POST, resubmit
 * PUT, manual resend route) — the create/resubmit pair used to carry two
 * inline copies that had already drifted (the resubmit copy silently dropped
 * presentationType/theme/authorName/coAuthorNames, so those tokens rendered
 * blank on resubmission emails).
 *
 * Self-fetches presentationType / theme / co-authors by abstractId (the
 * notifyAbstractStatusChange pattern) so callers don't thread them through.
 * Never throws; returns false on any failure so a manual-resend caller can
 * surface a 502 while the automated callers stay fire-and-forget.
 */
export async function sendAbstractSubmissionConfirmation(
  params: SendAbstractSubmissionConfirmationParams,
): Promise<boolean> {
  const { eventId, organizationId, eventName, eventSlug, abstractId, abstractTitle, serialId, speaker } =
    params;

  if (!speaker.email) {
    apiLogger.warn({ msg: "abstract-submission-confirmation:no-speaker-email", eventId, abstractId });
    return false;
  }

  try {
    const details = await db.abstract
      .findUnique({
        where: { id: abstractId },
        select: {
          presentationType: true,
          coAuthors: true,
          theme: { select: { name: true } },
          // Travel Grant rides on this SAME query rather than adding one: the
          // switch and the organizer's copy live on the event, and eligibility
          // reads exactly one field on the author (decision D6).
          speaker: { select: { country: true } },
          event: { select: { settings: true, travelGrantMessageHtml: true, timezone: true } },
        },
      })
      .catch(() => null);

    const types = await loadPresentationTypesForEvent(eventId);
    const vars: Record<string, string> = {
      ...buildAbstractConfirmationVars({
        abstractTitle,
        serialId,
        presentationTypeName: presentationTypeLabel(types, details?.presentationType),
        themeName: details?.theme?.name ?? null,
        coAuthors: details?.coAuthors,
        speaker,
      }),
      eventName,
      managementLink: buildAbstractManagementLink(eventSlug),
      ...(params.organizerSignature ? { organizerSignature: params.organizerSignature } : {}),
    };

    // Renders as "" for a UAE-based author, an unrecognised country, or an
    // event with the feature off, so the substitution needs no branch and the
    // email stays byte-identical to today for everyone who is not eligible.
    // Never throws: a travel-grant failure must not stop this email.
    const travelGrant = await resolveTravelGrantBlock({
      eventId,
      organizationId,
      eventSlug,
      speakerId: speaker.id,
      speakerCountry: details?.speaker?.country ?? null,
      messageHtml: details?.event?.travelGrantMessageHtml ?? null,
      settings: details?.event?.settings,
      timezone: details?.event?.timezone ?? null,
      abstractId,
    });
    vars.travelGrantBlock = travelGrant.html;
    vars.travelGrantBlockText = travelGrant.text;

    const eventTpl = await getEventTemplate(eventId, "abstract-submission-confirmation");
    const tpl = eventTpl || getDefaultTemplate("abstract-submission-confirmation");
    if (!tpl) {
      apiLogger.warn({ msg: "No template found for abstract-submission-confirmation", eventId, abstractId });
      return false;
    }
    const branding = eventTpl?.branding || { eventName };

    // THE SAVED-TEMPLATE TRAP. Events carry their OWN materialised copy of this
    // template (the templates list auto-seeds system defaults as editable
    // rows), so putting {{travelGrantBlock}} in the shipped default reaches
    // none of them. Appending it when the resolved template lacks it is the
    // fix that worked for the presenter quote block and for {{itemWord}}.
    // Gated on there being something to show, so a template without the token
    // is left exactly as the organizer wrote it for every ineligible author.
    const tplForSend =
      travelGrant.html && !templateUsesTravelGrantBlock(tpl.htmlContent, tpl.textContent, tpl.subject)
        ? {
            ...tpl,
            htmlContent: `${tpl.htmlContent}\n{{travelGrantBlock}}`,
            textContent: `${tpl.textContent}\n\n{{travelGrantBlockText}}`,
          }
        : tpl;

    const rendered = renderAndWrap(tplForSend, vars, branding);
    const result = await sendEmail({
      to: [{ email: speaker.email, name: `${speaker.firstName} ${speaker.lastName}` }],
      cc: brandingCc(branding, [{ email: speaker.email }], [speaker.additionalEmail]),
      ...rendered,
      from: brandingFrom(branding),
      emailType: "abstract_submission_confirmation",
      stream: "transactional",
      logContext: {
        organizationId: organizationId ?? null,
        eventId,
        entityType: "SPEAKER",
        entityId: speaker.id,
        templateSlug: "abstract-submission-confirmation",
        triggeredByUserId: params.triggeredByUserId,
      },
    });
    if (!result.success) {
      apiLogger.error({ msg: "abstract-submission-confirmation:send-failed", eventId, abstractId, error: result.error });
      return false;
    }
    return true;
  } catch (err) {
    apiLogger.error({ err, msg: "Failed to send abstract submission confirmation email", eventId, abstractId });
    return false;
  }
}

export interface NotifyAbstractStatusChangeParams {
  eventId: string;
  /**
   * Organization that owns the event. Threaded into the EmailLog row's
   * `organizationId` so the Email History card on the speaker detail
   * sheet finds it (see src/lib/email-log.ts history note on the
   * 8-caller missing-organizationId bug). Optional for back-compat
   * with callers that haven't been updated; null-org rows are still
   * visible via the relaxed read filter, but tagging is best.
   */
  organizationId?: string | null;
  eventName: string;
  eventSlug: string | null;
  abstractId: string;
  abstractTitle: string;
  previousStatus: string;
  newStatus: string;
  reviewNotes: string | null;
  reviewScore: number | null;
  speaker: {
    id?: string;
    email: string | null;
    additionalEmail?: string | null;
    firstName: string;
    lastName: string;
    /**
     * Raw Title enum ("DR"/"PROF"/...) or null. Optional so existing
     * callers that haven't been updated keep working (title renders as
     * empty string then). Formatted via getTitleLabel at render time.
     */
    title?: string | null;
  };
  /** When true, treats this as feedback-only (notes/score changed without a status transition). */
  feedbackOnly?: boolean;
}

/**
 * What became of the author's email: it went, it was refused or could not be
 * built ("failed"), the author has no address to send to, or none was due.
 */
export type AbstractEmailOutcome = "sent" | "failed" | "no-recipient" | "not-due";

/**
 * Sends the `abstract-status-update` email to the speaker and fires the admin
 * notification. Safe to call whether status changed, feedback was added, or
 * both. No-ops if neither condition is met or the speaker has no email.
 *
 * Called from the dashboard PUT handler and the AI agent `update_abstract_status`
 * tool so both entry points produce identical side effects.
 *
 * Never throws, and ANSWERS what became of the email (review of 9fd484fd, Nov
 * 19, 2026). It returned nothing until then, so every caller read "no throw"
 * as "sent": a send the mail service refused (a token left in the event's
 * template) or an author with no address was reported as emailed, and a bulk
 * change told the organiser 165 authors had been told when none had.
 */
export async function notifyAbstractStatusChange(params: NotifyAbstractStatusChangeParams): Promise<AbstractEmailOutcome> {
  const {
    eventId,
    organizationId,
    eventName,
    eventSlug,
    abstractId,
    abstractTitle,
    previousStatus,
    newStatus,
    reviewNotes,
    reviewScore,
    speaker,
    feedbackOnly = false,
  } = params;

  const isReview = !feedbackOnly && REVIEW_STATUSES.has(newStatus) && newStatus !== previousStatus;
  const shouldNotify = isReview || feedbackOnly;
  if (!shouldNotify) return "not-due";

  let outcome: AbstractEmailOutcome = speaker.email ? "failed" : "no-recipient";
  if (!speaker.email) {
    apiLogger.warn({ msg: "abstract-notification:author-has-no-email", eventId, abstractId });
  }
  if (speaker.email) {
    const managementLink = buildAbstractManagementLink(eventSlug);

    // Self-fetch the abstract's presentation type / theme / co-authors so the
    // email vars resolve without every caller threading them through.
    const details = await db.abstract
      .findUnique({
        where: { id: abstractId },
        select: { presentationType: true, coAuthors: true, theme: { select: { name: true } } },
      })
      .catch(() => null);
    const typeName = presentationTypeLabel(await loadPresentationTypesForEvent(eventId), details?.presentationType);
    const themeName = details?.theme?.name ?? "";
    const coAuthorNames = formatCoAuthorNames(details?.coAuthors);
    const authorName = formatPersonName(speaker.title, speaker.firstName, speaker.lastName);

    const vars: Record<string, string | number | undefined> = {
      title: getTitleLabel(speaker.title),
      firstName: speaker.firstName,
      lastName: speaker.lastName,
      eventName,
      abstractTitle,
      presentationType: typeName,
      theme: themeName,
      authorName,
      coAuthorNames,
      ...buildAbstractDecisionVars({ status: newStatus, reviewNotes, reviewScore, feedbackOnly }),
      managementLink,
    };

    try {
      const tpl = await getEventTemplate(eventId, "abstract-status-update");
      const t = tpl || getDefaultTemplate("abstract-status-update");
      if (!t) {
        apiLogger.warn({ msg: "No template found for abstract-status-update", eventId, abstractId });
      } else {
        const branding = tpl?.branding || { eventName };
        const rendered = renderAndWrap(t, vars, branding);
        const result = await sendEmail({
          to: [{ email: speaker.email, name: `${speaker.firstName} ${speaker.lastName}` }],
          cc: brandingCc(
            branding,
            [{ email: speaker.email }],
            [speaker.additionalEmail],
          ),
          ...rendered,
          from: brandingFrom(branding),
          emailType: "abstract_status_update",
          stream: "transactional",
          logContext: {
            organizationId: organizationId ?? null,
            eventId,
            entityType: speaker.id ? "SPEAKER" : "OTHER",
            entityId: speaker.id ?? null,
            templateSlug: "abstract-status-update",
          },
        });
        if (result.success) outcome = "sent";
        else apiLogger.error({ msg: "abstract-notification:email-refused", eventId, abstractId, code: result.code, error: result.error });
      }
    } catch (err) {
      apiLogger.error({ err, msg: "Failed to send abstract notification email", eventId, abstractId });
    }
  }

  try {
    await notifyEventAdmins(eventId, {
      type: "REVIEW",
      title: "Abstract Reviewed",
      message: `Abstract "${abstractTitle}" reviewed${reviewScore != null ? ` — Score: ${reviewScore}/100` : ""}`,
      link: `/events/${eventId}/abstracts`,
    });
  } catch (err) {
    apiLogger.error({ err, msg: "Failed to send abstract review admin notification", eventId, abstractId });
  }
  return outcome;
}
