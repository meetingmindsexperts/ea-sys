/**
 * The slowest pages of the last 24 hours, for the /admin/infra card.
 *   GET /api/admin/infra/slow-pages
 *
 * Served outside the main /api/admin/infra snapshot, like the Traffic card: it
 * is one CloudWatch query of a few seconds, kept for ten minutes (`?fresh=1`,
 * the card's Reload button, reads again), and the snapshot is polled every
 * minute.
 *
 * PLATFORM OPERATOR ONLY. nginx has no idea which organisation a request
 * belonged to, so these figures span every organisation on the instance. The
 * audience is told so, not handed an empty card.
 */
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/permissions/require-permission";
import { auth } from "@/lib/auth";
import { apiLogger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/security";
import { canActAsPlatformOperator } from "@/lib/platform-operator";
import { fetchSlowPages } from "@/lib/infra/slow-pages";

export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    // The Infra / Ops page's key (org.settings, as its sidebar entry).
    const gate = requirePermission(session, "org.settings", { route: "admin/infra/slow-pages:GET" });
    if (!gate.ok) return gate.response;

    if (!canActAsPlatformOperator(session.user)) {
      return NextResponse.json({ status: "operator-only", info: null });
    }

    const { allowed, retryAfterSeconds } = checkRateLimit({
      key: `infra-slow-pages:${session.user.id}`,
      limit: 120,
      windowMs: 3600_000,
    });
    if (!allowed) {
      apiLogger.warn({ userId: session.user.id }, "infra-slow-pages:rate-limited");
      return NextResponse.json(
        { error: "Too many requests", retryAfterSeconds },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
      );
    }

    // The card's Reload button: read again, whatever is kept (the allowance above bounds it).
    const fresh = new URL(req.url).searchParams.get("fresh") === "1";
    return NextResponse.json(await fetchSlowPages({ fresh }));
  } catch (err) {
    apiLogger.error({ err }, "infra-slow-pages:failed");
    return NextResponse.json({ error: "Failed to load the slowest pages" }, { status: 500 });
  }
}
