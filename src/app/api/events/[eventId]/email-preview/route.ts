import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions/require-permission";
import { db } from "@/lib/db";
import { findGatedEvent } from "@/lib/tenant/event-tenant";
import { runWithTenant } from "@/lib/tenant-context";
import { apiLogger } from "@/lib/logger";
import { ensurePersonalSurveyLink } from "@/lib/survey/invitation-link";
import { resolveThankYouSurvey, withThankYouSurveyBlock } from "@/lib/webinar-thank-you-survey";
import {
  getEventTemplate,
  renderTemplate,
  renderTemplatePlain,
  renderMessageValue,
  wrapWithBranding,
  inlineCss,
  buildEventPreviewVariables,
} from "@/lib/email";
import { buildCertCoverEmailPreview } from "@/lib/certificates/bundle";
import { buildRealPreviewOverrides } from "@/lib/email-preview-data";
import { previewAbstractEmailVars } from "@/lib/bulk-email";
import { ABSTRACT_OWN_TOKENS } from "@/lib/bulk-email-audience";
import { emailTokenRefusal } from "@/lib/email-token-map";
import { isCustomTemplateSlug } from "@/lib/email-template-slugs";
import type { BulkEmailAudience } from "@/lib/email-template-registry";
import { findUnresolvedTokens } from "@/lib/template-tokens";
import { buildSpeakerEmailContext } from "@/lib/speaker-agreement";
import { buildAbstractConfirmationVars } from "@/lib/abstract-notifications";
import { presentationTypeLabel } from "@/lib/abstract-presentation-types";
import { loadPresentationTypesForEvent } from "@/lib/abstract-presentation-types-server";
import { buildTravelGrantBlock, type TravelGrantBlockStatus } from "@/lib/travel-grant/block";
import { buildTravelGrantLink } from "@/lib/travel-grant/server";
import { formatTravelGrantDeadline, readTravelGrantSettings } from "@/lib/travel-grant/settings";
import { getTitleLabel, formatPersonName } from "@/lib/utils";
import { reviewerPoolIds } from "@/lib/abstract-reviewer-access";
import { inviterNameOf, previewReviewerInvitation } from "@/lib/abstract-reviewer-notify";
import { loadPublicBrandForOrg } from "@/lib/public-brand-server";

type RouteParams = { params: Promise<{ eventId: string }> };

const previewSchema = z.object({
  slug: z.string().min(1).max(100),
  customSubject: z.string().max(500).optional(),
  customMessage: z.string().max(10000).optional(),
  // Target speaker — set when previewing from a specific speaker's email
  // dialog (speaker page / detail sheet / reimbursement card). The preview
  // then greets THAT speaker with THEIR presentation context, exactly like
  // the send; without it the preview greets the signed-in operator and shows
  // a representative speaker's blocks (organizer-reported: previewing one
  // speaker's invitation showed a different speaker's name).
  speakerId: z.string().min(1).max(100).optional(),
  // Target registration — same idea for the registration detail sheet's
  // preview: greet the actual registrant with their real Registration #.
  registrationId: z.string().min(1).max(100).optional(),
  // Target abstract — the speaker surfaces' "Abstract Confirmation" resend
  // preview: render THAT abstract's A-### number / title / theme / type /
  // co-authors, not representative samples (same builder as the send).
  abstractId: z.string().min(1).max(100).optional(),
  // An abstracts send from the email dialog: the type, the status filter and
  // the ticked abstracts, as the send and the count receive them. The preview
  // is then the FIRST email that send would produce, with that abstract's own
  // number, title and decision (Nov 20, 2026).
  abstractAudience: z
    .object({
      emailType: z.string().min(1).max(100),
      status: z.string().max(50).optional(),
      // No count cap of its own: the send takes any number, and the middleware
      // bounds every API body (a cap here refused a preview the send accepted).
      recipientIds: z.array(z.string().min(1).max(100)).optional(),
    })
    .optional(),
  // Target reviewer: slug === "reviewer-invitation" only. The Reviewers page
  // previews the invitation as THAT reviewer gets it: their name and title,
  // and their own access block (set a password, or the portal button). It is
  // rendered by the sender's own code, and nothing is minted.
  reviewerId: z.string().min(1).max(100).optional(),
  // slug === "certificate" only — the CertificateTemplate ids the send
  // would carry. The cert cover email isn't an EmailTemplate slug (it
  // lives on the template row / system defaults), so it renders through
  // buildCertCoverEmailPreview instead of the template pipeline below.
  certificateTemplateIds: z.array(z.string().min(1).max(100)).min(1).max(5).optional(),
  // Who the email dialog's send goes to. With it, a saved template or a typed
  // email is read against the token map as the send's own check reads it: the
  // tokens that send would refuse are left bare, never filled from the
  // samples, and the answer says so (Nov 27, 2026).
  audience: z.enum(["registrations", "speakers", "reviewers", "abstracts"]).optional(),
});

