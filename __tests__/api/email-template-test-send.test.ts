/**
 * "Send test email" files under the staff member who sent it.
 *
 * The test send goes to the CLICKER's own inbox (the user row is looked up by
 * `session.user.id`), so it has a real entity. It previously passed no
 * logContext at all, which meant two things: the EmailLog row orphaned as
 * entityType OTHER with no id, and `sendEmail` logged
 * "sendEmail called without logContext" on every click — a warning whose whole
 * job is to mean "a developer FORGOT", firing on a caller that hadn't.
 *
 * `noEntityContext: true` would also have silenced the warning, and is the
 * wrong tool here: it asserts the mail belongs to nobody, which is untrue of a
 * self-directed send, and it would drop the record that answers "did I
 * actually send myself that test, and when?". USER + the sender's id is the
 * shape eight existing self-directed senders already use (password reset, org
 * invite, reviewer invite, email verification, CRM reminders).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockAuth, mockDb, mockApiLogger, mockSendEmail, mockCertPreview, mockIsCustom, mockRename } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockDb: {
    event: { findFirst: vi.fn() },
    emailTemplate: { findFirst: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
  mockIsCustom: vi.fn(() => false),
  mockRename: vi.fn(),
  mockApiLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
  mockSendEmail: vi.fn(),
  mockCertPreview: vi.fn(),
}));

vi.mock("next/server", () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
      headers: { set: vi.fn() },
    }),
  },
}));
vi.mock("@/lib/logger", () => ({ apiLogger: mockApiLogger }));
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/db", () => ({ db: mockDb }));
vi.mock("@/lib/require-org", () => ({
  requireOrgId: (s: { user?: { organizationId?: string | null } } | null) =>
    s?.user?.organizationId
      ? { organizationId: s.user.organizationId }
      : { error: { status: 403, json: async () => ({ error: "No org" }) } },
}));
vi.mock("@/lib/event-access", () => ({
  buildEventAccessWhere: (_u: unknown, eventId: string) => ({ id: eventId, organizationId: "orgA" }),
}));
vi.mock("@/lib/auth-guards", () => ({
  WEBINAR_STAFF_ALLOW: ["WEBINARS"],
  denyReviewer: () => null,
}));
vi.mock("@/lib/email-preview-data", () => ({
  buildRealPreviewOverrides: vi.fn(async () => ({})),
}));
vi.mock("@/lib/email-template-slugs", () => ({ isCustomTemplateSlug: mockIsCustom }));
// The rename itself is tested in email-template-create.test.ts; here, when the route asks for one.
vi.mock("@/lib/email-template-create", () => ({ renameCustomEmailTemplate: mockRename }));
vi.mock("@/lib/certificates/bundle", () => ({
  buildCertCoverTemplatePreview: (args: unknown) => mockCertPreview(args),
}));
vi.mock("@/lib/email", () => ({
  sendEmail: mockSendEmail,
  renderTemplate: vi.fn(() => "<p>body</p>"),
  renderTemplatePlain: vi.fn(() => "Your registration for Test Event"),
  getDefaultTemplate: vi.fn(() => ({ subject: "", htmlContent: "", textContent: "", name: "" })),
  TEMPLATE_VARIABLES: {},
  wrapWithBranding: vi.fn(() => "<html>wrapped</html>"),
  inlineCss: vi.fn((h: string) => h),
  brandingFrom: vi.fn(() => ({ email: "events@example.com", name: "Events" })),
  buildEventPreviewVariables: vi.fn(() => ({})),
}));

import { POST, PUT } from "@/app/api/events/[eventId]/email-templates/[templateId]/route";

const params = Promise.resolve({ eventId: "ev-1", templateId: "tpl-1" });
const session = { user: { id: "user-9", role: "ADMIN", organizationId: "orgA" } };

function testSendRequest() {
  return new Request("http://t", {
    method: "POST",
    body: JSON.stringify({ action: "test" }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue(session);
  mockDb.emailTemplate.findFirst.mockResolvedValue({
    id: "tpl-1",
    slug: "registration-confirmation",
    subject: "Your registration for {{eventName}}",
    htmlContent: "<p>hi</p>",
  });
  mockDb.event.findFirst.mockResolvedValue({ id: "ev-1", name: "Test Event", emailCcAddresses: [] });
  // Both queries on db.user run through findUnique: the preview signature
  // lookup first, then the recipient lookup inside the test branch.
  mockDb.user.findUnique
    .mockResolvedValueOnce({ emailSignature: null })
    .mockResolvedValueOnce({ email: "staff@org.com", firstName: "Dinalyn" });
  mockSendEmail.mockResolvedValue({ success: true });
  mockCertPreview.mockResolvedValue(null);
  mockIsCustom.mockReturnValue(false);
  mockDb.auditLog.create.mockResolvedValue({});
});

describe("email template test send — EmailLog attribution", () => {
  it("attributes the row to the staff member who sent it", async () => {
    const res = await POST(testSendRequest(), { params });
    expect(res.status).toBe(200);

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const { logContext } = mockSendEmail.mock.calls[0][0];
    expect(logContext).toEqual({
      organizationId: "orgA",
      eventId: "ev-1",
      entityType: "USER",
      entityId: "user-9",
      templateSlug: "registration-confirmation",
      triggeredByUserId: "user-9",
    });
  });

  it("files under the SENDER, who is also the only recipient", async () => {
    // The recipient is resolved by `session.user.id`, so entityId and the
    // addressee are the same person by construction. Pinned because filing a
    // test under someone else's history would be worse than not filing it.
    await POST(testSendRequest(), { params });
    const call = mockSendEmail.mock.calls[0][0];
    expect(call.to).toEqual([{ email: "staff@org.com", name: "Dinalyn" }]);
    expect(call.logContext.entityId).toBe(session.user.id);
    expect(call.logContext.triggeredByUserId).toBe(session.user.id);
  });

  it("records WHICH template was tested, not a hardcoded slug", async () => {
    mockDb.emailTemplate.findFirst.mockResolvedValue({
      id: "tpl-2",
      slug: "speaker-invitation",
      subject: "s",
      htmlContent: "h",
    });
    await POST(testSendRequest(), { params });
    expect(mockSendEmail.mock.calls[0][0].logContext.templateSlug).toBe("speaker-invitation");
  });

  it("does NOT reach for noEntityContext", async () => {
    // The opt-out means "this mail genuinely belongs to nobody" (health
    // digest, admin alerts). Using it here would silence the warning while
    // leaving the row orphaned, which is the outcome this change exists to
    // avoid — so a future edit that swaps one for the other fails here.
    await POST(testSendRequest(), { params });
    expect(mockSendEmail.mock.calls[0][0].noEntityContext).toBeUndefined();
  });

  it("keeps the [TEST] subject prefix so a test is never mistaken for a real send", async () => {
    await POST(testSendRequest(), { params });
    expect(mockSendEmail.mock.calls[0][0].subject).toBe("[TEST] Your registration for Test Event");
  });

  it("preview mode sends nothing at all", async () => {
    const res = await POST(
      new Request("http://t", { method: "POST", body: JSON.stringify({ action: "preview" }) }),
      { params },
    );
    expect(res.status).toBe(200);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe("certificate cover templates render the way a certificate email does", () => {
  const CERT_TEMPLATE = {
    id: "tpl-3",
    slug: "certificate-attendance-delivery",
    subject: "Your {{certificateType}} — {{eventName}}",
    htmlContent: "<p>Dear {{title}} {{lastName}},</p>",
  };
  const CERT_RENDER = { subject: "Your Certificate of Attendance — Test Event", htmlContent: "<p>Dear Dr. Attendee,</p>" };

  it("previews through the certificate renderer, with the template's own subject and body", async () => {
    mockDb.emailTemplate.findFirst.mockResolvedValue(CERT_TEMPLATE);
    mockCertPreview.mockResolvedValue(CERT_RENDER);
    const res = await POST(new Request("http://t", { method: "POST", body: JSON.stringify({ action: "preview" }) }), {
      params,
    });
    expect(mockCertPreview).toHaveBeenCalledWith({
      eventId: "ev-1",
      slug: "certificate-attendance-delivery",
      subject: CERT_TEMPLATE.subject,
      htmlContent: CERT_TEMPLATE.htmlContent,
    });
    expect(await res.json()).toEqual(CERT_RENDER);
  });

  it("test-sends the certificate rendering too", async () => {
    mockDb.emailTemplate.findFirst.mockResolvedValue(CERT_TEMPLATE);
    mockCertPreview.mockResolvedValue(CERT_RENDER);
    await POST(testSendRequest(), { params });
    expect(mockSendEmail.mock.calls[0][0]).toMatchObject({
      subject: `[TEST] ${CERT_RENDER.subject}`,
      htmlContent: CERT_RENDER.htmlContent,
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Body validation on the SAME route's PUT (edit) and POST (preview/test)
// (Sep 21, 2026 security review, finding #5). This file already carries every
// mock the route's import graph needs, which is why these live here and not
// in email-template-validation.test.ts (create only).
// ─────────────────────────────────────────────────────────────────────────────
const putRequest = (body: unknown) =>
  new Request("http://t", {
    method: "PUT",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });

const postRequest = (body: unknown) =>
  new Request("http://t", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });

describe("PUT [templateId] — body validation", () => {
  beforeEach(() => {
    mockDb.emailTemplate.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "tpl-1",
      slug: "registration-confirmation",
      subject: "Your registration for {{eventName}}",
      htmlContent: "<p>hi</p>",
      textContent: null,
      isActive: true,
      ...data,
    }));
  });

  it("refuses a non-boolean isActive instead of publishing on a truthy string", async () => {
    // `isActive: "no"` is truthy; the old destructure would have set it and
    // Prisma would have thrown a raw validation error as a 500.
    const res = await PUT(putRequest({ isActive: "no" }), { params });
    expect(res.status).toBe(400);
    expect(mockDb.emailTemplate.update).not.toHaveBeenCalled();
    expect(mockApiLogger.warn).toHaveBeenCalled();
  });

  it("refuses a wrong-typed subject", async () => {
    const res = await PUT(putRequest({ subject: 123 }), { params });
    expect(res.status).toBe(400);
    expect(mockDb.emailTemplate.update).not.toHaveBeenCalled();
  });

  it("still clears textContent with null (a legitimate write to a nullable column)", async () => {
    const res = await PUT(putRequest({ textContent: null }), { params });
    expect(res.status).toBe(200);
    const { data } = mockDb.emailTemplate.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(data).toHaveProperty("textContent", null);
  });

  it("still deactivates with a real boolean", async () => {
    const res = await PUT(putRequest({ isActive: false }), { params });
    expect(res.status).toBe(200);
    const { data } = mockDb.emailTemplate.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(data).toHaveProperty("isActive", false);
  });

  it("never lets a PUT move the slug, even when one is sent", async () => {
    // The slug is the key every sender routes on. It was already excluded
    // from the destructure; this pins that the schema does not readmit it.
    const res = await PUT(putRequest({ slug: "somewhere-else", subject: "ok" }), { params });
    expect(res.status).toBe(200);
    const { data } = mockDb.emailTemplate.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(data).not.toHaveProperty("slug");
    expect(data).toHaveProperty("subject", "ok");
  });

  it("malformed JSON is a 400, not a 500", async () => {
    const res = await PUT(putRequest("{broken"), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("INVALID_JSON");
    expect(mockDb.emailTemplate.update).not.toHaveBeenCalled();
  });
});

// Dec 1, 2026 (owner: "edit the name of the custom email template and auto
// generate slug based on name"): a CHANGED name on a CUSTOM template is a
// rename, and the slug is written only by renameCustomEmailTemplate.
describe("PUT [templateId]: a changed name on a custom template is a rename", () => {
  const custom = { id: "tpl-1", slug: "faculty-welcome", name: "Faculty welcome", subject: "Hi", htmlContent: "<p>hi</p>", textContent: null, isActive: true };

  beforeEach(() => {
    mockIsCustom.mockReturnValue(true);
    mockDb.emailTemplate.findFirst.mockResolvedValue(custom);
    mockDb.emailTemplate.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...custom, slug: "speaker-briefing", name: "Speaker briefing", ...data }));
    mockRename.mockResolvedValue({
      ok: true,
      template: { ...custom, slug: "speaker-briefing", name: "Speaker briefing" },
      previous: { name: "Faculty welcome", slug: "faculty-welcome" },
      slugChanged: true,
      scheduledMoved: 2,
      scheduledWaiting: 1,
    });
  });

  it("asks the one rename function, writes the name nowhere else, and audits both names and slugs", async () => {
    const res = await PUT(putRequest({ name: "Speaker briefing" }), { params });
    expect(res.status).toBe(200);
    expect(mockRename).toHaveBeenCalledWith({ eventId: "ev-1", templateId: "tpl-1", name: "Speaker briefing" });
    const { data } = mockDb.emailTemplate.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(data).not.toHaveProperty("name");
    expect(data).not.toHaveProperty("slug");
    const audit = mockDb.auditLog.create.mock.calls[0][0] as { data: { action: string; entityType: string; changes: Record<string, unknown> } };
    expect(audit.data).toMatchObject({ action: "UPDATE", entityType: "EmailTemplate" });
    expect(audit.data.changes).toMatchObject({
      renamed: { from: { name: "Faculty welcome", slug: "faculty-welcome" }, to: { name: "Speaker briefing", slug: "speaker-briefing" } },
      scheduledMoved: 2,
    });
  });

  it("the same name sent back with a save is not a rename (the slug of a copy never matched its name)", async () => {
    const res = await PUT(putRequest({ name: "Faculty welcome", subject: "New subject" }), { params });
    expect(res.status).toBe(200);
    expect(mockRename).not.toHaveBeenCalled();
    expect(mockDb.auditLog.create).not.toHaveBeenCalled();
    // A custom template's name is written only by the rename: nothing to write here, spaces included.
    const { data } = mockDb.emailTemplate.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(data).toEqual({ subject: "New subject" });
    await PUT(putRequest({ name: "Faculty welcome  " }), { params });
    expect(mockRename).not.toHaveBeenCalled();
    expect((mockDb.emailTemplate.update.mock.calls[1][0] as { data: Record<string, unknown> }).data).toEqual({});
  });

  it("a built-in template's name is never a rename", async () => {
    mockIsCustom.mockReturnValue(false);
    const res = await PUT(putRequest({ name: "Something else" }), { params });
    expect(res.status).toBe(200);
    expect(mockRename).not.toHaveBeenCalled();
    // As before: its stored name is written (the list shows the built-in's own name whatever is stored).
    expect((mockDb.emailTemplate.update.mock.calls[0][0] as { data: Record<string, unknown> }).data).toEqual({ name: "Something else" });
  });

  it.each([
    ["SLUG_TAKEN", 409],
    ["SLUG_RESERVED", 409],
    ["CHANGED_MEANWHILE", 409],
    ["INVALID_NAME", 400],
    ["NOT_FOUND", 404],
  ] as const)("a refused rename (%s) is answered %i, logged, and nothing else is saved", async (code, status) => {
    mockRename.mockResolvedValue({ ok: false, code, message: "No." });
    const res = await PUT(putRequest({ name: "Speaker briefing", subject: "Also this" }), { params });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: "No.", code });
    expect(mockDb.emailTemplate.update).not.toHaveBeenCalled();
    expect(mockApiLogger.warn).toHaveBeenCalledWith(expect.objectContaining({ msg: "email-template:rename-refused", code }));
  });
});

describe("POST [templateId] — action validation", () => {
  it("refuses a typo'd action instead of silently previewing when a send was meant", async () => {
    const res = await POST(postRequest({ action: "sned" }), { params });
    expect(res.status).toBe(400);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("an absent action still defaults to preview (the historical fall-through)", async () => {
    const res = await POST(postRequest({}), { params });
    expect(res.status).toBe(200);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("malformed JSON is a 400, not a 500", async () => {
    const res = await POST(postRequest("{broken"), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("INVALID_JSON");
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});
