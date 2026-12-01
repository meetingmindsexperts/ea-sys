import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requireOrgId } from "@/lib/require-org";
import { db } from "@/lib/db";
import { findGatedEvent } from "@/lib/tenant/event-tenant";
import { runWithTenant } from "@/lib/tenant-context";
import { apiLogger } from "@/lib/logger";
import { zodErrorResponse } from "@/lib/api-errors";
import { requirePermission } from "@/lib/permissions/require-permission";
import { ensurePersonalSurveyLink } from "@/lib/survey/invitation-link";
import { sendEmail, renderTemplate, renderTemplatePlain, templateVariablesFor, wrapWithBranding, inlineCss, brandingFrom, buildEventPreviewVariables } from "@/lib/email";
import { resetEmailTemplateToDefault } from "@/lib/email-template-reset";
import { normalizeTemplateTokens, unknownTemplateTokens } from "@/lib/template-tokens";
import { CUSTOM_TEMPLATE_VARIABLE_GROUPS } from "@/lib/email-token-map";
import { templateAllowedTokenKeys, templateDisplayName } from "@/lib/email-template-registry";
import { buildRealPreviewOverrides } from "@/lib/email-preview-data";
import { buildCertCoverTemplatePreview } from "@/lib/certificates/bundle";
import { isCustomTemplateSlug } from "@/lib/email-template-slugs";
import { renameCustomEmailTemplate } from "@/lib/email-template-create";

interface RouteParams {
  params: Promise<{ eventId: string; templateId: string }>;
}

/** How each refusal of a rename is answered. */
const RENAME_STATUS = {
  NOT_FOUND: 404,
  SYSTEM_TEMPLATE: 400,
  INVALID_NAME: 400,
  SLUG_RESERVED: 409,
  SLUG_TAKEN: 409,
  CHANGED_MEANWHILE: 409,
} as const;

/**
 * Edit a template (Sep 21, 2026 security review, finding #5).
 *
 * Every field is optional because the write below is a partial patch
 * (`...(x !== undefined && { x })`), and each one is type-checked ONLY — no
 * `.min(1)` — so this rejects exactly what it rejected before and no more.
 * Tightening emptiness here would be a product decision (an organiser who
 * clears the subject box would start getting a 400), and that is not what this
 * fix is for. The change is that `isActive: "no"` no longer reads as truthy
 * and silently publishes a template, and a wrong-typed field is a logged 400
 * naming it rather than a 500 reading "Failed to update email template".
 *
 * `slug` is deliberately absent and must stay absent. It is the key every
 * sender routes on (`getEventTemplate(eventId, slug)`, the bulk-email dialog's
 * saved-template picker, `isCustomTemplateSlug`), so letting a caller choose
 * it would silently redirect or orphan live sends. It was already excluded;
 * this comment is here so it is excluded on purpose rather than by accident.
 *
 * Since Dec 1, 2026 a CHANGED `name` on a CUSTOM template is a rename: the
 * slug follows the name, written only by `renameCustomEmailTemplate`
 * (email-template-create.ts), which moves the event's scheduled sends to the
 * new slug in the same transaction. A name sent unchanged (or a built-in
 * template's) never touches the slug.
 */
