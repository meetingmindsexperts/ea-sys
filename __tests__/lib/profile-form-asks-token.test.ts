/**
 * {{profileFormAsks}} in any email to a speaker (Dec 1, 2026): the list of
 * what THIS speaker's profile form asks for, beside {{profileFormLink}}.
 * Until that day only the speaker page's own "send the form" filled it, so a
 * copy of the built-in request email could not be sent from Communications.
 *
 * The list is built in the shared speaker context (buildSpeakerEmailContext),
 * which the bulk pipeline, a speaker's own Send Email and the one-speaker
 * preview all read, from the same rule the form itself asks
 * (askedProfileItems): the speaker's own list when set, else the event's.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDb } = vi.hoisted(() => ({
  mockDb: {
    speaker: { findFirst: vi.fn() },
    event: { findFirst: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({
  apiLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { buildSpeakerEmailContext } from "@/lib/speaker-agreement";
import { speakerTokenValues } from "@/lib/email-token-values";
import { emailTokenRefusal, tokensSetFor } from "@/lib/email-token-map";
import { renderTemplate } from "@/lib/email";
import { DEFAULT_TEMPLATE_BODIES } from "@/lib/email-template-defaults";

function speakerRow(profileFormItems: unknown) {
  return {
    title: "DR",
    firstName: "Jane",
    lastName: "Doe",
    email: "jane@x.com",
    jobTitle: null,
    organization: null,
    country: null,
    honorariumAmount: null,
    honorariumCurrency: null,
    profileFormItems,
    sessions: [],
    topicSpeakers: [],
  };
}

function eventRow(settings: unknown) {
  return {
    name: "Cardio Summit",
    slug: "cardio",
    startDate: new Date("2026-03-05T00:00:00Z"),
    endDate: new Date("2026-03-06T00:00:00Z"),
    timezone: "Asia/Dubai",
    venue: null,
    address: null,
    city: null,
    settings,
    organization: { name: "MMG", settings: null },
  };
}

beforeEach(() => vi.clearAllMocks());

describe("the speaker context lists what this speaker's form asks for", () => {
  it("the event's choice, when the speaker has none of their own", async () => {
    mockDb.speaker.findFirst.mockResolvedValue(speakerRow(null));
    mockDb.event.findFirst.mockResolvedValue(eventRow({ speakerProfile: { items: ["photo", "bio"] } }));
    const ctx = await buildSpeakerEmailContext("evt1", "spk1");
    expect(ctx?.profileFormAsks).toContain("headshot photo");
    expect(ctx?.profileFormAsks).toContain("biography");
    expect(ctx?.profileFormAsks).not.toContain("passport");
    expect(ctx?.profileFormAsksText).toBe(
      "- A recent headshot photo (JPG or PNG, under 500KB).\n- Your short biography, to review or write.",
    );
  });

  it("the speaker's own list replaces the event's", async () => {
    mockDb.speaker.findFirst.mockResolvedValue(speakerRow(["passport"]));
    mockDb.event.findFirst.mockResolvedValue(eventRow({ speakerProfile: { items: ["photo", "bio"] } }));
    const ctx = await buildSpeakerEmailContext("evt1", "spk1");
    expect(ctx?.profileFormAsks).toContain("passport photo page");
    expect(ctx?.profileFormAsks).not.toContain("headshot");
  });

  it("an event that never chose asks for all five", async () => {
    mockDb.speaker.findFirst.mockResolvedValue(speakerRow(null));
    mockDb.event.findFirst.mockResolvedValue(eventRow({}));
    const ctx = await buildSpeakerEmailContext("evt1", "spk1");
    expect(ctx?.profileFormAsks.match(/<li/g)).toHaveLength(5);
  });

  it("reads the speaker's list and the event's settings in its two queries", async () => {
    mockDb.speaker.findFirst.mockResolvedValue(speakerRow(null));
    mockDb.event.findFirst.mockResolvedValue(eventRow({}));
    await buildSpeakerEmailContext("evt1", "spk1");
    expect(mockDb.speaker.findFirst.mock.calls[0][0].select.profileFormItems).toBe(true);
    expect(mockDb.event.findFirst.mock.calls[0][0].select.settings).toBe(true);
  });
});

describe("every sender takes the list from the shared builder", () => {
  it("speakerTokenValues passes the context's list on, and sets it empty when the speaker could not be read", async () => {
    mockDb.speaker.findFirst.mockResolvedValue(speakerRow(["photo"]));
    mockDb.event.findFirst.mockResolvedValue(eventRow({}));
    const ctx = await buildSpeakerEmailContext("evt1", "spk1");
    const person = { firstName: "Jane", lastName: "Doe" };
    expect(speakerTokenValues(ctx, person).profileFormAsks).toBe(ctx!.profileFormAsks);
    expect(speakerTokenValues(ctx, person).profileFormAsksText).toBe("- A recent headshot photo (JPG or PNG, under 500KB).");
    expect(speakerTokenValues(null, person).profileFormAsks).toBe("");
    expect(speakerTokenValues(null, person).profileFormAsksText).toBe("");
  });

  it("the list reaches the email as a list, not as escaped markup", async () => {
    mockDb.speaker.findFirst.mockResolvedValue(speakerRow(["photo"]));
    mockDb.event.findFirst.mockResolvedValue(eventRow({}));
    const ctx = await buildSpeakerEmailContext("evt1", "spk1");
    const html = renderTemplate("<p>We ask for:</p>{{profileFormAsks}}", speakerTokenValues(ctx, { firstName: "Jane", lastName: "Doe" }));
    expect(html).toContain("<ul");
    expect(html).not.toContain("&lt;ul");
  });
});

describe("the token map sets it for speakers only", () => {
  it("a send to speakers sets both forms; no other audience does", () => {
    for (const k of ["profileFormAsks", "profileFormAsksText"] as const) {
      expect(tokensSetFor("speakers")).toContain(k);
      for (const audience of ["registrations", "reviewers", "abstracts"] as const) expect(tokensSetFor(audience)).not.toContain(k);
    }
  });

  it("a saved template naming it is refused for registrations, in words", () => {
    const refusal = emailTokenRefusal("registrations", "saved-template", "Subject", "Please bring: {{profileFormAsks}}");
    expect(refusal?.message).toContain("{{profileFormAsks}} is filled only when sending to speakers");
    expect(emailTokenRefusal("speakers", "saved-template", "Subject", "Please bring: {{profileFormAsks}}")).toBeNull();
  });

  // What the owner wanted it for: Duplicate the built-in request, edit the copy, send it to all speakers.
  it("a copy of the built-in Speaker Profile Form Request can be sent to speakers", () => {
    const request = DEFAULT_TEMPLATE_BODIES["speaker-profile-form-request"];
    expect(request.htmlContent).toContain("{{profileFormAsks}}");
    expect(request.textContent).toContain("{{profileFormAsksText}}");
    expect(emailTokenRefusal("speakers", "saved-template", request.subject, request.htmlContent, request.textContent)).toBeNull();
  });
});
