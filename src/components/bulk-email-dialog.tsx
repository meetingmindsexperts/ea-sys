"use client";

import { templateUsesRsvpToken } from "@/lib/rsvp/button";
import { OWES_MONEY_FILTER, bulkTemplateSlugFor, namesAbstractOwnToken, showsNobodyToSendNow } from "@/lib/bulk-email-audience";
import { bulkEmailTypeOptionsFor } from "@/lib/email-template-registry";

import { Fragment, useRef, useState } from "react";
import { useCan } from "@/hooks/use-can";
import type { SurveyRespondedFilter } from "@/lib/survey/responded-filter";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calendar, Eye, Loader2, Mail, Send } from "lucide-react";
import { EmailAttachmentPicker } from "@/components/email/email-attachment-picker";
import { uploadEmailAttachments } from "@/lib/email-attachment-client";
import { toast } from "sonner";
import { MAX_MANUAL_CC, parseEmailList } from "@/lib/email-address-list";
import {
  EMPTY_REGISTRATION_FORM_CHOICE,
  RegistrationFormFields,
  registrationFormPayload,
  type RegistrationFormChoice,
} from "@/components/registrations/registration-form-send";
import {
  MAX_SURVEY_EXPIRY_DAYS,
  MIN_SURVEY_EXPIRY_DAYS,
  parseSurveyExpiryInput,
} from "@/lib/survey/expiry";
import { Checkbox } from "@/components/ui/checkbox";
import { TagInput } from "@/components/ui/tag-input";
import {
  useBulkEmail,
  useEventSurveys,
  useCertificateTemplates,
  useEmailTemplates,
  usePreviewEmailBySlug,
  useScheduleBulkEmail,
  useTickets,
  useEventTags,
  useBulkEmailAudienceCount,
  useRsvpCampaigns,
  useReviewers,
  useSendReviewerInvitations,
  assignedCountOf,
} from "@/hooks/use-api";
import { EmailPreviewDialog } from "@/components/email-preview-dialog";
import { openEmailPreviewWindow } from "@/lib/email-preview-window";
import { EmailTypePicker, type EmailTypePickerGroup } from "@/components/communications/email-type-picker";
import { reportSendInvitations } from "@/components/reviewers/send-invitations-toast";
import { formatPersonName } from "@/lib/utils";
import { sessionRoleFilterLabel } from "@/lib/session-roles";
import { useSessionRoleDefs } from "@/hooks/use-session-roles";
import { describeCertificateCoverSources } from "@/lib/certificates/email-tokens";
import { coverFromSavedTemplate, savedCoverTemplates } from "@/lib/certificates/cover-sources";
import {
  PAYMENT_STATUS_DISPLAY_ORDER,
  PAYMENT_STATUS_LABELS,
} from "@/app/(dashboard)/events/[eventId]/registrations/registration-enums";
import { abstractScopeLabel, abstractStatusLabel, resolveAbstractStatusFilter } from "@/lib/bulk-email-abstract-picker";

/** Prefix marking a Select value as a saved custom template (value = `template:<slug>`). */
const SAVED_TEMPLATE_PREFIX = "template:";

/**
 * The reviewer invitation, offered to the reviewers audience (Nov 19, 2026).
 *
 * It is NOT a bulk type on the server and must not become one
 * (bulkTemplateSlugFor answers null for it): each new reviewer's copy carries
 * a set-password link minted as it is sent. Choosing it here sends through the
 * invitation's own sender (`reviewers/send-invitations`), with the CC, BCC and
 * attachments typed here. It cannot be scheduled (the link is minted as it is
 * sent), so the dialog hides Delivery for it. Offered only to someone who
 * holds that route's key.
 */
const REVIEWER_INVITATION_TYPE = "reviewer-invitation";
const REVIEWER_INVITATION_OPTION = {
  value: REVIEWER_INVITATION_TYPE,
  label: "Reviewer Invitation",
  description: "The event's invitation to review: a new reviewer gets a link to set a password, the others the portal button",
};

/**
 * Effective filter set the dialog asks a page to count against (live recipient
 * count). Mirrors the backend `where` dimensions. `paymentStatus` may be a
 * comma-separated list (multi-value, e.g. the Welcome-Paid tile).
 */
export interface BulkEmailEffectiveFilters {
  status?: string;
  paymentStatus?: string;
  ticketTypeId?: string;
  /** Registrations recipient only — multi ticket-type filter (ANY of). */
  ticketTypeIds?: string[];
  /** Registrations recipient only — registrations with ANY of these badge types. */
  badgeTypes?: string[];
  /** Registrations recipient only — attendees with ANY of these tags. */
  tags?: string[];
  /** Registrations recipient only — drop faculty companion registrations. */
  excludeFaculty?: boolean;
  /** Registrations recipient only: "those who owe us", by the balance (never together with paymentStatus). */
  owesMoney?: boolean;
  /** Registrations recipient only — who did / did not answer a survey (Phase 2). */
  surveyResponded?: SurveyRespondedFilter;
  /**
   * Registrations, fixed-list sends only: count just these ticked rows. The
   * server applies the filters to a fixed list too, so the count must as well
   * (review of Phase 2: 40 ticked, filter flipped, "40 recipients", 0 mailed).
   */
  onlyIds?: string[];
  agreementSigned?: string;
  hasSession?: string;
  sessionRole?: string;
  /**
   * The currently selected email type — lets the page's counter mirror
   * type-specific backend `where` rules (certificate + payment-reminder
   * sends exclude CANCELLED registrations when no explicit status filter
   * is set), keeping the shown count equal to the actual send.
   */
  emailType?: string;
}

/** Render a payment-filter value (single status, comma-list, or "all") as a label. */
/** How the "those who owe us" choice reads in the picker and the summary. */
const OWES_MONEY_LABEL = "Those who owe us (balance due)";

function formatPaymentLabel(value: string): string {
  if (!value || value === "all") return "All payment statuses";
  if (value === OWES_MONEY_FILTER) return OWES_MONEY_LABEL;
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((p) => PAYMENT_STATUS_LABELS[p as keyof typeof PAYMENT_STATUS_LABELS] ?? p)
    .join(" / ");
}

type RecipientType = "speakers" | "registrations" | "reviewers" | "abstracts";

interface EmailTypeOption {
  value: string;
  label: string;
  description: string;
}

interface BulkEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eventId: string;
  recipientType: RecipientType;
  recipientIds: string[];
  recipientCount: number;
  /** "all" when no specific IDs selected (send to all matching filters) */
  selectionMode: "selected" | "all";
  statusFilter?: string;
  /**
   * Optional `PaymentStatus` filter — registrations recipient only.
   * Closes W2-F4 (unpaid-chase workflow). Caller passes through from
   * the registrations list filter bar.
   */
  paymentStatusFilter?: string;
  ticketTypeFilter?: string;
  /** Several registration types from the host page's multi-select; wins over `ticketTypeFilter` when given. */
  ticketTypeFilters?: string[];
  /**
   * The `recipientIds` are a list the filters cannot express (the Speakers page's Invited / Abstract submitters
   * tab), so a scheduled send must keep exactly that list: "everyone matching the filters" would quietly mail the
   * other tab too (review HIGH, Oct 27). Hides that choice and defaults to the fixed list.
   */
  fixedListOnly?: boolean;
  /**
   * Registrations recipient only — pass-through filters (the Communications
   * page Advanced-filters block provides the controls; the dialog carries
   * them into the send payload + recap + live count, like ticketTypeFilter).
   */
  badgeTypesFilter?: string[];
  tagsFilter?: string[];
  /** Registrations recipient only — the page's survey filter, seeded into the dialog. */
  surveyRespondedFilter?: SurveyRespondedFilter | null;
  /**
   * Registrations recipient only — the distinct badge-type values available
   * on this event, used to populate the in-dialog Badge type checkbox list.
   * The host page computes it from its loaded registrations.
   */
  badgeOptions?: string[];
  /**
   * Tier-1 speaker filters (speakers recipient only). Passed through to
   * the bulk-email `filters` payload — backend applies them to the
   * Speaker `where`. No in-dialog re-select control for now (consistent
   * with `statusFilter` pass-through pattern).
   */
  agreementSignedFilter?: string;
  hasSessionFilter?: string;
  sessionRoleFilter?: string;
  /**
   * Tile-driven launch: pre-select an email type (e.g. "agreement",
   * "reminder") instead of falling back to the per-recipient default.
   * Only honored on transition from closed → open so a user who picks
   * a different type mid-dialog isn't clobbered. Must be a valid email
   * type for the current recipient (callers ensure this).
   */
  defaultEmailType?: string;
  /**
   * Who the send goes to, when it is one known person (the Reviewers page's
   * row button): the dialog then says "Send to Dr. Jane Doe" instead of a count.
   */
  recipientName?: string;
  /**
   * Optional live-count function. Given the dialog's current effective
   * filters (including the in-dialog payment dropdown), returns how many
   * recipients an "all"-mode send would actually reach. When provided, it
   * drives the displayed count so tile-initiated sends and in-dialog filter
   * overrides show the true number (not the page's advanced-filter total).
   * Omit for audiences without row data (abstracts/reviewers) — falls back
   * to `recipientCount`. Not used in "selected" mode.
   */
  recipientCountFor?: (filters: BulkEmailEffectiveFilters) => number;
}

// The per-audience dropdowns come from the template registry: each system
// template's `bulk` spec names its type, label, wording and where it sits, and
// the certificate pipeline's non-template option is declared beside them. One
// list, read by this dialog, the Communications tiles and the server.
function getEmailTypes(recipientType: RecipientType): EmailTypeOption[] {
  return bulkEmailTypeOptionsFor(recipientType);
}

