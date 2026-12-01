"use client";

/**
 * CRM shell — one section, three tabs.
 *
 * The sidebar carries a single "CRM" entry; Deals / Accounts / Tasks are tabs in
 * the right pane rather than three top-level sidebar links. The module is one place
 * to look, not three — which is the whole point of the bounded-namespace design
 * (§7.0), and matters more than usual here because the owner's stated constraint is
 * mental-context load.
 *
 * The tabs are LINKS, not local state: each tab is a real route, so a deep link to
 * /crm/accounts still works, the back button behaves, and a bookmarked board
 * survives. Tab state that lives only in React would break all three.
 */
import Link from "next/link";
import { useCan } from "@/hooks/use-can";
import { usePathname } from "next/navigation";
import { Activity, BarChart3, BriefcaseBusiness, Building2, FileText, Handshake, Home, Inbox, Package, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { CrmNotificationBell } from "@/crm/components/crm-notification-bell";

const TABS = [
  // Home is `/crm` itself — matched EXACTLY, or every tab lights up under startsWith.
  { href: "/crm", label: "Home", icon: Home, exact: true },
  { href: "/crm/deals", label: "Deals", icon: Handshake },
  { href: "/crm/accounts", label: "Accounts", icon: Building2 },
  { href: "/crm/projects", label: "Projects", icon: BriefcaseBusiness },
  // Business contacts — reps, exhibitor sales, procurement. NOT the event HCP store.
  { href: "/crm/contacts", label: "Contacts", icon: Users },
  // Staff-only (canViewCrmInbox) — hidden for MEMBER; the API is the real gate.
  { href: "/crm/inbox", label: "Inbox", icon: Inbox, staffOnly: true },
  // Tasks has no tab (owner, Dec 1, 2026): a Tasks button on Home and on Deals leads there.
  // Admins only (crm.reports.view, Nov 12, 2026); the API is the real gate.
  { href: "/crm/reports", label: "Reports", icon: BarChart3, reportsOnly: true },
  { href: "/crm/activity", label: "Activity", icon: Activity },
  { href: "/crm/products", label: "Products", icon: Package },
  { href: "/crm/templates", label: "Templates", icon: FileText },
];

export function CrmShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const canSeeInbox = useCan("crm.inbox.read") === "allowed";
  const canSeeReports = useCan("crm.reports.view") === "allowed";
  const tabs = TABS.filter((t) => (!t.staffOnly || canSeeInbox) && (!t.reportsOnly || canSeeReports));

  return (
    <div className="flex flex-col">
      {/* Compact (owner, Nov 26, 2026): title and line on one row, the tabs close under it. */}
      <div className="border-b px-4 pt-3 sm:px-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-baseline gap-3">
            <h1 className="text-xl font-semibold tracking-tight">CRM</h1>
            <p className="hidden truncate text-sm text-muted-foreground sm:block">
              Sponsorship pipeline, accounts and follow-ups
            </p>
          </div>
          {/* The CRM's OWN bell — separate feed from the dashboard header's bell. */}
          <CrmNotificationBell />
        </div>

        {/* Ten tabs never fit a phone: the strip scrolls sideways and no tab shrinks (CRM product review 7.1). */}
        <nav className="-mb-px mt-1 flex gap-1 overflow-x-auto [scrollbar-width:none]" aria-label="CRM sections">
          {tabs.map((tab) => {
            const active = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
            const Icon = tab.icon;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors sm:px-4",
                  active
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:border-muted-foreground/30 hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex-1">{children}</div>
    </div>
  );
}
