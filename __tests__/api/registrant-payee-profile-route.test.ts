/**
 * /api/registrant/payee-profile and its passport upload (Dec 1, 2026): a
 * speaker's own payment details in My account. The door is the account's
 * PROOF that it owns its address, because the details are kept under the
 * address: an account made on someone else's address reads and writes nothing.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockAuth, mockScope, mockService, mockRateLimit, mockLogger } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockScope: vi.fn(),
  mockService: {
    loadPayeeAccountView: vi.fn(),
    updatePayeeProfileFromAccount: vi.fn(),
    replacePayeePassportFromAccount: vi.fn(),
    readOwnPassportCopy: vi.fn(),
  },
  mockRateLimit: vi.fn(() => ({ allowed: true, retryAfterSeconds: 0 })),
  mockLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/logger", () => ({ apiLogger: mockLogger }));
vi.mock("@/lib/security", () => ({ getClientIp: () => "127.0.0.1", checkRateLimit: mockRateLimit }));
vi.mock("@/lib/tenant/resolver", () => ({ resolveRequestOrgId: vi.fn().mockResolvedValue("org1") }));
vi.mock("@/lib/tenant-lane", () => ({ runWithTenantLane: (_org: unknown, _ctx: unknown, fn: () => unknown) => fn() }));
vi.mock("@/lib/registrant-access", () => ({ loadRegistrantScope: mockScope }));
vi.mock("@/services/payee-profile-service", () => mockService);

import { GET, PUT } from "@/app/api/registrant/payee-profile/route";
import { GET as passportGet, POST as passportPost } from "@/app/api/registrant/payee-profile/passport/route";
import { StorageError } from "@/lib/storage-errors";

const details = {
  fullName: "JANE MARY DOE",
  nationality: "American",
  passportNumber: "P1234567",
  country: "United States",
  bankDetails: { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678" },
};
const get = () => new Request("http://localhost/api/registrant/payee-profile");
const put = (body: unknown) =>
  new Request("http://localhost/api/registrant/payee-profile", { method: "PUT", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
function upload(file: File | null) {
  const form = new FormData();
  if (file) form.append("file", file);
  return { formData: async () => form, headers: new Headers() } as unknown as Request;
}
const confirmedView = { available: true, confirmed: true, profile: null, claims: [] };

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: "u1", tokenVersion: 3 } });
  mockScope.mockResolvedValue({ userId: "u1", email: "jane@example.com", confirmed: true });
  mockRateLimit.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
  mockService.loadPayeeAccountView.mockResolvedValue(confirmedView);
  mockService.updatePayeeProfileFromAccount.mockResolvedValue({ ok: true, profileId: "pp1", created: false, changed: ["passportNumber"], passportCopyRemoved: true });
  mockService.replacePayeePassportFromAccount.mockResolvedValue({ ok: true, passport: { filename: "p.pdf", updatedAt: "2026-12-01T00:00:00.000Z" } });
});

describe("GET /api/registrant/payee-profile", () => {
  it("401s without a session", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await GET(get())).status).toBe(401);
    expect(mockService.loadPayeeAccountView).not.toHaveBeenCalled();
  });

  it("answers the service's view, built from the DATABASE's address and proof, and is never cached", async () => {
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(confirmedView);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockScope).toHaveBeenCalledWith("u1", { sessionTokenVersion: 3 });
    expect(mockService.loadPayeeAccountView).toHaveBeenCalledWith({ organizationId: "org1", userId: "u1", email: "jane@example.com", confirmed: true });
  });

  it("passes an unproven address on as unconfirmed", async () => {
    mockScope.mockResolvedValue({ userId: "u1", email: "jane@example.com", confirmed: false });
    await GET(get());
    expect(mockService.loadPayeeAccountView).toHaveBeenCalledWith(expect.objectContaining({ confirmed: false }));
  });

  it("401s an account that no longer exists", async () => {
    mockScope.mockResolvedValue(null);
    expect((await GET(get())).status).toBe(401);
  });
});

describe("PUT /api/registrant/payee-profile", () => {
  it("saves the caller's own details under the database's address", async () => {
    const res = await PUT(put(details));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, changed: ["passportNumber"], passportCopyRemoved: true });
    expect(mockService.updatePayeeProfileFromAccount).toHaveBeenCalledWith({
      organizationId: "org1",
      email: "jane@example.com",
      userId: "u1",
      details: expect.objectContaining({ passportNumber: "P1234567" }),
      ipAddress: "127.0.0.1",
    });
  });

  it("answers 503 when the saved details cannot be read on this machine, so the page says nothing was changed", async () => {
    mockService.updatePayeeProfileFromAccount.mockResolvedValue({ ok: false, code: "DETAILS_UNAVAILABLE", message: "Your saved details are not available right now. Nothing was changed." });
    const res = await PUT(put(details));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "DETAILS_UNAVAILABLE" });
    expect(mockLogger.warn).toHaveBeenCalledWith(expect.objectContaining({ msg: "payee-profile:save-unavailable", userId: "u1" }));
  });

  it("refuses an account that has not proven its address: 403, nothing written", async () => {
    mockScope.mockResolvedValue({ userId: "u1", email: "jane@example.com", confirmed: false });
    mockService.loadPayeeAccountView.mockResolvedValue({ available: true, confirmed: false });
    const res = await PUT(put(details));
    expect(res.status).toBe(403);
    expect(mockService.updatePayeeProfileFromAccount).not.toHaveBeenCalled();
    expect(mockLogger.warn).toHaveBeenCalledWith(expect.objectContaining({ msg: "payee-profile:save-refused", userId: "u1" }));
  });

  it("refuses someone who is not a speaker here", async () => {
    mockService.loadPayeeAccountView.mockResolvedValue({ available: false });
    expect((await PUT(put(details))).status).toBe(403);
    expect(mockService.updatePayeeProfileFromAccount).not.toHaveBeenCalled();
  });

  it("400s invalid details and logs the field NAMES only", async () => {
    const res = await PUT(put({ ...details, passportNumber: "P", bankDetails: { ...details.bankDetails, accountNumber: "" } }));
    expect(res.status).toBe(400);
    expect(mockService.updatePayeeProfileFromAccount).not.toHaveBeenCalled();
    const logged = JSON.stringify(mockLogger.warn.mock.calls);
    expect(logged).toContain("payee-profile:validation-failed");
    expect(logged).not.toContain("CHASUS33");
  });

  it("429s with the retry fields when the save limit is reached", async () => {
    mockRateLimit.mockReturnValue({ allowed: false, retryAfterSeconds: 120 });
    const res = await PUT(put(details));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ retryAfterSeconds: 120, limit: 30, windowSeconds: 3600 });
    expect(res.headers.get("Retry-After")).toBe("120");
  });

  it("401s without a session", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await PUT(put(details))).status).toBe(401);
  });
});

describe("POST /api/registrant/payee-profile/passport", () => {
  it("stores a real PDF as the caller's passport copy", async () => {
    const res = await passportPost(upload(new File([PDF], "p.pdf", { type: "application/pdf" })));
    expect(res.status).toBe(201);
    const call = mockService.replacePayeePassportFromAccount.mock.calls[0][0];
    expect(call).toMatchObject({ organizationId: "org1", email: "jane@example.com", userId: "u1", file: { filename: "p.pdf", mimeType: "application/pdf" } });
    expect(Buffer.isBuffer(call.file.bytes)).toBe(true);
  });

  it("refuses a file whose bytes are not what its type says", async () => {
    const res = await passportPost(upload(new File([new Uint8Array([1, 2, 3, 4, 5, 6])], "p.pdf", { type: "application/pdf" })));
    expect(res.status).toBe(400);
    expect(mockService.replacePayeePassportFromAccount).not.toHaveBeenCalled();
    expect(mockLogger.warn).toHaveBeenCalledWith(expect.objectContaining({ msg: "payee-passport:invalid-magic-bytes" }));
  });

  it("refuses another type, a missing file and a file over 10MB", async () => {
    expect((await passportPost(upload(new File([PDF], "p.gif", { type: "image/gif" })))).status).toBe(400);
    expect((await passportPost(upload(null))).status).toBe(400);
    const big = new File([PDF], "big.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });
    expect((await passportPost(upload(big))).status).toBe(400);
    expect(mockService.replacePayeePassportFromAccount).not.toHaveBeenCalled();
  });

  it("refuses an account that has not proven its address before reading the file", async () => {
    mockScope.mockResolvedValue({ userId: "u1", email: "jane@example.com", confirmed: false });
    mockService.loadPayeeAccountView.mockResolvedValue({ available: true, confirmed: false });
    const req = upload(new File([PDF], "p.pdf", { type: "application/pdf" }));
    const formData = vi.spyOn(req, "formData");
    expect((await passportPost(req)).status).toBe(403);
    expect(formData).not.toHaveBeenCalled();
    expect(mockService.replacePayeePassportFromAccount).not.toHaveBeenCalled();
  });

  it("401s without a session and 429s at the upload limit", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await passportPost(upload(null))).status).toBe(401);
    mockAuth.mockResolvedValue({ user: { id: "u1", tokenVersion: 3 } });
    mockRateLimit.mockReturnValue({ allowed: false, retryAfterSeconds: 60 });
    const res = await passportPost(upload(null));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ limit: 20, windowSeconds: 3600 });
  });
});

describe("GET /api/registrant/payee-profile/passport (View)", () => {
  const view = () => new Request("http://localhost/api/registrant/payee-profile/passport");

  it("shows a confirmed account its own copy, inline, never cached and never sniffed", async () => {
    mockService.readOwnPassportCopy.mockResolvedValue({ bytes: Buffer.from(PDF), filename: "my passport.pdf", mimeType: "application/pdf" });
    const res = await passportGet(view());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toMatch(/^inline/);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
    // Under the DATABASE's address, in the host's organisation.
    expect(mockService.readOwnPassportCopy).toHaveBeenCalledWith({ organizationId: "org1", email: "jane@example.com" });
  });

  it("refuses an account that has not proven its address, before any file is read", async () => {
    mockScope.mockResolvedValue({ userId: "u1", email: "jane@example.com", confirmed: false });
    const res = await passportGet(view());
    expect(res.status).toBe(403);
    expect(mockService.readOwnPassportCopy).not.toHaveBeenCalled();
    expect(mockLogger.warn).toHaveBeenCalledWith(expect.objectContaining({ msg: "payee-passport:view-refused", userId: "u1" }));
  });

  it("404s when nothing is on file, and when the stored file is gone", async () => {
    mockService.readOwnPassportCopy.mockResolvedValue(null);
    expect((await passportGet(view())).status).toBe(404);
    mockService.readOwnPassportCopy.mockRejectedValue(new StorageError("not-found", "No such stored file"));
    expect((await passportGet(view())).status).toBe(404);
  });

  it("401s without a session and 429s at the view limit", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await passportGet(view())).status).toBe(401);
    mockAuth.mockResolvedValue({ user: { id: "u1", tokenVersion: 3 } });
    mockRateLimit.mockReturnValue({ allowed: false, retryAfterSeconds: 60 });
    const res = await passportGet(view());
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ limit: 60, windowSeconds: 3600 });
    expect(mockService.readOwnPassportCopy).not.toHaveBeenCalled();
  });
});
