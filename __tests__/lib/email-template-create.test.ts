/**
 * createCustomEmailTemplate: ONE create for the dashboard's "New template"
 * POST and the agent's create_email_template tool (September 22, 2026). The
 * REST route used to carry the create inline and answered a race between two
 * creates with a raw P2002 500; the agent could not create a template at all.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";

const { mockDb } = vi.hoisted(() => ({
  mockDb: {
    emailTemplate: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    scheduledEmail: { findMany: vi.fn(), update: vi.fn() },
  },
}));
// The transaction runs its callback on the same mock, so a test sees every write it makes.
vi.mock("@/lib/db", () => ({ db: mockDb, tenantTransaction: (fn: (tx: typeof mockDb) => unknown) => fn(mockDb) }));
vi.mock("@/lib/logger", () => ({ apiLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }));

import {
  EMAIL_TEMPLATE_SLUG_RE,
  EMAIL_TEMPLATE_SLUG_MAX,
  copyName,
  copySlug,
  createCustomEmailTemplate,
  duplicateEmailTemplate,
  renameCustomEmailTemplate,
  slugifyTemplateName,
} from "@/lib/email-template-create";
import { slugifyTemplateName as pageSlugRule } from "@/lib/email-template-slugs";

beforeEach(() => {
  vi.clearAllMocks();
  mockDb.emailTemplate.findUnique.mockResolvedValue(null);
  mockDb.emailTemplate.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "tpl-new",
    isActive: true,
    createdAt: new Date("2026-09-22T00:00:00Z"),
    updatedAt: new Date("2026-09-22T00:00:00Z"),
    ...data,
  }));
});

describe("slugifyTemplateName", () => {
  it("is the templates page's rule: lowercase, runs of non-alphanumerics to one hyphen, trimmed", () => {
    expect(slugifyTemplateName("  Faculty Welcome!  ")).toBe("faculty-welcome");
    expect(slugifyTemplateName("Joining instructions (Day 2)")).toBe("joining-instructions-day-2");
    expect(slugifyTemplateName("***")).toBe("");
  });

  it("always yields something the slug rule accepts, or nothing", () => {
    for (const name of ["Faculty Welcome", "A/B test", "Ünïcode name", "x".repeat(300)]) {
      const slug = slugifyTemplateName(name);
      expect(slug === "" || EMAIL_TEMPLATE_SLUG_RE.test(slug), name).toBe(true);
      expect(slug.length).toBeLessThanOrEqual(100);
    }
  });
});

describe("createCustomEmailTemplate", () => {
  const base = { eventId: "evt-1", organizationId: "org-1", name: "Faculty Welcome", subject: "Welcome, {{firstName}}", htmlContent: "<p>Dear {{speakerName}},</p>" };

  it("refuses a slug outside the rule before touching the database", async () => {
    for (const slug of ["", "Faculty Welcome", "faculty_welcome", "a".repeat(101)]) {
      const res = await createCustomEmailTemplate({ ...base, slug });
      expect(res, slug).toMatchObject({ ok: false, code: "INVALID_SLUG" });
    }
    expect(mockDb.emailTemplate.findUnique).not.toHaveBeenCalled();
    expect(mockDb.emailTemplate.create).not.toHaveBeenCalled();
  });

  it("refuses a built-in template's slug, current or withdrawn, before touching the database", async () => {
    // A row under a withdrawn slug is hidden from every list and cannot be
    // deleted: the template would vanish the moment it was created.
    for (const slug of ["reviewer-assignment", "reviewer-pool-invitation", "reviewer-invitation", "speaker-invitation"]) {
      const res = await createCustomEmailTemplate({ ...base, slug });
      expect(res, slug).toMatchObject({ ok: false, code: "SLUG_RESERVED" });
    }
    expect(mockDb.emailTemplate.findUnique).not.toHaveBeenCalled();
    expect(mockDb.emailTemplate.create).not.toHaveBeenCalled();
  });

  it("answers a taken slug without writing", async () => {
    mockDb.emailTemplate.findUnique.mockResolvedValue({ id: "tpl-old" });
    const res = await createCustomEmailTemplate({ ...base, slug: "faculty-welcome" });
    expect(res).toMatchObject({ ok: false, code: "SLUG_TAKEN" });
    expect(mockDb.emailTemplate.create).not.toHaveBeenCalled();
  });

  it("answers the P2002 race as taken rather than throwing", async () => {
    mockDb.emailTemplate.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "test" }),
    );
    const res = await createCustomEmailTemplate({ ...base, slug: "faculty-welcome" });
    expect(res).toMatchObject({ ok: false, code: "SLUG_TAKEN" });
  });

  it("rethrows any other database error (never a silent partial success)", async () => {
    mockDb.emailTemplate.create.mockRejectedValue(new Error("connection closed"));
    await expect(createCustomEmailTemplate({ ...base, slug: "faculty-welcome" })).rejects.toThrow("connection closed");
  });

  it("creates the row with editor-mangled tokens collapsed and null textContent kept as null", async () => {
    const res = await createCustomEmailTemplate({
      ...base,
      slug: "faculty-welcome",
      htmlContent: "<p>Dear {{<span>speakerName</span>}},</p>{{ agreementBlock }}",
      textContent: null,
    });
    expect(res.ok).toBe(true);
    expect(mockDb.emailTemplate.create).toHaveBeenCalledWith({
      data: {
        eventId: "evt-1",
        organizationId: "org-1",
        slug: "faculty-welcome",
        name: "Faculty Welcome",
        subject: "Welcome, {{firstName}}",
        htmlContent: "<p>Dear {{speakerName}},</p>{{agreementBlock}}",
        textContent: null,
      },
    });
    if (res.ok) expect(res.unknownTokens).toEqual([]);
  });

  it("reports tokens no sender fills on a custom template and still creates (the dashboard's warn-only behaviour)", async () => {
    const res = await createCustomEmailTemplate({
      ...base,
      slug: "faculty-welcome",
      htmlContent: "<p>{{speakerName}} {{certificateList}} {{presentationDetails}} {{agreementBlock}}</p>",
    });
    expect(res.ok).toBe(true);
    expect(mockDb.emailTemplate.create).toHaveBeenCalledTimes(1);
    if (res.ok) expect(res.unknownTokens).toEqual(["certificateList"]);
  });

  it("with refuseUnknownTokens, an invented token is refused before any write, with the allowed list", async () => {
    const res = await createCustomEmailTemplate({
      ...base,
      slug: "faculty-welcome",
      htmlContent: "<p>{{speakerName}}, you are entitled to {{accommodationNights}} nights.</p>",
      refuseUnknownTokens: true,
    });
    expect(res).toMatchObject({ ok: false, code: "UNKNOWN_TOKENS", unknownTokens: ["accommodationNights"] });
    if (!res.ok && res.code === "UNKNOWN_TOKENS") {
      expect(res.allowedTokens).toContain("speakerName");
      expect(res.allowedTokens).toContain("presentationDetails");
    }
    expect(mockDb.emailTemplate.findUnique).not.toHaveBeenCalled();
    expect(mockDb.emailTemplate.create).not.toHaveBeenCalled();
  });
});

describe("duplicateEmailTemplate", () => {
  const src = { id: "tpl-src", slug: "faculty-welcome", name: "Faculty Welcome", subject: "Welcome to {{eventName}}", htmlContent: "<p>Dear {{speakerName}}</p>{{agreementBlock}}", textContent: "Dear {{speakerName}}" };
  const taken = (...slugs: string[]) =>
    mockDb.emailTemplate.findUnique.mockImplementation(async ({ where }: { where: { eventId_slug: { slug: string } } }) =>
      where.eventId_slug.slug === src.slug ? src : slugs.includes(where.eventId_slug.slug) ? { id: "x" } : null);

  it("copies subject and both bodies into a custom template that starts disabled, named and slugged as the first copy", async () => {
    mockDb.emailTemplate.findFirst.mockResolvedValueOnce(src);
    const r = await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceId: "tpl-src" });
    expect(r).toMatchObject({ ok: true, source: { id: "tpl-src", slug: "faculty-welcome" } });
    expect(mockDb.emailTemplate.findFirst.mock.calls[0][0].where).toEqual({ id: "tpl-src", eventId: "ev1" });
    expect(mockDb.emailTemplate.create.mock.calls[0][0].data).toEqual({
      eventId: "ev1", organizationId: "org-1", slug: "faculty-welcome-copy", name: "Faculty Welcome (copy)",
      subject: src.subject, htmlContent: src.htmlContent, textContent: src.textContent, isActive: false,
    });
  });

  it("numbers the next copy when the first name is taken", async () => {
    taken("faculty-welcome-copy", "faculty-welcome-copy-2");
    const r = await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceSlug: "faculty-welcome" });
    expect(r.ok && r.template).toMatchObject({ slug: "faculty-welcome-copy-3", name: "Faculty Welcome (copy 3)" });
  });

  it("moves to the next number when a concurrent copy wins the race on the unique index", async () => {
    taken();
    mockDb.emailTemplate.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "6" }));
    const r = await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceSlug: "faculty-welcome" });
    expect(r.ok && r.template.slug).toBe("faculty-welcome-copy-2");
  });

  it("copies a built-in from its default text when the event has no row for it yet, into a custom slug", async () => {
    const r = await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceSlug: "speaker-invitation" });
    expect(r).toMatchObject({ ok: true, source: { id: null, slug: "speaker-invitation" } });
    const data = mockDb.emailTemplate.create.mock.calls[0][0].data;
    expect(data.slug).toBe("speaker-invitation-copy");
    expect(data.isActive).toBe(false);
    expect(data.htmlContent).toContain("{{");
  });

  it("keeps the source's speaker tokens: a custom template sent to speakers fills them", async () => {
    taken();
    const r = await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceSlug: "faculty-welcome" });
    expect(r.ok && r.unknownTokens).toEqual([]);
  });

  it("uses a typed name as is, with its own slug, and numbers it only when taken", async () => {
    mockDb.emailTemplate.findFirst.mockResolvedValue(src);
    const first = await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceId: "tpl-src", name: "  Chair welcome " });
    expect(first.ok && first.template).toMatchObject({ slug: "chair-welcome", name: "Chair welcome" });
    mockDb.emailTemplate.findUnique.mockImplementation(async ({ where }: { where: { eventId_slug: { slug: string } } }) => (where.eventId_slug.slug === "chair-welcome" ? { id: "x" } : null));
    const second = await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceId: "tpl-src", name: "Chair welcome" });
    expect(second.ok && second.template).toMatchObject({ slug: "chair-welcome-copy-2", name: "Chair welcome (copy 2)" });
  });

  it("refuses an unknown source, a name with no letters, and gives up after fifty taken numbers", async () => {
    mockDb.emailTemplate.findFirst.mockResolvedValueOnce(null);
    expect(await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceId: "nope" })).toMatchObject({ ok: false, code: "SOURCE_NOT_FOUND" });
    expect(await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceSlug: "no-such-template" })).toMatchObject({ ok: false, code: "SOURCE_NOT_FOUND" });
    taken();
    expect(await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceSlug: "faculty-welcome", name: "***" })).toMatchObject({ ok: false, code: "INVALID_NAME" });
    mockDb.emailTemplate.findUnique.mockImplementation(async ({ where }: { where: { eventId_slug: { slug: string } } }) => (where.eventId_slug.slug === src.slug ? src : { id: "x" }));
    expect(await duplicateEmailTemplate({ eventId: "ev1", organizationId: "org-1", sourceSlug: "faculty-welcome" })).toMatchObject({ ok: false, code: "NO_FREE_SLUG" });
    expect(mockDb.emailTemplate.create).not.toHaveBeenCalled();
  });
});

describe("copySlug and copyName", () => {
  it("number from the second copy and stay inside the limits without a dangling hyphen", () => {
    expect(copySlug("abc", 1)).toBe("abc-copy");
    expect(copySlug("abc", 7)).toBe("abc-copy-7");
    const long = `${"a".repeat(91)}-bbbbbbbb`; // the cut at 92 lands on the hyphen
    const s = copySlug(long, 12);
    expect(s.length).toBeLessThanOrEqual(EMAIL_TEMPLATE_SLUG_MAX);
    expect(s).toMatch(EMAIL_TEMPLATE_SLUG_RE);
    expect(s).not.toContain("--");
    expect(copyName("Welcome", 1)).toBe("Welcome (copy)");
    expect(copyName("x".repeat(250), 3).length).toBe(200);
  });
});

// Dec 1, 2026. Owner: "give an option to edit the name of the custom email
// template and auto generate slug based on name"; asked how a rename should
// treat the slug: "Slug follows the name, safely". The slug is the key a
// scheduled send finds its template by, so the rename moves both together.
describe("renameCustomEmailTemplate", () => {
  const row = {
    id: "tpl-1", eventId: "ev1", slug: "faculty-welcome", name: "Faculty welcome", subject: "Hi", htmlContent: "<p>x</p>",
    textContent: null, isActive: true, createdAt: new Date("2026-11-01T00:00:00Z"), updatedAt: new Date("2026-11-01T00:00:00Z"),
  };
  const rename = (name: string) => renameCustomEmailTemplate({ eventId: "ev1", templateId: "tpl-1", name });

  beforeEach(() => {
    mockDb.emailTemplate.findFirst.mockResolvedValue(row);
    mockDb.emailTemplate.updateMany.mockResolvedValue({ count: 1 });
    mockDb.emailTemplate.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...row, ...data }));
    mockDb.scheduledEmail.findMany.mockResolvedValue([]);
    mockDb.scheduledEmail.update.mockResolvedValue({});
  });

  it("the page and the server turn a name into a slug by one rule", () => {
    expect(pageSlugRule).toBe(slugifyTemplateName);
  });

  it("moves the name and the slug in one guarded write", async () => {
    const result = await rename("  Speaker Briefing (Day 1)  ");
    expect(result).toMatchObject({
      ok: true, slugChanged: true, previous: { name: "Faculty welcome", slug: "faculty-welcome" },
      template: { id: "tpl-1", name: "Speaker Briefing (Day 1)", slug: "speaker-briefing-day-1" },
    });
    // Guarded on the slug that was read, and on the event.
    expect(mockDb.emailTemplate.updateMany).toHaveBeenCalledWith({
      where: { id: "tpl-1", eventId: "ev1", slug: "faculty-welcome" },
      data: { name: "Speaker Briefing (Day 1)", slug: "speaker-briefing-day-1" },
    });
    expect(mockDb.emailTemplate.findFirst).toHaveBeenCalledWith({ where: { id: "tpl-1", eventId: "ev1" } });
  });

  it("moves every scheduled send of the event that names the old slug, keeping the rest of its settings", async () => {
    mockDb.scheduledEmail.findMany.mockResolvedValue([
      { id: "s1", status: "PENDING", filters: { templateSlug: "faculty-welcome", bcc: ["a@x.test"], status: "CONFIRMED" } },
      { id: "s2", status: "FAILED", filters: { templateSlug: "faculty-welcome" } },
      { id: "s3", status: "SENT", filters: { templateSlug: "faculty-welcome" } },
    ]);
    const result = await rename("Speaker briefing");
    expect(mockDb.scheduledEmail.findMany).toHaveBeenCalledWith({
      where: { eventId: "ev1", filters: { path: ["templateSlug"], equals: "faculty-welcome" } },
      select: { id: true, filters: true, status: true },
    });
    expect(mockDb.scheduledEmail.update).toHaveBeenCalledTimes(3);
    expect(mockDb.scheduledEmail.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { filters: { templateSlug: "speaker-briefing", bcc: ["a@x.test"], status: "CONFIRMED" } },
    });
    expect(result).toMatchObject({ ok: true, scheduledMoved: 3, scheduledWaiting: 1 });
  });

  it("a name that gives the same slug changes the label only, and the same name writes nothing", async () => {
    const label = await rename("Faculty Welcome!");
    expect(label).toMatchObject({ ok: true, slugChanged: false, scheduledMoved: 0, template: { name: "Faculty Welcome!", slug: "faculty-welcome" } });
    expect(mockDb.emailTemplate.update).toHaveBeenCalledWith({ where: { id: "tpl-1" }, data: { name: "Faculty Welcome!" } });
    expect(mockDb.emailTemplate.updateMany).not.toHaveBeenCalled();
    expect(mockDb.scheduledEmail.findMany).not.toHaveBeenCalled();

    mockDb.emailTemplate.update.mockClear();
    expect(await rename("Faculty welcome")).toMatchObject({ ok: true, slugChanged: false });
    expect(mockDb.emailTemplate.update).not.toHaveBeenCalled();
  });

  it("refuses a template that is not on the event, a built-in one, an empty name and a name with no letters", async () => {
    mockDb.emailTemplate.findFirst.mockResolvedValueOnce(null);
    expect(await rename("Anything")).toMatchObject({ ok: false, code: "NOT_FOUND" });
    mockDb.emailTemplate.findFirst.mockResolvedValueOnce({ ...row, slug: "speaker-invitation" });
    expect(await rename("My invitation")).toMatchObject({ ok: false, code: "SYSTEM_TEMPLATE" });
    expect(await rename("   ")).toMatchObject({ ok: false, code: "INVALID_NAME" });
    expect(await rename("***")).toMatchObject({ ok: false, code: "INVALID_NAME" });
    expect(await rename("x".repeat(201))).toMatchObject({ ok: false, code: "INVALID_NAME" });
    expect(mockDb.emailTemplate.updateMany).not.toHaveBeenCalled();
    expect(mockDb.emailTemplate.update).not.toHaveBeenCalled();
  });

  it("refuses a name whose slug is a built-in template's: the template would turn into one and vanish from the custom list", async () => {
    expect(await rename("Registration Confirmation")).toMatchObject({ ok: false, code: "SLUG_RESERVED" });
    expect(mockDb.emailTemplate.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a name another template on the event already has, at the check and at the unique index", async () => {
    mockDb.emailTemplate.findUnique.mockResolvedValueOnce({ id: "tpl-other" });
    expect(await rename("Speaker briefing")).toMatchObject({ ok: false, code: "SLUG_TAKEN" });
    expect(mockDb.emailTemplate.findUnique).toHaveBeenCalledWith({ where: { eventId_slug: { eventId: "ev1", slug: "speaker-briefing" } }, select: { id: true } });
    expect(mockDb.emailTemplate.updateMany).not.toHaveBeenCalled();

    mockDb.emailTemplate.updateMany.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "x" }),
    );
    expect(await rename("Speaker briefing")).toMatchObject({ ok: false, code: "SLUG_TAKEN" });
  });

  it("a rename that lost a race changes nothing: no scheduled send is moved", async () => {
    mockDb.emailTemplate.updateMany.mockResolvedValue({ count: 0 });
    mockDb.scheduledEmail.findMany.mockResolvedValue([{ id: "s1", status: "PENDING", filters: { templateSlug: "faculty-welcome" } }]);
    expect(await rename("Speaker briefing")).toMatchObject({ ok: false, code: "CHANGED_MEANWHILE" });
    expect(mockDb.scheduledEmail.findMany).not.toHaveBeenCalled();
    expect(mockDb.scheduledEmail.update).not.toHaveBeenCalled();
  });
});
