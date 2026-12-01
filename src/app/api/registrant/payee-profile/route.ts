import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolveRequestOrgId } from "@/lib/tenant/resolver";
import { runWithTenantLane } from "@/lib/tenant-lane";
import { apiLogger } from "@/lib/logger";
import { checkRateLimit, getClientIp } from "@/lib/security";
import { loadRegistrantScope } from "@/lib/registrant-access";
import { payeeProfileInputSchema } from "@/lib/reimbursement/constants";
import { loadPayeeAccountView, updatePayeeProfileFromAccount } from "@/services/payee-profile-service";

/**
 * GET/PUT /api/registrant/payee-profile: a speaker's own payment details on
 * My reimbursements (Dec 1, 2026; docs/SPEAKER_REIMBURSEMENT.md §9).
 *
 * The details kept from a reimbursement claim (passport, bank transfer), for
 * the person to see and correct before their next claim, and the list of
 * their claims with the link to each form.
 *
 * The profile is keyed by ADDRESS, so the door is the account's proof that it
 * owns its address (`scope.confirmed`, registrant-access.ts), never the
 * address alone: an account anyone can make on someone else's address reads
 * and writes nothing here. Every signed-in role may use it; it only ever
 * touches the caller's own profile.
 */

const ROUTE = "registrant/payee-profile";
const SAVE_LIMIT = 30;

export async function GET(req: Request) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      apiLogger.warn({ msg: "payee-profile:unauthorized" });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const orgId = await resolveRequestOrgId(req);
    return await runWithTenantLane(orgId, { route: ROUTE, userId }, async () => {
      const scope = await loadRegistrantScope(userId, { sessionTokenVersion: session?.user?.tokenVersion });
      if (!scope) {
        apiLogger.warn({ msg: "payee-profile:user-not-found", userId });
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      // No organisation on this host: there is no profile to show.
      const view = orgId
        ? await loadPayeeAccountView({ organizationId: orgId, userId, email: scope.email, confirmed: scope.confirmed })
        : { available: false as const };
      const response = NextResponse.json(view);
      // Bank and passport details: never kept by a browser or a proxy.
      response.headers.set("Cache-Control", "no-store");
      return response;
    });
  } catch (err) {
    apiLogger.error({ err, msg: "payee-profile:get-failed" });
    return NextResponse.json({ error: "Could not load your payment details" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  let userId: string | undefined;
  try {
    const session = await auth();
    userId = session?.user?.id;
    if (!userId) {
      apiLogger.warn({ msg: "payee-profile:unauthorized" });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const owner = userId;

    const rl = checkRateLimit({ key: `payee-profile:${owner}`, limit: SAVE_LIMIT, windowMs: 60 * 60 * 1000 });
    if (!rl.allowed) {
      apiLogger.warn({ msg: "payee-profile:rate-limited", userId: owner, retryAfterSeconds: rl.retryAfterSeconds });
      return NextResponse.json(
        { error: "Too many saves. Please try again later.", retryAfterSeconds: rl.retryAfterSeconds, limit: SAVE_LIMIT, windowSeconds: 3600 },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
      );
    }

    const parsed = payeeProfileInputSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors;
      // Field NAMES only: the values are bank and passport details.
      apiLogger.warn({ msg: "payee-profile:validation-failed", userId: owner, fields: Object.keys(fieldErrors) });
      return NextResponse.json({ error: "Please check the highlighted fields.", fieldErrors }, { status: 400 });
    }

    const orgId = await resolveRequestOrgId(req);
    return await runWithTenantLane(orgId, { route: ROUTE, userId: owner }, async () => {
      const scope = await loadRegistrantScope(owner, { sessionTokenVersion: session?.user?.tokenVersion });
      if (!scope) {
        apiLogger.warn({ msg: "payee-profile:user-not-found", userId: owner });
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      const view = orgId
        ? await loadPayeeAccountView({ organizationId: orgId, userId: owner, email: scope.email, confirmed: scope.confirmed })
        : { available: false as const };
      if (!orgId || !view.available || !view.confirmed) {
        apiLogger.warn({ msg: "payee-profile:save-refused", userId: owner, available: view.available, confirmed: scope.confirmed });
        return NextResponse.json(
          { error: "Confirm your email address before saving payment details.", code: "NOT_AVAILABLE" },
          { status: 403 },
        );
      }
      const saved = await updatePayeeProfileFromAccount({
        organizationId: orgId,
        email: scope.email,
        userId: owner,
        details: parsed.data,
        ipAddress: getClientIp(req),
      });
      if (!saved.ok) {
        apiLogger.warn({ msg: "payee-profile:save-unavailable", userId: owner, code: saved.code });
        return NextResponse.json({ error: saved.message, code: saved.code }, { status: 503 });
      }
      return NextResponse.json({ ok: true, changed: saved.changed, passportCopyRemoved: saved.passportCopyRemoved });
    });
  } catch (err) {
    apiLogger.error({ err, msg: "payee-profile:put-failed", userId });
    return NextResponse.json({ error: "Could not save your payment details. Please try again." }, { status: 500 });
  }
}
