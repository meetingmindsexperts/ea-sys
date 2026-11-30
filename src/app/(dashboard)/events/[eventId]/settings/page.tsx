"use client";

import { useCan } from "@/hooks/use-can";
import { AGENDA_TRACK_BORDER_SETTING, readAgendaTrackBorder } from "@/lib/agenda-display";

import { useCallback, useEffect, useRef, useState } from "react";
import { CORE_TEMPLATE_SLUGS } from "@/lib/email-template-registry";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/hooks/use-api";
import { apiFetch } from "@/lib/api-fetch";
import { useRuntimeFlags } from "@/components/runtime-flags";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { AbstractThemesSettings } from "@/components/abstracts/abstract-themes-settings";
import { ReviewCriteriaSettings } from "@/components/abstracts/review-criteria-settings";
import { ZoomSettingsCard } from "@/components/zoom/zoom-settings-card";
import { SpeakerAgreementTemplateCard } from "@/components/events/speaker-agreement-template-card";
import { GroupRateLinks } from "@/components/events/group-rate-links";
import { EventSlugField } from "@/components/events/event-slug-field";
import { isWebinar, readWebinarSettings } from "@/lib/webinar";
import { localDateTimeInTz, resolveTimezone, tzLabel, wallTimeInTzToIso } from "@/lib/event-time";
import { readRegistrationClosesAt, REGISTRATION_CLOSES_AT_SETTING } from "@/lib/registration-closure";
import { RegistrationCloseDate } from "./registration-close-date";
import { readPresenterRegistrationSettings } from "@/lib/presenter-registration-settings";
import { readTravelGrantSettings } from "@/lib/travel-grant/settings";
import { DEFAULT_TRAVEL_GRANT_CTA_LABEL, TRAVEL_GRANT_CTA_LABEL_MAX } from "@/lib/travel-grant/constants";
import { countryNamesFor, resolveCountryCode } from "@/lib/travel-grant/eligibility";
import { CountrySelect } from "@/components/ui/country-select";
import { DtcmPerformanceCodeField } from "@/components/events/dtcm-performance-code-field";
import { DtcmSectionsCard } from "@/components/events/dtcm-sections-card";
import { normalizeDtcmPerformanceCode, resolveDtcmEventConfig } from "@/lib/dtcm-performance-code";
import {
  ABSTRACTS_PER_SUBMITTER_CEILING,
  CONTENT_WORDS_CEILING,
  CO_AUTHORS_CEILING,
  TITLE_WORDS_CEILING,
  readAbstractLimits,
} from "@/lib/abstract-limits";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormSection, PageHeader, SettingsCard } from "@/components/ui/typography";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandingImageField } from "@/components/events/branding-image-field";
import { TagInput } from "@/components/ui/tag-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SpecialtySelect } from "@/components/ui/specialty-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { ALL_FORM_FIELDS_SHOWN, OPTIONAL_FORM_FIELDS, readFormFields, type FormFieldVisibility } from "@/lib/registration-form-fields";
import { EVENT_PERSON_FIELD_CHOICES_SETTING, readEventPersonFieldChoices, sameEventPersonFieldChoices, type EventPersonFieldChoices } from "@/lib/person-fields";
import { PUBLIC_FIELDS_KEY } from "@/hooks/use-person-fields";
import { EventPersonFieldChoicesEditor } from "@/components/events/event-person-field-choices";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Settings,
  ArrowLeft,
  Save,
  Trash2,
  Globe,
  FileText,
  Shield,
  ImageIcon,
  Ticket,
  History,
  ArrowRight,
  Mail,
  Video,
} from "lucide-react";
import {
  BASE_BADGE_W,
  BASE_BADGE_H,
  mmToPt,
  ptToMm,
  readBadgeLayout,
  readBadgePolicy,
  barcodeTooNarrow,
  resolveBadgeOrigin,
  printedBarcodeWidthPt,
  DEFAULT_BADGE_FIELDS,
  EXHIBITOR_BADGE_ROLE,
  type BadgeAlign,
  type BadgeBarcodeArrangement,
  type BadgeFields,
  DEFAULT_BADGE_FONT_SIZES,
} from "@/lib/badge-layout";

/** One notice at a time: the toast that says this page is showing older settings. */
const STALE_SETTINGS_TOAST = "event-settings-stale";

/** What to do about a barcode too narrow to scan, by what made it narrow. */
function narrowBarcodeAdvice(ownWidth: boolean, qrBeside: boolean): string {
  if (ownWidth) return "Raise the barcode width, or print one and test it on your scanner before the event.";
  if (qrBeside) return "Putting the compliance QR beside it is what costs the width — move it back below, or widen the badge.";
  return "Use a larger badge (the barcode grows with its width and its height), or print one and test it on your scanner before the event.";
}

/** Common conference badge stock. Width x height in millimetres. */
const BADGE_SIZE_PRESETS = [
  { label: '4" x 3"', widthMm: 101.6, heightMm: 76.2 },
  { label: '3.5" x 2.25"', widthMm: 88.9, heightMm: 57.2 },
  { label: "A7 (105 x 74)", widthMm: 105, heightMm: 74 },
  { label: "A6 (105 x 148)", widthMm: 105, heightMm: 148 },
] as const;
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { BadgeFieldSwitches, enabledBadgeFieldKeys } from "@/components/settings/badge-field-switches";
import { BadgeBarcodeWidth } from "@/components/settings/badge-barcode-width";
import { BadgeLastChange, BadgeLivePreview, BadgeSection, UnitField } from "@/components/settings/badge-card-parts";
import { ReloadingSpinner } from "@/components/ui/reloading-spinner";
import { useDelayedLoading } from "@/hooks/use-delayed-loading";
import { useEmailTemplates, useCreateEmailTemplate } from "@/hooks/use-api";
import { useSessionRoles } from "@/hooks/use-session-roles";
import { EVENT_HIDDEN_SESSION_ROLES_SETTING, readEventHiddenSessionRoles } from "@/lib/session-roles";
import { isAllowedSenderAddress } from "@/lib/sender-domain";
import { toast } from "sonner";
import { changedElsewhere } from "@/lib/settings-staleness";
import { Loader2, Pencil, Plus, X } from "lucide-react";
import { MAX_SUPPORT_HOURS, MAX_SUPPORT_PHONE, readSupportContact, sameSupportContact, SUPPORT_CONTACT_SETTING } from "@/lib/support-contact";
import dynamic from "next/dynamic";

const TiptapEditor = dynamic(
  () => import("@/components/ui/tiptap-editor").then((m) => ({ default: m.TiptapEditor })),
  { ssr: false, loading: () => <div className="h-[200px] border rounded-md animate-pulse bg-muted/50" /> }
);

interface Event {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  eventType: string | null;
  tag: string | null;
  specialty: string | null;
  code: string | null;
  startDate: string;
  endDate: string;
  timezone: string;
  venue: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  status: string;
  bannerImage: string | null;
  bannerImageMobile: string | null;
  footerHtml: string | null;
  emailHeaderImage: string | null;
  emailFooterImage: string | null;
  emailFooterHtml: string | null;
  emailFromAddress: string | null;
  emailFromName: string | null;
  emailCcAddresses: string[];
  supportEmail: string | null;
  taxRate: number | null;
  taxLabel: string | null;
  bankDetails: string | null;
  badgeVerticalOffset: number;
  requiresDtcmBarcode: boolean;
  dtcmPerformanceCode: string | null;
  settings: {
    registrationOpen?: boolean;
    waitlistEnabled?: boolean;
    requireApproval?: boolean;
    maxAttendees?: number;
    showRemainingTickets?: boolean;
    showInCatalogue?: boolean;
    allowAbstractSubmissions?: boolean;
    abstractDeadline?: string;
    sessionProposalDeadline?: string;
    notifyOnRegistration?: boolean;
    notifyOnAbstractSubmission?: boolean;
    agendaPublished?: boolean;
    agendaTrackBorder?: boolean;
    programmePublished?: boolean; // backward compat
    groupRegistration?: { enabled?: boolean; minMembers?: number; maxMembers?: number };
  };
}

const BADGE_ALIGN_LABELS = { left: "Left", center: "Centre", right: "Right" } as const;

/** What the save says about Zoom after moving the webinar session ("skipped-live": it is running now). */
function anchorZoomNote(zoomSync: string | undefined): string {
  if (zoomSync === "failed") return " Zoom still shows the old time. Retime the session from the Agenda to retry.";
  if (zoomSync === "skipped-live") return " The webinar is running now, so Zoom keeps its current time.";
  return "";
}

/**
 * What the save says about the webinar's reminder emails after a date move. "not-scheduled" (Nov 25,
 * 2026): the organiser never scheduled them, so nothing moved and the save must not say they did.
 */
function sequenceSyncNote(sequenceSync: string | undefined): string {
  if (sequenceSync === "failed") {
    return " Reminder emails may still be on the old schedule. Use Reschedule in the Webinar Console's Email Sequence card.";
  }
  if (sequenceSync === "not-scheduled") {
    return " The reminder emails are not scheduled yet: schedule them in the Webinar Console's Email Sequence card.";
  }
  return "";
}

/** Convert a Date to `datetime-local` input value in Dubai timezone (UTC+4) */
function toDatetimeLocal(date: Date): string {
  const dubaiOffset = 4 * 60 * 60 * 1000; // UTC+4
  const dubai = new Date(date.getTime() + dubaiOffset);
  return dubai.toISOString().slice(0, 16);
}

/** Convert a `datetime-local` value back to UTC Date (assuming Dubai timezone input) */
function fromDatetimeLocal(value: string): string {
  const dubaiOffset = 4 * 60 * 60 * 1000;
  const asUtc = new Date(value + ":00.000Z"); // parse as UTC
  return new Date(asUtc.getTime() - dubaiOffset).toISOString();
}

const timezones = [
  "UTC",
  // Americas
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  // Europe
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Istanbul",
  "Europe/Moscow",
  // GCC / Middle East
  "Asia/Dubai",
  "Asia/Riyadh",
  "Asia/Qatar",
  "Asia/Bahrain",
  "Asia/Kuwait",
  "Asia/Muscat",
  // South Asia
  "Asia/Kolkata",
  "Asia/Karachi",
  // East Asia / Pacific
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Singapore",
  "Australia/Sydney",

];

const eventStatuses = [
  { value: "DRAFT", label: "Draft" },
  { value: "PUBLISHED", label: "Published" },
  { value: "LIVE", label: "Live" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
];
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_SETTING_KEYS,
  NOTIFICATION_SETTING_LABELS,
  type NotificationSettingKey,
} from "@/lib/notification-settings";

/**
 * Tabs a link may open the page on (`?tab=registration`, from the Overview's reminder). Only tabs
 * every event has: Abstracts and Zoom depend on the event type (review of bd05639aa).
 */
const LINKABLE_TABS = ["general", "registration", "branding", "email-branding", "email-templates"];

