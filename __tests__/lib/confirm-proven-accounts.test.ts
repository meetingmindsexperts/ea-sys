/**
 * The one-off catch-up for accounts that proved their address by a password
 * reset or an invitation before that was recorded (Dec 3, 2026).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {}, tenantTransaction: vi.fn() }));
vi.mock("@/lib/logger", () => ({ apiLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/contact-sync", () => ({ syncToContact: vi.fn() }));
vi.mock("@/lib/tenant/resolver", () => ({ resolveRequestOrgId: vi.fn() }));
vi.mock("@/lib/tenant-lane", () => ({ runWithTenantLane: vi.fn() }));
vi.mock("@/lib/tenant-context", () => ({ runWithTenant: vi.fn() }));

import { planConfirmations } from "../../scripts/confirm-proven-accounts";

const anna = { id: "u-anna", email: "Anna@Example.com", organizationId: null };
const ben = { id: "u-ben", email: "ben@example.com", organizationId: "org-1" };
const cara = { id: "u-cara", email: "cara@example.com", organizationId: null };

describe("planConfirmations", () => {
  it("confirms an account whose latest proof was on the address it still has, whatever the case", () => {
    const plan = planConfirmations([anna, ben], [{ entityId: "u-anna", email: "anna@example.com" }]);
    expect(plan.confirm).toEqual([anna]);
    expect(plan.addressChanged).toEqual([]);
  });

  it("an account with no reset and no invitation is not a candidate", () => {
    expect(planConfirmations([ben], [{ entityId: "u-anna", email: "anna@example.com" }])).toEqual({ confirm: [], addressChanged: [] });
  });

  it("only the LATEST proof counts: an address changed since leaves the new one unproven", () => {
    // Newest first. Cara reset on her old address, staff then changed it.
    const plan = planConfirmations([cara], [{ entityId: "u-cara", email: "old@example.com" }]);
    expect(plan).toEqual({ confirm: [], addressChanged: ["u-cara"] });
    // An older proof on the current address does not rescue a newer one elsewhere.
    const mixed = planConfirmations(
      [cara],
      [
        { entityId: "u-cara", email: "other@example.com" },
        { entityId: "u-cara", email: "cara@example.com" },
      ],
    );
    expect(mixed.confirm).toEqual([]);
  });

  it("an audit row without an address proves nothing", () => {
    expect(planConfirmations([ben], [{ entityId: "u-ben", email: undefined }]).confirm).toEqual([]);
  });
});
