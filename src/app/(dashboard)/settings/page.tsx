"use client";

import { MAX_SUPPORT_HOURS, MAX_SUPPORT_PHONE } from "@/lib/support-contact";
import { PublicBrandFields } from "@/components/settings/public-brand-fields";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { OrgModulesCard } from "@/components/settings/org-modules-card";
import { CrmRetentionCard } from "@/components/settings/crm-retention-card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { isBaseRole } from "@/lib/team-roles";
import { canManageAccountingIntegration } from "@/lib/procurement-visibility";
import { isHttpsLink } from "@/lib/webinar-exit-link";
import { useRuntimeFlags } from "@/components/runtime-flags";
import { ProcurementGrantsDialog, hasProcurementAccess } from "@/components/settings/procurement-grants-dialog";
import { UserRolesDialog } from "@/components/settings/user-roles-dialog";
import { PermissionSetsCard } from "@/components/settings/permission-sets-card";
import { ApprovalChainCard } from "@/components/settings/approval-chain-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Settings,
  Building2,
  Users,
  Plus,
  Trash2,
  Edit,
  Save,
  Mail,
  Loader2,
  Key,
  Copy,
  Check,
  Terminal,
  Globe,
  ExternalLink,
  Cloud,
  CheckCircle2,
  XCircle,
  Upload,
  Palette,
  Receipt,
  CalendarClock,
  ListChecks,
  X as XIcon,
  UserX,
  UserCheck,
  LogOut,
  Wallet,
  ShieldCheck,
  ListOrdered,
} from "lucide-react";
import {
  useApiKeys,
  useCreateApiKey,
  useApiKeyRoles,
  useRevokeApiKey,
  useEventsAirConfig,
  useSaveEventsAirCredentials,
  useTestEventsAirConnection,
  useOAuthClients,
  useUpdateOAuthClientTier,
  type OAuthClientRow,
  queryKeys,
} from "@/hooks/use-api";
import { BillingSettingsCard } from "@/components/settings/billing-settings-card";
import { NewEventDefaultsCard } from "@/components/settings/new-event-defaults-card";
import { SessionRolesCard } from "@/components/settings/session-roles-card";
import { BillingAccountsCard } from "@/components/settings/billing-accounts-card";
import { ONSITE_STAFF_QUERY_KEY, OnsiteStaffCard } from "@/components/settings/onsite-staff-card";
import { FieldSwitchesCard, FormFieldsCard } from "@/components/settings/form-fields-card";
import { RoleAnswersCard } from "@/components/settings/role-answers-card";
import { CatalogueSettingsCard } from "@/components/settings/catalogue-settings-card";
import { OrgZoomCredentials as ZoomCredentialsCard } from "@/components/zoom/org-zoom-credentials";
import { OrgStripeCredentials } from "@/components/settings/org-stripe-credentials";
import { OrgDtcmEticketCredentials } from "@/components/settings/org-dtcm-eticket-credentials";
import { OrgAiCredentials } from "@/components/settings/org-ai-credentials";
import { OrgQuickBooksConnection } from "@/components/settings/org-quickbooks-connection";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { ReloadingSpinner } from "@/components/ui/reloading-spinner";
import { useDelayedLoading } from "@/hooks/use-delayed-loading";
import { useCan } from "@/hooks/use-can";

interface Organization {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  primaryColor: string | null;
  settings: {
    timezone?: string;
    dateFormat?: string;
    currency?: string;
    emailNotifications?: boolean;
    website?: string;
    supportContact?: { phone?: string; hours?: string };
  };
  _count: {
    events: number;
    users: number;
  };
}

interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  /** Non-null when deactivated. Role is preserved, so reactivating restores it. */
  deactivatedAt?: string | null;
  /** Explicit per-person HR grant. Not implied by any role except SUPER_ADMIN. */
  hrAccess?: boolean;
  /** The four Budget & Procurement grants (spec §4), SUPER_ADMIN-set. */
  procurementRequest?: boolean;
  procurementApproveCeilingAed?: number | null;
  procurementApproveUnlimited?: boolean;
  procurementSettle?: boolean;
  procurementDelegateUserId?: string | null;
  /** How many live custom roles are tagged on them. Absent = none. */
  permissionSetCount?: number;
  createdAt: string;
}

const timezones = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Istanbul",
  "Europe/Moscow",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Asia/Qatar",
  "Asia/Bahrain",
  "Asia/Kuwait",
  "Asia/Muscat",
  "Asia/Kolkata",
  "Asia/Karachi",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Singapore",
  "Australia/Sydney",
  "Africa/Cairo",
  "Africa/Johannesburg",
];

const currencies = ["USD", "EUR", "GBP", "INR", "JPY", "AUD", "CAD"];

const dateFormats = [
  { value: "MM/DD/YYYY", label: "MM/DD/YYYY (US)" },
  { value: "DD/MM/YYYY", label: "DD/MM/YYYY (EU)" },
  { value: "YYYY-MM-DD", label: "YYYY-MM-DD (ISO)" },
];

function userSubmitLabel(editing: boolean, deliveryMode: string): string {
  if (editing) return "Save Changes";
  return deliveryMode === "password" ? "Create Account" : "Send Invitation";
}

/** The role as the Users list shows it: the enum, except where a name reads better. */
function roleBadgeLabel(role: string): string {
  return isBaseRole(role) ? "Base role" : role;
}