/** Whose copy the preview shows (an abstracts send), and what the send would refuse, when the server says. */
function previewNote(shownFor: string | undefined, emails: number, unfilled: string[] | undefined, refusal?: string): string | undefined {
  const whose = shownFor && (emails > 1
    ? `Shown as it goes for ${shownFor}, the first of ${emails}. Each email carries its own details.`
    : `Shown as it goes for ${shownFor}.`);
  // The send's own check, asked ahead of the send (email-token-map.ts).
  if (refusal) return [whose, `The send would be refused. ${refusal}`].filter(Boolean).join(" ");
  if (!whose || !unfilled?.length) return whose || undefined;
  // An email that goes once per author cannot name one abstract.
  const tokens = unfilled.map((t) => `{{${t}}}`).join(", ");
  return `${whose} This email goes once per author, so ${tokens} cannot be filled and the send would be refused. To send one email per abstract, put the text in a saved template.`;
}

function getDefaultEmailType(recipientType: RecipientType): string {
  switch (recipientType) {
    case "speakers": return "invitation";
    case "reviewers": return "custom";
    case "registrations": return "confirmation";
    case "abstracts": return "custom";
  }
}

function getRecipientLabel(recipientType: RecipientType): string {
  switch (recipientType) {
    case "speakers": return "speakers";
    case "reviewers": return "reviewers";
    case "registrations": return "registrations";
    case "abstracts": return "abstract submitters";
  }
}

const MIN_LEAD_MS = 5 * 60 * 1000;

