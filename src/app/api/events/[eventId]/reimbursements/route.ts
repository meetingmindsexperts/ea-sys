/**
 * Speaker reimbursements — organizer list + invite creation.
 *
 *   GET  → all reimbursement rows for the event (speaker, status, totals,
 *          submitted data incl. bank details). `?export=csv` streams a CSV
 *          for finance (wire-processing fields included).
 *   POST → create invites for a set of the event's speakers (mints a token
 *          per speaker; a speaker who already has one is skipped, not
 *          errored — speakerId is unique).
 *
 * ACCESS: every handler (reads included) needs `reimbursements.manage` —
 * bank details + passport numbers are wire-transfer data, visible ONLY to
 * SUPER_ADMIN / ADMIN / ORGANIZER (owner decision, July 20 2026; see
 * `canManageReimbursements` in src/lib/reimbursement/constants.ts).
 * The event lookup is `gate.eventWhere`.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { findGatedEvent } from "@/lib/tenant/event-tenant";
import { runWithTenant } from "@/lib/tenant-context";
import { apiLogger } from "@/lib/logger";
import { recordExport } from "@/lib/audit-data-transfer";
import { requirePermission } from "@/lib/permissions/require-permission";
import { checkRateLimit } from "@/lib/security";
import { escapeCsvCell as csvCell } from "@/lib/csv-escape";
import { generateReimbursementToken } from "@/lib/reimbursement/server";
import {
  formatClaimTotals,
  formatHonorarium,
  readEventClaimItems,
  readHonorarium,
  type ClaimLine,
  type BankDetails,
} from "@/lib/reimbursement/constants";
import { claimForDisplay } from "@/lib/reimbursement/secret-fields";

type RouteParams = { params: Promise<{ eventId: string }> };

const createSchema = z.object({
  speakerIds: z.array(z.string().min(1).max(100)).min(1).max(200),
});

const LIST_SELECT = {
  id: true,
  speakerId: true,
  token: true,
  status: true,
  fullName: true,
  email: true,
  country: true,
  nationality: true,
  passportNumber: true,
  roleAtEvent: true,
  claimLines: true,
  bankDetails: true,
  signedName: true,
  submittedAt: true,
  createdAt: true,
  speaker: {
    select: {
      id: true,
      title: true,
      firstName: true,
      lastName: true,
      email: true,
      // The organiser-agreed fee — this list is already inside the
      // reimbursement boundary, so it is returned as-is (console + card).
      honorariumAmount: true,
      honorariumCurrency: true,
      // Per-speaker offered types (null = the event default), Sep 8, 2026.
      reimbursementClaimItems: true,
    },
  },
  documents: {
    select: { id: true, kind: true, filename: true, size: true, createdAt: true },
    orderBy: { createdAt: "asc" as const },
  },
} as const;

export async function GET(req: Request, { params }: RouteParams) {
  try {
    const [session, { eventId }] = await Promise.all([auth(), params]);
    if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    // Read-gate too: this payload carries passport numbers, bank details and
    // the impersonation token (the copy-link button needs it).
    const gate = requirePermission(session, "reimbursements.manage", { route: "events/[eventId]/reimbursements:GET", eventId });
    if (!gate.ok) return gate.response;

    const event = await findGatedEvent(gate, {
      select: { id: true, organizationId: true, settings: true },
    });
    if (!event) {
      apiLogger.warn({ eventId, userId: session.user.id }, "reimbursements:list-event-not-found");
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const url = new URL(req.url);
    // ?speakerId= narrows to one speaker's row — used by the speaker-profile
    // Reimbursement card (same staff gate as the full list).
    const speakerIdFilter = url.searchParams.get("speakerId");
    // Tenancy (Domain #17): swept read in the RESOURCE org —
    // gate.eventWhere serves org-null SUPER_ADMIN, so session-org
    // would fail-close for them.
    const stored = await runWithTenant(event.organizationId, () =>
      db.speakerReimbursement.findMany({
        where: { eventId, ...(speakerIdFilter ? { speakerId: speakerIdFilter } : {}) },
        // Invites made together share a createdAt, and the database returns
        // ties in whatever order the rows lie on disk, which a rewrite of
        // them (the encryption conversion) changes. The id settles it.
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: LIST_SELECT,
      }),
    );
    // The passport number and bank details are encrypted where they are
    // stored: opened here for the console and the CSV (secret-fields.ts).
    const reimbursements = stored.map(claimForDisplay);
    if (url.searchParams.get("export") === "csv") {
      // A bulk extraction of wire-transfer PII must leave a trace of who
      // pulled it and when (same rule as the RSVP roster export).
      apiLogger.info(
        { eventId, userId: session.user.id, rowCount: reimbursements.length },
        "reimbursements:csv-exported",
      );
      const header = [
        "Speaker",
        "Email",
        "Honorarium",
        "Status",
        "Submitted At",
        "Full Name (passport)",
        "Nationality",
        "Passport Number",
        "Role at Event",
        "Claim Lines",
        "Totals",
        "Beneficiary Name",
        "Bank Name",
        "Bank Country",
        "Account Number",
        "IBAN",
        "SWIFT",
        "Routing Number",
        "Sort Code",
        "Intermediary Bank",
        "Signed Name",
      ];
      const rows = reimbursements.map((r) => {
        const lines = (r.claimLines as ClaimLine[] | null) ?? [];
        const bank = (r.bankDetails as BankDetails | null) ?? null;
        return [
          `${r.speaker.firstName} ${r.speaker.lastName}`,
          r.email ?? r.speaker.email,
          formatHonorarium(readHonorarium(r.speaker)),
          r.status,
          r.submittedAt ? r.submittedAt.toISOString() : "",
          r.fullName ?? "",
          r.nationality ?? "",
          r.passportNumber ?? "",
          r.roleAtEvent ?? "",
          lines.map((l) => `${l.item} ${l.currency} ${l.amount}`).join("; "),
          formatClaimTotals(lines),
          bank?.beneficiaryName ?? "",
          bank?.bankName ?? "",
          bank?.bankCountry ?? "",
          bank?.accountNumber ?? "",
          bank?.iban ?? "",
          bank?.swift ?? "",
          bank?.routingNumber ?? "",
          bank?.sortCode ?? "",
          bank?.intermediaryBank ?? "",
          r.signedName ?? "",
        ];
      });
      const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
      // Passport + bank details leaving the building — this belongs in the
      // durable audit trail, not only in the (manually clearable) pino log.
      recordExport(req, {
        entityType: "SpeakerReimbursement",
        eventId,
        organizationId: session.user.organizationId,
        userId: session.user.id,
        role: session.user.role,
        rowCount: reimbursements.length,
        format: "csv",
        ...(speakerIdFilter ? { filters: { speakerId: speakerIdFilter } } : {}),
      });
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="speaker-reimbursements-${eventId}.csv"`,
        },
      });
    }

    // The event default rides along so the console and the speaker card can
    // show "uses the event default (Flights, Hotel)" without a second fetch.
    return NextResponse.json({ reimbursements, eventClaimItems: readEventClaimItems(event.settings) });
  } catch (err) {
    apiLogger.error({ err }, "reimbursements:list-failed");
    return NextResponse.json({ error: "Failed to load reimbursements" }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const [session, { eventId }, body] = await Promise.all([
      auth(),
      params,
      req.json().catch(() => null),
    ]);
    if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const gate = requirePermission(session, "reimbursements.manage", { route: "events/[eventId]/reimbursements:POST", eventId });
    if (!gate.ok) return gate.response;

    const { allowed, retryAfterSeconds } = checkRateLimit({
      key: `reimbursements-add:${eventId}`,
      limit: 30,
      windowMs: 3600_000,
    });
    if (!allowed) {
      apiLogger.warn({ eventId, userId: session.user.id }, "reimbursements:add-rate-limited");
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
      );
    }

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      apiLogger.warn({ errors: parsed.error.flatten(), eventId }, "reimbursements:add-validation-failed");
      return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
    }

    const event = await findGatedEvent(gate, {
      select: { id: true, organizationId: true },
    });
    if (!event) {
      apiLogger.warn({ eventId, userId: session.user.id }, "reimbursements:add-event-not-found");
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Tenancy (Domain #17): the Speaker read + reimbursement dedup/createMany
    // are all on swept tables — run in the resource org, rows stamped.
    const { created, validIds, toCreate } = await runWithTenant(event.organizationId, async () => {
    // Only THIS event's speakers — a foreign speakerId is silently dropped
    // (it can't be acted on, and reporting it would leak existence).
    const speakers = await db.speaker.findMany({
      where: { eventId, id: { in: parsed.data.speakerIds } },
      select: { id: true },
    });
    const validIds = speakers.map((s) => s.id);

    const existing = await db.speakerReimbursement.findMany({
      where: { speakerId: { in: validIds } },
      select: { speakerId: true },
    });
    const already = new Set(existing.map((e) => e.speakerId));
    const toCreate = validIds.filter((id) => !already.has(id));

    let created = 0;
    if (toCreate.length > 0) {
      // skipDuplicates + reading the DB's actual count: a row that lost a
      // race to a concurrent add (unique speakerId) is dropped silently, so
      // this is the honest number.
      const result = await db.speakerReimbursement.createMany({
        data: toCreate.map((speakerId) => ({
          eventId,
          organizationId: event.organizationId, // tenancy (Domain #17)
          speakerId,
          token: generateReimbursementToken(),
          createdById: session.user.id,
        })),
        skipDuplicates: true,
      });
      created = result.count;
    }
    return { created, validIds, toCreate };
    });

    db.auditLog
      .create({
        data: {
          eventId,
          userId: session.user.id,
          action: "CREATE",
          entityType: "SPEAKER_REIMBURSEMENT",
          entityId: `bulk:${created}`,
          changes: {
            created,
            skippedExisting: validIds.length - toCreate.length,
            droppedForeign: parsed.data.speakerIds.length - validIds.length,
            bulk: true,
          },
        },
      })
      .catch((err) => apiLogger.error({ err }, "reimbursements:audit-failed"));

    apiLogger.info(
      { eventId, userId: session.user.id, created, skipped: validIds.length - toCreate.length },
      "reimbursements:invites-created",
    );
    return NextResponse.json(
      { created, skipped: validIds.length - toCreate.length },
      { status: 201 },
    );
  } catch (err) {
    apiLogger.error({ err }, "reimbursements:add-failed");
    return NextResponse.json({ error: "Failed to create reimbursement invites" }, { status: 500 });
  }
}
