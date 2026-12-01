/**
 * Public speaker-reimbursement routes:
 *   - submit happy path uses a CONDITIONAL claim (updateMany on
 *     status=PENDING) so a double-submit race commits exactly once
 *   - SUBMITTED forms are locked (409), invalid tokens 404
 *   - the paper form's receipt rule is enforced server-side
 *     (MISSING_DOCUMENTS names the uncovered kinds)
 *   - the public /uploads catch-all BLOCKS the reimbursements/ prefix
 *     (passport scans + receipts must only stream via the authed route)
 */
import { createHash } from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockDb, mockRateLimit, mockNotify, mockSendEmail, mockGetEventTemplate, mockPayee } = vi.hoisted(() => ({
  // The details on file (Dec 1, 2026): the service has its own tests; here it
  // is a stub, so these tests say what the ROUTE does with its answers.
  mockPayee: {
    loadSavedDetailsForClaim: vi.fn(),
    attachSavedPassportToClaim: vi.fn(),
    discardAttachedPassport: vi.fn(),
    savePayeeProfileFromClaim: vi.fn(),
  },
  mockDb: {
    speakerReimbursement: { findUnique: vi.fn(), updateMany: vi.fn() },
    speakerReimbursementDocument: { findFirst: vi.fn(), delete: vi.fn(), create: vi.fn() },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    // Tenancy (Domain #17): resolveReimbursementEventOrg resolves the tenant
    // org from the Event by host+slug before any swept read.
    event: { findFirst: vi.fn() },
  },
  mockRateLimit: vi.fn(() => ({ allowed: true, retryAfterSeconds: 0 })),
  mockNotify: vi.fn().mockResolvedValue(undefined),
  mockSendEmail: vi.fn().mockResolvedValue(undefined),
  mockGetEventTemplate: vi.fn().mockResolvedValue({
    subject: "s",
    htmlContent: "<p>{{claimSummary}}</p>",
    textContent: "{{claimSummaryText}}",
    branding: {},
  }),
}));

vi.mock("next/server", () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    constructor(body: unknown, init?: { status?: number }) {
      this.body = body;
      this.status = init?.status ?? 200;
    }
    static json(body: unknown, init?: { status?: number }) {
      return { status: init?.status ?? 200, json: async () => body };
    }
  }
  return { NextResponse: MockNextResponse };
});
vi.mock("@/lib/logger", () => ({
  apiLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: mockDb }));
vi.mock("@/lib/security", () => ({
  getClientIp: () => "127.0.0.1",
  checkRateLimit: mockRateLimit,
}));
vi.mock("@/lib/notifications", () => ({ notifyEventAdmins: mockNotify }));
vi.mock("@/services/payee-profile-service", () => mockPayee);
vi.mock("@/lib/email", () => ({
  sendEmail: mockSendEmail,
  loadActiveEventTemplateRow: vi.fn(),
  getEventTemplate: mockGetEventTemplate,
  renderAndWrap: () => ({ subject: "s", htmlContent: "h", textContent: "t" }),
  brandingFrom: () => ({ email: "from@x.com", name: "From" }),
  brandingCc: () => [],
}));

// The documents routes touch the filesystem — stub it so upload tests never
// write to disk. Named + default exports (routes use both import styles).
vi.mock("fs/promises", () => {
  const fns = {
    mkdir: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    unlink: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn(),
    stat: vi.fn(),
    realpath: vi.fn(),
  };
  return { ...fns, default: fns };
});

import { GET, POST } from "@/app/api/public/events/[slug]/reimbursement/[token]/route";
import { POST as uploadDocPost } from "@/app/api/public/events/[slug]/reimbursement/[token]/documents/route";
import { DELETE as uploadDocDelete } from "@/app/api/public/events/[slug]/reimbursement/[token]/documents/[documentId]/route";
import { GET as uploadsGet } from "@/app/uploads/[...path]/route";

const params = (over?: Record<string, string>) =>
  ({ params: Promise.resolve({ slug: "esh-monthly", token: "tok123", ...over }) }) as never;

function baseRow(over: Record<string, unknown> = {}) {
  return {
    id: "reimb1",
    eventId: "evt1",
    status: "PENDING",
    fullName: null,
    designation: null,
    institution: null,
    country: null,
    email: null,
    phone: null,
    nationality: null,
    passportNumber: null,
    roleAtEvent: null,
    claimLines: null,
    bankDetails: null,
    signedName: null,
    submittedAt: null,
    identityFromFile: false,
    bankFromFile: false,
    speaker: {
      id: "spk1",
      title: "DR",
      firstName: "Jane",
      lastName: "Doe",
      email: "jane@example.com",
      phone: null,
      organization: "Tawam Hospital",
      jobTitle: "Consultant",
      country: "UAE",
      // null = follows the event default (Sep 8, 2026).
      reimbursementClaimItems: null,
    },
    event: {
      id: "evt1",
      slug: "esh-monthly",
      name: "ESH Monthly Meeting",
      organizationId: "org1",
      bannerImage: null,
      bannerImageMobile: null,
      startDate: new Date("2026-05-18"),
      endDate: new Date("2026-05-18"),
      timezone: "Asia/Dubai",
      eventType: "WEBINAR",
      venue: null,
      city: "Dubai",
      organization: { name: "Meeting Minds" },
      settings: {},
    },
    documents: [
      { id: "d1", kind: "PASSPORT", filename: "passport.pdf", size: 1000, createdAt: new Date() },
      { id: "d2", kind: "FLIGHT_RECEIPT", filename: "flight.pdf", size: 1000, createdAt: new Date() },
    ],
    ...over,
  };
}

