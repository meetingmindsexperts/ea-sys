/**
 * The organiser's own saved email templates as a starting point for a
 * certificate cover email (Dec 1, 2026). Client-safe.
 *
 * Two screens offer them: the send dialog's "Cover email" picker (Certificates
 * email type) and the Issue tab's cover-email step. Both list the same
 * templates and copy the same two things, so the list and the copy live here.
 * Picking one is a COPY into the subject and message fields: what is sent is
 * whatever those fields hold when the person confirms.
 */

import { stripDocumentWrapper } from "@/lib/email-utils";
import { isCustomTemplateSlug } from "@/lib/email-template-slugs";

export interface SavedCoverTemplate {
  slug: string;
  name: string;
  subject: string;
  htmlContent: string;
}

/** The saved templates a cover email may start from: active, and the organiser's own (never a built-in one). */
export function savedCoverTemplates(
  rows: ReadonlyArray<SavedCoverTemplate & { isActive: boolean }> | undefined,
): SavedCoverTemplate[] {
  return (rows ?? []).filter((t) => t.isActive && isCustomTemplateSlug(t.slug));
}

/**
 * A saved template as a cover email. An older saved template can be a whole
 * HTML document: only its body is taken, or it would sit inside the
 * certificate email's own branding wrapper as a document within a document.
 */
export function coverFromSavedTemplate(template: Pick<SavedCoverTemplate, "subject" | "htmlContent">): { subject: string; body: string } {
  return { subject: template.subject, body: stripDocumentWrapper(template.htmlContent) };
}
