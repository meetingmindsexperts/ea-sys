/**
 * What the sidebar shows, for every role and context: the safety net for
 * custom roles Phase 3. Recorded on the role-based logic (Oct 5, 2026); moving
 * `computeSidebarNav` onto `can()` must leave it byte for byte unchanged
 * except where a change is intended and reviewed.
 *
 * Re-record ONLY when a change is intended: `npx vitest run
 * __tests__/components/sidebar-nav.test.ts -u`, then read the diff.
 */
import { describe, it, expect } from "vitest";
import { activeNavHref, computeSidebarNav, type SidebarNavInput } from "@/components/layout/sidebar-nav";

const ROLES = ["SUPER_ADMIN", "ADMIN", "ORGANIZER", "MEMBER", "ONSITE", "WEBINARS", "CRM_USER", "HR_USER", "BASE", "REVIEWER", "SUBMITTER", "REGISTRANT"];

/** Person variants that change what a role sees. */
const PEOPLE: { label: string; extra: Record<string, unknown> }[] = [
  { label: "plain", extra: {} },
  { label: "hrAccess", extra: { hrAccess: true } },
  { label: "procurementRequest", extra: { procurementRequest: true } },
  { label: "customKey", extra: { procurementPermissions: ["procurement.budgets.view"] } },
];

const CONTEXTS: { label: string; input: Pick<SidebarNavInput, "isEventPage" | "currentEvent" | "submitterCtx"> }[] = [
  { label: "org page", input: { isEventPage: false, currentEvent: undefined, submitterCtx: undefined } },
  { label: "event loading", input: { isEventPage: true, currentEvent: undefined, submitterCtx: undefined } },
  { label: "conference", input: { isEventPage: true, currentEvent: { eventType: "CONFERENCE" }, submitterCtx: { submitterSource: "ABSTRACT", abstractCount: 1, proposalCount: 0 } } },
  { label: "webinar", input: { isEventPage: true, currentEvent: { eventType: "WEBINAR" }, submitterCtx: { submitterSource: "PROPOSAL", abstractCount: 0, proposalCount: 1 } } },
  { label: "hybrid", input: { isEventPage: true, currentEvent: { eventType: "HYBRID" }, submitterCtx: null } },
];

const FLAGS = [
  { label: "modules on", hrEnabled: true, procurementEnabled: true },
  { label: "modules off", hrEnabled: false, procurementEnabled: false },
];

function render(): string {
  const lines: string[] = [];
  for (const flags of FLAGS)
    for (const role of ROLES)
      for (const person of PEOPLE)
        for (const ctx of CONTEXTS) {
          const nav = computeSidebarNav({
            user: { id: "u1", organizationId: "org-1", role, ...person.extra },
            hrEnabled: flags.hrEnabled,
            procurementEnabled: flags.procurementEnabled,
            crmEnabled: true,
            ...ctx.input,
          });
          const base = nav.baseNavigation.map((i) => i.name).join(", ");
          const event = nav.visibleEventSections.map((s) => `${s.label || "-"}: ${s.items.map((i) => i.name).join(", ")}`).join(" | ");
          lines.push(`${flags.label} · ${role} · ${person.label} · ${ctx.label} => [${base}] {${event}}`);
        }
  return lines.join("\n") + "\n";
}

describe("sidebar navigation for every role and context", () => {
  it("matches the recorded snapshot", async () => {
    await expect(render()).toMatchFileSnapshot("./__snapshots__/sidebar-nav.txt");
  });
});

describe("the Blueprints entry (BLUEPRINT_MODULE_ENABLED and blueprints.view)", () => {
  const sees = (role: string, blueprintEnabled?: boolean) =>
    computeSidebarNav({
      user: { id: "u1", organizationId: "org-1", role },
      hrEnabled: false,
      procurementEnabled: false,
      crmEnabled: true,
      blueprintEnabled,
      isEventPage: false,
      currentEvent: undefined,
      submitterCtx: undefined,
    }).baseNavigation.some((i) => i.name === "Blueprints");

  it.each(["SUPER_ADMIN", "ADMIN", "ORGANIZER", "MEMBER"])("%s sees it when the module is on", (role) => {
    expect(sees(role, true)).toBe(true);
  });

  it.each(["ONSITE", "WEBINARS", "CRM_USER", "HR_USER", "BASE", "REVIEWER", "SUBMITTER", "REGISTRANT"])("%s never sees it", (role) => {
    expect(sees(role, true)).toBe(false);
  });

  it("nobody sees it while the module is off, or when the flag is not passed", () => {
    expect(sees("SUPER_ADMIN", false)).toBe(false);
    expect(sees("SUPER_ADMIN")).toBe(false);
  });
});