const validBody = {
  fullName: "Jane Doe",
  country: "United States",
  email: "Jane@Example.com",
  nationality: "American",
  passportNumber: "P1234567",
  roleAtEvent: "Speaker",
  claimLines: [
    { item: "SPEAKER_FEE", currency: "USD", amount: 1000 },
    { item: "FLIGHT", currency: "USD", amount: 850.505 },
  ],
  bankDetails: {
    beneficiaryName: "Jane Doe",
    bankName: "Chase Bank",
    swift: "CHASUS33",
    accountNumber: "12345678",
  },
  signedName: "Jane Doe",
  declarationAccepted: true,
};

const jsonReq = (body: unknown) =>
  ({ json: async () => body, headers: new Map() }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  mockRateLimit.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
  // Org bootstrap for the public routes (Domain #17) — matches baseRow's event.
  mockDb.event.findFirst.mockResolvedValue({ organizationId: "org1" });
  mockPayee.loadSavedDetailsForClaim.mockResolvedValue(null);
  mockPayee.savePayeeProfileFromClaim.mockResolvedValue({ ok: true, profileId: "pp1", passportSaved: false });
  mockPayee.discardAttachedPassport.mockResolvedValue(undefined);
  mockGetEventTemplate.mockResolvedValue({
    subject: "s",
    htmlContent: "<p>{{claimSummary}}</p>",
    textContent: "{{claimSummaryText}}",
    branding: {},
  });
});

describe("POST /api/public/events/[slug]/reimbursement/[token]", () => {
  it("submits via a conditional claim on PENDING and fires notification + email", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });

    const res = await POST(jsonReq(validBody), params());
    expect(res.status).toBe(200);

    const call = mockDb.speakerReimbursement.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "reimb1", status: "PENDING" });
    expect(call.data.status).toBe("SUBMITTED");
    expect(call.data.email).toBe("jane@example.com"); // Speaker.email, lowercased
    expect(call.data.submittedIp).toBe("127.0.0.1");
    // amounts rounded to 2dp before storage; the body's SPEAKER_FEE line is
    // dropped because this speaker has no organiser-agreed fee (Sep 3, 2026 —
    // see the "honorarium lock" block below).
    expect(call.data.claimLines).toEqual([{ item: "FLIGHT", currency: "USD", amount: 850.51 }]);

    expect(mockNotify).toHaveBeenCalledOnce();
    expect(mockSendEmail).toHaveBeenCalledOnce();
  });

  it("ignores a body-supplied email: the Speaker record's address is stored AND receives the receipt", async () => {
    // The lock (Sep 2, 2026). Before it, the form's email input was editable
    // and the route trusted it, so the holder of a token could retype the
    // address and redirect the confirmation, the one document that proves
    // what was claimed and when, to a mailbox the invite never went to. A
    // disabled input alone would be a browser-only rule; this pins the server.
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });

    const res = await POST(jsonReq({ ...validBody, email: "somebody-else@evil.example" }), params());
    expect(res.status).toBe(200);

    const stored = mockDb.speakerReimbursement.updateMany.mock.calls[0][0].data.email;
    expect(stored).toBe("jane@example.com");

    const sent = mockSendEmail.mock.calls[0][0];
    expect(sent.to).toEqual([{ email: "jane@example.com", name: expect.any(String) }]);
    expect(JSON.stringify(sent)).not.toContain("evil.example");
  });

  it("prefills the email from the Speaker record even when the saved snapshot disagrees", async () => {
    // A form submitted before the lock may have stored a retyped address.
    // The read-only field must show what the next submit will actually
    // write, so a stale snapshot is corrected rather than carried forward.
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      baseRow({ status: "PENDING", email: "retyped-before-the-lock@example.com" }),
    );
    const res = await GET(jsonReq(undefined), params());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.prefill.email).toBe("jane@example.com");
  });

  it("404s an unknown token", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(null);
    const res = await POST(jsonReq(validBody), params());
    expect(res.status).toBe(404);
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
  });

  it("logs a refused link with the address and a short hash of the token, never the token", async () => {
    const { apiLogger } = await import("@/lib/logger");
    // sha256("tok123") starts with these 8 hex characters.
    const link = createHash("sha256").update("tok123").digest("hex").slice(0, 8);
    const refusedWith = (stage: string) =>
      expect(apiLogger.warn).toHaveBeenCalledWith(
        { slug: "esh-monthly", ip: "127.0.0.1", link, stage },
        "reimbursement-public:invalid-token",
      );

    mockDb.speakerReimbursement.findUnique.mockResolvedValue(null);
    await POST(jsonReq(validBody), params());
    refusedWith("submit-load");
    await GET(jsonReq(undefined), params());
    refusedWith("load");

    mockDb.event.findFirst.mockResolvedValue(null);
    await POST(jsonReq(validBody), params());
    refusedWith("submit-load-org");
    await GET(jsonReq(undefined), params());
    refusedWith("load-org");

    expect(link).toMatch(/^[0-9a-f]{8}$/);
    expect(JSON.stringify(vi.mocked(apiLogger.warn).mock.calls)).not.toContain("tok123");
  });

  it("404s a valid token pasted under another event's slug", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    const res = await POST(jsonReq(validBody), params({ slug: "other-event" }));
    expect(res.status).toBe(404);
  });

  it("locks a SUBMITTED form with 409", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow({ status: "SUBMITTED" }));
    const res = await POST(jsonReq(validBody), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("ALREADY_SUBMITTED");
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
  });

  it("enforces the receipt rule — names the missing kinds", async () => {
    // Claims a hotel but only passport + flight receipt are uploaded.
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    const res = await POST(
      jsonReq({
        ...validBody,
        claimLines: [...validBody.claimLines, { item: "HOTEL", currency: "USD", amount: 400 }],
      }),
      params(),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("MISSING_DOCUMENTS");
    expect(body.missing).toEqual(["HOTEL_INVOICE"]);
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
  });

  it("returns 409 when the conditional claim loses a double-submit race", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 0 });
    const res = await POST(jsonReq(validBody), params());
    expect(res.status).toBe(409);
    expect(mockNotify).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("rejects a payload without the accepted declaration", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    const res = await POST(jsonReq({ ...validBody, declarationAccepted: false }), params());
    expect(res.status).toBe(400);
  });

  it("a mail blip never fails the committed submission", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });
    mockSendEmail.mockRejectedValueOnce(new Error("SES down"));
    const res = await POST(jsonReq(validBody), params());
    expect(res.status).toBe(200);
  });
});

