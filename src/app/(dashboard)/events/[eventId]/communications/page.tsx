"use client";

import { matchesSurveyResponded } from "@/lib/survey/responded-filter";
import { useCan } from "@/hooks/use-can";

import { useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Mail,
  Users,
  Mic,
  FileText,
  UserCheck,
  Send,
  FileEdit,
  CreditCard,
  AlertCircle,
  UserPlus,
  FileSignature,
  Megaphone,
  Crown,
  CheckCircle2,
  RotateCcw,
  Clock,
  ClipboardList,
  ListChecks,
  Award,
  type LucideIcon,
} from "lucide-react";
import { resolvePastedIds } from "@/lib/resolve-pasted-ids";
import {
  useRegistrations,
  useSpeakers,
  useAbstracts,
  useReviewers,
  useEmailTemplates,
} from "@/hooks/use-api";
import { isCustomTemplateSlug } from "@/lib/email-template-slugs";
import { useSessionRoleDefs } from "@/hooks/use-session-roles";
import {
  matchesSessionRoleFilter,
  PRESENTS_FILTER,
  RUNS_FILTER,
  sessionRoleFilterLabel,
} from "@/lib/session-roles";
import { BulkEmailDialog, type BulkEmailEffectiveFilters } from "@/components/bulk-email-dialog";
import { ABSTRACT_PICKER_FETCH_LIMIT, abstractStatusLabel, type AbstractPickerOption } from "@/lib/bulk-email-abstract-picker";
import { AbstractPickerDialog, type AbstractSelection } from "@/components/abstracts/abstract-picker-dialog";
import { OWES_MONEY_FILTER, excludedAsNoBalance, excludesCancelledByDefault, excludesGroupMembers } from "@/lib/bulk-email-audience";
import { paidCardNote, summarizePaymentStatuses } from "@/lib/registration-payment-stats";
import { ScheduledEmailsList } from "@/components/communications/scheduled-emails-list";
import { EmailActivityCard } from "@/components/communications/email-activity-card";
import { Skeleton } from "@/components/ui/skeleton";
import { listStateOf, type ListState } from "@/lib/list-state";

type RecipientType = "speakers" | "registrations" | "reviewers" | "abstracts";

interface RegistrationItem {
  /** Surveys answered (list route; the dialog's survey filter count). */
  answeredSurveyIds?: string[];
  id: string;
  serialId: number | null;
  status: string;
  paymentStatus: string;
  badgeType?: string | null;
  ticketType?: { id: string; name: string; isFaculty?: boolean };
  attendee?: { email?: string | null; tags?: string[] } | null;
  /** Group-registration membership — excluded from dunning counts (H2). */
  group?: { id: string } | null;
  /** The balance the list route works out; absent for a reader who cannot see money. */
  rowMoney?: { amountDue: number } | null;
}

/** The cards with a "Select by IDs" box. */
type PasteAudience = "registrations" | "speakers";

/** The paste box's words, per card: a speaker has no number. */
const PASTE_WORDS: Record<PasteAudience, { intro: string; placeholder: string; matches: string }> = {
  registrations: {
    intro:
      "Paste registration numbers, full IDs, or emails, one per line or separated by commas. The matching registrations open in the email composer, ready to send.",
    placeholder: "002\n005\njane@example.com",
    matches: "Matches a registration #, the full registration ID, or the attendee email.",
  },
  speakers: {
    intro:
      "Paste speakers' emails or full IDs, one per line or separated by commas. The matching speakers open in the email composer, ready to send.",
    placeholder: "jane@example.com\nomar@example.com",
    matches: "Matches the speaker's email or the full speaker ID.",
  },
};

interface SpeakerItem {
  id: string;
  status: string;
  email?: string;
  additionalEmail?: string | null;
  agreementAcceptedAt: string | null;
  _count?: { sessions: number };
  /** customRoleKey: a role the organisation added (src/lib/session-roles.ts). */
  sessions?: Array<{ role: string; customRoleKey?: string | null }>;
}

interface AbstractItem {
  id: string;
  serialId?: number | null;
  title: string;
  status: string;
  speaker?: { email?: string; firstName?: string; lastName?: string };
}

interface ReviewerItem {
  id: string;
}

// ───────────────────────── Workflow tiles ─────────────────────────
// Pre-built filter + email-type presets for common organizer workflows.
// Tiles bypass the page-level filter dropdowns ("Advanced filters") —
// clicking one opens the dialog with the tile's filters + email type
// applied, leaving any in-progress advanced composition untouched.

type SpeakerEmailType = "invitation" | "agreement" | "custom";
type RegistrationEmailType =
  | "confirmation"
  | "reminder"
  | "custom"
  | "survey-invitation"
  | "certificate";

interface SpeakerTile {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  filters: {
    status?: string;
    agreementSigned?: string;
    hasSession?: string;
    sessionRole?: string;
  };
  defaultEmailType: SpeakerEmailType;
  matches: (s: SpeakerItem) => boolean;
}

interface RegistrationTile {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  filters: {
    status?: string;
    paymentStatus?: string;
    ticketTypeId?: string;
  };
  defaultEmailType: RegistrationEmailType;
  matches: (r: RegistrationItem) => boolean;
}

