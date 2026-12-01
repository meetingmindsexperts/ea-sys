/**
 * Public speaker-reimbursement form — tokenized load + submit (no login).
 *
 *   GET  /api/public/events/[slug]/reimbursement/[token]
 *     → validates the token, asserts it belongs to the URL's event, returns
 *       event branding + prefill (saved snapshot if any, else the Speaker
 *       record) + uploaded documents + status. A claim not yet filled in
 *       also gets `savedDetails`: the MASKED summary of the payment details
 *       this person gave on an earlier claim (Dec 1, 2026), never the numbers.
 *
 *   POST /api/public/events/[slug]/reimbursement/[token]
 *     → the full submission (sections B + C + D + F). Enforces the paper
 *       form's receipt rule server-side: passport copy always required,
 *       plus the matching receipt for every claimed expense type. A
 *       SUBMITTED form is LOCKED (409) until an organizer reopens it; the
 *       status flip is a conditional claim so double-submits can't race.
 *       On success: audit (with IP, the agreement-acceptance shape), admin
 *       notification, and a branded confirmation email to the speaker —
 *       both failure-isolated. The passport part and the bank part may each
 *       be taken from the details on file (`useSavedIdentity`, `useSavedBank`):
 *       the server copies them in, and what was submitted is kept for the
 *       person's next claim (src/services/payee-profile-service.ts).
 *
 * Rate-limited per IP + per token. Every rejection logs `{ slug, stage }`.
 */
import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { apiLogger } from "@/lib/logger";
import { checkRateLimit, getClientIp } from "@/lib/security";
import { notifyEventAdmins } from "@/lib/notifications";
import {
  claimItemLabel,
  allowedClaimItems,
  effectiveClaimLines,
  formatHonorarium,
  missingDocumentKinds,
  readHonorarium,
  reimbursementSubmitInputSchema,
  storedBankDetails,
  formatClaimTotals,
  type ClaimLine,
} from "@/lib/reimbursement/constants";
import { loadReimbursementForSlug, resolveReimbursementEventOrg } from "@/lib/reimbursement/server";
import { sealJson, sealText } from "@/lib/reimbursement/secret-fields";
import { runWithTenant } from "@/lib/tenant-context";
import {
  attachSavedPassportToClaim,
  discardAttachedPassport,
  type AttachedPassport,
  loadSavedDetailsForClaim,
  savePayeeProfileFromClaim,
} from "@/services/payee-profile-service";
import { escapeHtml } from "@/lib/html";
import {
  brandingCc,
  brandingFrom,
  getEventTemplate,
  renderAndWrap,
  sendEmail,
} from "@/lib/email";

type RouteParams = { params: Promise<{ slug: string; token: string }> };

/** A refused link in the log, never the link itself: the first 8 hex
 *  characters of its SHA-256. The same tag from many addresses is one stale
 *  link being opened; many tags from one address is guessing. */
function tokenTag(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 8);
}

