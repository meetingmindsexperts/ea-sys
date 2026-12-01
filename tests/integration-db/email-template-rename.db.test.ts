/**
 * Renaming a custom email template moves its scheduled sends (review of
 * 66a9fc2ed, Dec 1, 2026), on a REAL Postgres.
 *
 * The slug is the key a scheduled send finds its template by, kept inside the
 * send's `filters` JSON. The rename finds those rows with a JSON path filter
 * and rewrites one key; a mocked Prisma returns whatever it is told, so only
 * the database can show that the filter matches the right rows (and never a
 * row with no filters, or one naming another template) and that the other
 * keys of the JSON survive.
 *
 * Run: INTEGRATION_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:55432/crm_test npm run test:integration-db
 */
import { describe, it, expect, beforeEach } from "vitest";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { renameCustomEmailTemplate } from "@/lib/email-template-create";
import { resetCrm } from "./helper";

let orgId: string;
let userId: string;
let eventId: string;
let counter = 0;

async function template(name: string, slug: string): Promise<string> {
  const row = await db.emailTemplate.create({
    data: { eventId, organizationId: orgId, slug, name, subject: "Hi {{firstName}}", htmlContent: "<p>x</p>" },
    select: { id: true },
  });
  return row.id;
}

async function scheduled(status: "PENDING" | "FAILED" | "SENT", filters: Prisma.InputJsonValue | undefined, forEvent = eventId): Promise<string> {
  const row = await db.scheduledEmail.create({
    data: {
      eventId: forEvent, organizationId: orgId, createdById: userId, recipientType: "speakers", emailType: "template",
      scheduledFor: new Date("2099-01-01T00:00:00Z"), status, ...(filters !== undefined && { filters }),
    },
    select: { id: true },
  });
  return row.id;
}

const filtersOf = async (id: string) => (await db.scheduledEmail.findUniqueOrThrow({ where: { id }, select: { filters: true } })).filters;
const templateOf = (id: string) => db.emailTemplate.findUniqueOrThrow({ where: { id }, select: { name: true, slug: true } });

async function event(slug: string): Promise<string> {
  const row = await db.event.create({
    data: { organizationId: orgId, name: "Rename Test", slug, startDate: new Date("2027-01-15"), endDate: new Date("2027-01-17") },
    select: { id: true },
  });
  return row.id;
}

beforeEach(async () => {
  const seeded = await resetCrm();
  orgId = seeded.orgId;
  userId = seeded.userId;
  counter += 1;
  eventId = await event(`rename-test-${counter}`);
});

describe("renaming a custom template", () => {
  it("moves the name, the slug and every scheduled send of the event that names the old slug, and nothing else", async () => {
    const id = await template("Faculty welcome", "faculty-welcome");
    await template("Another note", "another-note");
    const waiting = await scheduled("PENDING", { templateSlug: "faculty-welcome", bcc: ["observer@test.local"], status: "CONFIRMED" });
    const failed = await scheduled("FAILED", { templateSlug: "faculty-welcome" });
    const sent = await scheduled("SENT", { templateSlug: "faculty-welcome" });
    const otherTemplate = await scheduled("PENDING", { templateSlug: "another-note" });
    const noFilters = await scheduled("PENDING", undefined);
    const otherKeys = await scheduled("PENDING", { status: "CONFIRMED" });
    // The same slug on another event is another template.
    const otherEvent = await event(`rename-test-other-${counter}`);
    const elsewhere = await scheduled("PENDING", { templateSlug: "faculty-welcome" }, otherEvent);

    const result = await renameCustomEmailTemplate({ eventId, templateId: id, name: "Speaker Briefing (Day 1)" });

    expect(result).toMatchObject({ ok: true, slugChanged: true, scheduledMoved: 3, scheduledWaiting: 1 });
    expect(await templateOf(id)).toEqual({ name: "Speaker Briefing (Day 1)", slug: "speaker-briefing-day-1" });
    expect(await filtersOf(waiting)).toEqual({ templateSlug: "speaker-briefing-day-1", bcc: ["observer@test.local"], status: "CONFIRMED" });
    expect(await filtersOf(failed)).toEqual({ templateSlug: "speaker-briefing-day-1" });
    expect(await filtersOf(sent)).toEqual({ templateSlug: "speaker-briefing-day-1" });
    expect(await filtersOf(otherTemplate)).toEqual({ templateSlug: "another-note" });
    expect(await filtersOf(noFilters)).toBeNull();
    expect(await filtersOf(otherKeys)).toEqual({ status: "CONFIRMED" });
    expect(await filtersOf(elsewhere)).toEqual({ templateSlug: "faculty-welcome" });
  });

  it("refuses a name whose slug another template on the event has, and changes nothing", async () => {
    const id = await template("Faculty welcome", "faculty-welcome");
    await template("Speaker briefing", "speaker-briefing");
    const waiting = await scheduled("PENDING", { templateSlug: "faculty-welcome" });

    expect(await renameCustomEmailTemplate({ eventId, templateId: id, name: "Speaker Briefing" })).toMatchObject({ ok: false, code: "SLUG_TAKEN" });
    expect(await templateOf(id)).toEqual({ name: "Faculty welcome", slug: "faculty-welcome" });
    expect(await filtersOf(waiting)).toEqual({ templateSlug: "faculty-welcome" });
  });

  it("a name that gives the same slug changes the label only", async () => {
    const id = await template("Faculty welcome", "faculty-welcome");
    const waiting = await scheduled("PENDING", { templateSlug: "faculty-welcome" });

    expect(await renameCustomEmailTemplate({ eventId, templateId: id, name: "Faculty Welcome!" })).toMatchObject({ ok: true, slugChanged: false, scheduledMoved: 0 });
    expect(await templateOf(id)).toEqual({ name: "Faculty Welcome!", slug: "faculty-welcome" });
    expect(await filtersOf(waiting)).toEqual({ templateSlug: "faculty-welcome" });
  });

  it("a template of another event is not found", async () => {
    const id = await template("Faculty welcome", "faculty-welcome");
    const otherEvent = await event(`rename-test-other-${counter}`);
    expect(await renameCustomEmailTemplate({ eventId: otherEvent, templateId: id, name: "Taken over" })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await templateOf(id)).toEqual({ name: "Faculty welcome", slug: "faculty-welcome" });
  });
});