function computeMinScheduledFor(): string {
  const d = new Date(Date.now() + MIN_LEAD_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isAtLeastMinLeadTime(when: Date): boolean {
  return when.getTime() >= Date.now() + MIN_LEAD_MS;
}


// emailType → template slug for the Preview. The SAME map the server sends
// with (bulkTemplateSlugFor in bulk-email-audience.ts, September 18, 2026):
// this component used to carry its own copy, and the two disagreed on
// `invitation` for reviewers, so Preview showed one template and Send
// delivered another.
function emailTypeToSlug(emailType: string, recipientType: RecipientType): string | null {
  // Saved custom template — the slug is encoded in the option value.
  if (emailType.startsWith(SAVED_TEMPLATE_PREFIX)) {
    return emailType.slice(SAVED_TEMPLATE_PREFIX.length);
  }
  return bulkTemplateSlugFor(emailType, recipientType);
}

export function BulkEmailDialog({
  open,
  onOpenChange,
  eventId,
  recipientType,
  recipientIds,
  recipientCount,
  selectionMode,
  statusFilter,
  paymentStatusFilter,
  ticketTypeFilter,
  ticketTypeFilters,
  fixedListOnly = false,
  badgeTypesFilter,
  tagsFilter,
  surveyRespondedFilter,
  badgeOptions,
  agreementSignedFilter,
  hasSessionFilter,
  sessionRoleFilter,
  defaultEmailType,
  recipientName,
  recipientCountFor,
}: BulkEmailDialogProps) {
  const sessionRoleDefs = useSessionRoleDefs();
  const [emailType, setEmailType] = useState<string>(
    defaultEmailType ?? getDefaultEmailType(recipientType)
  );
  // W2-F4 — local payment-status filter control. Seed from the prop so
  // pages that already pass a value (e.g. the registrations list payment
  // filter, or an "Email all unpaid" link) render the dropdown
  // pre-selected AND send with that filter applied. Registrations
  // recipient only. Re-seeded on every open below — useState only inits
  // on first mount, but this dialog is mounted once and toggled, so
  // without the re-seed a stale value from the previous open would drive
  // the send (the bug: page filtered to UNPAID, dialog still sent to all).
  const [localPaymentFilter, setLocalPaymentFilter] = useState<string>(paymentStatusFilter ?? "all");
  // Registrations-only in-dialog multi-select filters. Seeded from the host
  // page's current selection on open (same re-seed-on-open pattern as payment).
  const [localTicketTypeIds, setLocalTicketTypeIds] = useState<string[]>(
    ticketTypeFilters ?? (ticketTypeFilter && ticketTypeFilter !== "all" ? [ticketTypeFilter] : []),
  );
  const [localBadgeTypes, setLocalBadgeTypes] = useState<string[]>(badgeTypesFilter ?? []);
  const [localTags, setLocalTags] = useState<string[]>(tagsFilter ?? []);
  const [localExcludeFaculty, setLocalExcludeFaculty] = useState(false);
  const [localSurveyResponded, setLocalSurveyResponded] = useState<SurveyRespondedFilter | null>(
    surveyRespondedFilter ?? null,
  );
  // certificate only — the CertificateTemplate ids to issue (multi-select).
  const [certTemplateIds, setCertTemplateIds] = useState<string[]>([]);
  // Certificate sends only — where the cover email comes from. Picking a
  // source PRE-FILLS the editable Subject/Message fields (the fields stay
  // the source of truth for the send): "default" clears them (the send then
  // uses the event's certificate Email Template for the category, or the
  // bundle one for several), `tpl:{slug}` copies a saved email template
  // from Communications → Email Templates.
  const [coverSource, setCoverSource] = useState("default");
  // When scheduling a send that started from a row selection, the organizer
  // chooses whether the scheduled email goes to that fixed set of rows or to
  // everyone matching the current filters at send time. The latter is
  // re-evaluated when the email fires, so it INCLUDES registrations added
  // between now and the scheduled time ("one-shot, late-inclusive"). Defaults
  // to the late-inclusive option — that's the common intent for a future send.
  const [scheduledAudience, setScheduledAudience] = useState<"matching" | "selected">(fixedListOnly ? "selected" : "matching");
  // Collapsible "Filter recipients" section — collapsed by default so the
  // dialog opens compact; auto-opens when the host arrived with a filter
  // already applied (a tile, or the list page's filter bar).
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Abstracts picker (Sep 9, 2026): a status filter plus the ticked abstract
  // ids and the search box. "all" = the email type's own default scope.
  // Abstracts: the status chosen on the Communications card's Select abstracts
  // picker arrives as `statusFilter`; the dialog only resolves it against the
  // email type (Sep 9, 2026: the audience is picked BEFORE composing).
  const [localAbstractStatus, setLocalAbstractStatus] = useState("all");
  // RSVP link (Sep 10, 2026): the RSVP whose personal links render as
  // {{rsvpLink}}. "none" = no link. Declared BEFORE the open-transition block
  // below, which resets it, because a const setter cannot be called before
  // its declaration.
  const [rsvpCampaignId, setRsvpCampaignId] = useState<string>("none");
  // Reset emailType + payment filter on the closed → open transition only
  // (so users who change a control mid-dialog don't lose it on a
  // re-render). Uses React's documented "store info from previous render"
  // pattern instead of useEffect+setState (banned by
  // react-hooks/set-state-in-effect under React 19).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setEmailType(defaultEmailType ?? getDefaultEmailType(recipientType));
      setLocalPaymentFilter(paymentStatusFilter ?? "all");
      setLocalTicketTypeIds(ticketTypeFilters ?? (ticketTypeFilter && ticketTypeFilter !== "all" ? [ticketTypeFilter] : []));
      setLocalBadgeTypes(badgeTypesFilter ?? []);
      setLocalTags(tagsFilter ?? []);
      setLocalExcludeFaculty(false);
      setLocalSurveyResponded(surveyRespondedFilter ?? null);
      setCertTemplateIds([]);
      setCoverSource("default");
      setScheduledAudience(fixedListOnly ? "selected" : "matching");
      setLocalAbstractStatus(recipientType === "abstracts" && statusFilter ? statusFilter : "all");
      setRsvpCampaignId("none");
      setFiltersOpen(
        (paymentStatusFilter != null && paymentStatusFilter !== "all") ||
          (ticketTypeFilter != null && ticketTypeFilter !== "all") ||
          (ticketTypeFilters?.length ?? 0) > 0 ||
          (badgeTypesFilter?.length ?? 0) > 0 ||
          (tagsFilter?.length ?? 0) > 0 ||
          !!surveyRespondedFilter,
      );
    }
  }
  const [customSubject, setCustomSubject] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  // Picked files; uploaded to storage at submit, the body carries references
  // (Sep 8, 2026). Same picker + limits as the single-send dialog.
  const [attachmentFiles, setAttachmentFiles] = useState<File[]>([]);
  // BCC observers + "send a copy to me" (organizer request July 29, 2026 —
  // parity with the CRM email dialog). On a bulk send the sender receives one
  // BCC copy PER recipient email, so the box starts UNTICKED here (owner,
  // Nov 12, 2026: the tick is the sender's own choice). It started ticked until
  // then, and a certificate send to 439 people would have put 439 emails with
  // PDFs in the sender's mailbox. The single speaker email keeps it ticked: one
  // email, one copy.
  // Manual CC (Oct 2, 2026): on EVERY email of the send, visible to each
  // recipient, one copy per recipient per address; the field warns about both.
  const [ccInput, setCcInput] = useState("");
  const [bccInput, setBccInput] = useState("");
  const [bccSelf, setBccSelf] = useState(false);
  const [sendMode, setSendMode] = useState<"now" | "later">("now");
  const [scheduledFor, setScheduledFor] = useState<string>("");
  // survey-invitation only — TTL (days) for the minted survey link.
  const [surveyExpiryDays, setSurveyExpiryDays] = useState<string>("7");
  // registration-form only: the rate, sponsor and link lifetime (registration-form-send.tsx).
  const [registrationFormChoice, setRegistrationFormChoice] = useState<RegistrationFormChoice>(EMPTY_REGISTRATION_FORM_CHOICE);
  // survey-invitation only — which survey the links open (step 3 of several
  // surveys, Oct 6, 2026). "" = the CME survey, what every send did before.
  const [surveyChoice, setSurveyChoice] = useState<string>("");
  // Read for the survey-invitation picker and, on registration sends, for the
  // "Answered / Not answered" filter. Only for people who can read surveys.
  const canReadSurveys = useCan("surveys.read", eventId) === "allowed";
  const { data: eventSurveys = [] } = useEventSurveys(
    eventId,
    open && canReadSurveys && (emailType === "survey-invitation" || recipientType === "registrations"),
  );
  // Sendable = open with questions. The CME survey first.
  const sendableSurveys = eventSurveys
    .filter((sv) => sv.isActive && Array.isArray(sv.config) && sv.config.length > 0)
    .sort((a, b) => Number(b.gatesCertificates) - Number(a.gatesCertificates));
  const chosenSurveyId =
    // Defaults only to the CME survey; never quietly to an extra one (review
    // of step 3): with the CME survey closed, the organiser picks explicitly.
    surveyChoice || sendableSurveys.find((sv) => sv.gatesCertificates)?.id || "";

  const bulkEmail = useBulkEmail(eventId);
  const scheduleEmail = useScheduleBulkEmail(eventId);
  const previewMutation = usePreviewEmailBySlug(eventId);
  // The reviewer invitation: offered to whoever may send it (the send route's
  // own key), and sent through its own sender. The reviewers list is read only
  // to NAME anyone a send did not reach; it is the Reviewers page's cached query.
  const canInviteReviewers = useCan("reviewers.pool.manage", eventId) === "allowed";
  const offersReviewerInvitation = recipientType === "reviewers" && canInviteReviewers;
  const sendInvitations = useSendReviewerInvitations(eventId);
  const reviewersQuery = useReviewers(eventId, { enabled: open && offersReviewerInvitation });
  // RSVPs for the {{rsvpLink}} picker. Only registrations and speakers can
  // hold an invite (the server refuses the filter for other audiences), and
  // only OPEN RSVPs are offered: the server refuses a closed one too.
  const rsvpEligible = recipientType === "registrations" || recipientType === "speakers";
  const rsvpCampaignsQuery = useRsvpCampaigns(eventId, open && rsvpEligible);
  const rsvpCampaigns = (rsvpCampaignsQuery.data?.campaigns ?? []).filter((c) => c.isActive);
  const selectedRsvp = rsvpCampaigns.find((c) => c.id === rsvpCampaignId) ?? null;
  // Registrations-only filter option sources. Always CALLED (hooks must be
  // unconditional) but only FETCHED while the dialog is open, matching the
  // certificate-templates query below.
  //
  // This dialog is rendered unconditionally by its host pages — `open` only
  // controls whether Radix portals the content, so the component mounts and
  // its hooks run on every page load regardless. On the abstracts page that
  // meant a SUBMITTER, who can never bulk-email anything, fired three requests
  // per page load that the server refused, and each refusal wrote a warn line:
  // 51 of them from one account in six hours (Aug 10, 2026). Gating on `open`
  // also stops the wasted fetches for staff who never open the dialog.
  //
  // Deliberately `open` alone, not a role check: the client should avoid
  // asking for what it cannot have, but the SERVER guard is what protects the
  // data. Removing this line makes the logs noisy again, never insecure.
  const { data: ticketTypeData } = useTickets(eventId, open);
  const ticketTypeOptions = ((ticketTypeData ?? []) as Array<{ id: string; name: string }>).map(
    (t) => ({ id: t.id, name: t.name }),
  );
  const eventTagsQuery = useEventTags(eventId, open);
  const tagSuggestions = (eventTagsQuery.data?.tags ?? []).map((t) => t.tag);
  // Certificate templates for the "Certificates" email type's multi-select.
  // Only fetched while the dialog is open for an eligible recipient type.
  const certTemplatesQuery = useCertificateTemplates(
    eventId,
    open && (recipientType === "registrations" || recipientType === "speakers"),
  );
  const certTemplateOptions = certTemplatesQuery.data?.templates ?? [];
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState<{ subject: string; htmlContent: string; shownFor?: string; unfilled?: string[]; refusal?: string } | null>(null);

  // Computed once on mount; server-side validation re-checks at submit time.
  const [minScheduledFor] = useState(() => computeMinScheduledFor());

  // Active custom templates (organizer-created, not system defaults) become
  // selectable send options — this is the bridge that makes them appear in the
  // dropdown for every recipient type and on the Communications page. Inactive
  // and system templates are excluded (the latter are already covered by the
  // built-in options above).
  const templatesQuery = useEmailTemplates(eventId, open);
  const templatesData = templatesQuery.data;
  // Copying a certificate template's wording needs the event's Email Templates
  // to fill a half it did not save; until they load, those options wait
  // (review M2) rather than copying the built-in text into the send.
  const allTemplateRows = (templatesData?.templates ?? []) as Array<{
    slug: string;
    name: string;
    isActive: boolean;
    subject: string;
    htmlContent: string;
  }>;
  // The organiser's own active templates: the same list the Issue tab's cover
  // step offers (cover-sources.ts).
  const customTemplates = savedCoverTemplates(allTemplateRows);

  // Two groups in the picker: the built-in emails for this audience, then the
  // organiser's own saved templates.
  const standardEmailTypes: EmailTypeOption[] = [
    ...(offersReviewerInvitation ? [REVIEWER_INVITATION_OPTION] : []),
    ...getEmailTypes(recipientType),
  ];
  const savedTemplateTypes: EmailTypeOption[] = customTemplates.map((t) => ({
    value: `${SAVED_TEMPLATE_PREFIX}${t.slug}`,
    label: t.name,
    description: "Your saved template",
  }));
  const emailTypeGroups: EmailTypePickerGroup[] = [
    { heading: "Standard emails", options: standardEmailTypes },
    { heading: "Your saved templates", options: savedTemplateTypes },
  ];

  const isSavedTemplate = emailType.startsWith(SAVED_TEMPLATE_PREFIX);
  const savedTemplateSlug = isSavedTemplate
    ? emailType.slice(SAVED_TEMPLATE_PREFIX.length)
    : undefined;
  const savedTemplateName = customTemplates.find(
    (t) => t.slug === savedTemplateSlug
  )?.name;
  // For the note under the picker only; the server decides the same way from
  // the template it loads (abstractSendIsPerAbstract).
  const savedTemplatePerAbstract =
    recipientType === "abstracts" &&
    isSavedTemplate &&
    namesAbstractOwnToken(customTemplates.filter((t) => t.slug === savedTemplateSlug).flatMap((t) => [t.subject, t.htmlContent]));
  const isCustom = emailType === "custom";
  const isReminder = emailType === "abstract-reminder";
  const isCertificate = emailType === "certificate";
  const isReviewerInvitation = emailType === REVIEWER_INVITATION_TYPE;
  // The invitation is sent now or not at all: a "later" left on from another
  // email type must not change who it says it goes to.
  const scheduling = sendMode === "later" && !isReviewerInvitation;
  // `submitting` covers the whole press, the attachment upload included: the
  // mutations only turn pending once the files are up, and a second click in
  // that gap sent everything twice (review of dacfaafd). The ref is the guard
  // (state is a render late), the state disables the buttons.
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const sending = submitting || bulkEmail.isPending || scheduleEmail.isPending || sendInvitations.isPending;
  const label = getRecipientLabel(recipientType);

  // Live recipient count. In "all" mode, ask the page to count against the
  // dialog's current effective filters (so tiles + the in-dialog payment
  // override show the true number); fall back to the static prop when no
  // counter is provided. "selected" mode always shows the selected count.
  const isRegistrations = recipientType === "registrations";
  const isAbstracts = recipientType === "abstracts";
  // A status the current type cannot send resolves to "all" (the type's own
  // scope) rather than reaching the server as an INVALID_FILTER; the summary
  // below says so when it happened, since the organiser chose it on the card.
  const abstractStatus = isAbstracts ? resolveAbstractStatusFilter(emailType, localAbstractStatus) : "all";
  const abstractStatusDropped = isAbstracts && localAbstractStatus !== "all" && abstractStatus === "all";
  const effectiveSelectionMode: "selected" | "all" = selectionMode;
  const effectiveRecipientIds = recipientIds;
  // How many audience filters are currently set — shown in the collapsed
  // "Filter recipients" summary so active filters are visible without expanding.
  const activeFilterCount =
    (localPaymentFilter !== "all" ? 1 : 0) +
    (localTicketTypeIds.length > 0 ? 1 : 0) +
    (localBadgeTypes.length > 0 ? 1 : 0) +
    (localTags.length > 0 ? 1 : 0) +
    (localExcludeFaculty ? 1 : 0) +
    (localSurveyResponded ? 1 : 0);
  const effectiveFilters: BulkEmailEffectiveFilters = {
    status: statusFilter,
    // "Those who owe us" rides in the payment picker but is not a payment
    // status: it becomes owesMoney, and the status filter is left empty.
    paymentStatus:
      isRegistrations && localPaymentFilter !== "all" && localPaymentFilter !== OWES_MONEY_FILTER ? localPaymentFilter : undefined,
    owesMoney: isRegistrations && localPaymentFilter === OWES_MONEY_FILTER ? true : undefined,
    ticketTypeIds: isRegistrations && localTicketTypeIds.length ? localTicketTypeIds : undefined,
    badgeTypes: isRegistrations && localBadgeTypes.length ? localBadgeTypes : undefined,
    tags: isRegistrations && localTags.length ? localTags : undefined,
    excludeFaculty: isRegistrations && localExcludeFaculty ? true : undefined,
    surveyResponded: isRegistrations && localSurveyResponded ? localSurveyResponded : undefined,
    agreementSigned: agreementSignedFilter,
    hasSession: hasSessionFilter,
    sessionRole: sessionRoleFilter,
    emailType,
  };
  // Whether the *effective* send resolves to a filter-based ("matching")
  // audience rather than a fixed list of selected rows. Always true in "all"
  // mode; for a row selection it's true only when scheduling for later with the
  // late-inclusive "matching" choice. Immediate selected sends stay a fixed list.
  const resolvesToMatching =
    effectiveSelectionMode === "all" || (scheduling && scheduledAudience === "matching");
  // Abstracts are counted on the SERVER by the resolver's own where (review
  // HIGH 1): the list this dialog holds never contains a draft, and a reminder
  // mails exactly draft authors, so a client-side count read 0 while the server
  // mailed everyone with a draft. The client count is only the placeholder.
  // The abstracts audience as the server is asked about it: the count and the
  // preview name the same send. A saved template goes as "template" + its slug,
  // as the send itself does, so its own text can decide per abstract or per author.
  const abstractAudience = {
    emailType: isSavedTemplate ? "template" : emailType,
    status: abstractStatus,
    recipientIds: isAbstracts && selectionMode === "selected" && !resolvesToMatching ? recipientIds : undefined,
  };
  const serverCountQuery = useBulkEmailAudienceCount(
    eventId,
    { recipientType: "abstracts", ...abstractAudience, templateSlug: savedTemplateSlug },
    open && isAbstracts,
  );
  const abstractServerCount = isAbstracts ? (serverCountQuery.data?.count ?? null) : null;
  const computeDisplayCount = () => {
    if (isAbstracts) return abstractServerCount ?? recipientCount;
    if (resolvesToMatching) return recipientCountFor ? recipientCountFor(effectiveFilters) : recipientCount;
    if (isRegistrations && recipientCountFor) {
      return recipientCountFor({ ...effectiveFilters, onlyIds: effectiveRecipientIds });
    }
    return recipientCount;
  };
  const displayCount = computeDisplayCount();
  const nobodyToSendNow = showsNobodyToSendNow({ displayCount, scheduling });

  // Certificate cover-email source picker — copies the chosen source into
  // the editable Subject/Message fields. A later manual edit simply diverges
  // from the picked source; the FIELDS are what the send uses.
  const applyCoverSource = (value: string) => {
    setCoverSource(value);
    if (value === "default") {
      setCustomSubject("");
      setCustomMessage("");
      return;
    }
    if (value.startsWith("tpl:")) {
      const t = customTemplates.find((x) => x.slug === value.slice(4));
      if (!t) return;
      // The same copy the Issue tab's cover-email step makes (cover-sources.ts).
      const cover = coverFromSavedTemplate(t);
      setCustomSubject(cover.subject);
      setCustomMessage(cover.body);
    }
  };

  // One chosen reviewer: the invitation previews as THEIR copy.
  const onlyReviewerId =
    recipientType === "reviewers" && effectiveSelectionMode === "selected" && effectiveRecipientIds.length === 1
      ? effectiveRecipientIds[0]
      : undefined;

  const audienceLine = () => {
    if (resolvesToMatching) return `Send to all ${displayCount} ${label}`;
    if (recipientName && displayCount === 1) return `Send to ${recipientName}`;
    return `Send to ${displayCount} selected ${displayCount === 1 ? label.slice(0, -1) : label}`;
  };

  const handlePreview = async () => {
    // Certificate sends preview the cert COVER email (each template's own
    // wording, else the event's certificate Email Template, with sample
    // tokens + real event branding).
    // The certificate PDFs themselves preview per template via the links
    // in the template picker above.
    if (isCertificate) {
      if (certTemplateIds.length === 0) {
        toast.error("Select at least one certificate template to preview the email");
        return;
      }
      const previewWindow = openEmailPreviewWindow();
      try {
        const result = await previewMutation.mutateAsync({
          slug: "certificate",
          certificateTemplateIds: certTemplateIds,
          customSubject: customSubject.trim() || undefined,
          customMessage: customMessage.trim() || undefined,
        });
        if (!previewWindow?.show({ ...result, note: previewNote(result.shownFor, displayCount, result.unfilled, result.refusal) })) {
          setPreviewData(result);
          setPreviewOpen(true);
        }
      } catch (err) {
        previewWindow?.fail(err instanceof Error ? err.message : "Failed to generate the preview.");
        toast.error(err instanceof Error ? err.message : "Failed to generate preview");
      }
      return;
    }
    if (isReviewerInvitation) {
      // One chosen reviewer: their own copy (their name, and whether they are
      // sent the set-password link). Several: a new reviewer's copy.
      const previewWindow = openEmailPreviewWindow();
      try {
        const result = await previewMutation.mutateAsync({ slug: REVIEWER_INVITATION_TYPE, reviewerId: onlyReviewerId });
        if (!previewWindow?.show({ ...result, note: previewNote(result.shownFor, displayCount, result.unfilled, result.refusal) })) {
          setPreviewData(result);
          setPreviewOpen(true);
        }
      } catch (err) {
        previewWindow?.fail(err instanceof Error ? err.message : "Failed to generate the preview.");
        toast.error(err instanceof Error ? err.message : "Failed to generate preview");
      }
      return;
    }
    const slug = emailTypeToSlug(emailType, recipientType);
    if (!slug) {
      // Surface rather than silently no-op, so an unmapped email type is
      // visible instead of a dead Preview button.
      toast.error("Preview isn't available for this email type.");
      return;
    }
    // The preview opens in its own window, opened here before the request
    // (a browser allows it only while answering the click); null when blocked,
    // and the dialog shows instead (email-preview-window.ts).
    const previewWindow = openEmailPreviewWindow();
    try {
      const result = await previewMutation.mutateAsync({
        slug,
        customSubject: isCustom ? customSubject.trim() || undefined : undefined,
        customMessage: isCustom ? customMessage.trim() || undefined : undefined,
        // Who it goes to, so the preview names any token this send would refuse.
        audience: recipientType,
        // Abstracts: the first email this send would produce, with that
        // abstract's own number, title and decision, never a sample's.
        ...(isAbstracts && {
          abstractAudience: {
            emailType: abstractAudience.emailType,
            ...(abstractAudience.status !== "all" && { status: abstractAudience.status }),
            ...(abstractAudience.recipientIds?.length && { recipientIds: abstractAudience.recipientIds }),
          },
        }),
      });
      if (!previewWindow?.show({ ...result, note: previewNote(result.shownFor, displayCount, result.unfilled, result.refusal) })) {
        setPreviewData(result);
        setPreviewOpen(true);
      }
    } catch (err) {
      previewWindow?.fail(err instanceof Error ? err.message : "Failed to generate the preview.");
      toast.error(err instanceof Error ? err.message : "Failed to generate preview");
    }
  };

  /** The typed CC and BCC, checked: null, after saying why, when one cannot be sent to. */
  const readObservers = (): { cc: string[]; bcc: string[] } | null => {
    const bcc = bccInput.split(/[,;\s]+/).map((t) => t.trim()).filter(Boolean);
    const invalidBcc = bcc.filter((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (invalidBcc.length) {
      toast.error(`Invalid BCC address: ${invalidBcc.join(", ")}`);
      return null;
    }
    const parsedCc = parseEmailList(ccInput);
    if (parsedCc.invalid.length) {
      toast.error(`Invalid CC address: ${parsedCc.invalid.join(", ")}`);
      return null;
    }
    if (parsedCc.valid.length > MAX_MANUAL_CC) {
      toast.error(`At most ${MAX_MANUAL_CC} CC addresses per email`);
      return null;
    }
    return { cc: parsedCc.valid, bcc };
  };

  // The reviewer invitation goes through its own sender, never the bulk
  // pipeline. One toast reports the whole send and names anyone not reached.
  const sendReviewerInvitations = async () => {
    const observers = readObservers();
    if (!observers) return;
    const named = effectiveSelectionMode === "selected" ? effectiveRecipientIds : undefined;
    const pool = ((reviewersQuery.data?.reviewers ?? []) as Array<{ userId: string; title?: string | null; firstName: string; lastName: string }>)
      .map((r) => ({ userId: r.userId, name: formatPersonName(r.title, r.firstName, r.lastName) }));
    const sentTo = named ? pool.filter((r) => named.includes(r.userId)) : pool;
    try {
      const res = await sendInvitations.mutateAsync({
        ...(named ? { reviewerIds: named } : {}),
        ...(observers.cc.length > 0 ? { cc: observers.cc } : {}),
        ...(observers.bcc.length > 0 ? { bcc: observers.bcc } : {}),
        ...(bccSelf ? { bccSelf: true } : {}),
        ...(attachmentFiles.length > 0 ? { attachments: await uploadEmailAttachments(eventId, attachmentFiles) } : {}),
      });
      reportSendInvitations(res, sentTo);
      // Nothing went (a token left in the template refuses every one): the
      // dialog stays, with the CC and files still in it, to send again.
      if (res.emailed === 0 && res.failed > 0) return;
      onOpenChange(false);
      resetForm();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send the invitations");
    }
  };

  const handleSend = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await submit();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const submit = async () => {
    if (effectiveSelectionMode === "selected" && !resolvesToMatching && effectiveRecipientIds.length === 0) {
      toast.error("No recipients to send to");
      return;
    }
    if (isReviewerInvitation) {
      await sendReviewerInvitations();
      return;
    }
    if (isCustom && (!customSubject.trim() || !customMessage.trim())) {
      toast.error("Please provide both subject and message for custom emails");
      return;
    }

    if (isCertificate && certTemplateIds.length === 0) {
      toast.error("Select at least one certificate template to send");
      return;
    }

    if (sendMode === "later") {
      if (!scheduledFor) {
        toast.error("Please pick a date and time to schedule the email");
        return;
      }
      const when = new Date(scheduledFor);
      if (!isAtLeastMinLeadTime(when)) {
        toast.error("Scheduled time must be at least 5 minutes in the future");
        return;
      }
    }

    // Send a fixed recipient list only when there's a selection AND the
    // effective audience is NOT "matching" (i.e. immediate selected send, or a
    // scheduled send where the organizer kept the fixed-list choice). A
    // "matching" resolution drops the ids so the backend re-evaluates the
    // filters at send time — picking up registrations added later.
    const useFixedList = effectiveSelectionMode === "selected" && !resolvesToMatching;

    // Survey Invitation: the expiry is typed, so check it before anything is
    // queued. The server re-validates the same bounds (survey/expiry.ts).
    const parsedSurveyExpiry =
      emailType === "survey-invitation" ? parseSurveyExpiryInput(surveyExpiryDays) : null;
    if (emailType === "survey-invitation" && parsedSurveyExpiry === null) {
      toast.error(
        `Enter how many days the survey link stays valid: a whole number from ${MIN_SURVEY_EXPIRY_DAYS} to ${MAX_SURVEY_EXPIRY_DAYS}.`,
      );
      return;
    }
    // Registration form: the rate and the link lifetime are required.
    const registrationForm = emailType === "registration-form" ? registrationFormPayload(registrationFormChoice) : null;
    if (registrationForm && !registrationForm.ok) {
      toast.error(registrationForm.error);
      return;
    }
    const observers = readObservers();
    if (!observers) return;

    const payloadSubject = () => {
      if (isCustom) return customSubject.trim();
      if (isCertificate || isReminder) return customSubject.trim() || undefined;
      return undefined;
    };
    const payloadMessage = () => {
      if (isCustom) return customMessage.trim();
      if (emailType === "invitation" || isCertificate || isReminder) return customMessage.trim() || undefined;
      return undefined;
    };
    const statusFilterFields = () => {
      if (isAbstracts) return abstractStatus !== "all" ? { status: abstractStatus } : {};
      return statusFilter && statusFilter !== "all" ? { status: statusFilter } : {};
    };

    const payload = {
      recipientType,
      recipientIds: useFixedList ? effectiveRecipientIds : undefined,
      // A saved custom template sends as emailType "template" with the slug
      // carried in filters.templateSlug (so it survives schedule → worker).
      emailType: isSavedTemplate ? "template" : emailType,
      // Certificate sends accept an OPTIONAL subject/message override —
      // blank uses the event's certificate Email Template.
      customSubject: payloadSubject(),
      customMessage: payloadMessage(),
      attachments: attachmentFiles.length > 0 ? await uploadEmailAttachments(eventId, attachmentFiles) : undefined,
      filters: {
        // Abstracts: the in-dialog status picker (already resolved against the
        // type, so the server's INVALID_FILTER guard is a backstop, not a path).
        ...statusFilterFields(),
        // W2-F4 — local Select drives the value; falls back to the prop
        // when the consumer pre-seeds it. Only meaningful for the
        // registrations recipient type.
        ...(recipientType === "registrations" && localPaymentFilter && localPaymentFilter !== "all" && localPaymentFilter !== OWES_MONEY_FILTER
          ? { paymentStatus: localPaymentFilter }
          : {}),
        ...(recipientType === "registrations" && localPaymentFilter === OWES_MONEY_FILTER ? { owesMoney: true } : {}),
        // Registrations recipient only — ticket type / badge / tags, all
        // multi-select, driven by the in-dialog controls (seeded from the page).
        ...(recipientType === "registrations" && localTicketTypeIds.length > 0
          ? { ticketTypeIds: localTicketTypeIds }
          : {}),
        ...(recipientType === "registrations" && localBadgeTypes.length > 0
          ? { badgeTypes: localBadgeTypes }
          : {}),
        ...(recipientType === "registrations" && localTags.length > 0
          ? { tagsInclude: localTags }
          : {}),
        ...(recipientType === "registrations" && localExcludeFaculty
          ? { excludeFaculty: true }
          : {}),
        ...(recipientType === "registrations" && localSurveyResponded
          ? { surveyResponded: localSurveyResponded }
          : {}),
        // Tier-1 speaker filters (speakers recipient only).
        ...(recipientType === "speakers" && agreementSignedFilter && agreementSignedFilter !== "all"
          ? { agreementSigned: agreementSignedFilter }
          : {}),
        ...(recipientType === "speakers" && hasSessionFilter && hasSessionFilter !== "all"
          ? { hasSession: hasSessionFilter }
          : {}),
        ...(recipientType === "speakers" && sessionRoleFilter && sessionRoleFilter !== "all"
          ? { sessionRole: sessionRoleFilter }
          : {}),
        // survey-invitation only — TTL (days) for the minted survey link.
        ...(emailType === "survey-invitation" && parsedSurveyExpiry !== null
          ? { surveyExpiryDays: parsedSurveyExpiry }
          : {}),
        // registration-form only: the rate, sponsor and lifetime the links carry.
        ...(registrationForm && registrationForm.ok
          ? {
              registrationFormRate: registrationForm.rate,
              registrationFormExpiryDays: registrationForm.expiryDays,
              ...(registrationForm.sponsorId ? { registrationFormSponsorId: registrationForm.sponsorId } : {}),
            }
          : {}),
        // survey-invitation only — the survey the links open.
        ...(emailType === "survey-invitation" && chosenSurveyId ? { surveyId: chosenSurveyId } : {}),
        // Saved custom template — slug rides in filters so scheduled sends
        // reconstruct it from the persisted ScheduledEmail.filters JSON.
        ...(isSavedTemplate && savedTemplateSlug ? { templateSlug: savedTemplateSlug } : {}),
        // Certificate sends — the selected template ids ride in filters for
        // the same schedule-compat reason as templateSlug.
        ...(isCertificate && certTemplateIds.length > 0
          ? { certificateTemplateIds: certTemplateIds }
          : {}),
        // BCC observers ride in filters so scheduled sends reconstruct them
        // from the persisted ScheduledEmail.filters JSON; bccSelf resolves to
        // the triggering organizer at SEND time.
        ...(observers.bcc.length > 0 ? { bcc: observers.bcc } : {}),
        ...(observers.cc.length > 0 ? { cc: observers.cc } : {}),
        ...(bccSelf ? { bccSelf: true } : {}),
        // RSVP link: the campaign id rides in filters so a scheduled send
        // reconstructs it from the persisted ScheduledEmail.filters JSON.
        ...(rsvpEligible && selectedRsvp ? { rsvpCampaignId: selectedRsvp.id } : {}),
      },
    };

    try {
      if (sendMode === "later") {
        const when = new Date(scheduledFor);
        await scheduleEmail.mutateAsync({
          ...payload,
          scheduledFor: when.toISOString(),
        });
        toast.success(`Scheduled for ${when.toLocaleString()}`);
        onOpenChange(false);
        resetForm();
      } else {
        const result = await bulkEmail.mutateAsync({
          ...payload,
          emailType: payload.emailType as "invitation" | "agreement" | "confirmation" | "reminder" | "custom" | "template" | "survey-invitation" | "certificate",
        });
        if (result.success) {
          toast.success(result.message);
          onOpenChange(false);
          resetForm();
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send emails");
    }
  };

  const resetForm = () => {
    setEmailType(getDefaultEmailType(recipientType));
    setCustomSubject("");
    setCustomMessage("");
    setAttachmentFiles([]);
    setSendMode("now");
    setScheduledFor("");
    setScheduledAudience(fixedListOnly ? "selected" : "matching");
    setCertTemplateIds([]);
    setLocalAbstractStatus("all");
    setCcInput("");
    setBccInput("");
    setBccSelf(false);
  };

  const handleOpenChange = (newOpen: boolean) => {
    // Not while a send is running: its completion closes and resets the
    // dialog, which by then could be a different one opened in its place.
    if (!newOpen && sending) return;
    if (!newOpen) resetForm();
    onOpenChange(newOpen);
  };

  const messageLabel = () => {
    if (isCustom) return "Message";
    if (isCertificate || isReminder) return "Message (optional)";
    return "Personal Message (optional)";
  };

  const messagePlaceholder = () => {
    if (isCustom) return "Write your email message...";
    if (isCertificate) {
      return "Leave blank to use the certificate cover email (tokens like {{recipientName}} and {{certificateList}} work here)…";
    }
    return "Add a personal note to the invitation...";
  };

  const sendButtonContent = () => {
    if (sending) {
      return (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          {scheduling ? "Scheduling..." : "Sending..."}
        </>
      );
    }
    if (isReviewerInvitation) {
      return (
        <>
          <Send className="mr-2 h-4 w-4" />
          {displayCount === 1 ? "Send invitation" : `Send ${displayCount} invitations`}
        </>
      );
    }
    if (scheduling) {
      return (
        <>
          <Calendar className="mr-2 h-4 w-4" />
          Schedule Email
        </>
      );
    }
    return (
      <>
        <Send className="mr-2 h-4 w-4" />
        Send Emails
      </>
    );
  };

  return (
    <>
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5" />
            {recipientName ? "Send Email" : "Send Bulk Email"}
          </DialogTitle>
          <DialogDescription>{audienceLine()}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Email Type Selection */}
          <div className="space-y-2">
            <Label htmlFor="bulk-email-type">Email Type</Label>
            <EmailTypePicker id="bulk-email-type" value={emailType} onChange={setEmailType} groups={emailTypeGroups} disabled={sending} />
          </div>

          {/* The reviewer invitation: what it sends, since none of the fields
              below apply to it. */}
          {isReviewerInvitation && (
            <div className="space-y-1.5 rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">
              <p>
                Sends this event&apos;s <strong className="font-medium text-foreground">Reviewer Invitation</strong> template.
                A reviewer with no password yet gets a new link to set one, and any earlier link stops working; a
                reviewer who can already sign in gets the Reviewer Portal button.
              </p>
              <p>
                {displayCount === 1 ? "They are" : "Everyone chosen is"} emailed even if you have sent it before.{" "}
                {onlyReviewerId
                  ? "Preview shows the email exactly as they will get it."
                  : "Preview shows a new reviewer's copy."}{" "}
                To change the wording, edit the template under Communications, Email Templates.
              </p>
            </div>
          )}

          {/* Certificate template multi-select. Who is ASSIGNED each template
              decides who receives it; a template nobody is assigned can reach
              nobody and is disabled with a pointer to assign people first. */}
          {isCertificate && (
            <div className="space-y-2">
              <Label>Certificate templates</Label>
              {certTemplateOptions.length === 0 ? (
                <p className="rounded-md border p-3 text-sm text-muted-foreground">
                  {certTemplatesQuery.isLoading
                    ? "Loading templates…"
                    : "No certificate templates yet — create one under Certificates → Templates."}
                </p>
              ) : (
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-md border p-2.5">
                  {certTemplateOptions.map((t) => {
                    const assignedCount = assignedCountOf(t);
                    const nobodyAssigned = assignedCount === 0;
                    return (
                      <div key={t.id} className="flex items-start gap-2 text-sm">
                        <label
                          className={`flex flex-1 items-start gap-2 ${nobodyAssigned ? "opacity-50" : "cursor-pointer"}`}
                        >
                          <Checkbox
                            className="mt-0.5"
                            disabled={nobodyAssigned || (!certTemplateIds.includes(t.id) && certTemplateIds.length >= 5)}
                            checked={certTemplateIds.includes(t.id)}
                            onCheckedChange={(c) => {
                              setCertTemplateIds((prev) =>
                                c === true ? [...prev, t.id] : prev.filter((id) => id !== t.id),
                              );
                            }}
                          />
                          <span>
                            <span className="font-medium">{t.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {t.category === "ATTENDANCE" ? "Attendance" : "Appreciation"}
                              {nobodyAssigned
                                ? " · nobody assigned yet: assign it to people first"
                                : ` · ${assignedCount} assigned`}
                            </span>
                          </span>
                        </label>
                        {/* Sample-PDF preview (Dr. Sample Attendee, PREVIEW-DRAFT
                            serial) via the existing certificates preview route.
                            Sits OUTSIDE the label so clicking it never toggles
                            the checkbox; available for a template nobody is
                            assigned too: checking the design is independent of
                            who receives it. */}
                        <a
                          href={`/api/events/${eventId}/certificates/preview?templateId=${t.id}#view=Fit`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 flex shrink-0 items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                          title={`Preview the "${t.name}" certificate PDF with sample data`}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Preview
                        </a>
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Each recipient receives <strong>only</strong> the certificates they are
                assigned, all in one email, with one PDF per certificate. Recipients assigned
                none of the selected certificates are skipped (no email). Already-issued
                certificates are re-attached (same serial), never duplicated. Any
                registration status qualifies (check-in not required); cancelled
                registrations are always excluded.
              </p>
            </div>
          )}

          {/* Certificate cover-email source — pre-fills the Subject/Message
              fields from a saved email template, instead of typing from
              scratch. */}
          {isCertificate && (
            <div className="space-y-2">
              <Label>Cover email</Label>
              <Select value={coverSource} onValueChange={applyCoverSource}>
                <SelectTrigger className="data-[size=default]:h-auto min-h-12 py-1">
                  <SelectValue placeholder="Certificate email template" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">
                    <div>
                      <div className="font-medium">Certificate email template</div>
                      <div className="text-xs text-muted-foreground">
                        {describeCertificateCoverSources(
                          certTemplateOptions.filter((t) => certTemplateIds.includes(t.id)),
                        )}{" "}
                        — leave subject and message blank
                      </div>
                    </div>
                  </SelectItem>
                  {customTemplates.map((t) => (
                    <SelectItem key={`tpl:${t.slug}`} value={`tpl:${t.slug}`}>
                      <div>
                        <div className="font-medium">{t.name}</div>
                        <div className="text-xs text-muted-foreground">
                          Saved email template (Communications → Email Templates)
                        </div>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Picking a source pre-fills the subject and message below — edit freely
                before sending. Tokens like {"{{recipientName}}"}, {"{{firstName}}"},{" "}
                {"{{certificateList}}"} and {"{{certificateSerial}}"} resolve per
                recipient; unknown tokens render blank.
              </p>
              {templatesQuery.isError && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  The event&apos;s Email Templates could not be loaded, so a certificate
                  template&apos;s wording can&apos;t be copied here. Leaving the subject and
                  message blank still sends the right wording.
                </p>
              )}
            </div>
          )}

          {/* Custom Subject (custom emails require it; certificate sends may override) */}
          {(isCustom || isCertificate || isReminder) && (
            <div className="space-y-2">
              <Label htmlFor="bulk-subject">{isCertificate || isReminder ? "Subject (optional)" : "Subject"}</Label>
              <Input
                id="bulk-subject"
                placeholder={
                  isCertificate
                    ? "Leave blank to use the certificate cover email…"
                    : "Email subject..."
                }
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                maxLength={500}
              />
            </div>
          )}

          {/* Disclosure (review M2): a speaker invitation whose template
              carries the agreement block also includes a personal Review &
              Agree link and attaches the personalized agreement when the
              event has agreement content configured. */}
          {emailType === "invitation" && recipientType === "speakers" && (
            <p className="text-xs text-muted-foreground rounded border bg-muted/40 px-3 py-2">
              If the invitation template includes the agreement block, each unsigned speaker
              gets a personal <strong>Review &amp; Agree</strong>{" "}link (previously sent links stay
              valid) and the personalized agreement is attached when the event has agreement
              content configured. Speakers who already signed see an &ldquo;already
              accepted&rdquo; note instead.
            </p>
          )}

          {/* Message field (custom emails require it, invitation allows optional personal message, certificate sends may override the cover email) */}
          {(isCustom || emailType === "invitation" || isCertificate || isReminder) && (
            <div className="space-y-2">
              <Label htmlFor="bulk-message">
                {messageLabel()}
              </Label>
              <Textarea
                id="bulk-message"
                placeholder={messagePlaceholder()}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                rows={6}
                maxLength={10000}
              />
              <div className="flex items-start justify-between gap-2">
                {!isCertificate && (
                  <p className="text-xs text-muted-foreground">
                    Tokens work here: <code className="bg-muted px-1 rounded">{"{{organizerSignature}}"}</code>{" "}
                    inserts your profile email signature; <code className="bg-muted px-1 rounded">{"{{firstName}}"}</code>{" "}
                    personalizes per recipient.
                    {selectedRsvp && (
                      <>
                        {" "}
                        <code className="bg-muted px-1 rounded">{"{{rsvpButton}}"}</code> inserts their personal RSVP
                        link as a button, <code className="bg-muted px-1 rounded">{"{{rsvpLink}}"}</code> as a bare link.
                      </>
                    )}
                  </p>
                )}
                <p className="text-xs text-muted-foreground text-right shrink-0 ml-auto">
                  {customMessage.length}/10000
                </p>
              </div>
            </div>
          )}

          {/* RSVP link (Sep 10, 2026): each recipient's personal link as
              {{rsvpLink}}. Only people on that RSVP's guest list are sent to;
              the rest are skipped and counted, never auto-invited. */}
          {rsvpEligible && rsvpCampaigns.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="bulk-email-rsvp">RSVP link</Label>
              <Select value={rsvpCampaignId} onValueChange={setRsvpCampaignId}>
                <SelectTrigger id="bulk-email-rsvp" aria-label="RSVP link">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No RSVP link</SelectItem>
                  {rsvpCampaigns.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} ({c.inviteCount} invited)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedRsvp ? (
                <p className="text-xs text-muted-foreground">
                  <code className="bg-muted px-1 rounded">{"{{rsvpButton}}"}</code> (a button) or{" "}
                  <code className="bg-muted px-1 rounded">{"{{rsvpLink}}"}</code> (a bare link){" "}
                  becomes each recipient&apos;s personal link for &ldquo;{selectedRsvp.name}&rdquo;. Only the {selectedRsvp.inviteCount} people on
                  its guest list are emailed; anyone else in this audience is skipped and counted. Add people on the
                  RSVP console first.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Pick an RSVP to use <code className="bg-muted px-1 rounded">{"{{rsvpButton}}"}</code> or{" "}
                  <code className="bg-muted px-1 rounded">{"{{rsvpLink}}"}</code> in this email.
                </p>
              )}
              {selectedRsvp && isCustom && !templateUsesRsvpToken(customMessage, customSubject) && (
                <p className="text-xs text-amber-700">
                  The message contains neither <code className="bg-muted px-1 rounded">{"{{rsvpButton}}"}</code>{" "}
                  nor <code className="bg-muted px-1 rounded">{"{{rsvpLink}}"}</code> yet, so no link will appear in it.
                </p>
              )}
            </div>
          )}

          {/* Info box for template emails */}
          {!isCustom && !isCertificate && !isReviewerInvitation && emailType !== "invitation" && (
            <div className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">
              {emailType === "agreement" && (
                <p>This will send the speaker agreement template with event details and terms.</p>
              )}
              {emailType === "confirmation" && (
                <p>This will send registration confirmation emails with event details and ticket information.</p>
              )}
              {emailType === "reminder" && (
                <p>This will send an event reminder with venue details and a countdown to the event date.</p>
              )}
              {isSavedTemplate && (
                <p>
                  This will send your saved{savedTemplateName ? ` “${savedTemplateName}”` : ""}{" "}
                  template, rendered with this event&apos;s details and branding for each recipient.
                  {savedTemplatePerAbstract &&
                    " It names an abstract's own details (its number, title or status), so it goes once per abstract, each email with that abstract's own: an author with two abstracts receives two. Drafts and withdrawn abstracts are never included."}
                </p>
              )}
              {emailType === "abstract-confirmation" && (
                <p>
                  Resends the submission confirmation, one email per abstract: its number, title, type, theme and
                  co-authors. An author with two abstracts receives two. Drafts and withdrawn abstracts are skipped.
                </p>
              )}
              {emailType === "abstract-decision" && (
                <p>
                  Resends the decision email, one per decided abstract, rendered from that abstract&apos;s current
                  status with its reviewer notes. Abstracts still awaiting a decision are skipped.
                </p>
              )}
              {isReminder && (
                <p>
                  Sends the submission reminder template once per author who still has a draft. The message
                  above lands in the email&apos;s message slot.
                </p>
              )}
            </div>
          )}

          {/* File Attachments (references; uploaded at submit) */}
          <EmailAttachmentPicker files={attachmentFiles} onChange={setAttachmentFiles} label="Attachments" />

          {/* CC and BCC side by side (owner, Oct 2, 2026); stacked on a phone. */}
          <div className="grid items-start gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>CC (optional)</Label>
            <Input
              value={ccInput}
              onChange={(e) => setCcInput(e.target.value)}
              placeholder="coordinator@example.com"
            />
            {ccInput.trim() ? (
              <p className="text-xs text-amber-700">
                {/* One string, so the build cannot drop a space between expressions. */}
                {`Every recipient will see the CC address${parseEmailList(ccInput).valid.length === 1 ? "" : "es"}, ` +
                  `and each one gets a copy of every email: ${displayCount} ${displayCount === 1 ? "copy" : "copies"} each, ` +
                  "including each recipient's personal links. For a silent copy, use BCC."}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Added to every email in this send and visible to each recipient.
              </p>
            )}
          </div>
          {/* BCC + copy-to-me (organizer request July 29, 2026) */}
          <div className="space-y-1.5">
            <Label>BCC (optional)</Label>
            <Input
              value={bccInput}
              onChange={(e) => setBccInput(e.target.value)}
              placeholder="colleague@example.com, second@example.com"
            />
            <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={bccSelf}
                onChange={(e) => setBccSelf(e.target.checked)}
                className="cursor-pointer"
              />
              Send me a copy (BCC) — you&#39;ll receive one copy per recipient
            </label>
          </div>
          </div>

          {/* A copy of a new reviewer's email carries the link that sets their
              password (owner, Nov 19, 2026: accepted). Said when a copy is
              actually asked for. */}
          {isReviewerInvitation && (ccInput.trim() || bccInput.trim() || bccSelf) && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              A reviewer who has no password yet is sent a personal link to set one. Everyone you copy here,
              on CC or BCC, receives that link too: copy only people you would trust with it.
            </p>
          )}

          {/* Audience filters (registrations only) — collapsed by default so the
              dialog opens compact. All filters are OR within a field and AND
              across fields; an empty field means "no restriction". */}
          {recipientType === "registrations" && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
                className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent"
              >
                <span className="flex items-center gap-2 font-semibold text-primary">
                  <svg
                    className={`h-3 w-3 transition-transform ${filtersOpen ? "rotate-90" : ""}`}
                    viewBox="0 0 12 12"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M4.5 2.5l4 3.5-4 3.5z" />
                  </svg>
                  Filter recipients
                </span>
                <span className="text-xs font-normal text-muted-foreground">
                  {activeFilterCount > 0
                    ? `${activeFilterCount} filter${activeFilterCount === 1 ? "" : "s"} applied`
                    : "All registrations"}
                </span>
              </button>

              {filtersOpen && (
                <div className="space-y-4 rounded-md border p-3">
                  {/* Exclude faculty — drop companion (isFaculty) registrations. */}
                  <label className="flex cursor-pointer items-start gap-2">
                    <Checkbox
                      className="mt-0.5"
                      checked={localExcludeFaculty}
                      onCheckedChange={(c) => setLocalExcludeFaculty(c === true)}
                    />
                    <span className="text-sm">
                      <span className="font-medium">Exclude faculty / speakers</span>
                      <span className="block text-xs text-muted-foreground">
                        Drops companion (Faculty) registrations — emails delegates only.
                      </span>
                    </span>
                  </label>

                  {/* Payment status */}
                  <div className="space-y-2">
                    <Label htmlFor="bulk-email-payment-status">Payment status</Label>
                    <Select value={localPaymentFilter} onValueChange={setLocalPaymentFilter}>
                      <SelectTrigger id="bulk-email-payment-status" aria-label="Payment status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All payment statuses</SelectItem>
                        {/* By the balance, not the status (owner, Nov 12,
                            2026): Unpaid alone includes a registration a promo
                            code already covers. */}
                        <SelectItem value={OWES_MONEY_FILTER}>{OWES_MONEY_LABEL}</SelectItem>
                        {/* Synthetic option for a multi-value filter (e.g. the
                            Welcome-Paid tile sends PAID,COMPLIMENTARY,INCLUSIVE).
                            Without it the trigger would render blank. */}
                        {localPaymentFilter.includes(",") && (
                          <SelectItem value={localPaymentFilter}>
                            {formatPaymentLabel(localPaymentFilter)}
                          </SelectItem>
                        )}
                        {PAYMENT_STATUS_DISPLAY_ORDER.map((s) => (
                          <SelectItem key={s} value={s}>
                            {PAYMENT_STATUS_LABELS[s]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      {localPaymentFilter === OWES_MONEY_FILTER
                        ? "Only people with a balance still to pay, after any promo code and payments, whether their payment reads Unpaid, Unassigned, Pending or Failed. Leaves out complimentary and sponsor-paid registrations, anyone a code fully covers, group members (their company is invoiced) and cancelled registrations."
                        : "Send only to registrations with this payment status. To chase payment, choose \"Those who owe us\": Unpaid alone includes people a promo code already covers."}
                    </p>
                  </div>

                  {/* The three multi-select filters sit side by side on wide screens. */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:items-start">
                  {/* Registration type — multi-select (checkbox). Empty = all types. */}
                  {ticketTypeOptions.length > 0 && (
                    <div className="space-y-2">
                      <Label>Registration type</Label>
                      <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-md border p-2.5">
                        {ticketTypeOptions.map((tt) => (
                          <label key={tt.id} className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox
                              checked={localTicketTypeIds.includes(tt.id)}
                              onCheckedChange={(c) =>
                                setLocalTicketTypeIds((prev) =>
                                  c === true ? [...prev, tt.id] : prev.filter((id) => id !== tt.id),
                                )
                              }
                            />
                            <span>{tt.name}</span>
                          </label>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Send to anyone in <strong>any</strong> of the checked types. Leave all
                        unchecked to include every type.
                      </p>
                    </div>
                  )}

                  {/* Badge type — multi-select (checkbox). Empty = all badges. */}
                  {badgeOptions && badgeOptions.length > 0 && (
                    <div className="space-y-2">
                      <Label>Badge type</Label>
                      <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-md border p-2.5">
                        {badgeOptions.map((b) => (
                          <label key={b} className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox
                              checked={localBadgeTypes.includes(b)}
                              onCheckedChange={(c) =>
                                setLocalBadgeTypes((prev) =>
                                  c === true ? [...prev, b] : prev.filter((x) => x !== b),
                                )
                              }
                            />
                            <span>{b}</span>
                          </label>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Send to anyone with <strong>any</strong> of the checked badge types.
                      </p>
                    </div>
                  )}

                  {/* Tags — any of (multi). Empty = no tag filter. */}
                  <div className="space-y-2">
                    <Label>Tags (any of)</Label>
                    <TagInput
                      value={localTags}
                      onChange={setLocalTags}
                      suggestions={tagSuggestions}
                      placeholder="Filter by tag(s)…"
                    />
                    <p className="text-xs text-muted-foreground">
                      Send to anyone who has <strong>any</strong> of these tags.
                    </p>
                  </div>

                  {/* Survey responded / not (several surveys, Phase 2). */}
                  {canReadSurveys && eventSurveys.length > 0 && (
                    <div className="space-y-2">
                      <Label htmlFor="bulk-email-survey-responded">Survey</Label>
                      <Select
                        value={localSurveyResponded ? `${localSurveyResponded.answered}:${localSurveyResponded.surveyId}` : "all"}
                        onValueChange={(v) => {
                          const [answered, ...rest] = v.split(":");
                          setLocalSurveyResponded(v === "all" ? null : { answered: answered as "yes" | "no", surveyId: rest.join(":") });
                        }}
                      >
                        <SelectTrigger id="bulk-email-survey-responded" aria-label="Survey">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Any survey status</SelectItem>
                          {eventSurveys.map((sv) => (
                            <Fragment key={sv.id}>
                              <SelectItem value={`yes:${sv.id}`}>Answered: {sv.name}</SelectItem>
                              <SelectItem value={`no:${sv.id}`}>Not answered: {sv.name}</SelectItem>
                            </Fragment>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        Checked again when the email goes out, so a scheduled reminder reaches only those who still have
                        not answered.
                      </p>
                    </div>
                  )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* survey-invitation only — link expiry, typed as a whole number of
              days (Sep 17, 2026; was a 3/5/7/10 dropdown). Default 7. */}
          {emailType === "survey-invitation" && sendableSurveys.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="bulk-email-survey-choice">Survey</Label>
              <Select value={chosenSurveyId || undefined} onValueChange={setSurveyChoice}>
                <SelectTrigger id="bulk-email-survey-choice" className="w-full">
                  <SelectValue placeholder="Choose a survey" />
                </SelectTrigger>
                <SelectContent>
                  {sendableSurveys.map((sv) => (
                    <SelectItem key={sv.id} value={sv.id}>
                      {sv.gatesCertificates ? `${sv.name} (certificate / CME survey)` : sv.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Each recipient gets a personal link to this survey. Only the certificate survey
                issues CME certificates.
              </p>
            </div>
          )}

          {emailType === "survey-invitation" && (
            <div className="space-y-2">
              <Label htmlFor="bulk-email-survey-expiry">Survey link valid for (days)</Label>
              <Input
                id="bulk-email-survey-expiry"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={3}
                className="w-32"
                value={surveyExpiryDays}
                // Digits only: anything else is dropped as it is typed, so
                // the box can never hold "3.5", "-2" or "30 days".
                onChange={(e) => setSurveyExpiryDays(e.target.value.replace(/\D/g, ""))}
                aria-invalid={parseSurveyExpiryInput(surveyExpiryDays) === null}
              />
              <p className="text-xs text-muted-foreground">
                Each recipient gets their own personal link that stops working after this many
                days (for example 10, 15, 30 or 45). Whole numbers from {MIN_SURVEY_EXPIRY_DAYS} to{" "}
                {MAX_SURVEY_EXPIRY_DAYS}.
              </p>
            </div>
          )}

          {emailType === "registration-form" && (
            <RegistrationFormFields
              eventId={eventId}
              value={registrationFormChoice}
              onChange={setRegistrationFormChoice}
              idPrefix="bulk-email-registration-form"
            />
          )}

          {/* Recipient summary */}
          <div className="rounded-md border p-3 text-sm">
            <p className="font-medium">
              <span className="font-bold text-primary">{displayCount}</span>{" "}
              {displayCount === 1 ? "recipient" : "recipients"}
              {isAbstracts && abstractServerCount == null && !serverCountQuery.isError && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">(counting on the server…)</span>
              )}
            </p>
            {nobodyToSendNow && !isAbstracts && (
              <p className="text-muted-foreground">
                This would go to nobody, so there is nothing to send.
              </p>
            )}
            {isAbstracts && serverCountQuery.isError && (
              <p className="text-destructive">
                Couldn&apos;t count recipients on the server, so Send is paused.{" "}
                <button type="button" className="underline underline-offset-2" onClick={() => void serverCountQuery.refetch()}>
                  Retry
                </button>
              </p>
            )}
            {!isAbstracts && statusFilter && statusFilter !== "all" && (
              <p className="text-muted-foreground">Filtered by status: {statusFilter}</p>
            )}
            {isAbstracts && abstractStatus !== "all" && (
              <p className="text-muted-foreground">Filtered by status: {abstractStatusLabel(abstractStatus)}</p>
            )}
            {isAbstracts && selectionMode === "selected" && (
              <p className="text-muted-foreground">
                {recipientIds.length} abstract{recipientIds.length === 1 ? "" : "s"} selected on the Communications page
              </p>
            )}
            {abstractStatusDropped && (
              <p className="text-amber-700">
                Status &ldquo;{abstractStatusLabel(localAbstractStatus)}&rdquo; does not apply to this email type; sending to{" "}
                {abstractScopeLabel(emailType).toLowerCase()}.
              </p>
            )}
            {isAbstracts && emailType === "abstract-reminder" && selectionMode === "selected" && (
              <p className="text-amber-700">
                A reminder goes to draft authors, who cannot be selected. Clear the selection on the
                Communications page to remind everyone.
              </p>
            )}
            {recipientType === "registrations" && localPaymentFilter && localPaymentFilter !== "all" && (
              <p className="text-muted-foreground">Filtered by payment: {formatPaymentLabel(localPaymentFilter)}</p>
            )}
            {recipientType === "registrations" && localTicketTypeIds.length > 0 && (
              <p className="text-muted-foreground">
                Filtered by type:{" "}
                {localTicketTypeIds
                  .map((id) => ticketTypeOptions.find((t) => t.id === id)?.name ?? id)
                  .join(" or ")}
              </p>
            )}
            {recipientType === "registrations" && localBadgeTypes.length > 0 && (
              <p className="text-muted-foreground">Filtered by badge: {localBadgeTypes.join(" or ")}</p>
            )}
            {recipientType === "registrations" && localTags.length > 0 && (
              <p className="text-muted-foreground">Filtered by tags: {localTags.join(" or ")}</p>
            )}
            {recipientType === "registrations" && localExcludeFaculty && (
              <p className="text-muted-foreground">Excluding faculty / speakers</p>
            )}
            {recipientType === "registrations" && localSurveyResponded && (
              <p className="text-muted-foreground">
                {localSurveyResponded.answered === "yes" ? "Answered" : "Not answered"}:{" "}
                {eventSurveys.find((sv) => sv.id === localSurveyResponded.surveyId)?.name ?? "the chosen survey"}
              </p>
            )}
            {recipientType === "speakers" && agreementSignedFilter && agreementSignedFilter !== "all" && (
              <p className="text-muted-foreground">Filtered by agreement: {agreementSignedFilter}</p>
            )}
            {recipientType === "speakers" && hasSessionFilter && hasSessionFilter !== "all" && (
              <p className="text-muted-foreground">
                Filtered by sessions: {hasSessionFilter === "yes" ? "Has session" : "No session"}
              </p>
            )}
            {recipientType === "speakers" && sessionRoleFilter && sessionRoleFilter !== "all" && (
              <p className="text-muted-foreground">Filtered by session role: {sessionRoleFilterLabel(sessionRoleFilter, sessionRoleDefs)}</p>
            )}
            {selectedRsvp && (
              <p className="text-muted-foreground">
                RSVP link: {selectedRsvp.name}. Only its guest list is emailed; others are skipped.
              </p>
            )}
            {isCertificate && certTemplateIds.length > 0 && (
              <p className="text-muted-foreground">
                Certificates:{" "}
                {certTemplateIds
                  .map((id) => certTemplateOptions.find((t) => t.id === id)?.name ?? id)
                  .join(", ")}
                . Each person gets only the certificates assigned to them.
              </p>
            )}
          </div>

          {/* Send mode toggle. Not for the reviewer invitation: its
              set-password link is minted as it is sent, so it goes now. */}
          {!isReviewerInvitation && (
          <div className="space-y-2">
            <Label>Delivery</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSendMode("now")}
                className={`flex items-center justify-center gap-2 rounded-md border p-2 text-sm font-medium transition-colors ${
                  sendMode === "now"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-input hover:bg-accent"
                }`}
              >
                <Send className="h-4 w-4" />
                Send now
              </button>
              <button
                type="button"
                onClick={() => setSendMode("later")}
                className={`flex items-center justify-center gap-2 rounded-md border p-2 text-sm font-medium transition-colors ${
                  sendMode === "later"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-input hover:bg-accent"
                }`}
              >
                <Calendar className="h-4 w-4" />
                Schedule for later
              </button>
            </div>
            {sendMode === "later" && (
              <div className="space-y-1">
                <Input
                  type="datetime-local"
                  value={scheduledFor}
                  min={minScheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                  aria-label="Scheduled send time"
                />
                {/* Not for a fixed list: it is sent to exactly the rows listed now. */}
                {resolvesToMatching && (
                <p className="text-xs text-muted-foreground">
                  Recipients are re-evaluated at send time so this list will reflect the latest data.
                </p>
                )}

                {/* Recipient resolution. Only meaningful when the organizer
                    started from a row selection — they choose between the fixed
                    selected rows and the late-inclusive "everyone matching"
                    audience. For an "all" send there's nothing to choose (it's
                    always matching), so we just reassure them it's late-inclusive. */}
                {effectiveSelectionMode === "selected" && fixedListOnly && (
                  <p className="text-xs font-medium text-primary">
                    ✓ Sends to exactly the {recipientCount} {label} listed now. New {label} will not be added.
                  </p>
                )}
                {!(effectiveSelectionMode === "selected" && fixedListOnly) && (effectiveSelectionMode === "selected" ? (
                  <div className="space-y-2 rounded-md border p-3">
                    <Label>Who should this go to at send time?</Label>
                    <div className="grid gap-2">
                      <button
                        type="button"
                        onClick={() => setScheduledAudience("matching")}
                        className={`rounded-md border p-2 text-left text-sm transition-colors ${
                          scheduledAudience === "matching"
                            ? "border-primary bg-primary/10"
                            : "border-input hover:bg-accent"
                        }`}
                      >
                        <span className="font-medium">
                          Everyone matching the current filters at send time
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          Recommended. Re-evaluated when it sends, so it includes
                          {label === "registrations" ? " registrations" : ` ${label}`} added
                          after you schedule it. Your row selection is ignored.
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setScheduledAudience("selected")}
                        className={`rounded-md border p-2 text-left text-sm transition-colors ${
                          scheduledAudience === "selected"
                            ? "border-primary bg-primary/10"
                            : "border-input hover:bg-accent"
                        }`}
                      >
                        <span className="font-medium">
                          Only the {recipientCount} selected now (fixed list)
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          Sends to exactly these rows. New {label} will not be added.
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs font-medium text-primary">
                    ✓ Includes anyone matching at send time, including new {label}.
                  </p>
                ))}
              </div>
            )}
          </div>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={sending}
          >
            Cancel
          </Button>
          <Button
            variant="outline"
            onClick={handlePreview}
            disabled={previewMutation.isPending || sending}
          >
            {previewMutation.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Eye className="mr-2 h-4 w-4" />
            )}
            Preview
          </Button>
          <Button
            onClick={handleSend}
            disabled={
              sending ||
              (isCertificate && certTemplateIds.length === 0) ||
              // Review MED 4: never enqueue a send the server will resolve to
              // nobody, and never one whose audience could not be counted.
              (isAbstracts && (abstractServerCount == null || abstractServerCount === 0)) ||
              // What the dialog shows is what is sent: at 0, nothing (bulk-email-audience.ts says why).
              nobodyToSendNow ||
              // An empty fixed list reaches the server as no ids, which it reads as "everyone matching": never send
              // it (review HIGH, Oct 27: "Email listed (0)" on an empty Speakers tab mailed every speaker).
              (effectiveSelectionMode === "selected" && !resolvesToMatching && effectiveRecipientIds.length === 0)
            }
          >
            {sendButtonContent()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {previewData && (
      <EmailPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        subject={previewData.subject}
        htmlContent={previewData.htmlContent}
        note={previewNote(previewData.shownFor, displayCount, previewData.unfilled, previewData.refusal)}
      />
    )}
    </>
  );
}
