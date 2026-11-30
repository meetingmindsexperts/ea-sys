/**
 * GET registrations/badges/last-change (Nov 30, 2026): what the route asks the
 * audit trail for, and what it answers. The rule itself is tested in
 * __tests__/lib/badge-last-change.test.ts; the statuses in the route matrix.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDb, mockAuth } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockDb: { event: { findFirst: vi.fn() }, auditLog: { findMany: vi.fn() } },
}));

vi.mock("next/server", () => ({
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ status: init?.status ?? 200, json: async () => body }) },
}));
vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({ apiLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/tenant-lane", () => ({ runWithTenantLane: (_o: unknown, _c: unknown, fn: () => unknown) => fn() }));
vi.mock("@/lib/permissions/require-permission", () => ({
  requirePermission: () => ({ ok: true, principal: { organizationId: "org1", baseRole: "ADMIN", fromApiKey: false }, eventWhere: { id: "evt-1" } }),
}));

import { GET } from "@/app/api/events/[eventId]/registrations/badges/last-change/route";

const row = (at: string, user: { firstName: string; lastName: string } | null, offsetXPt: number, extra: Record<string, unknown> = {}) => ({
  createdAt: new Date(at),
  user,
  changes: { ...extra, settings: { badge: { widthPt: 311.81, heightPt: 204.09, offsetXPt, offsetYPt: 25 } } },
});
const call = async () => (await GET(new Request("http://x/last-change"), { params: Promise.resolve({ eventId: "evt-1" }) })).json();

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: "u1", role: "ADMIN", organizationId: "org1" } });
  mockDb.event.findFirst.mockResolvedValue({ id: "evt-1" });
});

describe("GET registrations/badges/last-change", () => {
  it("reads only this event's saves that carried the badge group, newest first", async () => {
    mockDb.auditLog.findMany.mockResolvedValue([]);
    await call();
    const args = mockDb.auditLog.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ eventId: "evt-1", entityType: "Event", action: "UPDATE", changes: { path: ["settings", "badge"] } });
    expect(args.orderBy).toEqual({ createdAt: "desc" });
    expect(args.take).toBe(40);
  });

  it("answers the person and time of the last save that changed the badge, not of a later save that left it alone", async () => {
    mockDb.auditLog.findMany.mockResolvedValue([
      row("2026-11-28T12:48:34Z", { firstName: "Dinalyn", lastName: "S" }, 5, { city: null }),
      row("2026-11-28T06:28:11Z", { firstName: "Vivek", lastName: "I" }, 5),
      row("2026-11-28T03:57:25Z", { firstName: "Dinalyn", lastName: "S" }, 7),
    ]);
    expect(await call()).toEqual({ lastChange: { at: "2026-11-28T06:28:11.000Z", by: "Vivek I" } });
  });

  it("answers nothing for a badge nobody changed, and a null name for an account since deleted", async () => {
    mockDb.auditLog.findMany.mockResolvedValue([row("2026-11-28T12:48:34Z", { firstName: "Dinalyn", lastName: "S" }, 7)]);
    expect(await call()).toEqual({ lastChange: null });
    mockDb.auditLog.findMany.mockResolvedValue([row("2026-11-28T06:28:11Z", null, 5), row("2026-11-28T03:57:25Z", null, 7)]);
    expect(await call()).toEqual({ lastChange: { at: "2026-11-28T06:28:11.000Z", by: null } });
  });
});
