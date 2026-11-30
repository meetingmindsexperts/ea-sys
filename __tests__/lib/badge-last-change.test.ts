/**
 * Who last changed the badge settings (Nov 30, 2026): the newest Settings save
 * is not the answer, because every save sends the badge group, changed or not.
 */
import { describe, it, expect } from "vitest";
import { lastBadgeChange } from "@/lib/badge-last-change";

const badge = (over: Record<string, unknown> = {}) => ({
  align: "center", widthPt: 311.81, heightPt: 204.09, offsetXPt: 7, offsetYPt: 25,
  fontSizes: { name: 20, organization: 20, country: 12, badgeType: 30 },
  ...over,
});
const save = (who: string, settingsBadge?: unknown, extra: Record<string, unknown> = {}) => ({
  who,
  changes: { name: "Hub", ...extra, ...(settingsBadge === undefined ? {} : { settings: { badge: settingsBadge } }) },
});

describe("lastBadgeChange", () => {
  it("skips newer saves that re-sent the same badge and names the one that changed it", () => {
    const rows = [
      save("Dinalyn", badge({ offsetXPt: 5 }), { city: null }), // changed the city only
      save("Vivek", badge({ offsetXPt: 5 })), // changed the nudge
      save("Dinalyn", badge()),
    ];
    expect(lastBadgeChange(rows)?.who).toBe("Vivek");
  });

  it("ignores saves from other pages, which carry no badge group", () => {
    const rows = [save("Dinalyn"), save("Vivek", badge({ offsetXPt: 5 })), save("Agent"), save("Dinalyn", badge())];
    expect(lastBadgeChange(rows)?.who).toBe("Vivek");
  });

  it("a save that only adds what the print defaults anyway is not a change", () => {
    // A new build's first save: the old shared text size becomes two, and a null width appears.
    const old = { align: "center", widthPt: 288, heightPt: 216, fontSizes: { name: 18, detail: 10, badgeType: 20 } };
    const sameAsRead = { ...old, barcodeMaxWidthPt: null, fontSizes: { name: 18, detail: 10, organization: 10, country: 10, badgeType: 20 } };
    const rows = [save("Bassem", sameAsRead), save("Krishna", old), save("Dinalyn", { ...old, widthPt: 300 })];
    expect(lastBadgeChange(rows)?.who).toBe("Krishna");
  });

  // Review of 3fb2cbdd: the oldest save used to be named as "the one that set
  // it". It is only the first time anyone pressed Save on Settings.
  it("a badge nobody changed names nobody: not the first person to save Settings, however many saves follow", () => {
    expect(lastBadgeChange([save("Dinalyn", badge(), { city: "Abu Dhabi" })])).toBeNull();
    expect(lastBadgeChange([save("Vivek", badge()), save("Dinalyn", badge()), save("Richard", badge())])).toBeNull();
    // A cloned event: the badge came with the clone, the history did not.
    const cloned = badge({ widthPt: 252, offsetYPt: 40 });
    expect(lastBadgeChange([save("Sohail", cloned, { name: "Hub 2027" })])).toBeNull();
  });

  it("no save with a badge group gives nothing", () => {
    expect(lastBadgeChange([save("Dinalyn"), save("Vivek")])).toBeNull();
    expect(lastBadgeChange([])).toBeNull();
  });
});