const SPEAKER_TILES: SpeakerTile[] = [
  {
    id: "send-invitations",
    label: "Send Invitations",
    description: "Invited speakers awaiting response",
    icon: UserPlus,
    filters: { status: "INVITED" },
    defaultEmailType: "invitation",
    matches: (s) => s.status === "INVITED",
  },
  {
    id: "chase-agreements",
    label: "Chase Agreements",
    description: "Confirmed but agreement not signed",
    icon: FileSignature,
    filters: { status: "CONFIRMED", agreementSigned: "unsigned" },
    defaultEmailType: "agreement",
    matches: (s) => s.status === "CONFIRMED" && !s.agreementAcceptedAt,
  },
  {
    id: "brief-moderators",
    label: "Brief Moderators",
    description: "Speakers in a moderator role",
    icon: Megaphone,
    filters: { sessionRole: "MODERATOR" },
    defaultEmailType: "custom",
    matches: (s) => !!s.sessions?.some((sx) => matchesSessionRoleFilter(sx, "MODERATOR")),
  },
  {
    id: "brief-chairpersons",
    label: "Brief Chairpersons",
    description: "Speakers in a chair role",
    icon: Crown,
    filters: { sessionRole: "CHAIRPERSON" },
    defaultEmailType: "custom",
    matches: (s) => !!s.sessions?.some((sx) => matchesSessionRoleFilter(sx, "CHAIRPERSON")),
  },
  {
    id: "active-faculty",
    label: "Active Faculty",
    description: "Confirmed, signed, with at least one session",
    icon: CheckCircle2,
    filters: { status: "CONFIRMED", agreementSigned: "signed", hasSession: "yes" },
    defaultEmailType: "custom",
    matches: (s) =>
      s.status === "CONFIRMED" &&
      !!s.agreementAcceptedAt &&
      (s._count?.sessions ?? s.sessions?.length ?? 0) > 0,
  },
  {
    id: "reinvite-declined",
    label: "Reinvite Declined",
    description: "Previously declined speakers",
    icon: RotateCcw,
    filters: { status: "DECLINED" },
    defaultEmailType: "invitation",
    matches: (s) => s.status === "DECLINED",
  },
];

const REGISTRATION_TILES: RegistrationTile[] = [
  {
    id: "chase-unpaid",
    label: "Chase Unpaid",
    description: "Confirmed, with a balance still to pay",
    icon: CreditCard,
    // "Those who owe us", by the balance (owner, Nov 12, 2026). This tile
    // sent a Custom email to Confirmed + Unpaid, so it reached people a promo
    // code already covers, free types, and unpaid group members. The count
    // below asks the same rule the send does.
    filters: { status: "CONFIRMED", paymentStatus: OWES_MONEY_FILTER },
    defaultEmailType: "custom",
    matches: (r) =>
      r.status === "CONFIRMED" &&
      !r.group &&
      !excludedAsNoBalance("custom", r.paymentStatus, !!r.ticketType, r.rowMoney?.amountDue ?? null, true),
  },
  {
    id: "welcome-paid",
    label: "Welcome Paid",
    description: "Paid / complimentary / inclusive registrants",
    icon: Mail,
    // Multi-value paymentStatus (comma list) — the backend resolves it to a
    // SQL IN, so the send now reaches all three settled states, matching the
    // tile's count + the `matches` predicate below.
    filters: { status: "CONFIRMED", paymentStatus: "PAID,COMPLIMENTARY,INCLUSIVE" },
    defaultEmailType: "confirmation",
    matches: (r) =>
      r.status === "CONFIRMED" &&
      (r.paymentStatus === "PAID" ||
        r.paymentStatus === "COMPLIMENTARY" ||
        r.paymentStatus === "INCLUSIVE"),
  },
  {
    id: "pre-event-reminder",
    label: "Pre-event Reminder",
    description: "All confirmed registrants",
    icon: Clock,
    filters: { status: "CONFIRMED" },
    defaultEmailType: "reminder",
    matches: (r) => r.status === "CONFIRMED",
  },
  {
    id: "cancelled-reengage",
    label: "Cancelled Re-engagement",
    description: "Cancelled registrations",
    icon: RotateCcw,
    filters: { status: "CANCELLED" },
    defaultEmailType: "custom",
    matches: (r) => r.status === "CANCELLED",
  },
  {
    // Post-event feedback survey invitation. Targets ALL registrations except
    // CANCELLED — check-in is NOT required (organizer decision 2026-07-13,
    // mirroring the same call made for certificates on 2026-07-10).
    //
    // The CHECKED_IN pre-filter this used to carry was not merely a narrower
    // default: completing the survey is what stamps `surveyCompletedAt`, which
    // is the trigger for certificate auto-issue. Gating the invitation on
    // check-in therefore re-imposed, one step upstream, exactly the check-in
    // gate that was deliberately removed from certificate issuance — so an
    // attendee who was never scanned in could never earn their CME certificate,
    // no matter how they were tagged. The tag is the gate; check-in is not.
    //
    // Backend mints a per-recipient `survey:{regId}` token + injects
    // {{surveyLink}}. Organizer narrows the audience per-send via the dialog's
    // "Filter recipients" section, and overrides the body via the per-event
    // "Survey Invitation" template.
    id: "send-survey",
    label: "Send Survey Invitations",
    description: "Post-event feedback link to all registrants",
    icon: ClipboardList,
    filters: {},
    defaultEmailType: "survey-invitation",
    matches: (r) => r.status !== "CANCELLED",
  },
  {
    // Post-event certificate delivery. Targets ALL registrations (any
    // status except CANCELLED — check-in is NOT required; organizer
    // decision 2026-07-10): the tag is the only gate. The dialog's
    // certificate-template multi-select decides WHICH certs, and each
    // recipient only receives the ones whose template tag they hold — all
    // in one email. Untagged recipients are skipped, never emailed.
    id: "send-certificates",
    label: "Send Certificates",
    description: "Issue & email certificate PDFs to all registrants — each gets the certs matching their tags",
    icon: Award,
    filters: {},
    defaultEmailType: "certificate",
    matches: (r) => r.status !== "CANCELLED",
  },
];

/**
 * A card's body once the list it works from has arrived, and a placeholder
 * until then (Nov 23, 2026).
 *
 * The page used to draw nothing until all four lists were in, so the slowest
 * one (abstracts, the largest by far) held back the registrations and speakers
 * cards that had been ready for a while. Each card now waits for its own list
 * only. Everything a card can do, its saved-template tiles included, sits
 * inside this, so no send can be opened on a list that is not there, and a
 * card's 0 always means "none": a list still on its way, one that failed to
 * load and one this person may not read each say so instead (list-state.ts).
 * That matters most for the saved-template tiles: they are never disabled, and
 * the send they open goes to everyone the server finds, whatever the card
 * counted.
 *
 * `placeholder` is the height the card's body usually has once filled (a
 * Tailwind height class). The cards fill in one at a time, and a card that
 * grew by a few hundred pixels pushed the row under it down while someone was
 * reaching for a button there. It is an estimate: what a card holds depends
 * on the event and on what the person may do.
 */
