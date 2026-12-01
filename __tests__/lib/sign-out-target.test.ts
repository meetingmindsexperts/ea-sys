/**
 * Sign-out landing (owner reports Aug 5 and Dec 1, 2026): from an event's page
 * an attendee-side account lands on that EVENT's sign-in; from anywhere else on
 * the one sign-in door with My account as the way back. Pins the role matrix,
 * the re-login redirect params, the no-event fallback, and that the header
 * never passes "the first event the account has".
 */
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { eventHasSignInPage, eventOnScreen, PORTAL_SIGN_IN, signOutCallbackUrl } from "@/lib/sign-out-target";

const ev = { id: "ev1", slug: "MEHF2026" };
const PORTAL = "/login?callbackUrl=%2Fmy-account";

describe("signOutCallbackUrl", () => {
  it("staff roles keep the internal /login", () => {
    for (const role of ["SUPER_ADMIN", "ADMIN", "ORGANIZER", "MEMBER", "ONSITE", "WEBINARS", "CRM_USER"]) {
      expect(signOutCallbackUrl(role, ev)).toBe("/login");
    }
  });

  it("REVIEWER deliberately keeps /login (may span events/orgs)", () => {
    expect(signOutCallbackUrl("REVIEWER", ev)).toBe("/login");
  });

  it("SUBMITTER lands on the event login with a My Details re-login redirect", () => {
    expect(signOutCallbackUrl("SUBMITTER", ev)).toBe(
      `/e/MEHF2026/login?redirect=${encodeURIComponent("/events/ev1/my-details")}`,
    );
  });

  it("REGISTRANT lands on the event login with the registration redirect", () => {
    expect(signOutCallbackUrl("REGISTRANT", ev)).toBe("/e/MEHF2026/login?redirect=registration");
  });

  it("with no event on screen (My account, My reviews) an attendee lands on the one sign-in door, and signing in opens My account", () => {
    expect(signOutCallbackUrl("SUBMITTER", null)).toBe(PORTAL);
    expect(signOutCallbackUrl("SUBMITTER", undefined)).toBe(PORTAL);
    expect(signOutCallbackUrl("REGISTRANT", { id: "ev1", slug: null })).toBe(PORTAL);
  });

  // Owner, Dec 1, 2026: signing out of My account landed on MEHF2027's sign-in,
  // because the header fell back to the first event the account was linked to.
  it("the event on screen is the loaded event, else its own row in the list while it loads, never another event", () => {
    const list = [{ id: "other", slug: "OTHER" }, ev];
    expect(eventOnScreen(null, undefined, list)).toBeNull();
    expect(eventOnScreen("ev1", ev, list)).toBe(ev);
    expect(eventOnScreen("ev1", undefined, list)).toBe(ev);
    expect(eventOnScreen("gone", undefined, list)).toBeNull();
  });

  it("the header and the two public pages ask the rule: no first-event fallback, no bare event sign-in", () => {
    const header = readFileSync("src/components/layout/header.tsx", "utf8");
    expect(header).toContain("eventOnScreen(isEventPage ? eventId : null, currentEvent, events)");
    expect(header).not.toMatch(/events\[0\]/);
    expect(readFileSync("src/app/e/[slug]/my-group/page.tsx", "utf8")).toContain("eventHasSignInPage(group.event.status)");
    expect(readFileSync("src/app/e/[slug]/my-registration/page.tsx", "utf8")).toContain(": PORTAL_SIGN_IN })");
  });

  it("an event with no known status counts as having a sign-in page; one that is over or unpublished does not", () => {
    expect(eventHasSignInPage(undefined)).toBe(true);
    expect(eventHasSignInPage("LIVE")).toBe(true);
    expect(eventHasSignInPage("COMPLETED")).toBe(false);
    expect(PORTAL_SIGN_IN).toBe(PORTAL);
  });

  it("an event that is over or not published has no sign-in page, so both roles get the one sign-in door", () => {
    for (const status of ["COMPLETED", "DRAFT", "CANCELLED"]) {
      expect(signOutCallbackUrl("REGISTRANT", { ...ev, status })).toBe(PORTAL);
      expect(signOutCallbackUrl("SUBMITTER", { ...ev, status })).toBe(PORTAL);
    }
    for (const status of ["PUBLISHED", "LIVE"]) {
      expect(signOutCallbackUrl("REGISTRANT", { ...ev, status })).toBe("/e/MEHF2026/login?redirect=registration");
    }
  });

  it("undefined role (session not yet loaded) falls back to /login", () => {
    expect(signOutCallbackUrl(undefined, ev)).toBe("/login");
    expect(signOutCallbackUrl(null, ev)).toBe("/login");
  });
});
