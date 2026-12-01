/**
 * GET /api/admin/infra/slow-pages (Dec 1, 2026). The figures span every
 * organisation on the instance (nginx does not know which one a request
 * belonged to), so only the platform operator is given them; anyone else who
 * may open the Infra page is told so, not handed an empty card.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockAuth, fetchSlowPages, canActAsPlatformOperator, requirePermission, checkRateLimit } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  fetchSlowPages: vi.fn(),
  canActAsPlatformOperator: vi.fn(),
  requirePermission: vi.fn(),
  checkRateLimit: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/infra/slow-pages", () => ({ fetchSlowPages }));
vi.mock("@/lib/platform-operator", () => ({ canActAsPlatformOperator }));
vi.mock("@/lib/permissions/require-permission", () => ({ requirePermission }));
vi.mock("@/lib/security", () => ({ checkRateLimit }));
vi.mock("@/lib/logger", () => ({ apiLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { GET } from "@/app/api/admin/infra/slow-pages/route";

const call = (query = "") => GET(new Request(`http://localhost/api/admin/infra/slow-pages${query}`));

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: "u1", role: "SUPER_ADMIN" } });
  requirePermission.mockReturnValue({ ok: true });
  canActAsPlatformOperator.mockReturnValue(true);
  checkRateLimit.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
  fetchSlowPages.mockResolvedValue({ status: "ok", info: { rows: [] } });
});

describe("GET /api/admin/infra/slow-pages", () => {
  it("answers 401 with no sign-in and reads nothing", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(fetchSlowPages).not.toHaveBeenCalled();
  });

  it("asks the Infra page's own key", async () => {
    await call();
    expect(requirePermission).toHaveBeenCalledWith(expect.anything(), "org.settings", { route: "admin/infra/slow-pages:GET" });
  });

  it("tells someone who is not the operator so, and reads nothing", async () => {
    canActAsPlatformOperator.mockReturnValue(false);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "operator-only", info: null });
    expect(fetchSlowPages).not.toHaveBeenCalled();
  });

  it("gives the operator the kept figures, and fresh ones when the card's Reload asks", async () => {
    await call();
    expect(fetchSlowPages).toHaveBeenLastCalledWith({ fresh: false });
    await call("?fresh=1");
    expect(fetchSlowPages).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("answers 429 with how long to wait when the allowance is spent", async () => {
    checkRateLimit.mockReturnValue({ allowed: false, retryAfterSeconds: 120 });
    const res = await call();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    expect(fetchSlowPages).not.toHaveBeenCalled();
  });
});