function WhenListArrives({
  state,
  what,
  placeholder,
  onRetry,
  children,
}: {
  state: ListState;
  what: string;
  placeholder: string;
  onRetry: () => void;
  children: ReactNode;
}) {
  if (state === "ready") return <>{children}</>;
  if (state === "denied") {
    return <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">You do not have access to {what} on this event.</p>;
  }
  if (state === "failed") {
    return (
      <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 p-4 text-sm">
        <span>Could not load {what}, so nothing can be sent from here yet.</span>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <div role="status" className={`flex flex-col gap-3 ${placeholder}`}>
      <span className="sr-only">Loading {what}</span>
      <Skeleton className="h-16 w-full shrink-0" />
      <Skeleton className="h-9 w-full shrink-0" />
      <Skeleton className="min-h-0 w-full flex-1" />
    </div>
  );
}

/** A headline number, or a placeholder while its list is on the way. */
function StatNumber({ state, value }: { state: ListState; value: number }) {
  if (state === "loading") return <Skeleton className="my-1 h-6 w-10" aria-hidden="true" />;
  // Not loaded is not 0.
  if (state !== "ready") return <p className="text-2xl font-bold text-muted-foreground" aria-label="Not available">–</p>;
  return <p className="text-2xl font-bold">{value}</p>;
}

export default function CommunicationsPage() {
  const params = useParams();
  const eventId = params.eventId as string;

  // Fetch all data for counts
  const registrationsQuery = useRegistrations(eventId);
  const speakersQuery = useSpeakers(eventId);
  // The list GET defaults to the newest 200 and caps at 500 (review MED 2): ask
  // for the cap so the picker can find older numbers, and tell the dialog when
  // even that was not everything.
  const abstractsQuery = useAbstracts(eventId, { limit: String(ABSTRACT_PICKER_FETCH_LIMIT) });
  const reviewersAnswer = useCan("reviewers.pool.manage", eventId);
  const canSeeReviewers = reviewersAnswer === "allowed";
  const reviewersQuery = useReviewers(eventId, { enabled: canSeeReviewers });
  const templatesQuery = useEmailTemplates(eventId);
  // Every send on this page goes through the bulk email route.
  const canSend = useCan("communications.send", eventId) === "allowed";
  // The certificate and survey sends also need that operation's key; the
  // server refuses them without it (field-permissions.ts), so the tile hides.
  const canSendCertificates = useCan("certificates.issue", eventId) === "allowed";
  const canSendSurvey = useCan("surveys.manage", eventId) === "allowed";
  const registrationTiles = REGISTRATION_TILES.filter(
    (t) =>
      (t.defaultEmailType !== "certificate" || canSendCertificates) &&
      (t.defaultEmailType !== "survey-invitation" || canSendSurvey),
  );

  // Active organizer-created templates (excludes system defaults) — surfaced
  // as one-click tiles so a custom template an organizer activated is
  // reachable here, not just buried in the dialog's Email Type dropdown.
  const customTemplates = (
    (templatesQuery.data?.templates ?? []) as Array<{ slug: string; name: string; isActive: boolean }>
  ).filter((t) => t.isActive && isCustomTemplateSlug(t.slug));

  const registrations = (registrationsQuery.data ?? []) as RegistrationItem[];
  const speakers = (speakersQuery.data ?? []) as SpeakerItem[];
  const abstracts = (abstractsQuery.data ?? []) as AbstractItem[];
  // The dialog's abstract picker (status + tick by number / title / author
  // email) works from the rows this page already holds; no second fetch.
  const abstractOptions: AbstractPickerOption[] = abstracts.map((a) => ({
    id: a.id,
    serialId: a.serialId ?? null,
    title: a.title,
    status: a.status,
    email: a.speaker?.email ?? "",
    authorName: [a.speaker?.firstName, a.speaker?.lastName].filter(Boolean).join(" "),
  }));
  const reviewerData = reviewersQuery.data as { reviewers?: ReviewerItem[] } | undefined;
  const reviewers = (reviewerData?.reviewers ?? []) as ReviewerItem[];
  // Distinct non-empty badge types present on this event's registrations —
  // passed to the send dialog as the Badge type checkbox options.
  const badgeTypes = Array.from(
    new Set(
      registrations
        .map((r) => r.badgeType)
        .filter((b): b is string => !!b && b.trim().length > 0),
    ),
  ).sort();

  // Each card waits for its own list and says so when that list is loading,
  // failed or not this person's to read (list-state.ts). The reviewers list is
  // asked for only once it is known that this person may read it, so that
  // answer is part of its state: on a fresh page load the question is open
  // before the list is even requested, and the card would say 0.
  const registrationsState = listStateOf(registrationsQuery);
  const speakersState = listStateOf(speakersQuery);
  const abstractsState = listStateOf(abstractsQuery);
  const reviewersState = listStateOf(reviewersQuery, reviewersAnswer);

  // Registration audience filtering lives entirely in the send dialog
  // (BulkEmailDialog "Filter recipients") — no duplicated page-level controls.
  const [speakerStatusFilter, setSpeakerStatusFilter] = useState("all");
  // Tier-1 speaker filters
  const [speakerAgreementFilter, setSpeakerAgreementFilter] = useState("all");
  const [speakerHasSessionFilter, setSpeakerHasSessionFilter] = useState("all");
  const [speakerRoleFilter, setSpeakerRoleFilter] = useState("all");

  // Bulk email dialog state
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [activeAudience, setActiveAudience] = useState<RecipientType>("registrations");
  const [activeStatusFilter, setActiveStatusFilter] = useState<string | undefined>();
  const [activePaymentStatusFilter, setActivePaymentStatusFilter] = useState<string | undefined>();
  const [activeTicketTypeFilter, setActiveTicketTypeFilter] = useState<string | undefined>();
  const [activeBadgeTypesFilter, setActiveBadgeTypesFilter] = useState<string[]>([]);
  const [activeTagsFilter, setActiveTagsFilter] = useState<string[]>([]);
  const [activeAgreementSignedFilter, setActiveAgreementSignedFilter] = useState<string | undefined>();
  const [activeHasSessionFilter, setActiveHasSessionFilter] = useState<string | undefined>();
  const [activeSessionRoleFilter, setActiveSessionRoleFilter] = useState<string | undefined>();
  const sessionRoleDefs = useSessionRoleDefs();
  const [activeDefaultEmailType, setActiveDefaultEmailType] = useState<string | undefined>();
  // When the organizer picks specific recipients ("Select by IDs"), the dialog
  // runs in "selected" mode over these ids instead of an audience-wide filter.
  const [activeRecipientIds, setActiveRecipientIds] = useState<string[]>([]);
  const [activeSelectionMode, setActiveSelectionMode] = useState<"all" | "selected">("all");

  // "Select by IDs" — paste a CSV column of registration #s / IDs / emails to
  // email exactly those registrations (the workflow the organizer used on the
  // registrations list: copy a column from a spreadsheet, bulk-act on it).
  // Speakers too (Dec 1, 2026): they have no number, so an email or a full ID.
  const [selectByIdsOpen, setSelectByIdsOpen] = useState(false);
  const [pasteAudience, setPasteAudience] = useState<PasteAudience>("registrations");
  const [pasteIds, setPasteIds] = useState("");
  const [matchResult, setMatchResult] = useState<{ matched: string[]; unmatched: string[] } | null>(null);

  // Abstracts: the audience is chosen on the card BEFORE composing (Sep 9,
  // 2026, owner: like the registration id lookup, not after Send). A status
  // and, optionally, a fixed list of abstract ids; the send dialog counts the
  // real audience on the server from these.
  const [abstractPickerOpen, setAbstractPickerOpen] = useState(false);
  const [abstractSelection, setAbstractSelection] = useState<AbstractSelection>({ ids: [], status: "all" });

  // Computed counts
  // Paid = money collected only; complimentary and sponsor-paid are named
  // on the tile, not counted in it (organiser report on OOPVF2026).
  const paymentSummary = summarizePaymentStatuses(registrations);
  const paidNote = paidCardNote(paymentSummary);
  const unpaidRegistrations = registrations.filter(
    (r) => r.paymentStatus === "UNPAID"
  );

  const filteredSpeakers = speakers.filter((s) => {
    if (speakerStatusFilter !== "all" && s.status !== speakerStatusFilter) return false;
    if (speakerAgreementFilter === "signed" && !s.agreementAcceptedAt) return false;
    if (speakerAgreementFilter === "unsigned" && s.agreementAcceptedAt) return false;
    const sessionCount = s._count?.sessions ?? s.sessions?.length ?? 0;
    if (speakerHasSessionFilter === "yes" && sessionCount === 0) return false;
    if (speakerHasSessionFilter === "no" && sessionCount > 0) return false;
    if (speakerRoleFilter !== "all" && !s.sessions?.some((sx) => matchesSessionRoleFilter(sx, speakerRoleFilter))) {
      return false;
    }
    return true;
  });

  // Unique abstract submitters (deduplicated by speaker email)
  const uniqueSubmitters = new Set(
    abstracts
      .map((a) => a.speaker?.email)
      .filter(Boolean)
  );

  function getAudienceCount(key: RecipientType): number {
    switch (key) {
      case "registrations":
        return registrations.length;
      case "speakers":
        return filteredSpeakers.length;
      case "abstracts":
        return uniqueSubmitters.size;
      case "reviewers":
        return reviewers.length;
    }
  }

  // Live recipient counts the dialog calls with its current effective filters
  // (so a tile or an in-dialog payment override shows the true number, not the
  // advanced-filter total). Mirror the send `where` dimensions; paymentStatus
  // may be a comma-separated multi-value list.
  function countRegistrations(f: BulkEmailEffectiveFilters): number {
    const payStatuses =
      f.paymentStatus && f.paymentStatus !== "all"
        ? f.paymentStatus.split(",").map((s) => s.trim()).filter(Boolean)
        : null;
    const only = f.onlyIds ? new Set(f.onlyIds) : null;
    return registrations.filter((r) => {
      if (only && !only.has(r.id)) return false;
      if (f.status && f.status !== "all" && r.status !== f.status) return false;
      // Same rule the server applies to build the audience — imported, not
      // restated, so this count cannot drift from the actual send.
      if (excludesCancelledByDefault(f.emailType, f.status, f.owesMoney) && r.status === "CANCELLED")
        return false;
      // Group members are never dunned individually (H2) — count matches send.
      if (excludesGroupMembers(f.emailType, f.owesMoney) && r.group)
        return false;
      // Complimentary / sponsor-paid / no type yet / nothing left to pay: never sent a payment reminder.
      if (excludedAsNoBalance(f.emailType, r.paymentStatus, !!r.ticketType, r.rowMoney?.amountDue ?? null, f.owesMoney)) return false;
      if (payStatuses && !payStatuses.includes(r.paymentStatus)) return false;
      if (f.ticketTypeIds && f.ticketTypeIds.length > 0 && !(r.ticketType?.id && f.ticketTypeIds.includes(r.ticketType.id))) return false;
      if (f.badgeTypes && f.badgeTypes.length > 0 && !(r.badgeType && f.badgeTypes.includes(r.badgeType))) return false;
      if (f.tags && f.tags.length > 0) {
        const tags = r.attendee?.tags ?? [];
        if (!f.tags.some((t) => tags.includes(t))) return false;
      }
      if (f.excludeFaculty && r.ticketType?.isFaculty) return false;
      if (!matchesSurveyResponded(r.answeredSurveyIds, f.surveyResponded)) return false;
      return true;
    }).length;
  }

  function countSpeakers(f: BulkEmailEffectiveFilters): number {
    return speakers.filter((s) => {
      if (f.status && f.status !== "all" && s.status !== f.status) return false;
      if (f.agreementSigned === "signed" && !s.agreementAcceptedAt) return false;
      if (f.agreementSigned === "unsigned" && s.agreementAcceptedAt) return false;
      const sessionCount = s._count?.sessions ?? s.sessions?.length ?? 0;
      if (f.hasSession === "yes" && sessionCount === 0) return false;
      if (f.hasSession === "no" && sessionCount > 0) return false;
      if (f.sessionRole && !s.sessions?.some((x) => matchesSessionRoleFilter(x, f.sessionRole!))) return false;
      return true;
    }).length;
  }

  function pickRecipientCounter() {
    if (activeAudience === "registrations") return countRegistrations;
    if (activeAudience === "speakers") return countSpeakers;
    return undefined;
  }
  const recipientCountFor = pickRecipientCounter();

  function openEmailDialog(audience: RecipientType) {
    setActiveAudience(audience);
    setActiveSelectionMode("all");
    setActiveRecipientIds([]);
    if (audience === "registrations") {
      // No page-level pre-filter — the dialog's "Filter recipients" section
      // owns audience filtering (the single, multi-select filter surface).
      setActiveStatusFilter(undefined);
      setActivePaymentStatusFilter(undefined);
      setActiveTicketTypeFilter(undefined);
      setActiveBadgeTypesFilter([]);
      setActiveTagsFilter([]);
      setActiveAgreementSignedFilter(undefined);
      setActiveHasSessionFilter(undefined);
      setActiveSessionRoleFilter(undefined);
    } else if (audience === "speakers") {
      setActiveStatusFilter(
        speakerStatusFilter !== "all" ? speakerStatusFilter : undefined
      );
      setActivePaymentStatusFilter(undefined);
      setActiveTicketTypeFilter(undefined);
      setActiveBadgeTypesFilter([]);
      setActiveTagsFilter([]);
      setActiveAgreementSignedFilter(
        speakerAgreementFilter !== "all" ? speakerAgreementFilter : undefined
      );
      setActiveHasSessionFilter(
        speakerHasSessionFilter !== "all" ? speakerHasSessionFilter : undefined
      );
      setActiveSessionRoleFilter(
        speakerRoleFilter !== "all" ? speakerRoleFilter : undefined
      );
    } else if (audience === "abstracts") {
      // Chosen on the card's Select abstracts picker. Registrations parity: a
      // ticked list runs the dialog in "selected" mode over exactly those ids.
      setActiveSelectionMode(abstractSelection.ids.length > 0 ? "selected" : "all");
      setActiveRecipientIds(abstractSelection.ids);
      setActiveStatusFilter(abstractSelection.status !== "all" ? abstractSelection.status : undefined);
      setActivePaymentStatusFilter(undefined);
      setActiveTicketTypeFilter(undefined);
      setActiveBadgeTypesFilter([]);
      setActiveTagsFilter([]);
      setActiveAgreementSignedFilter(undefined);
      setActiveHasSessionFilter(undefined);
      setActiveSessionRoleFilter(undefined);
    } else {
      setActiveStatusFilter(undefined);
      setActivePaymentStatusFilter(undefined);
      setActiveTicketTypeFilter(undefined);
      setActiveBadgeTypesFilter([]);
      setActiveTagsFilter([]);
      setActiveAgreementSignedFilter(undefined);
      setActiveHasSessionFilter(undefined);
      setActiveSessionRoleFilter(undefined);
    }
    setActiveDefaultEmailType(undefined);
    setEmailDialogOpen(true);
  }

  // Tile click — bypasses the page-level filter dropdowns entirely.
  // Pushes the tile's filter combo + email type straight into the
  // dialog. Leaves the Advanced filter inputs untouched so an
  // in-progress composition isn't clobbered by an unrelated quick
  // tile send.
  function openTileDialog(
    audience: "speakers" | "registrations",
    tile: SpeakerTile | RegistrationTile
  ) {
    setActiveAudience(audience);
    setActiveSelectionMode("all");
    setActiveRecipientIds([]);
    setActiveStatusFilter(tile.filters.status);
    if (audience === "registrations") {
      const f = tile.filters as RegistrationTile["filters"];
      setActivePaymentStatusFilter(f.paymentStatus);
      setActiveTicketTypeFilter(f.ticketTypeId);
      setActiveBadgeTypesFilter([]);
      setActiveTagsFilter([]);
      setActiveAgreementSignedFilter(undefined);
      setActiveHasSessionFilter(undefined);
      setActiveSessionRoleFilter(undefined);
    } else {
      const f = tile.filters as SpeakerTile["filters"];
      setActivePaymentStatusFilter(undefined);
      setActiveTicketTypeFilter(undefined);
      setActiveBadgeTypesFilter([]);
      setActiveTagsFilter([]);
      setActiveAgreementSignedFilter(f.agreementSigned);
      setActiveHasSessionFilter(f.hasSession);
      setActiveSessionRoleFilter(f.sessionRole);
    }
    setActiveDefaultEmailType(tile.defaultEmailType);
    setEmailDialogOpen(true);
  }

  // Open the dialog for an audience pre-selected to a saved custom template.
  // Sends to ALL of that audience (no extra filter) — the organizer can
  // narrow via Advanced filters or selected recipients before sending.
  function openTemplateDialog(audience: RecipientType, slug: string) {
    setActiveAudience(audience);
    setActiveSelectionMode("all");
    setActiveRecipientIds([]);
    setActiveStatusFilter(undefined);
    setActivePaymentStatusFilter(undefined);
    setActiveTicketTypeFilter(undefined);
    setActiveBadgeTypesFilter([]);
    setActiveTagsFilter([]);
    setActiveAgreementSignedFilter(undefined);
    setActiveHasSessionFilter(undefined);
    setActiveSessionRoleFilter(undefined);
    setActiveDefaultEmailType(`template:${slug}`);
    setEmailDialogOpen(true);
  }

  function openSelectByIds(audience: PasteAudience) {
    setPasteAudience(audience);
    setPasteIds("");
    setMatchResult(null);
    setSelectByIdsOpen(true);
  }

  /** The rows a pasted list is matched against: the card the box was opened from. */
  const pasteRows = () =>
    pasteAudience === "speakers"
      ? // Either of a speaker's two addresses finds them (a send copies the second).
        speakers.flatMap((s) =>
          [s.email, s.additionalEmail].map((email) => ({ id: s.id, serialId: null, attendee: { email } })),
        )
      : registrations;

  const handleMatchPastedIds = () =>
    setMatchResult(resolvePastedIds(pasteIds, pasteRows()));

  // Resolve the pasted ids → open the dialog in "selected" mode over exactly
  // those registrations or speakers (the card the paste box was opened from).
  function applyPastedSelection() {
    const result = matchResult ?? resolvePastedIds(pasteIds, pasteRows());
    // Email pressed before Match: a line that matched nobody is shown first,
    // never dropped unseen, and a paste that matched nothing says so (review
    // of 2a1a10dcb). The next press sends to what did match.
    if (!matchResult && (result.unmatched.length > 0 || result.matched.length === 0)) {
      setMatchResult(result);
      return;
    }
    if (result.matched.length === 0) return;
    setActiveAudience(pasteAudience);
    setActiveSelectionMode("selected");
    setActiveRecipientIds(result.matched);
    setActiveStatusFilter(undefined);
    setActivePaymentStatusFilter(undefined);
    setActiveTicketTypeFilter(undefined);
    setActiveAgreementSignedFilter(undefined);
    setActiveHasSessionFilter(undefined);
    setActiveSessionRoleFilter(undefined);
    setActiveDefaultEmailType(undefined);
    setSelectByIdsOpen(false);
    setMatchResult(null);
    setEmailDialogOpen(true);
  }

  // One-click tiles for the event's active custom templates, scoped to an
  // audience. Rendered under the Registrations and Speakers cards.
  function renderSavedTemplates(audience: RecipientType) {
    if (!canSend || customTemplates.length === 0) return null;
    return (
      <div className="space-y-2 border-t pt-3">
        <p className="text-xs font-medium text-muted-foreground">Your templates</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {customTemplates.map((t) => (
            <button
              key={t.slug}
              type="button"
              onClick={() => openTemplateDialog(audience, t.slug)}
              className="flex items-center gap-2 rounded-lg border p-3 text-left transition hover:border-primary hover:bg-muted/50"
            >
              <FileEdit className="h-4 w-4 flex-shrink-0 text-primary" />
              <span className="truncate text-sm font-medium">{t.name}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2.5">
            <Mail className="h-6 w-6 shrink-0 text-primary" />
            Communications
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Send emails to your event audience — registrants, speakers, abstract submitters, and reviewers.
          </p>
        </div>
        <Link href={`/events/${eventId}/communications/templates`}>
          <Button variant="outline">
            <FileEdit className="mr-2 h-4 w-4" />
            Email Templates
          </Button>
        </Link>
      </div>

      {/* Quick Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-blue-50 p-2">
                <Users className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <StatNumber state={registrationsState} value={registrations.length} />
                <p className="text-xs text-muted-foreground">Registrations</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-green-50 p-2">
                <CreditCard className="h-5 w-5 text-green-600" />
              </div>
              <div>
                <StatNumber state={registrationsState} value={paymentSummary.paid} />
                <p className="text-xs text-muted-foreground">{paidNote ? `Paid · ${paidNote}` : "Paid"}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-amber-50 p-2">
                <AlertCircle className="h-5 w-5 text-amber-600" />
              </div>
              <div>
                <StatNumber state={registrationsState} value={unpaidRegistrations.length} />
                <p className="text-xs text-muted-foreground">Unpaid</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-purple-50 p-2">
                <Mic className="h-5 w-5 text-purple-600" />
              </div>
              <div>
                <StatNumber state={speakersState} value={speakers.length} />
                <p className="text-xs text-muted-foreground">Speakers</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Audience Cards */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Registrations Card */}
        <Card data-audience="registrations">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              Registrations
            </CardTitle>
            <CardDescription>
              One-click sends for common workflows, or open Advanced filters to compose freely.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <WhenListArrives state={registrationsState} what="registrations" placeholder="h-[32rem]" onRetry={() => void registrationsQuery.refetch()}>
            {/* Workflow tiles — one-click presets for common sends */}
            {canSend && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {registrationTiles.map((tile) => {
                const count = registrations.filter(tile.matches).length;
                const Icon = tile.icon;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => openTileDialog("registrations", tile)}
                    disabled={count === 0}
                    className="flex flex-col gap-1 rounded-lg border p-3 text-left transition hover:border-primary hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-transparent"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Icon className="h-4 w-4 flex-shrink-0 text-primary" />
                        <span className="truncate text-sm font-medium">{tile.label}</span>
                      </div>
                      <span className="text-sm font-semibold tabular-nums text-primary">{count}</span>
                    </div>
                    <p className="line-clamp-1 text-xs text-muted-foreground">{tile.description}</p>
                  </button>
                );
              })}
            </div>
            )}

            {/* Select by IDs — paste a spreadsheet column to email exactly
                those registrations. */}
            {canSend && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => openSelectByIds("registrations")}
              disabled={registrations.length === 0}
            >
              <ListChecks className="mr-2 h-4 w-4" />
              Select by IDs
            </Button>
            )}

            {/* Compose freely — opens the send dialog, where the audience is
                filtered (status / payment / registration type / badge / tags /
                exclude faculty — all multi-select) with a live recipient count.
                Single filter surface, shared with the registrations-list
                "Email All" — no duplicated page-level filter controls. */}
            <div className="flex items-center justify-between rounded-lg border p-3">
              <span className="text-sm text-muted-foreground">
                {registrations.length} registration{registrations.length !== 1 ? "s" : ""} — filter the audience in the send dialog
              </span>
              {canSend && (
              <Button
                size="sm"
                onClick={() => openEmailDialog("registrations")}
                disabled={registrations.length === 0}
              >
                <Send className="mr-2 h-4 w-4" />
                Send Email
              </Button>
              )}
            </div>

            {renderSavedTemplates("registrations")}
            </WhenListArrives>
          </CardContent>
        </Card>

        {/* Speakers Card */}
        <Card data-audience="speakers">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mic className="h-5 w-5 text-primary" />
              Speakers
            </CardTitle>
            <CardDescription>
              One-click sends for common workflows, or open Advanced filters to compose freely.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <WhenListArrives state={speakersState} what="speakers" placeholder="h-96" onRetry={() => void speakersQuery.refetch()}>
            {/* Workflow tiles — one-click presets for common sends */}
            {canSend && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {SPEAKER_TILES.map((tile) => {
                const count = speakers.filter(tile.matches).length;
                const Icon = tile.icon;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => openTileDialog("speakers", tile)}
                    disabled={count === 0}
                    className="flex flex-col gap-1 rounded-lg border p-3 text-left transition hover:border-primary hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-transparent"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Icon className="h-4 w-4 flex-shrink-0 text-primary" />
                        <span className="truncate text-sm font-medium">{tile.label}</span>
                      </div>
                      <span className="text-sm font-semibold tabular-nums text-primary">{count}</span>
                    </div>
                    <p className="line-clamp-1 text-xs text-muted-foreground">{tile.description}</p>
                  </button>
                );
              })}
            </div>
            )}

            {/* Select by IDs — paste a spreadsheet column of emails to email
                exactly those speakers. */}
            {canSend && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => openSelectByIds("speakers")}
              disabled={speakers.length === 0}
            >
              <ListChecks className="mr-2 h-4 w-4" />
              Select by IDs
            </Button>
            )}

            {/* Advanced filters — escape hatch for ad-hoc segments */}
            <details className="group rounded-lg border [&[open]>summary>svg]:rotate-90">
              <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground">
                <svg className="h-3 w-3 transition-transform" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                  <path d="M4.5 2.5l4 3.5-4 3.5z" />
                </svg>
                Advanced filters
              </summary>
              <div className="space-y-4 border-t p-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Speaker Status</label>
                <Select value={speakerStatusFilter} onValueChange={setSpeakerStatusFilter}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All ({speakers.length})</SelectItem>
                    <SelectItem value="INVITED">
                      Invited ({speakers.filter((s) => s.status === "INVITED").length})
                    </SelectItem>
                    <SelectItem value="CONFIRMED">
                      Confirmed ({speakers.filter((s) => s.status === "CONFIRMED").length})
                    </SelectItem>
                    <SelectItem value="DECLINED">
                      Declined ({speakers.filter((s) => s.status === "DECLINED").length})
                    </SelectItem>
                    <SelectItem value="CANCELLED">
                      Cancelled ({speakers.filter((s) => s.status === "CANCELLED").length})
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Agreement</label>
                <Select value={speakerAgreementFilter} onValueChange={setSpeakerAgreementFilter}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All ({speakers.length})</SelectItem>
                    <SelectItem value="signed">
                      Signed ({speakers.filter((s) => s.agreementAcceptedAt).length})
                    </SelectItem>
                    <SelectItem value="unsigned">
                      Unsigned ({speakers.filter((s) => !s.agreementAcceptedAt).length})
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Has Session</label>
                <Select value={speakerHasSessionFilter} onValueChange={setSpeakerHasSessionFilter}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All ({speakers.length})</SelectItem>
                    <SelectItem value="yes">
                      Has Session ({speakers.filter((s) => (s._count?.sessions ?? s.sessions?.length ?? 0) > 0).length})
                    </SelectItem>
                    <SelectItem value="no">
                      No Session ({speakers.filter((s) => (s._count?.sessions ?? s.sessions?.length ?? 0) === 0).length})
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Session Role</label>
                <Select value={speakerRoleFilter} onValueChange={setSpeakerRoleFilter}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Roles</SelectItem>
                    {/* The two duties, then the organisation's roles (session-roles.ts):
                        the count uses the rule the send selects with. */}
                    {/* A hidden role is still listed while somebody holds it: they can still be emailed. */}
                    {[
                      RUNS_FILTER,
                      PRESENTS_FILTER,
                      ...sessionRoleDefs
                        .filter((r) => !r.hidden || speakers.some((s) => s.sessions?.some((sx) => matchesSessionRoleFilter(sx, r.key))))
                        .map((r) => r.key),
                    ].map((filter) => (
                      <SelectItem key={filter} value={filter}>
                        {sessionRoleFilterLabel(filter, sessionRoleDefs)} (
                        {speakers.filter((s) => s.sessions?.some((sx) => matchesSessionRoleFilter(sx, filter))).length})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <span className="text-sm font-medium">
                {filteredSpeakers.length} recipient{filteredSpeakers.length !== 1 ? "s" : ""}
              </span>
              {canSend && (
              <Button
                size="sm"
                onClick={() => openEmailDialog("speakers")}
                disabled={filteredSpeakers.length === 0}
              >
                <Send className="mr-2 h-4 w-4" />
                Send Email
              </Button>
              )}
            </div>
              </div>
            </details>

            {renderSavedTemplates("speakers")}
            </WhenListArrives>
          </CardContent>
        </Card>

        {/* Abstract Submitters Card */}
        <Card data-audience="abstracts">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" />
              Abstract Submitters
            </CardTitle>
            <CardDescription>
              Resend confirmations or decisions, remind draft authors, or write your own email. Choose the
              audience first: filter by status, paste numbers or emails, or tick abstracts, then compose.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <WhenListArrives state={abstractsState} what="abstracts" placeholder="h-48" onRetry={() => void abstractsQuery.refetch()}>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="text-2xl font-bold">{abstracts.length}</p>
                <p className="text-xs text-muted-foreground">Total Abstracts</p>
              </div>
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="text-2xl font-bold">{uniqueSubmitters.size}</p>
                <p className="text-xs text-muted-foreground">Unique Submitters</p>
              </div>
            </div>
            {canSend && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => setAbstractPickerOpen(true)}
              disabled={abstracts.length === 0}
            >
              <ListChecks className="mr-2 h-4 w-4" />
              Select abstracts
            </Button>
            )}

            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <span className="min-w-0 text-sm">
                {abstractSelection.ids.length > 0 ? (
                  <span className="font-medium">
                    {abstractSelection.ids.length} abstract{abstractSelection.ids.length === 1 ? "" : "s"} selected
                    {abstractSelection.status !== "all" && ` · ${abstractStatusLabel(abstractSelection.status)}`}
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    Everyone
                    {abstractSelection.status !== "all" && ` with status ${abstractStatusLabel(abstractSelection.status)}`}
                    {" "}— the exact count is worked out when you compose
                  </span>
                )}
                {(abstractSelection.ids.length > 0 || abstractSelection.status !== "all") && (
                  <button
                    type="button"
                    className="ml-2 text-xs underline underline-offset-2"
                    onClick={() => setAbstractSelection({ ids: [], status: "all" })}
                  >
                    Clear
                  </button>
                )}
              </span>
              {canSend && (
              <Button
                size="sm"
                onClick={() => openEmailDialog("abstracts")}
                disabled={abstracts.length === 0}
              >
                <Send className="mr-2 h-4 w-4" />
                {abstractSelection.ids.length > 0 ? `Email ${abstractSelection.ids.length}` : "Send Email"}
              </Button>
              )}
            </div>
            </WhenListArrives>
          </CardContent>
        </Card>

        {/* Reviewers Card */}
        <Card data-audience="reviewers">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-primary" />
              Reviewers
            </CardTitle>
            <CardDescription>
              Send the reviewer invitation or a custom message to the event&apos;s reviewers.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <WhenListArrives state={reviewersState} what="reviewers" placeholder="h-36" onRetry={() => void reviewersQuery.refetch()}>
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-2xl font-bold">{reviewers.length}</p>
              <p className="text-xs text-muted-foreground">Assigned Reviewers</p>
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <span className="text-sm font-medium">
                {reviewers.length} recipient{reviewers.length !== 1 ? "s" : ""}
              </span>
              {canSend && (
              <Button
                size="sm"
                onClick={() => openEmailDialog("reviewers")}
                disabled={reviewers.length === 0}
              >
                <Send className="mr-2 h-4 w-4" />
                Send Email
              </Button>
              )}
            </div>
            </WhenListArrives>
          </CardContent>
        </Card>
      </div>

      {/* Scheduled Emails */}
      <ScheduledEmailsList eventId={eventId} />

      {/* Email Activity — the team/user rollup of everything sent for this event */}
      <div className="mt-6">
        <EmailActivityCard eventId={eventId} />
      </div>

      {/* Bulk Email Dialog */}
      {/* Select by IDs — paste a list, email exactly those registrations or speakers.
          One long unbroken pasted token wraps, never widens the dialog (ui/dialog.tsx caps the column). */}
      <Dialog open={selectByIdsOpen} onOpenChange={(o) => { setSelectByIdsOpen(o); if (!o) setMatchResult(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ListChecks className="h-5 w-5" />
              Select by IDs
            </DialogTitle>
            <DialogDescription>
              {PASTE_WORDS[pasteAudience].intro}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-2">
              <Label htmlFor="comm-paste-ids">IDs / emails</Label>
              <Textarea
                id="comm-paste-ids"
                value={pasteIds}
                onChange={(e) => { setPasteIds(e.target.value); setMatchResult(null); }}
                placeholder={PASTE_WORDS[pasteAudience].placeholder}
                rows={7}
                // The shared Textarea grows with its content (field-sizing-content),
                // so rows alone is not a ceiling: a pasted column of 35+ ids pushed
                // the Match / Email buttons off the screen. Cap it and scroll inside.
                className="max-h-60 overflow-y-auto font-mono text-sm"
              />
              <p className="text-xs text-muted-foreground">
                {PASTE_WORDS[pasteAudience].matches}
              </p>
            </div>
            {matchResult && (
              <div className="rounded-md border bg-muted/40 p-3 text-sm">
                <p className="font-medium">
                  {matchResult.matched.length} matched
                  {matchResult.unmatched.length > 0 && ` · ${matchResult.unmatched.length} not found`}
                </p>
                {matchResult.unmatched.length > 0 && (
                  <p className="mt-1 break-words text-xs text-muted-foreground">
                    Not found: {matchResult.unmatched.slice(0, 30).join(", ")}
                    {matchResult.unmatched.length > 30 ? ` … (+${matchResult.unmatched.length - 30})` : ""}
                  </p>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setSelectByIdsOpen(false); setMatchResult(null); }}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={handleMatchPastedIds} disabled={!pasteIds.trim()}>
              Match
            </Button>
            <Button
              onClick={applyPastedSelection}
              disabled={!pasteIds.trim() || (matchResult != null && matchResult.matched.length === 0)}
            >
              Email{matchResult ? ` ${matchResult.matched.length}` : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BulkEmailDialog
        open={emailDialogOpen}
        onOpenChange={setEmailDialogOpen}
        eventId={eventId}
        recipientType={activeAudience}
        recipientIds={activeRecipientIds}
        recipientCount={
          activeSelectionMode === "selected"
            ? activeRecipientIds.length
            : getAudienceCount(activeAudience)
        }
        selectionMode={activeSelectionMode}
        statusFilter={activeStatusFilter}
        paymentStatusFilter={activePaymentStatusFilter}
        ticketTypeFilter={activeTicketTypeFilter}
        badgeTypesFilter={activeBadgeTypesFilter}
        tagsFilter={activeTagsFilter}
        badgeOptions={badgeTypes}
        agreementSignedFilter={activeAgreementSignedFilter}
        hasSessionFilter={activeHasSessionFilter}
        sessionRoleFilter={activeSessionRoleFilter}
        defaultEmailType={activeDefaultEmailType}
        recipientCountFor={recipientCountFor}
        // A pasted list of speakers is a list no filter can express: a
        // scheduled send keeps exactly it, never "everyone matching".
        fixedListOnly={activeAudience === "speakers" && activeSelectionMode === "selected"}
      />

      <AbstractPickerDialog
        open={abstractPickerOpen}
        onOpenChange={setAbstractPickerOpen}
        options={abstractOptions}
        truncated={abstracts.length >= ABSTRACT_PICKER_FETCH_LIMIT}
        selection={abstractSelection}
        onApply={setAbstractSelection}
      />
    </div>
  );
}