describe("post-submission documents — append-only", () => {
  const pdfFile = {
    type: "application/pdf",
    size: 1234,
    name: "extra-receipt.pdf",
    arrayBuffer: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]).buffer,
  };
  const uploadReq = (kind = "FLIGHT_RECEIPT") =>
    ({
      headers: new Headers(),
      formData: async () => ({
        get: (k: string) => (k === "file" ? pdfFile : kind),
      }),
    }) as never;

  it("a SUBMITTED form still accepts an uploaded document, and audits it", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow({ status: "SUBMITTED" }));
    mockDb.speakerReimbursementDocument.create.mockResolvedValue({
      id: "d9",
      kind: "FLIGHT_RECEIPT",
      filename: "extra-receipt.pdf",
      size: 1234,
      createdAt: new Date(),
    });

    const res = await uploadDocPost(uploadReq(), params());
    expect(res.status).toBe(201);
    expect(mockDb.speakerReimbursementDocument.create).toHaveBeenCalledOnce();
    // The post-submission append changes what finance sees on a signed form —
    // it must leave an audit trail (shows on the speaker's Activity timeline).
    const audit = mockDb.auditLog.create.mock.calls[0]?.[0];
    expect(audit?.data.action).toBe("DOCUMENT_ADDED");
    expect(audit?.data.entityType).toBe("SPEAKER_REIMBURSEMENT");
    expect(audit?.data.changes.postSubmission).toBe(true);
  });

  it("a PENDING upload is NOT audited (covered by the submit audit)", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    mockDb.speakerReimbursementDocument.create.mockResolvedValue({
      id: "d9",
      kind: "FLIGHT_RECEIPT",
      filename: "extra-receipt.pdf",
      size: 1234,
      createdAt: new Date(),
    });
    const res = await uploadDocPost(uploadReq(), params());
    expect(res.status).toBe(201);
    expect(mockDb.auditLog.create).not.toHaveBeenCalled();
  });

  it("removal stays LOCKED after submission (409)", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow({ status: "SUBMITTED" }));
    const res = await uploadDocDelete({ headers: new Headers() } as never, params({ documentId: "d1" }));
    expect(res.status).toBe(409);
    expect(mockDb.speakerReimbursementDocument.delete).not.toHaveBeenCalled();
  });
});