describe("the CRM entry follows the organisation's entitlement", () => {
  const sees = (crmEnabled: boolean) =>
    computeSidebarNav({
      user: { id: "u1", organizationId: "org-1", role: "SUPER_ADMIN" },
      hrEnabled: false,
      procurementEnabled: false,
      crmEnabled,
      isEventPage: false,
      currentEvent: undefined,
      submitterCtx: undefined,
    }).baseNavigation.some((i) => i.name === "CRM");

  it("shows it when the organisation has the CRM, hides it when not", () => {
    expect(sees(true)).toBe(true);
    expect(sees(false)).toBe(false);
  });
});

describe("the My Reviews entry follows the review work, not the role", () => {
  const entries = (role: string, hasReviewWork?: boolean) =>
    computeSidebarNav({
      user: { id: "u1", organizationId: role === "SUBMITTER" || role === "REGISTRANT" ? null : "org-1", role },
      hrEnabled: false,
      procurementEnabled: false,
      crmEnabled: false,
      isEventPage: false,
      currentEvent: undefined,
      submitterCtx: undefined,
      hasReviewWork,
    }).baseNavigation.filter((i) => i.name === "My Reviews").length;

  it.each(["SUBMITTER", "REGISTRANT", "ORGANIZER"])("a %s has it only with review work", (role) => {
    expect(entries(role, true)).toBe(1);
    expect(entries(role, false)).toBe(0);
    expect(entries(role)).toBe(0);
  });

  it("a REVIEWER always has it, once", () => {
    expect(entries("REVIEWER")).toBe(1);
    expect(entries("REVIEWER", true)).toBe(1);
  });
});

describe("My reimbursements follows a claim or details on file (Dec 1, 2026)", () => {
  const names = (role: string, hasReimbursements?: boolean, hasAbstracts?: boolean) =>
    computeSidebarNav({
      user: { id: "u1", organizationId: null, role },
      hrEnabled: false,
      procurementEnabled: false,
      crmEnabled: false,
      isEventPage: false,
      currentEvent: undefined,
      submitterCtx: undefined,
      hasReimbursements,
      hasAbstracts,
    }).baseNavigation.map((i) => i.name);

  it("shows for each portal role only when they have one", () => {
    for (const role of ["REGISTRANT", "SUBMITTER", "REVIEWER"]) {
      expect(names(role, true), role).toContain("My reimbursements");
      expect(names(role, false), role).not.toContain("My reimbursements");
      expect(names(role), role).not.toContain("My reimbursements");
    }
  });

  it("sits after My abstracts and before My details, and links to its own page", () => {
    expect(names("REGISTRANT", true)).toEqual(["My events", "My certificates", "My reimbursements", "My details"]);
    expect(names("SUBMITTER", true).slice(-3)).toEqual(["My abstracts", "My reimbursements", "My details"]);
    const item = computeSidebarNav({
      user: { id: "u1", organizationId: null, role: "REGISTRANT" },
      hrEnabled: false, procurementEnabled: false, crmEnabled: false, isEventPage: false, currentEvent: undefined, submitterCtx: undefined,
      hasReimbursements: true,
    }).baseNavigation.find((i) => i.name === "My reimbursements");
    expect(item?.href).toBe("/my-account/reimbursements");
  });

  it("staff keep their own sidebar: their way in is the account menu", () => {
    expect(names("ADMIN", true)).not.toContain("My reimbursements");
  });
});

describe("My abstracts follows the abstracts for a REVIEWER", () => {
  const sees = (hasAbstracts?: boolean) =>
    computeSidebarNav({
      user: { id: "u1", organizationId: null, role: "REVIEWER" },
      hrEnabled: false,
      procurementEnabled: false,
      crmEnabled: false,
      isEventPage: false,
      currentEvent: undefined,
      submitterCtx: undefined,
      hasAbstracts,
    }).baseNavigation.some((i) => i.name === "My abstracts");

  it("shows it only when they have one", () => {
    expect(sees(true)).toBe(true);
    expect(sees(false)).toBe(false);
    expect(sees()).toBe(false);
  });
});

describe("activeNavHref", () => {
  const items = [{ href: "/events" }, { href: "/my-account" }, { href: "/my-account/certificates" }, { href: "/user-guide.html", external: true }];

  it("lights the longest item a path sits under, so a portal subpage does not light My events too", () => {
    expect(activeNavHref("/my-account/certificates", items)).toBe("/my-account/certificates");
    expect(activeNavHref("/my-account", items)).toBe("/my-account");
    expect(activeNavHref("/events/e1/abstracts", items)).toBe("/events");
  });

  it("never matches a mere prefix of a segment, or an external item", () => {
    expect(activeNavHref("/my-accountx", items)).toBeNull();
    expect(activeNavHref("/user-guide.html", items)).toBeNull();
  });
});