export default function EventSettingsPage() {
  const params = useParams();
  const requestedTab = useSearchParams().get("tab");
  const openTab = requestedTab && LINKABLE_TABS.includes(requestedTab) ? requestedTab : "general";
  // senderDomain: the one domain this deployment may send from (sender hint).
  const { procurementEnabled, senderDomain } = useRuntimeFlags();
  const router = useRouter();
  const eventId = params.eventId as string;
  const canSeeBudgets = useCan("procurement.budgets.view") === "allowed";
  // Every Save on this page is the event PUT; Delete Event is the event DELETE.
  // Details save under events.update, settings and branding under
  // events.settings; a tab that saves both shows its Save for either, and the
  // server checks each changed field (field-permissions.ts).
  const canEditDetails = useCan("events.update", eventId) === "allowed";
  const canEditSettings = useCan("events.settings", eventId) === "allowed";
  const canUpdate = canEditDetails || canEditSettings;
  const canDeleteEvent = useCan("events.delete", eventId) === "allowed";
  // A budget is keyed on the event code, so the code is locked while one
  // references it (the PUT refuses with EVENT_CODE_REFERENCED); the field says
  // so up front instead of failing on Save. Read only when the module is on.
  const { data: codeReferenced = false } = useQuery({
    queryKey: ["procurement", "budgets", eventId, "all"],
    queryFn: () => apiFetch<{ budgets: { id: string }[] }>(`/api/procurement/budgets?eventId=${eventId}`).then((r) => r.budgets.length > 0),
    enabled: procurementEnabled && canSeeBudgets && !!eventId,
  });
  const [event, setEvent] = useState<Event | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Postponement offer (Sep 2, 2026). When the date-range guard refuses a
  // save because sessions would fall outside the new dates, and the start
  // date moved by whole days, offer to move the whole schedule instead of a
  // dead end. Before this the only way through was to delete every session.
  // The DTCM pair as last loaded, so the save asks the same question the
  // server does: is this a CHANGE that leaves DTCM on without a code?
  const [savedDtcm, setSavedDtcm] = useState<{ requiresDtcmBarcode: boolean; dtcmPerformanceCode: string | null }>({
    requiresDtcmBarcode: false,
    dtcmPerformanceCode: null,
  });
  const [pendingShift, setPendingShift] = useState<{
    extra?: Record<string, unknown>;
    dayDelta: number;
    sessionCount: number;
  } | null>(null);

  const [generalFormData, setGeneralFormData] = useState({
    name: "",
    slug: "",
    description: "",
    eventType: "",
    tag: "",
    specialty: "",
    code: "",
    startDate: "",
    endDate: "",
    timezone: "Asia/Dubai",
    venue: "",
    address: "",
    city: "",
    country: "",
    status: "DRAFT",
    supportEmail: "",
    taxRate: "",
    taxLabel: "VAT",
    bankDetails: "",
    badgeVerticalOffset: 0,
    requiresDtcmBarcode: false,
    dtcmPerformanceCode: "",
  });

  // The catalogue switch as loaded. Settings, Catalogue can flip it while this
  // page is open, so a save sends it only when it was changed HERE; otherwise
  // saving an unrelated setting would undo that listing (review of 4d44bf3b).
  const loadedShowInCatalogue = useRef<boolean | null>(null);
  // Sent only when changed on this page, like showInCatalogue: otherwise every
  // save from this tab would stamp the default (true) into the settings and
  // "never chosen" would stop being distinguishable from "chose on".
  const loadedAgendaTrackBorder = useRef<boolean | null>(null);
  const [registrationSettings, setRegistrationSettings] = useState({
    registrationOpen: true,
    waitlistEnabled: false,
    requireApproval: false,
    maxAttendees: 0,
    // OFF by default — the public register page only shows "N seats left"
    // when this is explicitly enabled (owner decision, July 2026).
    showRemainingTickets: false,
    // OFF by default: the public catalogue lists only events an organiser
    // switched on, so a closed meeting is never advertised (owner, Nov 4, 2026).
    showInCatalogue: false,
  });

  // "Close registration on" (registration-closure.ts), as a wall-clock time in the event's timezone; "" = none.
  const [registrationClosesAt, setRegistrationClosesAt] = useState("");

  // Optional attendee fields the forms show (registration-form-fields.ts); all shown until unticked.
  const [formFields, setFormFields] = useState<FormFieldVisibility>(ALL_FORM_FIELDS_SHOWN);
  // This event's own choice for Title, Role and Specialty; none saved = as the organisation (person-fields.ts).
  const [personFieldChoices, setPersonFieldChoices] = useState<EventPersonFieldChoices>({});
  // The choice as loaded. A save sends it only when it was changed HERE, for
  // two reasons (review of 5dd9cd5f): sending it always made every save count
  // as a settings change, which refused someone who may edit an event's
  // details but not its settings; and a page opened before a colleague's
  // change would put the old choice back when saving something unrelated.
  const loadedPersonFieldChoices = useRef<EventPersonFieldChoices>({});

  // The event's own phone and office hours; empty means the organisation's (src/lib/support-contact.ts).
  const [supportContact, setSupportContact] = useState({ phone: "", hours: "" });
  // As loaded: the contact is sent only when changed here (review of d3e669030),
  // so a save of another field never asks events.settings for it, and a page
  // opened before a colleague's change never puts the old phone back.
  const loadedSupportContact = useRef({ phone: "", hours: "" });

  const [agendaSettings, setAgendaSettings] = useState({
    agendaPublished: false,
    [AGENDA_TRACK_BORDER_SETTING]: true,
  });
  // The session roles this event turns off for itself (organisation's list is
  // the ceiling). Sent only when changed here, like showInCatalogue.
  const [hiddenSessionRoles, setHiddenSessionRoles] = useState<string[]>([]);
  const loadedHiddenSessionRoles = useRef<string[] | null>(null);
  const { data: orgSessionRoles } = useSessionRoles();

  // Whether the Resident/Trainee official letter BLOCKS a registration. The
  // upload always shows on a resident rate; this is only about enforcement.

  // Group registration (docs/GROUP_REGISTRATION_PLAN.md): link-only public
  // flow; the organizer controls enablement + member bounds (hard ceiling 50
  // enforced server-side).
  const [groupSettings, setGroupSettings] = useState({
    enabled: false,
    minMembers: 2,
    maxMembers: 10,
  });

  const [abstractSettings, setAbstractSettings] = useState({
    allowAbstractSubmissions: true,
    abstractDeadline: "",
  });

  const [sessionProposalDeadline, setSessionProposalDeadline] = useState("");

  /**
   * Travel Grant master switch. Defaults OFF and only an explicit boolean true
   * enables it, because this flag decides whether we email people: see the
   * fail-closed reasoning in lib/travel-grant/settings.ts.
   */
  const [travelGrantEnabled, setTravelGrantEnabled] = useState(false);
  /** ISO alpha-2 codes. Names are for display only; the code is what is stored. */
  const [travelGrantHomeCountries, setTravelGrantHomeCountries] = useState<string[]>([]);
  // The button text in the email block and on the consent form (Sep 8, 2026).
  const [travelGrantCtaLabel, setTravelGrantCtaLabel] = useState(DEFAULT_TRAVEL_GRANT_CTA_LABEL);
  // Application deadline as an event-local wall-clock string ("" = none), the
  // same shape as the abstract and proposal deadlines above.
  const [travelGrantDeadline, setTravelGrantDeadline] = useState("");

  /**
   * Per-event abstract limits. Held as STRINGS so an organizer can clear a box
   * mid-edit without it snapping to 0; parsed on save, where an empty or
   * unparseable value falls back to the default rather than storing garbage.
   */
  /**
   * D3: abstract submitters are not asked to pay online by default, because
   * roughly 29 in 30 get comped after acceptance. Off, their registration
   * carries no Pay Now anywhere (author-payment-hold.ts); on, it does, at
   * submission and afterwards. Enabling it is behind a confirmation, since the
   * consequence lands on every submitter who still owes a fee.
   */
  const [presenterPayNow, setPresenterPayNow] = useState(false);
  const [confirmPayNowOpen, setConfirmPayNowOpen] = useState(false);

  const [abstractLimits, setAbstractLimits] = useState({
    maxTitleWords: "",
    maxContentWords: "",
    maxCoAuthors: "",
    maxAbstractsPerSubmitter: "",
  });

  /**
   * The event's SAVED timezone, kept separate from `generalFormData.timezone`
   * (which is an editable draft). The deadline inputs below operate in the
   * event's timezone, and they must convert against the timezone the stored
   * instants were written under, not one the organizer has typed into the
   * General tab but not yet saved.
   */
  const [eventTimezone, setEventTimezone] = useState("Asia/Dubai");

  const [notificationSettings, setNotificationSettings] = useState<
    Record<NotificationSettingKey, boolean>
  >({ ...DEFAULT_NOTIFICATION_SETTINGS });

  const [brandingSettings, setBrandingSettings] = useState({
    bannerImage: "",
    bannerImageMobile: "",
    footerHtml: "",
    emailHeaderImage: "",
    emailFooterImage: "",
    emailFooterHtml: "",
    emailFromAddress: "",
    emailFromName: "",
    emailCcAddresses: [] as string[],
  });

  /**
   * This page fetches the event with a plain fetch into local state, so saving
   * left React Query's copy untouched, and useEvent caches for 5 minutes. An
   * organizer who set the co-author limit and then opened the abstract form
   * saw the OLD limit for up to five minutes and reasonably concluded the
   * setting had not saved. Any page reading the event through useEvent needs
   * telling.
   */
  const queryClient = useQueryClient();

  // The event as the server held it when this screen last loaded it: what a
  // save compares against, to see a colleague's change before undoing it.
  const loadedEventRef = useRef<Record<string, unknown> | null>(null);

  const fetchEvent = useCallback(async () => {
    try {
      // Never the browser's copy: this is what the stale-screen check reads.
      const res = await fetch(`/api/events/${eventId}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setEvent(data);
        loadedEventRef.current = data;
        toast.dismiss(STALE_SETTINGS_TOAST);
        // The Badge card's "last changed by" follows every reload of the page's data.
        queryClient.invalidateQueries({ queryKey: queryKeys.badgeLastChange(eventId) });

        setGeneralFormData({
          name: data.name,
          slug: data.slug,
          description: data.description || "",
          eventType: data.eventType || "",
          tag: data.tag || "",
          specialty: data.specialty || "",
          code: data.code || "",
          startDate: toDatetimeLocal(new Date(data.startDate)),
          endDate: toDatetimeLocal(new Date(data.endDate)),
          timezone: data.timezone,
          venue: data.venue || "",
          address: data.address || "",
          city: data.city || "",
          country: data.country || "",
          status: data.status,
          supportEmail: data.supportEmail || "",
          taxRate: data.taxRate != null ? String(data.taxRate) : "",
          taxLabel: data.taxLabel || "VAT",
          bankDetails: data.bankDetails || "",
          badgeVerticalOffset: data.badgeVerticalOffset ?? 0,
          requiresDtcmBarcode: data.requiresDtcmBarcode ?? false,
          dtcmPerformanceCode: data.dtcmPerformanceCode || "",
        });
        setSavedDtcm({
          requiresDtcmBarcode: data.requiresDtcmBarcode ?? false,
          dtcmPerformanceCode: data.dtcmPerformanceCode ?? null,
        });

        const settings = data.settings || {};

        // Resolved through the SAME reader the renderer uses, so the form can
        // never show a value the PDF would not honour (clamps, per-field
        // fallback, and the legacy badgeVerticalOffset column all included).
        const resolvedBadge = readBadgeLayout({
          settings,
          badgeVerticalOffset: data.badgeVerticalOffset,
        });
        setBadgeLayout({
          widthMm: String(Math.round(ptToMm(resolvedBadge.widthPt) * 10) / 10),
          heightMm: String(Math.round(ptToMm(resolvedBadge.heightPt) * 10) / 10),
          align: resolvedBadge.align,
          offsetXPt: String(resolvedBadge.offsetXPt),
          offsetYPt: String(resolvedBadge.offsetYPt),
          barcodeArrangement: resolvedBadge.barcodeArrangement,
          barcodeWidthMm:
            resolvedBadge.barcodeMaxWidthPt === null ? "" : String(Math.round(ptToMm(resolvedBadge.barcodeMaxWidthPt) * 10) / 10),
          allowKioskReprint: readBadgePolicy(settings).allowKioskReprint,
          kioskBackgroundUrl: readBadgePolicy(settings).kioskBackgroundUrl ?? "",
          fields: resolvedBadge.fields,
          exhibitorFields: resolvedBadge.exhibitorFields,
          fontSizes: {
            name: String(resolvedBadge.fontSizes.name),
            organization: String(resolvedBadge.fontSizes.organization),
            country: String(resolvedBadge.fontSizes.country),
            badgeType: String(resolvedBadge.fontSizes.badgeType),
          },
        });

        setRegistrationSettings({
          registrationOpen: settings.registrationOpen ?? true,
          waitlistEnabled: settings.waitlistEnabled ?? false,
          requireApproval: settings.requireApproval ?? false,
          // Read from the REAL column (enforced since July 24, 2026) — the
          // legacy settings.maxAttendees JSON key is deliberately ignored
          // (it was never enforced; organizers re-enter the cap).
          maxAttendees: data.maxAttendees ?? 0,
          showRemainingTickets: settings.showRemainingTickets ?? false,
          showInCatalogue: settings.showInCatalogue === true,
        });
        loadedShowInCatalogue.current = settings.showInCatalogue === true;
        setFormFields(readFormFields(settings));
        loadedPersonFieldChoices.current = readEventPersonFieldChoices(settings);
        setPersonFieldChoices(loadedPersonFieldChoices.current);

        const ownContact = readSupportContact(settings);
        loadedSupportContact.current = { phone: ownContact.phone ?? "", hours: ownContact.hours ?? "" };
        setSupportContact(loadedSupportContact.current);
        loadedAgendaTrackBorder.current = readAgendaTrackBorder(settings);
        loadedHiddenSessionRoles.current = readEventHiddenSessionRoles(settings);
        setHiddenSessionRoles(loadedHiddenSessionRoles.current);
        setAgendaSettings({
          agendaPublished: settings.agendaPublished ?? settings.programmePublished ?? false,
          [AGENDA_TRACK_BORDER_SETTING]: loadedAgendaTrackBorder.current,
        });

        const gr = settings.groupRegistration ?? {};
        setGroupSettings({
          enabled: gr.enabled === true,
          minMembers: gr.minMembers ?? 2,
          maxMembers: gr.maxMembers ?? 10,
        });

        // Deadlines are stored as UTC instants and edited as wall-clock times
        // in the EVENT's timezone. `.toISOString().slice(0, 16)` used to be
        // used here, which drops the UTC clock into an input the browser then
        // reads as local, so every re-save shifted the instant by the offset
        // and compounded. See src/lib/datetime-local.ts for the full write-up.
        const tz = resolveTimezone(data.timezone);
        setEventTimezone(tz);
        const closesAt = readRegistrationClosesAt(settings);
        setRegistrationClosesAt(closesAt ? localDateTimeInTz(closesAt, tz) : "");

        setAbstractSettings({
          allowAbstractSubmissions: settings.allowAbstractSubmissions ?? true,
          abstractDeadline: settings.abstractDeadline
            ? localDateTimeInTz(new Date(settings.abstractDeadline), tz)
            : "",
        });

        setSessionProposalDeadline(
          settings.sessionProposalDeadline
            ? localDateTimeInTz(new Date(settings.sessionProposalDeadline), tz)
            : "",
        );

        setPresenterPayNow(readPresenterRegistrationSettings(settings).payNowEnabled);

        {
          const tg = readTravelGrantSettings(settings);
          // The switch shows what the organizer CHOSE, not whether it is in
          // force: `enabled` is false while no country is set, so binding the
          // switch to it would make it silently flip itself off on load. The
          // amber note below is what says it is not running yet.
          setTravelGrantEnabled(tg.switchedOn);
          setTravelGrantHomeCountries(tg.homeCountries);
          setTravelGrantCtaLabel(tg.ctaLabel);
          setTravelGrantDeadline(tg.deadline ? localDateTimeInTz(tg.deadline, tz) : "");
        }

        const lim = readAbstractLimits(settings);
        setAbstractLimits({
          maxTitleWords: String(lim.maxTitleWords),
          maxContentWords: String(lim.maxContentWords),
          maxCoAuthors: String(lim.maxCoAuthors),
          // Blank means unlimited, which is what null reads as in the input.
          maxAbstractsPerSubmitter:
            lim.maxAbstractsPerSubmitter === null ? "" : String(lim.maxAbstractsPerSubmitter),
        });

        // Only an explicit false disables, matching isNotificationEnabled
        // on the server — a corrupt or absent value shows as ON because
        // that is what will actually happen.
        setNotificationSettings(
          Object.fromEntries(
            NOTIFICATION_SETTING_KEYS.map((k) => [
              k,
              (settings as Record<string, unknown>)[k] !== false,
            ]),
          ) as Record<NotificationSettingKey, boolean>,
        );

        setBrandingSettings({
          bannerImage: data.bannerImage || "",
          bannerImageMobile: data.bannerImageMobile || "",
          footerHtml: data.footerHtml || "",
          emailHeaderImage: data.emailHeaderImage || "",
          emailFooterImage: data.emailFooterImage || "",
          emailFooterHtml: data.emailFooterHtml || "",
          emailFromAddress: data.emailFromAddress || "",
          emailFromName: data.emailFromName || "",
          emailCcAddresses: Array.isArray(data.emailCcAddresses) ? data.emailCcAddresses : [],
        });
      } else {
        console.error("settings:event-load-failed", res.status);
        toast.error("Couldn't load event settings. Please try again.");
      }
    } catch (error) {
      console.error("settings:event-load-failed", error);
      toast.error("Couldn't load event settings. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [eventId, queryClient]);

  useEffect(() => {
    fetchEvent();
  }, [fetchEvent]);

  /** The event as the server holds it now, or null when it cannot be read (a save then goes ahead unchecked). */
  const fetchCurrentEvent = useCallback(async (): Promise<Record<string, unknown> | null> => {
    try {
      const res = await fetch(`/api/events/${eventId}`, { cache: "no-store" });
      return res.ok ? await res.json() : null;
    } catch (error) {
      console.error("settings:stale-check-failed", error);
      return null;
    }
  }, [eventId]);

  /**
   * Asked before every save. This page loads once and a save sends whole
   * groups of values as this screen holds them, so a screen opened before a
   * colleague's change would put the old values back without a word
   * (reproduced on two screens, Nov 30, 2026).
   * False when the person chose to keep the colleague's change.
   */
  const okToSave = async (body: Record<string, unknown>): Promise<boolean> => {
    const loaded = loadedEventRef.current;
    const current = await fetchCurrentEvent();
    if (!loaded || !current || !changedElsewhere(loaded, current, body)) return true;
    console.warn("settings:save-over-newer-settings", { eventId });
    const overwrite = window.confirm(
      "These settings were changed after this page was opened: on another screen, or by another action on this event (such as Publish).\n\n" +
        "Saving now puts back what is on THIS screen and undoes that change.\n\n" +
        "OK: save anyway.\nCancel: do not save, so you can load the change first.",
    );
    if (!overwrite) showStaleSettingsNotice();
    return overwrite;
  };

  /**
   * A refused save can still have stored part of itself (the attendee cap is
   * written before the later checks): take the server's state as the new
   * baseline, so the next save is not asked about this person's own change.
   */
  const rebaseAfterRefusal = async () => {
    loadedEventRef.current = (await fetchCurrentEvent()) ?? loadedEventRef.current;
  };

  const showStaleSettingsNotice = () =>
    toast.warning("These settings were changed since this page was opened", {
      id: STALE_SETTINGS_TOAST,
      duration: Infinity,
      description: "On another screen, or by another action on this event. This page shows older values: load the latest before changing anything; what you typed here will be replaced.",
      action: { label: "Load latest", onClick: () => void fetchEvent() },
    });

  // Coming back to this tab: say so when the settings moved on while it sat
  // open. A notice, never a silent reload, which would wipe unsaved typing.
  const staleCheckRef = useRef<() => void>(() => {});
  useEffect(() => {
    staleCheckRef.current = async () => {
      const loaded = loadedEventRef.current;
      if (!loaded || saving) return;
      const current = await fetchCurrentEvent();
      // Judged over everything this page can save, on the copy loaded at the START of the read.
      const owned = { ...generalFormData, ...brandingSettings, ...buildSettingsPayload() };
      if (current && onPageRef.current && loadedEventRef.current === loaded && changedElsewhere(loaded, current, owned)) showStaleSettingsNotice();
    };
  });
  // The notice belongs to this page: it goes when the page does, and a check
  // still in flight then says nothing on the next page.
  const onPageRef = useRef(true);
  useEffect(() => {
    onPageRef.current = true;
    return () => {
      onPageRef.current = false;
      toast.dismiss(STALE_SETTINGS_TOAST);
    };
  }, []);
  useEffect(() => {
    let last = 0;
    const onReturn = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 10_000) return;
      last = Date.now();
      staleCheckRef.current();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, []);

  /**
   * Saves the event COLUMNS. `extra` is merged into the same request so a tab
   * that edits both columns and settings can save in ONE PUT rather than two
   * — both halves hit the same endpoint, so there is no reason to risk one
   * succeeding and the other failing.
   *
   * NOTE: never pass this straight to `onClick`. React would hand it the
   * MouseEvent as `extra` and spread it into the body.
   */
  const handleSaveGeneral = async (extra?: Record<string, unknown>) => {
    // The server's own rule, run before the round-trip. It refuses a CHANGE
    // that leaves DTCM on without a code, never a re-save of stored values, so
    // the General and Abstracts tabs still save on an event that has none.
    const dtcm = resolveDtcmEventConfig(
      { requiresDtcmBarcode: generalFormData.requiresDtcmBarcode, dtcmPerformanceCode: generalFormData.dtcmPerformanceCode },
      savedDtcm,
    );
    if (!dtcm.ok) {
      toast.error(dtcm.message);
      return;
    }
    const body = {
          ...generalFormData,
          eventType: generalFormData.eventType || null,
          tag: generalFormData.tag || null,
          specialty: generalFormData.specialty || null,
          code: generalFormData.code || null,
          dtcmPerformanceCode: normalizeDtcmPerformanceCode(generalFormData.dtcmPerformanceCode),
          venue: generalFormData.venue || null,
          address: generalFormData.address || null,
          city: generalFormData.city || null,
          country: generalFormData.country || null,
          supportEmail: generalFormData.supportEmail || null,
          taxRate: generalFormData.taxRate ? Number(generalFormData.taxRate) : null,
          taxLabel: generalFormData.taxLabel || null,
          bankDetails: generalFormData.bankDetails || null,
          description: generalFormData.description || null,
          startDate: fromDatetimeLocal(generalFormData.startDate),
          endDate: fromDatetimeLocal(generalFormData.endDate),
          ...extra,
    };
    // Disabled from the first click: the check is a network read, and a
    // second click during it sent the save twice (review of 380134f1).
    setSaving(true);
    if (!(await okToSave(body))) {
      setSaving(false);
      return;
    }
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        // WEBINAR retime cascade outcome (Aug 4, 2026): a start-time change on
        // a webinar also moves the webinar session, its Zoom webinar, and the
        // reminder-email schedule. Surface honestly — the anchor staying on
        // the OLD clock while the event row moved must never look like a
        // clean save.
        const saved = await res.json().catch(() => ({}));
        const cascade = saved?.webinarTimeCascade;
        const shift = saved?.scheduleShift;
        if (shift) {
          const abs = Math.abs(shift.dayDelta);
          const dir = shift.dayDelta > 0 ? "later" : "earlier";
          const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
          const parts = [
            plural(shift.sessionsMoved, "session"),
            ...(shift.salesWindowsMoved ? [plural(shift.salesWindowsMoved, "sales window")] : []),
            ...(shift.deadlinesMoved?.length ? [plural(shift.deadlinesMoved.length, "deadline")] : []),
          ];
          const zoomNote = shift.zoomFailed?.length
            ? ` ${plural(shift.zoomFailed.length, "Zoom meeting")} did not update. Retime those sessions from the Agenda to retry.`
            : "";
          const seqNote = sequenceSyncNote(shift.sequenceSync);
          // Only on an event brought FORWARD: a closing date that would have
          // landed in the past was left where it was rather than closing
          // registration or submissions with no warning.
          const keptNote = shift.keptOpen
            ? ` ${plural(shift.keptOpen, "closing date")} left in place: moving ${shift.keptOpen === 1 ? "it" : "them"} earlier would have closed ${shift.keptOpen === 1 ? "it" : "them"} already. Check the sales windows and deadlines.`
            : "";
          const msg = `Saved. Moved ${plural(abs, "day")} ${dir}: ${parts.join(", ")}.${zoomNote}${seqNote}${keptNote}`;
          if (zoomNote || seqNote || keptNote) toast.warning(msg, { duration: 12000 });
          else toast.success(msg);
          queryClient.invalidateQueries({ queryKey: queryKeys.event(eventId) });
        // What this event's forms ask may have changed: the desk and the pickers must not keep the old rules.
        queryClient.invalidateQueries({ queryKey: PUBLIC_FIELDS_KEY });
          queryClient.invalidateQueries({ queryKey: queryKeys.sessions(eventId) });
          queryClient.invalidateQueries({ queryKey: queryKeys.tickets(eventId) });
        } else if (cascade?.anchorMoved) {
          const zoomNote = anchorZoomNote(cascade.zoomSync);
          const seqNote = sequenceSyncNote(cascade.sequenceSync);
          if (zoomNote || seqNote) {
            toast.warning(`Saved. Webinar session moved, but:${zoomNote}${seqNote}`);
          } else {
            toast.success("Saved. The webinar session, Zoom and reminder emails moved to the new time");
          }
        } else if (cascade && !cascade.anchorMoved) {
          toast.warning(
            "Event dates saved, but the webinar session could NOT be moved. Retime it from the Agenda page (Zoom and the reminder emails follow from there).",
          );
        } else {
          // One handler saves the General, Registration and Abstracts tabs: name none of them.
          toast.success("Settings saved");
        queryClient.invalidateQueries({ queryKey: queryKeys.event(eventId) });
        // What this event's forms ask may have changed: the desk and the pickers must not keep the old rules.
        queryClient.invalidateQueries({ queryKey: PUBLIC_FIELDS_KEY });
        }
        // The baseline moves with the save. Until it is read again nothing is
        // compared, so a failed read cannot make the next save ask about this
        // person's own change.
        loadedEventRef.current = null;
        await fetchEvent();
      } else {
        const data = await res.json().catch(() => ({}));
        await rebaseAfterRefusal();
        // Offer the postponement shift exactly once: never when THIS request
        // already carried shiftSchedule (a second refusal means the event got
        // shorter too, which the message explains), and only when the start
        // date moved by whole days, since a same-day change has nothing to move.
        if (
          data.code === "SESSIONS_OUTSIDE_NEW_DATES" &&
          typeof data.dayDelta === "number" &&
          data.dayDelta !== 0 &&
          !extra?.shiftSchedule
        ) {
          setPendingShift({
            extra,
            dayDelta: data.dayDelta,
            sessionCount: Array.isArray(data.sessions) ? data.sessions.length : 0,
          });
          return;
        }
        const fieldErrors = data.details?.fieldErrors;
        if (fieldErrors) {
          const fields = Object.entries(fieldErrors)
            .map(([k, v]) => `${k}: ${(v as string[]).join(", ")}`)
            .join("; ");
          toast.error(`Validation failed — ${fields}`);
        } else {
          toast.error(data.error || "Failed to save general settings");
        }
      }
    } catch (error) {
      console.error("Error saving event:", error);
      toast.error("Failed to save general settings");
    } finally {
      setSaving(false);
    }
  };

  // Badge geometry lives in settings.badge (see src/lib/badge-layout.ts).
  // Sizes are entered in millimetres because print stock is quoted in mm, and
  // converted to points on save; the nudges stay in POINTS because
  // badgeVerticalOffset has always been points and someone has calibrated a
  // printer against that number.
  const [badgeLayout, setBadgeLayout] = useState({
    widthMm: String(Math.round(ptToMm(BASE_BADGE_W) * 10) / 10),
    heightMm: String(Math.round(ptToMm(BASE_BADGE_H) * 10) / 10),
    align: "center" as BadgeAlign,
    offsetXPt: "0",
    offsetYPt: "0",
    barcodeArrangement: "stacked" as BadgeBarcodeArrangement,
    // "" = the barcode fills its row, as it always has.
    barcodeWidthMm: "",
    // Policy, not geometry — it rides in this form's state because it is one
    // card and one Save, but it is read back through readBadgePolicy.
    allowKioskReprint: false,
    // "" = none, as BrandingImageField hands it back; saved as null.
    kioskBackgroundUrl: "",
    fields: DEFAULT_BADGE_FIELDS,
    // Null = exhibitors print like everyone else. See fieldsForBadge.
    exhibitorFields: null as BadgeFields | null,
    // Strings, like the mm sizes above, so the field can be empty mid-typing
    // instead of snapping to 0 on every keystroke.
    fontSizes: {
      name: String(DEFAULT_BADGE_FONT_SIZES.name),
      organization: String(DEFAULT_BADGE_FONT_SIZES.organization),
      country: String(DEFAULT_BADGE_FONT_SIZES.country),
      badgeType: String(DEFAULT_BADGE_FONT_SIZES.badgeType),
    },
  });

  /**
   * The three type sizes as points. One helper because the preview link, the
   * live warning and the save payload all need them, and three copies of
   * `Number(x) || default` is three chances for one of them to disagree with
   * what actually prints.
   */
  const badgeFontSizesPt = () => ({
    name: Number(badgeLayout.fontSizes.name) || DEFAULT_BADGE_FONT_SIZES.name,
    organization: Number(badgeLayout.fontSizes.organization) || DEFAULT_BADGE_FONT_SIZES.organization,
    country: Number(badgeLayout.fontSizes.country) || DEFAULT_BADGE_FONT_SIZES.country,
    badgeType:
      Number(badgeLayout.fontSizes.badgeType) || DEFAULT_BADGE_FONT_SIZES.badgeType,
  });

  /**
   * The layout as the form currently describes it, resolved through the same
   * reader the renderer uses. Shared by the preview link and the scannability
   * warning so the two can never describe different badges.
   */
  /** The barcode width typed on the card, in points; null = fill the row. */
  const badgeBarcodeMaxWidthPt = () =>
    Number(badgeLayout.barcodeWidthMm) > 0 ? mmToPt(Number(badgeLayout.barcodeWidthMm)) : null;

  const previewBadgeLayout = readBadgeLayout({
    settings: {
      badge: {
        widthPt: mmToPt(Number(badgeLayout.widthMm) || ptToMm(BASE_BADGE_W)),
        heightPt: mmToPt(Number(badgeLayout.heightMm) || ptToMm(BASE_BADGE_H)),
        align: badgeLayout.align,
        offsetXPt: Number(badgeLayout.offsetXPt) || 0,
        offsetYPt: Number(badgeLayout.offsetYPt) || 0,
        barcodeArrangement: badgeLayout.barcodeArrangement,
        barcodeMaxWidthPt: badgeBarcodeMaxWidthPt(),
        fields: badgeLayout.fields,
        exhibitorFields: badgeLayout.exhibitorFields,
        fontSizes: badgeFontSizesPt(),
      },
    },
  });

  const badgePreviewUrl = (as?: "exhibitor") => {
    const q = new URLSearchParams({
      w: String(mmToPt(Number(badgeLayout.widthMm) || ptToMm(BASE_BADGE_W))),
      h: String(mmToPt(Number(badgeLayout.heightMm) || ptToMm(BASE_BADGE_H))),
      align: badgeLayout.align,
      ox: String(Number(badgeLayout.offsetXPt) || 0),
      oy: String(Number(badgeLayout.offsetYPt) || 0),
      arr: badgeLayout.barcodeArrangement,
      bw: String(badgeBarcodeMaxWidthPt() ?? "full"),
      fname: String(badgeFontSizesPt().name),
      forg: String(badgeFontSizesPt().organization),
      fcountry: String(badgeFontSizesPt().country),
      frole: String(badgeFontSizesPt().badgeType),
      // Enabled keys only. The preview has to show the switches as they sit on
      // screen, not as they were last saved, or it is not a calibration tool.
      fields: enabledBadgeFieldKeys(badgeLayout.fields),
      ex: badgeLayout.exhibitorFields ? enabledBadgeFieldKeys(badgeLayout.exhibitorFields) : "off",
      ...(as ? { as } : {}),
    });
    return `/api/events/${eventId}/registrations/badges/preview?${q.toString()}`;
  };

  /**
   * The settings-blob half of a save, extracted so the Registration tab can
   * send it in the SAME request as the event columns.
   *
   * Why that matters: this tab used to carry two Save buttons. The first one
   * you met while scrolling saved the event COLUMNS (tax, DTCM), and the
   * switches above it — Registration Open, Waitlist, Require Approval — live
   * in the settings blob and were only saved by a second button at the very
   * bottom. Toggling Registration Open and pressing the Save you could see
   * gave you a green "saved" toast and threw the change away.
   */
  const buildSettingsPayload = () => {
    // maxAttendees is a real Event column (enforced cap) — sent top-level so
    // the PUT runs the recompute-on-set + below-count guard; everything else
    // stays in the settings JSON blob.
    const { maxAttendees, showInCatalogue, ...registrationSettingsJson } = registrationSettings;
    const { [AGENDA_TRACK_BORDER_SETTING]: agendaTrackBorder, ...agendaSettingsJson } = agendaSettings;
    return {
      maxAttendees,
      settings: {
            ...registrationSettingsJson,
            ...(showInCatalogue !== loadedShowInCatalogue.current && { showInCatalogue }),
            ...agendaSettingsJson,
            ...(agendaTrackBorder !== loadedAgendaTrackBorder.current && {
              [AGENDA_TRACK_BORDER_SETTING]: agendaTrackBorder,
            }),
            ...(JSON.stringify([...hiddenSessionRoles].sort()) !== JSON.stringify([...(loadedHiddenSessionRoles.current ?? [])].sort()) && {
              [EVENT_HIDDEN_SESSION_ROLES_SETTING]: hiddenSessionRoles,
            }),
            ...abstractSettings,
            ...notificationSettings,
            groupRegistration: groupSettings,
            formFields,
            // Only when changed on this page (see loadedPersonFieldChoices), and
            // then whole: a field with no entry follows the organisation.
            ...(!sameEventPersonFieldChoices(personFieldChoices, loadedPersonFieldChoices.current) && {
              [EVENT_PERSON_FIELD_CHOICES_SETTING]: personFieldChoices,
            }),
            abstractDeadline: wallTimeInTzToIso(abstractSettings.abstractDeadline, eventTimezone),
            [REGISTRATION_CLOSES_AT_SETTING]: wallTimeInTzToIso(registrationClosesAt, eventTimezone),
            // Sent raw; readAbstractLimits clamps and falls back, so a blank or
            // silly value can never brick submissions.
            abstractLimits: {
              maxTitleWords: Number(abstractLimits.maxTitleWords) || undefined,
              maxContentWords: Number(abstractLimits.maxContentWords) || undefined,
              maxCoAuthors: Number(abstractLimits.maxCoAuthors) || undefined,
              maxAbstractsPerSubmitter:
                abstractLimits.maxAbstractsPerSubmitter.trim() === ""
                  ? null
                  : Number(abstractLimits.maxAbstractsPerSubmitter) || null,
            },
            // Sent raw; readBadgeLayout clamps every field and falls back
            // per field, so a blank or silly number cannot brick badge
            // printing on event morning.
            badge: {
              widthPt: mmToPt(Number(badgeLayout.widthMm) || ptToMm(BASE_BADGE_W)),
              heightPt: mmToPt(Number(badgeLayout.heightMm) || ptToMm(BASE_BADGE_H)),
              align: badgeLayout.align,
              offsetXPt: Number(badgeLayout.offsetXPt) || 0,
              offsetYPt: Number(badgeLayout.offsetYPt) || 0,
              barcodeArrangement: badgeLayout.barcodeArrangement,
              barcodeMaxWidthPt: badgeBarcodeMaxWidthPt(),
              allowKioskReprint: badgeLayout.allowKioskReprint,
              kioskBackgroundUrl: badgeLayout.kioskBackgroundUrl || null,
              fields: badgeLayout.fields,
              exhibitorFields: badgeLayout.exhibitorFields,
              // `detail` is the one size the two shared until Nov 27, 2026:
              // written still, so an older image (a rollback) keeps the
              // organisation's size instead of falling back to 10.
              fontSizes: { ...badgeFontSizesPt(), detail: badgeFontSizesPt().organization },
            },
            presenterRegistration: { payNowEnabled: presenterPayNow },
            ...(!sameSupportContact(supportContact, loadedSupportContact.current) && { [SUPPORT_CONTACT_SETTING]: supportContact }),
            travelGrant: {
              enabled: travelGrantEnabled,
              homeCountries: travelGrantHomeCountries,
              ctaLabel: travelGrantCtaLabel.trim() || DEFAULT_TRAVEL_GRANT_CTA_LABEL,
              deadline: wallTimeInTzToIso(travelGrantDeadline, eventTimezone),
            },
        sessionProposalDeadline: wallTimeInTzToIso(sessionProposalDeadline, eventTimezone),
      },
    };
  };

  /**
   * One Save for a whole tab: event columns and the settings blob together.
   *
   * Used by every tab that mixes the two. On Registration the cards genuinely
   * mix payloads — maxAttendees and requiresDtcmBarcode are columns while the
   * switches beside them are settings keys — so a per-card Save cannot be
   * scoped correctly there. On General the two cards DO split cleanly, but a
   * per-card Save still means editing the event name, scrolling down and
   * pressing "Save Notifications" loses the name with no warning. Same class
   * of silent loss, just better signposted.
   */
  const handleSaveTab = () => handleSaveGeneral(buildSettingsPayload());

  const handleSaveSettings = async () => {
    const body = buildSettingsPayload();
    // Disabled from the first click: the check is a network read, and a
    // second click during it sent the save twice (review of 380134f1).
    setSaving(true);
    if (!(await okToSave(body))) {
      setSaving(false);
      return;
    }
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        toast.success("Settings saved");
        queryClient.invalidateQueries({ queryKey: queryKeys.event(eventId) });
        // What this event's forms ask may have changed: the desk and the pickers must not keep the old rules.
        queryClient.invalidateQueries({ queryKey: PUBLIC_FIELDS_KEY });
        // The baseline moves with the save. Until it is read again nothing is
        // compared, so a failed read cannot make the next save ask about this
        // person's own change.
        loadedEventRef.current = null;
        await fetchEvent();
      } else {
        const data = await res.json().catch(() => ({}));
        await rebaseAfterRefusal();
        toast.error(data.error || "Failed to save settings");
      }
    } catch (error) {
      console.error("Error saving settings:", error);
      toast.error("Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBranding = async () => {
    const body = {
          bannerImage: brandingSettings.bannerImage || null,
          bannerImageMobile: brandingSettings.bannerImageMobile || null,
          footerHtml: brandingSettings.footerHtml || null,
          emailHeaderImage: brandingSettings.emailHeaderImage || null,
          emailFooterImage: brandingSettings.emailFooterImage || null,
          emailFooterHtml: brandingSettings.emailFooterHtml || null,
          emailFromAddress: brandingSettings.emailFromAddress || null,
          emailFromName: brandingSettings.emailFromName || null,
          emailCcAddresses: brandingSettings.emailCcAddresses,
    };
    // Disabled from the first click: the check is a network read, and a
    // second click during it sent the save twice (review of 380134f1).
    setSaving(true);
    if (!(await okToSave(body))) {
      setSaving(false);
      return;
    }
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        toast.success("Branding settings saved");
        queryClient.invalidateQueries({ queryKey: queryKeys.event(eventId) });
        // The baseline moves with the save. Until it is read again nothing is
        // compared, so a failed read cannot make the next save ask about this
        // person's own change.
        loadedEventRef.current = null;
        await fetchEvent();
      } else {
        const data = await res.json().catch(() => ({}));
        await rebaseAfterRefusal();
        toast.error(data.error || "Failed to save branding settings");
      }
    } catch (error) {
      console.error("Error saving branding:", error);
      toast.error("Failed to save branding settings");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async () => {
    try {
      const res = await fetch(`/api/events/${eventId}?confirm=true`, {
        method: "DELETE",
      });

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.success("Event deleted");
        if (data.zoomNotRemoved?.length) {
          toast.warning(`Zoom could not remove webinar ${data.zoomNotRemoved.join(", ")}. Delete it in Zoom.`);
        }
        router.push("/events");
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || "Failed to delete event");
      }
    } catch (error) {
      console.error("Error deleting event:", error);
      toast.error("Failed to delete event");
    }
  };

  const showDelayedLoader = useDelayedLoading(loading, 1000);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        {showDelayedLoader ? <ReloadingSpinner /> : null}
      </div>
    );
  }

  if (!event) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">Event not found</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AlertDialog
        open={pendingShift !== null}
        onOpenChange={(open) => {
          if (!open) setPendingShift(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move the whole schedule?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  {pendingShift?.sessionCount ?? 0} session
                  {(pendingShift?.sessionCount ?? 0) === 1 ? "" : "s"} would fall outside the
                  new dates. The start date moved {Math.abs(pendingShift?.dayDelta ?? 0)} day
                  {Math.abs(pendingShift?.dayDelta ?? 0) === 1 ? "" : "s"}{" "}
                  {(pendingShift?.dayDelta ?? 0) > 0 ? "later" : "earlier"}.
                </p>
                <p>
                  Moving the schedule shifts every session by the same number of days and
                  keeps each one&apos;s time of day. Sales windows still in the future move
                  with it; closed ones stay closed. Abstract and proposal deadlines still in
                  the future move too.
                </p>
                <p>
                  Not moved: dinner dates, hotel bookings and manually scheduled emails.
                  Check those yourself.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                const extra = pendingShift?.extra;
                setPendingShift(null);
                void handleSaveGeneral({ ...(extra ?? {}), shiftSchedule: true });
              }}
            >
              Move the schedule
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Header */}
      <div className="flex items-start justify-between">
        <PageHeader
          icon={Settings}
          title="Event Settings"
          description={`Configure settings for ${event.name}`}
          leading={
            <Link
              href={`/events/${eventId}`}
              aria-label="Back to the event"
              className="text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
          }
        />
      </div>

      <Tabs defaultValue={openTab} className="space-y-6">
        <TabsList>
          <TabsTrigger value="zoom" className="flex items-center gap-2">
            <Video className="h-4 w-4" />
            Zoom
          </TabsTrigger>
          <TabsTrigger value="general" className="flex items-center gap-2">
            <Globe className="h-4 w-4" />
            General
          </TabsTrigger>
          <TabsTrigger value="registration" className="flex items-center gap-2">
            <Shield className="h-4 w-4" />
            Registration
          </TabsTrigger>
          {!isWebinar(event) && (
            <TabsTrigger value="abstracts" className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              Abstracts
            </TabsTrigger>
          )}
          <TabsTrigger value="branding" className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4" />
            Branding
          </TabsTrigger>
          <TabsTrigger value="email-branding" className="flex items-center gap-2">
            <Mail className="h-4 w-4" />
            Email Branding
          </TabsTrigger>
          <TabsTrigger value="email-templates" className="flex items-center gap-2">
            <Mail className="h-4 w-4" />
            Email Templates
          </TabsTrigger>
          
          <TabsTrigger value="danger" className="flex items-center gap-2 data-[state=active]:text-red-600">
            <Trash2 className="h-4 w-4" />
            Danger Zone
          </TabsTrigger>
        </TabsList>

        {/* General Settings */}
        <TabsContent value="general" className="space-y-6">
          <Card>
            <CardContent className="space-y-6">
              <FormSection
                title="Basics"
                description="The name people see and the address of its public page."
              >
                <div className="space-y-2">
                  <Label htmlFor="name">Event Name</Label>
                  <Input
                    id="name"
                    value={generalFormData.name}
                    onChange={(e) =>
                      setGeneralFormData({ ...generalFormData, name: e.target.value })
                    }
                  />
                </div>
                <EventSlugField
                  value={generalFormData.slug}
                  name={generalFormData.name}
                  savedSlug={event?.slug}
                  onChange={(slug) => setGeneralFormData((current) => ({ ...current, slug }))}
                />
                <div className="space-y-2">
                  <Label htmlFor="description">Description</Label>
                  <Textarea
                    id="description"
                    value={generalFormData.description}
                    onChange={(e) =>
                      setGeneralFormData({ ...generalFormData, description: e.target.value })
                    }
                    rows={4}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Event ID <span className="font-mono text-foreground/80 select-all">{eventId}</span>
                </p>
              </FormSection>

              <FormSection
                title="Type and status"
                description="What kind of event this is and whether it is live."
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="eventType">Event Type</Label>
                    <Select
                      value={generalFormData.eventType}
                      onValueChange={(value) =>
                        setGeneralFormData({ ...generalFormData, eventType: value })
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="CONFERENCE">Conference</SelectItem>
                        <SelectItem value="WEBINAR">Webinar</SelectItem>
                        <SelectItem value="HYBRID">Hybrid</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="status">Status</Label>
                    <Select
                      value={generalFormData.status}
                      onValueChange={(value) =>
                        setGeneralFormData({ ...generalFormData, status: value })
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {eventStatuses.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {/* Shown, never editable: the source is chosen when the webinar is created
                    (video-source.ts), because its Zoom webinar is made, or not, in that moment. */}
                {isWebinar(event) && (
                  <div className="space-y-2">
                    <Label htmlFor="videoSource">Video source</Label>
                    <Input
                      id="videoSource"
                      disabled
                      value={
                        readWebinarSettings(event.settings)?.source === "external"
                          ? "A partner streams from their own platform"
                          : "Our Zoom webinar"
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      Chosen when the webinar was created. It cannot be changed afterwards.
                    </p>
                  </div>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="tag">Tag</Label>
                    <Input
                      id="tag"
                      placeholder="e.g., Medical, Tech"
                      value={generalFormData.tag}
                      onChange={(e) =>
                        setGeneralFormData({ ...generalFormData, tag: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="specialty">Specialty</Label>
                    <SpecialtySelect
                      value={generalFormData.specialty}
                      onChange={(specialty) =>
                        setGeneralFormData({ ...generalFormData, specialty })
                      }
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="code">Event Code</Label>
                  <Input
                    id="code"
                    placeholder="e.g., HFC2026"
                    value={generalFormData.code}
                    onChange={(e) =>
                      setGeneralFormData({ ...generalFormData, code: e.target.value.toUpperCase() })
                    }
                    maxLength={20}
                    disabled={codeReferenced}
                  />
                  <p className="text-xs text-muted-foreground">
                    {codeReferenced
                      ? "A budget references this code, so it cannot change. Discard the budget first if the code is wrong."
                      : "Used as prefix for invoice/receipt/quote numbers (e.g., HFC2026-INV-001)"}
                  </p>
                </div>
              </FormSection>

              <FormSection
                title="Date and time"
                description="When the event runs, in its own timezone."
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="startDate">Start Date & Time</Label>
                    <Input
                      id="startDate"
                      type="datetime-local"
                      value={generalFormData.startDate}
                      onChange={(e) =>
                        setGeneralFormData({ ...generalFormData, startDate: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="endDate">End Date & Time</Label>
                    <Input
                      id="endDate"
                      type="datetime-local"
                      value={generalFormData.endDate}
                      onChange={(e) =>
                        setGeneralFormData({ ...generalFormData, endDate: e.target.value })
                      }
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="timezone">Timezone</Label>
                  <Select
                    value={generalFormData.timezone}
                    onValueChange={(value) =>
                      setGeneralFormData({ ...generalFormData, timezone: value })
                    }
                  >
                    <SelectTrigger className="w-full">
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
              </FormSection>

              <FormSection
                title="Location"
                description="Where it takes place. Shown on the public pages and in emails."
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="venue">Venue</Label>
                    <Input
                      id="venue"
                      value={generalFormData.venue}
                      onChange={(e) =>
                        setGeneralFormData({ ...generalFormData, venue: e.target.value })
                      }
                      placeholder="e.g., Convention Center"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="address">Address</Label>
                    <Input
                      id="address"
                      value={generalFormData.address}
                      onChange={(e) =>
                        setGeneralFormData({ ...generalFormData, address: e.target.value })
                      }
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="city">City</Label>
                    <Input
                      id="city"
                      value={generalFormData.city}
                      onChange={(e) =>
                        setGeneralFormData({ ...generalFormData, city: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="country">Country</Label>
                    <Input
                      id="country"
                      value={generalFormData.country}
                      onChange={(e) =>
                        setGeneralFormData({ ...generalFormData, country: e.target.value })
                      }
                    />
                  </div>
                </div>
              </FormSection>

              <FormSection
                title="Support"
                description="Who attendees write to with questions."
              >
                <div className="space-y-2">
                  <Label htmlFor="supportEmail">Support Email</Label>
                  <Input
                    id="supportEmail"
                    type="email"
                    placeholder="support@yourorganization.com"
                    value={generalFormData.supportEmail}
                    onChange={(e) =>
                      setGeneralFormData({ ...generalFormData, supportEmail: e.target.value })
                    }
                  />
                  <p className="text-xs text-muted-foreground">Shown on public registration forms for attendee inquiries</p>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="supportPhone">Support phone</Label>
                    <Input
                      id="supportPhone"
                      type="tel"
                      inputMode="tel"
                      maxLength={MAX_SUPPORT_PHONE}
                      placeholder="+971 4 000 0000"
                      value={supportContact.phone}
                      disabled={!canEditSettings}
                      onChange={(e) => setSupportContact({ ...supportContact, phone: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="supportHours">Office hours</Label>
                    <Input
                      id="supportHours"
                      maxLength={MAX_SUPPORT_HOURS}
                      placeholder="Monday to Friday, 9:00 to 18:00, Dubai time"
                      value={supportContact.hours}
                      disabled={!canEditSettings}
                      onChange={(e) => setSupportContact({ ...supportContact, hours: e.target.value })}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  The help assistant gives these, with the email, when an attendee, author or reviewer needs the event team.
                  Leave them empty to use the organisation&apos;s (Settings, Organization).
                </p>
              </FormSection>
            </CardContent>
          </Card>

          <SettingsCard
            title="Notification Settings"
            description="Which alerts reach the bell and your mobile app. Payments, check-ins and anything flagged with a warning are always sent."
            contentClassName="space-y-6"
          >
            {/* Rendered from NOTIFICATION_SETTING_KEYS so the panel and the
                server gate can never disagree about which switches exist. */}
            {NOTIFICATION_SETTING_KEYS.map((key) => (
              <div key={key} className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label>{NOTIFICATION_SETTING_LABELS[key].label}</Label>
                  <p className="text-sm text-muted-foreground">
                    {NOTIFICATION_SETTING_LABELS[key].description}
                  </p>
                </div>
                <Switch
                  checked={notificationSettings[key]}
                  onCheckedChange={(checked) =>
                    setNotificationSettings({
                      ...notificationSettings,
                      [key]: checked,
                    })
                  }
                />
              </div>
            ))}

          </SettingsCard>

          {/* One Save for the tab — see handleSaveTab. */}
          {canUpdate && (
          <div className="sticky bottom-0 -mx-1 flex justify-end border-t bg-background/95 px-1 py-4 pr-20 backdrop-blur supports-[backdrop-filter]:bg-background/80">
            <Button onClick={handleSaveTab} disabled={saving} size="lg">
              <Save className="mr-2 h-4 w-4" />
              {saving ? "Saving..." : "Save general settings"}
            </Button>
          </div>
          )}
        </TabsContent>

        {/* Registration Settings */}
        <TabsContent value="registration" className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2 mb-6">
            <Link href={`/events/${eventId}/tickets`} className="group block">
              <Card className="transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 hover:border-primary/50 cursor-pointer h-full">
                <CardContent className="p-5 flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300 shrink-0">
                    <Ticket className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-medium text-sm group-hover:text-primary transition-colors">
                      Registration Types
                    </h3>
                    <p className="text-xs text-muted-foreground">Manage ticket types and pricing</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </CardContent>
              </Card>
            </Link>
            <Link href={`/events/${eventId}/imports`} className="group block">
              <Card className="transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 hover:border-primary/50 cursor-pointer h-full">
                <CardContent className="p-5 flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-sky-50 text-sky-600 dark:bg-sky-950 dark:text-sky-300 shrink-0">
                    <History className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-medium text-sm group-hover:text-primary transition-colors">
                      Import History
                    </h3>
                    <p className="text-xs text-muted-foreground">View past imports and skipped contacts</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </CardContent>
              </Card>
            </Link>
          </div>

          <SettingsCard
            title="Registration Settings"
            description="Configure how attendees can register for your event"
            contentClassName="space-y-6"
          >
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Registration Open</Label>
                <p className="text-sm text-muted-foreground">
                  Allow new registrations for this event
                </p>
              </div>
              <Switch
                checked={registrationSettings.registrationOpen}
                onCheckedChange={(checked) =>
                  setRegistrationSettings({
                    ...registrationSettings,
                    registrationOpen: checked,
                  })
                }
              />
            </div>
            <RegistrationCloseDate
              value={registrationClosesAt}
              onChange={setRegistrationClosesAt}
              timezone={eventTimezone}
              webinar={isWebinar(event)}
            />

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Enable Waitlist</Label>
                <p className="text-sm text-muted-foreground">
                  Allow attendees to join a waitlist when tickets are sold out
                </p>
              </div>
              <Switch
                checked={registrationSettings.waitlistEnabled}
                onCheckedChange={(checked) =>
                  setRegistrationSettings({
                    ...registrationSettings,
                    waitlistEnabled: checked,
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Require Approval</Label>
                <p className="text-sm text-muted-foreground">
                  Manually approve each registration before confirming
                </p>
              </div>
              <Switch
                checked={registrationSettings.requireApproval}
                onCheckedChange={(checked) =>
                  setRegistrationSettings({
                    ...registrationSettings,
                    requireApproval: checked,
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Show Remaining Tickets</Label>
                <p className="text-sm text-muted-foreground">
                  Show &quot;N seats left&quot; on the public registration form for
                  types/tiers that have a seat limit set (Registration Types page)
                </p>
              </div>
              <Switch
                checked={registrationSettings.showRemainingTickets}
                onCheckedChange={(checked) =>
                  setRegistrationSettings({
                    ...registrationSettings,
                    showRemainingTickets: checked,
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Show in the event catalogue</Label>
                <p className="text-sm text-muted-foreground">
                  List this event on the public catalogue at /catalogue. Leave off for
                  closed or invite-only meetings. Only published events are listed.
                </p>
              </div>
              <Switch
                checked={registrationSettings.showInCatalogue}
                onCheckedChange={(checked) =>
                  setRegistrationSettings({
                    ...registrationSettings,
                    showInCatalogue: checked,
                  })
                }
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="maxAttendees">Maximum Attendees (0 = unlimited)</Label>
              <Input
                id="maxAttendees"
                type="number"
                min="0"
                value={registrationSettings.maxAttendees}
                onChange={(e) =>
                  setRegistrationSettings({
                    ...registrationSettings,
                    maxAttendees: parseInt(e.target.value) || 0,
                  })
                }
                className="w-48"
              />
              <p className="text-sm text-muted-foreground">
                Event-wide cap on in-person attendees, across all registration
                types. Public sign-ups and single manual adds are blocked once
                reached; bulk imports proceed with a warning. Virtual attendees
                and faculty never count. Cannot be set below the current
                attendee count.
              </p>
            </div>

            <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between">
                <div>
                  <Label>Group Registration</Label>
                  <p className="text-sm text-muted-foreground">
                    A company coordinator registers several people at once with
                    one payer and one consolidated invoice. Link-only — copy
                    the link below and send it to company reps (it is not
                    shown on the public register page).
                  </p>
                </div>
                <Switch
                  checked={groupSettings.enabled}
                  onCheckedChange={(checked) =>
                    setGroupSettings({ ...groupSettings, enabled: checked })
                  }
                />
              </div>
              {groupSettings.enabled && (
                <div className="space-y-3">
                  <div className="flex gap-4">
                    <div className="space-y-1">
                      <Label htmlFor="groupMinMembers">Min members</Label>
                      <Input
                        id="groupMinMembers"
                        type="number"
                        min="1"
                        max="50"
                        className="w-28"
                        value={groupSettings.minMembers}
                        onChange={(e) =>
                          setGroupSettings({
                            ...groupSettings,
                            minMembers: parseInt(e.target.value) || 1,
                          })
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="groupMaxMembers">Max members</Label>
                      <Input
                        id="groupMaxMembers"
                        type="number"
                        min="1"
                        max="50"
                        className="w-28"
                        value={groupSettings.maxMembers}
                        onChange={(e) =>
                          setGroupSettings({
                            ...groupSettings,
                            maxMembers: parseInt(e.target.value) || 1,
                          })
                        }
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Group links, one per rate</Label>
                    <GroupRateLinks eventId={eventId} slug={generalFormData.slug || eventId} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Send the link for the rate the group should pay. The
                    coordinator picks each person&apos;s registration type, and
                    people they add later get the same rate while it is on
                    sale. Sponsor links are never group links. Hard ceiling:
                    50 members per group. Save settings to apply changes.
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 p-4">
              <div className="space-y-1">
                <Label htmlFor="requiresDtcmBarcode" className="text-sm font-medium">
                  Requires DTCM barcode (Dubai events)
                </Label>
                <p className="text-xs text-muted-foreground max-w-prose">
                  Enable for Dubai (DET/DTCM) events only. Surfaces the per-registration
                  DTCM barcode field so the externally-issued codes (bulk-generated by DTCM
                  1&ndash;2 days before the event) can be imported via CSV. Does not apply to
                  Abu Dhabi, Fujairah, Al Ain, or non-UAE events. The entry/badge barcode is
                  always the system barcode &mdash; DTCM is a separate compliance code.
                </p>
              </div>
              <Switch
                id="requiresDtcmBarcode"
                checked={generalFormData.requiresDtcmBarcode}
                onCheckedChange={(checked) =>
                  setGeneralFormData({
                    ...generalFormData,
                    requiresDtcmBarcode: checked,
                  })
                }
              />
            </div>
            {/* Also shown while it holds text with DTCM off: the save checks a
                kept code's format, and a refusal must point at a visible field. */}
            {(generalFormData.requiresDtcmBarcode || generalFormData.dtcmPerformanceCode.trim() !== "") && (
              <DtcmPerformanceCodeField
                required={generalFormData.requiresDtcmBarcode}
                value={generalFormData.dtcmPerformanceCode}
                onChange={(dtcmPerformanceCode) => setGeneralFormData({ ...generalFormData, dtcmPerformanceCode })}
              />
            )}
            {/* The SAVED code, not the one being typed: the card reads DET for what is stored. */}
            {generalFormData.requiresDtcmBarcode && savedDtcm.requiresDtcmBarcode && savedDtcm.dtcmPerformanceCode && (
              <DtcmSectionsCard eventId={eventId} performanceCode={savedDtcm.dtcmPerformanceCode} />
            )}

          </SettingsCard>

          {/* Two short cards side by side on a wide screen (owner, Nov 18, 2026); each
              then stacks its description above its controls, as two columns of
              two columns would be too narrow to read. */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <SettingsCard
              title="Optional fields on the registration form"
              description="Untick a field to leave it off the forms attendees fill in: registration, the complete-registration link and their own edit page. Staff forms keep every field, and answers already given are kept."
              contentClassName="space-y-3"
              className="h-full"
              sectionClassName="xl:grid-cols-1"
            >
              {OPTIONAL_FORM_FIELDS.map((f) => (
                <div key={f.key} className="flex items-center gap-3">
                  <Checkbox
                    id={`form-field-${f.key}`}
                    checked={formFields[f.key]}
                    onCheckedChange={(checked) => setFormFields((prev) => ({ ...prev, [f.key]: checked === true }))}
                  />
                  <Label htmlFor={`form-field-${f.key}`} className="font-normal">
                    Ask for {f.label.toLowerCase()}
                  </Label>
                </div>
              ))}
            </SettingsCard>

            <SettingsCard
              title="Title, Role and Specialty on this event"
              description="What this event's forms do with the three fields your organisation asks: registration, completing a registration, group registration, the desk walk-in, and abstract and proposal sign-up. A field the organisation has switched off cannot be asked here. Staff forms keep every field, and answers already given are kept."
              className="h-full"
              sectionClassName="xl:grid-cols-1"
            >
              <EventPersonFieldChoicesEditor value={personFieldChoices} onChange={setPersonFieldChoices} disabled={!canEditSettings} />
            </SettingsCard>
          </div>

          <SettingsCard
            title={<>Tax &amp; Payment</>}
            description="Applied to quotes and invoices for this event."
          >
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="taxRate">Tax Rate (%)</Label>
                    <Input
                      id="taxRate"
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={generalFormData.taxRate}
                      onChange={(e) =>
                        setGeneralFormData({ ...generalFormData, taxRate: e.target.value })
                      }
                      placeholder="e.g. 5"
                      className="w-full"
                    />
                    <p className="text-xs text-muted-foreground">
                      Leave empty for no tax. UAE: 5%, KSA: 15%
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="taxLabel">Tax Label</Label>
                    <Input
                      id="taxLabel"
                      value={generalFormData.taxLabel}
                      onChange={(e) =>
                        setGeneralFormData({ ...generalFormData, taxLabel: e.target.value })
                      }
                      placeholder="VAT"
                      className="w-full"
                    />
                    <p className="text-xs text-muted-foreground">
                      Label shown on invoices and quotes (e.g. VAT, GST, Tax)
                    </p>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bankDetails">Bank Transfer Details</Label>
                  <textarea
                    id="bankDetails"
                    value={generalFormData.bankDetails}
                    onChange={(e) =>
                      setGeneralFormData({ ...generalFormData, bankDetails: e.target.value })
                    }
                    placeholder="Bank Name: ...&#10;Account Name: ...&#10;IBAN: ...&#10;SWIFT: ..."
                    className="flex min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                  <p className="text-xs text-muted-foreground">
                    Shown on quotes for bank transfer payments. Leave empty to hide.
                  </p>
                </div>
              </div>
          </SettingsCard>

          <SettingsCard
            title="Agenda"
            description="Controls the public agenda page for this event."
          >


              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label>Publish Agenda</Label>
                  <p className="text-sm text-muted-foreground">
                    Make the event agenda visible on the public agenda page
                  </p>
                </div>
                <Switch
                  checked={agendaSettings.agendaPublished}
                  onCheckedChange={(checked) =>
                    setAgendaSettings({
                      ...agendaSettings,
                      agendaPublished: checked,
                    })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label htmlFor="agendaTrackBorder">Coloured border on sessions</Label>
                  <p className="text-sm text-muted-foreground">
                    Each session card on the public agenda gets a border in its track&apos;s colour.
                    Off, the colour shows only as a dot beside the track name.
                  </p>
                </div>
                <Switch
                  id="agendaTrackBorder"
                  checked={agendaSettings[AGENDA_TRACK_BORDER_SETTING]}
                  onCheckedChange={(checked) =>
                    setAgendaSettings({
                      ...agendaSettings,
                      [AGENDA_TRACK_BORDER_SETTING]: checked,
                    })
                  }
                />
              </div>

              {/* Which of the organisation's session roles this event offers (Nov 18, 2026). */}
              {orgSessionRoles && (
                <div className="space-y-2">
                  <div className="space-y-0.5">
                    <Label>Session roles on this event</Label>
                    <p className="text-sm text-muted-foreground">
                      The roles offered when you put someone on a session. The list is the organisation&apos;s, in
                      Settings. Someone who already holds a role keeps it.
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {orgSessionRoles
                      .filter((r) => !r.hidden)
                      .map((r) => (
                        <label key={r.key} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={!hiddenSessionRoles.includes(r.key)}
                            onCheckedChange={(checked) =>
                              setHiddenSessionRoles((prev) =>
                                checked === true ? prev.filter((k) => k !== r.key) : [...prev, r.key],
                              )
                            }
                            aria-label={`Offer ${r.label} on this event`}
                          />
                          {r.label}
                          <span className="text-xs text-muted-foreground">
                            {r.duty === "RUNS" ? "runs the session" : "presents"}
                          </span>
                        </label>
                      ))}
                  </div>
                </div>
              )}
          </SettingsCard>

          {/* Webinars print no badges (no entry barcode, see entry-barcode-policy). */}
          {!isWebinar(event) && (
          <SettingsCard
            title="Badge"
            description="Size and position the printed badge on the A4 sheet, and choose what prints on it. Using pre-printed stock? Turn the border off and switch off anything already on the card."
          >

            {/* Controls on the left in titled groups, the real sample badge on
                the right, redrawn as the values change (Nov 27, 2026). */}
            <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_19rem]">
              <div className="min-w-0 space-y-5">
                <BadgeLastChange eventId={eventId} />
                <BadgeSection title="Size" hint="The printed badge, in millimetres. Pick your stock or type its size.">
                  <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                    <UnitField
                      id="badgeWidthMm"
                      label="Width"
                      unit="mm"
                      step="0.1"
                      value={badgeLayout.widthMm}
                      onChange={(e) => setBadgeLayout({ ...badgeLayout, widthMm: e.target.value })}
                    />
                    <UnitField
                      id="badgeHeightMm"
                      label="Height"
                      unit="mm"
                      step="0.1"
                      value={badgeLayout.heightMm}
                      onChange={(e) => setBadgeLayout({ ...badgeLayout, heightMm: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {BADGE_SIZE_PRESETS.map((preset) => (
                      <Button
                        key={preset.label}
                        type="button"
                        variant={
                          Number(badgeLayout.widthMm) === preset.widthMm && Number(badgeLayout.heightMm) === preset.heightMm
                            ? "default"
                            : "outline"
                        }
                        size="sm"
                        onClick={() =>
                          setBadgeLayout({
                            ...badgeLayout,
                            widthMm: String(preset.widthMm),
                            heightMm: String(preset.heightMm),
                          })
                        }
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </div>
                </BadgeSection>

                <BadgeSection
                  title="Position on the A4 sheet"
                  hint="Left and right sit flush to the paper edge, and most printers cannot print within about 5mm of it, so nudge the badge back in or line it up with pre-cut stock. 72 points = 1 inch; a positive nudge moves right and down."
                >
                  <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-normal text-muted-foreground">Align</Label>
                      <div className="flex gap-1">
                        {(["left", "center", "right"] as const).map((a) => (
                          <Button
                            key={a}
                            type="button"
                            variant={badgeLayout.align === a ? "default" : "outline"}
                            size="sm"
                            onClick={() => setBadgeLayout({ ...badgeLayout, align: a })}
                          >
                            {BADGE_ALIGN_LABELS[a]}
                          </Button>
                        ))}
                      </div>
                    </div>
                    <UnitField
                      id="badgeOffsetX"
                      label="Nudge right"
                      unit="pt"
                      value={badgeLayout.offsetXPt}
                      onChange={(e) => setBadgeLayout({ ...badgeLayout, offsetXPt: e.target.value })}
                    />
                    <UnitField
                      id="badgeOffsetY"
                      label="Nudge down"
                      unit="pt"
                      value={badgeLayout.offsetYPt}
                      onChange={(e) => setBadgeLayout({ ...badgeLayout, offsetYPt: e.target.value })}
                    />
                  </div>
                </BadgeSection>

                <BadgeSection
                  title="What prints on the badge"
                  hint="Organisation and country print on one line under the name, separated by a dot. Either one on its own prints on its own."
                >
                  <BadgeFieldSwitches
                    value={badgeLayout.fields}
                    onChange={(fields) => setBadgeLayout({ ...badgeLayout, fields })}
                  />
                  {/* Exhibitors (owner, Oct 20, 2026): a second set of switches for
                      anyone whose badge role is Exhibitor, e.g. organisation on and
                      no barcode, while delegates print the set above. */}
                  <label className="flex items-start gap-3 pt-2 text-sm">
                    <Switch
                      className="mt-0.5"
                      checked={!!badgeLayout.exhibitorFields}
                      onCheckedChange={(on) =>
                        setBadgeLayout({
                          ...badgeLayout,
                          exhibitorFields: on ? { ...badgeLayout.fields } : null,
                        })
                      }
                    />
                    <span>
                      Exhibitors print a different badge
                      <span className="mt-1 block text-xs text-muted-foreground">
                        For anyone whose badge role is {EXHIBITOR_BADGE_ROLE} (set on the
                        registration). Everyone else prints with the switches above. The
                        cutting border and text sizes stay the same for both.
                      </span>
                    </span>
                  </label>
                  {badgeLayout.exhibitorFields && (
                    <div className="ml-12 space-y-2">
                      <Label className="text-xs font-normal text-muted-foreground">
                        What prints on an exhibitor&apos;s badge
                      </Label>
                      <BadgeFieldSwitches
                        value={badgeLayout.exhibitorFields}
                        omit={["border"]}
                        onChange={(exhibitorFields) => setBadgeLayout({ ...badgeLayout, exhibitorFields })}
                      />
                    </div>
                  )}
                </BadgeSection>

                {/* Organiser-controlled rather than auto-fitted: a long name can
                    be one big truncated line or two smaller complete ones, and
                    only the person holding the stock knows which they want. The
                    name can never overflow into the line below: badgeNameBandH. */}
                <BadgeSection
                  title="Text sizes"
                  hint="A long name wraps to two lines if there is room and is cut with an ellipsis if not; on a standard 4x3in badge turn the name down to about 16pt to keep long names whole. Organisation and country share a line and each has its own size. The registration number prints small above the name and is not resizable."
                >
                  <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                    <UnitField
                      id="badgeFontName"
                      label="Name"
                      unit="pt"
                      min={6}
                      max={48}
                      value={badgeLayout.fontSizes.name}
                      onChange={(e) =>
                        setBadgeLayout({ ...badgeLayout, fontSizes: { ...badgeLayout.fontSizes, name: e.target.value } })
                      }
                    />
                    <UnitField
                      id="badgeFontOrganization"
                      label="Organisation"
                      unit="pt"
                      min={6}
                      max={48}
                      value={badgeLayout.fontSizes.organization}
                      onChange={(e) =>
                        setBadgeLayout({ ...badgeLayout, fontSizes: { ...badgeLayout.fontSizes, organization: e.target.value } })
                      }
                    />
                    <UnitField
                      id="badgeFontCountry"
                      label="Country"
                      unit="pt"
                      min={6}
                      max={48}
                      value={badgeLayout.fontSizes.country}
                      onChange={(e) =>
                        setBadgeLayout({ ...badgeLayout, fontSizes: { ...badgeLayout.fontSizes, country: e.target.value } })
                      }
                    />
                    <UnitField
                      id="badgeFontRole"
                      label="Role / badge type"
                      unit="pt"
                      min={6}
                      max={48}
                      value={badgeLayout.fontSizes.badgeType}
                      onChange={(e) =>
                        setBadgeLayout({ ...badgeLayout, fontSizes: { ...badgeLayout.fontSizes, badgeType: e.target.value } })
                      }
                    />
                  </div>
                </BadgeSection>

                <BadgeSection title="Barcode">
                  <BadgeBarcodeWidth
                    valueMm={badgeLayout.barcodeWidthMm}
                    fullWidthMm={ptToMm(
                      printedBarcodeWidthPt({ ...previewBadgeLayout, barcodeMaxWidthPt: null }, generalFormData.requiresDtcmBarcode),
                    )}
                    onChange={(barcodeWidthMm) => setBadgeLayout({ ...badgeLayout, barcodeWidthMm })}
                  />
                  {/* Desk staff scan the BADGE for attendance, so an unreadable
                      barcode is a queue at the door. A warning, never a block: an
                      organiser who test-prints and finds it scans knows more than
                      our constant does. `hasDtcm` is the EVENT's flag, so the
                      warning predicts the width a real badge gets. */}
                  {barcodeTooNarrow(previewBadgeLayout, generalFormData.requiresDtcmBarcode) && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                      <span className="font-medium">
                        This barcode may be too narrow to scan.
                      </span>{" "}
                      It prints about{" "}
                      {/* Rounded down, so it never reads as the 50 it is under. */}
                      {Math.floor(
                        ptToMm(
                          printedBarcodeWidthPt(previewBadgeLayout, generalFormData.requiresDtcmBarcode),
                        ),
                      )}
                      mm wide here, and desk scanners want roughly 50mm or more.{" "}
                      {narrowBarcodeAdvice(
                        // The organiser's width counts only when it is what narrows the bars.
                        printedBarcodeWidthPt(previewBadgeLayout, generalFormData.requiresDtcmBarcode) <
                          printedBarcodeWidthPt({ ...previewBadgeLayout, barcodeMaxWidthPt: null }, generalFormData.requiresDtcmBarcode),
                        // The QR beside it counts only when moving it below would widen the bars.
                        printedBarcodeWidthPt(previewBadgeLayout, generalFormData.requiresDtcmBarcode) <
                          printedBarcodeWidthPt({ ...previewBadgeLayout, barcodeArrangement: "stacked" }, generalFormData.requiresDtcmBarcode),
                      )}
                    </div>
                  )}
                  {/* Barcode vs compliance QR placement. Only bites on a
                      DTCM-flagged event; the copy says so rather than hiding the
                      control, so turning DTCM on later does not send the organiser
                      back here to discover a setting they never saw. */}
                  <div className="space-y-2 pt-2">
                    <Label>Barcode and compliance QR</Label>
                    <div className="flex gap-2">
                      {([
                        { value: "stacked" as const, label: "One below the other" },
                        { value: "side-by-side" as const, label: "Side by side" },
                      ]).map((opt) => (
                        <Button
                          key={opt.value}
                          type="button"
                          variant={badgeLayout.barcodeArrangement === opt.value ? "default" : "outline"}
                          size="sm"
                          onClick={() =>
                            setBadgeLayout({ ...badgeLayout, barcodeArrangement: opt.value })
                          }
                        >
                          {opt.label}
                        </Button>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {generalFormData.requiresDtcmBarcode
                        ? "Side by side puts both symbols on one row and frees the band underneath. It narrows the entry barcode (from about 71mm to 64mm on a standard 4in badge), so a badge that was comfortably scannable stacked may not be."
                        : "This event does not collect DTCM compliance barcodes, so only the entry barcode prints and this setting changes nothing. It applies if you turn DTCM barcodes on."}
                    </p>
                  </div>
                </BadgeSection>

                <BadgeSection title="Self-service kiosk">
                  <label className="flex items-start gap-3 text-sm">
                    <Switch
                      checked={badgeLayout.allowKioskReprint}
                      onCheckedChange={(v) => setBadgeLayout({ ...badgeLayout, allowKioskReprint: v })}
                    />
                    <span>
                      Let attendees reprint their own badge at the kiosk
                      <span className="mt-1 block text-xs text-muted-foreground">
                        Off by default: an attendee prints once, and a second copy is a
                        staffed action at the desk. Switch on for a lost-badge
                        self-service &mdash; scanning an already-checked-in badge reprints
                        it, capped at 3 per person per hour.
                      </span>
                    </span>
                  </label>
                  <BrandingImageField
                    eventId={eventId}
                    label="Kiosk background"
                    value={badgeLayout.kioskBackgroundUrl}
                    onChange={(url) => setBadgeLayout({ ...badgeLayout, kioskBackgroundUrl: url })}
                    hint="Replaces the kiosk screen with this one image: the banner is not shown, so include the event's name and branding in it, and keep the middle light and plain for the check-in prompt. 1920×1080px, under 2 MB. Leave empty for the white kiosk with the banner."
                    previewClassName="w-full h-40 object-cover"
                  />
                </BadgeSection>
              </div>

              <div className="order-first xl:order-none xl:sticky xl:top-4 xl:self-start">
                <BadgeLivePreview
                  url={badgePreviewUrl()}
                  exhibitorUrl={badgeLayout.exhibitorFields ? badgePreviewUrl("exhibitor") : undefined}
                  badge={{
                    ...resolveBadgeOrigin(previewBadgeLayout),
                    w: previewBadgeLayout.widthPt,
                    h: previewBadgeLayout.heightPt,
                  }}
                />
              </div>
            </div>
          </SettingsCard>
          )}

          {/* ONE Save for the tab. It used to carry two: the first you met
              while scrolling saved the event COLUMNS, while the switches above
              it live in the settings blob and were only saved by a second
              button at the bottom. Toggling Registration Open and pressing the
              Save you could see returned a green toast and discarded the
              change. Both halves PUT to the same endpoint, so this sends them
              together in one request. */}
          {canUpdate && (
          <div className="sticky bottom-0 -mx-1 flex justify-end border-t bg-background/95 px-1 py-4 pr-20 backdrop-blur supports-[backdrop-filter]:bg-background/80">
            <Button onClick={handleSaveTab} disabled={saving} size="lg">
              <Save className="mr-2 h-4 w-4" />
              {saving ? "Saving..." : "Save registration settings"}
            </Button>
          </div>
          )}
        </TabsContent>

        {/* Abstracts: submission windows, themes and review criteria in one
            place. Previously these lived across three surfaces - two sections
            buried at the bottom of the Registration tab plus two top-level
            tabs - so no single screen answered "how is abstract submission
            configured for this event?". */}
        <TabsContent value="abstracts" className="space-y-6">
          <SettingsCard
            title="Abstract submissions"
            description="Who may submit, when the window closes, and the limits applied to each abstract."
            contentClassName="space-y-6"
          >
            <div>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label>Allow Abstract Submissions</Label>
                    <p className="text-sm text-muted-foreground">
                      Allow speakers to submit abstracts for consideration
                    </p>
                  </div>
                  <Switch
                    checked={abstractSettings.allowAbstractSubmissions}
                    onCheckedChange={(checked) =>
                      setAbstractSettings({
                        ...abstractSettings,
                        allowAbstractSubmissions: checked,
                      })
                    }
                  />
                </div>

                {abstractSettings.allowAbstractSubmissions && (
                  <div className="space-y-2">
                    <Label htmlFor="abstractDeadline">
                      Abstract Submission Deadline{" "}
                      <span className="font-normal text-muted-foreground">
                        (event time, {tzLabel(new Date(), eventTimezone)})
                      </span>
                    </Label>
                    <Input
                      id="abstractDeadline"
                      type="datetime-local"
                      value={abstractSettings.abstractDeadline}
                      onChange={(e) =>
                        setAbstractSettings({
                          ...abstractSettings,
                          abstractDeadline: e.target.value,
                        })
                      }
                      className="w-72"
                    />
                  </div>
                )}

                {abstractSettings.allowAbstractSubmissions && (
                  <div className="space-y-4 pt-2">
                    <div>
                      <h4 className="text-sm font-medium">Submission limits</h4>
                      <p className="text-sm text-muted-foreground">
                        Applied to new submissions. Lowering a limit never invalidates
                        abstracts that already exist; they stay editable and can be
                        shortened, just not extended.
                      </p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="space-y-2">
                        <Label htmlFor="maxTitleWords">Title word limit</Label>
                        <Input
                          id="maxTitleWords"
                          type="number"
                          min={1}
                          max={TITLE_WORDS_CEILING}
                          value={abstractLimits.maxTitleWords}
                          onChange={(e) =>
                            setAbstractLimits({ ...abstractLimits, maxTitleWords: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="maxContentWords">Abstract word limit</Label>
                        <Input
                          id="maxContentWords"
                          type="number"
                          min={1}
                          max={CONTENT_WORDS_CEILING}
                          value={abstractLimits.maxContentWords}
                          onChange={(e) =>
                            setAbstractLimits({ ...abstractLimits, maxContentWords: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="maxCoAuthors">Co-authors per abstract</Label>
                        <Input
                          id="maxCoAuthors"
                          type="number"
                          min={1}
                          max={CO_AUTHORS_CEILING}
                          value={abstractLimits.maxCoAuthors}
                          onChange={(e) =>
                            setAbstractLimits({ ...abstractLimits, maxCoAuthors: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="maxAbstractsPerSubmitter">Abstracts per person</Label>
                        <Input
                          id="maxAbstractsPerSubmitter"
                          type="number"
                          min={1}
                          max={ABSTRACTS_PER_SUBMITTER_CEILING}
                          placeholder="Unlimited"
                          value={abstractLimits.maxAbstractsPerSubmitter}
                          onChange={(e) =>
                            setAbstractLimits({
                              ...abstractLimits,
                              maxAbstractsPerSubmitter: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5 pr-6">
                        <Label>Let abstract submitters pay online</Label>
                        <p className="text-sm text-muted-foreground">
                          Off by default. While it is off, a submitter sees their fee and
                          gets their quote, but no Pay Now: not in emails, not in their
                          portal, and the checkout refuses. Turn it on when you want them to
                          pay, for example once decisions are announced. It applies to
                          everyone who registered through the abstract sign-up on this
                          event.
                        </p>
                      </div>
                      <Switch
                        checked={presenterPayNow}
                        onCheckedChange={(checked) => {
                          // Turning it ON is the consequential direction, so it
                          // is confirmed. Turning it OFF just stops asking for
                          // money and needs no ceremony.
                          if (checked) setConfirmPayNowOpen(true);
                          else setPresenterPayNow(false);
                        }}
                      />
                    </div>

                    <AlertDialog open={confirmPayNowOpen} onOpenChange={setConfirmPayNowOpen}>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Let every abstract submitter pay online?</AlertDialogTitle>
                          <AlertDialogDescription asChild>
                            <div className="space-y-3 text-sm">
                              <p>
                                Every submitter on this event who still owes a fee will see
                                Pay Now in their portal straight away, and new submitters
                                will get a Pay Now link with their confirmation, before you
                                have reviewed their abstract.
                              </p>
                              <p>
                                Most conferences comp or discount the majority of presenters
                                once abstracts are accepted. Anyone who pays and is later
                                comped has to be refunded, which needs a credit note.
                              </p>
                              <p>
                                While this is off nobody is asked to pay online. Submitters
                                still get the quote, and you can record a bank transfer or
                                make a registration Complimentary at any time.
                              </p>
                            </div>
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Keep it off</AlertDialogCancel>
                          <AlertDialogAction onClick={() => setPresenterPayNow(true)}>
                            Turn on Pay Now
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>

                    <p className="text-sm text-muted-foreground">
                      <strong>Abstracts per person</strong> counts only what is in the review
                      pool: drafts are free, and a withdrawn or rejected abstract returns the
                      slot. Leave it empty for no limit. Your team can still add abstracts on
                      someone&apos;s behalf past the limit.
                    </p>
                  </div>
                )}
              </div>
            </div>

          </SettingsCard>

          <SettingsCard
            title="Session proposals"
            description="When proposals for whole sessions stop being accepted."
          >
            <div>
              <div className="space-y-2">
                <Label htmlFor="sessionProposalDeadline">
                  Session Proposal Deadline{" "}
                  <span className="font-normal text-muted-foreground">
                    (event time, {tzLabel(new Date(), eventTimezone)})
                  </span>
                </Label>
                <Input
                  id="sessionProposalDeadline"
                  type="datetime-local"
                  value={sessionProposalDeadline}
                  // "now" in the EVENT's timezone. The value is event-local,
                  // so a browser-local min would disagree with it and reject
                  // genuinely-future deadlines.
                  min={localDateTimeInTz(new Date(), eventTimezone)}
                  onChange={(e) => setSessionProposalDeadline(e.target.value)}
                  className="w-72"
                />
                <p className="text-sm text-muted-foreground">
                  Proposal sign-ups and submissions close automatically at this time. Leave
                  empty for no deadline — you can extend it any time (past dates are not
                  accepted). Your team can still add proposals after it closes.
                </p>
              </div>
            </div>
          </SettingsCard>

          <SettingsCard
            title="Travel Grant"
            description={<>Offer a travel grant to abstract authors based outside the countries you pick below &mdash; usually the one your venue is in. When on, a personal consent link rides inside the submission-confirmation email of every author recorded elsewhere. Authors in those countries receive nothing extra.</>}
          >
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Enable Travel Grant</Label>
                <p className="text-sm text-muted-foreground">
                  Applies to abstracts submitted from now on. Turn this on{" "}
                  <strong>before</strong> your call for abstracts opens, so every author is
                  covered automatically.
                </p>
              </div>
              <Switch checked={travelGrantEnabled} onCheckedChange={setTravelGrantEnabled} />
            </div>

            {travelGrantEnabled && (
              <div className="space-y-3 border-t pt-4">
                <div className="space-y-0.5">
                  <Label>
                    Countries treated as local <span className="text-destructive">*</span>
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Authors recorded in these countries are <strong>not</strong> offered a
                    grant. Usually just the one your venue is in; add more if a neighbouring
                    country is a short trip.
                  </p>
                </div>

                {travelGrantHomeCountries.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {countryNamesFor(travelGrantHomeCountries).map((name, i) => (
                      <Badge key={travelGrantHomeCountries[i]} variant="secondary" className="gap-1 pr-1">
                        {name}
                        <button
                          type="button"
                          aria-label={`Remove ${name}`}
                          className="rounded-sm p-0.5 hover:bg-muted"
                          onClick={() =>
                            setTravelGrantHomeCountries((prev) =>
                              prev.filter((c) => c !== travelGrantHomeCountries[i]),
                            )
                          }
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}

                <CountrySelect
                  value={null}
                  placeholder="Add a country"
                  onChange={(name) => {
                    // The picker hands back a display NAME; we store the ISO
                    // code, so a legacy row holding "AE" and a fresh one
                    // holding "United Arab Emirates" compare equal.
                    const code = resolveCountryCode(name);
                    if (!code) return;
                    setTravelGrantHomeCountries((prev) =>
                      prev.includes(code) ? prev : [...prev, code],
                    );
                  }}
                />

                {travelGrantHomeCountries.length === 0 && (
                  <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                    Pick at least one country, or Travel Grant stays <strong>off</strong>. With
                    none set, every recognised country would count as overseas and every author
                    would be offered a grant &mdash; so the feature refuses to run instead.
                  </p>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="travel-grant-cta">Button text</Label>
                  <Input
                    id="travel-grant-cta"
                    value={travelGrantCtaLabel}
                    maxLength={TRAVEL_GRANT_CTA_LABEL_MAX}
                    onChange={(e) => setTravelGrantCtaLabel(e.target.value)}
                    placeholder={DEFAULT_TRAVEL_GRANT_CTA_LABEL}
                  />
                  <p className="text-sm text-muted-foreground">
                    The button in the confirmation email and on the author&rsquo;s form. Leave
                    blank for &ldquo;{DEFAULT_TRAVEL_GRANT_CTA_LABEL}&rdquo;.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="travel-grant-deadline">
                    Application deadline{" "}
                    <span className="font-normal text-muted-foreground">
                      (optional, event time, {tzLabel(new Date(), eventTimezone)})
                    </span>
                  </Label>
                  <Input
                    id="travel-grant-deadline"
                    type="datetime-local"
                    value={travelGrantDeadline}
                    onChange={(e) => setTravelGrantDeadline(e.target.value)}
                    className="w-72"
                  />
                  <p className="text-sm text-muted-foreground">
                    Shown in the email and on the author&rsquo;s form. After it passes, the form
                    stops accepting answers, no new offers go out, and the console&rsquo;s send
                    buttons pause until you extend it. Leave empty for no deadline.
                  </p>
                </div>

                <p className="text-sm text-muted-foreground">
                  Write the email message and the consent-form terms under{" "}
                  <strong>Content &rarr; Abstracts</strong>. Authors whose country is blank or
                  unrecognised are <strong>not</strong> emailed, and are listed separately in the
                  Travel Grants console so you can decide by hand.
                </p>
              </div>
            )}
          </SettingsCard>

          {/*
            One Save for the whole tab (see handleSaveTab), positioned AFTER the
            last card it saves rather than inside the first. It used to sit at the
            foot of Submissions, with Travel Grant below it — so an organizer who
            switched Travel Grant on and picked their countries had the only
            button that persists them scrolled off ABOVE. Found by opening the
            page, not by reading it. Themes and Review Criteria below save
            themselves through their own APIs, so they are correctly outside this.
          */}
          {canEditSettings && (
          <div className="flex justify-end">
            <Button onClick={handleSaveSettings} disabled={saving}>
              <Save className="mr-2 h-4 w-4" />
              {saving ? "Saving..." : "Save Settings"}
            </Button>
          </div>
          )}

          <SettingsCard
            title="Abstract Themes"
            description="Define themes that submitters can tag their abstracts with."
          >
            <AbstractThemesSettings eventId={eventId} />
          </SettingsCard>

          <SettingsCard
            title="Review Criteria"
            description="Define weighted scoring criteria for abstract reviews. Weights should total 100%."
          >
            <ReviewCriteriaSettings eventId={eventId} />
          </SettingsCard>
        </TabsContent>

        {/* Branding Settings */}
        <TabsContent value="branding">
          <SettingsCard
            title="Branding Settings"
            description="Customize the appearance of your public event pages"
            contentClassName="space-y-6"
          >
            <BrandingImageField
              eventId={eventId}
              label="Banner Image (desktop)"
              value={brandingSettings.bannerImage}
              onChange={(url) =>
                setBrandingSettings({ ...brandingSettings, bannerImage: url })
              }
              hint="Shown atop your public event pages at 576px and above. Recommended ~1200×300px (the same size as the email header, so one artwork serves both). Uploads also appear in this event's Media library."
              previewClassName="w-full h-48 object-contain"
            />

            <BrandingImageField
              eventId={eventId}
              label="Mobile Banner (optional)"
              value={brandingSettings.bannerImageMobile}
              onChange={(url) =>
                setBrandingSettings({ ...brandingSettings, bannerImageMobile: url })
              }
              hint="Shown on phones (screens under 576px); the desktop banner shows at 576px and above. Recommended ~700×400px — a taller ratio keeps the heading ~200px tall and legible on mobile. Leave empty to use the desktop banner everywhere."
              previewClassName="w-full h-48 object-contain"
            />

            <div className="space-y-2">
              <Label>Custom Footer</Label>
              <TiptapEditor
                content={brandingSettings.footerHtml}
                onChange={(html) =>
                  setBrandingSettings({
                    ...brandingSettings,
                    footerHtml: html,
                  })
                }
                placeholder="Design your public event page footer..."
              />
              <p className="text-sm text-muted-foreground">
                Customize the footer shown on your public event pages. Use the toolbar for formatting or switch to source mode for raw HTML.
              </p>
            </div>

            {canEditSettings && (
            <div className="flex justify-end">
              <Button onClick={handleSaveBranding} disabled={saving}>
                <Save className="mr-2 h-4 w-4" />
                {saving ? "Saving..." : "Save Branding"}
              </Button>
            </div>
            )}
          </SettingsCard>
        </TabsContent>

        {/* Email Branding */}
        <TabsContent value="email-branding">
          <SettingsCard
            title="Email Branding"
            description="Add a header image and footer to all outgoing emails for this event"
            contentClassName="space-y-6"
          >
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="emailFromAddress">Sender Email Address</Label>
                <Input
                  id="emailFromAddress"
                  type="email"
                  value={brandingSettings.emailFromAddress}
                  onChange={(e) =>
                    setBrandingSettings({
                      ...brandingSettings,
                      emailFromAddress: e.target.value,
                    })
                  }
                  placeholder={senderDomain ? `events@${senderDomain}` : "events@yourdomain.com"}
                  aria-describedby="emailFromAddress-hint"
                />
                {brandingSettings.emailFromAddress && !isAllowedSenderAddress(brandingSettings.emailFromAddress, senderDomain) && (
                  <p className="text-sm text-destructive" role="alert">
                    Emails can only be sent from an @{senderDomain} address. Sends from this address will fail.
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="emailFromName">Sender Name</Label>
                <Input
                  id="emailFromName"
                  value={brandingSettings.emailFromName}
                  onChange={(e) =>
                    setBrandingSettings({
                      ...brandingSettings,
                      emailFromName: e.target.value,
                    })
                  }
                  placeholder="Event Name Team"
                />
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
<span id="emailFromAddress-hint">
                Override the default sender for all emails from this event.{" "}
                {senderDomain
                  ? <>The address must end in <strong>@{senderDomain}</strong>, the only domain verified for sending.</>
                  : "The address's domain must be verified for sending."}{" "}
                Leave blank to use the system default.
              </span>
            </p>

            <div className="space-y-2">
              <Label>Auto-CC Addresses</Label>
              <TagInput
                value={brandingSettings.emailCcAddresses}
                onChange={(next) =>
                  setBrandingSettings({
                    ...brandingSettings,
                    emailCcAddresses: next
                      .map((e) => e.trim().toLowerCase())
                      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)),
                  })
                }
                placeholder="ops@yourdomain.com, then Enter"
              />
              <p className="text-sm text-muted-foreground">
                These addresses are silently CC&apos;d on every email this event sends — registration confirmations, payment receipts, speaker invites, abstract status updates, bulk emails, manual single-sends. The recipient sees them. Leave empty for no auto-CC. Invalid addresses are rejected on save.
              </p>
            </div>

            <BrandingImageField
              eventId={eventId}
              label="Email Header Image"
              value={brandingSettings.emailHeaderImage}
              onChange={(url) =>
                setBrandingSettings({ ...brandingSettings, emailHeaderImage: url })
              }
              hint={
                <>
                  Top-of-email banner. <strong>Recommended size: 1200×300px</strong> (renders crisp at 600×150 on retina displays). Keep under 150KB. Renders responsive on Gmail / Outlook / Apple Mail. Uploads also appear in this event&apos;s Media library.
                </>
              }
              previewWrapClassName="max-w-[600px]"
              previewClassName="w-full h-auto object-cover"
            />

            <BrandingImageField
              eventId={eventId}
              label="Email Footer Image"
              value={brandingSettings.emailFooterImage}
              onChange={(url) =>
                setBrandingSettings({ ...brandingSettings, emailFooterImage: url })
              }
              hint={
                <>
                  Bottom-of-email logo or sign-off image. Optional. <strong>Recommended size: 1200×200px</strong> (slim footer renders at 600×100 with retina sharpness). Keep under 100KB. Same responsive treatment as the header — fits the email body width across every client. Uploads also appear in this event&apos;s Media library.
                </>
              }
              previewWrapClassName="max-w-[600px]"
              previewClassName="w-full h-auto object-cover"
            />

            <div className="space-y-2">
              <Label>Email Footer</Label>
              <TiptapEditor
                cleanPastedStyles
                fontControls
                defaultFontSize="12px"
                content={brandingSettings.emailFooterHtml}
                onChange={(html) =>
                  setBrandingSettings({
                    ...brandingSettings,
                    emailFooterHtml: html,
                  })
                }
                placeholder="Design your email footer..."
              />
              <p className="text-sm text-muted-foreground">
                Custom footer shown at the bottom of all event emails. Leave blank for the default footer.
              </p>
            </div>

            {canEditSettings && (
            <div className="flex justify-end">
              <Button onClick={handleSaveBranding} disabled={saving}>
                <Save className="mr-2 h-4 w-4" />
                {saving ? "Saving..." : "Save Email Branding"}
              </Button>
            </div>
            )}
          </SettingsCard>

          <div className="mt-6">
            <SpeakerAgreementTemplateCard eventId={eventId} />
          </div>
        </TabsContent>

        {/* Email Templates */}
        <TabsContent value="email-templates">
          <EmailTemplatesTab eventId={eventId} />
        </TabsContent>

        {/* Zoom Integration */}
        <TabsContent value="zoom">
          <ZoomSettingsCard eventId={eventId} />
        </TabsContent>

        {/* Danger Zone */}
        <TabsContent value="danger">
          <SettingsCard
            className="border-red-200"
            title="Danger Zone"
            titleClassName="text-red-600"
            description="Irreversible and destructive actions"
            contentClassName="space-y-6"
          >
            <div className="flex items-center justify-between p-4 border border-red-200 rounded-lg">
              <div>
                <h4 className="font-medium text-red-600">Delete Event</h4>
                <p className="text-sm text-muted-foreground">
                  Permanently delete this event and all its data. This action cannot be undone.
                </p>
              </div>
              {canDeleteEvent && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive">
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete Event
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently delete the event &quot;{event.name}&quot; and all
                      associated data including registrations, speakers, sessions, and
                      accommodations. Webinars still to come are removed from Zoom too; finished
                      ones stay there. This action cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={handleDeleteEvent}
                      className="bg-red-600 hover:bg-red-700"
                    >
                      Delete Event
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
              )}
            </div>
          </SettingsCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ── Email Templates Tab (inline in settings) ───────────────────────────────────

// The short list this tab shows (the most-used built-ins): the registry's
// `core` templates. The full list is under Communications, Email Templates.
const DEFAULT_SLUGS = CORE_TEMPLATE_SLUGS;

const TEMPLATE_DESCRIPTIONS: Record<string, string> = {
  "registration-confirmation": "Sent when someone registers for the event",
  "speaker-invitation": "Sent when inviting a speaker to the event",
  "speaker-agreement": "Sent with speaker agreement terms",
  "event-reminder": "Sent as a reminder before the event",
  "abstract-submission-confirmation": "Sent when a speaker submits an abstract",
  "abstract-status-update": "Sent when an abstract status changes",
  "submitter-welcome": "Sent when a submitter creates an account",
  "custom-notification": "Template for custom/ad-hoc emails",
};

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function EmailTemplatesTab({ eventId }: { eventId: string }) {
  const { data, isLoading } = useEmailTemplates(eventId);
  const createMutation = useCreateEmailTemplate(eventId);
  const canManageTemplates = useCan("templates.manage", eventId) === "allowed";

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSubject, setNewSubject] = useState("");

  const handleCreate = async () => {
    const name = newName.trim();
    const subject = newSubject.trim();
    if (!name || !subject) {
      toast.error("Name and subject are required");
      return;
    }
    const slug = slugify(name);
    if (!slug) {
      toast.error("Name must contain at least one alphanumeric character");
      return;
    }
    try {
      await createMutation.mutateAsync({
        slug,
        name,
        subject,
        htmlContent: `<h2 style="margin: 0 0 5px 0; font-size: 22px; color: #333;">${name}</h2>
  <p style="color: #6b7280; margin: 0 0 20px 0;">{{eventName}}</p>
  <p>Dear <strong>{{firstName}}</strong>,</p>
  <p>Your content here...</p>`,
        textContent: `${name}\n\nDear {{firstName}},\n\nYour content here...`,
      });
      toast.success("Template created");
      setCreateOpen(false);
      setNewName("");
      setNewSubject("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create template");
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-32 items-center justify-center">
        <ReloadingSpinner />
      </div>
    );
  }

  const templates = data?.templates || [];
  const systemTemplates = templates.filter((t: { slug: string }) => DEFAULT_SLUGS.has(t.slug));
  const customTemplates = templates.filter((t: { slug: string }) => !DEFAULT_SLUGS.has(t.slug));

  return (
    <div className="space-y-6">
      {/* Header with create button */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold">Email Templates</h3>
          <p className="text-sm text-muted-foreground">
            Customize emails sent to attendees, speakers, and reviewers. Use {"{{variables}}"} for personalization.
          </p>
        </div>
        {canManageTemplates && (
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="mr-2 h-4 w-4" />
              New Template
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>Create Email Template</DialogTitle>
              <DialogDescription>
                Create a custom email template. You can edit the content after creating it.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="tpl-name">Template Name</Label>
                <Input
                  id="tpl-name"
                  placeholder="e.g. VIP Welcome"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={100}
                />
                {newName.trim() && (
                  <p className="text-xs text-muted-foreground">
                    Slug: <code className="bg-muted px-1 rounded">{slugify(newName)}</code>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="tpl-subject">Default Subject Line</Label>
                <Input
                  id="tpl-subject"
                  placeholder="e.g. Welcome VIP - {{eventName}}"
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  className="font-mono text-sm"
                  maxLength={500}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleCreate}
                disabled={createMutation.isPending || !newName.trim() || !newSubject.trim()}
              >
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  "Create"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        )}
      </div>

      {/* System templates */}
      {systemTemplates.length > 0 && (
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">System Templates</h4>
          <div className="grid gap-3 md:grid-cols-2">
            {systemTemplates.map((template: { id: string; slug: string; name: string; subject: string; isActive: boolean; updatedAt: string }) => (
              <Link key={template.id} href={`/events/${eventId}/communications/templates/${template.id}`}>
                <Card className="transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 hover:border-primary/50 cursor-pointer h-full">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between">
                      <CardTitle className="text-sm">{template.name}</CardTitle>
                      <div className="flex items-center gap-1.5">
                        {!template.isActive && <Badge variant="secondary" className="text-xs">Disabled</Badge>}
                        <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                      </div>
                    </div>
                    <CardDescription className="text-xs">
                      {TEMPLATE_DESCRIPTIONS[template.slug] || template.slug}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-muted-foreground truncate">
                      <span className="font-medium text-foreground">Subject:</span> {template.subject}
                    </p>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Custom templates */}
      {customTemplates.length > 0 && (
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Custom Templates</h4>
          <div className="grid gap-3 md:grid-cols-2">
            {customTemplates.map((template: { id: string; slug: string; name: string; subject: string; isActive: boolean; updatedAt: string }) => (
              <Link key={template.id} href={`/events/${eventId}/communications/templates/${template.id}`}>
                <Card className="transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 hover:border-primary/50 cursor-pointer h-full border-primary/20">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between">
                      <CardTitle className="text-sm">{template.name}</CardTitle>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-xs">Custom</Badge>
                        {!template.isActive && <Badge variant="secondary" className="text-xs">Disabled</Badge>}
                        <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                      </div>
                    </div>
                    <CardDescription className="text-xs">{template.slug}</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-muted-foreground truncate">
                      <span className="font-medium text-foreground">Subject:</span> {template.subject}
                    </p>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </div>
      )}

      {templates.length === 0 && (
        <Card>
          <CardContent className="py-8 text-center">
            <Mail className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground">No email templates found. They will be created automatically.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}