describe("public /uploads catch-all — reimbursements prefix blocked", () => {
  it("403s any path under uploads/reimbursements/", async () => {
    const res = (await uploadsGet({} as never, {
      params: Promise.resolve({ path: ["reimbursements", "evt1", "passport.pdf"] }),
    } as never)) as unknown as { status: number };
    expect(res.status).toBe(403);
  });
});

// ── Honorarium lock (Sep 3, 2026) ─────────────────────────────────────
// The organiser agrees the fee on the Speaker row. The form renders it
// locked; the POST writes THAT value and ignores any SPEAKER_FEE the body
// carries; an unset fee shows as 0 and the speaker cannot add one.
const withFee = (over: Record<string, unknown> = {}) =>
  baseRow({
    speaker: { ...baseRow().speaker, honorariumAmount: "1500.00", honorariumCurrency: "USD" },
    ...over,
  });

describe("honorarium lock", () => {
  it("injects the organiser's fee first and ignores a body-supplied SPEAKER_FEE (logged)", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(withFee());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });

    const res = await POST(
      jsonReq({
        ...validBody,
        claimLines: [
          { item: "SPEAKER_FEE", currency: "AED", amount: 9999 },
          { item: "FLIGHT", currency: "USD", amount: 850.505 },
        ],
      }),
      params(),
    );
    expect(res.status).toBe(200);
    expect(mockDb.speakerReimbursement.updateMany.mock.calls[0][0].data.claimLines).toEqual([
      { item: "SPEAKER_FEE", currency: "USD", amount: 1500 },
      { item: "FLIGHT", currency: "USD", amount: 850.51 },
    ]);
    const { apiLogger } = await import("@/lib/logger");
    expect(apiLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ stage: "speaker-fee" }),
      "reimbursement-public:speaker-fee-in-body-ignored",
    );
  });

  it("an agreed fee with NO expenses submits on its own (only the passport is required)", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      withFee({ documents: [{ id: "d1", kind: "PASSPORT", filename: "p.pdf", size: 1, createdAt: new Date() }] }),
    );
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });

    const res = await POST(jsonReq({ ...validBody, claimLines: [] }), params());
    expect(res.status).toBe(200);
    expect(mockDb.speakerReimbursement.updateMany.mock.calls[0][0].data.claimLines).toEqual([
      { item: "SPEAKER_FEE", currency: "USD", amount: 1500 },
    ]);
  });

  it("no agreed fee and no expenses → 400 NOTHING_TO_CLAIM, nothing written", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());

    const res = await POST(
      jsonReq({ ...validBody, claimLines: [{ item: "SPEAKER_FEE", currency: "USD", amount: 1000 }] }),
      params(),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("NOTHING_TO_CLAIM");
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("GET exposes the agreed fee and strips a stale SPEAKER_FEE from the prefill", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      withFee({
        claimLines: [
          { item: "SPEAKER_FEE", currency: "USD", amount: 900 },
          { item: "HOTEL", currency: "AED", amount: 400 },
        ],
      }),
    );
    const res = await GET(jsonReq(undefined), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.honorarium).toEqual({ amount: 1500, currency: "USD" });
    expect(body.prefill.claimLines).toEqual([{ item: "HOTEL", currency: "AED", amount: 400 }]);
  });

  it("GET returns honorarium null when none is agreed or the currency is unsupported", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    expect((await (await GET(jsonReq(undefined), params())).json()).honorarium).toBeNull();

    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      baseRow({ speaker: { ...baseRow().speaker, honorariumAmount: "100.00", honorariumCurrency: "EUR" } }),
    );
    expect((await (await GET(jsonReq(undefined), params())).json()).honorarium).toBeNull();
  });
});

/** Event that offers only the given types (Sep 8, 2026). */
const offering = (keys: string[], over: Record<string, unknown> = {}) =>
  withFee({
    event: { ...baseRow().event, settings: { reimbursement: { claimItems: keys } } },
    ...over,
  });

