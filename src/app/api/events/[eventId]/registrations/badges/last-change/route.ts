import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { findGatedEvent } from "@/lib/tenant/event-tenant";
import { apiLogger } from "@/lib/logger";
import { requirePermission } from "@/lib/permissions/require-permission";
import { runWithTenantLane } from "@/lib/tenant-lane";
import { lastBadgeChange } from "@/lib/badge-last-change";

/**
 * Who last changed this event's badge settings, and when: the line on the
 * Settings Badge card. Read-only, from the event's audit rows (see
 * src/lib/badge-last-change.ts for why the newest save is not the answer).
 *
 * The same population as the badge preview beside it: whoever may print.
 */

interface RouteParams {
  params: Promise<{ eventId: string }>;
}

/** Saves looked back over. An event's badge is settled in a few dozen saves; beyond this the card says nothing. */
const SAVES_READ = 60;

export async function GET(_req: Request, { params }: RouteParams) {
  try {
    const [{ eventId }, session] = await Promise.all([params, auth()]);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const gate = requirePermission(session, "registrations.badges.print", { route: "events/[eventId]/registrations/badges/last-change:GET", eventId });
    if (!gate.ok) return gate.response;

    return await runWithTenantLane(
      session.user.organizationId,
      { route: "registrations:badges:last-change", userId: session.user.id },
      async () => {
        const event = await findGatedEvent(gate, { select: { id: true } });
        if (!event) {
          apiLogger.warn({ msg: "badge-last-change:event-not-found", eventId, userId: session.user.id });
          return NextResponse.json({ error: "Event not found" }, { status: 404 });
        }

        const saves = await db.auditLog.findMany({
          where: { eventId, entityType: "Event", action: "UPDATE" },
          orderBy: { createdAt: "desc" },
          take: SAVES_READ,
          select: { createdAt: true, changes: true, user: { select: { firstName: true, lastName: true } } },
        });
        const change = lastBadgeChange(saves, saves.length < SAVES_READ);

        return NextResponse.json({
          lastChange: change
            ? {
                at: change.createdAt.toISOString(),
                // Null when the account has since been deleted.
                by: change.user ? `${change.user.firstName} ${change.user.lastName}`.trim() : null,
              }
            : null,
        });
      },
    );
  } catch (error) {
    apiLogger.error({ err: error, msg: "badge-last-change:failed" });
    return NextResponse.json({ error: "Failed to read the badge's last change" }, { status: 500 });
  }
}
