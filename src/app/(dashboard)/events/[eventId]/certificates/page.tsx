"use client";

/**
 * Certificates page — v3 multi-template model (2026-06-02).
 *
 * Five tabs:
 *
 *   1. Templates  — list of CertificateTemplate rows per category
 *                   (ATTENDANCE | APPRECIATION). Each row has its own
 *                   uploaded background PDF + positioned text boxes.
 *                   Add / Edit / Delete; editing opens the canvas
 *                   drag-and-drop editor inline.
 *   2. CME / CPD  — event-level hours + accrediting bodies (read by
 *                   the `{{cmeHours}}` / `{{accreditationBody}}` tokens
 *                   on either category of template).
 *   3. Preview    — pick a template, render a draft PDF with synthetic
 *                   recipient data.
 *   4. Recipients: who is ASSIGNED each certificate and where each
 *                   person stands (survey answered, certificate sent),
 *                   with a CSV export. Being assigned is what decides who
 *                   receives a certificate (Nov 11, 2026; it replaced a
 *                   free-text tag). See certificate-recipients-panel.tsx.
 *   5. Issue:     pick a template, see who it would go to (the people
 *                   assigned it who do not hold it yet), trigger a
 *                   CertificateIssueRun. Cron worker drains PENDING runs
 *                   every minute. Run-status polling shows render + email
 *                   progress.
 *
 * Design-approval gate removed 2026-06-02 — any ADMIN/ORGANIZER can
 * issue. The PDF-overlay model makes the design tangible enough (canvas
 * + preview) that a separate sign-off step is unwarranted.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CME_HOURS_MAX, CME_HOURS_MESSAGE, isValidCmeHours } from "@/lib/certificates/cme-hours";
import dynamic from "next/dynamic";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import {
  GraduationCap,
  Plus,
  Trash2,
  Eye,
  Info,
  Mail,
  Send,
  PenLine,
  FileText,
  Loader2,
  CheckCircle2,
  XCircle,
  Pencil,
  Copy,
  Save,
  RefreshCw,
  Download,
  Sparkles,
  Users,
} from "lucide-react";
import type { CertificateTextBox } from "@/components/certificates/certificate-canvas-editor";
import { CertEmailEditorDialog } from "@/components/certificates/cert-email-editor-dialog";
import { AutoIssueAnalyticsCard } from "@/components/certificates/auto-issue-analytics-card";
import { CertificateRecipientsPanel } from "@/components/certificates/certificate-recipients-panel";
import { useCan } from "@/hooks/use-can";
import {
  SYSTEM_DEFAULT_SUBJECT_MULTI,
  SYSTEM_DEFAULT_BODY_MULTI,
  CERT_BUNDLE_COVER_TEMPLATE_SLUG,
  CERT_COVER_TEMPLATE_SLUGS,
  eventCoverFromTemplateList,
  pickSingleCoverEmail,
} from "@/lib/certificates/email-tokens";
import { useEmailTemplates, usePreviewEmailBySlug } from "@/hooks/use-api";
import { savedCoverTemplates } from "@/lib/certificates/cover-sources";

// Lazy-load the canvas editor — pdfjs-dist + react-rnd stay off the
// dashboard's first-paint critical path until the operator opens the
// editor panel for a specific template.
const CertificateCanvasEditor = dynamic(
  () =>
    import("@/components/certificates/certificate-canvas-editor").then(
      (m) => m.CertificateCanvasEditor,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-96 rounded border bg-muted/30 animate-pulse flex items-center justify-center text-sm text-muted-foreground">
        Loading canvas editor…
      </div>
    ),
  },
);

// ── Types ────────────────────────────────────────────────────────────────────

type CertCategory = "ATTENDANCE" | "APPRECIATION";

const CERT_CATEGORIES: Array<{ key: CertCategory; label: string }> = [
  { key: "ATTENDANCE", label: "Certificate of Attendance" },
  { key: "APPRECIATION", label: "Certificate of Appreciation" },
];

interface CertificateTemplate {
  id: string;
  eventId: string;
  name: string;
  category: CertCategory;
  backgroundPdfUrl: string | null;
  textBoxes: CertificateTextBox[];
  sortOrder: number;
  /** Role/designation ({{role}} token) — e.g. "Speaker", "Moderator". */
  role: string | null;
  /** Static per-template CME hours ({{cmeHours}}, overrides event-level). */
  cmeHours: number | null;
  /** Survey-gated auto-issue: send this template automatically to the people
   *  assigned it once they answer the certificate survey. */
  autoIssueOnSurvey: boolean;
  createdAt: string;
  updatedAt: string;
  /** `assignments` = the people assigned this template: who receives it. */
  _count?: { issuedCertificates: number; issueRuns: number; assignments?: number };
}

const ACCREDITOR_BODIES = ["DHA", "DOH", "SCFHS", "EACCME", "ACCME", "OTHER"] as const;
type AccreditorBody = (typeof ACCREDITOR_BODIES)[number];
type AccreditorBodyOrEmpty = AccreditorBody | "";

interface AccreditationRow {
  body: AccreditorBodyOrEmpty;
  reference: string;
  hours?: number;
  officialStatement?: string;
  /** Free-text accreditor name — drives {{accreditationName}}. Required in
   *  practice whenever body is OTHER, since that enum value renders as the
   *  unusable literal "The Accrediting Body". */
  name?: string;
}

interface SettingsResponse {
  cmeHours: number | null;
  accreditations: AccreditationRow[];
}

/** Merged multi-template eligibility (bundle model) — one row per PERSON
 *  with the subset of selected templates they qualify for. */
interface MultiEligibilityResp {
  peopleCount: number;
  perTemplate: Array<{
    templateId: string;
    templateName: string;
    category: CertCategory;
    /** People this run would issue the template to. */
    count: number;
    /** Everyone assigned it, including those who already hold it. */
    assigned: number;
  }>;
  sample: Array<{
    registrationId: string | null;
    speakerId: string | null;
    recipientName: string;
    recipientEmail: string | null;
    templateIds: string[];
  }>;
  sampleCap: number;
  truncated: boolean;
}

interface RunResp {
  runId: string;
  type: CertCategory;
  status:
    | "PENDING"
    | "RENDERING"
    | "AWAITING_REVIEW"
    | "SENDING"
    | "COMPLETED"
    | "FAILED"
    | "CANCELLED";
  totalCount: number;
  renderedCount: number;
  emailedCount: number;
  failedCount: number;
  progressPct: number;
  triggeredAt: string;
  rendererFinishedAt: string | null;
  emailerFinishedAt: string | null;
  lastTickAt: string | null;
  errors: unknown;
  sampleItems: Array<{
    id: string;
    recipientName: string;
    recipientEmail: string | null;
    renderedAt: string | null;
    emailedAt: string | null;
    errorPhase: string | null;
    errorMessage: string | null;
    issuedCertificateId: string | null;
    /** URL to the rendered PDF — populated once the item passes RENDER.
     *  Click-to-view opens it inline in a new tab (the /uploads/[...path]
     *  route now serves application/pdf MIME so it inlines instead of
     *  downloading). */
    pdfUrl: string | null;
    /** Cert serial — useful as a stable label next to View. */
    serial: string | null;
  }>;
  /** ALL failed items on this run (not capped). Operator uses this to
   *  decide whether to retry or accept the partial run. */
  failedItems?: Array<{
    id: string;
    recipientName: string;
    recipientEmail: string | null;
    errorPhase: string | null;
    errorMessage: string | null;
    renderedAt: string | null;
    emailedAt: string | null;
    issuedCertificateId: string | null;
  }>;
}

// ── Page component ───────────────────────────────────────────────────────────