describe("reimbursement types offered (Sep 8, 2026)", () => {
  it("GET carries allowedItems: all five by default, the event's list when set, the speaker's override first", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    expect((await (await GET(jsonReq(undefined), params())).json()).allowedItems).toEqual([
      "SPEAKER_FEE",
      "FLIGHT",
      "HOTEL",
      "TRANSPORT",
      "OTHER",
    ]);

    mockDb.speakerReimbursement.findUnique.mockResolvedValue(offering(["FLIGHT", "HOTEL"]));
    expect((await (await GET(jsonReq(undefined), params())).json()).allowedItems).toEqual(["FLIGHT", "HOTEL"]);

    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      offering(["FLIGHT", "HOTEL"], { speaker: { ...withFee().speaker, reimbursementClaimItems: ["OTHER"] } }),
    );
    expect((await (await GET(jsonReq(undefined), params())).json()).allowedItems).toEqual(["OTHER"]);
  });

  it("POST refuses a line of a type the speaker was not offered: 400 CLAIM_ITEM_NOT_OFFERED, nothing written", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(offering(["SPEAKER_FEE", "FLIGHT"]));
    const res = await POST(
      jsonReq({
        ...validBody,
        claimLines: [
          { item: "FLIGHT", currency: "USD", amount: 100 },
          { item: "HOTEL", currency: "USD", amount: 300 },
        ],
      }),
      params(),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("CLAIM_ITEM_NOT_OFFERED");
    expect(body.notOffered).toEqual(["HOTEL"]);
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
    const { apiLogger } = await import("@/lib/logger");
    expect(apiLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ notOffered: ["HOTEL"] }),
      "reimbursement-public:claim-item-not-offered",
    );
  });

  it("an agreed fee is NOT injected when Honorarium is not among the offered types", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(offering(["FLIGHT"]));
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });
    const res = await POST(
      jsonReq({ ...validBody, claimLines: [{ item: "FLIGHT", currency: "USD", amount: 100 }] }),
      params(),
    );
    expect(res.status).toBe(200);
    expect(mockDb.speakerReimbursement.updateMany.mock.calls[0][0].data.claimLines).toEqual([
      { item: "FLIGHT", currency: "USD", amount: 100 },
    ]);
  });

  it("GET does not prefill a saved line of a type the organiser has since withdrawn", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      offering(["FLIGHT"], {
        claimLines: [
          { item: "FLIGHT", currency: "USD", amount: 100 },
          { item: "HOTEL", currency: "AED", amount: 400 },
        ],
      }),
    );
    const body = await (await GET(jsonReq(undefined), params())).json();
    expect(body.allowedItems).toEqual(["FLIGHT"]);
    expect(body.prefill.claimLines).toEqual([{ item: "FLIGHT", currency: "USD", amount: 100 }]);
  });
});

