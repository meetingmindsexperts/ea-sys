import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolveRequestOrgId } from "@/lib/tenant/resolver";
import { runWithTenantLane } from "@/lib/tenant-lane";
import { apiLogger } from "@/lib/logger";
import { checkRateLimit, getClientIp } from "@/lib/security";
import { loadRegistrantScope } from "@/lib/registrant-access";
import { magicMatches, REIMBURSEMENT_DOC_MAX_SIZE, REIMBURSEMENT_DOC_TYPES } from "@/lib/reimbursement/document-files";
import { storageErrorResponse } from "@/lib/api-errors";
import { contentDisposition, truncateFilename } from "@/lib/download-filename";
import { loadPayeeAccountView, readOwnPassportCopy, replacePayeePassportFromAccount } from "@/services/payee-profile-service";

/**
 * /api/registrant/payee-profile/passport: the passport copy a speaker keeps on
 * their payee profile, on My reimbursements (Dec 1, 2026).
 *
 *   POST multipart { file }: replace it. PDF, JPG or PNG, checked by its first
 *     bytes, up to 10 MB: the claim form's own rule (document-files.ts).
 *   GET: show it back to its owner, in the browser (owner, Dec 1, 2026).
 *
 * Same door as the profile itself: a signed-in account that has proven it owns
 * its address. The emailed claim link never gets the file.
 */

const ROUTE = "registrant/payee-profile/passport";
const UPLOAD_LIMIT = 20;
const VIEW_LIMIT = 60;

export async function GET(req: Request) {
  let userId: string | undefined;
  try {
    const session = await auth();
    userId = session?.user?.id;
    if (!userId) {
      apiLogger.warn({ msg: "payee-passport:unauthorized" });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const owner = userId;

    const rl = checkRateLimit({ key: `payee-passport-view:${owner}`, limit: VIEW_LIMIT, windowMs: 60 * 60 * 1000 });
    if (!rl.allowed) {
      apiLogger.warn({ msg: "payee-passport:view-rate-limited", userId: owner, retryAfterSeconds: rl.retryAfterSeconds });
      return NextResponse.json(
        { error: "Too many requests. Please try again later.", retryAfterSeconds: rl.retryAfterSeconds, limit: VIEW_LIMIT, windowSeconds: 3600 },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
      );
    }

    const orgId = await resolveRequestOrgId(req);
    return await runWithTenantLane(orgId, { route: ROUTE, userId: owner }, async () => {
      const scope = await loadRegistrantScope(owner, { sessionTokenVersion: session?.user?.tokenVersion });
      if (!scope) {
        apiLogger.warn({ msg: "payee-passport:user-not-found", userId: owner });
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      // The address alone is never enough: the file is kept under the address.
      if (!orgId || !scope.confirmed) {
        apiLogger.warn({ msg: "payee-passport:view-refused", userId: owner, confirmed: scope.confirmed });
        return NextResponse.json({ error: "Confirm your email address to see your passport copy.", code: "NOT_AVAILABLE" }, { status: 403 });
      }
      let copy: Awaited<ReturnType<typeof readOwnPassportCopy>>;
      try {
        copy = await readOwnPassportCopy({ organizationId: orgId, email: scope.email });
      } catch (err) {
        const res = storageErrorResponse(err, { route: "payee-passport", notFoundMessage: "Passport copy not found", userId: owner });
        if (res) return res;
        throw err;
      }
      if (!copy) {
        apiLogger.warn({ msg: "payee-passport:none-on-file", userId: owner });
        return NextResponse.json({ error: "Passport copy not found" }, { status: 404 });
      }
      apiLogger.info({ msg: "payee-passport:viewed", userId: owner, size: copy.bytes.length });
      return new NextResponse(new Uint8Array(copy.bytes), {
        headers: {
          "Content-Type": copy.mimeType,
          "Content-Disposition": contentDisposition(truncateFilename(copy.filename) || "passport", "inline"),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'none'; script-src 'none'",
        },
      });
    });
  } catch (err) {
    apiLogger.error({ err, msg: "payee-passport:view-failed", userId });
    return NextResponse.json({ error: "Could not load the passport copy." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let userId: string | undefined;
  try {
    const session = await auth();
    userId = session?.user?.id;
    if (!userId) {
      apiLogger.warn({ msg: "payee-passport:unauthorized" });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const owner = userId;

    const rl = checkRateLimit({ key: `payee-passport:${owner}`, limit: UPLOAD_LIMIT, windowMs: 60 * 60 * 1000 });
    if (!rl.allowed) {
      apiLogger.warn({ msg: "payee-passport:rate-limited", userId: owner, retryAfterSeconds: rl.retryAfterSeconds });
      return NextResponse.json(
        { error: "Too many uploads. Please try again later.", retryAfterSeconds: rl.retryAfterSeconds, limit: UPLOAD_LIMIT, windowSeconds: 3600 },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
      );
    }

    const orgId = await resolveRequestOrgId(req);
    return await runWithTenantLane(orgId, { route: ROUTE, userId: owner }, async () => {
      const scope = await loadRegistrantScope(owner, { sessionTokenVersion: session?.user?.tokenVersion });
      if (!scope) {
        apiLogger.warn({ msg: "payee-passport:user-not-found", userId: owner });
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      const view = orgId
        ? await loadPayeeAccountView({ organizationId: orgId, userId: owner, email: scope.email, confirmed: scope.confirmed })
        : { available: false as const };
      if (!orgId || !view.available || !view.confirmed) {
        apiLogger.warn({ msg: "payee-passport:upload-refused", userId: owner, available: view.available, confirmed: scope.confirmed });
        return NextResponse.json(
          { error: "Confirm your email address before uploading a passport copy.", code: "NOT_AVAILABLE" },
          { status: 403 },
        );
      }

      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      if (!file || typeof file === "string") {
        apiLogger.warn({ msg: "payee-passport:no-file", userId: owner });
        return NextResponse.json({ error: "No file provided" }, { status: 400 });
      }
      const allowed = REIMBURSEMENT_DOC_TYPES[file.type];
      if (!allowed) {
        apiLogger.warn({ msg: "payee-passport:invalid-mime", userId: owner, claimedType: file.type });
        return NextResponse.json({ error: "Only PDF, JPG and PNG files are allowed" }, { status: 400 });
      }
      if (file.size > REIMBURSEMENT_DOC_MAX_SIZE) {
        apiLogger.warn({ msg: "payee-passport:too-large", userId: owner, size: file.size });
        return NextResponse.json({ error: "File must be under 10MB" }, { status: 400 });
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      if (!magicMatches(bytes, allowed.magic)) {
        apiLogger.warn({ msg: "payee-passport:invalid-magic-bytes", userId: owner, claimedType: file.type });
        return NextResponse.json({ error: "File content does not match its declared type" }, { status: 400 });
      }

      const result = await replacePayeePassportFromAccount({
        organizationId: orgId,
        email: scope.email,
        userId: owner,
        file: { bytes, filename: file.name, mimeType: file.type },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        apiLogger.warn({ msg: "payee-passport:refused", userId: owner, code: result.code });
        return NextResponse.json({ error: result.message, code: result.code }, { status: 400 });
      }
      return NextResponse.json({ ok: true, passport: result.passport }, { status: 201 });
    });
  } catch (err) {
    apiLogger.error({ err, msg: "payee-passport:failed", userId });
    return NextResponse.json({ error: "Could not upload the passport copy. Please try again." }, { status: 500 });
  }
}
