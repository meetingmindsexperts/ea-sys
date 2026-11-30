/**
 * The stale-screen check on the event Settings page (Nov 30, 2026): a save
 * from a screen opened before a colleague's change used to put the old values
 * back without a word.
 */
import { describe, it, expect } from "vitest";
import { changedElsewhere } from "@/lib/settings-staleness";

const loaded = {
  name: "Hub",
  city: "Abu Dhabi",
  updatedAt: "2026-11-27T10:00:00Z",
  _count: { registrations: 200 },
  settings: { badge: { widthPt: 288, fontSizes: { badgeType: 30 } }, cme: { hours: 13.5 }, registrationOpen: true },
};
const body = { name: "Hub", city: "Abu Dhabi", settings: { badge: { widthPt: 288, fontSizes: { badgeType: 30 } } } };

describe("changedElsewhere", () => {
  it("is false while the server holds what this screen loaded", () => {
    expect(changedElsewhere(loaded, structuredClone(loaded), body)).toBe(false);
  });

  it("is true when a colleague changed a settings group this save writes, however deep", () => {
    const fresh = structuredClone(loaded);
    fresh.settings.badge.fontSizes.badgeType = 40;
    expect(changedElsewhere(loaded, fresh, body)).toBe(true);
  });

  it("is true when a colleague changed a column this save writes", () => {
    expect(changedElsewhere(loaded, { ...loaded, city: null }, body)).toBe(true);
  });

  it("ignores what this save does not write: other settings groups, counters, the row's own timestamp", () => {
    const fresh = structuredClone(loaded);
    fresh.settings.cme.hours = 20;
    fresh.settings.registrationOpen = false;
    fresh._count.registrations = 214;
    fresh.updatedAt = "2026-11-28T06:28:11Z";
    expect(changedElsewhere(loaded, fresh, body)).toBe(false);
  });

  it("judges by the server's values, never the form's: a body holding other values for the same keys changes nothing", () => {
    const mine = { name: "Renamed here", settings: { badge: { widthPt: 311.81 } } };
    expect(changedElsewhere(loaded, structuredClone(loaded), mine)).toBe(false);
  });

  it("a key missing on both sides, or a body with no settings, is not a change", () => {
    expect(changedElsewhere(loaded, structuredClone(loaded), { shiftSchedule: true })).toBe(false);
    expect(changedElsewhere({ name: "a" }, { name: "a" }, { name: "b", settings: { badge: {} } })).toBe(false);
  });
});