describe("details on file from an earlier claim (Dec 1, 2026)", () => {
  const SUMMARY = {
    identity: { fullName: "JANE MARY DOE", nationality: "American", passportEnding: "567", passportCopyOnFile: true },
    bank: { beneficiaryName: "Jane Doe", bankName: "Chase Bank", accountEnding: "5678" },
    updatedAt: "2026-06-01T00:00:00.000Z",
  };
  const onFile = (over: Record<string, unknown> = {}) => ({
    summary: SUMMARY,
    identity: { fullName: "JANE MARY DOE", nationality: "American", passportNumber: "P1234567" },
    bank: { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678" },
    passport: { url: "/uploads/reimbursements/payee/org1/p.pdf", filename: "passport.pdf", mimeType: "application/pdf", size: 900 },
    country: "Canada",
    ...over,
  });
  /** A fee-only claim with nothing uploaded: what a returning speaker opens. */
  const freshClaim = (over: Record<string, unknown> = {}) =>
    baseRow({
      speaker: { ...baseRow().speaker, honorariumAmount: 1500, honorariumCurrency: "USD" },
      documents: [],
      ...over,
    });
  /** What the form sends when both parts come from the file: neither part is in the body. */
  const savedBody = {
    country: "United States",
    roleAtEvent: "Speaker",
    claimLines: [],
    signedName: "Jane Doe",
    declarationAccepted: true,
    useSavedIdentity: true,
    useSavedBank: true,
    savedDetailsVersion: SUMMARY.updatedAt,
  };

  it("GET gives an untouched claim the masked summary, and never the numbers", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(freshClaim());
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile());

    const body = await (await GET(jsonReq(undefined), params())).json();
    expect(body.savedDetails).toEqual(SUMMARY);
    // The claim itself goes to the service, which decides which parts it may use.
    expect(mockPayee.loadSavedDetailsForClaim).toHaveBeenCalledWith({
      organizationId: "org1",
      speaker: expect.objectContaining({ email: "jane@example.com" }),
      claim: expect.objectContaining({ status: "PENDING", passportNumber: null, bankDetails: null, identityFromFile: false, bankFromFile: false }),
    });
    const sent = JSON.stringify(body);
    expect(sent).not.toContain("P1234567");
    expect(sent).not.toContain("12345678");
    expect(sent).not.toContain("CHASUS33");
    expect(body.prefill.passportNumber).toBe("");
    expect(body.prefill.bankDetails).toBeNull();
    // The speaker record's country wins; the last claim's only fills a gap.
    expect(body.prefill.country).toBe("UAE");
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(freshClaim({ speaker: { ...freshClaim().speaker, country: null } }));
    expect((await (await GET(jsonReq(undefined), params())).json()).prefill.country).toBe("Canada");
  });

  it("GET of a SUBMITTED claim sends none of its passport or bank details back to the link (review of ba1a91f6c, H1)", async () => {
    // What a link holder gets by submitting with "use these" and reloading: nothing.
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      freshClaim({
        status: "SUBMITTED",
        fullName: "JANE MARY DOE",
        nationality: "American",
        passportNumber: "P1234567",
        bankDetails: { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678" },
        identityFromFile: true,
        bankFromFile: true,
      }),
    );
    const body = await (await GET(jsonReq(undefined), params())).json();
    expect(body.prefill.passportNumber).toBe("");
    expect(body.prefill.nationality).toBe("");
    expect(body.prefill.bankDetails).toBeNull();
    const sent = JSON.stringify(body);
    expect(sent).not.toContain("P1234567");
    expect(sent).not.toContain("12345678");
    expect(sent).not.toContain("CHASUS33");
  });

  it("GET of a submitted claim withholds them even when the speaker TYPED them: the page shows no form then", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      freshClaim({ status: "SUBMITTED", passportNumber: "P1234567", bankDetails: { bankName: "Chase Bank", accountNumber: "12345678" } }),
    );
    const sent = JSON.stringify(await (await GET(jsonReq(undefined), params())).json());
    expect(sent).not.toContain("P1234567");
    expect(sent).not.toContain("12345678");
  });

  it("GET of a REOPENED claim prefills what was typed on it, and never a part it took from the file", async () => {
    const typedBank = { beneficiaryName: "Jane Doe", bankName: "Emirates NBD", swift: "EBILAEAD", accountNumber: "99887766" };
    // Passport part came from the file, bank part was typed on this claim.
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      freshClaim({ fullName: "JANE MARY DOE", nationality: "American", passportNumber: "P1234567", bankDetails: typedBank, identityFromFile: true }),
    );
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile({ bank: null, summary: { ...SUMMARY, bank: null } }));

    const body = await (await GET(jsonReq(undefined), params())).json();
    expect(body.prefill.passportNumber).toBe("");
    expect(body.prefill.bankDetails).toEqual(typedBank);
    expect(body.savedDetails.identity.passportEnding).toBe("567");
    expect(JSON.stringify(body)).not.toContain("P1234567");

    // The other way round: bank from the file, passport typed.
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      freshClaim({ passportNumber: "P7777777", bankDetails: typedBank, bankFromFile: true }),
    );
    const other = await (await GET(jsonReq(undefined), params())).json();
    expect(other.prefill.passportNumber).toBe("P7777777");
    expect(other.prefill.bankDetails).toBeNull();
  });

  it("POST with both parts from the file stores the profile's values, attaches the passport copy and needs no upload", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(freshClaim());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile());
    mockPayee.attachSavedPassportToClaim.mockResolvedValue({
      ok: true,
      document: { id: "doc9", kind: "PASSPORT", filename: "passport.pdf", size: 900, url: "/uploads/reimbursements/evt1/x.pdf" },
    });

    const res = await POST(jsonReq(savedBody), params());
    expect(res.status).toBe(200);
    // The page is told which document was attached, never where it is stored.
    expect(await res.json()).toEqual({ ok: true, attachedDocument: { id: "doc9", kind: "PASSPORT", filename: "passport.pdf", size: 900 } });

    const data = mockDb.speakerReimbursement.updateMany.mock.calls[0][0].data;
    expect(data.fullName).toBe("JANE MARY DOE");
    expect(data.nationality).toBe("American");
    expect(data.passportNumber).toBe("P1234567");
    expect(data.bankDetails).toMatchObject({ beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678" });
    expect(data.claimLines).toEqual([{ item: "SPEAKER_FEE", currency: "USD", amount: 1500 }]);

    expect(mockPayee.attachSavedPassportToClaim).toHaveBeenCalledWith({
      organizationId: "org1",
      eventId: "evt1",
      reimbursementId: "reimb1",
      passport: onFile().passport,
    });
    // The copy is attached BEFORE the claim is taken: never a submitted claim without its passport.
    expect(mockPayee.attachSavedPassportToClaim.mock.invocationCallOrder[0]).toBeLessThan(
      mockDb.speakerReimbursement.updateMany.mock.invocationCallOrder[0],
    );
    expect(mockDb.auditLog.create.mock.calls[0][0].data.changes.savedDetails).toEqual({ identity: true, bank: true });
    // The claim remembers which parts came from the file: they are never sent back to the link.
    expect(data).toMatchObject({ identityFromFile: true, bankFromFile: true });
    // Nothing new was uploaded, so the passport copy on file stays as it is.
    expect(mockPayee.savePayeeProfileFromClaim).toHaveBeenCalledWith(expect.objectContaining({ newPassport: null, resubmission: false }));
  });

  it("POST is refused when the details on file changed since the form showed them: 409 SAVED_DETAILS_CHANGED, nothing written", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(freshClaim());
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile({ summary: { ...SUMMARY, updatedAt: "2026-07-07T00:00:00.000Z" } }));

    const res = await POST(jsonReq(savedBody), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("SAVED_DETAILS_CHANGED");
    expect(mockPayee.attachSavedPassportToClaim).not.toHaveBeenCalled();
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();

    // A submit that names no version is refused the same way.
    const { savedDetailsVersion: _version, ...unversioned } = savedBody;
    void _version;
    expect((await POST(jsonReq(unversioned), params())).status).toBe(409);
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
  });

  it("POST of a reopened claim tells the profile it is a resubmission", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow({ submittedAt: new Date("2026-06-01T00:00:00.000Z") }));
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });
    expect((await POST(jsonReq(validBody), params())).status).toBe(200);
    expect(mockPayee.savePayeeProfileFromClaim).toHaveBeenCalledWith(expect.objectContaining({ resubmission: true }));
    expect(mockDb.speakerReimbursement.updateMany.mock.calls[0][0].data).toMatchObject({ identityFromFile: false, bankFromFile: false });
  });

  it("POST may take one part from the file and the other from the form", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(freshClaim());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile());
    mockPayee.attachSavedPassportToClaim.mockResolvedValue({ ok: true, document: { id: "doc9", url: "/u" } });

    const newBank = { beneficiaryName: "Jane Doe", bankName: "Emirates NBD", swift: "EBILAEAD", iban: "AE070331234567890123456" };
    const res = await POST(jsonReq({ ...savedBody, useSavedBank: false, bankDetails: newBank }), params());
    expect(res.status).toBe(200);
    const data = mockDb.speakerReimbursement.updateMany.mock.calls[0][0].data;
    expect(data.passportNumber).toBe("P1234567");
    expect(data.bankDetails).toMatchObject({ bankName: "Emirates NBD", iban: "AE070331234567890123456" });
    expect(mockPayee.savePayeeProfileFromClaim).toHaveBeenCalledWith(
      expect.objectContaining({ bankDetails: expect.objectContaining({ bankName: "Emirates NBD" }) }),
    );
  });

  it("POST asking for details that are not on file is refused: 409 SAVED_DETAILS_UNAVAILABLE, nothing written", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(freshClaim());
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(null);

    const res = await POST(jsonReq(savedBody), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("SAVED_DETAILS_UNAVAILABLE");
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
    expect(mockPayee.savePayeeProfileFromClaim).not.toHaveBeenCalled();

    // The bank part alone missing is refused the same way.
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile({ bank: null }));
    expect((await POST(jsonReq(savedBody), params())).status).toBe(409);
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
  });

  it("POST using passport details on file that have NO copy still demands a passport upload", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(freshClaim());
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile({ passport: null }));

    const res = await POST(jsonReq(savedBody), params());
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "MISSING_DOCUMENTS", missing: ["PASSPORT"] });
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
  });

  it("POST does not attach the copy on file when the speaker uploaded a passport on this claim; that one becomes the copy on file", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(
      freshClaim({ documents: [{ id: "d1", kind: "PASSPORT", filename: "new.pdf", size: 5, createdAt: new Date() }] }),
    );
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile());
    const own = { url: "/uploads/reimbursements/evt1/new.pdf", filename: "new.pdf", mimeType: "application/pdf", size: 5 };
    mockDb.speakerReimbursementDocument.findFirst.mockResolvedValue(own);

    expect((await POST(jsonReq(savedBody), params())).status).toBe(200);
    expect(mockPayee.attachSavedPassportToClaim).not.toHaveBeenCalled();
    expect(mockPayee.savePayeeProfileFromClaim).toHaveBeenCalledWith(expect.objectContaining({ newPassport: own }));
  });

  it("POST is refused, and no claim is taken, when the copy on file cannot be attached", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(freshClaim());
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile());
    mockPayee.attachSavedPassportToClaim.mockResolvedValue({ ok: false, code: "PASSPORT_COPY_FAILED", message: "x" });

    const res = await POST(jsonReq(savedBody), params());
    expect(res.status).toBe(500);
    expect((await res.json()).code).toBe("PASSPORT_COPY_FAILED");
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
  });

  it("POST that loses the double-submit race takes back the copy it attached", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(freshClaim());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 0 });
    mockPayee.loadSavedDetailsForClaim.mockResolvedValue(onFile());
    const document = { id: "doc9", url: "/uploads/reimbursements/evt1/x.pdf" };
    mockPayee.attachSavedPassportToClaim.mockResolvedValue({ ok: true, document });

    expect((await POST(jsonReq(savedBody), params())).status).toBe(409);
    expect(mockPayee.discardAttachedPassport).toHaveBeenCalledWith(document);
    expect(mockPayee.savePayeeProfileFromClaim).not.toHaveBeenCalled();
  });

  it("an ordinary submit keeps what was typed for next time, with the passport uploaded on the claim", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });
    const own = { url: "/uploads/reimbursements/evt1/passport.pdf", filename: "passport.pdf", mimeType: "application/pdf", size: 1000 };
    mockDb.speakerReimbursementDocument.findFirst.mockResolvedValue(own);

    expect((await POST(jsonReq(validBody), params())).status).toBe(200);
    expect(mockPayee.loadSavedDetailsForClaim).not.toHaveBeenCalled();
    expect(mockPayee.savePayeeProfileFromClaim).toHaveBeenCalledWith({
      organizationId: "org1",
      email: "jane@example.com",
      reimbursementId: "reimb1",
      fullName: "Jane Doe",
      nationality: "American",
      passportNumber: "P1234567",
      country: "United States",
      bankDetails: expect.objectContaining({ bankName: "Chase Bank", accountNumber: "12345678", iban: null }),
      newPassport: own,
      resubmission: false,
    });
    expect(mockDb.auditLog.create.mock.calls[0][0].data.changes.savedDetails).toEqual({ identity: false, bank: false });
  });

  it("details that could not be kept never fail the claim", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });
    mockPayee.savePayeeProfileFromClaim.mockResolvedValue({ ok: false, code: "UNKNOWN", message: "x" });

    expect((await POST(jsonReq(validBody), params())).status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledOnce();
  });

  it("a part that is neither sent nor taken from the file is refused as invalid", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    const { bankDetails: _bank, ...noBank } = validBody;
    void _bank;
    expect((await POST(jsonReq(noBank), params())).status).toBe(400);
    const { passportNumber: _passport, ...noPassport } = validBody;
    void _passport;
    expect((await POST(jsonReq(noPassport), params())).status).toBe(400);
    expect(mockDb.speakerReimbursement.updateMany).not.toHaveBeenCalled();
  });
});