export async function GET(req: Request, { params }: RouteParams) {
  try {
    const { slug, token } = await params;
    const ip = getClientIp(req);
    const { allowed, retryAfterSeconds } = checkRateLimit({
      key: `reimb-load:${ip}`,
      limit: 120,
      windowMs: 3600_000,
    });
    if (!allowed) {
      apiLogger.warn({ slug, ip, stage: "load" }, "reimbursement-public:rate-limited");
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
      );
    }

    // Tenancy (Domain #17): resolve the tenant org from the Event by
    // host+slug FIRST — the swept token lookup below fail-closes without it.
    const org = await resolveReimbursementEventOrg(req, slug);
    if (!org) {
      apiLogger.warn({ slug, ip, link: tokenTag(token), stage: "load-org" }, "reimbursement-public:invalid-token");
      return NextResponse.json({ error: "This reimbursement link is invalid." }, { status: 404 });
    }
    return await runWithTenant(org, async () => {
    const row = await loadReimbursementForSlug(req, slug, token);
    if (!row) {
      apiLogger.warn({ slug, ip, link: tokenTag(token), stage: "load" }, "reimbursement-public:invalid-token");
      return NextResponse.json({ error: "This reimbursement link is invalid." }, { status: 404 });
    }

    // The types this speaker may claim (Sep 8, 2026): the form renders only
    // these, the POST refuses any other kind, and the prefill below follows it.
    const allowedItems = allowedClaimItems({
      eventSettings: row.event.settings,
      speakerClaimItems: row.speaker.reimbursementClaimItems,
    });
    // Details on file from an earlier claim: the service decides which parts
    // this claim may use (a part not yet typed into it, or one it took from
    // the file before), and the POST asks it the same question.
    const saved = await loadSavedDetailsForClaim({
      organizationId: row.event.organizationId,
      speaker: row.speaker,
      claim: row,
    });
    // What the link may be sent back of a claim's own answers (review of
    // ba1a91f6c). A submitted claim shows no form, so nothing; and a part the
    // claim took from the file was never typed on this link, so never that.
    const locked = row.status === "SUBMITTED";
    const withholdIdentity = locked || row.identityFromFile;
    const withholdBank = locked || row.bankFromFile;
    return NextResponse.json({
      savedDetails: saved?.summary ?? null,
      event: {
        slug: row.event.slug,
        name: row.event.name,
        bannerImage: row.event.bannerImage,
        bannerImageMobile: row.event.bannerImageMobile,
        startDate: row.event.startDate,
        endDate: row.event.endDate,
        timezone: row.event.timezone,
        eventType: row.event.eventType,
        venue: row.event.venue,
        city: row.event.city,
        organizationName: row.event.organization?.name ?? null,
      },
      status: row.status,
      submittedAt: row.submittedAt,
      // The organiser-agreed fee (Sep 3, 2026): rendered LOCKED on the form.
      // Null when none is agreed — the form shows 0 and offers no input.
      honorarium: readHonorarium(row.speaker),
      // The types this speaker may claim (Sep 8, 2026): the form renders only
      // these, and the POST refuses any other kind.
      allowedItems,
      // Prefill: the saved snapshot wins (reopened edits resume where the
      // speaker left off); else seed from the Speaker record.
      prefill: {
        fullName: row.fullName ?? `${row.speaker.firstName} ${row.speaker.lastName}`.trim(),
        designation: row.designation ?? row.speaker.jobTitle ?? "",
        institution: row.institution ?? row.speaker.organization ?? "",
        // The last claim's country only fills a gap the speaker record leaves.
        country: row.country ?? row.speaker.country ?? saved?.country ?? "",
        // Always the Speaker record, never the saved snapshot: the form
        // shows it read-only and the POST writes exactly this value, so a
        // pre-lock submission that stored a divergent address is corrected
        // on the next submit rather than carried forward.
        email: row.speaker.email,
        phone: row.phone ?? row.speaker.phone ?? "",
        nationality: locked ? "" : (row.nationality ?? ""),
        passportNumber: withholdIdentity ? "" : (row.passportNumber ?? ""),
        roleAtEvent: row.roleAtEvent ?? "",
        // Expense lines only. A snapshot saved before the fee lock may
        // carry a speaker-typed SPEAKER_FEE line; the organiser's figure
        // (`honorarium` above) is the only fee, so it is never re-offered.
        // A line of a type the organiser has since withdrawn is not
        // re-offered either: the POST would refuse it (CLAIM_ITEM_NOT_OFFERED).
        claimLines: ((row.claimLines as ClaimLine[] | null) ?? []).filter(
          (l) => l.item !== "SPEAKER_FEE" && (allowedItems as readonly string[]).includes(l.item),
        ),
        bankDetails: withholdBank ? null : (row.bankDetails ?? null),
        signedName: row.signedName ?? "",
      },
      documents: row.documents,
    });
    });
  } catch (err) {
    apiLogger.error({ err }, "reimbursement-public:load-failed");
    return NextResponse.json({ error: "Failed to load the reimbursement form" }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug, token } = await params;
    const ip = getClientIp(req);
    // Generous per-IP ceiling (venue NAT) + a tight per-token bucket.
    const ipLimit = checkRateLimit({ key: `reimb-submit:${ip}`, limit: 60, windowMs: 3600_000 });
    const tokenLimit = checkRateLimit({
      key: `reimb-submit-token:${token.slice(0, 16)}`,
      limit: 15,
      windowMs: 3600_000,
    });
    if (!ipLimit.allowed || !tokenLimit.allowed) {
      const retryAfterSeconds = Math.max(
        ipLimit.retryAfterSeconds ?? 0,
        tokenLimit.retryAfterSeconds ?? 0,
      );
      apiLogger.warn({ slug, ip, stage: "submit" }, "reimbursement-public:rate-limited");
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = reimbursementSubmitInputSchema.safeParse(body);
    if (!parsed.success) {
      apiLogger.warn(
        { slug, stage: "validate", errors: parsed.error.flatten() },
        "reimbursement-public:submit-invalid",
      );
      return NextResponse.json(
        { error: "Invalid input", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    // Tenancy (Domain #17): org bootstrap first (see GET) — the swept token
    // read + the conditional-claim updateMany below run on this org's lane.
    const org = await resolveReimbursementEventOrg(req, slug);
    if (!org) {
      apiLogger.warn({ slug, ip, link: tokenTag(token), stage: "submit-load-org" }, "reimbursement-public:invalid-token");
      return NextResponse.json({ error: "This reimbursement link is invalid." }, { status: 404 });
    }
    return await runWithTenant(org, async () => {
    const row = await loadReimbursementForSlug(req, slug, token);
    if (!row) {
      apiLogger.warn({ slug, ip, link: tokenTag(token), stage: "submit-load" }, "reimbursement-public:invalid-token");
      return NextResponse.json({ error: "This reimbursement link is invalid." }, { status: 404 });
    }
    if (row.status === "SUBMITTED") {
      apiLogger.warn({ slug, reimbursementId: row.id, stage: "locked" }, "reimbursement-public:already-submitted");
      return NextResponse.json(
        {
          error:
            "This form has already been submitted. Contact the organizing team if you need to make a change.",
          code: "ALREADY_SUBMITTED",
        },
        { status: 409 },
      );
    }

    const d = parsed.data;
    // The fee is the organiser's figure or nothing (Sep 3, 2026): the form
    // renders the "Honorarium / Speaker Fee" line LOCKED, so a SPEAKER_FEE
    // line arriving here is a pre-lock tab or a crafted request. It is
    // dropped, never honoured, and the agreed figure is injected from the
    // Speaker row — the same shape as the email lock above.
    const honorarium = readHonorarium(row.speaker);
    if (d.claimLines.some((l) => l.item === "SPEAKER_FEE")) {
      apiLogger.warn(
        { slug, reimbursementId: row.id, stage: "speaker-fee" },
        "reimbursement-public:speaker-fee-in-body-ignored",
      );
    }
    // Only the types this speaker was offered (Sep 8, 2026). A line of any
    // other kind is refused, not trimmed: a form left open across an
    // organiser's change, or a crafted request, gets an answer it can act on.
    const allowedItems = allowedClaimItems({
      eventSettings: row.event.settings,
      speakerClaimItems: row.speaker.reimbursementClaimItems,
    });
    const notOffered = d.claimLines
      .map((l) => l.item)
      .filter((item) => item !== "SPEAKER_FEE" && !(allowedItems as readonly string[]).includes(item));
    if (notOffered.length > 0) {
      apiLogger.warn(
        { slug, reimbursementId: row.id, notOffered, allowedItems, stage: "claim-items" },
        "reimbursement-public:claim-item-not-offered",
      );
      return NextResponse.json(
        {
          error: "One of the expense types you selected is not offered for your reimbursement. Please reload the form.",
          code: "CLAIM_ITEM_NOT_OFFERED",
          notOffered,
        },
        { status: 400 },
      );
    }
    const claimLines: ClaimLine[] = effectiveClaimLines(
      honorarium,
      d.claimLines.map((l) => ({
        item: l.item,
        currency: l.currency,
        amount: Math.round(l.amount * 100) / 100,
      })),
      allowedItems,
    );
    if (claimLines.length === 0) {
      apiLogger.warn(
        { slug, reimbursementId: row.id, stage: "nothing-to-claim" },
        "reimbursement-public:nothing-to-claim",
      );
      return NextResponse.json(
        {
          error:
            "There is nothing to claim yet: no expenses were selected and no honorarium has been agreed for you.",
          code: "NOTHING_TO_CLAIM",
        },
        { status: 400 },
      );
    }

    // "Use the details on file" (Dec 1, 2026): asked of the same function the
    // form's GET asks, so a submit can never use what the form did not offer.
    const saved =
      d.useSavedIdentity || d.useSavedBank
        ? await loadSavedDetailsForClaim({ organizationId: row.event.organizationId, speaker: row.speaker, claim: row })
        : null;
    // The person agreed to the details the form SHOWED ("account ending
    // 4321"). If the file changed since, they are asked again.
    if (saved && d.savedDetailsVersion !== saved.summary.updatedAt) {
      apiLogger.warn({ slug, reimbursementId: row.id, stage: "saved-details-changed" }, "reimbursement-public:saved-details-changed");
      return NextResponse.json(
        {
          error: "The details we have on file changed since this page was opened. Please reload the page and check them.",
          code: "SAVED_DETAILS_CHANGED",
        },
        { status: 409 },
      );
    }
    const identity = d.useSavedIdentity
      ? saved?.identity
      : { fullName: (d.fullName ?? "").trim(), nationality: (d.nationality ?? "").trim(), passportNumber: (d.passportNumber ?? "").trim() };
    const bank = d.useSavedBank ? saved?.bank : d.bankDetails;
    if (!identity || !bank) {
      apiLogger.warn(
        { slug, reimbursementId: row.id, useSavedIdentity: !!d.useSavedIdentity, useSavedBank: !!d.useSavedBank, stage: "saved-details" },
        "reimbursement-public:saved-details-unavailable",
      );
      return NextResponse.json(
        {
          error: "The details we had on file are no longer available. Please enter them and submit again.",
          code: "SAVED_DETAILS_UNAVAILABLE",
        },
        { status: 409 },
      );
    }

    // The paper form's rule, enforced: "Expenses without receipts cannot be
    // processed" — passport copy always, plus each claimed item's receipt.
    // A passport copy on file covers the passport when the passport details
    // on file are the ones being used.
    const savedPassport = d.useSavedIdentity ? (saved?.passport ?? null) : null;
    const hasOwnPassport = row.documents.some((doc) => doc.kind === "PASSPORT");
    const uploadedKinds = [...row.documents.map((doc) => doc.kind), ...(savedPassport ? ["PASSPORT"] : [])];
    const missing = missingDocumentKinds(claimLines, uploadedKinds);
    if (missing.length > 0) {
      apiLogger.warn(
        { slug, reimbursementId: row.id, missing, stage: "documents" },
        "reimbursement-public:missing-documents",
      );
      return NextResponse.json(
        { error: "Required documents are missing.", code: "MISSING_DOCUMENTS", missing },
        { status: 400 },
      );
    }

    // Empty-string optionals → null so the stored snapshot is clean.
    const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
    const bankDetails = storedBankDetails(bank);

    // The passport copy uploaded ON this claim, if any: it becomes the copy
    // on file once the claim is in. Read before one is attached from the file.
    const ownPassport = hasOwnPassport
      ? await db.speakerReimbursementDocument.findFirst({
          where: { reimbursementId: row.id, kind: "PASSPORT" },
          orderBy: { createdAt: "desc" },
          select: { url: true, filename: true, mimeType: true, size: true },
        })
      : null;
    // A claim using the passport on file gets its own copy of it, so finance
    // finds the passport on the claim like on any other. Before the claim is
    // taken: a claim must never be submitted without its passport.
    let attached: AttachedPassport | null = null;
    if (savedPassport && !hasOwnPassport) {
      const copy = await attachSavedPassportToClaim({
        organizationId: row.event.organizationId,
        eventId: row.eventId,
        reimbursementId: row.id,
        passport: savedPassport,
      });
      if (!copy.ok) {
        apiLogger.error({ slug, reimbursementId: row.id, code: copy.code, stage: "saved-passport" }, "reimbursement-public:saved-passport-not-attached");
        return NextResponse.json(
          {
            error: "We could not attach the passport copy we have on file. Please upload a copy and submit again.",
            code: copy.code,
          },
          { status: 500 },
        );
      }
      attached = copy.document;
    }

    // Conditional claim on PENDING: a double-click / two-tab race submits
    // exactly once — the loser lands in the count===0 branch.
    const { count } = await db.speakerReimbursement.updateMany({
      where: { id: row.id, status: "PENDING" },
      data: {
        status: "SUBMITTED",
        fullName: identity.fullName,
        designation: opt(d.designation),
        institution: opt(d.institution),
        country: d.country.trim(),
        // From the Speaker row, not the body. The snapshot semantics are
        // kept (a later Change Email does not rewrite what was signed), but
        // what gets snapshotted is the canonical address, not user input.
        email: row.speaker.email.trim().toLowerCase(),
        phone: opt(d.phone),
        nationality: identity.nationality,
        // Stored through secret-fields.ts: encrypted once the switch is on.
        passportNumber: sealText(identity.passportNumber),
        roleAtEvent: d.roleAtEvent.trim(),
        claimLines,
        bankDetails: sealJson(bankDetails),
        signedName: d.signedName.trim(),
        submittedAt: new Date(),
        submittedIp: ip,
        // A part taken from the file is never sent back to this link.
        identityFromFile: !!d.useSavedIdentity,
        bankFromFile: !!d.useSavedBank,
      },
    });
    if (count === 0) {
      // The winner attached its own copy; this one belongs to no submission.
      if (attached) await discardAttachedPassport(attached);
      apiLogger.warn({ slug, reimbursementId: row.id, stage: "claim-lost" }, "reimbursement-public:submit-race-lost");
      return NextResponse.json(
        { error: "This form has already been submitted.", code: "ALREADY_SUBMITTED" },
        { status: 409 },
      );
    }

    // Audit with IP — an externally-meaningful token-based write, same shape
    // as the speaker-agreement acceptance trail. Fire-and-forget.
    db.auditLog
      .create({
        data: {
          eventId: row.eventId,
          userId: null,
          action: "SUBMIT",
          entityType: "SPEAKER_REIMBURSEMENT",
          entityId: row.id,
          changes: {
            actor: "SPEAKER",
            speakerId: row.speaker.id,
            signedName: d.signedName.trim(),
            claimLines,
            totals: formatClaimTotals(claimLines),
            documents: uploadedKinds,
            // Which parts came from the details on file rather than the form.
            savedDetails: { identity: !!d.useSavedIdentity, bank: !!d.useSavedBank },
            ip,
          },
          ipAddress: ip,
        },
      })
      .catch((err) => apiLogger.error({ err, reimbursementId: row.id }, "reimbursement-public:audit-failed"));

    // Kept for the person's next claim. Never fails this one: the service
    // logs its own failure and the claim is already committed.
    await savePayeeProfileFromClaim({
      organizationId: row.event.organizationId,
      email: row.speaker.email,
      reimbursementId: row.id,
      fullName: identity.fullName,
      nationality: identity.nationality,
      passportNumber: identity.passportNumber,
      country: d.country.trim(),
      bankDetails,
      newPassport: ownPassport,
      // Submitted before and reopened: its details are as old as the claim.
      resubmission: row.submittedAt != null,
    });

    const speakerDisplayName = identity.fullName;
    const totals = formatClaimTotals(claimLines) || "None";

    // In-app notification for the org's admins/organizers (failure-isolated
    // inside the helper).
    notifyEventAdmins(row.eventId, {
      type: "PAYMENT",
      title: "Reimbursement form submitted",
      message: `${speakerDisplayName} submitted a reimbursement claim (${totals}) for ${row.event.name}.`,
      link: `/events/${row.eventId}/reimbursements`,
    }).catch((err) =>
      apiLogger.error({ err, reimbursementId: row.id }, "reimbursement-public:notify-failed"),
    );

    // Confirmation email to the speaker — their receipt of submission (the
    // declaration promises processing within 45 days of receipt, so the
    // timestamped email matters). Failure-isolated: the submission is
    // already committed and must never 500 because of a mail blip.
    try {
      const tpl = await getEventTemplate(row.eventId, "speaker-reimbursement-received");
      if (tpl) {
        const claimSummary = `<table style="width:100%;border-collapse:collapse;margin:12px 0;">${claimLines
          .map(
            (l) =>
              `<tr><td style="padding:6px 0;color:#6b7280;">${escapeHtml(claimItemLabel(l.item))}</td><td style="padding:6px 0;text-align:right;font-weight:500;">${escapeHtml(`${l.currency} ${l.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}</td></tr>`,
          )
          .join("")}<tr><td style="padding:8px 0;border-top:1px solid #e5e7eb;font-weight:600;">Total</td><td style="padding:8px 0;border-top:1px solid #e5e7eb;text-align:right;font-weight:600;">${escapeHtml(totals)}</td></tr></table>`;
        const branding = tpl.branding;
        const rendered = renderAndWrap(
          { subject: tpl.subject, htmlContent: tpl.htmlContent, textContent: tpl.textContent },
          {
            firstName: row.speaker.firstName,
            speakerName: speakerDisplayName,
            eventName: row.event.name,
            claimSummary,
            claimSummaryText: claimLines
              .map((l) => `${claimItemLabel(l.item)}: ${l.currency} ${l.amount.toFixed(2)}`)
              .join("\n"),
            // The agreed fee as its own token too, so the receipt template can
            // name it outside the claim table ("0.00" when none is agreed).
            honorarium: formatHonorarium(honorarium),
            organizerName: row.event.organization?.name ?? "The organizing team",
          },
          branding,
          new Set(["claimSummary"]),
        );
        // The receipt goes to the address the link went to. A body-supplied
        // address here would let the person holding the token redirect the
        // one document that proves what they claimed and when.
        const recipient = row.speaker.email.trim().toLowerCase();
        await sendEmail({
          to: [{ email: recipient, name: speakerDisplayName }],
          cc: brandingCc(branding, [{ email: recipient }]),
          from: brandingFrom(branding),
          subject: rendered.subject,
          htmlContent: rendered.htmlContent,
          textContent: rendered.textContent,
          logContext: {
            // organizationId from the event (no session on a public route) —
            // without it the row is filtered out of the Email History card.
            organizationId: row.event.organizationId,
            eventId: row.eventId,
            entityType: "SPEAKER",
            entityId: row.speaker.id,
            templateSlug: "speaker-reimbursement-received",
          },
        });
      } else {
        apiLogger.error({ eventId: row.eventId }, "reimbursement-public:received-template-missing");
      }
    } catch (err) {
      apiLogger.error({ err, reimbursementId: row.id }, "reimbursement-public:confirmation-email-failed");
    }

    apiLogger.info({ slug, reimbursementId: row.id, totals }, "reimbursement-public:submitted");
    // The passport copy taken from the file, so the page can list it with the
    // claim's other documents. Never its stored path.
    const attachedDocument = attached && { id: attached.id, kind: attached.kind, filename: attached.filename, size: attached.size };
    return NextResponse.json({ ok: true, attachedDocument });
    });
  } catch (err) {
    apiLogger.error({ err }, "reimbursement-public:submit-failed");
    return NextResponse.json({ error: "Failed to submit the form" }, { status: 500 });
  }
}