export default function CertificatesPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const queryClient = useQueryClient();

  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [createDialog, setCreateDialog] = useState<{ open: boolean; category: CertCategory }>({
    open: false,
    category: "ATTENDANCE",
  });
  // Preview-dialog state. Driven from the canvas-editor card now —
  // the separate Preview tab was removed since operators want the
  // 'render a draft PDF with synthetic data' right next to the edit
  // surface (saves a tab switch per iteration). The bust counter
  // forces a fresh iframe load when the operator clicks Re-render
  // after tweaking the template.
  const [previewDialogOpen, setPreviewDialogOpen] = useState(false);
  const [previewBust, setPreviewBust] = useState(0);
  // Bundle model (2026-07-09): multi-select 1..3 templates. Each template
  // goes to the people ASSIGNED it, and per-template pools merge per PERSON so
  // one email carries every cert a person earns.
  const [issueTemplateIds, setIssueTemplateIds] = useState<string[]>([]);
  // Email-editor dialog state. The Issue button opens this; on Confirm
  // the issueMutation fires with the dialog-confirmed subject + body.
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [activeRunIds, setActiveRunIds] = useState<Record<string, string>>({});
  // Bulk "resend latest version to everyone" confirm dialog (re-render each
  // already-issued cert for the selected template from the CURRENT template +
  // re-email). Distinct from Issue (which mints NEW certs for the people
  // assigned the template); reissue targets people who ALREADY hold the cert.
  const [reissueDialogOpen, setReissueDialogOpen] = useState(false);
  // The tab shown, and the certificate the Recipients tab is filtered to: a
  // template's "See recipients" link sets both.
  const [activeTab, setActiveTab] = useState("templates");
  const [recipientsTemplate, setRecipientsTemplate] = useState("all");
  // How the Recipients list opens: "ASSIGNED" when reached from a template's
  // "N assigned" link (those people, not everyone at the event), else everyone.
  const [recipientsStatus, setRecipientsStatus] = useState<"all" | "ASSIGNED">("all");
  const canManageRecipients = useCan("certificates.templates.manage", eventId) === "allowed";
  // Turning "send automatically" on for a template whose assigned people have
  // already answered the survey would email them at once: the server refuses
  // with CONFIRM_SEND_NOW and this holds the count while the person decides.
  const [autoIssueConfirm, setAutoIssueConfirm] = useState<{
    templateId: string;
    name: string;
    sendNow: number;
    /** The server's sentence: how many, to how many people, which certificates. */
    message: string;
  } | null>(null);

  // ── Settings (CME) ────────────────────────────────────────────────────────
  const settingsQuery = useQuery<SettingsResponse>({
    queryKey: ["cert-settings", eventId],
    queryFn: async () => {
      const res = await fetch(`/api/events/${eventId}/certificates/settings`);
      if (!res.ok) throw new Error(`Failed to load settings (${res.status})`);
      return (await res.json()) as SettingsResponse;
    },
  });

  // React 19 "store info from previous renders" pattern: track the
  // server data we last seeded draft from. Compare by structural
  // equality (JSON.stringify) NOT object reference — React Query's
  // refetchOnWindowFocus returns a fresh object on every refetch even
  // when JSON content is identical. Comparing by reference would blow
  // away an organizer's unsaved CME edits the moment they tab back to
  // the page.
  const [draftSettings, setDraftSettings] = useState<SettingsResponse | null>(null);
  const [seedSerialized, setSeedSerialized] = useState<string | null>(null);
  if (settingsQuery.data) {
    const nextSerialized = JSON.stringify(settingsQuery.data);
    if (nextSerialized !== seedSerialized) {
      setSeedSerialized(nextSerialized);
      // Only overwrite the draft on the FIRST load (no prior seed) or
      // when the user explicitly saved (the save mutation's onSuccess
      // sets draft + cache + we'll see a fresh serialization on next
      // render but draft already matches). If the user has unsaved
      // edits AND the server data drifts (rare — concurrent edit),
      // preserve the draft to avoid silent data loss.
      if (seedSerialized === null || draftSettings === null) {
        setDraftSettings(settingsQuery.data);
      }
    }
  }
  const editableSettings = draftSettings ?? settingsQuery.data ?? null;
  const settingsDirty = useMemo(() => {
    if (!draftSettings || !settingsQuery.data) return false;
    return JSON.stringify(draftSettings) !== JSON.stringify(settingsQuery.data);
  }, [draftSettings, settingsQuery.data]);

  const saveSettingsMutation = useMutation({
    mutationFn: async (body: SettingsResponse) => {
      // Said here in words, before the request: the server refuses a third
      // decimal too, but its answer reaches this toast only as "Invalid input".
      // Only the rows that are sent: a blank row is dropped below, so a number left in it
      // must not block the save (review of b2e1f3dd).
      const sent = body.accreditations.filter((a) => a.body !== "" && a.reference.trim().length > 0);
      const hours = [body.cmeHours, ...sent.map((a) => a.hours)];
      if (hours.some((h) => h != null && !isValidCmeHours(h))) throw new Error(CME_HOURS_MESSAGE);
      const res = await fetch(`/api/events/${eventId}/certificates/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cmeHours: body.cmeHours,
          accreditations: sent
            .map((a) => ({
              body: a.body as AccreditorBody,
              reference: a.reference.trim(),
              hours: a.hours,
              officialStatement: a.officialStatement?.trim() || undefined,
              // Must be sent explicitly — this mapper whitelists fields, so a
              // new input that isn't listed here is a dead write: the UI saves
              // "successfully" and the value silently reverts on refetch.
              name: a.name?.trim() || undefined,
            })),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || `Save failed (${res.status})`);
      }
      return (await res.json()) as SettingsResponse;
    },
    onSuccess: (data) => {
      setDraftSettings(data);
      queryClient.setQueryData(["cert-settings", eventId], data);
      toast.success("CME settings saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function patchDraftSettings(patch: Partial<SettingsResponse>) {
    setDraftSettings((cur) => ({ ...(cur ?? settingsQuery.data!), ...patch }));
  }

  // ── Templates ────────────────────────────────────────────────────────────
  const templatesQuery = useQuery<{ templates: CertificateTemplate[] }>({
    queryKey: ["cert-templates", eventId],
    queryFn: async () => {
      const res = await fetch(`/api/events/${eventId}/certificates/templates`);
      if (!res.ok) throw new Error(`Failed to load templates (${res.status})`);
      return (await res.json()) as { templates: CertificateTemplate[] };
    },
  });
  const templates = templatesQuery.data?.templates ?? [];
  const templatesByCategory: Record<CertCategory, CertificateTemplate[]> = {
    ATTENDANCE: templates.filter((t) => t.category === "ATTENDANCE"),
    APPRECIATION: templates.filter((t) => t.category === "APPRECIATION"),
  };

  // The event's editable cover emails (Communications → Email Templates) —
  // pre-fill the Issue dialog so the operator starts from the same wording
  // the senders resolve: the bundle template for multi-template runs, the
  // category template for one.
  const emailTemplatesQuery = useEmailTemplates(eventId);
  const coverPreviewMutation = usePreviewEmailBySlug(eventId);
  // A run opened from the lists (View, Resume) shows in the Issue card, which
  // sits ABOVE them: without bringing it into view the click would seem to do
  // nothing from far down a long history (review of f85246d3f).
  const issueCardRef = useRef<HTMLDivElement>(null);
  const showIssueCard = () => issueCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  const emailTemplateRows = emailTemplatesQuery.data?.templates as
    | Array<{ slug: string; name: string; subject: string; htmlContent: string; isActive: boolean }>
    | undefined;
  // Until the list arrives the dialog would pre-fill with the built-in text,
  // and a manual run freezes whatever the dialog showed (review M2), so the
  // button that opens it waits. A failed load says so in the dialog instead.
  const coverTemplatesLoading = emailTemplatesQuery.isPending;
  const coverTemplatesNotice = emailTemplatesQuery.isError
    ? " The event's Email Templates could not be loaded, so this shows the built-in wording."
    : "";
  const bundleCoverTemplate = eventCoverFromTemplateList(emailTemplateRows, CERT_BUNDLE_COVER_TEMPLATE_SLUG);
  const eventCoverFor = (category: CertCategory) =>
    eventCoverFromTemplateList(emailTemplateRows, CERT_COVER_TEMPLATE_SLUGS[category]);

  const createTemplateMutation = useMutation({
    mutationFn: async (vars: { name: string; category: CertCategory }) => {
      const res = await fetch(`/api/events/${eventId}/certificates/templates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(vars),
      });
      const json = (await res.json().catch(() => ({}))) as {
        template?: CertificateTemplate;
        error?: string;
      };
      if (!res.ok || !json.template) throw new Error(json.error ?? `Create failed (${res.status})`);
      return json.template;
    },
    onSuccess: (template) => {
      queryClient.invalidateQueries({ queryKey: ["cert-templates", eventId] });
      // Everything else that lists certificates: the Assign dialog, the person
      // card, and the Recipients list, which has a column per certificate.
      queryClient.invalidateQueries({ queryKey: ["events", eventId, "certificates"] });
      setEditingTemplateId(template.id);
      toast.success(`Created "${template.name}"`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateTemplateMutation = useMutation({
    mutationFn: async (vars: {
      templateId: string;
      patch: {
        name?: string;
        backgroundPdfUrl?: string | null;
        textBoxes?: CertificateTextBox[];
        role?: string | null;
        cmeHours?: number | null;
      };
    }) => {
      const res = await fetch(
        `/api/events/${eventId}/certificates/templates/${vars.templateId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(vars.patch),
        },
      );
      const json = (await res.json().catch(() => ({}))) as {
        template?: CertificateTemplate;
        error?: string;
      };
      if (!res.ok || !json.template) throw new Error(json.error ?? `Update failed (${res.status})`);
      return json.template;
    },
    onSuccess: (template) => {
      // Optimistic patch — surgically replace the row in cache so the
      // canvas state stays in sync without a full refetch + remount.
      queryClient.setQueryData<{ templates: CertificateTemplate[] }>(
        ["cert-templates", eventId],
        (cur) =>
          cur
            ? {
                templates: cur.templates.map((t) =>
                  t.id === template.id ? { ...t, ...template } : t,
                ),
              }
            : cur,
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Duplicate clones the row + copies the background PDF on disk so the
  // clone is fully independent — editing one doesn't affect the other.
  // Lands at sortOrder = max+1 within the same category, name appended
  // with " (copy)". Server returns the new row; we just invalidate the
  // templates list so the clone shows up at the end of the category
  // group on the next render.
  const duplicateTemplateMutation = useMutation({
    mutationFn: async (templateId: string) => {
      const res = await fetch(
        `/api/events/${eventId}/certificates/templates/${templateId}/duplicate`,
        { method: "POST" },
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
        };
        if (err.code === "BACKGROUND_PDF_MISSING") {
          throw new Error(
            "Source template's background PDF could not be read (it may be on a different machine). Re-upload the background on the source template before duplicating.",
          );
        }
        throw new Error(err.error ?? `Duplicate failed (${res.status})`);
      }
      return (await res.json()) as {
        template: { id: string; name: string };
        autoIssuePaused?: boolean;
      };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["cert-templates", eventId] });
      // Everything else that lists certificates: the Assign dialog, the person
      // card, and the Recipients list, which has a column per certificate.
      queryClient.invalidateQueries({ queryKey: ["events", eventId, "certificates"] });
      // The clone deliberately starts with survey auto-issue OFF and with
      // nobody assigned. Surface that so the operator knows to assign people
      // and re-enable it, rather than discovering the copy silently never
      // auto-issues.
      if (data.autoIssuePaused) {
        toast.warning(
          `Duplicated as "${data.template.name}". Nobody is assigned the copy and its automatic sending is OFF: assign people and turn it back on when the variant is ready.`,
        );
      } else {
        toast.success(`Duplicated as "${data.template.name}"`);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Creates a ready-made template: generated background + pre-positioned,
  // fully tokenized text boxes. The organizer edits it, or duplicates it to
  // spin role variants. Opens the editor on success so the first thing they
  // see is their own certificate, not an empty canvas.
  const starterTemplateMutation = useMutation({
    mutationFn: async (category: CertCategory) => {
      const res = await fetch(`/api/events/${eventId}/certificates/templates/starter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        template?: CertificateTemplate;
        omittedSections?: { venue: boolean; accreditation: boolean; cmeHours: boolean };
        error?: string;
      };
      if (!res.ok || !json.template) {
        throw new Error(json.error ?? `Could not create the standard template (${res.status})`);
      }
      // Return a fresh object so `template` is non-optional downstream —
      // narrowing `json.template` above doesn't narrow `json` itself.
      return { template: json.template, omittedSections: json.omittedSections };
    },
    onSuccess: ({ template, omittedSections }) => {
      queryClient.invalidateQueries({ queryKey: ["cert-templates", eventId] });
      // Everything else that lists certificates: the Assign dialog, the person
      // card, and the Recipients list, which has a column per certificate.
      queryClient.invalidateQueries({ queryKey: ["events", eventId, "certificates"] });
      setEditingTemplateId(template.id);
      // The starter adapts to the event's configuration, so say what it left
      // out rather than letting the organizer wonder where the CME lines went.
      const omitted = [
        omittedSections?.accreditation ? "accreditation lines" : null,
        omittedSections?.cmeHours ? "CME hours" : null,
        omittedSections?.venue ? "the venue line" : null,
      ].filter(Boolean) as string[];
      if (omitted.length > 0) {
        toast.success(`Created "${template.name}"`, {
          description: `Skipped ${omitted.join(", ")} — not configured on this event yet. Set them up in the CME/CPD tab and add the lines, or leave them off.`,
        });
      } else {
        toast.success(`Created "${template.name}" — edit the wording or duplicate it for other roles.`);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: async (templateId: string) => {
      const res = await fetch(
        `/api/events/${eventId}/certificates/templates/${templateId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
          issuedCount?: number;
          runCount?: number;
        };
        if (err.code === "TEMPLATE_HAS_HISTORY") {
          throw new Error(
            `Cannot delete — ${err.issuedCount ?? 0} certs issued + ${err.runCount ?? 0} runs reference this template. Audit trail must stay intact.`,
          );
        }
        throw new Error(err.error ?? `Delete failed (${res.status})`);
      }
      return templateId;
    },
    onSuccess: (templateId) => {
      queryClient.invalidateQueries({ queryKey: ["cert-templates", eventId] });
      // Everything else that lists certificates: the Assign dialog, the person
      // card, and the Recipients list, which has a column per certificate.
      queryClient.invalidateQueries({ queryKey: ["events", eventId, "certificates"] });
      if (editingTemplateId === templateId) setEditingTemplateId(null);
      setIssueTemplateIds((cur) => cur.filter((id) => id !== templateId));
      toast.success("Template deleted");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // ── Eligibility + run polling for Issue tab ───────────────────────────────
  // The eligibility endpoint answers "who would this run send to": for each
  // selected template, the people assigned it who do not hold it yet, merged
  // per person, with a sample so the operator sees who gets what before
  // clicking Issue. Re-fetched when the selection changes.
  // All runs list — both non-terminal (in progress) AND terminal (sent
  // / cancelled / failed). The page's `activeRunIds` state is React-
  // only (lost on refresh) so without this server-backed list, in-
  // progress runs become invisible after a refresh AND historical
  // runs become invisible entirely. Client-side partition into two
  // groups so the panel can render 'Runs in progress' (active) above
  // 'Run history' (terminal) with different polling cadences baked
  // into the same fetch.
  //
  // Polling: 4s while any active run exists (counter changes mid-tick),
  // stops when only terminal rows remain (they don't change). Manual
  // refetch fires after every state-transition mutation (issue, send,
  // cancel, retry) via queryClient.invalidateQueries.
  const allRunsQuery = useQuery<{
    runs: Array<{
      id: string;
      type: CertCategory;
      status: RunResp["status"];
      totalCount: number;
      renderedCount: number;
      emailedCount: number;
      failedCount: number;
      triggeredAt: string;
      rendererFinishedAt: string | null;
      emailerFinishedAt: string | null;
      certificateTemplate: { id: string; name: string } | null;
      /** Bundle-model runs (2+ templates) — certificateTemplate is null
       *  and the templates are listed here. */
      templateIds: string[];
    }>;
  }>({
    queryKey: ["cert-runs-all", eventId],
    queryFn: async () => {
      const res = await fetch(`/api/events/${eventId}/certificates/runs?status=all`);
      if (!res.ok) throw new Error(`Runs query failed (${res.status})`);
      return res.json();
    },
    refetchInterval: (q) => {
      // Poll only while at least one active run is in flight.
      const hasActive = q.state.data?.runs.some((r) =>
        ["PENDING", "RENDERING", "AWAITING_REVIEW", "SENDING"].includes(r.status),
      );
      return hasActive ? 4000 : false;
    },
  });

  const allRunsList = allRunsQuery.data?.runs ?? [];
  const ACTIVE_STATUSES = ["PENDING", "RENDERING", "AWAITING_REVIEW", "SENDING"] as const;
  const activeRuns = allRunsList.filter((r) =>
    (ACTIVE_STATUSES as readonly string[]).includes(r.status),
  );
  const historyRuns = allRunsList.filter(
    (r) => !(ACTIVE_STATUSES as readonly string[]).includes(r.status),
  );

  const eligibilityQuery = useQuery<MultiEligibilityResp>({
    queryKey: ["cert-eligibility", eventId, [...issueTemplateIds].sort().join(",")],
    queryFn: async () => {
      const params = new URLSearchParams({ templateIds: issueTemplateIds.join(",") });
      const res = await fetch(
        `/api/events/${eventId}/certificates/eligible?${params.toString()}`,
      );
      if (!res.ok) throw new Error(`Eligibility query failed (${res.status})`);
      return (await res.json()) as MultiEligibilityResp;
    },
    enabled: issueTemplateIds.length > 0,
    staleTime: 30_000,
  });

  // The run panel anchors on the FIRST selected template (issue success
  // seeds activeRunIds under every selected id, so any of them resolves).
  const primaryIssueTemplateId = issueTemplateIds[0] ?? null;
  const activeRunId = primaryIssueTemplateId ? activeRunIds[primaryIssueTemplateId] ?? null : null;
  const runQuery = useQuery<RunResp>({
    queryKey: ["cert-run", eventId, activeRunId],
    queryFn: async () => {
      const res = await fetch(
        `/api/events/${eventId}/certificates/runs/${activeRunId}`,
      );
      if (!res.ok) throw new Error(`Run poll failed (${res.status})`);
      return (await res.json()) as RunResp;
    },
    enabled: !!activeRunId,
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      if (!status) return 4000;
      if (["COMPLETED", "FAILED", "CANCELLED"].includes(status)) return false;
      return 4000;
    },
  });

  const issueMutation = useMutation({
    mutationFn: async (vars: {
      templateIds: string[];
      emailSubject: string;
      emailBody: string;
    }) => {
      const res = await fetch(`/api/events/${eventId}/certificates/issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(vars),
      });
      const json = (await res.json().catch(() => ({}))) as {
        runId?: string;
        totalCount?: number;
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        const err = new Error(json.error ?? `Issue failed (${res.status})`);
        (err as Error & { runId?: string }).runId = json.runId;
        throw err;
      }
      return json as { runId: string; totalCount: number };
    },
    onSuccess: (data) => {
      // Seed the run id under EVERY selected template so the run panel +
      // per-row highlighting resolve regardless of which id anchors.
      setActiveRunIds((cur) => ({
        ...cur,
        ...Object.fromEntries(issueTemplateIds.map((id) => [id, data.runId])),
      }));
      // Refresh the in-progress + history lists so the new run
      // appears immediately (otherwise the polling-on-active loop
      // hasn't started yet for a freshly-created run).
      queryClient.invalidateQueries({ queryKey: ["cert-runs-all", eventId] });
      toast.success(`Issuing certificates to ${data.totalCount} people — issuing starts within ~90 seconds.`);
    },
    onError: (e: Error & { runId?: string }) => {
      if (e.runId && issueTemplateIds.length > 0) {
        const runId = e.runId;
        setActiveRunIds((cur) => ({
          ...cur,
          ...Object.fromEntries(issueTemplateIds.map((id) => [id, runId])),
        }));
        toast(e.message);
      } else {
        toast.error(e.message);
      }
    },
  });

  // Bulk reissue — re-render + resend the LATEST version to everyone who
  // already holds this template's cert. Creates a `reissue` run the worker
  // drains; we seed activeRunIds so the existing per-template run panel shows
  // its progress (reissue runs go PENDING → SENDING → COMPLETED). Handles the
  // 409 REISSUE_IN_PROGRESS (adopt the in-flight run) + 422 NO_CERTS cases.
  const bulkReissueMutation = useMutation({
    mutationFn: async (templateId: string) => {
      const res = await fetch(`/api/events/${eventId}/certificates/bulk-reissue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        runId?: string;
        totalCount?: number;
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        const err = new Error(json.error ?? `Resend failed (${res.status})`) as Error & {
          runId?: string;
          code?: string;
        };
        err.runId = json.runId;
        err.code = json.code;
        throw err;
      }
      return json as { ok: true; runId: string; totalCount: number };
    },
    onSuccess: (data, templateId) => {
      setActiveRunIds((cur) => ({ ...cur, [templateId]: data.runId }));
      queryClient.invalidateQueries({ queryKey: ["cert-runs-all", eventId] });
      setReissueDialogOpen(false);
      toast.success(
        `Re-sending the latest version to ${data.totalCount} recipient${data.totalCount === 1 ? "" : "s"} — issuing starts within ~90 seconds.`,
      );
    },
    onError: (e: Error & { runId?: string; code?: string }, templateId) => {
      // A resend is already running for this template — adopt it so the
      // operator sees its progress instead of a dead-end error.
      if (e.code === "REISSUE_IN_PROGRESS" && e.runId) {
        setActiveRunIds((cur) => ({ ...cur, [templateId]: e.runId! }));
        setReissueDialogOpen(false);
        toast(e.message);
        return;
      }
      toast.error(e.message);
    },
  });

  const sendMutation = useMutation({
    mutationFn: async (runId: string) => {
      const res = await fetch(`/api/events/${eventId}/certificates/runs/${runId}/send`, {
        method: "POST",
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error ?? `Send failed (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      toast.success("Emails are being sent — progress will update below.");
      queryClient.invalidateQueries({ queryKey: ["cert-run", eventId, activeRunId] });
      queryClient.invalidateQueries({ queryKey: ["cert-runs-all", eventId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const cancelMutation = useMutation({
    mutationFn: async (runId: string) => {
      const res = await fetch(`/api/events/${eventId}/certificates/runs/${runId}/cancel`, {
        method: "POST",
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error ?? `Cancel failed (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      toast.success("Run cancelled.");
      queryClient.invalidateQueries({ queryKey: ["cert-run", eventId, activeRunId] });
      queryClient.invalidateQueries({ queryKey: ["cert-runs-all", eventId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Retry failed items. Resets the items + bumps run status back into
  // the appropriate phase so the cron picks them up next tick. Endpoint
  // is idempotent + returns the split (render vs email reset counts).
  const retryFailedMutation = useMutation({
    mutationFn: async (runId: string) => {
      const res = await fetch(
        `/api/events/${eventId}/certificates/runs/${runId}/retry-failed`,
        { method: "POST" },
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        retried?: number;
        renderFailedReset?: number;
        emailFailedReset?: number;
        nextStatus?: string;
        error?: string;
        code?: string;
        currentStatus?: string;
      };
      if (!res.ok) {
        if (json.code === "RUN_BUSY") {
          throw new Error(
            `Run is currently ${json.currentStatus}. Wait for the active phase to finish before retrying.`,
          );
        }
        throw new Error(json.error ?? `Retry failed (${res.status})`);
      }
      return json;
    },
    onSuccess: (json) => {
      const retried = json.retried ?? 0;
      if (retried === 0) {
        toast(json.error ?? "No failed items to retry.");
      } else {
        const bits: string[] = [];
        if (json.renderFailedReset) bits.push(`${json.renderFailedReset} render`);
        if (json.emailFailedReset) bits.push(`${json.emailFailedReset} email`);
        toast.success(
          `Retrying ${retried} failed ${retried === 1 ? "item" : "items"}` +
            (bits.length ? ` (${bits.join(" + ")}) — run resumed at ${json.nextStatus}` : ""),
        );
      }
      queryClient.invalidateQueries({ queryKey: ["cert-run", eventId, activeRunId] });
      queryClient.invalidateQueries({ queryKey: ["cert-runs-all", eventId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Local UI state — whether the failures detail panel is expanded.
  // Resets per run so a fresh run opens collapsed.
  const [failuresExpanded, setFailuresExpanded] = useState(false);

  // ── Accreditation helpers ─────────────────────────────────────────────────
  function addAccreditation() {
    if (!editableSettings) return;
    patchDraftSettings({
      accreditations: [...editableSettings.accreditations, { body: "", reference: "" }],
    });
  }
  function removeAccreditation(idx: number) {
    if (!editableSettings) return;
    patchDraftSettings({
      accreditations: editableSettings.accreditations.filter((_, i) => i !== idx),
    });
  }
  function updateAccreditation(idx: number, patch: Partial<AccreditationRow>) {
    if (!editableSettings) return;
    patchDraftSettings({
      accreditations: editableSettings.accreditations.map((a, i) =>
        i === idx ? { ...a, ...patch } : a,
      ),
    });
  }

  const editingTemplate = editingTemplateId
    ? templates.find((t) => t.id === editingTemplateId) ?? null
    : null;

  // The "send automatically when the survey is answered" switch. Its own
  // mutation, not updateTemplateMutation: a refusal here is not an error but
  // a question (409 CONFIRM_SEND_NOW with the number of certificates that
  // would go out at once), answered in the dialog further down.
  const autoIssueMutation = useMutation({
    // confirmSendNow: the count the person agreed to; the server asks again if it has grown.
    mutationFn: async (vars: { templateId: string; name: string; enabled: boolean; confirmSendNow?: number }) => {
      const res = await fetch(`/api/events/${eventId}/certificates/templates/${vars.templateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoIssueOnSurvey: vars.enabled, confirmSendNow: vars.confirmSendNow }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        template?: CertificateTemplate;
        error?: string;
        code?: string;
        sendNow?: number;
      };
      if (res.status === 409 && json.code === "CONFIRM_SEND_NOW") {
        return { kind: "confirm" as const, sendNow: json.sendNow ?? 0, message: json.error ?? "", vars };
      }
      if (!res.ok || !json.template) throw new Error(json.error ?? `Update failed (${res.status})`);
      return { kind: "saved" as const, template: json.template, vars };
    },
    onSuccess: (result) => {
      if (result.kind === "confirm") {
        setAutoIssueConfirm({
          templateId: result.vars.templateId,
          name: result.vars.name,
          sendNow: result.sendNow,
          message: result.message,
        });
        return;
      }
      setAutoIssueConfirm(null);
      queryClient.setQueryData<{ templates: CertificateTemplate[] }>(["cert-templates", eventId], (cur) =>
        cur
          ? { templates: cur.templates.map((t) => (t.id === result.template.id ? { ...t, ...result.template } : t)) }
          : cur,
      );
      queryClient.invalidateQueries({ queryKey: ["events", eventId, "certificates"] });
      queryClient.invalidateQueries({ queryKey: ["cert-auto-issue-analytics", eventId] });
      if (result.vars.enabled && result.vars.confirmSendNow) {
        toast.success(`"${result.vars.name}" now sends automatically. The certificates owed are on their way.`);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function openRecipients(templateId: string) {
    setRecipientsTemplate(templateId);
    setRecipientsStatus("ASSIGNED");
    setActiveTab("recipients");
  }

  /** A tab chosen by hand: Recipients then opens on everyone, not on a link's narrowed view. */
  function changeTab(tab: string) {
    setRecipientsStatus("all");
    setActiveTab(tab);
  }

  // Debounced PATCH for the canvas editor. Per the review's B3: the
  // editor emits onChange on every keystroke / drag pixel / color
  // picker tick — a 5-character textbox content edit produced 5
  // PATCHes against a JSON column. Strategy:
  //   1. Update the React Query cache OPTIMISTICALLY on every onChange
  //      so the editor visuals stay snappy + the user sees their text
  //      land instantly.
  //   2. Coalesce the patch fields into a single pending payload.
  //   3. Fire ONE PATCH at most every 400ms (or on the next mount of
  //      a different template / unmount of the editor).
  const pendingPatchRef = useRef<{
    backgroundPdfUrl?: string | null;
    textBoxes?: CertificateTextBox[];
  } | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushPatch = useCallback(
    (templateId: string) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const pending = pendingPatchRef.current;
      pendingPatchRef.current = null;
      if (pending && (pending.backgroundPdfUrl !== undefined || pending.textBoxes !== undefined)) {
        updateTemplateMutation.mutate({ templateId, patch: pending });
      }
    },
    [updateTemplateMutation],
  );

  const queueCanvasPatch = useCallback(
    (
      templateId: string,
      patch: { backgroundPdfUrl?: string | null; textBoxes?: CertificateTextBox[] },
    ) => {
      // Optimistic local update — keep the UI in sync regardless of
      // whether the debounced PATCH has fired yet.
      queryClient.setQueryData<{ templates: CertificateTemplate[] }>(
        ["cert-templates", eventId],
        (cur) =>
          cur
            ? {
                templates: cur.templates.map((t) =>
                  t.id === templateId
                    ? {
                        ...t,
                        ...(patch.backgroundPdfUrl !== undefined && {
                          backgroundPdfUrl: patch.backgroundPdfUrl,
                        }),
                        ...(patch.textBoxes !== undefined && { textBoxes: patch.textBoxes }),
                      }
                    : t,
                ),
              }
            : cur,
      );

      // Coalesce into the pending payload so a rapid sequence (e.g.
      // textBoxes + textBoxes + textBoxes) becomes one server write.
      pendingPatchRef.current = {
        ...(pendingPatchRef.current ?? {}),
        ...patch,
      };
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => flushPatch(templateId), 400);
    },
    [queryClient, eventId, flushPatch],
  );

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6 p-6">
      {/* Page header */}
      <div className="flex items-start gap-3">
        <GraduationCap className="h-7 w-7 text-primary" />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Certificates</h1>
            {/* CME status — derived from cmeHours / accreditations. An event
                "has CME" only when these are set; the {{cmeHours}} +
                accreditation tokens render blank otherwise (non-CME events
                simply omit CME content from their certs). */}
            {editableSettings &&
              (() => {
                const bodies = editableSettings.accreditations
                  .map((a) => a.body)
                  .filter((b): b is AccreditorBody => Boolean(b));
                const accredited =
                  editableSettings.cmeHours != null || bodies.length > 0;
                return accredited ? (
                  <Badge variant="outline" className="border-emerald-300 text-emerald-700">
                    CME accredited
                    {editableSettings.cmeHours != null ? ` · ${editableSettings.cmeHours} hrs` : ""}
                    {bodies.length > 0 ? ` · ${bodies.join(", ")}` : ""}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-muted-foreground">
                    Not CME-accredited
                  </Badge>
                );
              })()}
          </div>
          <p className="text-sm text-muted-foreground">
            Upload designer-finished PDFs (or PNG/JPG — we convert), drop
            text boxes with{" "}
            <code className="bg-muted px-1 rounded text-xs">{`{{tokens}}`}</code>,
            preview, then bulk-issue to all eligible recipients.
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={changeTab}>
        <TabsList>
          <TabsTrigger value="templates">
            <PenLine className="h-4 w-4 mr-1.5" />
            Templates
          </TabsTrigger>
          <TabsTrigger value="cme">
            <FileText className="h-4 w-4 mr-1.5" />
            CME / CPD
          </TabsTrigger>
          <TabsTrigger value="recipients">
            <Users className="h-4 w-4 mr-1.5" />
            Recipients
          </TabsTrigger>
          <TabsTrigger value="issue">
            <Send className="h-4 w-4 mr-1.5" />
            Issue
          </TabsTrigger>
        </TabsList>

        {/* ── TEMPLATES TAB ─────────────────────────────────────────── */}
        <TabsContent value="templates" className="space-y-6 mt-6">
          {editingTemplate ? (
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <CardTitle className="flex items-center gap-2">
                      <Pencil className="h-5 w-5" />
                      <Input
                        value={editingTemplate.name}
                        onChange={(e) =>
                          // Live update via cache + debounced commit on blur.
                          // For now we commit on blur via onBlur below.
                          queryClient.setQueryData<{ templates: CertificateTemplate[] }>(
                            ["cert-templates", eventId],
                            (cur) =>
                              cur
                                ? {
                                    templates: cur.templates.map((t) =>
                                      t.id === editingTemplate.id
                                        ? { ...t, name: e.target.value }
                                        : t,
                                    ),
                                  }
                                : cur,
                          )
                        }
                        onBlur={(e) => {
                          if (e.target.value.trim().length === 0) return;
                          updateTemplateMutation.mutate({
                            templateId: editingTemplate.id,
                            patch: { name: e.target.value.trim() },
                          });
                        }}
                        className="font-semibold text-lg max-w-md"
                      />
                    </CardTitle>
                    <CardDescription className="mt-1">
                      <Badge variant="secondary">
                        {CERT_CATEGORIES.find((c) => c.key === editingTemplate.category)?.label}
                      </Badge>{" "}
                      · {editingTemplate.textBoxes.length} text boxes
                    </CardDescription>
                    {/* Role + CME hours — drive the {{role}} / {{cmeHours}}
                        tokens. Per-template CME hours override the event-level
                        value. Commit on blur via the same PATCH mutation. */}
                    <div className="mt-2 flex flex-wrap items-center gap-4">
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        Role&nbsp;(<code>{`{{role}}`}</code>)
                        <Input
                          defaultValue={editingTemplate.role ?? ""}
                          placeholder="e.g. Speaker"
                          onBlur={(e) => {
                            const v = e.target.value.trim() || null;
                            if (v !== (editingTemplate.role ?? null)) {
                              updateTemplateMutation.mutate({ templateId: editingTemplate.id, patch: { role: v } });
                            }
                          }}
                          className="h-8 w-40"
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        CME hours&nbsp;(<code>{`{{cmeHours}}`}</code>)
                        <Input
                          type="number"
                          min={0}
                          max={CME_HOURS_MAX}
                          step="any"
                          defaultValue={editingTemplate.cmeHours ?? ""}
                          placeholder="event default"
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            const v = raw === "" ? null : Number(raw);
                            if (v !== null && !isValidCmeHours(v)) {
                              toast.error(CME_HOURS_MESSAGE);
                              return;
                            }
                            if (v !== (editingTemplate.cmeHours ?? null)) {
                              updateTemplateMutation.mutate({ templateId: editingTemplate.id, patch: { cmeHours: v } });
                            }
                          }}
                          className="h-8 w-28"
                        />
                      </label>
                    </div>
                    {/* WHO receives this certificate is the people ASSIGNED it,
                        on EVERY issue path: manual Issue, the Communications
                        bulk email and survey auto-issue (a registration for
                        ATTENDANCE, a speaker for APPRECIATION). The switch
                        only controls whether answering the survey sends it
                        automatically. */}
                    <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Users className="h-3.5 w-3.5" />
                        <span>
                          <strong className="text-foreground">{editingTemplate._count?.assignments ?? 0}</strong>{" "}
                          {(editingTemplate._count?.assignments ?? 0) === 1 ? "person" : "people"} assigned
                        </span>
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs"
                          onClick={() => openRecipients(editingTemplate.id)}
                        >
                          See recipients
                        </Button>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Switch
                          checked={editingTemplate.autoIssueOnSurvey}
                          disabled={autoIssueMutation.isPending}
                          onCheckedChange={(checked) =>
                            autoIssueMutation.mutate({
                              templateId: editingTemplate.id,
                              name: editingTemplate.name,
                              enabled: checked,
                            })
                          }
                        />
                        Send automatically when the survey is answered
                      </label>
                    </div>
                    {(editingTemplate._count?.assignments ?? 0) === 0 && (
                      <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
                        <strong>Nobody is assigned this certificate yet</strong>, so nobody receives it. Choose who does
                        under Recipients: search, tick the people and assign, or add them from a list of emails.
                      </div>
                    )}
                    {editingTemplate.autoIssueOnSurvey && (editingTemplate._count?.assignments ?? 0) > 0 && (
                      <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
                        Everyone assigned this certificate receives it by email as soon as they answer the certificate
                        survey, with no review step. Someone who answers and is not assigned receives nothing: the
                        Recipients tab lists them.
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      onClick={() => {
                        // Flush pending canvas patches before previewing
                        // so the rendered PDF reflects the latest tweaks
                        // (debounced PATCH may still be pending in the
                        // queueCanvasPatch ref).
                        flushPatch(editingTemplate.id);
                        setPreviewBust((b) => b + 1);
                        setPreviewDialogOpen(true);
                      }}
                    >
                      <Eye className="h-4 w-4 mr-1" />
                      Preview
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        // Flush any pending debounced patch before
                        // closing — otherwise the last few edits stay
                        // local-only and the next reload reverts them.
                        flushPatch(editingTemplate.id);
                        setEditingTemplateId(null);
                      }}
                    >
                      Close editor
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <CertificateCanvasEditor
                  backgroundPdfUrl={editingTemplate.backgroundPdfUrl}
                  textBoxes={editingTemplate.textBoxes}
                  eventId={eventId}
                  onChange={(patch) => queueCanvasPatch(editingTemplate.id, patch)}
                />
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-6 md:grid-cols-2">
              {CERT_CATEGORIES.map((cat) => (
                <Card key={cat.key}>
                  <CardHeader>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle>{cat.label}</CardTitle>
                        <CardDescription>
                          {templatesByCategory[cat.key].length}{" "}
                          {templatesByCategory[cat.key].length === 1 ? "template" : "templates"}
                        </CardDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => starterTemplateMutation.mutate(cat.key)}
                          disabled={
                            starterTemplateMutation.isPending &&
                            starterTemplateMutation.variables === cat.key
                          }
                          title="Create a ready-made template you can edit or duplicate"
                        >
                          {starterTemplateMutation.isPending &&
                          starterTemplateMutation.variables === cat.key ? (
                            <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                          ) : (
                            <Sparkles className="h-4 w-4 mr-1" />
                          )}
                          Use standard
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => setCreateDialog({ open: true, category: cat.key })}
                        >
                          <Plus className="h-4 w-4 mr-1" /> Add
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {templatesByCategory[cat.key].length === 0 ? (
                      <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground space-y-2">
                        <p>No {cat.label.toLowerCase()} templates yet.</p>
                        <p className="text-xs">
                          <strong>Use standard</strong> gives you a complete, editable{" "}
                          {cat.label.toLowerCase()} certificate with the recipient, event, date
                          {cat.key === "APPRECIATION" ? ", role" : ""} and accreditation lines
                          already filled in from this event — clone it for other roles. Or{" "}
                          <strong>Add</strong> to start from your designer&apos;s own PDF.
                        </p>
                      </div>
                    ) : (
                      templatesByCategory[cat.key].map((t) => (
                        <div
                          key={t.id}
                          className="flex items-center justify-between gap-2 rounded-md border p-3"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="font-medium truncate">{t.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {t.backgroundPdfUrl ? "Background uploaded" : "No background yet"}
                              {" · "}
                              {t.textBoxes.length} text {t.textBoxes.length === 1 ? "box" : "boxes"}
                              {" · "}
                              <button
                                type="button"
                                className="underline-offset-2 hover:underline"
                                onClick={() => openRecipients(t.id)}
                              >
                                {t._count?.assignments ?? 0} assigned
                              </button>
                              {t.autoIssueOnSurvey && " · sent automatically after the survey"}
                              {t._count && t._count.issuedCertificates > 0 && (
                                <>
                                  {" · "}
                                  <span className="text-amber-700">
                                    {t._count.issuedCertificates} issued
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setEditingTemplateId(t.id)}
                            >
                              <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => duplicateTemplateMutation.mutate(t.id)}
                              disabled={
                                duplicateTemplateMutation.isPending &&
                                duplicateTemplateMutation.variables === t.id
                              }
                              aria-label="Duplicate template"
                              title="Duplicate template"
                            >
                              <Copy className="h-4 w-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => {
                                if (
                                  t._count &&
                                  (t._count.issuedCertificates > 0 || t._count.issueRuns > 0)
                                ) {
                                  toast.error(
                                    `Cannot delete "${t.name}" — ${t._count.issuedCertificates} certs issued.`,
                                  );
                                  return;
                                }
                                if (confirm(`Delete template "${t.name}"? This cannot be undone.`)) {
                                  deleteTemplateMutation.mutate(t.id);
                                }
                              }}
                              aria-label="Delete template"
                              title="Delete template"
                            >
                              <Trash2 className="h-4 w-4 text-red-500" />
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {/* Create dialog */}
          <Dialog
            open={createDialog.open}
            onOpenChange={(o) => setCreateDialog((cur) => ({ ...cur, open: o }))}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  New {CERT_CATEGORIES.find((c) => c.key === createDialog.category)?.label}{" "}
                  template
                </DialogTitle>
                <DialogDescription>
                  Give the template a name (e.g. &quot;Standard&quot;, &quot;VIP&quot;, &quot;Chairman&quot;).
                  You&apos;ll upload the background PDF + position text boxes in the next step.
                </DialogDescription>
              </DialogHeader>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  const name = String(fd.get("name") ?? "").trim();
                  if (!name) {
                    toast.error("Name is required");
                    return;
                  }
                  createTemplateMutation.mutate(
                    { name, category: createDialog.category },
                    {
                      onSuccess: () => setCreateDialog((cur) => ({ ...cur, open: false })),
                    },
                  );
                }}
              >
                <div className="space-y-2">
                  <Label htmlFor="new-template-name">Name</Label>
                  <Input
                    id="new-template-name"
                    name="name"
                    placeholder={
                      createDialog.category === "ATTENDANCE"
                        ? "Standard Attendance"
                        : "Speaker Appreciation"
                    }
                    autoFocus
                    required
                    maxLength={120}
                  />
                </div>
                <DialogFooter className="mt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCreateDialog((cur) => ({ ...cur, open: false }))}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={createTemplateMutation.isPending}>
                    {createTemplateMutation.isPending ? (
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4 mr-1" />
                    )}
                    Create
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </TabsContent>

        {/* ── CME / CPD TAB ─────────────────────────────────────────── */}
        <TabsContent value="cme" className="space-y-6 mt-6">
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle>CME / CPD configuration</CardTitle>
                  <CardDescription>
                    Per-event hours awarded + accrediting bodies. Rendered into cert
                    templates via the{" "}
                    <code className="bg-muted px-1 rounded text-xs">{`{{cmeHours}}`}</code>{" "}
                    and{" "}
                    <code className="bg-muted px-1 rounded text-xs">{`{{accreditationBody}}`}</code>{" "}
                    tokens.
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  onClick={() => editableSettings && saveSettingsMutation.mutate(editableSettings)}
                  disabled={!settingsDirty || saveSettingsMutation.isPending}
                >
                  <Save className="h-4 w-4 mr-1" />
                  Save
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-2 max-w-xs">
                <Label htmlFor="cmeHours">Total CME / CPD hours awarded</Label>
                <Input
                  id="cmeHours"
                  type="number"
                  step="any"
                  min="0"
                  max={CME_HOURS_MAX}
                  placeholder="e.g. 18 or 3.75"
                  value={editableSettings?.cmeHours ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    patchDraftSettings({ cmeHours: v === "" ? null : Number(v) });
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  Leave empty if this event is not CME-accredited.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Accreditations</Label>
                    <p className="text-xs text-muted-foreground">
                      One row per accrediting body (events can carry multiple).
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={addAccreditation}
                    disabled={!editableSettings}
                  >
                    <Plus className="h-4 w-4 mr-1" /> Add accreditation
                  </Button>
                </div>
                {editableSettings?.accreditations.length === 0 && (
                  <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                    No accreditations yet.
                  </div>
                )}
                {editableSettings?.accreditations.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid gap-3 rounded-md border p-3 md:grid-cols-[180px_1fr_120px_auto]"
                  >
                    <div>
                      <Label className="text-xs">Body</Label>
                      <Select
                        value={row.body}
                        onValueChange={(v) =>
                          updateAccreditation(idx, { body: v as AccreditorBody })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Pick accreditor" />
                        </SelectTrigger>
                        <SelectContent>
                          {ACCREDITOR_BODIES.map((b) => (
                            <SelectItem key={b} value={b}>
                              {b}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs">Reference</Label>
                      <Input
                        placeholder="e.g. DHA-CPD-2026-0142"
                        value={row.reference}
                        onChange={(e) => updateAccreditation(idx, { reference: e.target.value })}
                      />
                    </div>
                    <div className="md:col-span-4">
                      <Label className="text-xs">
                        Accreditor name{" "}
                        {row.body === "OTHER" ? (
                          <span className="text-amber-700">
                            — required, &quot;Other&quot; has no standard name
                          </span>
                        ) : (
                          <span className="text-muted-foreground">
                            (optional — overrides the standard name)
                          </span>
                        )}
                      </Label>
                      <Input
                        placeholder={
                          row.body === "OTHER"
                            ? "e.g. Oman Medical Specialty Board (OMSB)"
                            : "Leave blank to use the standard name"
                        }
                        value={row.name ?? ""}
                        onChange={(e) => updateAccreditation(idx, { name: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        Rendered by{" "}
                        <code className="bg-muted px-1 rounded">{`{{accreditationName}}`}</code> on
                        certificates.
                      </p>
                    </div>
                    <div>
                      <Label className="text-xs">Hours (override)</Label>
                      <Input
                        type="number"
                        step="any"
                        min="0"
                        max={CME_HOURS_MAX}
                        placeholder="default"
                        value={row.hours ?? ""}
                        onChange={(e) =>
                          updateAccreditation(idx, {
                            hours: e.target.value === "" ? undefined : Number(e.target.value),
                          })
                        }
                      />
                    </div>
                    <div className="flex items-end">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => removeAccreditation(idx)}
                      >
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    </div>
                    <div className="md:col-span-4">
                      <Label className="text-xs">
                        Official statement (override) — only if the accreditor requires verbatim
                        wording
                      </Label>
                      <Textarea
                        rows={2}
                        placeholder="e.g. This activity has been designated for a maximum of 18 European CME credits (ECMECs®)."
                        value={row.officialStatement ?? ""}
                        onChange={(e) =>
                          updateAccreditation(idx, {
                            officialStatement: e.target.value || undefined,
                          })
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── ISSUE TAB ─────────────────────────────────────────── */}
        {/* ── RECIPIENTS TAB ────────────────────────────────────────── */}
        <TabsContent value="recipients" className="mt-6">
          {activeTab === "recipients" && (
            <CertificateRecipientsPanel
              eventId={eventId}
              templates={templates.map((t) => ({
                id: t.id,
                name: t.name,
                category: t.category,
                autoIssueOnSurvey: t.autoIssueOnSurvey,
              }))}
              templateFilter={recipientsTemplate}
              onTemplateFilterChange={setRecipientsTemplate}
              canManage={canManageRecipients}
              initialStatus={recipientsStatus}
            />
          )}
        </TabsContent>

        <TabsContent value="issue" className="space-y-6 mt-6">
          {/* Issue certificates comes FIRST (owner, Dec 1, 2026): it is what the tab
              is opened for, and the run lists under it grow with every send. */}
          <Card ref={issueCardRef} className="scroll-mt-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Send className="h-5 w-5" />
                Issue certificates
              </CardTitle>
              <CardDescription>
                Pick a template, review the eligible recipient list, then click Issue.
                The cron worker renders + emails in the background.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {templates.length === 0 ? (
                <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Create a template first.
                </div>
              ) : (
                <>
                  {/* Template multi-select (bundle model): pick up to 3.
                      Each template goes to the people ASSIGNED it. A person
                      assigned several selected templates gets them all in
                      ONE email. */}
                  <div className="grid gap-2 max-w-2xl">
                    <Label>Templates (up to 3 — recipients get all their certs in one email)</Label>
                    <div className="rounded-md border p-2.5 space-y-1.5 max-h-64 overflow-y-auto">
                      {CERT_CATEGORIES.map((cat) => {
                        const tpls = templatesByCategory[cat.key];
                        if (tpls.length === 0) return null;
                        return tpls.map((t) => {
                          const assignedCount = t._count?.assignments ?? 0;
                          const nobodyAssigned = assignedCount === 0;
                          const checked = issueTemplateIds.includes(t.id);
                          return (
                            <label
                              key={t.id}
                              className={`flex items-start gap-2 text-sm ${nobodyAssigned ? "opacity-50" : "cursor-pointer"}`}
                            >
                              <Checkbox
                                className="mt-0.5"
                                disabled={nobodyAssigned || (!checked && issueTemplateIds.length >= 3)}
                                checked={checked}
                                onCheckedChange={(c) =>
                                  setIssueTemplateIds((prev) =>
                                    c === true ? [...prev, t.id] : prev.filter((id) => id !== t.id),
                                  )
                                }
                              />
                              <span>
                                <span className="font-medium">{t.name}</span>
                                <span className="block text-xs text-muted-foreground">
                                  {cat.label}
                                  {nobodyAssigned
                                    ? " · nobody assigned yet: assign it to people first"
                                    : ` · ${assignedCount} assigned`}
                                </span>
                              </span>
                            </label>
                          );
                        });
                      })}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <Info className="h-3.5 w-3.5 inline mr-1" />
                      Each template goes to the people assigned it. Choose who under Recipients.
                    </p>
                  </div>

                  {issueTemplateIds.length > 0 && (
                    <>
                      {/* Bulk "resend the latest version to everyone" — re-render
                          each already-issued cert for this template from the
                          CURRENT template + re-email. Use after correcting a
                          template so everyone who already has it gets the fix.
                          Separate from Issue below (which mints NEW certs for the
                          people assigned the template). Single-template selection
                          only — a reissue run targets ONE template's holders. */}
                      {issueTemplateIds.length === 1 && (() => {
                        const issuedN =
                          templates.find((t) => t.id === primaryIssueTemplateId)?._count
                            ?.issuedCertificates ?? 0;
                        return (
                          <div className="rounded-md border border-amber-200 bg-amber-50/60 p-3 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-medium text-amber-900 flex items-center gap-1.5">
                                <RefreshCw className="h-4 w-4" />
                                Resend the latest version
                              </p>
                              <p className="text-xs text-amber-800 mt-1">
                                Re-render every certificate already issued from this
                                template (using the current design + cover email) and
                                re-email each recipient. Use this after correcting the
                                template.{" "}
                                {issuedN === 0
                                  ? "No certificates have been issued from this template yet."
                                  : `${issuedN} recipient${issuedN === 1 ? " holds" : "s hold"} this certificate.`}
                              </p>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              className="shrink-0 border-amber-300 text-amber-900 hover:bg-amber-100"
                              disabled={issuedN === 0 || !!activeRunId || bulkReissueMutation.isPending}
                              onClick={() => setReissueDialogOpen(true)}
                            >
                              {bulkReissueMutation.isPending ? (
                                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                              ) : (
                                <RefreshCw className="h-4 w-4 mr-1" />
                              )}
                              Resend to everyone{issuedN > 0 ? ` (${issuedN})` : ""}
                            </Button>
                          </div>
                        );
                      })()}

                      {/* Bulk-reissue confirm — re-emailing N people is a
                          material action, so gate it behind an explicit
                          confirmation showing the count. */}
                      <Dialog open={reissueDialogOpen} onOpenChange={setReissueDialogOpen}>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>Resend the latest version to everyone?</DialogTitle>
                            <DialogDescription>
                              This re-renders{" "}
                              <strong>
                                {templates.find((t) => t.id === primaryIssueTemplateId)?._count
                                  ?.issuedCertificates ?? 0}
                              </strong>{" "}
                              already-issued{" "}
                              {(templates.find((t) => t.id === primaryIssueTemplateId)?._count
                                ?.issuedCertificates ?? 0) === 1
                                ? "certificate"
                                : "certificates"}{" "}
                              for{" "}
                              <strong>
                                {templates.find((t) => t.id === primaryIssueTemplateId)?.name}
                              </strong>{" "}
                              from the current template and <strong>re-emails</strong> each
                              recipient. Their existing certificate serial is kept; only the
                              rendered PDF and the delivery email are refreshed. This cannot be
                              undone.
                            </DialogDescription>
                          </DialogHeader>
                          <DialogFooter>
                            <Button
                              variant="outline"
                              onClick={() => setReissueDialogOpen(false)}
                              disabled={bulkReissueMutation.isPending}
                            >
                              Cancel
                            </Button>
                            <Button
                              onClick={() =>
                                primaryIssueTemplateId && bulkReissueMutation.mutate(primaryIssueTemplateId)
                              }
                              disabled={bulkReissueMutation.isPending}
                            >
                              {bulkReissueMutation.isPending ? (
                                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                              ) : (
                                <RefreshCw className="h-4 w-4 mr-1" />
                              )}
                              Resend now
                            </Button>
                          </DialogFooter>
                        </DialogContent>
                      </Dialog>

                      {eligibilityQuery.isLoading ? (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" /> Computing eligible recipients…
                        </div>
                      ) : null}
                      {!eligibilityQuery.isLoading && eligibilityQuery.data ? (
                        <div className="space-y-3">
                          <div className="rounded-md border bg-primary/5 p-3">
                            <p className="font-medium">
                              {eligibilityQuery.data.peopleCount}{" "}
                              {eligibilityQuery.data.peopleCount === 1 ? "person" : "people"} will
                              receive certificates — one email each
                            </p>
                            <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
                              {eligibilityQuery.data.perTemplate.map((p) => (
                                <p key={p.templateId}>
                                  {p.templateName}: {p.count} {p.count === 1 ? "recipient" : "recipients"} now
                                  {p.assigned > p.count ? ` (${p.assigned} assigned, ${p.assigned - p.count} already hold it)` : ""}
                                </p>
                              ))}
                              <p>
                                People who already hold a certificate from a selected template
                                are excluded for that template.
                              </p>
                            </div>
                          </div>
                          {eligibilityQuery.data.sample.length > 0 && (
                            <div className="rounded-md border p-3 max-h-64 overflow-y-auto text-sm">
                              {eligibilityQuery.data.sample.slice(0, 30).map((r, i) => (
                                <div
                                  key={i}
                                  className="flex items-center justify-between py-1 border-b last:border-b-0"
                                >
                                  <span className="truncate">
                                    {r.recipientName}
                                    {issueTemplateIds.length > 1 && (
                                      <span className="text-xs text-muted-foreground ml-1.5">
                                        ({r.templateIds.length}{" "}
                                        {r.templateIds.length === 1 ? "cert" : "certs"})
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-xs text-muted-foreground truncate ml-2">
                                    {r.recipientEmail}
                                  </span>
                                </div>
                              ))}
                              {eligibilityQuery.data.peopleCount > 30 && (
                                <div className="text-xs text-muted-foreground pt-2 text-center">
                                  + {eligibilityQuery.data.peopleCount - 30} more…
                                </div>
                              )}
                            </div>
                          )}
                          <Button
                            onClick={() => {
                              // Issue click opens the cover-email confirmation
                              // (editable subject/body, pre-filled with the wording
                              // that applies: see pickSingleCoverEmail / the bundle
                              // Email Template).
                              // The mutation fires from that dialog's confirm.
                              if (issueTemplateIds.length === 0) return;
                              setEmailDialogOpen(true);
                            }}
                            disabled={
                              eligibilityQuery.data.peopleCount === 0 ||
                              issueMutation.isPending ||
                              !!activeRunId ||
                              coverTemplatesLoading
                            }
                          >
                            {issueMutation.isPending ? (
                              <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                            ) : (
                              <Send className="h-4 w-4 mr-1" />
                            )}
                            Issue certificates to {eligibilityQuery.data.peopleCount}{" "}
                            {eligibilityQuery.data.peopleCount === 1 ? "person" : "people"}
                          </Button>
                        </div>
                      ) : null}

                      {/* Active run panel */}
                      {activeRunId && runQuery.data && (
                        <Card>
                          <CardHeader>
                            <CardTitle className="text-base flex items-center justify-between">
                              <span>Run {runQuery.data.runId.slice(0, 8)}</span>
                              <RunStatusBadge status={runQuery.data.status} />
                            </CardTitle>
                          </CardHeader>
                          <CardContent className="space-y-3 text-sm">
                            <div className="flex flex-wrap gap-x-6 gap-y-1">
                              <span>Total: {runQuery.data.totalCount}</span>
                              <span>Rendered: {runQuery.data.renderedCount}</span>
                              <span>Emailed: {runQuery.data.emailedCount}</span>
                              <span className="text-red-600">Failed: {runQuery.data.failedCount}</span>
                            </div>
                            <div className="h-2 rounded-full bg-muted overflow-hidden">
                              <div
                                className="h-full bg-primary transition-all"
                                style={{ width: `${runQuery.data.progressPct}%` }}
                              />
                            </div>

                            {/* Failures detail — per-recipient errorMessage
                                so the operator can see WHO failed + WHY
                                without going to /logs. Expandable to keep
                                the panel compact when there are none. */}
                            {runQuery.data.failedCount > 0 && (
                              <div className="rounded-md border border-red-200 bg-red-50 p-3">
                                <button
                                  type="button"
                                  className="flex items-center justify-between w-full text-left"
                                  onClick={() => setFailuresExpanded((v) => !v)}
                                >
                                  <span className="font-medium text-red-900">
                                    <XCircle className="h-4 w-4 inline mr-1.5" />
                                    {runQuery.data.failedCount}{" "}
                                    {runQuery.data.failedCount === 1
                                      ? "failure"
                                      : "failures"}
                                  </span>
                                  <span className="text-xs text-red-700">
                                    {failuresExpanded ? "Hide details" : "Show details"}
                                  </span>
                                </button>
                                {failuresExpanded &&
                                  runQuery.data.failedItems &&
                                  runQuery.data.failedItems.length > 0 && (
                                    <div className="mt-3 space-y-2 max-h-64 overflow-y-auto pr-1">
                                      {runQuery.data.failedItems.map((f) => (
                                        <div
                                          key={f.id}
                                          className="rounded border border-red-200 bg-white p-2 text-xs"
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                              <div className="font-medium truncate">
                                                {f.recipientName}
                                              </div>
                                              <div className="text-muted-foreground truncate">
                                                {f.recipientEmail ?? "(no email)"}
                                              </div>
                                            </div>
                                            <Badge
                                              variant="outline"
                                              className="shrink-0 border-red-300 text-red-700"
                                            >
                                              {f.errorPhase ?? "?"}
                                            </Badge>
                                          </div>
                                          {f.errorMessage && (
                                            <div className="mt-1 text-red-700 break-words">
                                              {f.errorMessage}
                                            </div>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                              </div>
                            )}

                            {/* Spot-check rendered certificates — the
                                AWAITING_REVIEW gate's whole point is to
                                let the operator verify the PDFs LOOK
                                RIGHT before emails fan out. We surface
                                a clickable link per rendered item that
                                opens the PDF inline in a new tab.
                                Visible at AWAITING_REVIEW (the gate
                                itself), SENDING (in case the operator
                                wants to spot-check while emails are
                                going out), and COMPLETED (post-hoc
                                verification). Capped at the first 20
                                via the API's sampleItems take. */}
                            {["AWAITING_REVIEW", "SENDING", "COMPLETED"].includes(
                              runQuery.data.status,
                            ) &&
                              runQuery.data.sampleItems.some((s) => s.pdfUrl) && (
                                <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                                  <div className="flex items-center justify-between mb-2">
                                    <p className="text-sm font-medium text-amber-900">
                                      <Eye className="h-4 w-4 inline mr-1.5" />
                                      {runQuery.data.status === "AWAITING_REVIEW"
                                        ? "Spot-check before sending"
                                        : "Rendered certificates"}
                                    </p>
                                    <span className="text-xs text-amber-700">
                                      {runQuery.data.sampleItems.filter((s) => s.pdfUrl).length}{" "}
                                      shown
                                      {runQuery.data.renderedCount > 20 &&
                                        ` of ${runQuery.data.renderedCount}`}
                                    </span>
                                  </div>
                                  {runQuery.data.status === "AWAITING_REVIEW" && (
                                    <p className="text-xs text-amber-800 mb-2">
                                      Click a recipient to open their rendered cert PDF.
                                      Verify the design + text positions look right before
                                      clicking <strong>Send emails</strong>.
                                    </p>
                                  )}
                                  {/* For large runs, explain that the
                                      sample is 20 random recipients
                                      and full visual inspection isn't
                                      expected — rendering is
                                      deterministic so a 5-row sample
                                      validates the whole batch. */}
                                  {runQuery.data.renderedCount > 20 && (
                                    <p className="text-xs text-amber-800 mb-2 italic">
                                      Showing 20 of {runQuery.data.renderedCount} rendered
                                      certs. Rendering is deterministic per recipient — if
                                      these samples look correct, the rest will too. Edge
                                      cases (long names, special characters) that DO break
                                      are caught by the Failures panel above.
                                    </p>
                                  )}
                                  {/* Dev-mode hint: in local dev pointing
                                      at the prod Supabase DB, the cert
                                      may have been rendered on EC2's
                                      disk — meaning the local server
                                      can't serve it. Tells the operator
                                      WHY a 404 might happen + what to
                                      do about it. NODE_ENV check keeps
                                      this off the prod UI. */}
                                  {typeof window !== "undefined" &&
                                    window.location.hostname === "localhost" && (
                                      <p className="text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded p-2 mb-2">
                                        <strong>Dev mode tip:</strong> if a link 404s
                                        in local dev, the cert was likely rendered by
                                        the prod EC2 cron (which shares your Supabase
                                        DB but writes to its own disk). For local UAT,
                                        disable the prod cron OR test on prod
                                        (events.meetingmindsgroup.com) directly. The
                                        PDF exists on EC2 even if your local server
                                        can&apos;t reach it.
                                      </p>
                                    )}
                                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                                    {runQuery.data.sampleItems
                                      .filter((s) => s.pdfUrl)
                                      .map((s) => (
                                        <a
                                          key={s.id}
                                          href={s.pdfUrl!}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="flex items-center justify-between gap-2 rounded border border-amber-200 bg-white px-2 py-1.5 text-xs hover:bg-amber-100 transition-colors"
                                        >
                                          <span className="font-medium truncate">
                                            {s.recipientName}
                                          </span>
                                          <span className="text-amber-700 shrink-0 font-mono text-[10px]">
                                            {s.serial ?? "—"}
                                          </span>
                                        </a>
                                      ))}
                                  </div>
                                </div>
                              )}

                            <div className="flex gap-2">
                              {runQuery.data.status === "AWAITING_REVIEW" && (
                                <Button
                                  size="sm"
                                  onClick={() => sendMutation.mutate(runQuery.data!.runId)}
                                  disabled={sendMutation.isPending}
                                >
                                  <Mail className="h-4 w-4 mr-1" />
                                  Send emails
                                </Button>
                              )}
                              {/* Download all rendered certs as one ZIP —
                                  available from the review gate onward (the
                                  PDFs exist before any email goes out), so
                                  an organizer can hand certificates over
                                  personally instead of emailing. Plain <a>
                                  so the browser handles the file download. */}
                              {!["PENDING", "RENDERING"].includes(runQuery.data.status) &&
                                runQuery.data.renderedCount > 0 && (
                                  <Button size="sm" variant="outline" asChild>
                                    <a
                                      href={`/api/events/${eventId}/certificates/runs/${runQuery.data.runId}/download`}
                                    >
                                      <Download className="h-4 w-4 mr-1" />
                                      Download all (zip)
                                    </a>
                                  </Button>
                                )}
                              {/* Retry failed — only meaningful when there
                                  ARE failures AND the run is in a status
                                  the API will accept the retry from. */}
                              {runQuery.data.failedCount > 0 &&
                                ["PENDING", "AWAITING_REVIEW", "COMPLETED", "FAILED", "CANCELLED"].includes(
                                  runQuery.data.status,
                                ) && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      retryFailedMutation.mutate(runQuery.data!.runId)
                                    }
                                    disabled={retryFailedMutation.isPending}
                                  >
                                    {retryFailedMutation.isPending ? (
                                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                                    ) : null}
                                    Retry {runQuery.data.failedCount} failed
                                  </Button>
                                )}
                              {["PENDING", "RENDERING", "AWAITING_REVIEW", "SENDING"].includes(
                                runQuery.data.status,
                              ) && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => cancelMutation.mutate(runQuery.data!.runId)}
                                  disabled={cancelMutation.isPending}
                                >
                                  Cancel
                                </Button>
                              )}
                            </div>
                          </CardContent>
                        </Card>
                      )}
                    </>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Survey-gated auto-issue observability — retry/backoff state +
              delivery counts for certs issued automatically on survey
              completion. Read-only; polls itself. */}
          <AutoIssueAnalyticsCard eventId={eventId} />
          {/* Runs in progress — non-terminal runs surviving across page
              refreshes. The page's local activeRunIds state is React-only
              (lost on refresh / tab close), so without this server-backed
              list, a run sitting at AWAITING_REVIEW becomes invisible
              the moment the operator reloads. Resume lifts the run into
              the active panel above by picking its template + seeding
              activeRunIds — the existing per-run polling + Send/Cancel
              UI takes over from there. */}
          {activeRuns.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Loader2 className="h-4 w-4 text-amber-600 animate-spin" />
                  Runs in progress ({activeRuns.length})
                </CardTitle>
                <CardDescription>
                  Active certificate-issue runs for this event. Resume one to
                  spot-check rendered PDFs, send emails, or cancel.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {activeRuns.map((r) => {
                  const isCurrent = Boolean(
                    primaryIssueTemplateId && activeRunIds[primaryIssueTemplateId] === r.id,
                  );
                  return (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 rounded-md border p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-medium truncate">
                            {runDisplayName(r, templates)}
                          </span>
                          <RunStatusBadge status={r.status} />
                        </div>
                        <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3">
                          <span>Total: {r.totalCount}</span>
                          <span>Rendered: {r.renderedCount}</span>
                          <span>Emailed: {r.emailedCount}</span>
                          {r.failedCount > 0 && (
                            <span className="text-red-600">
                              Failed: {r.failedCount}
                            </span>
                          )}
                          <span className="text-muted-foreground/70">
                            triggered{" "}
                            {new Date(r.triggeredAt).toLocaleString(undefined, {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </span>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant={isCurrent ? "secondary" : "outline"}
                        onClick={() => {
                          // Pick the run's template set so the panel above
                          // renders for it. The activeRunIds entries (keyed
                          // by templateId) drive the per-run polling query.
                          const ids = runTemplateIdSet(r);
                          if (ids.length > 0) {
                            setIssueTemplateIds(ids);
                            setActiveRunIds((cur) => ({
                              ...cur,
                              ...Object.fromEntries(ids.map((id) => [id, r.id])),
                            }));
                            showIssueCard();
                          }
                        }}
                        disabled={runTemplateIdSet(r).length === 0 || isCurrent}
                      >
                        {isCurrent ? "Showing above" : "Resume"}
                      </Button>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* Run history — terminal runs (COMPLETED, FAILED, CANCELLED)
              for audit-trail visibility. Operator wants to see 'what
              I sent yesterday', 'which batches failed', 'did I already
              issue to this cohort'. Capped at 50 by the endpoint;
              ordered newest-first. Each row clickable to View — same
              mutation path as Resume above, loads the run into the
              per-run panel above where the spot-check PDF links still
              work for COMPLETED runs (the cert PDFs are kept forever
              for audit). FAILED runs are also viewable so the
              operator can see what went wrong; CANCELLED runs are
              there for completeness. */}
          {historyRuns.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileText className="h-4 w-4 text-muted-foreground" />
                  Run history ({historyRuns.length})
                </CardTitle>
                <CardDescription>
                  Past certificate-issue runs &mdash; sent, cancelled, and
                  failed. Click <strong>View</strong> on a row to inspect
                  rendered PDFs, the recipient list, or per-item failure
                  reasons. The cert PDFs are preserved forever for audit.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {historyRuns.map((r) => {
                  const isCurrent = Boolean(
                    primaryIssueTemplateId && activeRunIds[primaryIssueTemplateId] === r.id,
                  );
                  const finishedAt = r.emailerFinishedAt ?? r.rendererFinishedAt;
                  return (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 rounded-md border p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-medium truncate">
                            {runDisplayName(r, templates)}
                          </span>
                          <RunStatusBadge status={r.status} />
                        </div>
                        <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3">
                          <span>Total: {r.totalCount}</span>
                          <span>
                            Emailed:{" "}
                            <strong
                              className={
                                r.emailedCount === r.totalCount
                                  ? "text-emerald-700"
                                  : ""
                              }
                            >
                              {r.emailedCount}
                            </strong>
                          </span>
                          {r.failedCount > 0 && (
                            <span className="text-red-600">
                              Failed: {r.failedCount}
                            </span>
                          )}
                          <span className="text-muted-foreground/70">
                            {runEndedVerb(r.status)}{" "}
                            {finishedAt
                              ? new Date(finishedAt).toLocaleString(undefined, {
                                  dateStyle: "short",
                                  timeStyle: "short",
                                })
                              : new Date(r.triggeredAt).toLocaleString(undefined, {
                                  dateStyle: "short",
                                  timeStyle: "short",
                                })}
                          </span>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant={isCurrent ? "secondary" : "ghost"}
                        onClick={() => {
                          const ids = runTemplateIdSet(r);
                          if (ids.length > 0) {
                            setIssueTemplateIds(ids);
                            setActiveRunIds((cur) => ({
                              ...cur,
                              ...Object.fromEntries(ids.map((id) => [id, r.id])),
                            }));
                            showIssueCard();
                          }
                        }}
                        disabled={runTemplateIdSet(r).length === 0 || isCurrent}
                      >
                        {isCurrent ? "Showing above" : "View"}
                      </Button>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* "Send automatically" asked to send at once: the count, and a yes or no. */}
      <Dialog open={autoIssueConfirm !== null} onOpenChange={(open) => !open && !autoIssueMutation.isPending && setAutoIssueConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send certificates now?</DialogTitle>
            <DialogDescription>
              Turning this on sends &ldquo;{autoIssueConfirm?.name}&rdquo; to everyone assigned it who has already
              answered the certificate survey.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <strong>{autoIssueConfirm?.message}</strong> They go out within a few minutes, with no review step. Everyone
            else assigned receives theirs when they answer.
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAutoIssueConfirm(null)} disabled={autoIssueMutation.isPending}>
              Leave it off
            </Button>
            <Button
              disabled={autoIssueMutation.isPending}
              onClick={() =>
                autoIssueConfirm &&
                autoIssueMutation.mutate({
                  templateId: autoIssueConfirm.templateId,
                  name: autoIssueConfirm.name,
                  enabled: true,
                  confirmSendNow: autoIssueConfirm.sendNow,
                })
              }
            >
              {autoIssueMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Turn on and send {autoIssueConfirm?.sendNow} {autoIssueConfirm?.sendNow === 1 ? "certificate" : "certificates"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview dialog — opens from the canvas editor's Preview button.
          Renders a draft PDF for the template using the event's real
          data + a synthetic recipient ("Dr. Sample Attendee"). No DB
          writes, no email, no serial allocation — the cert serial reads
          PREVIEW-DRAFT-{TYPE} so an accidental print can never be
          mistaken for a real cert. previewBust cache-busts the iframe
          so Re-render after canvas tweaks always shows fresh output. */}
      {editingTemplate && (
        <Dialog open={previewDialogOpen} onOpenChange={setPreviewDialogOpen}>
          <DialogContent className="sm:max-w-5xl max-h-[85vh] overflow-hidden flex flex-col">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Eye className="h-5 w-5" />
                Preview &mdash; {editingTemplate.name}
              </DialogTitle>
              <DialogDescription>
                Synthetic recipient (&ldquo;Dr. Sample Attendee&rdquo;) with
                real event data. Serial reads <code className="text-xs">PREVIEW-DRAFT-{editingTemplate.category}</code> so
                an accidental print can&apos;t be confused with a real cert.
              </DialogDescription>
            </DialogHeader>
            <div className="flex-1 min-h-[600px] overflow-hidden rounded border">
              {previewBust > 0 && (
                <iframe
                  key={previewBust}
                  // #view=Fit tells the browser's PDF viewer to scale the
                  // whole page to fit the iframe (vs the default fit-to-
                  // width, which clips a portrait cert below the fold on
                  // a landscape-shaped dialog). #toolbar=0 hides the PDF
                  // viewer chrome — Re-render/Close already live in the
                  // dialog footer, the duplicate toolbar is just noise.
                  src={`/api/events/${eventId}/certificates/preview?templateId=${editingTemplate.id}&t=${previewBust}#view=Fit&toolbar=0`}
                  className="min-h-[550px] w-full h-full"
                  title="Certificate preview"
                />
              )}
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  flushPatch(editingTemplate.id);
                  setPreviewBust((b) => b + 1);
                }}
              >
                <Eye className="h-4 w-4 mr-1" />
                Re-render
              </Button>
              <Button onClick={() => setPreviewDialogOpen(false)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Issue confirmation — an EDITABLE cover email (bundle model). One
          template selected → pre-filled from the event's Email Template for
          its category; several → the bundle template ({{certificateList}}
          enumerates every attached cert). The confirmed subject + body are
          snapshotted onto the run row, so a later Email Template edit
          doesn't change in-flight emails. Mounted at page level so it's
          anchored regardless of the active tab. */}
      {(() => {
        const selected = templates.filter((t) => issueTemplateIds.includes(t.id));
        if (selected.length === 0) return null;
        const single = selected.length === 1 ? selected[0] : null;
        // Multi-template runs pre-fill from the event's EDITABLE bundle
        // cover template (Communications → Email Templates) — same source
        // the other bundle senders resolve — falling back to the hardcoded
        // default while the templates list hasn't loaded.
        const singleCover = single ? pickSingleCoverEmail(single.category, eventCoverFor(single.category)) : null;
        const initialSubject = singleCover
          ? singleCover.subject
          : (bundleCoverTemplate?.subject ?? SYSTEM_DEFAULT_SUBJECT_MULTI);
        const initialBody = singleCover
          ? singleCover.body
          : (bundleCoverTemplate?.body ?? SYSTEM_DEFAULT_BODY_MULTI);
        const count = eligibilityQuery.data?.peopleCount ?? 0;
        return (
          <CertEmailEditorDialog
            open={emailDialogOpen}
            onOpenChange={setEmailDialogOpen}
            category={selected.some((t) => t.category === "APPRECIATION") ? "APPRECIATION" : "ATTENDANCE"}
            initialSubject={initialSubject}
            initialBody={initialBody}
            submitLabel="Issue & send"
            recipientCount={count}
            helperText={
              (single
                ? `Sent to everyone receiving "${single.name}", with the certificate PDF attached. Tokens resolve per recipient.`
                : `Sent ONCE per person with every earned certificate attached (${selected
                    .map((t) => t.name)
                    .join(", ")}). {{certificateList}} lists each person's certs; recipients may get 1–${selected.length} PDFs depending on what they are assigned.`) +
              coverTemplatesNotice
            }
            submitting={issueMutation.isPending}
            // The organiser's own saved templates (a thank-you to faculty,
            // say) can be the cover email: "Start from" in the dialog.
            savedTemplates={savedCoverTemplates(emailTemplateRows)}
            // A saved template is shown as the email it will be, not as
            // fields to edit: the send dialog's own preview of a certificate
            // cover (sample details, the event's branding).
            onPreview={(cover) =>
              coverPreviewMutation.mutateAsync({
                slug: "certificate",
                certificateTemplateIds: issueTemplateIds,
                customSubject: cover.subject,
                customMessage: cover.body,
              })
            }
            onSubmit={({ emailSubject, emailBody }) => {
              if (issueTemplateIds.length === 0) return;
              issueMutation.mutate(
                { templateIds: issueTemplateIds, emailSubject, emailBody },
                { onSuccess: () => setEmailDialogOpen(false) },
              );
            }}
          />
        );
      })()}
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

interface RunListRowLike {
  type: CertCategory;
  certificateTemplate: { id: string; name: string } | null;
  templateIds: string[];
}

function runEndedVerb(status: string): string {
  if (status === "COMPLETED") return "sent";
  if (status === "CANCELLED") return "cancelled";
  return "ended";
}

/** The template ids a run issues — bundle list first, legacy pointer fallback. */
function runTemplateIdSet(r: RunListRowLike): string[] {
  if (r.templateIds?.length) return r.templateIds;
  return r.certificateTemplate ? [r.certificateTemplate.id] : [];
}

/** Display name for a run row: single template's name, joined names for a
 *  bundle (resolved client-side from the loaded template list), or the
 *  category + deleted marker when nothing resolves. */
function runDisplayName(r: RunListRowLike, templates: CertificateTemplate[]): string {
  if (r.certificateTemplate) return r.certificateTemplate.name;
  if (r.templateIds?.length) {
    const names = r.templateIds.map(
      (id) => templates.find((t) => t.id === id)?.name ?? "(deleted template)",
    );
    return names.join(" + ");
  }
  return `${r.type} (template deleted)`;
}

function RunStatusBadge({ status }: { status: RunResp["status"] }) {
  const config: Record<RunResp["status"], { label: string; cls: string; icon: React.ReactNode }> = {
    PENDING: { label: "Pending", cls: "bg-gray-100 text-gray-800", icon: <Loader2 className="h-3 w-3 animate-spin" /> },
    RENDERING: { label: "Rendering", cls: "bg-blue-100 text-blue-800", icon: <Loader2 className="h-3 w-3 animate-spin" /> },
    AWAITING_REVIEW: { label: "Awaiting review", cls: "bg-amber-100 text-amber-800", icon: <Eye className="h-3 w-3" /> },
    SENDING: { label: "Sending", cls: "bg-blue-100 text-blue-800", icon: <Loader2 className="h-3 w-3 animate-spin" /> },
    COMPLETED: { label: "Completed", cls: "bg-emerald-100 text-emerald-800", icon: <CheckCircle2 className="h-3 w-3" /> },
    FAILED: { label: "Failed", cls: "bg-red-100 text-red-800", icon: <XCircle className="h-3 w-3" /> },
    CANCELLED: { label: "Cancelled", cls: "bg-gray-100 text-gray-600", icon: <XCircle className="h-3 w-3" /> },
  };
  const c = config[status];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${c.cls}`}
    >
      {c.icon} {c.label}
    </span>
  );
}
