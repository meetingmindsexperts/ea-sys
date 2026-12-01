/**
 * Saved email templates as a starting point for a certificate cover email
 * (Dec 1, 2026): the list and the copy shared by the send dialog's Cover email
 * picker and the Issue tab's "Start from".
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { coverFromSavedTemplate, savedCoverTemplates } from "@/lib/certificates/cover-sources";

const row = (over: Record<string, unknown> = {}) => ({
  slug: "thank-you-email-to-faculty",
  name: "Thank you Email to Faculty",
  subject: "Thank you, {{recipientName}}",
  htmlContent: "<p>Dear {{recipientName}}, thank you.</p>",
  isActive: true,
  ...over,
});

describe("savedCoverTemplates", () => {
  it("offers the organiser's own active templates, in the order given", () => {
    const rows = [row(), row({ slug: "faculty-joining", name: "Faculty Joining Instructions" })];
    expect(savedCoverTemplates(rows).map((t) => t.name)).toEqual(["Thank you Email to Faculty", "Faculty Joining Instructions"]);
  });

  it("never offers a built-in template, a retired one, or one switched off", () => {
    const rows = [
      row({ slug: "certificate-bundle-delivery", name: "Certificate Delivery (Multiple Certificates)" }),
      row({ slug: "speaker-invitation", name: "Speaker Invitation" }),
      row({ slug: "survey-thankyou", name: "Survey Thank You" }),
      row({ slug: "reviewer-assignment", name: "Reviewer Assignment" }),
      row({ isActive: false }),
    ];
    expect(savedCoverTemplates(rows)).toEqual([]);
  });

  it("is empty while the event's templates have not loaded", () => {
    expect(savedCoverTemplates(undefined)).toEqual([]);
  });
});

describe("coverFromSavedTemplate", () => {
  it("copies the subject and the body as they are", () => {
    expect(coverFromSavedTemplate(row())).toEqual({ subject: "Thank you, {{recipientName}}", body: "<p>Dear {{recipientName}}, thank you.</p>" });
  });

  it("takes only the body of an older template saved as a whole document", () => {
    const htmlContent = "<!DOCTYPE html><html><head><style>p{color:red}</style></head><body style=\"margin:0\">\n<p>Dear {{recipientName}}</p>\n</body></html>";
    expect(coverFromSavedTemplate(row({ htmlContent })).body).toBe("<p>Dear {{recipientName}}</p>");
  });
});

describe("both screens copy through the same helper", () => {
  const read = (file: string) => readFileSync(path.resolve(__dirname, "../..", file), "utf8");

  it("the send dialog's Cover email picker and the Issue tab's Start from", () => {
    expect(read("src/components/bulk-email-dialog.tsx")).toContain("coverFromSavedTemplate(t)");
    expect(read("src/components/certificates/cert-email-editor-dialog.tsx")).toContain("coverFromSavedTemplate(saved)");
    // Neither strips a document wrapper for itself any more.
    expect(read("src/components/bulk-email-dialog.tsx")).not.toContain("stripDocumentWrapper");
    expect(read("src/components/certificates/cert-email-editor-dialog.tsx")).not.toContain("stripDocumentWrapper");
  });

  it("both LIST the saved templates through the same helper too (review of f85246d3f)", () => {
    expect(read("src/components/bulk-email-dialog.tsx")).toContain("const customTemplates = savedCoverTemplates(allTemplateRows);");
    expect(read("src/components/bulk-email-dialog.tsx")).not.toContain("isCustomTemplateSlug");
  });

  it("a saved template is shown on the Issue tab as a preview, with no subject or body to edit", () => {
    const dialog = read("src/components/certificates/cert-email-editor-dialog.tsx");
    expect(dialog).toContain("const previewOnly = source !== CERTIFICATE_WORDING && Boolean(onPreview);");
    expect(dialog).toContain("{previewOnly && <CoverPreviewPanel preview={preview} />}");
    expect(dialog).toContain("{!previewOnly && (");
    // The preview never runs a script from a template.
    expect(dialog).toContain('sandbox=""');
  });

  it("the Issue tab hands the dialog the organiser's saved templates", () => {
    expect(read("src/app/(dashboard)/events/[eventId]/certificates/page.tsx")).toContain("savedTemplates={savedCoverTemplates(emailTemplateRows)}");
  });
});

describe("the placeholders a certificate email fills", () => {
  it("are exactly the resolver's own, so the dialog's \"will be left blank\" warning cannot drift from the send", async () => {
    const { coverEmailFilledTokens } = await import("@/lib/certificates/email-tokens");
    const resolver = readFileSync(path.resolve(__dirname, "../..", "src/lib/certificates/email-tokens-resolver.ts"), "utf8");
    const block = resolver.slice(resolver.indexOf("const baseTokens: Record<string, string> = {"), resolver.indexOf("// abstractTitle"));
    const keys = [...block.matchAll(/^\s{4}(\w+):/gm)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(10);
    expect([...coverEmailFilledTokens()].sort()).toEqual([...keys, "abstractTitle"].sort());
  });

  it("do not include a speaker email's own placeholders, which the dialog then names as blank", async () => {
    const { coverEmailFilledTokens } = await import("@/lib/certificates/email-tokens");
    const { unknownTemplateTokens } = await import("@/lib/template-tokens");
    const blank = unknownTemplateTokens(coverEmailFilledTokens(), "Thank you {{speakerName}}", "<p>Dear {{recipientName}}, {{organizerSignature}} {{eventDate}}</p>");
    expect(blank.sort()).toEqual(["organizerSignature", "speakerName"]);
    // GCC Hub's "Thank you Email to Faculty" uses only placeholders that are filled.
    expect(unknownTemplateTokens(coverEmailFilledTokens(), "{{eventName}} {{certificateType}}", "{{recipientName}} {{abstractTitle}} {{certificateSerial}} {{eventDateRange}} {{organizationName}}")).toEqual([]);
  });
});