describe("stored encrypted (secret-fields.ts)", () => {
  const ENV = ["PII_ENCRYPTION_KEY", "PII_ENCRYPTION_WRITE"] as const;
  beforeEach(() => {
    process.env.PII_ENCRYPTION_KEY = "test-key-one";
    process.env.PII_ENCRYPTION_WRITE = "true";
  });
  afterEach(() => {
    for (const name of ENV) delete process.env[name];
  });

  it("a submit stores the passport number and bank details encrypted, and hands the profile the plain values to keep", async () => {
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow());
    mockDb.speakerReimbursement.updateMany.mockResolvedValue({ count: 1 });
    expect((await POST(jsonReq(validBody), params())).status).toBe(200);

    const data = mockDb.speakerReimbursement.updateMany.mock.calls[0][0].data;
    const stored = JSON.stringify({ passportNumber: data.passportNumber, bankDetails: data.bankDetails });
    expect(stored).toContain("enc:v1:");
    expect(stored).not.toContain("P1234567");
    expect(stored).not.toContain("12345678");
    expect(stored).not.toContain("CHASUS33");
    // The name and the claim lines stay readable: staff search and total by them.
    expect(data.fullName).toBe("Jane Doe");
    // The profile service encrypts for itself: it is given the values, not the stored form.
    expect(mockPayee.savePayeeProfileFromClaim).toHaveBeenCalledWith(
      expect.objectContaining({ passportNumber: "P1234567", bankDetails: expect.objectContaining({ accountNumber: "12345678" }) }),
    );
  });

  it("a reopened claim's typed details come back to the form decrypted", async () => {
    const { sealJson, sealText } = await import("@/lib/reimbursement/secret-fields");
    const typedBank = { beneficiaryName: "Jane Doe", bankName: "Chase Bank", swift: "CHASUS33", accountNumber: "12345678" };
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(baseRow({ passportNumber: sealText("P1234567"), bankDetails: sealJson(typedBank) }));
    const body = await (await GET(jsonReq(undefined), params())).json();
    expect(body.prefill.passportNumber).toBe("P1234567");
    expect(body.prefill.bankDetails).toEqual(typedBank);
  });

  it("a claim this machine cannot decrypt still counts as filled in, and sends the form nothing", async () => {
    const { sealJson, sealText } = await import("@/lib/reimbursement/secret-fields");
    const row = baseRow({ passportNumber: sealText("P1234567"), bankDetails: sealJson({ bankName: "Chase Bank" }) });
    delete process.env.PII_ENCRYPTION_KEY;
    mockDb.speakerReimbursement.findUnique.mockResolvedValue(row);

    const body = await (await GET(jsonReq(undefined), params())).json();
    expect(body.prefill.passportNumber).toBe("");
    expect(body.prefill.bankDetails).toEqual({});
    // Not a blank claim: the details on file are not offered over what was typed.
    expect(mockPayee.loadSavedDetailsForClaim).toHaveBeenCalledWith(
      expect.objectContaining({ claim: expect.objectContaining({ passportNumber: "", bankDetails: {} }) }),
    );
    expect(JSON.stringify(body)).not.toContain("enc:v1:");
  });
});
