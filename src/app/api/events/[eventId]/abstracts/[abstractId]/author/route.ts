import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requireOrgId } from "@/lib/require-org";
import { findGatedEvent } from "@/lib/tenant/event-tenant";
import { runWithTenant } from "@/lib/tenant-context";
import { apiLogger } from "@/lib/logger";
import { requirePermission } from "@/lib/permissions/require-permission";
import { checkRateLimit, getClientIp } from "@/lib/security";
import { changeAbstractAuthor, type ChangeAbstractAuthorErrorCode } from "@/services/abstract-service";

/**
 * Give an abstract to another speaker record on the same event (Dec 1, 2026).
 *
 *   PUT { speakerId }
 *
 * The abstract page's "Change author" calls it. Same key as editing an
 * abstract (`abstracts.update`). Which abstracts can move is
 * src/lib/abstract-author-change.ts; the service (changeAbstractAuthor) asks
 * it, refuses a reviewer of the abstract as its new author, writes the audit
 * row and emails nobody.
 */
interface RouteParams {
  params: Promise<{ eventId: string; abstractId: string }>;
}

/** Attempts per person: a move is one abstract at a time, and rare. */
const RATE_LIMIT = 60;
const RATE_WINDOW_SECONDS = 3600;
const ROUTE = "events/[eventId]/abstracts/[abstractId]/author:PUT";

const bodySchema = z.object({ speakerId: z.string().min(1).max(100) }).strict();

const HTTP_STATUS: Record<ChangeAbstractAuthorErrorCode, number> = {
  ABSTRACT_NOT_FOUND: 404,
  SPEAKER_NOT_FOUND: 404,
  SAME_AUTHOR: 400,
  STATUS_LOCKED: 409,
  ON_PROGRAMME: 409,
  NEW_AUTHOR_REVIEWS_IT: 409,
  CHANGED_MEANWHILE: 409,
  UNKNOWN: 500,
};

export async function PUT(req: Request, { params }: RouteParams) {
  try {
    const [session, { eventId, abstractId }, body] = await Promise.all([auth(), params, req.json().catch(() => null)]);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const orgGuard = requireOrgId(session, { route: ROUTE });
    if ("error" in orgGuard) return orgGuard.error;
    const gate = requirePermission(session, "abstracts.update", { route: ROUTE, eventId });
    if (!gate.ok) return gate.response;

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      apiLogger.warn({ msg: "abstracts/author:zod-validation-failed", eventId, abstractId, userId: session.user.id, errors: parsed.error.flatten() });
      return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
    }

    return await runWithTenant(orgGuard.orgId, async () => {
      // The event must be one the grant reaches: the service checks only the organisation.
      const event = await findGatedEvent(gate, { select: { id: true } });
      if (!event) {
        apiLogger.warn({ msg: "abstracts/author:event-not-found", eventId, abstractId, userId: session.user.id });
        return NextResponse.json({ error: "Event not found" }, { status: 404 });
      }

      const rl = checkRateLimit({ key: `abstract-author:${session.user.id}`, limit: RATE_LIMIT, windowMs: RATE_WINDOW_SECONDS * 1000 });
      if (!rl.allowed) {
        apiLogger.warn({ msg: "abstracts/author:rate-limited", eventId, abstractId, userId: session.user.id, retryAfterSeconds: rl.retryAfterSeconds });
        return NextResponse.json(
          { error: "Too many author changes. Try again later.", code: "RATE_LIMITED", retryAfterSeconds: rl.retryAfterSeconds, limit: RATE_LIMIT, windowSeconds: RATE_WINDOW_SECONDS },
          { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
        );
      }

      const result = await changeAbstractAuthor({
        eventId,
        organizationId: orgGuard.orgId,
        userId: session.user.id,
        abstractId,
        speakerId: parsed.data.speakerId,
        source: "rest",
        requestIp: getClientIp(req),
      });
      // The service has logged the refusal with its code.
      if (!result.ok) {
        return NextResponse.json({ error: result.message, code: result.code }, { status: HTTP_STATUS[result.code] ?? 500 });
      }
      return NextResponse.json(result);
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "abstracts/author:failed" });
    return NextResponse.json({ error: "Failed to change the author" }, { status: 500 });
  }
}