export default function SettingsPage() {
  const { hrEnabled, procurementEnabled, customRolesEnabled, crmEnabled } = useRuntimeFlags();
  const rolesTabEnabled = procurementEnabled || customRolesEnabled;
  const [grantUser, setGrantUser] = useState<User | null>(null);
  const [rolesUser, setRolesUser] = useState<User | null>(null);
  const { data: session, update: updateSession } = useSession();
  const qc = useQueryClient();
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isUserDialogOpen, setIsUserDialogOpen] = useState(false);
  const showDelayedLoader = useDelayedLoading(loading, 1000);
  const [editingUser, setEditingUser] = useState<User | null>(null);

  const [orgFormData, setOrgFormData] = useState({
    name: "",
    logo: null as string | null,
    primaryColor: null as string | null,
    timezone: "Asia/Dubai",
    dateFormat: "MM/DD/YYYY",
    currency: "USD",
    emailNotifications: true,
    website: "",
    supportPhone: "",
    supportHours: "",
    publicName: "",
    publicLogo: null as string | null,
  });
  const [logoUploading, setLogoUploading] = useState(false);

  const [userFormData, setUserFormData] = useState({
    email: "",
    firstName: "",
    lastName: "",
    role: "ORGANIZER",
    // "email" = send an invitation link (default). "password" = admin sets a
    // password now, account active immediately, no email (for temp accounts).
    deliveryMode: "email" as "email" | "password",
    password: "",
  });

  const tabListRef = useRef<HTMLDivElement>(null);
  // Each part of Settings follows its own key; for the built-in roles all
  // five are SUPER_ADMIN and ADMIN, the old isOrgAdmin (custom roles Phase 6).
  const canEditOrg = useCan("org.settings") === "allowed";
  const canUseIntegrations = useCan("org.credentials") === "allowed";
  const canManageApiKeys = useCan("apiKeys.manage") === "allowed";
  const canManageUsers = useCan("users.manage") === "allowed";
  const canInviteUsers = useCan("users.invite") === "allowed";
  const isSuperAdmin = session?.user?.role === "SUPER_ADMIN";
  // Onsite Staff and Billing follow their routes' keys (Organizers hold both;
  // Billing's org details stay read-only below Admin).
  const canManageOnsiteStaff = useCan("events.staff.assign") === "allowed";
  // The answers the organisation's forms offer (the Specialty list): admins and organisers.
  const canManageFormFields = useCan("formFields.manage") === "allowed";
  const canManageBilling = useCan("billingAccounts.manage") === "allowed";
  // QuickBooks answers to the Budgets guard, not org.credentials: the module
  // must be on and linking it is ADMIN and SUPER_ADMIN by role only, so a
  // custom role holding org.credentials would otherwise see a card whose every
  // call is refused.
  const canLinkQuickBooks = procurementEnabled && canManageAccountingIntegration(session?.user);

  // The tab named in the URL (the QuickBooks callback sends people back to
  // ?tab=integrations), but only one this person can see: anything else,
  // including a tab whose permission is still loading, shows General.
  const searchParams = useSearchParams();
  // Onsite Staff sits on the Team tab since Dec 3, 2026: an old ?tab=onsite link lands there.
  const [tab, setTab] = useState(() => {
    const named = searchParams.get("tab") ?? "general";
    return named === "onsite" ? "team" : named;
  });
  const visibleTabs = new Set<string>(["general", "team"]);
  if (canEditOrg) visibleTabs.add("catalogue");
  if (isSuperAdmin && rolesTabEnabled) visibleTabs.add("roles");
  if (isSuperAdmin && procurementEnabled) visibleTabs.add("approvals");
  // Form fields also holds the lists that came from General on Dec 3, 2026 (the
  // types a new event starts with, the session roles), which org.settings edits:
  // someone holding either key gets the tab, and each card keeps its own rule.
  const showFormFieldsTab = canManageFormFields || canEditOrg;
  if (showFormFieldsTab) visibleTabs.add("form-fields");
  if (canManageBilling) visibleTabs.add("billing");
  if (canUseIntegrations) visibleTabs.add("integrations");
  if (canManageApiKeys) visibleTabs.add("api-keys");
  if (isSuperAdmin) visibleTabs.add("system");

  useEffect(() => {
    fetchOrganization();
  }, []);

  const fetchOrganization = async () => {
    try {
      const res = await fetch("/api/organization");
      if (res.ok) {
        const data = await res.json();
        setOrganization(data);
        setOrgFormData({
          name: data.name,
          logo: data.logo || null,
          primaryColor: data.primaryColor || null,
          timezone: data.settings?.timezone || "UTC",
          dateFormat: data.settings?.dateFormat || "MM/DD/YYYY",
          currency: data.settings?.currency || "USD",
          emailNotifications: data.settings?.emailNotifications ?? true,
          website: data.settings?.website || "",
          supportPhone: data.settings?.supportContact?.phone || "",
          supportHours: data.settings?.supportContact?.hours || "",
          publicName: data.settings?.publicBrand?.name || "",
          publicLogo: data.settings?.publicBrand?.logo || null,
        });
      } else {
        console.error("settings:organization-load-failed", res.status);
        toast.error("Couldn't load organization settings. Please try again.");
      }
    } catch (error) {
      console.error("settings:organization-load-failed", error);
      toast.error("Couldn't load organization settings. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const fetchUsers = useCallback(async () => {
    try {
      // Roles come from their own lane-wrapped endpoint, not from the users
      // route: see the comment on permission-sets/holders/route.ts. Fetched
      // together so the Wallet tint refreshes on every existing call site,
      // including onSaved from the grants dialog.
      const [res, holdersRes] = await Promise.all([
        fetch("/api/organization/users"),
        // Only the super admin manages custom roles, so only it may read the
        // counts (`roles.manage`); for anyone else the request is a 403.
        isSuperAdmin ? fetch("/api/organization/permission-sets/holders").catch(() => null) : Promise.resolve(null),
      ]);
      if (res.ok) {
        const data = await res.json();
        // FAIL SOFT: a failed or refused holder count must never blank the team
        // list. Worst case the Wallet reads as it did before roles existed.
        let counts: Record<string, number> = {};
        if (holdersRes && holdersRes.ok) {
          try {
            counts = await holdersRes.json();
          } catch {
            counts = {};
          }
        } else if (holdersRes && !holdersRes.ok) {
          console.error("settings:role-holders-load-failed", holdersRes.status);
        }
        setUsers(
          (data as User[]).map((u) => ({ ...u, permissionSetCount: counts[u.id] ?? 0 })),
        );
      } else {
        console.error("settings:users-load-failed", res.status);
      }
    } catch (error) {
      console.error("settings:users-load-failed", error);
    }
  }, [isSuperAdmin]);

  // Re-run once the session says who this is: the role-holder counts are
  // fetched for the super admin only, and the session loads after first render.
  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // After a change to an account: the Team list, and the Onsite card under it,
  // which lists the same onsite accounts from its own query (review of c282cb96a).
  const refreshTeam = () => {
    fetchUsers();
    void qc.invalidateQueries({ queryKey: ONSITE_STAFF_QUERY_KEY });
  };

  const handleSaveOrganization = async () => {
    const website = orgFormData.website.trim();
    if (website && !isHttpsLink(website)) {
      toast.error("Website must be a full https:// address");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/organization", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: orgFormData.name,
          logo: orgFormData.logo,
          primaryColor: orgFormData.primaryColor,
          settings: {
            timezone: orgFormData.timezone,
            dateFormat: orgFormData.dateFormat,
            currency: orgFormData.currency,
            emailNotifications: orgFormData.emailNotifications,
            website,
            supportContact: { phone: orgFormData.supportPhone, hours: orgFormData.supportHours },
            publicBrand: { name: orgFormData.publicName.trim(), logo: orgFormData.publicLogo },
          },
        }),
      });

      if (res.ok) {
        fetchOrganization();
        // Refresh session + branding cache so sidebar/theme update immediately
        await updateSession();
        qc.invalidateQueries({ queryKey: queryKeys.orgBranding });
        toast.success("Organization settings saved");
      } else {
        // Name the field that was refused (the support phone is checked), not only that it failed.
        const data = await res.json().catch(() => null);
        const why = data?.details?.fieldErrors?.settings?.[0];
        toast.error(why ? `Not saved: ${why}` : "Failed to save organization settings");
      }
    } catch (error) {
      console.error("Error saving organization:", error);
      toast.error("Failed to save organization settings");
    } finally {
      setSaving(false);
    }
  };

  const [isSubmittingUser, setIsSubmittingUser] = useState(false);

  const handleUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingUser(true);
    try {
      if (editingUser) {
        const res = await fetch(`/api/organization/users/${editingUser.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            firstName: userFormData.firstName,
            lastName: userFormData.lastName,
            // Only a real change: a retired role (WEBINARS) is not assignable,
            // so re-sending it would refuse a plain rename of such an account.
            ...(userFormData.role !== editingUser.role && { role: userFormData.role }),
          }),
        });
        if (res.ok) {
          toast.success("User updated successfully");
          refreshTeam();
          setIsUserDialogOpen(false);
          resetUserForm();
        } else {
          const data = await res.json();
          toast.error(data.error || "Failed to update user");
        }
      } else {
        if (userFormData.deliveryMode === "password" && userFormData.password.length < 8) {
          toast.error("Password must be at least 8 characters.");
          setIsSubmittingUser(false);
          return;
        }
        const res = await fetch("/api/organization/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: userFormData.email,
            firstName: userFormData.firstName,
            lastName: userFormData.lastName,
            role: userFormData.role,
            // Only send a password when the admin chose to set one — otherwise
            // the normal email-invitation flow runs.
            ...(userFormData.deliveryMode === "password" ? { password: userFormData.password } : {}),
          }),
        });
        const data = await res.json();
        if (res.ok) {
          if (data.passwordSet) {
            // Admin set a password directly — no email sent.
            toast.success(
              data.message || `Account created for ${userFormData.email}. Share the credentials with them.`,
              { duration: 6000 }
            );
          } else if (data.promoted) {
            // Existing account (e.g. an internal-domain registrant) was
            // promoted to a team role rather than a fresh invite being sent.
            toast.success(
              data.message || `${userFormData.email}'s existing account was added to the team.`,
              { duration: 5000 }
            );
          } else if (data.invitationSent) {
            toast.success(
              `Invitation sent to ${userFormData.email}! They will receive an email to set up their account.`,
              { duration: 5000 }
            );
          } else {
            toast.warning(
              "User created but invitation email could not be sent. Please contact them directly.",
              { duration: 5000 }
            );
          }
          refreshTeam();
          setIsUserDialogOpen(false);
          resetUserForm();
        } else {
          toast.error(data.error || "Failed to create user");
        }
      }
    } catch (error) {
      console.error("Error saving user:", error);
      toast.error("An error occurred. Please try again.");
    } finally {
      setIsSubmittingUser(false);
    }
  };

  /**
   * Sign someone out of every device without locking them out.
   *
   * The sharp counterpart to Deactivate: until Aug 26 2026 deactivation was
   * the ONLY thing an admin could reach for when a laptop went missing or a
   * token leaked, and it also stopped the legitimate owner signing back in.
   */
  const [revokeTarget, setRevokeTarget] = useState<User | null>(null);

  const handleRevokeSessions = async (user: User, skipConfirm = false) => {
    const isSelf = user.id === session?.user?.id;
    const name = `${user.firstName} ${user.lastName}`.trim() || user.email;
    if (!skipConfirm) {
      setRevokeTarget(user);
      return;
    }
    try {
      const res = await fetch(`/api/organization/users/${user.id}/revoke-sessions`, {
        method: "POST",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        toast.error(body?.error || "Couldn't sign this user out");
        return;
      }
      toast.success(
        isSelf ? "Signed out everywhere — sign in again to continue" : `${name} signed out everywhere`,
      );
    } catch (error) {
      console.error("Error revoking sessions:", error);
      toast.error("Couldn't sign this user out");
    }
  };

  const handleToggleHrAccess = async (user: User) => {
    const granting = !user.hrAccess;
    const name = `${user.firstName} ${user.lastName}`.trim() || user.email;
    if (
      !confirm(
        granting
          ? `Give ${name} access to HR?\n\nThey will be able to see every employee's attendance and leave, including sick leave. This takes effect on their next click.`
          : `Remove ${name}'s access to HR?\n\nThe HR pages disappear for them on their next click. Nothing recorded in HR is changed.`,
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`/api/organization/users/${user.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hrAccess: granting }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        toast.error(body?.error || "Couldn't change HR access");
        return;
      }
      toast.success(granting ? `${name} can now open HR` : `${name} can no longer open HR`);
      refreshTeam();
    } catch (error) {
      console.error("Error updating HR access:", error);
      toast.error("Couldn't change HR access");
    }
  };

  /**
   * Deactivation asks in a styled dialog rather than window.confirm (owner,
   * Sep 16 2026), because a native confirm cannot carry the red that marks it
   * as the destructive one of the three controls on this row. The wording is
   * carried across unchanged: it was already the clearest part of this action.
   * Reactivating is not destructive, so it still goes straight through.
   */
  const [deactivateTarget, setDeactivateTarget] = useState<User | null>(null);

  const handleToggleDeactivated = async (user: User, skipConfirm = false) => {
    const deactivating = !user.deactivatedAt;
    const name = `${user.firstName} ${user.lastName}`.trim() || user.email;
    if (deactivating && !skipConfirm) {
      setDeactivateTarget(user);
      return;
    }
    try {
      const res = await fetch(`/api/organization/users/${user.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deactivated: deactivating }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        toast.error(body?.error || "Couldn't update this user");
        return;
      }
      toast.success(deactivating ? `${name} deactivated` : `${name} reactivated`);
      refreshTeam();
    } catch (error) {
      console.error("Error updating user:", error);
      toast.error("Couldn't update this user");
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (!confirm("Are you sure you want to delete this user?")) return;

    try {
      const res = await fetch(`/api/organization/users/${userId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        refreshTeam();
      }
    } catch (error) {
      console.error("Error deleting user:", error);
    }
  };

  const openEditUserDialog = (user: User) => {
    setEditingUser(user);
    setUserFormData({
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      deliveryMode: "email",
      password: "",
    });
    setIsUserDialogOpen(true);
  };

  const resetUserForm = () => {
    setEditingUser(null);
    setUserFormData({
      email: "",
      firstName: "",
      lastName: "",
      role: "ORGANIZER",
      deliveryMode: "email",
      password: "",
    });
  };

  const roleColors: Record<string, string> = {
    SUPER_ADMIN: "bg-red-100 text-red-800",
    ADMIN: "bg-purple-100 text-purple-800",
    ORGANIZER: "bg-blue-100 text-blue-800",
    MEMBER: "bg-amber-100 text-amber-800",
    REVIEWER: "bg-green-100 text-green-800",
    ONSITE: "bg-cyan-100 text-cyan-800",
    WEBINARS: "bg-violet-100 text-violet-800",
    CRM_USER: "bg-green-100 text-green-800",
    HR_USER: "bg-rose-100 text-rose-800",
    BASE: "bg-slate-100 text-slate-800",
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        {showDelayedLoader ? (
          <ReloadingSpinner />
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="rounded-xl bg-gradient-to-r from-primary to-primary/70 px-6 py-5 text-white">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2.5">
          <Settings className="h-6 w-6 shrink-0 text-primary" />
          Settings
        </h1>
        <p className="text-white/80 mt-1">
          Manage your organization settings and team members
        </p>
      </div>

      {/* Stats Overview */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border-l-4 border-l-primary">
          <CardContent className="pt-6 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl flex items-center justify-center bg-primary/10 text-primary">
              <Building2 className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Total Events</p>
              <p className="text-2xl font-bold">{organization?._count.events || 0}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-violet-500">
          <CardContent className="pt-6 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl flex items-center justify-center bg-violet-50 text-violet-600">
              <Users className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Team Members</p>
              <p className="text-2xl font-bold">{organization?._count.users || 0}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      {/* Nine tabs do not fit a phone, so below md the strip scrolls sideways
          (scrollbar hidden) and the chosen tab is brought into view. */}
      <Tabs
        value={visibleTabs.has(tab) ? tab : "general"}
        className="space-y-6"
        onValueChange={(next) => {
          setTab(next);
          requestAnimationFrame(() =>
            tabListRef.current
              ?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
              ?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" }),
          );
        }}
      >
        <TabsList
          ref={tabListRef}
          className="h-11 w-full max-w-full justify-start overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:h-9 md:w-fit [&>button]:flex-none [&>button]:px-3 md:[&>button]:px-2"
        >
          <TabsTrigger value="general" className="flex items-center gap-2">
            <Building2 className="h-4 w-4" />
            General
          </TabsTrigger>
          <TabsTrigger value="team" className="flex items-center gap-2">
            <Users className="h-4 w-4" />
            Team
          </TabsTrigger>
          {/* The public event catalogue's look and listings (Nov 5, 2026). */}
          {canEditOrg && (
            <TabsTrigger value="catalogue" className="flex items-center gap-2">
              <Globe className="h-4 w-4" />
              Catalogue
            </TabsTrigger>
          )}
          {/* Custom roles are a super-admin surface: there are roles to make
              where Budgets is on, or where custom roles are switched on for
              everything (CUSTOM_ROLES_ENABLED). Absent rather than disabled. */}
          {isSuperAdmin && rolesTabEnabled && (
            <TabsTrigger value="roles" className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" />
              Roles
            </TabsTrigger>
          )}
          {/* Approvals are who signs off, not what someone can do, so they
              have their own tab (owner, Oct 6, 2026). Budgets only. */}
          {isSuperAdmin && procurementEnabled && (
            <TabsTrigger value="approvals" className="flex items-center gap-2">
              <ListOrdered className="h-4 w-4" />
              Approvals
            </TabsTrigger>
          )}
          {/* The answers the organisation's forms offer (Nov 13, 2026), and the
              lists every event starts from. */}
          {showFormFieldsTab && (
            <TabsTrigger value="form-fields" className="flex items-center gap-2">
              <ListChecks className="h-4 w-4" />
              Form fields
            </TabsTrigger>
          )}
          {canManageBilling && (
            <TabsTrigger value="billing" className="flex items-center gap-2">
              <Receipt className="h-4 w-4" />
              Billing
            </TabsTrigger>
          )}
          {canUseIntegrations && (
            <TabsTrigger value="integrations" className="flex items-center gap-2">
              <Cloud className="h-4 w-4" />
              Integrations
            </TabsTrigger>
          )}
          {canManageApiKeys && (
            <TabsTrigger value="api-keys" className="flex items-center gap-2">
              <Key className="h-4 w-4" />
              API Keys
            </TabsTrigger>
          )}
          {/* Sign-in history + live presence moved to /activity (July 28, 2026):
              they answer "who has been in the system", which belongs beside the
              audit trail, not among the configuration tabs here. */}
          {isSuperAdmin && (
            <TabsTrigger value="system" className="flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              System
            </TabsTrigger>
          )}
        </TabsList>

        {/* General Settings */}
        <TabsContent value="general">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-primary/10 text-primary">
                  <Building2 className="h-4 w-4" />
                </div>
                Organization Settings
              </CardTitle>
              <CardDescription>
                Configure your organization&apos;s general settings
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="orgName">Organization Name</Label>
                  <Input
                    id="orgName"
                    value={orgFormData.name}
                    onChange={(e) =>
                      setOrgFormData({ ...orgFormData, name: e.target.value })
                    }
                    disabled={!canEditOrg}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="slug">Slug</Label>
                  <Input
                    id="slug"
                    value={organization?.slug || ""}
                    disabled
                    className="bg-muted"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="orgId">Organization ID</Label>
                  <Input
                    id="orgId"
                    value={organization?.id || ""}
                    disabled
                    className="bg-muted font-mono text-sm"
                  />
                </div>
              </div>

              {/* Branding: Logo + Primary Color */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Organization Logo</Label>
                  <div className="flex items-center gap-4">
                    {orgFormData.logo ? (
                      <div className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={orgFormData.logo}
                          alt="Org logo"
                          className="h-12 w-auto max-w-[120px] object-contain rounded border p-1"
                        />
                        {canEditOrg && (
                          <button
                            type="button"
                            onClick={() => setOrgFormData({ ...orgFormData, logo: null })}
                            className="absolute -top-2 -right-2 rounded-full bg-destructive text-white p-0.5"
                            aria-label="Remove logo"
                          >
                            <XIcon className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="h-12 w-12 rounded border border-dashed flex items-center justify-center text-muted-foreground">
                        <Upload className="h-5 w-5" />
                      </div>
                    )}
                    {canEditOrg && (
                      <div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={logoUploading}
                          onClick={() => document.getElementById("logo-upload")?.click()}
                        >
                          <Upload className="mr-2 h-4 w-4" />
                          {logoUploading ? "Uploading..." : "Upload Logo"}
                        </Button>
                        <input
                          id="logo-upload"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          aria-label="Upload organization logo"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            if (file.size > 500 * 1024) {
                              toast.error("Logo must be under 500KB");
                              return;
                            }
                            setLogoUploading(true);
                            try {
                              const formData = new FormData();
                              formData.append("file", file);
                              const res = await fetch("/api/upload/photo", {
                                method: "POST",
                                body: formData,
                              });
                              if (res.ok) {
                                const { url } = await res.json();
                                setOrgFormData((prev) => ({ ...prev, logo: url }));
                                toast.success("Logo uploaded");
                              } else {
                                toast.error("Failed to upload logo");
                              }
                            } catch {
                              toast.error("Failed to upload logo");
                            } finally {
                              setLogoUploading(false);
                              e.target.value = "";
                            }
                          }}
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          JPEG, PNG, or WebP. Max 500KB.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="primaryColor">
                    <span className="flex items-center gap-1.5">
                      <Palette className="h-4 w-4" />
                      Brand Color
                    </span>
                  </Label>
                  <div className="flex items-center gap-3">
                    <input
                      id="primaryColor"
                      type="color"
                      title="Brand color picker"
                      value={orgFormData.primaryColor || "#00aade"}
                      onChange={(e) =>
                        setOrgFormData({ ...orgFormData, primaryColor: e.target.value })
                      }
                      disabled={!canEditOrg}
                      className="h-10 w-14 cursor-pointer rounded border p-0.5"
                    />
                    <Input
                      value={orgFormData.primaryColor || "#00aade"}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (/^#[0-9a-fA-F]{0,6}$/.test(v)) {
                          setOrgFormData({ ...orgFormData, primaryColor: v });
                        }
                      }}
                      disabled={!canEditOrg}
                      className="w-28 font-mono text-sm"
                      maxLength={7}
                      placeholder="#00aade"
                    />
                    {orgFormData.primaryColor && canEditOrg && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setOrgFormData({ ...orgFormData, primaryColor: null })}
                        className="text-muted-foreground"
                      >
                        Reset
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Used as the primary accent color throughout the dashboard.
                  </p>
                </div>
              </div>

              <PublicBrandFields
                name={orgFormData.publicName}
                logo={orgFormData.publicLogo}
                orgName={orgFormData.name}
                disabled={!canEditOrg}
                onChange={(next) => setOrgFormData((prev) => ({ ...prev, ...next }))}
              />

              <div className="space-y-2">
                <Label htmlFor="org-website">Website</Label>
                <Input
                  id="org-website"
                  type="url"
                  inputMode="url"
                  value={orgFormData.website}
                  onChange={(e) => setOrgFormData({ ...orgFormData, website: e.target.value })}
                  disabled={!canEditOrg}
                  maxLength={500}
                  placeholder="https://www.example.com"
                />
                <p className="text-xs text-muted-foreground">
                  Webinar attendees get a button to it on the thank-you screen. A webinar can point somewhere else from
                  its console. Leave empty for no button.
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="org-support-phone">Support phone</Label>
                  <Input
                    id="org-support-phone"
                    type="tel"
                    inputMode="tel"
                    value={orgFormData.supportPhone}
                    onChange={(e) => setOrgFormData({ ...orgFormData, supportPhone: e.target.value })}
                    disabled={!canEditOrg}
                    maxLength={MAX_SUPPORT_PHONE}
                    placeholder="+971 4 000 0000"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="org-support-hours">Office hours</Label>
                  <Input
                    id="org-support-hours"
                    value={orgFormData.supportHours}
                    onChange={(e) => setOrgFormData({ ...orgFormData, supportHours: e.target.value })}
                    disabled={!canEditOrg}
                    maxLength={MAX_SUPPORT_HOURS}
                    placeholder="Monday to Friday, 9:00 to 18:00, Dubai time"
                  />
                </div>
              </div>
              <p className="-mt-2 text-xs text-muted-foreground">
                The help assistant gives these, with the event&apos;s support email, when an attendee, author or reviewer needs
                the event team. An event can set its own in its Settings, Support.
              </p>

              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="timezone">Default Timezone</Label>
                  <Select
                    value={orgFormData.timezone}
                    onValueChange={(value) =>
                      setOrgFormData({ ...orgFormData, timezone: value })
                    }
                    disabled={!canEditOrg}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {timezones.map((tz) => (
                        <SelectItem key={tz} value={tz}>
                          {tz}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="dateFormat">Date Format</Label>
                  <Select
                    value={orgFormData.dateFormat}
                    onValueChange={(value) =>
                      setOrgFormData({ ...orgFormData, dateFormat: value })
                    }
                    disabled={!canEditOrg}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {dateFormats.map((df) => (
                        <SelectItem key={df.value} value={df.value}>
                          {df.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="currency">Default Currency</Label>
                  <Select
                    value={orgFormData.currency}
                    onValueChange={(value) =>
                      setOrgFormData({ ...orgFormData, currency: value })
                    }
                    disabled={!canEditOrg}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {currencies.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label>Email Notifications</Label>
                  <p className="text-sm text-muted-foreground">
                    Receive email notifications for important events
                  </p>
                </div>
                <Switch
                  checked={orgFormData.emailNotifications}
                  onCheckedChange={(checked) =>
                    setOrgFormData({ ...orgFormData, emailNotifications: checked })
                  }
                  disabled={!canEditOrg}
                />
              </div>

              {canEditOrg && (
                <div className="flex justify-end">
                  <Button onClick={handleSaveOrganization} disabled={saving}>
                    <Save className="mr-2 h-4 w-4" />
                    {saving ? "Saving..." : "Save Changes"}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Team Members, then Onsite / Temp Staff (per-event registration-desk
            staff) for those who may manage it: one tab since Dec 3, 2026. */}
        <TabsContent value="team" className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-violet-50 text-violet-600">
                      <Users className="h-4 w-4" />
                    </div>
                    Team Members
                  </CardTitle>
                  <CardDescription>
                    Manage users who have access to your organization
                  </CardDescription>
                </div>
                {canInviteUsers && (
                  <Dialog
                    open={isUserDialogOpen}
                    onOpenChange={(open) => {
                      setIsUserDialogOpen(open);
                      if (!open) resetUserForm();
                    }}
                  >
                    <DialogTrigger asChild>
                      <Button>
                        <Plus className="mr-2 h-4 w-4" />
                        Add User
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>
                          {editingUser ? "Edit User" : "Add New User"}
                        </DialogTitle>
                        <DialogDescription>
                          {editingUser ? "Change this person's name or role." : "Add a team member and choose their role."}
                        </DialogDescription>
                      </DialogHeader>
                      <form onSubmit={handleUserSubmit} className="space-y-4">
                        {!editingUser && (
                          <div className="space-y-2">
                            <Label htmlFor="email">Email</Label>
                            <Input
                              id="email"
                              type="email"
                              value={userFormData.email}
                              onChange={(e) =>
                                setUserFormData({
                                  ...userFormData,
                                  email: e.target.value,
                                })
                              }
                              required
                            />
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <Label htmlFor="firstName">First Name</Label>
                            <Input
                              id="firstName"
                              value={userFormData.firstName}
                              onChange={(e) =>
                                setUserFormData({
                                  ...userFormData,
                                  firstName: e.target.value,
                                })
                              }
                              required
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="lastName">Last Name</Label>
                            <Input
                              id="lastName"
                              value={userFormData.lastName}
                              onChange={(e) =>
                                setUserFormData({
                                  ...userFormData,
                                  lastName: e.target.value,
                                })
                              }
                              required
                            />
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="role">Role</Label>
                          <Select
                            value={userFormData.role}
                            onValueChange={(value) =>
                              setUserFormData({ ...userFormData, role: value })
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="ADMIN">Admin</SelectItem>
                              <SelectItem value="ORGANIZER">Organizer</SelectItem>
                              <SelectItem value="MEMBER">Member</SelectItem>
                              <SelectItem value="REVIEWER">Reviewer</SelectItem>
                              <SelectItem value="ONSITE">Onsite Staff</SelectItem>
                              <SelectItem value="CRM_USER">CRM User</SelectItem>
                              {/* Offered only where the HR module is switched
                                  on. A role that can reach nothing is a support
                                  ticket; the invite route refuses it anyway. */}
                              {hrEnabled && (
                                <SelectItem value="HR_USER">HR User</SelectItem>
                              )}
                              {/* No permissions of its own, so only where custom
                                  roles exist to attach (the routes refuse it too). */}
                              {customRolesEnabled && (
                                <SelectItem value="BASE">Base role</SelectItem>
                              )}
                            </SelectContent>
                          </Select>
                          {isBaseRole(userFormData.role) && (
                            <p className="text-xs text-muted-foreground">
                              No default permissions: attach a custom role after saving (the shield
                              icon on the user&apos;s row). Until then they can sign in but reach nothing.
                            </p>
                          )}
                        </div>
                        {!editingUser && (
                          <div className="space-y-3">
                            <div className="space-y-2">
                              <Label>Account setup</Label>
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setUserFormData({ ...userFormData, deliveryMode: "email" })}
                                  className={`flex items-center justify-center gap-2 rounded-md border p-2 text-sm font-medium transition-colors ${
                                    userFormData.deliveryMode === "email"
                                      ? "border-primary bg-primary/10 text-primary"
                                      : "border-input hover:bg-accent"
                                  }`}
                                >
                                  <Mail className="h-4 w-4" />
                                  Send email invite
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setUserFormData({ ...userFormData, deliveryMode: "password", password: "" })
                                  }
                                  className={`flex items-center justify-center gap-2 rounded-md border p-2 text-sm font-medium transition-colors ${
                                    userFormData.deliveryMode === "password"
                                      ? "border-primary bg-primary/10 text-primary"
                                      : "border-input hover:bg-accent"
                                  }`}
                                >
                                  <Key className="h-4 w-4" />
                                  Set password now
                                </button>
                              </div>
                            </div>
                            {userFormData.deliveryMode === "email" ? (
                              <p className="text-xs text-muted-foreground">
                                An invitation email is sent so they can set their own password.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                <Label htmlFor="user-password">Password</Label>
                                <Input
                                  id="user-password"
                                  type="text"
                                  value={userFormData.password}
                                  onChange={(e) =>
                                    setUserFormData({ ...userFormData, password: e.target.value })
                                  }
                                  placeholder="At least 8 characters"
                                  minLength={8}
                                  autoComplete="off"
                                />
                                <p className="text-xs text-muted-foreground">
                                  No email is sent. Share this email + password with them directly — useful for temp
                                  accounts without a real mailbox. They can sign in immediately.
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setIsUserDialogOpen(false)}
                            disabled={isSubmittingUser}
                          >
                            Cancel
                          </Button>
                          <Button type="submit" disabled={isSubmittingUser}>
                            {isSubmittingUser && (
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            )}
                            {userSubmitLabel(!!editingUser, userFormData.deliveryMode)}
                          </Button>
                        </div>
                      </form>
                    </DialogContent>
                  </Dialog>
                )}
                {customRolesEnabled && (
                  <UserRolesDialog user={rolesUser} onClose={() => setRolesUser(null)} onSaved={fetchUsers} />
                )}
                {procurementEnabled && (
                  <ProcurementGrantsDialog
                    user={grantUser}
                    // Delegate candidates: active team members who can decide (a
                    // ceiling or the final approver), never a settle holder.
                    approvers={users.filter((u) => !u.deactivatedAt && !u.procurementSettle && (u.procurementApproveUnlimited || Number(u.procurementApproveCeilingAed ?? 0) > 0))}
                    onClose={() => setGrantUser(null)}
                    onSaved={fetchUsers}
                  />
                )}
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Joined</TableHead>
                    {canManageUsers && <TableHead className="w-[100px]">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell className="font-medium">
                        {user.firstName} {user.lastName}
                        {user.id === session?.user?.id && (
                          <Badge variant="outline" className="ml-2">
                            You
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>{user.email}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Badge className={roleColors[user.role]} variant="outline">
                            {roleBadgeLabel(user.role)}
                          </Badge>
                          {/* Role is kept while deactivated, so both are shown:
                              the badge says what they WOULD be if reactivated. */}
                          {user.deactivatedAt && (
                            <Badge variant="outline" className="border-slate-300 bg-slate-100 text-slate-600">
                              Deactivated
                            </Badge>
                          )}
                          {/* Shown only where it is not implied by the role, so
                              the badge always marks a decision somebody made
                              rather than repeating what SUPER_ADMIN already
                              means. */}
                          {hrEnabled && user.hrAccess && user.role !== "SUPER_ADMIN" && (
                            <Badge variant="outline" className="border-teal-300 bg-teal-50 text-teal-700">
                              HR
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {new Date(user.createdAt).toLocaleDateString()}
                      </TableCell>
                      {canManageUsers && (
                        <TableCell>
                          <div className="flex gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditUserDialog(user)}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            {/* Shown for yourself too, unlike Deactivate and
                                Delete: signing yourself out is reversible by
                                signing back in, locking yourself out is not. */}
                            <Button
                              variant="ghost"
                              size="sm"
                              title={
                                user.id === session?.user?.id
                                  ? "Sign yourself out on every device"
                                  : "Sign out everywhere: ends their sessions, they can sign back in"
                              }
                              onClick={() => handleRevokeSessions(user)}
                            >
                              <LogOut className="h-4 w-4 text-amber-600" />
                            </Button>
                            {/* Only a super admin decides who reads colleagues'
                                sick leave: HR is deliberately not implied by
                                ADMIN, so an admin who can grant it could simply
                                re-admit themselves. Hidden for SUPER_ADMIN
                                targets, whose access comes from the role. */}
                            {/* Not for the Base role: no module ticks (owner D3; the route refuses too). */}
                            {isSuperAdmin && hrEnabled && user.role !== "SUPER_ADMIN" && !isBaseRole(user.role) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                title={
                                  user.hrAccess
                                    ? "Remove HR access"
                                    : "Give HR access: they will see everyone's attendance and leave"
                                }
                                onClick={() => handleToggleHrAccess(user)}
                              >
                                <CalendarClock
                                  className={`h-4 w-4 ${user.hrAccess ? "text-teal-600" : "text-muted-foreground"}`}
                                />
                              </Button>
                            )}
                            {/* Procurement grants sit beside the HR grant for
                                the same reason: a super admin decides who may
                                approve money, per person, never by title. */}
                            {isSuperAdmin && procurementEnabled && user.role !== "SUPER_ADMIN" && !isBaseRole(user.role) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                title={hasProcurementAccess(user) ? "Procurement access (roles or grants set)" : "Procurement access: tag a role, or set request / approve / settle"}
                                onClick={() => setGrantUser(user)}
                              >
                                <Wallet className={`h-4 w-4 ${hasProcurementAccess(user) ? "text-amber-600" : "text-muted-foreground"}`} />
                              </Button>
                            )}
                            {/* Custom roles for everything (CUSTOM_ROLES_ENABLED). Never
                                your own: the server refuses that too. */}
                            {isSuperAdmin && customRolesEnabled && user.role !== "SUPER_ADMIN" && user.id !== session?.user?.id && (
                              <Button variant="ghost" size="sm" title="Roles" aria-label={`Roles for ${user.firstName} ${user.lastName}`} onClick={() => setRolesUser(user)}>
                                <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                              </Button>
                            )}
                            {user.id !== session?.user?.id && (
                              <Button
                                variant="ghost"
                                size="sm"
                                title={
                                  user.deactivatedAt
                                    ? "Reactivate this user"
                                    : "Deactivate: signs them out now, keeps everything assigned to them"
                                }
                                onClick={() => handleToggleDeactivated(user)}
                              >
                                {user.deactivatedAt ? (
                                  <UserCheck className="h-4 w-4" />
                                ) : (
                                  <UserX className="h-4 w-4 text-red-600" />
                                )}
                              </Button>
                            )}
                            {user.id !== session?.user?.id && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDeleteUser(user.id)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          {canManageOnsiteStaff && <OnsiteStaffCard onChanged={fetchUsers} />}
        </TabsContent>

        {isSuperAdmin && rolesTabEnabled && (
          <TabsContent value="roles">
            {/* Two kinds, two cards, two dialogs (owner, Oct 5, 2026). */}
            <div className="space-y-6">
              {customRolesEnabled && <PermissionSetsCard kind="custom" />}
              {procurementEnabled && <PermissionSetsCard kind="procurement" />}
            </div>
          </TabsContent>
        )}

        {isSuperAdmin && procurementEnabled && (
          <TabsContent value="approvals">
            <ApprovalChainCard />
          </TabsContent>
        )}

        {showFormFieldsTab && (
          <TabsContent value="form-fields">
            {canManageFormFields && (
              <>
                <FieldSwitchesCard />
                {/* Role and Specialty side by side, each with its name and its answers: from a wide
                    screen up, because an answer row needs room for its name beside its four buttons. */}
                <div className="grid gap-6 xl:grid-cols-2 items-start">
                  <RoleAnswersCard />
                  <FormFieldsCard />
                </div>
              </>
            )}
            {/* From General (owner, Dec 3, 2026). Side by side on a wide screen (owner,
                Nov 18, 2026): the roles the agenda offers, and what each does in the
                speaker emails, beside the types every new event starts with. */}
            <div className={`grid grid-cols-1 gap-6 xl:grid-cols-2 ${canManageFormFields ? "mt-6" : ""}`}>
              <NewEventDefaultsCard readOnly={!canEditOrg} />
              <SessionRolesCard readOnly={!canEditOrg} />
            </div>
          </TabsContent>
        )}

        {canEditOrg && (
          <TabsContent value="catalogue">
            <CatalogueSettingsCard readOnly={!canEditOrg} />
          </TabsContent>
        )}

        {/* Billing & Invoicing */}
        {canManageBilling && (
          <TabsContent value="billing" className="space-y-6">
            <BillingSettingsCard readOnly={!canEditOrg} />
            <BillingAccountsCard />
          </TabsContent>
        )}

        {/* Integrations */}
        {canUseIntegrations && (
          <TabsContent value="integrations">
            <div className="space-y-6">
              <EventsAirCard />
              <ZoomCredentialsCard />
              <OrgStripeCredentials />
              <OrgDtcmEticketCredentials />
              <OrgAiCredentials />
              {canLinkQuickBooks && <OrgQuickBooksConnection />}
            </div>
          </TabsContent>
        )}

        {/* API Keys */}
        {canManageApiKeys && (
          <TabsContent value="api-keys" className="space-y-6">
            <ApiKeysCard />
            <OAuthClientsCard />
          </TabsContent>
        )}

        {/* System Logs - SUPER_ADMIN only */}
        {isSuperAdmin && (
          <TabsContent value="system">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-emerald-50 text-emerald-600">
                    <Terminal className="h-4 w-4" />
                  </div>
                  System Logs
                </CardTitle>
                <CardDescription>
                  Monitor and debug application logs in real-time
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between p-4 border rounded-lg bg-muted/50">
                  <div className="space-y-1">
                    <p className="text-sm font-medium">Docker Container Logs</p>
                    <p className="text-xs text-muted-foreground">
                      View real-time logs, filter by level, search, and export logs
                    </p>
                  </div>
                  <Button asChild variant="outline">
                    <Link href="/logs" className="flex items-center gap-2">
                      <Terminal className="h-4 w-4" />
                      Open Logs
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
            {/* The list route is operator-only, so a tenant's own SUPER_ADMIN sees nothing here. */}
            <OrgModulesCard />
            {/* This organisation's CRM retention; hidden when it has no CRM. */}
            {crmEnabled && <CrmRetentionCard />}
          </TabsContent>
        )}
      </Tabs>

      {/*
        Sign-out-everywhere confirms here too (owner, Sep 16 2026), amber rather
        than red: it ends sessions but the person can sign straight back in,
        where Deactivate below locks them out. Same sibling placement, same
        reason — the row re-renders on every fetchUsers().
      */}
      <AlertDialog
        open={!!revokeTarget}
        onOpenChange={(o) => !o && setRevokeTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {revokeTarget && revokeTarget.id === session?.user?.id
                ? "Sign yourself out everywhere?"
                : `Sign ${
                    revokeTarget
                      ? `${revokeTarget.firstName} ${revokeTarget.lastName}`.trim() ||
                        revokeTarget.email
                      : "this user"
                  } out everywhere?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {revokeTarget && revokeTarget.id === session?.user?.id
                ? "This device included — you will need to sign in again. Your password and role do not change."
                : "Every browser session ends and they can sign straight back in with the same password. Use this if a laptop went missing or a session was left open somewhere. To stop them signing in at all, deactivate the account instead. A mobile app already signed in can keep working for up to 24 hours."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-amber-600 text-white hover:bg-amber-700 focus:ring-amber-600"
              onClick={() => {
                const target = revokeTarget;
                setRevokeTarget(null);
                if (target) void handleRevokeSessions(target, true);
              }}
            >
              Sign out everywhere
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/*
        Deactivate confirms here rather than in a window.confirm, so the action
        can carry the red that marks it as the destructive one of the three
        controls on a user row. Mounted as a SIBLING of the tabs, never inside
        the row: the row re-renders on every fetchUsers() and would unmount a
        dialog nested in it mid-decision.
      */}
      <AlertDialog
        open={!!deactivateTarget}
        onOpenChange={(o) => !o && setDeactivateTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Deactivate{" "}
              {deactivateTarget
                ? `${deactivateTarget.firstName} ${deactivateTarget.lastName}`.trim() ||
                  deactivateTarget.email
                : "this user"}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              They are signed out immediately and cannot sign back in. Everything
              assigned to them (deals, sent emails, audit history) stays assigned
              to them, and their role is kept so you can reactivate at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep active</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700 focus:ring-red-600"
              onClick={() => {
                const target = deactivateTarget;
                setDeactivateTarget(null);
                if (target) void handleToggleDeactivated(target, true);
              }}
            >
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ── EventsAir Integration sub-component ────────────────────────────────────────
function EventsAirCard() {
  const { data: config, isLoading: configLoading } = useEventsAirConfig();
  const saveCredentials = useSaveEventsAirCredentials();
  const testConnection = useTestEventsAirConnection();

  const [clientId, setClientId] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState("");
  const [connectionStatus, setConnectionStatus] = useState<"idle" | "success" | "error">("idle");

  const displayClientId = clientId ?? config?.clientId ?? "";

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayClientId.trim() || !clientSecret.trim()) {
      toast.error("Both Client ID and Client Secret are required");
      return;
    }
    try {
      await saveCredentials.mutateAsync({ clientId: displayClientId.trim(), clientSecret: clientSecret.trim() });
      toast.success("EventsAir credentials saved");
      setClientSecret("");
      // The last test was of the old credentials; these have not been tried.
      setConnectionStatus("idle");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save credentials");
    }
  };

  const handleTestConnection = async () => {
    setConnectionStatus("idle");
    try {
      const result = await testConnection.mutateAsync();
      setConnectionStatus(result.connected ? "success" : "error");
      if (result.connected) {
        toast.success("Connection successful");
      } else {
        toast.error("Connection failed — check your credentials");
      }
    } catch {
      setConnectionStatus("error");
      toast.error("Connection test failed");
    }
  };

  if (configLoading) return null;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-sky-50 text-sky-600">
                <Cloud className="h-4 w-4" />
              </div>
              EventsAir Integration
            </CardTitle>
            <CardDescription className="mt-1">
              Connect to EventsAir to import events, contacts, and registrations.
            </CardDescription>
          </div>
          {config?.configured && (
            <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
              Configured
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ea-client-id">Client ID</Label>
              <Input
                id="ea-client-id"
                value={displayClientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="Enter your EventsAir Client ID"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ea-client-secret">Client Secret</Label>
              <Input
                id="ea-client-secret"
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={config?.configured ? "••••••••••••" : "Enter your EventsAir Client Secret"}
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button type="submit" disabled={saveCredentials.isPending}>
              {saveCredentials.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <Save className="mr-2 h-4 w-4" />
              Save Credentials
            </Button>
            {config?.configured && (
              <Button
                type="button"
                variant="outline"
                onClick={handleTestConnection}
                disabled={testConnection.isPending}
              >
                {testConnection.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Test Connection
              </Button>
            )}
            {connectionStatus === "success" && (
              <span className="flex items-center gap-1 text-sm text-green-600">
                <CheckCircle2 className="h-4 w-4" /> Connected
              </span>
            )}
            {connectionStatus === "error" && (
              <span className="flex items-center gap-1 text-sm text-red-600">
                <XCircle className="h-4 w-4" /> Failed
              </span>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

// ── API Keys sub-component ────────────────────────────────────────────────────
/** The key form's "no role" choice: the full API key system role. */
const FULL_ACCESS = "__full__";
function ApiKeysCard() {
  const { data: session } = useSession();
  const isSuperAdmin = session?.user?.role === "SUPER_ADMIN";
  const { data: apiKeys = [], isLoading } = useApiKeys();
  const createKey = useCreateApiKey();
  const revokeKey = useRevokeApiKey();

  const [name, setName] = useState("");
  const [internalTier, setInternalTier] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  // The roles a key may act with, fetched when the form opens (Phase 5).
  const { data: keyRoles = [] } = useApiKeyRoles(dialogOpen);
  const [roleId, setRoleId] = useState<string>(FULL_ACCESS);
  const [copied, setCopied] = useState(false);
  const [revokeId, setRevokeId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const result = await createKey.mutateAsync({
        name: name.trim(),
        rateLimitTier: isSuperAdmin && internalTier ? "INTERNAL" : "NORMAL",
        permissionSetId: roleId === FULL_ACCESS ? null : roleId,
      });
      setNewKey(result.key);
      setName("");
      setInternalTier(false);
      setRoleId(FULL_ACCESS);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create API key");
    }
  };

  const copyKey = async () => {
    if (!newKey) return;
    await navigator.clipboard.writeText(newKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRevoke = async () => {
    if (!revokeId) return;
    try {
      await revokeKey.mutateAsync(revokeId);
      toast.success("API key revoked");
    } catch {
      toast.error("Failed to revoke key");
    }
    setRevokeId(null);
  };

  const formatLastUsed = (d: string | null) =>
    d ? new Date(d).toLocaleDateString() : "Never";

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-amber-50 text-amber-600">
                  <Key className="h-4 w-4" />
                </div>
                API Keys
              </CardTitle>
              <CardDescription className="mt-1">
                Use API keys to connect external tools (e.g. n8n) to the MMG Events API.
                Send the key in an <code className="text-xs bg-muted px-1 py-0.5 rounded">x-api-key</code> header.
              </CardDescription>
            </div>
            <Button size="sm" className="btn-gradient" onClick={() => { setNewKey(null); setDialogOpen(true); }}>
              <Plus className="h-4 w-4 mr-1" /> New Key
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading && (
            <p className="text-sm text-muted-foreground py-4 text-center">Loading…</p>
          )}
          {!isLoading && (apiKeys as ApiKeyRow[]).length === 0 && (
            <p className="text-sm text-muted-foreground py-4 text-center">No API keys yet.</p>
          )}
          {!isLoading && (apiKeys as ApiKeyRow[]).length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Key prefix</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead>Acts as</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(apiKeys as ApiKeyRow[]).map((k) => (
                  <TableRow key={k.id}>
                    <TableCell className="font-medium">{k.name}</TableCell>
                    <TableCell>
                      <code className="text-xs bg-muted px-2 py-1 rounded">{k.prefix}…</code>
                    </TableCell>
                    <TableCell>
                      {k.rateLimitTier === "INTERNAL" ? (
                        <Badge variant="destructive">INTERNAL</Badge>
                      ) : (
                        <Badge variant="outline">NORMAL</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {k.permissionSet ? (
                        <Badge variant="secondary">{k.permissionSet.name}{k.permissionSet.archivedAt ? " (archived: no access)" : ""}</Badge>
                      ) : (
                        <span className="text-muted-foreground">Full access</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">{formatLastUsed(k.lastUsedAt)}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {new Date(k.createdAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        onClick={() => setRevokeId(k.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {/* n8n instructions */}
          <div className="mt-6 rounded-lg border bg-muted/40 p-4 text-sm space-y-2">
            <p className="font-medium">n8n HTTP Request setup</p>
            <p className="text-muted-foreground">Add a header to your HTTP Request node:</p>
            <div className="font-mono text-xs bg-background rounded border px-3 py-2 space-y-1">
              <div><span className="text-blue-600">Header:</span> x-api-key</div>
              <div><span className="text-blue-600">Value:</span>  {'<your key>'}</div>
            </div>
            <p className="text-muted-foreground">Example URLs:</p>
            <div className="font-mono text-xs bg-background rounded border px-3 py-2 space-y-1">
              <div>GET /api/events/EVENT_ID/speakers</div>
              <div>GET /api/events/EVENT_ID/registrations</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Create key dialog */}
      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!o) { setNewKey(null); } setDialogOpen(o); }}>
        <DialogContent className="sm:max-w-[90vw] lg:min-w-[750px] lg:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Create API Key</DialogTitle>
          </DialogHeader>
          {newKey ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Copy your key now — it will <strong>not</strong> be shown again.
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs bg-muted rounded px-3 py-2 break-all">{newKey}</code>
                <Button size="icon" variant="outline" onClick={copyKey}>
                  {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
              <Button className="w-full btn-gradient" onClick={() => { setNewKey(null); setDialogOpen(false); }}>
                Done
              </Button>
            </div>
          ) : (
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Key Name</Label>
                <Input
                  placeholder="e.g. n8n automation"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              {keyRoles.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="key-role">What this key can do</Label>
                  <Select value={roleId} onValueChange={setRoleId}>
                    <SelectTrigger id="key-role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={FULL_ACCESS}>Everything (full access)</SelectItem>
                      {keyRoles.map((r) => (
                        <SelectItem key={r.id} value={r.id} disabled={!r.usable}>
                          {r.name}
                          {r.usable ? "" : " (wider than your access)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    A key with a role can do only what the role grants, through the API and through AI assistants alike.
                  </p>
                </div>
              )}
              {isSuperAdmin && (
                <div className="flex items-start justify-between gap-4 rounded-md border border-amber-300 bg-amber-50 p-3">
                  <div className="space-y-1">
                    <Label htmlFor="internal-tier" className="text-sm font-medium">
                      Internal key (bypass rate limit)
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Skips the 100/hr MCP rate limit. Use only for trusted automation —
                      every request is logged. SUPER_ADMIN-only.
                    </p>
                  </div>
                  <Switch
                    id="internal-tier"
                    checked={internalTier}
                    onCheckedChange={setInternalTier}
                  />
                </div>
              )}
              <div className="flex gap-2 justify-end">
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
                <Button type="submit" className="btn-gradient" disabled={createKey.isPending}>
                  {createKey.isPending ? "Creating…" : "Create Key"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Revoke confirm */}
      <AlertDialog open={!!revokeId} onOpenChange={(o) => !o && setRevokeId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke API Key</AlertDialogTitle>
            <AlertDialogDescription>
              Any n8n workflows or integrations using this key will stop working immediately.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleRevoke}
            >
              Revoke
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ── OAuth Clients sub-component ───────────────────────────────────────────────
// Lists every claude.ai (or other OAuth) registration that has issued at
// least one token to a user in this org. SUPER_ADMIN can flip tier to
// INTERNAL — every token minted from the registration then bypasses the
// MCP 100/hr rate limit. Per-DCR-registration scope, never per-user-globally.
function OAuthClientsCard() {
  const { data: session } = useSession();
  const isSuperAdmin = session?.user?.role === "SUPER_ADMIN";
  const { data: clients = [], isLoading } = useOAuthClients();
  const updateTier = useUpdateOAuthClientTier();

  const handleToggleTier = async (client: OAuthClientRow, nextTier: "NORMAL" | "INTERNAL") => {
    try {
      await updateTier.mutateAsync({ clientId: client.clientId, rateLimitTier: nextTier });
      toast.success(
        nextTier === "INTERNAL"
          ? `Set ${client.clientName ?? client.clientId.slice(0, 12)} to INTERNAL — bypasses rate limit`
          : `Reverted ${client.clientName ?? client.clientId.slice(0, 12)} to NORMAL`,
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to update tier");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-violet-50 text-violet-600">
            <Key className="h-4 w-4" />
          </div>
          OAuth Connections (claude.ai web etc.)
        </CardTitle>
        <CardDescription className="mt-1">
          Browser-based MCP clients connect via OAuth instead of API keys. Each row
          here is one &quot;Add integration&quot; event. SUPER_ADMIN can flip tier to
          INTERNAL to bypass the 100/hr rate limit for that specific connection.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading && (
          <p className="text-sm text-muted-foreground py-4 text-center">Loading…</p>
        )}
        {!isLoading && clients.length === 0 && (
          <p className="text-sm text-muted-foreground py-4 text-center">
            No OAuth connections yet. They appear after someone connects EA-SYS via
            their claude.ai integrations panel.
          </p>
        )}
        {!isLoading && clients.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>User(s)</TableHead>
                <TableHead>Tier</TableHead>
                <TableHead>Active tokens</TableHead>
                <TableHead>Last used</TableHead>
                {isSuperAdmin && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {clients.map((c) => (
                <TableRow key={c.clientId}>
                  <TableCell>
                    <div className="font-medium">{c.clientName ?? "Unnamed client"}</div>
                    <code className="text-[11px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
                      {c.clientId.slice(0, 24)}…
                    </code>
                  </TableCell>
                  <TableCell className="text-sm">
                    {c.users.length === 0
                      ? <span className="text-muted-foreground">—</span>
                      : c.users.map((u) => u.email).join(", ")}
                  </TableCell>
                  <TableCell>
                    {c.rateLimitTier === "INTERNAL" ? (
                      <Badge variant="destructive">INTERNAL</Badge>
                    ) : (
                      <Badge variant="outline">NORMAL</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">{c.activeTokenCount}</TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {c.lastUsedAt ? new Date(c.lastUsedAt).toLocaleDateString() : "Never"}
                  </TableCell>
                  {isSuperAdmin && (
                    <TableCell>
                      <Switch
                        checked={c.rateLimitTier === "INTERNAL"}
                        onCheckedChange={(checked) =>
                          handleToggleTier(c, checked ? "INTERNAL" : "NORMAL")
                        }
                        disabled={updateTier.isPending}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!isSuperAdmin && clients.some((c) => c.rateLimitTier === "INTERNAL") && (
          <p className="mt-3 text-xs text-muted-foreground">
            Tier changes are SUPER_ADMIN-only.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

interface ApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  isActive: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  rateLimitTier: "NORMAL" | "INTERNAL";
  /** The role the key acts with; null means full access. */
  permissionSet: { id: string; name: string; archivedAt: string | null } | null;
}