/** The send's token check for this preview: a saved template by its own text, a typed email by what was typed. */
function previewTokenRefusal(
  audience: BulkEmailAudience,
  slug: string,
  template: { subject: string; htmlContent: string },
  customSubject: string | undefined,
  customMessage: string | undefined,
) {
  if (isCustomTemplateSlug(slug)) return emailTokenRefusal(audience, "saved-template", template.subject, template.htmlContent);
  if (slug === "custom-notification") return emailTokenRefusal(audience, "typed", customSubject, customMessage);
  return null;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const [{ eventId }, session] = await Promise.all([params, auth()]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const gate = requirePermission(session, "communications.send", { route: "events/[eventId]/email-preview:POST", eventId });
    if (!gate.ok) return gate.response;

    const body = await req.json();
    const parsed = previewSchema.safeParse(body);
    if (!parsed.success) {
      apiLogger.warn({ msg: "Email preview validation failed", errors: parsed.error.flatten(), eventId });
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const { slug, customSubject, customMessage, certificateTemplateIds, speakerId, registrationId, abstractId, reviewerId, abstractAudience, audience } = parsed.data;

    // Verify event access (org-scoped for team members; org-null SUPER_ADMIN
    // passes with no org filter, so the tenant wrap below uses the RESOURCE
    // org, not the session's). The lookup is findGatedEvent's: inside the caller's lane.
    const [eventRow, previewUser] = await Promise.all([
      findGatedEvent(gate, {
        // The gate's filter keeps the historical semantics (org-scoped for
        // team members, unscoped org-null SUPER_ADMIN) AND confines the
        // WEBINARS role to webinar events like every route it's allowed on.
        select: {
          id: true, organizationId: true,
          // Real event data so the preview reflects the actual event.
          name: true, startDate: true, endDate: true, venue: true, address: true, city: true,
          country: true,
          timezone: true, supportEmail: true,
          organization: { select: { name: true } },
          // The travel-grant invitation preview renders the REAL block (the
          // organizer's message, button text and deadline), so it needs these.
          slug: true, settings: true, travelGrantMessageHtml: true,
        },
      }),
      db.user.findUnique({
        where: { id: session.user.id },
        select: { emailSignature: true },
      }),
    ]);

    if (!eventRow) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Tenancy (Certificates-sweep review L1): everything below reads swept
    // tables — CertificateTemplate (cert-cover branch), Speaker/Registration
    // (target overrides + the sample ticket/serial lookups), and
    // buildRealPreviewOverrides' Session/Speaker/Abstract/Registration reads —
    // so the whole body runs in the event's org.
    return await runWithTenant(eventRow.organizationId, async () => {
    // Swept-relation samples + the real-data layer, now inside the wrap (they
    // used to ride the event lookup / the initial Promise.all — under RLS the
    // nested selects fail-closed to [] and the preview silently degraded to
    // canned samples).
    const [eventExtras, realOverrides] = await Promise.all([
      db.event.findFirst({
        where: { id: eventId },
        select: {
          ticketTypes: { where: { isActive: true }, select: { name: true }, orderBy: { sortOrder: "asc" }, take: 1 },
          // One real registration so {{registrationId}} shows a real
          // confirmation number (falls back to "9999" if none exist).
          registrations: { select: { id: true, serialId: true }, orderBy: { createdAt: "desc" }, take: 1 },
        },
      }),
      buildRealPreviewOverrides(eventId),
    ]);
    const event = {
      ...eventRow,
      ticketTypes: eventExtras?.ticketTypes ?? [],
      registrations: eventExtras?.registrations ?? [],
    };

    // Certificate cover-email preview — renders through the cert bundle
    // pipeline (per-template saved cover → system defaults, cert tokens,
    // event branding), not the EmailTemplate pipeline below.
    if (slug === "certificate") {
      if (!certificateTemplateIds?.length) {
        apiLogger.warn({ msg: "Email preview: certificate slug without template ids", eventId });
        return NextResponse.json(
          { error: "Select at least one certificate template to preview", code: "MISSING_CERT_TEMPLATES" },
          { status: 400 },
        );
      }
      const certTemplates = await db.certificateTemplate.findMany({
        where: { id: { in: certificateTemplateIds }, eventId },
        select: { id: true, name: true, category: true },
      });
      if (certTemplates.length !== new Set(certificateTemplateIds).size) {
        apiLogger.warn({
          msg: "Email preview: certificate template not found",
          eventId,
          requested: certificateTemplateIds,
          found: certTemplates.length,
        });
        return NextResponse.json({ error: "Certificate template not found" }, { status: 404 });
      }
      // Preserve the caller's selection order — the FIRST selected template
      // drives the single-template cover-email precedence, same as the send.
      const ordered = certificateTemplateIds
        .map((id) => certTemplates.find((t) => t.id === id))
        .filter((t): t is (typeof certTemplates)[number] => Boolean(t));
      const preview = await buildCertCoverEmailPreview({
        eventId,
        templates: ordered,
        customSubject,
        customMessage,
      });
      if (!preview) {
        apiLogger.error({ msg: "Email preview: cert cover render failed", eventId });
        return NextResponse.json({ error: "Failed to generate preview" }, { status: 500 });
      }
      return NextResponse.json(preview);
    }

    // The reviewer invitation, always through the sender's own render
    // (previewReviewerInvitation): preview == send by construction. The generic
    // sample path below fills tokens the sender never supplies ({{role}} from
    // the retired assignment wording), so a template every send would refuse
    // previewed perfectly (review of dacfaafd).
    // With `reviewerId` it is THAT reviewer's copy, and only for someone on
    // this event's reviewer list, the people the send can reach. Without one (a
    // send to several) it is a new reviewer's copy, addressed to whoever is
    // looking: an id no account or speaker record has.
    if (slug === "reviewer-invitation") {
      if (reviewerId && !reviewerPoolIds(eventRow.settings).includes(reviewerId)) {
        apiLogger.warn({ msg: "email-preview:reviewer-not-on-pool", eventId, reviewerId });
        return NextResponse.json({ error: "Reviewer not found for this event" }, { status: 404 });
      }
      const [account, brand] = await Promise.all([
        reviewerId
          ? db.user.findUnique({
              where: { id: reviewerId },
              select: { id: true, email: true, firstName: true, lastName: true, emailVerified: true, role: true },
            })
          : null,
        loadPublicBrandForOrg(eventRow.organizationId),
      ]);
      if (reviewerId && !account) {
        apiLogger.warn({ msg: "email-preview:reviewer-account-not-found", eventId, reviewerId });
        return NextResponse.json({ error: "Reviewer account not found" }, { status: 404 });
      }
      const reviewer = account ?? {
        id: "preview-sample-reviewer",
        email: session.user.email ?? "reviewer@example.com",
        firstName: session.user.firstName ?? "Jane",
        lastName: session.user.lastName ?? "Doe",
        emailVerified: null,
        role: "REVIEWER",
      };
      const preview = await previewReviewerInvitation({
        eventId,
        organizationId: eventRow.organizationId,
        eventName: eventRow.name,
        eventSlug: eventRow.slug,
        reviewer,
        organizationName: brand?.name || "your organization",
        inviterName: inviterNameOf(session.user),
        triggeredByUserId: session.user.id,
      });
      if (!preview) {
        apiLogger.error({ msg: "email-preview:reviewer-invitation-render-failed", eventId, reviewerId });
        return NextResponse.json({ error: "Failed to generate preview" }, { status: 500 });
      }
      return NextResponse.json({ subject: preview.subject, htmlContent: preview.htmlContent });
    }

    // Target-speaker overrides — applied LAST over the sample/representative
    // vars so the preview shows the actual recipient. Mirrors the single-send
    // route's ctx usage (buildSpeakerEmailContext is the shared source), so
    // preview == send by construction.
    let speakerVars: Record<string, string | number> = {};
    if (speakerId) {
      const speaker = await db.speaker.findFirst({
        where: { id: speakerId, eventId },
        select: { id: true, title: true, firstName: true, lastName: true, email: true },
      });
      if (!speaker) {
        apiLogger.warn({ msg: "email-preview:speaker-not-found", eventId, speakerId });
        return NextResponse.json({ error: "Speaker not found" }, { status: 404 });
      }
      const ctx = await buildSpeakerEmailContext(eventId, speakerId);
      speakerVars = {
        firstName: speaker.firstName,
        lastName: speaker.lastName,
        // Same fallbacks as the send route: pre-formatted context values,
        // else format the raw row.
        title: ctx?.title ?? getTitleLabel(speaker.title),
        speakerName: ctx?.speakerName ?? `${speaker.firstName} ${speaker.lastName}`,
        recipientName: ctx?.speakerName ?? `${speaker.firstName} ${speaker.lastName}`,
        presenterName: ctx?.speakerName ?? `${speaker.firstName} ${speaker.lastName}`,
        speakerEmail: speaker.email,
        ...(ctx
          ? {
              jobTitle: ctx.jobTitle,
              speakerOrganization: ctx.speakerOrganization,
              speakerCountry: ctx.speakerCountry,
              sessionTitles: ctx.sessionTitles,
              topicTitles: ctx.topicTitles,
              sessionDateTime: ctx.sessionDateTime,
              trackNames: ctx.trackNames,
              role: ctx.role,
              presentationDetails: ctx.presentationDetails,
              presentationDetailsText: ctx.presentationDetailsText,
              moderatorDetails: ctx.moderatorDetails,
              moderatorDetailsText: ctx.moderatorDetailsText,
              honorarium: ctx.honorarium,
              honorariumAmount: ctx.honorariumAmount,
              honorariumCurrency: ctx.honorariumCurrency,
              profileFormAsks: ctx.profileFormAsks,
              profileFormAsksText: ctx.profileFormAsksText,
            }
          : {}),
      };
    }

    // Target-registration overrides — the registration detail sheet's preview
    // must greet the actual registrant (title-prefixed) with their real
    // Registration #, not the signed-in operator.
    if (registrationId) {
      const registration = await db.registration.findFirst({
        where: { id: registrationId, eventId },
        select: {
          serialId: true,
          attendee: { select: { title: true, firstName: true, lastName: true, email: true } },
          ticketType: { select: { name: true } },
        },
      });
      if (!registration) {
        apiLogger.warn({ msg: "email-preview:registration-not-found", eventId, registrationId });
        return NextResponse.json({ error: "Registration not found" }, { status: 404 });
      }
      const a = registration.attendee;
      const prefixedName = formatPersonName(a.title, a.firstName, a.lastName);
      speakerVars = {
        ...speakerVars,
        title: getTitleLabel(a.title),
        firstName: a.firstName,
        lastName: a.lastName,
        recipientName: prefixedName,
        attendeeName: prefixedName,
        ...(registration.serialId != null
          ? { registrationId: String(registration.serialId).padStart(3, "0") }
          : {}),
        ...(registration.ticketType?.name ? { ticketType: registration.ticketType.name } : {}),
      };
    }

    // Target-abstract overrides — the "Abstract Confirmation" resend preview
    // renders THAT abstract's real number/title/theme/type/co-authors via the
    // SAME var builder the send uses (buildAbstractConfirmationVars), so
    // preview == send by construction.
    if (abstractId) {
      const abstract = await db.abstract.findFirst({
        where: { id: abstractId, eventId },
        select: {
          title: true,
          serialId: true,
          presentationType: true,
          coAuthors: true,
          theme: { select: { name: true } },
          speaker: { select: { title: true, firstName: true, lastName: true } },
        },
      });
      if (!abstract) {
        apiLogger.warn({ msg: "email-preview:abstract-not-found", eventId, abstractId });
        return NextResponse.json({ error: "Abstract not found" }, { status: 404 });
      }
      speakerVars = {
        ...speakerVars,
        ...buildAbstractConfirmationVars({
          abstractTitle: abstract.title,
          serialId: abstract.serialId,
          presentationTypeName: presentationTypeLabel(await loadPresentationTypesForEvent(eventId), abstract.presentationType),
          themeName: abstract.theme?.name ?? null,
          coAuthors: abstract.coAuthors,
          speaker: abstract.speaker,
        }),
      };
    }

    // Travel-grant invitation (Sep 9, 2026): the block is the email, so a
    // preview that showed the canned sample would hide the one thing the
    // organizer is checking. Rendered from the event's own copy, button text
    // and deadline; the link is the target speaker's REAL one when they hold a
    // grant row, else a representative placeholder. NOTHING is minted here:
    // a preview must never create a token, so an author with no row keeps
    // having none (the July 29 rule for per-recipient links).
    if (slug === "travel-grant-invitation") {
      const grantSettings = readTravelGrantSettings(eventRow.settings);
      const grant = speakerId
        ? await db.travelGrant.findFirst({
            where: { speakerId, eventId },
            select: { token: true, status: true },
          })
        : null;
      const link = buildTravelGrantLink(eventRow.slug, grant?.token ?? "preview-sample-link");
      const block = buildTravelGrantBlock({
        link,
        messageHtml: eventRow.travelGrantMessageHtml,
        status: (grant?.status as TravelGrantBlockStatus | undefined) ?? "PENDING",
        ctaLabel: grantSettings.ctaLabel,
        deadlineText: grantSettings.deadline
          ? formatTravelGrantDeadline(grantSettings.deadline, eventRow.timezone)
          : null,
      });
      speakerVars = { ...speakerVars, travelGrantBlock: block.html, travelGrantBlockText: block.text };
    }

    // getEventTemplate loads DB template with fallback to default, plus event branding
    const loadedTemplate = await getEventTemplate(eventId, slug);

    if (!loadedTemplate) {
      apiLogger.warn({ msg: "Email preview template not found", slug, eventId });
      return NextResponse.json({ error: "Template not found" }, { status: 404 });
    }
    // Preview == send: the Survey Invitation send guarantees a personal link
    // (a pasted shareable URL becomes it, a missing one gains a button), so
    // the preview shows the same body. See src/lib/survey/invitation-link.ts.
    // The webinar thank-you likewise: with an end-of-webinar survey chosen, a
    // saved template gains the survey block as the send places it; with none
    // chosen the block previews empty, as it sends.
    const thankYouSurvey = slug === "webinar-thank-you" ? await resolveThankYouSurvey(eventRow) : null;
    let eventTemplate = loadedTemplate;
    if (slug === "survey-invitation") eventTemplate = ensurePersonalSurveyLink(loadedTemplate).template;
    else if (thankYouSurvey) eventTemplate = withThankYouSurveyBlock(loadedTemplate);

    // An abstracts send: the first email it would produce, by the send's own
    // audience rule and var builders (previewAbstractEmailVars). An empty
    // audience keeps the samples; the dialog refuses that send anyway.
    let shownFor: string | undefined;
    // An email that goes once per AUTHOR fills none of an abstract's own
    // tokens: the preview must not fill them from the samples either.
    let perAuthorAbstractSend = false;
    if (abstractAudience) {
      const first = await previewAbstractEmailVars({
        eventId,
        emailType: abstractAudience.emailType,
        status: abstractAudience.status,
        recipientIds: abstractAudience.recipientIds?.length ? abstractAudience.recipientIds : undefined,
        // Subject and HTML: what the send and the count decide from.
        templateTexts: [eventTemplate.subject, eventTemplate.htmlContent],
      });
      if (first) {
        speakerVars = { ...speakerVars, ...first.vars };
        shownFor = first.shownFor;
        perAuthorAbstractSend = !first.perAbstract;
      }
    }

    const sampleVars = buildEventPreviewVariables(
      event,
      { ...session.user, emailSignature: previewUser?.emailSignature ?? null },
      {
        // Real session/Zoom/abstract/speaker data first; the organizer's
        // typed subject/message must win last.
        ...realOverrides,
        ...(customSubject ? { subject: customSubject } : {}),
        // The typed message must reach BOTH message-shaped tokens — templates
        // like dinner-rsvp-invitation and the speaker templates render
        // {{personalMessage}}, not {{message}}. Before this, the preview showed
        // the canned sample ("We're excited to have you!") instead of what the
        // organizer typed (review R2 M7).
        ...(customMessage ? { message: customMessage, personalMessage: customMessage } : {}),
      },
    );

    // Target speaker (when previewing from a speaker's dialog) wins over the
    // sample/signed-in-user greeting and the representative speaker's blocks.
    const mergedVars: Record<string, string | number> = { ...sampleVars, ...speakerVars };
    // Left unfilled, exactly as that send would leave them: the samples said
    // "A-007 is ACCEPTED" under a note naming the real author, for an email
    // the send then refused (review of c332aea6). They render as the bare
    // {{token}}, and the response names them.
    if (perAuthorAbstractSend) {
      for (const k of ABSTRACT_OWN_TOKENS) delete mergedVars[k];
    }
    // What the send's own check would refuse (precheckBulkEmailViability asks
    // the same function): left bare here too, and named in the answer.
    const refusal = audience ? previewTokenRefusal(audience, slug, loadedTemplate, customSubject, customMessage) : null;
    for (const k of refusal?.tokens ?? []) delete mergedVars[k];
    if (slug === "webinar-thank-you" && !thankYouSurvey) {
      mergedVars.surveyBlock = "";
      mergedVars.surveyBlockText = "";
      mergedVars.surveyLink = "";
      mergedVars.surveyName = "";
    }

    // Tokens typed into the compose box must resolve in the PREVIEW exactly
    // like the send (the single-send route's renderMessageValue contract —
    // July 16, 2026): {{personalMessage}} renders the typed message raw,
    // {{message}} escapes its literal text, and substituted raw-key values
    // ({{moderatorDetails}}, {{presentationDetails}}, {{organizerSignature}})
    // stay raw HTML. Before this, a token typed into the message previewed as
    // literal text while the send resolved it — organizer-reported July 29
    // as "moderator block not rendering in preview".
    const previewRawHtmlKeys = new Set([
      "presentationDetails",
      "moderatorDetails",
      "organizerSignature",
      "personalMessage",
      "message",
      // A real abstract's reviewer-notes block is our own markup around
      // escaped text (buildAbstractDecisionVars); raw, as the send renders it.
      // The sample it replaces is a fixed sentence.
      "reviewNotes",
    ]);
    // A token typed into the subject resolves inside the body's {{subject}}
    // too, as the send fills it (found in the browser, Nov 20, 2026: the
    // heading read "A note for {{lastName}}" under a subject line that was right).
    if (customSubject) mergedVars.subject = renderTemplatePlain(customSubject, mergedVars);
    if (customMessage) {
      mergedVars.personalMessage = renderMessageValue(customMessage, mergedVars, {
        isHtml: true,
        rawHtmlKeys: previewRawHtmlKeys,
      });
      mergedVars.message = renderMessageValue(customMessage, mergedVars, {
        rawHtmlKeys: previewRawHtmlKeys,
      });
    }

    const renderedBody = renderTemplate(eventTemplate.htmlContent, mergedVars, previewRawHtmlKeys);
    // A typed subject previews as the subject — before this it was ignored
    // unless the template's own subject happened to contain {{subject}}
    // (review R2 M7). Tokens typed into it resolve, matching the send.
    const renderedSubject = renderTemplatePlain(
      customSubject || eventTemplate.subject,
      mergedVars,
    );
    const wrappedHtml = inlineCss(wrapWithBranding(renderedBody, eventTemplate.branding));

    const unfilled = perAuthorAbstractSend
      ? findUnresolvedTokens(renderedSubject, renderedBody).filter((t) => ABSTRACT_OWN_TOKENS.has(t))
      : [];
    return NextResponse.json({
      subject: renderedSubject,
      htmlContent: wrappedHtml,
      ...(shownFor ? { shownFor } : {}),
      ...(unfilled.length ? { unfilled } : {}),
      ...(refusal ? { refusal: refusal.message } : {}),
    });
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error previewing email by slug" });
    return NextResponse.json({ error: "Failed to generate preview" }, { status: 500 });
  }
}
