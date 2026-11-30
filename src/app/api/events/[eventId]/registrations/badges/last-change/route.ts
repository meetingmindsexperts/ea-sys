import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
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

/**
 * Settings saves looked back over. Only saves that carried the badge group are
 * read (the event's other saves, such as CME, staff and the assistant's, write
 * rows of the same kind and would crowd them out), so this is forty Settings
 * saves in which the badge never changed before the card says nothing.
 */
const SAVES_READ = 40;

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
          where: { eventId, entityType: "Event", action: "UPDATE", changes: { path: ["settings", "badge"], not: Prisma.AnyNull } },
          orderBy: { createdAt: "desc" },
          take: SAVES_READ,
          select: { createdAt: true, changes: true, user: { select: { firstName: true, lastName: true } } },
        });
        const change = lastBadgeChange(saves);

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