const updateTemplateSchema = z.object({
  name: z.string().max(200).optional(),
  subject: z.string().max(500).optional(),
  // No size cap on the content fields: @db.Text columns, and the middleware
  // bounds every API body at 1 MB already. A cap here would be a restriction
  // the column never had (review: a pasted HTML email with inline images can
  // legitimately run to several hundred KB).
  htmlContent: z.string().optional(),
  textContent: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

/**
 * Preview / test-send action. The only caller (`usePreviewEmailTemplate`)
 * already types this as `"preview" | "test"`, so the union matches the real
 * contract rather than narrowing it. `.default("preview")` keeps the existing
 * fall-through for a body with no action; the change is that a TYPO'd action
 * is now refused instead of silently previewing when the caller asked to send.
 */
const previewActionSchema = z.object({
  action: z.enum(["preview", "test"]).default("preview"),
});

export async function GET(_req: Request, { params }: RouteParams) {
  try {
    const [{ eventId, templateId }, session] = await Promise.all([params, auth()]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const orgGuard = requireOrgId(session, { route: "events/[eventId]/email-templates/[templateId]:GET" });
    if ("error" in orgGuard) return orgGuard.error;

    const gate = requirePermission(session, "templates.read", { route: "events/[eventId]/email-templates/[templateId]:GET", eventId, onMissing: "hide" });
    if (!gate.ok) return gate.response;

    return await runWithTenant(orgGuard.orgId, async () => {

    // Tenant isolation: bind the event to the caller's org BEFORE touching
    // the template — both eventId and templateId come from the URL, so
    // without this any authenticated user could read another org's
    // templates. 404 (not 403) to avoid existence enumeration.
    const event = await findGatedEvent(gate, {
      select: { id: true },
    });
    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const template = await db.emailTemplate.findFirst({
      where: { id: templateId, eventId },
    });

    if (!template) {
      return NextResponse.json({ error: "Template not found" }, { status: 404 });
    }

    return NextResponse.json({
      template: { ...template, name: templateDisplayName(template.slug, template.name) },
      // Global event block + this slug's own, so the editor lists every
      // token that will actually resolve.
      variables: templateVariablesFor(template.slug),
      // The wider set the editor checks typed tokens against: for a saved
      // template exactly the token map; for a built-in one its own tokens, what
      // the bulk pipeline fills for every recipient, and their *Text mirrors
      // (see templateAllowedTokenKeys).
      allowedTokens: templateAllowedTokenKeys(template.slug),
      // A custom template has no variables of its own, so the flat list above
      // is only the event block; the editor shows these audience groups
      // instead (Sep 25, 2026).
      ...(isCustomTemplateSlug(template.slug) && { variableGroups: CUSTOM_TEMPLATE_VARIABLE_GROUPS }),
    });
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error fetching email template" });
    return NextResponse.json({ error: "Failed to fetch email template" }, { status: 500 });
  }
}

export async function PUT(req: Request, { params }: RouteParams) {
  try {
    const [{ eventId, templateId }, session] = await Promise.all([params, auth()]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const orgGuard = requireOrgId(session, { route: "events/[eventId]/email-templates/[templateId]:PUT" });
    if ("error" in orgGuard) return orgGuard.error;

    const gate = requirePermission(session, "templates.manage", { route: "events/[eventId]/email-templates/[templateId]:PUT", eventId });
    if (!gate.ok) return gate.response;

    return await runWithTenant(orgGuard.orgId, async () => {

    const event = await findGatedEvent(gate, {
      select: { id: true },
    });
    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const existing = await db.emailTemplate.findFirst({
      where: { id: templateId, eventId },
    });

    if (!existing) {
      return NextResponse.json({ error: "Template not found" }, { status: 404 });
    }

    const raw = await req.json().catch(() => null);
    if (raw === null) {
      apiLogger.warn({
        msg: "events/[eventId]/email-templates/[templateId]:PUT-invalid-json",
        eventId,
        templateId,
        userId: session.user.id,
      });
      return NextResponse.json({ error: "Invalid JSON body", code: "INVALID_JSON" }, { status: 400 });
    }

    const parsed = updateTemplateSchema.safeParse(raw);
    if (!parsed.success) {
      return zodErrorResponse(parsed, {
        route: "events/[eventId]/email-templates/[templateId]:PUT",
        eventId,
        templateId,
        userId: session.user.id,
      });
    }
    const { subject, htmlContent, textContent, isActive, name } = parsed.data;

    // A changed name on a custom template is a rename (the slug follows it);
    // refused before anything else is written.
    const renaming = name !== undefined && isCustomTemplateSlug(existing.slug) && name.trim() !== existing.name;
    if (renaming) {
      const renamed = await renameCustomEmailTemplate({ eventId, templateId, name });
      if (!renamed.ok) {
        apiLogger.warn({ msg: "email-template:rename-refused", code: renamed.code, eventId, templateId, userId: session.user.id });
        return NextResponse.json({ error: renamed.message, code: renamed.code }, { status: RENAME_STATUS[renamed.code] });
      }
      db.auditLog
        .create({
          data: {
            eventId,
            userId: session.user.id,
            action: "UPDATE",
            entityType: "EmailTemplate",
            entityId: templateId,
            changes: {
              source: "rest",
              renamed: { from: renamed.previous, to: { name: renamed.template.name, slug: renamed.template.slug } },
              scheduledMoved: renamed.scheduledMoved,
            },
          },
        })
        .catch((err) => apiLogger.error({ err, msg: "email-template:rename-audit-failed", eventId, templateId }));
    }

    const template = await db.emailTemplate.update({
      where: { id: templateId },
      data: {
        // Editor-mangled tokens ({{<span>x</span>}}) are collapsed on save so
        // the stored template, the editors' token checks and the renderer all
        // see {{x}} (Sep 11, 2026; src/lib/template-tokens.ts).
        ...(subject !== undefined && { subject: normalizeTemplateTokens(subject) }),
        ...(htmlContent !== undefined && { htmlContent: normalizeTemplateTokens(htmlContent) }),
        // `null` is a legitimate clear (the column is nullable) and must not
        // reach the normalizer, whose signature takes a string. It passed
        // before only because `body` was untyped `any`.
        ...(textContent !== undefined && {
          textContent: textContent === null ? null : normalizeTemplateTokens(textContent),
        }),
        ...(isActive !== undefined && { isActive }),
        // A custom template's name is written only by the rename above (with
        // its slug); sent back unchanged, there is nothing to write.
        ...(name !== undefined && !isCustomTemplateSlug(existing.slug) && { name }),
      },
    });

    // A token this template's senders do not fill is refused at SEND time by
    // sendEmail's unresolved-token guard, which on Sep 18, 2026 meant 18
    // silently failed thank-yous on a live event before anyone noticed. Say so
    // here, at the moment it is typed. Deliberately a warning and not a
    // refusal: organisers paste tokens while drafting, and the stored template
    // is not what sends, so blocking the save would be the wrong trade.
    const unfillable = unknownTemplateTokens(
      templateAllowedTokenKeys(template.slug),
      template.subject,
      template.htmlContent,
      template.textContent,
    );
    if (unfillable.length > 0) {
      apiLogger.warn({
        msg: "email-template:unfillable-tokens",
        eventId,
        templateId,
        slug: template.slug,
        tokens: unfillable,
        userId: session.user.id,
      });
    }

    return NextResponse.json({ ...template, unfillableTokens: unfillable });
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error updating email template" });
    return NextResponse.json({ error: "Failed to update email template" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: RouteParams) {
  try {
    const [{ eventId, templateId }, session] = await Promise.all([params, auth()]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const orgGuard = requireOrgId(session, { route: "events/[eventId]/email-templates/[templateId]:DELETE" });
    if ("error" in orgGuard) return orgGuard.error;

    const gate = requirePermission(session, "templates.manage", { route: "events/[eventId]/email-templates/[templateId]:DELETE", eventId });
    if (!gate.ok) return gate.response;

    return await runWithTenant(orgGuard.orgId, async () => {

    const event = await findGatedEvent(gate, {
      select: { id: true },
    });
    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const existing = await db.emailTemplate.findFirst({
      where: { id: templateId, eventId },
    });

    if (!existing) {
      return NextResponse.json({ error: "Template not found" }, { status: 404 });
    }

    // Only organizer-created custom templates are deletable. A system default
    // would just be re-seeded on the next list load, so deleting it is a
    // confusing no-op — offer "Reset to Default" in the editor instead.
    if (!isCustomTemplateSlug(existing.slug)) {
      apiLogger.warn({ msg: "email-templates:delete-system-blocked", eventId, templateId, slug: existing.slug });
      return NextResponse.json(
        { error: "System templates can't be deleted — use Reset to restore the default.", code: "SYSTEM_TEMPLATE" },
        { status: 400 }
      );
    }

    await db.emailTemplate.delete({ where: { id: templateId } });

    return NextResponse.json({ success: true });
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error deleting email template" });
    return NextResponse.json({ error: "Failed to delete email template" }, { status: 500 });
  }
}

// POST for preview and test email
export async function POST(req: Request, { params }: RouteParams) {
  try {
    const [{ eventId, templateId }, session] = await Promise.all([params, auth()]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const orgGuard = requireOrgId(session, { route: "events/[eventId]/email-templates/[templateId]:POST" });
    if ("error" in orgGuard) return orgGuard.error;

    const gate = requirePermission(session, "templates.manage", { route: "events/[eventId]/email-templates/[templateId]:POST", eventId });
    if (!gate.ok) return gate.response;

    return await runWithTenant(orgGuard.orgId, async () => {

    const [template, event, previewUser, realOverrides] = await Promise.all([
      db.emailTemplate.findFirst({
        where: { id: templateId, eventId },
      }),
      // Org-scoped: a null event here means the event isn't in the caller's
      // org (or doesn't exist) — POST renders + can email template content,
      // so this must be tenant-isolated like the other handlers.
      findGatedEvent(gate, {
        select: {
          // Full branding set — must match getEventTemplate so a test/preview
          // renders the SAME header image, footer image, and footer HTML a real
          // send does. (emailFooterImage was previously omitted → footer logo
          // never showed in tests.)
          emailHeaderImage: true, emailFooterImage: true, emailFooterHtml: true,
          emailFromAddress: true, emailFromName: true, emailCcAddresses: true,
          // Real event data so preview/test reflects the actual event.
          name: true, startDate: true, endDate: true, venue: true, address: true, city: true,
          country: true,
          timezone: true, supportEmail: true,
          // {{surveyLink}} previews as this event's survey preview page.
          slug: true,
          organization: { select: { name: true } },
          ticketTypes: { where: { isActive: true }, select: { name: true }, orderBy: { sortOrder: "asc" }, take: 1 },
          // One real registration so {{registrationId}} shows a real
          // confirmation number (falls back to "9999" if none exist).
          registrations: { select: { id: true, serialId: true }, orderBy: { createdAt: "desc" }, take: 1 },
        },
      }),
      // The caller's profile signature so {{organizerSignature}} previews as
      // what a real send from this user would render (their own, or nothing).
      db.user.findUnique({
        where: { id: session.user.id },
        select: { emailSignature: true },
      }),
      // Real session/Zoom/abstract/speaker data so tokens preview as ACTUAL
      // event data, not samples.
      buildRealPreviewOverrides(eventId),
    ]);

    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    if (!template) {
      return NextResponse.json({ error: "Template not found" }, { status: 404 });
    }

    const branding = {
      emailHeaderImage: event?.emailHeaderImage,
      emailFooterImage: event?.emailFooterImage,
      emailFooterHtml: event?.emailFooterHtml,
      emailFromAddress: event?.emailFromAddress,
      emailFromName: event?.emailFromName,
      emailCcAddresses: event?.emailCcAddresses ?? [],
      eventName: event?.name,
    };

    const rawAction = await req.json().catch(() => null);
    if (rawAction === null) {
      apiLogger.warn({
        msg: "events/[eventId]/email-templates/[templateId]:POST-invalid-json",
        eventId,
        templateId,
        userId: session.user.id,
      });
      return NextResponse.json({ error: "Invalid JSON body", code: "INVALID_JSON" }, { status: 400 });
    }
    const parsedAction = previewActionSchema.safeParse(rawAction);
    if (!parsedAction.success) {
      return zodErrorResponse(parsedAction, {
        route: "events/[eventId]/email-templates/[templateId]:POST",
        eventId,
        templateId,
        userId: session.user.id,
      });
    }
    const { action } = parsedAction.data; // "preview" or "test"

    // Render with REAL event data (name, dates, venue, organizer, ticket type,
    // sessions, abstracts) so the preview/test reflects this event, not samples.
    const sampleVars = buildEventPreviewVariables(
      event,
      { ...session.user, emailSignature: previewUser?.emailSignature ?? null },
      realOverrides,
    );

    // Preview == send for the Survey Invitation: the send guarantees each
    // recipient's personal link (src/lib/survey/invitation-link.ts).
    const previewTemplate =
      template.slug === "survey-invitation" ? ensurePersonalSurveyLink(template).template : template;
    // The certificate cover templates are rendered by the certificate
    // resolver, whose tokens format differently from the generic samples, so
    // they preview and test-send the way a real certificate email renders.
    const certPreview = await buildCertCoverTemplatePreview({
      eventId,
      slug: template.slug,
      subject: previewTemplate.subject,
      htmlContent: previewTemplate.htmlContent,
    });
    const renderedSubject = certPreview?.subject ?? renderTemplatePlain(previewTemplate.subject, sampleVars);
    const wrappedHtml =
      certPreview?.htmlContent ??
      inlineCss(wrapWithBranding(renderTemplate(previewTemplate.htmlContent, sampleVars), branding));

    if (action === "test") {
      // Send test email to current user
      const user = await db.user.findUnique({
        where: { id: session.user.id },
        select: { email: true, firstName: true },
      });

      if (!user) {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }

      const result = await sendEmail({
        to: [{ email: user.email, name: user.firstName || "Test" }],
        subject: `[TEST] ${renderedSubject}`,
        htmlContent: wrappedHtml,
        from: brandingFrom(branding),
        emailType: "template_test",
        stream: "transactional",
        // A test send DOES have an entity: the staff member who clicked it,
        // and who is also the sole recipient (the user row above is looked up
        // by `session.user.id`). So it files under USER like every other
        // self-directed email — password reset, org invite, reviewer invite,
        // email verification — rather than taking `noEntityContext`, which
        // would claim the mail belongs to nobody and drop the one record that
        // answers "did I actually send myself that test, and when?".
        logContext: {
          organizationId: session.user.organizationId,
          eventId,
          entityType: "USER",
          entityId: session.user.id,
          templateSlug: template.slug,
          triggeredByUserId: session.user.id,
        },
      });

      return NextResponse.json({
        success: result.success,
        message: result.success ? `Test email sent to ${user.email}` : result.error,
      });
    }

    // Preview mode — return rendered HTML
    return NextResponse.json({
      subject: renderedSubject,
      htmlContent: wrappedHtml,
    });
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error processing email template action" });
    return NextResponse.json({ error: "Failed to process request" }, { status: 500 });
  }
}

// Reset template to default
export async function PATCH(req: Request, { params }: RouteParams) {
  try {
    const [{ eventId, templateId }, session] = await Promise.all([params, auth()]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const orgGuard = requireOrgId(session, { route: "events/[eventId]/email-templates/[templateId]:PATCH" });
    if ("error" in orgGuard) return orgGuard.error;

    const gate = requirePermission(session, "templates.manage", { route: "events/[eventId]/email-templates/[templateId]:PATCH", eventId });
    if (!gate.ok) return gate.response;

    return await runWithTenant(orgGuard.orgId, async () => {

    const event = await findGatedEvent(gate, {
      select: { id: true },
    });
    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const existing = await db.emailTemplate.findFirst({
      where: { id: templateId, eventId },
    });

    if (!existing) {
      return NextResponse.json({ error: "Template not found" }, { status: 404 });
    }

    // ONE reset for the dashboard and the MCP tool (src/lib/email-template-reset.ts).
    const result = await resetEmailTemplateToDefault({ eventId, slug: existing.slug });
    if (!result.ok) {
      return NextResponse.json({ error: "No default template for this slug", code: result.code }, { status: 404 });
    }

    const template = await db.emailTemplate.findFirst({ where: { id: templateId, eventId } });
    return NextResponse.json(template);
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error resetting email template" });
    return NextResponse.json({ error: "Failed to reset email template" }, { status: 500 });
  }
}
