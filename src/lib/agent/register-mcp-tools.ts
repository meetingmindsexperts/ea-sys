/**
 * Shared MCP tool registration — single source of truth for both
 * HTTP (mcp-server-builder.ts) and stdio (src/mcp/server.ts) transports.
 *
 * Registers ALL tools, resources, and prompts on a given McpServer instance.
 */

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { cmeHoursField } from "@/lib/certificates/cme-hours";
import { MCP_PLACEHOLDER_USER_ID } from "@/lib/agent/mcp-placeholder-user";
import { registerCrmMcpTools, type CrmMcpActor } from "@/crm/agent-tools"; // permitted core-side touch point (ESLint exemption)
import { registerProcurementMcpTools } from "@/procurement/agent-tools"; // permitted core-side touch point (ESLint exemption)
import { z } from "zod";
import { MAX_REVIEW_SCORE_SCALE } from "@/lib/abstract-score";
import { PaymentStatus, RegistrationStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { runWithTenant } from "@/lib/tenant-context";
import { EXCLUDE_FACULTY_WHERE } from "@/lib/faculty-filter";
import { TOOL_EXECUTOR_MAP, type AgentContext } from "@/lib/agent/event-tools";
import type { AgentSource } from "@/lib/agent/tools/_shared";
import { APPROVAL_CONFIRM_PARAM, APPROVAL_REQUIRED_CODE, requiresApproval } from "@/lib/agent/approvals";
import { apiLogger } from "@/lib/logger";
import { systemPrincipal, type Principal } from "@/lib/permissions/can";
import { principalFromApiKey } from "@/lib/permissions/require-permission";
import { dashboardPathForTool, dashboardUrl } from "@/lib/agent/dashboard-links";
import { MANUAL_PAYMENT_STATUSES } from "@/lib/registration-payment-policy";
import { MAX_PRESENTATION_TYPE_LABEL } from "@/lib/abstract-presentation-types";
import { CONTACT_IMPORT_MAX } from "@/lib/contact-page-sizes";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** A recommendation as an assistant writes it: a key or a type's name, read by the review tools (step 5). */
const writtenRecommendationSchema = z.string().trim().min(1).max(MAX_PRESENTATION_TYPE_LABEL + 20);

const DEFAULT_SYSTEM_USER_ID = MCP_PLACEHOLDER_USER_ID;

async function runTool(name: string, input: Record<string, unknown>, ctx: AgentContext): Promise<string> {
  const executor = TOOL_EXECUTOR_MAP[name];
  if (!executor) throw new Error(`Unknown tool: ${name}`);
  const start = Date.now();
  try {
    const result = await executor(input, ctx);
    const durationMs = Date.now() - start;
    // Tools return validation failures as `{ error, code? }` rather than throwing
    // (MCP convention — caller gets a structured error in the tool result, not
    // a transport-level failure). Demote those to warn-level so they show up in
    // /logs without pretending the call succeeded.
    if (result && typeof result === "object" && "error" in result) {
      const errObj = result as { error?: unknown; code?: unknown };
      apiLogger.warn({
        msg: "MCP tool validation-error",
        tool: name,
        eventId: ctx.eventId,
        organizationId: ctx.organizationId,
        // Who was refused: the signed-in person, or the placeholder id on an
        // API key (a refusal with no caller could not be followed up).
        userId: ctx.userId,
        source: ctx.source,
        durationMs,
        err: typeof errObj.error === "string" ? errObj.error : JSON.stringify(errObj.error),
        code: typeof errObj.code === "string" ? errObj.code : undefined,
      });
    } else {
      apiLogger.info({ msg: "MCP tool call", tool: name, eventId: ctx.eventId, organizationId: ctx.organizationId, source: ctx.source, durationMs });
    }
    // A successful result carries the dashboard link to what it touched (the
    // row's own page when the result names it), on both doors, so the model
    // quotes a real link instead of guessing a menu name (September 22, 2026).
    if (result && typeof result === "object" && !Array.isArray(result) && !("error" in result)) {
      const path = dashboardPathForTool(name, ctx.eventId || null, result);
      if (path && !("dashboardUrl" in result)) {
        (result as Record<string, unknown>).dashboardUrl = dashboardUrl(path, process.env.NEXT_PUBLIC_APP_URL);
      }
    }
    return typeof result === "string" ? result : JSON.stringify(result, null, 2);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    apiLogger.error({ msg: "MCP executor throw", tool: name, eventId: ctx.eventId, organizationId: ctx.organizationId, durationMs: Date.now() - start, err: message });
    throw err;
  }
}

/**
 * A refusal that is plainly the CALLER's mistake, not a fault of ours: an
 * eventId that is not an id at all. Logged as a warning (Nov 30, 2026). Every
 * such refusal in production's log was an assistant passing an event's web
 * address or code ("MEHF2027") where its id belongs, and each one stood in the
 * error list beside real failures.
 */
class McpCallerError extends Error {}

/** Shaped like one of our ids (a cuid): lower-case letters and digits, about 25 of them. */
const ID_SHAPED = /^[a-z0-9]{20,40}$/;

/**
 * Resolve orgId from eventId AND verify it matches the authenticated org.
 * Prevents cross-org data access via MCP.
 *
 * An eventId that names nothing here is refused in the same words either way.
 * Only one that is not id-shaped is the caller's mistake (a warning). A real
 * id that finds nothing stays an ERROR: it is another organisation's event
 * being tried, or a fault of ours (a lane or row-policy fault makes every
 * event tool answer "not found"), and both must keep reaching the alerts
 * (review of 77901baf9).
 */
async function getOrgIdSecure(eventId: string, authenticatedOrgId: string): Promise<string> {
  const event = await db.event.findFirst({
    where: { id: eventId, organizationId: authenticatedOrgId },
    select: { organizationId: true },
  });
  if (!event) {
    const message = `Event ${eventId} not found or access denied. eventId is the event's ID as list_events shows it, not its name, code or web address.`;
    throw ID_SHAPED.test(eventId) ? new Error(message) : new McpCallerError(message);
  }
  return event.organizationId;
}

// ── Main registration function ───────────────────────────────────────────────

export function registerAllMcpTools(
  server: McpServer,
  organizationId: string,
  options?: {
    systemUserId?: string;
    actor?: CrmMcpActor;
    source?: AgentSource;
    /** An API key that acts with a role: the principal its tools are gated by. */
    keyPrincipal?: Principal | null;
  },
): void {
  const SYSTEM_USER_ID = options?.systemUserId ?? DEFAULT_SYSTEM_USER_ID;
  // Which door these registrations serve. The MCP transports never pass it;
  // the in-app Event Agent collects the same registrations with "agent" so
  // its audit rows say who acted (readiness gap G5).
  const SOURCE: AgentSource = options?.source ?? "mcp";
  // Defaults to admin-equivalent so the API-key path (an admin-minted org key)
  // is byte-identical to before. Only the OAuth path passes a real role.
  const actor: CrmMcpActor = options?.actor ?? { role: null, fromApiKey: true };
  // Handed to the event tools for the few that ask a second key (AgentContext.principal).
  // The in-app agent carries the person; a key is its role, else the full
  // API key row; an OAuth grant without one is judged by its base role.
  const toolPrincipal: Principal =
    actor.principal ??
    options?.keyPrincipal ??
    (actor.fromApiKey
      ? principalFromApiKey(organizationId)
      : systemPrincipal({ role: actor.role, organizationId }));

  // Wraps every tool callback so thrown errors become MCP-protocol `isError`
  // responses with the real message instead of the SDK's generic
  // "Tool execution failed". Every failure is also logged, so we have a
  // server-side trace to correlate against: at error level, except a refusal
  // that is the caller's own mistake (McpCallerError), which is a warning.
  async function safeTool(
    name: string,
    run: () => Promise<string>,
  ): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: true }> {
    try {
      // Every tool runs inside the authenticated organisation's lane (Event RLS
      // step 2, Nov 17 2026). Each executor entered its own lane, often AFTER
      // reading the event, and `getOrgIdSecure` read it before any of them:
      // with a policy on Event every event tool would have answered "not found".
      const text = await runWithTenant(organizationId, run);
      return { content: [{ type: "text" as const, text }] };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof McpCallerError) apiLogger.warn({ msg: "MCP tool refused", tool: name, organizationId, userId: SYSTEM_USER_ID, source: SOURCE, err: message });
      else apiLogger.error({ msg: "MCP tool failed", tool: name, organizationId, err: message });
      return {
        content: [{ type: "text" as const, text: `Error: ${message}` }],
        isError: true,
      };
    }
  }

  async function safeResource(
    name: string,
    uri: string,
    run: () => Promise<{ contents: Array<{ uri: string; text: string; mimeType?: string }> }>,
  ): Promise<{ contents: Array<{ uri: string; text: string; mimeType?: string }> }> {
    try {
      // Inside the organisation's lane, as every tool is (see safeTool).
      return await runWithTenant(organizationId, run);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      apiLogger.error({ msg: "MCP resource failed", name, organizationId, err: message });
      return { contents: [{ uri, text: `Error: ${message}`, mimeType: "text/plain" }] };
    }
  }

  // ── Organization-level tools ──

  server.tool(
    "list_events", "List all events in the organization.",
    {},
    async () => safeTool("list_events", async () => {
      const events = await db.event.findMany({
        where: { organizationId },
        select: {
          id: true, name: true, slug: true, status: true,
          startDate: true, endDate: true, venue: true, city: true, eventType: true,
          _count: { select: { registrations: true, speakers: true, eventSessions: true } },
        },
        orderBy: { startDate: "desc" },
      });
      return events.length === 0 ? "No events found." : events.map(e =>
        `${e.name} (${e.slug})\n  ID: ${e.id}\n  Status: ${e.status}\n  Dates: ${e.startDate.toISOString().split("T")[0]} to ${e.endDate.toISOString().split("T")[0]}\n  Registrations: ${e._count.registrations} | Speakers: ${e._count.speakers} | Sessions: ${e._count.eventSessions}`
      ).join("\n\n");
    })
  );

  server.tool(
    "create_event",
    "Create a new event in the organization. Required: name, startDate (ISO 8601), endDate (ISO 8601). Optional: slug (auto-generated from name), code (invoice-number prefix, 1-20 chars A-Z0-9-; auto-derived from name as word-initials if omitted, e.g. 'Heart Failure Forum 2026' → 'HFF2026'), description, timezone (default Asia/Dubai), venue, address, city, country, eventType (CONFERENCE/WEBINAR/HYBRID — WEBINAR auto-provisions its session and a Zoom webinar unless webinarSource is external; its reminder, live and thank-you emails are NOT sent until someone presses Schedule in the Webinar Console's Email Sequence card, so tell the person to do that), webinarSource (WEBINAR only: zoom or external; it cannot be changed later. Pass it when the person said how the webinar is streamed; if the tool answers WEBINAR_SOURCE_REQUIRED, ask the person and call again. Never pick one for them), tag, specialty, status (DRAFT/PUBLISHED/LIVE/COMPLETED/CANCELLED — default DRAFT).",
    {
      name: z.string().min(2).max(255),
      startDate: z.string().describe("ISO 8601 datetime string"),
      endDate: z.string().describe("ISO 8601 datetime string"),
      slug: z.string().optional(),
      code: z.string().max(20).optional(),
      description: z.string().optional(),
      timezone: z.string().optional(),
      venue: z.string().optional(),
      address: z.string().optional(),
      city: z.string().optional(),
      country: z.string().optional(),
      eventType: z.enum(["CONFERENCE", "WEBINAR", "HYBRID"]).optional(),
      webinarSource: z.enum(["zoom", "external"]).optional().describe("WEBINAR only. zoom: we run it on our Zoom. external: a partner streams it from their own platform and no Zoom webinar is made. Cannot be changed afterwards. If create_event answers WEBINAR_SOURCE_REQUIRED, ask the person which."),
      tag: z.string().optional(),
      specialty: z.string().optional(),
      requiresDtcmBarcode: z.boolean().optional().describe("Dubai (DET/DTCM) compliance toggle — surfaces the DTCM barcode field. Dubai events only; default false. When true, dtcmPerformanceCode is required."),
      dtcmPerformanceCode: z.string().max(100).optional().describe("The event's DET eTicketing performance code, e.g. PDUB01DEC2023B. Required when requiresDtcmBarcode is true; letters, digits, - and _ only."),
      status: z.enum(["DRAFT", "PUBLISHED", "LIVE", "COMPLETED", "CANCELLED"]).optional(),
    },
    async (input) => safeTool("create_event", () =>
      runTool("create_event", input, {
        eventId: "",
        organizationId,
        userId: SYSTEM_USER_ID,
        source: SOURCE,
        counters: { creates: 0, emailsSent: 0 },
        // No person to ask behind a key: the webinar source keeps its default (tools/events.ts).
        fromApiKey: actor.fromApiKey,
      }),
    ),
  );

  server.tool(
    "list_contacts",
    "Search the organisation's contacts (the master contact list). Each word of `search` must match a first name, last name, email or organisation, so a full name works (honorifics such as Dr and Prof, and commas, are ignored). Returns each contact's id and every person field: title, names, email, additionalEmail, organization, jobTitle, role, specialty, customSpecialty, phone, photo, city, state, zipCode, country, bio, tags. Returns at most `limit` (default 50, up to 200) and says `more: true` when more match. To make contacts speakers on an event with all their details, pass their ids to import_speakers_from_contacts; never retype a contact into create_speaker. A field that is null here is empty on the contact; never say a field is missing unless it is null here.",
    { search: z.string().optional(), tag: z.string().optional(), limit: z.number().optional() },
    async (input) => safeTool("list_contacts", () =>
      runTool("list_contacts", input, {
        eventId: "",
        organizationId,
        userId: SYSTEM_USER_ID,
        source: SOURCE,
        counters: { creates: 0, emailsSent: 0 },
      }),
    ),
  );

  server.tool(
    "update_contact",
    "Update a contact's details. Pass contactId and any subset of: title, firstName, lastName, organization, jobTitle, bio, specialty, phone, photo, city, state, zipCode, country, notes, tags. Email is immutable here — use the dashboard merge flow if you need to change it.",
    {
      contactId: z.string(),
      title: z.enum(["DR", "MR", "MRS", "MS", "PROF", ""]).optional(),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      organization: z.string().optional(),
      jobTitle: z.string().optional(),
      bio: z.string().optional(),
      specialty: z.string().optional(),
      phone: z.string().optional(),
      photo: z.string().nullable().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      zipCode: z.string().optional(),
      country: z.string().optional(),
      notes: z.string().optional(),
      tags: z.array(z.string()).optional(),
    },
    async (input) => safeTool("update_contact", () =>
      runTool("update_contact", input, {
        eventId: "",
        organizationId,
        userId: SYSTEM_USER_ID,
        source: SOURCE,
        counters: { creates: 0, emailsSent: 0 },
      }),
    ),
  );

  server.tool(
    "update_event",
    "Update an event's safe-to-change fields. Allowed: name, description, venue, address, city, country, tag, specialty, code (invoice-number prefix, 1-20 chars A-Z0-9-), taxRate (0-100), taxLabel, bankDetails, badgeVerticalOffset, requiresDtcmBarcode, dtcmPerformanceCode (the DET performance code; required while requiresDtcmBarcode is true, so turning it on needs both). EXPLICITLY REJECTS slug/startDate/endDate/eventType/timezone — those cascade to public URLs, scheduled emails, Zoom provisioning, and session times. Use the dashboard Settings page to change those.",
    {
      eventId: z.string(),
      name: z.string().optional(),
      description: z.string().nullable().optional(),
      venue: z.string().nullable().optional(),
      address: z.string().nullable().optional(),
      city: z.string().nullable().optional(),
      country: z.string().nullable().optional(),
      tag: z.string().nullable().optional(),
      specialty: z.string().nullable().optional(),
      code: z.string().max(20).nullable().optional(),
      taxRate: z.number().nullable().optional(),
      taxLabel: z.string().nullable().optional(),
      bankDetails: z.string().nullable().optional(),
      badgeVerticalOffset: z.number().optional(),
      requiresDtcmBarcode: z.boolean().optional().describe("Dubai (DET/DTCM) compliance toggle — surfaces the DTCM barcode field. Dubai events only. Turning it on needs dtcmPerformanceCode, here or already set."),
      dtcmPerformanceCode: z.string().max(100).nullable().optional().describe("The event's DET eTicketing performance code, e.g. PDUB01DEC2023B. Required while requiresDtcmBarcode is on; null clears it (refused while DTCM is on)."),
    },
    async (input) => safeTool("update_event", () =>
      runTool("update_event", input, {
        eventId: input.eventId as string,
        organizationId,
        userId: SYSTEM_USER_ID,
        source: SOURCE,
        counters: { creates: 0, emailsSent: 0 },
      }),
    ),
  );

  // ── Event-level read tools ──

  const readTools: Array<{ name: string; description: string; params: Record<string, z.ZodTypeAny>; agentTool?: string }> = [
    { name: "get_event_info", description: "Get event details and counts, plus presentationTypes (what this event's abstract form offers, each as key and name: the list is the organisation's and each event ticks its own) and recommendableFormats (what a reviewer may recommend on it).", params: {}, agentTool: "list_event_info" },
    { name: "list_tracks", description: "List all tracks for an event.", params: {} },
    { name: "list_ticket_types", description: "List registration types and pricing.", params: {} },
    { name: "list_speakers", description: "List speakers. Supports incremental-sync date filters (ISO 8601, inclusive).", params: {
      status: z.enum(["INVITED", "CONFIRMED", "DECLINED", "CANCELLED"]).optional(), limit: z.number().optional(),
      createdAfter: z.string().optional(), createdBefore: z.string().optional(),
      updatedAfter: z.string().optional(), updatedBefore: z.string().optional(),
    }},
    { name: "list_registrations", description: "List registrations. Supports incremental-sync date filters (ISO 8601, inclusive).", params: {
      status: z.nativeEnum(RegistrationStatus).optional(),
      paymentStatus: z.nativeEnum(PaymentStatus).optional(),
      limit: z.number().optional(),
      createdAfter: z.string().optional(), createdBefore: z.string().optional(),
      updatedAfter: z.string().optional(), updatedBefore: z.string().optional(),
    }},
    { name: "list_sessions", description: "List sessions.", params: { trackId: z.string().optional(), limit: z.number().optional() }},
    { name: "list_abstracts", description: "List abstract submissions. Each carries presentationType (the organiser's decision) and requestedPresentationType (what the author asked for) as keys, with presentationTypeName and requestedPresentationTypeName beside them: report a type by its name, which an organiser may have renamed since the key was made.", params: {
      status: z.enum(["DRAFT", "SUBMITTED", "UNDER_REVIEW", "ACCEPTED", "REJECTED", "REVISION_REQUESTED", "WITHDRAWN"]).optional(),
      themeId: z.string().optional(), limit: z.number().optional(),
    }},
    { name: "list_abstract_themes", description: "List abstract themes.", params: {} },
    { name: "list_review_criteria", description: "List review criteria.", params: {} },
    { name: "list_hotels", description: "List hotels.", params: {} },
    { name: "list_accommodations", description: "List room bookings.", params: {
      status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "CHECKED_IN", "CHECKED_OUT"]).optional(), limit: z.number().optional(),
    }},
    { name: "list_media", description: "List media files.", params: { limit: z.number().optional() }},
    { name: "list_reviewers", description: "List event reviewers.", params: {} },
    { name: "list_invoices", description: "List invoices/receipts/credit notes.", params: {
      type: z.enum(["INVOICE", "RECEIPT", "CREDIT_NOTE"]).optional(),
      status: z.enum(["DRAFT", "SENT", "PAID", "OVERDUE", "CANCELLED", "REFUNDED"]).optional(),
      limit: z.number().optional(),
    }},
    { name: "list_email_templates", description: "List email templates: id, name, slug, subject and whether each is active. Metadata only, no body. To copy one (\"duplicate the speaker invitation\"), call duplicate_email_template with its slug; do not ask the person to paste the HTML.", params: {} },
    { name: "get_event_stats", description: "Get event statistics dashboard.", params: {} },
    { name: "list_rsvps", description: "List the event's RSVPs (a gala dinner, parallel workshops, a site visit — an event can run several, each with its own guest list). Each RSVP carries its items, per-item headcounts (attendees + guests + total seats), an invited/responded/pending summary, and per-invitee responses. Optional campaignId (narrow to one RSVP), status (PENDING/RESPONDED) + limit.", params: {
      campaignId: z.string().optional(),
      status: z.enum(["PENDING", "RESPONDED"]).optional(), limit: z.number().optional(),
    }},
    // ─── Orchestration reads ───
    { name: "get_event_dashboard", description: "Get a rich dashboard snapshot: registration counts by status + payment, speaker counts, session counts (upcoming / live now / past), check-in rate, signed/unsigned agreements, recent 5 registrations, next session.", params: {} },
    { name: "get_event_analytics", description: "Operational analytics for reporting: registration funnel (by status/type/tier/day), check-in metrics (rate, no-shows, by-hour rush curve, peak hour, by-staff) + per-attendee check-in log (name, email, time, who, scanned/manual), badge-print stats (printed vs registered, reprints), and revenue (collected by currency, outstanding).", params: {} },
    { name: "list_unpaid_registrations", description: "List registrations where paymentStatus is UNPAID/PENDING/FAILED and status is not CANCELLED. Sorted oldest first. Optional daysPending filter (only those older than N days).", params: {
      daysPending: z.number().optional(), limit: z.number().optional(),
    }},
    { name: "list_speaker_agreements", description: "List speakers with their agreement status. filter: 'unsigned' (default, excludes CANCELLED and DECLINED — chasing declined speakers for signatures is wrong), 'signed' (who has), or 'all' (excludes CANCELLED only).", params: {
      filter: z.enum(["signed", "unsigned", "all"]).optional(), limit: z.number().optional(),
    }},
    { name: "list_live_sessions_now", description: "List sessions currently live (now between startTime and endTime). Optional withinMinutes extends the window to sessions starting within N minutes.", params: {
      withinMinutes: z.number().optional(),
    }},
    { name: "search_event", description: "Case-insensitive search across registrations (attendee name/email/org/tags), speakers, abstracts (title + author), and contacts. A full name works ('Omar Haddad', 'Dr Ahmed Mansour'): every word must match one of the name, email or organisation fields, honorifics ignored. Default domains = all.", params: {
      query: z.string(), domains: z.array(z.enum(["registrations", "speakers", "abstracts", "contacts"])).optional(), limit: z.number().optional(),
    }},
    // ─── Webinar + sponsor reads ───
    { name: "get_webinar_info", description: "Get webinar configuration: settings.webinar + anchor session + linked ZoomMeeting (join URL, passcode, recording status) + sequenceScheduled (false means no reminder, live or thank-you email will be sent until someone presses Schedule in the Webinar Console).", params: {} },
    { name: "list_webinar_attendance", description: "Webinar attendance KPIs (registered / attended / rate / avg watch time) + top N attendee rows sorted by duration.", params: {
      limit: z.number().optional(),
    }},
    { name: "list_webinar_engagement", description: "Webinar engagement: polls with per-question data + all Q&A with asker/question/answer.", params: {} },
    { name: "list_live_polls", description: "List the webinar's live polls (newest first, up to 100) with status DRAFT/OPEN/CLOSED, votes and percentage per option, voter count, and whether live polls are switched on. Polls run on our own webinar page; Zoom's in-meeting polls are in list_webinar_engagement.", params: {} },
    { name: "list_surveys", description: "List the event's surveys: id, name, open or closed, whether it is the certificate (CME) survey, how often one person may answer, question count and response count.", params: {} },
    { name: "get_survey_results", description: "A survey's results: total responses, then per question the rating average and distribution, the option counts, or the free-text answers (newest 100 per question). No respondent names or emails. surveyId from list_surveys; omit it for the certificate survey.", params: {
      surveyId: z.string().optional(),
    }},
    { name: "list_sponsors", description: "List event sponsors grouped by tier (platinum/gold/silver/bronze/partner/exhibitor).", params: {} },
    { name: "research_sponsor", description: "Fetch a sponsor's public website and propose SponsorEntry fields (name, websiteUrl, logoUrl, description). Does NOT save — review the proposal, pick a tier, then call upsert_sponsors. Tier is never inferred. Rate limited to 30/hr/user/event.", params: {
      name: z.string().optional(),
      websiteUrl: z.string().url().optional(),
    }},
    { name: "get_speaker_agreement_template", description: "Get the uploaded .docx template metadata for speaker agreement mail-merge.", params: {} },
    { name: "list_promo_codes", description: "List all promo codes for the event with usage counts, validity, and linked ticket types.", params: {} },
    { name: "list_scheduled_emails", description: "List scheduled bulk emails (PENDING/PROCESSING/SENT/FAILED/CANCELLED) with schedule time, recipient type, and send stats.", params: {} },
    { name: "list_certificate_templates", description: "List all CertificateTemplate rows for the event (both ATTENDANCE and APPRECIATION categories) plus event-level CME hours and accreditations. v3 multi-template model (2026-06-02): N templates per category, each with its own backgroundPdfUrl + textBoxes[] with {{tokens}}. Each template's _count.assignments is how many people are assigned it (who receives it); autoIssueOnSurvey says whether it is sent automatically once they answer the certificate survey. Use the returned template ids with update_certificate_template, assign_certificate and list_certificate_recipients.", params: {} },
    { name: "list_certificate_recipients", description: "The certificate recipients report: everyone assigned a certificate at this event and where each stands. One row per person per certificate with the state (SENT, ISSUED_NOT_SENT, SENDING, WAITING_FOR_SURVEY, READY = needs a manual Issue in the dashboard, FAILED, REVOKED, CANCELLED), when they answered the certificate survey, the certificate number and CME hours. Also returns per-template totals by state and answeredNotAssigned: people who answered the certificate survey and are assigned no certificate. Optional templateId narrows to one certificate. Rows are capped at 500 (truncated says so); the totals always cover everyone.", params: {
      templateId: z.string().min(1).optional(),
    }},
    // ─── Accommodation reads ───
    { name: "list_room_types", description: "List active room types for this event (or filter by hotelId). Returns capacity, price per night, and availability (totalRooms - bookedRooms).", params: {
      hotelId: z.string().optional(),
    }},
    // The in-app Event Agent reaches every tool through these registrations
    // (Sep 21, 2026); the two Zoom tools were in-app only before that.
    { name: "list_zoom_meetings", description: "List all sessions that have a linked Zoom meeting or webinar. Shows meeting type, status, join URL.", params: {} },
  ];

  // ── Event-level write tools ──

  const writeTools: Array<{ name: string; description: string; params: Record<string, z.ZodTypeAny>; agentTool?: string }> = [
    { name: "create_track", description: "Create a track.", params: { name: z.string(), color: z.string().optional(), description: z.string().optional() }},
    { name: "create_speaker", description: "Add a speaker. For someone already in the organisation's contacts, use import_speakers_from_contacts instead: it copies every detail the contact holds.", params: {
      email: z.string(), firstName: z.string(), lastName: z.string(),
      additionalEmail: z.string().optional().describe("Secondary CC inbox auto-CC'd on speaker emails."),
      title: z.enum(["DR", "MR", "MRS", "MS", "PROF"]).optional(),
      role: z.string().max(100).optional().describe("Profession category: one of the organisation's Role answers, by key or label."),
      bio: z.string().optional(), organization: z.string().optional(), jobTitle: z.string().optional(),
      phone: z.string().optional(), photo: z.string().optional(),
      city: z.string().optional(), state: z.string().optional(), zipCode: z.string().optional(), country: z.string().optional(),
      specialty: z.string().optional(), customSpecialty: z.string().optional().describe("Free text when specialty is \"Others\"."),
      status: z.enum(["INVITED", "CONFIRMED"]).optional(),
    }},
    { name: "import_speakers_from_contacts", description: "Make contacts from the organisation's contact list speakers on this event, with every detail the contact holds (title, role, job title, organisation, specialty, phone, photo, city, state, zip, country, bio, tags), as the Speakers page's Import from Contacts does. Each new speaker gets a complimentary Faculty registration (badge, barcode, check-in), or, if they were already registered for the event, keeps the registration they had (the result counts these as linkedRegistrations: check its type and payment). A contact who is already a speaker on the event is skipped and left unchanged: to fill an existing speaker's details from their contact, read them with list_contacts and use update_speaker. Get the ids from list_contacts.", params: {
      contactIds: z.array(z.string()).min(1).max(CONTACT_IMPORT_MAX).describe(`Contact ids from list_contacts, at most ${CONTACT_IMPORT_MAX} a call.`),
    }},
    { name: "create_session", description: "Create a session or agenda break item. Set type to WORKSHOP or SYMPOSIUM for those program formats (speakers/topics/track allowed, like SESSION), or REGISTRATION/BREAK/LUNCH/NETWORKING for a break item — a plain agenda time block that cannot carry speakers or topics. On a WEBINAR event, add the talks of the webinar as topics on its existing webinar session (add_topic_to_session; list_sessions finds it), not as new sessions: the streaming page and the Zoom panelist import read only that session's speakers and its topics' speakers. Create another session on a webinar only when the user asks for a separate session.", params: {
      name: z.string(), startTime: z.string(), endTime: z.string(),
      type: z.enum(["SESSION", "WORKSHOP", "SYMPOSIUM", "REGISTRATION", "BREAK", "LUNCH", "NETWORKING"]).optional().describe("Defaults to SESSION. WORKSHOP/SYMPOSIUM are program types (speakers/topics allowed); REGISTRATION/BREAK/LUNCH/NETWORKING create a break item (no speakers/topics allowed)."),
      trackId: z.string().optional(), location: z.string().optional(), description: z.string().optional(),
      capacity: z.number().optional(),
      speakerIds: z.array(z.string()).optional(),
      sessionRoles: z.array(z.object({ speakerId: z.string(), role: z.string().max(60).describe("A built-in (SPEAKER, MODERATOR, CHAIRPERSON, PANELIST) or one of the organisation's own session roles by name, as list_sessions shows them in roleName. Defaults to SPEAKER.") })).optional(),
      topics: z.array(z.object({ title: z.string(), duration: z.number().optional(), abstractId: z.string().optional(), speakerIds: z.array(z.string()).optional() })).optional(),
    }},
    { name: "add_topic_to_session", description: "Add a topic to a session, with its speakers. On a WEBINAR event this is how each talk of the webinar is added: one topic per talk on the webinar session, so its speakers show on the streaming page and import to Zoom as panelists.", params: {
      sessionId: z.string(), title: z.string(), duration: z.number().optional(), speakerIds: z.array(z.string()).optional(),
    }},
    { name: "create_ticket_type", description: "Create a registration type.", params: { name: z.string(), description: z.string().optional() }},
    { name: "create_registration", description: "Register an attendee. ticketTypeId is optional — omit it to register without a type (uncategorised: paymentStatus defaults to COMPLIMENTARY, assign a type later; the hidden Faculty type is refused). For sponsor-paid attendees set paymentStatus='INCLUSIVE' and pass sponsorId (use list_sponsors to discover ids).", params: {
      email: z.string(), firstName: z.string(), lastName: z.string(),
      ticketTypeId: z.string().optional().describe("Optional — omit to register without a registration type."),
      additionalEmail: z.string().optional().describe("Secondary CC inbox auto-CC'd on registration emails."),
      title: z.enum(["DR", "MR", "MRS", "MS", "PROF"]).optional(),
      organization: z.string().optional(), status: z.enum(["PENDING", "CONFIRMED", "WAITLISTED"]).optional(),
      attendanceMode: z.enum(["IN_PERSON", "VIRTUAL"]).optional().describe("IN_PERSON (default) or VIRTUAL. Only meaningful on HYBRID events — VIRTUAL gets no entry barcode/badge, is uncapped (skips the seat count), and is priced via the ticket's virtualPrice."),
      paymentStatus: z.enum(MANUAL_PAYMENT_STATUSES).optional(),
      sponsorId: z.string().optional().describe("Sponsor id from Event.settings.sponsors[]. Required when paymentStatus is INCLUSIVE."),
      billingAccountId: z.string().optional().describe("\"Charge to another account\" — id of an active org BillingAccount (the attendee's hospital / a pharma grant). Invoice is addressed to that payer instead of the attendee. Orthogonal to paymentStatus (money still owed until the payer settles). Managed in Settings → Billing."),
      payerReference: z.string().optional().describe("Optional PO / grant reference printed on the invoice. Only meaningful with billingAccountId."),
      attendeeIsGuarantor: z.boolean().optional().describe("If true with a billingAccountId, the attendee stays guarantor for an unpaid third-party invoice. Default false."),
    }},
    { name: "send_bulk_email", description: "Reaches only this event's registrations or speakers, narrowed by the filters; it cannot email one person or an outside address (there is no single-recipient send), so never use it as a substitute for one. Email speakers or registrations through the shared send pipeline (per-event branding + custom-notification template applied; an unparsable status/payment filter is rejected with INVALID_FILTER instead of silently widening the audience). Use paymentStatusFilter='UNPAID' for the unpaid-chase workflow (registrations recipient only).", params: {
      recipientType: z.enum(["speakers", "registrations"]), emailType: z.string(),
      subject: z.string(), htmlMessage: z.string(),
      statusFilter: z.string().optional(),
      paymentStatusFilter: z.enum(["UNASSIGNED", "UNPAID", "PENDING", "PAID", "COMPLIMENTARY", "REFUNDED", "FAILED"]).optional(),
    }},
    { name: "create_abstract_theme", description: "Create an abstract theme.", params: { name: z.string() }},
    { name: "create_review_criterion", description: "Create a review criterion (weight 1-100; weights are meant to sum to 100 across criteria).", params: { name: z.string(), weight: z.number() }},
    { name: "update_review_criterion", description: "Update a review criterion's name, weight (1-100), and/or sortOrder. Provide at least one field.", params: { criterionId: z.string(), name: z.string().optional(), weight: z.number().optional(), sortOrder: z.number().optional() }},
    { name: "update_abstract_status", description: "Update abstract status. ACCEPTED/REJECTED require event.settings.requiredReviewCount submissions first; set force=true to bypass (logged as chair-override).", params: {
      abstractId: z.string(), status: z.enum(["UNDER_REVIEW", "ACCEPTED", "REJECTED", "REVISION_REQUESTED"]),
      force: z.boolean().optional(),
    }},
    { name: "assign_reviewer_to_abstract", description: "Assign a reviewer to a specific abstract. Role defaults to SECONDARY. Idempotent upsert — re-calling updates role and/or conflictFlag on an existing assignment. conflictFlag marks a conflict of interest and is ENFORCED: a conflicted reviewer is blocked from submitting a review. Sends no email: the reviewer sees the abstract in My Reviews, and the organiser sends the one Reviewer Invitation from the Reviewers page (Send invitation). A reviewer sees only the abstracts assigned to them. Assign people on the event's reviewer pool (list_reviewers): someone outside it is not managed on the Reviewers page and cannot be sent the invitation from it. An abstract's own author is refused (OWN_ABSTRACT).", params: {
      abstractId: z.string(), userId: z.string(),
      role: z.enum(["PRIMARY", "SECONDARY", "CONSULTING"]).optional(),
      conflictFlag: z.boolean().optional().describe("Conflict of interest. Enforced — a conflicted reviewer cannot score this abstract. Toggleable on re-call."),
    }},
    { name: "unassign_reviewer_from_abstract", description: "Remove a reviewer's per-abstract assignment. Any submission the reviewer already made is preserved (abstractReviewerId is set null).", params: {
      abstractId: z.string(), userId: z.string(),
    }},
    { name: "submit_abstract_review", description: "Create or update the current reviewer's submission (upserts on abstractId+reviewerUserId). criteriaScores is a map of {criterionId: score}, each score from 0 to the event's scoring scale (list_review_criteria returns scoreScale: 5, 10 or 100); overallScore 0-100 auto-computed from weighted criteria if omitted. Requires an authenticated user session: NOT available via API-key MCP (returns MCP_API_KEY_NOT_SUPPORTED). Use the /my-reviews portal, the in-app AI agent, or OAuth MCP with a per-user grant.", params: {
      abstractId: z.string(),
      criteriaScores: z.record(z.string(), z.number().int().min(0).max(MAX_REVIEW_SCORE_SCALE)).optional().describe("Each criterion's score: a whole number from 0 to the event's scoring scale (5, 10 or 100; list_review_criteria returns it as scoreScale)"),
      scoreScale: z.number().int().optional().describe("The scale the criteriaScores are given on: 5, 10 or 100. Send the event's scoreScale (from list_review_criteria) whenever criteriaScores is sent. Omitted, the scores are taken as out of 10 and refused on an event that uses another scale"),
      overallScore: z.number().int().min(0).max(100).optional(),
      reviewNotes: z.string().optional(),
      recommendedFormat: writtenRecommendationSchema.optional().describe("The presentation type the reviewer recommends: one of this event's recommendableFormats (get_event_info), by its key or its name in any case, e.g. \"Case report\" or CASE_REPORT, or Neither. The types are the organisation's and each event offers its own. Oral or Poster (ORAL_POSTER) is the author's either-way choice, never a recommendation: recommend Oral or Poster. Refused with INVALID_RECOMMENDED_FORMAT, which lists every choice as Name (KEY), when the event does not offer it"),
      confidence: z.number().int().min(1).max(5).optional(),
    }},
    { name: "admin_submit_review_on_behalf", description: "Org-admin: record a review on behalf of a specific human reviewer. Takes explicit reviewerUserId (the person whose scores these are). Available via API-key MCP because the attribution is explicit in the payload. Upserts on (abstractId, reviewerUserId) — same underlying row as submit_abstract_review. Audit trail flags the submission as source=mcp-on-behalf-of with actorUserId so 'X recorded by admin on behalf of Y' is traceable. The target reviewer must already be assigned to this abstract (assign_reviewer_to_abstract); being on the event's reviewer pool is not enough.", params: {
      abstractId: z.string(),
      reviewerUserId: z.string().describe("The User.id of the reviewer whose review you are recording"),
      criteriaScores: z.record(z.string(), z.number().int().min(0).max(MAX_REVIEW_SCORE_SCALE)).optional().describe("Each criterion's score: a whole number from 0 to the event's scoring scale (5, 10 or 100; list_review_criteria returns it as scoreScale)"),
      scoreScale: z.number().int().optional().describe("The scale the criteriaScores are given on: 5, 10 or 100. Send the event's scoreScale (from list_review_criteria) whenever criteriaScores is sent. Omitted, the scores are taken as out of 10 and refused on an event that uses another scale"),
      overallScore: z.number().int().min(0).max(100).optional(),
      reviewNotes: z.string().optional(),
      recommendedFormat: writtenRecommendationSchema.optional().describe("The presentation type the reviewer recommends: one of this event's recommendableFormats (get_event_info), by its key or its name in any case, e.g. \"Case report\" or CASE_REPORT, or Neither. The types are the organisation's and each event offers its own. Oral or Poster (ORAL_POSTER) is the author's either-way choice, never a recommendation: recommend Oral or Poster. Refused with INVALID_RECOMMENDED_FORMAT, which lists every choice as Name (KEY), when the event does not offer it"),
      confidence: z.number().int().min(1).max(5).optional(),
    }},
    { name: "get_abstract_scores", description: "Return all reviewer submissions on an abstract plus per-criterion + overall aggregates (mean/min/max, count). Each submission's recommendedFormat is a key, with recommendedFormatName beside it: report it by the name. Criterion scores and the perCriterion figures are out of the returned scoreScale (5, 10 or 100); overallScore and the overall figures are always out of 100.", params: {
      abstractId: z.string(),
    }},
    { name: "create_hotel", description: "Add a hotel.", params: {
      name: z.string(), address: z.string().optional(), stars: z.number().optional(),
      contactEmail: z.string().optional(), contactPhone: z.string().optional(),
    }},
    { name: "create_room_type", description: "Add a room type to a hotel. W2-F2 fix — MCP can now fully bootstrap accommodation: create_hotel → create_room_type → create_accommodation. capacity defaults to 2; currency defaults to USD.", params: {
      hotelId: z.string(),
      name: z.string(),
      totalRooms: z.number().int().min(1),
      pricePerNight: z.number().min(0),
      capacity: z.number().int().min(1).optional(),
      currency: z.string().optional(),
      description: z.string().optional(),
    }},
    { name: "update_room_type", description: "Update a room type's price, capacity, totalRooms, name, description, currency, or isActive. totalRooms cannot drop below current bookedRooms.", params: {
      roomTypeId: z.string(),
      name: z.string().optional(),
      description: z.string().optional(),
      pricePerNight: z.number().min(0).optional(),
      currency: z.string().optional(),
      capacity: z.number().int().min(1).optional(),
      totalRooms: z.number().int().min(0).optional(),
      isActive: z.boolean().optional(),
    }},
    { name: "delete_room_type", description: "Delete a room type. Soft-deletes (isActive=false) when bookings exist to preserve history; hard-deletes when no bookings.", params: {
      roomTypeId: z.string(),
    }},
    { name: "add_speaker_to_session", description: "Assign a speaker to a session with a role. W2-F3 fix — replaces the old delete-and-recreate workaround for day-of speaker swaps. Idempotent: re-calling with the same role is a no-op; calling with a different role updates the existing assignment. Roles: SPEAKER, MODERATOR, CHAIRPERSON, PANELIST.", params: {
      sessionId: z.string(),
      speakerId: z.string(),
      role: z.string().max(60).optional().describe("A built-in (SPEAKER, MODERATOR, CHAIRPERSON, PANELIST) or one of the organisation's own session roles by name, as list_sessions shows them in roleName. Defaults to SPEAKER."),
    }},
    { name: "remove_speaker_from_session", description: "Remove a speaker from a session. Idempotent — returns alreadyRemoved=true when the speaker wasn't assigned.", params: {
      sessionId: z.string(),
      speakerId: z.string(),
    }},
    { name: "replace_session_speakers", description: "Replace ALL speakers on a session in a single atomic operation. Use for day-of swaps: pass the new full speaker list. assignments=[] clears all speakers. Max 100 assignments per call.", params: {
      sessionId: z.string(),
      assignments: z.array(z.object({
        speakerId: z.string(),
        role: z.string().max(60).optional().describe("A built-in (SPEAKER, MODERATOR, CHAIRPERSON, PANELIST) or one of the organisation's own session roles by name, as list_sessions shows them in roleName. Defaults to SPEAKER."),
      })),
    }},
    { name: "check_in_registration", description: "Check in a registration. Desk-parity gates: UNPAID/PENDING → PAYMENT_REQUIRED (unless complimentary/free); CANCELLED → REGISTRATION_CANCELLED unless allowCancelled=true (override reactivates + re-claims the seat; may return CAPACITY_EXCEEDED).", params: { registrationId: z.string(), allowCancelled: z.boolean().optional() }},
    { name: "create_contact", description: "Create a contact.", params: {
      email: z.string(), firstName: z.string(), lastName: z.string(),
      organization: z.string().optional(), jobTitle: z.string().optional(),
      phone: z.string().optional(), city: z.string().optional(), country: z.string().optional(),
      tags: z.array(z.string()).optional(),
    }},
    // ─── Actions / updates ───
    { name: "update_registration", description: "Update a registration. Top-level: status, paymentStatus, ticketTypeId, pricingTierId, attendanceMode, badgeType, dtcmBarcode, notes. Nested attendee: title, names, org, jobTitle, phone, city, country, bio, specialty, tags, dietaryReqs. Changing ticketTypeId and/or pricingTierId reprices originalPrice (while unpaid, complimentary or sponsor-paid; refused with TIER_CHANGE_HAS_DISCOUNT on a registration that holds a promo code or discount and still owes: that code is taken off and put back by a person on the registration's Billing & Payments tab, there is no tool for it, and delete_promo_code or update_promo_code must NOT be used for this). paymentStatus accepts the admin-settable subset only (UNASSIGNED/UNPAID/PAID/COMPLIMENTARY/INCLUSIVE); PENDING/REFUNDED/FAILED are owned by the payment webhook + the credit-note-gated refund flow and are rejected. Pass `expectedUpdatedAt` (ISO timestamp from the row's `updatedAt` when you read it) to enable optimistic-lock concurrent-write protection: server returns code STALE_WRITE if another agent wrote in between.", params: {
      registrationId: z.string(),
      expectedUpdatedAt: z.string().datetime().optional().describe("Row's updatedAt at read time. When supplied, server rejects the write with STALE_WRITE if the row has changed since."),
      status: z.nativeEnum(RegistrationStatus).optional(),
      paymentStatus: z.enum(MANUAL_PAYMENT_STATUSES).optional().describe("Admin-settable subset — PENDING/REFUNDED/FAILED are webhook/refund-flow-owned and rejected (review H12)."),
      sponsorId: z.string().nullable().optional().describe("Sponsor attribution id from Event.settings.sponsors[]. Required when paymentStatus is INCLUSIVE. Pass null to clear an existing attribution. Use list_sponsors to discover ids."),
      billingAccountId: z.string().nullable().optional().describe("\"Charge to another account\" — id of an active org BillingAccount. Reassigns the payer; pass null to revert to self-pay (the fallback path). Orthogonal to paymentStatus. Managed in Settings → Billing."),
      payerReference: z.string().nullable().optional().describe("PO / grant reference printed on the invoice. Only meaningful with billingAccountId."),
      attendeeIsGuarantor: z.boolean().optional().describe("If true with a billingAccountId, the attendee stays guarantor for an unpaid third-party invoice."),
      ticketTypeId: z.string().optional(),
      pricingTierId: z.string().nullable().optional().describe("Pricing tier id (re-tier): an id, or null/empty for the base price. Reprices originalPrice. Allowed while UNPAID/PENDING/UNASSIGNED, and on COMPLIMENTARY/INCLUSIVE regs where the tier is a reporting label and nothing is charged; refused when PAID, REFUNDED or FAILED (TIER_CHANGE_REQUIRES_UNPAID) and with TIER_CHANGE_HAS_DISCOUNT if a promo/discount is applied. When ticketTypeId is ALSO changing, the tier is validated against the NEW type (PRICING_TIER_NOT_FOUND otherwise). A bare type change with no tier reprices to the new type's base, and is refused with TIER_CHANGE_HAS_DISCOUNT on a registration that holds a promo/discount unless it is, or this same call makes it, COMPLIMENTARY or INCLUSIVE. Tell the user to remove the code on the registration's Billing & Payments tab, change the type, then re-apply it there; never delete or edit the promo code itself."),
      attendanceMode: z.enum(["IN_PERSON", "VIRTUAL"]).optional().describe("Hybrid attendance: move the registration between in-person and virtual. virtual→in-person mints an entry barcode + claims a venue seat (returns CAPACITY_EXCEEDED if the type is sold out — the reg stays virtual); in-person→virtual releases the seat (keeps the barcode for audit). Does NOT recompute the amount owed (virtualPrice vs in-person price) — change paymentStatus separately if needed. Only meaningful on HYBRID events."),
      badgeType: z.string().nullable().optional(),
      dtcmBarcode: z.string().nullable().optional(),
      notes: z.string().optional(),
      attendee: z.object({
        title: z.enum(["DR", "MR", "MRS", "MS", "PROF", ""]).optional(),
        firstName: z.string().optional(),
        lastName: z.string().optional(),
        additionalEmail: z.string().optional().describe("Secondary CC inbox. Empty string clears it."),
        organization: z.string().optional(),
        jobTitle: z.string().optional(),
        phone: z.string().optional(),
        city: z.string().optional(),
        country: z.string().optional(),
        bio: z.string().optional(),
        specialty: z.string().optional(),
        tags: z.array(z.string()).optional(),
        dietaryReqs: z.string().optional(),
      }).optional(),
    }},
    { name: "update_speaker", description: "Update a speaker's status + details. status: INVITED/CONFIRMED/DECLINED/CANCELLED. Other fields: title, role, names, bio, organization, jobTitle, phone, city, state, zipCode, country, specialty, customSpecialty, website, photo, tags. Setting status to DECLINED/CANCELLED KEEPS the speaker's companion registration (badge + entry barcode) by default — pass cancelCompanionRegistration: true to also cancel it; the response reports the outcome. Pass `expectedUpdatedAt` (ISO timestamp from the row's `updatedAt` when you read it) to enable optimistic-lock concurrent-write protection — server returns code STALE_WRITE if another agent wrote in between.", params: {
      speakerId: z.string(),
      expectedUpdatedAt: z.string().datetime().optional().describe("Row's updatedAt at read time. When supplied, server rejects the write with STALE_WRITE if the row has changed since."),
      status: z.enum(["INVITED", "CONFIRMED", "DECLINED", "CANCELLED"]).optional(),
      cancelCompanionRegistration: z.boolean().optional().describe("When status moves to DECLINED/CANCELLED: true also cancels the speaker's auto-created companion registration (revokes badge + entry barcode). Default false = keep it (they may still attend). Real self-registered registrations are never touched."),
      title: z.enum(["DR", "MR", "MRS", "MS", "PROF", ""]).optional(),
      role: z.string().max(100).optional().describe("Profession category: one of the organisation's Role answers, by key or label. Empty string clears it."),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      additionalEmail: z.string().optional().describe("Secondary CC inbox. Empty string clears it."),
      bio: z.string().optional(),
      organization: z.string().optional(),
      jobTitle: z.string().optional(),
      phone: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      zipCode: z.string().optional(),
      country: z.string().optional(),
      specialty: z.string().optional(),
      customSpecialty: z.string().optional().describe("Free text when specialty is \"Others\"."),
      website: z.string().optional(),
      photo: z.string().nullable().optional(),
      tags: z.array(z.string()).optional(),
    }},
    { name: "update_session", description: "Update a session's metadata. Validates that startTime/endTime fall within the parent event's date range. Does NOT touch topics or speakers — use add_topic_to_session / add_speaker_to_session for those. Pass `expectedUpdatedAt` (ISO timestamp from the row's `updatedAt` when you read it) to enable optimistic-lock concurrent-write protection — server returns code STALE_WRITE if another agent wrote in between.", params: {
      sessionId: z.string(),
      expectedUpdatedAt: z.string().datetime().optional().describe("Row's updatedAt at read time. When supplied, server rejects the write with STALE_WRITE if the row has changed since."),
      name: z.string().optional(),
      description: z.string().optional(),
      startTime: z.string().optional().describe("ISO 8601 datetime"),
      endTime: z.string().optional().describe("ISO 8601 datetime"),
      location: z.string().optional(),
      capacity: z.number().optional(),
      trackId: z.string().nullable().optional(),
      status: z.enum(["DRAFT", "SCHEDULED", "LIVE", "COMPLETED", "CANCELLED"]).optional(),
      type: z.enum(["SESSION", "WORKSHOP", "SYMPOSIUM", "REGISTRATION", "BREAK", "LUNCH", "NETWORKING"]).optional().describe("Program types (SESSION/WORKSHOP/SYMPOSIUM) or a break item (plain agenda time block). Converting to a break item is rejected with BREAK_ITEM_HAS_PROGRAM while the session still has speakers or topics."),
    }},
    { name: "bulk_update_registration_status", description: "Bulk-update status and/or paymentStatus on up to 200 registrations in a single transaction. Returns count of rows updated. paymentStatus accepts the admin-settable subset only (UNASSIGNED/UNPAID/PAID/COMPLIMENTARY/INCLUSIVE) — PENDING/REFUNDED/FAILED are owned by the payment webhook + the credit-note-gated refund flow and are rejected.", params: {
      registrationIds: z.array(z.string()).max(200),
      status: z.nativeEnum(RegistrationStatus).optional(),
      paymentStatus: z.enum(MANUAL_PAYMENT_STATUSES).optional().describe("Admin-settable subset — PENDING/REFUNDED/FAILED are webhook/refund-flow-owned and rejected (review H12)."),
    }},
    // ─── Sponsor + promo + email writes ───
    { name: "upsert_sponsors", description: "Update the sponsor list for this event. mode='merge' (the default since Sep 2, 2026) overlays incoming rows onto the existing list by id, or failing that by case-insensitive (name, tier) composite, and APPENDS unmatched rows without deleting anything; mode='replace' deletes every sponsor not in the passed array (the dashboard's save-all). Pass replace only when the person wants the whole list rewritten. Each sponsor needs { name, tier?, logoUrl?, websiteUrl?, description? }. URL scheme whitelist rejects javascript: and data: URLs.", params: {
      mode: z.enum(["replace", "merge"]).optional(),
      sponsors: z.array(z.object({
        id: z.string().optional(),
        name: z.string(),
        tier: z.string().max(60).optional().describe("A tier key from list_sponsors availableTiers: the standard platinum, gold, silver, bronze, partner, exhibitor, plus any the organisation added."),
        logoUrl: z.string().optional(),
        websiteUrl: z.string().optional(),
        description: z.string().optional(),
      })),
    }},
    { name: "create_promo_code", description: "Create a discount/promo code. discountType: PERCENTAGE (value 1-100) or FIXED_AMOUNT. Optional: description, currency, maxUses, maxUsesPerEmail, validFrom, validUntil, ticketTypeIds (restricts applicability), sponsorId (attributes the code to a sponsor so its registrations report under them; use list_sponsors to find the id).", params: {
      code: z.string(),
      discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
      discountValue: z.number(),
      description: z.string().optional(),
      currency: z.string().optional(),
      maxUses: z.number().optional(),
      maxUsesPerEmail: z.number().optional(),
      validFrom: z.string().optional(),
      validUntil: z.string().optional(),
      isActive: z.boolean().optional(),
      ticketTypeIds: z.array(z.string()).optional(),
      sponsorId: z.string().optional(),
    }},
    { name: "update_promo_code", description: "Update a promo code. Any field can be changed. Code itself is immutable, delete and recreate if needed. sponsorId attributes the code to a sponsor so its registrations report under them (use list_sponsors for the id); pass null to clear the attribution.", params: {
      promoCodeId: z.string(),
      description: z.string().nullable().optional(),
      discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]).optional(),
      discountValue: z.number().optional(),
      maxUses: z.number().nullable().optional(),
      validFrom: z.string().nullable().optional(),
      validUntil: z.string().nullable().optional(),
      isActive: z.boolean().optional(),
      sponsorId: z.string().nullable().optional(),
    }},
    { name: "delete_promo_code", description: "Soft-delete a promo code by setting isActive=false. Usage history is preserved. Hard delete is dashboard-only.", params: {
      promoCodeId: z.string(),
    }},
    { name: "cancel_scheduled_email", description: "Cancel a PENDING scheduled email. Only works on status=PENDING rows — already-sent or already-processing emails cannot be cancelled.", params: {
      scheduledEmailId: z.string(),
    }},
    // ─── Certificate template writes ───
    { name: "create_certificate_template", description: "Create a new CertificateTemplate row. v3 multi-template model — an event can have N templates per category (e.g. 'Standard Attendance', 'VIP Attendance', 'Chairman Appreciation'). backgroundPdfUrl + textBoxes are optional at create; typically uploaded + dragged via the dashboard canvas editor afterwards. Upload PDFs via POST /api/upload/pdf first to get a usable /uploads/... URL. The cover email is the event's Certificate Delivery email template for the category (edit it with update_email_template); a template carries no cover wording of its own.", params: {
      name: z.string().min(1).max(120),
      category: z.enum(["ATTENDANCE", "APPRECIATION"]),
      backgroundPdfUrl: z.string().nullable().optional(),
      textBoxes: z.array(z.object({
        id: z.string().min(1).max(64),
        content: z.string().max(500),
        x: z.number().min(0).max(20000),
        y: z.number().min(0).max(20000),
        width: z.number().min(1).max(20000),
        height: z.number().min(1).max(20000),
        font: z.enum([
          "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique",
          "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic",
          "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique",
        ]),
        size: z.number().min(4).max(120),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        align: z.enum(["left", "center", "right"]),
      })).max(40).optional(),
      // Role/designation this template certifies — drives the {{role}} token
      // (e.g. "Speaker", "Moderator", "Organizing Committee"). One person can
      // hold several role-specific certs (one per template).
      role: z.string().max(120).nullable().optional(),
      // Static per-template CME hours — drives {{cmeHours}}, overriding the
      // event-level CME hours when set. Entered manually per template.
      cmeHours: cmeHoursField.nullable().optional(),
      // Survey-gated auto-issue: when true, issued automatically (rendered +
      // emailed) to the people ASSIGNED the template (assign_certificate)
      // once they answer the certificate survey. Nobody is assigned a new
      // template, so nothing is sent until people are.
      autoIssueOnSurvey: z.boolean().optional(),
    }},
    { name: "update_certificate_template", description: "Patch a CertificateTemplate by id. Change name, background PDF, text box positions, sortOrder, role, cmeHours, or survey auto-issue (autoIssueOnSurvey). WHO receives the template is the people assigned it (assign_certificate), never a tag. Turning autoIssueOnSurvey ON sends the certificate at once to everyone assigned who has already answered the certificate survey: the call is refused with code CONFIRM_SEND_NOW and a sendNow count (every certificate those people are then sent, other templates they were already owed included) until you tell the user that number and they agree, then call again with confirmSendNow set to that number. Sending needs the Issue certificates permission; without it the call is refused with SEND_NOW_NOT_PERMITTED and nothing changes. Pass null on role/cmeHours to clear. The cover email is not on the template: edit the event's Certificate Delivery email template with update_email_template. Partial: only fields you include get updated; existing fields preserved. Category is immutable post-create (would invalidate IssuedCertificate audit rows; delete + recreate to change category). Find templateIds via list_certificate_templates.", params: {
      templateId: z.string().min(1),
      name: z.string().min(1).max(120).optional(),
      backgroundPdfUrl: z.string().nullable().optional(),
      textBoxes: z.array(z.object({
        id: z.string().min(1).max(64),
        content: z.string().max(500),
        x: z.number().min(0).max(20000),
        y: z.number().min(0).max(20000),
        width: z.number().min(1).max(20000),
        height: z.number().min(1).max(20000),
        font: z.enum([
          "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique",
          "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic",
          "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique",
        ]),
        size: z.number().min(4).max(120),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        align: z.enum(["left", "center", "right"]),
      })).max(40).optional(),
      sortOrder: z.number().int().min(0).max(9999).optional(),
      role: z.string().max(120).nullable().optional(),
      cmeHours: cmeHoursField.nullable().optional(),
      autoIssueOnSurvey: z.boolean().optional(),
      // Only after the user agreed to the sendNow count a CONFIRM_SEND_NOW refusal reported.
      confirmSendNow: z.number().int().min(0).optional().describe("The number of certificates (the sendNow of a CONFIRM_SEND_NOW refusal) the user agreed to send now."),
    }},
    { name: "assign_certificate", description: "Assign a certificate template to people: the assignment is what decides who receives it, on every path (the Issue run, the bulk certificate email, the person's own card and survey auto-issue). An ATTENDANCE template takes registrationIds, an APPRECIATION template takes speakerIds; or pass emails (for example an attendance export from the webinar platform) and they are matched to this event's registrations (or speakers, for an appreciation template), with the addresses nobody has returned in unmatched. Pass exactly one of the three. Already-assigned people are left as they are; a cancelled registration is skipped. If the template auto-issues on the survey and some of these people have ALREADY answered it, their certificates would be emailed at once: the call is then refused with code CONFIRM_SEND_NOW and a sendNow count (every certificate those people are then sent, other templates they were already owed included). Tell the user that number and call again with confirmSendNow set to that number only once they agree. Sending needs the Issue certificates permission; without it the call is refused with SEND_NOW_NOT_PERMITTED and nothing changes. Assigning alone sends nothing otherwise. Find templateIds via list_certificate_templates and people via list_registrations / list_speakers.", params: {
      templateId: z.string().min(1),
      registrationIds: z.array(z.string().min(1)).max(500).optional(),
      speakerIds: z.array(z.string().min(1)).max(500).optional(),
      emails: z.array(z.string().max(320)).max(500).optional(),
      confirmSendNow: z.number().int().min(0).optional().describe("The number of certificates (the sendNow of a CONFIRM_SEND_NOW refusal) the user agreed to send now."),
    }},
    { name: "unassign_certificate", description: "Take people off a certificate template's list so they no longer receive it. Pass registrationIds (ATTENDANCE template) or speakerIds (APPRECIATION template). Someone who already HOLDS the certificate stays on the list and is counted in keptIssued: taking a certificate back is revoking it, which is done in the dashboard. A certificate already being rendered or sent still goes out.", params: {
      templateId: z.string().min(1),
      registrationIds: z.array(z.string().min(1)).max(500).optional(),
      speakerIds: z.array(z.string().min(1)).max(500).optional(),
    }},
    { name: "update_cme_settings", description: "Patch event-level CME hours + accrediting bodies. Event-level data consumed via {{cmeHours}} / {{accreditationBody}} / {{accreditationReference}} tokens on either cert type's text boxes (not a separate cert type any more — collapsed 2026-06-02). Provide at least one of cmeHours or accreditations.", params: {
      cmeHours: cmeHoursField.nullable().optional(),
      accreditations: z.array(z.object({
        body: z.enum(["DHA", "DOH", "SCFHS", "EACCME", "ACCME", "OTHER"]),
        reference: z.string().min(1).max(120),
        hours: cmeHoursField.optional(),
        officialStatement: z.string().max(500).optional(),
      })).max(5).optional(),
    }},
    { name: "upload_speaker_agreement_template", description: "Upload a .docx mail-merge template for speaker agreements. MCP is JSON-RPC only (no multipart), so pass the file as base64Content (base64-encoded .docx bytes). Enforces the same 2MB cap, DOCX MIME magic-byte check, and 10/hr/user rate limit as the dashboard upload. Replaces any existing template (previous file is unlinked from disk). Use {token} placeholders in the .docx for mail-merge — tokens available from get_speaker_agreement_template notes.", params: {
      filename: z.string().describe("Must end with .docx — used for display only; storage filename is a UUID"),
      base64Content: z.string().describe("base64-encoded .docx bytes (max ~2.7MB base64 / 2MB decoded)"),
    }},
    // ─── Accommodation writes ───
    { name: "create_accommodation", description: "Book a room for a registration or speaker. Requires roomTypeId, checkIn, checkOut (ISO 8601). Atomic — won't overbook. Use list_room_types first to get roomTypeId + availability.", params: {
      registrationId: z.string().optional(),
      speakerId: z.string().optional(),
      roomTypeId: z.string(),
      checkIn: z.string(),
      checkOut: z.string(),
      guestCount: z.number().optional(),
      specialRequests: z.string().optional(),
    }},
    { name: "update_accommodation_status", description: "Change accommodation status: PENDING / CONFIRMED / CHECKED_IN / CHECKED_OUT / CANCELLED. Cancelling releases the room; reinstating re-checks availability. Pass `expectedUpdatedAt` (ISO timestamp from the row's `updatedAt` when you read it) to enable optimistic-lock concurrent-write protection — server returns code STALE_WRITE if another agent wrote in between.", params: {
      accommodationId: z.string(),
      expectedUpdatedAt: z.string().datetime().optional().describe("Row's updatedAt at read time. When supplied, server rejects the write with STALE_WRITE if the row has changed since."),
      status: z.enum(["PENDING", "CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED"]),
    }},
    // ─── Invoice writes ───
    { name: "create_invoice", description: "Generate an invoice for a registration. Uses event's invoice counter for numbering. Requires event.code to be set (otherwise errors with clear message). dueDate defaults to 30 days from now. Does NOT auto-send — use send_invoice separately.", params: {
      registrationId: z.string(),
      dueDate: z.string().optional().describe("ISO 8601 datetime"),
    }},
    { name: "send_invoice", description: "Email an existing invoice PDF to the attendee. Status transitions handled internally.", params: {
      invoiceId: z.string(),
    }},
    { name: "update_invoice_status", description: "Set invoice status — CANCELLED or OVERDUE only (parity with the dashboard). PAID is minted by the payment flows (Stripe webhook / desk Record Payment) and REFUNDED by the credit-note-gated refund flow; setting either as a bare flag is rejected because it would desync the invoice from the registration and Payment rows.", params: {
      invoiceId: z.string(),
      status: z.enum(["CANCELLED", "OVERDUE"]),
    }},
    // ─── Email template writes ───
    { name: "create_email_template", description: "Create a NEW custom email template on the event, with its own name and slug (a faculty welcome, joining instructions, a sponsor briefing), typically from a draft the person gives you. Not for the built-in templates (speaker-invitation, registration-confirmation, payment-reminder, ...): to give the event its own version of one of those, call update_email_template with that slug. Requires name, subject and htmlContent (the body as HTML); the slug is derived from the name when omitted. Write the body with the tokens the send fills per recipient: {{speakerName}} or {{firstName}} in the greeting, {{eventName}}, {{eventDate}}, {{eventVenue}}, {{organizerSignature}} at the end; for speakers also {{presentationDetails}} (their sessions) and {{agreementBlock}} (the Review & Agree button). Use only existing tokens: a token no sender fills is refused (UNKNOWN_TOKENS, with allowedTokens to choose from), never invented; anything else, such as the number of nights or a flight entitlement, is written out in words. The saved template is sent from Communications (bulk, any audience) or a speaker's Send Email menu; send_bulk_email does not take a saved template.", params: {
      name: z.string(),
      subject: z.string(),
      htmlContent: z.string(),
      textContent: z.string().optional(),
      slug: z.string().optional(),
    }},
    { name: "update_email_template", description: "Customize an event-level email template by slug: a built-in one ('speaker-invitation', 'registration-confirmation', 'payment-reminder'; creates the event's own copy from the default if none exists yet) or a custom one made with create_email_template. Pass any subset of subject / htmlContent / textContent. When you replace htmlContent, keep the tokens the send fills, or write them into the new text: {{speakerName}}, {{presentationDetails}} and {{agreementBlock}} (the Review & Agree button) on the speaker invitation, {{paymentBlock}} on the registration confirmation; a body without them sends without those parts. Use only existing tokens: an invented one is refused (UNKNOWN_TOKENS, with allowedTokens to choose from), and a built-in template's body that keeps none of its tokens is refused too (TEMPLATE_TOKENS_DROPPED): make a new template with create_email_template instead.", params: {
      slug: z.string(),
      subject: z.string().optional(),
      htmlContent: z.string().optional(),
      textContent: z.string().optional(),
      name: z.string().optional(),
    }},
    { name: "duplicate_email_template", description: "Copy an email template on this event, built-in or custom, by its slug (e.g. 'speaker-invitation'). The copy is a new custom template with the same subject and body, named '<name> (copy)' with slug '<slug>-copy' (numbered when taken) unless you pass a name. It starts DISABLED: it is not offered for sending until someone switches it on in its editor on the Email Templates page, so tell the person that. Its tokens carry over; speaker tokens fill when it is sent to speakers. To change the copy's text afterwards, call update_email_template with the new slug.", params: {
      slug: z.string(),
      name: z.string().optional(),
    }},
    { name: "reset_email_template", description: "Remove the event-specific override for an email template. Subsequent sends will use the system default.", params: {
      slug: z.string(),
    }},
    // ─── Bulk creates ───
    { name: "create_speakers_bulk", description: "Bulk-create up to 100 speakers in one call. Returns per-row { created, errors } so one bad row doesn't kill the batch. Pre-dedups by email within the payload. Each speaker needs email/firstName/lastName; optional title, role (profession), bio, organization, jobTitle, phone, additionalEmail, photo, city, state, zipCode, country, specialty, registrationType, tags, status (INVITED/CONFIRMED). Every row is synced to the org contact store; each speaker also gets a companion registration (badge/barcode/check-in).", params: {
      speakers: z.array(z.object({
        email: z.string(),
        firstName: z.string(),
        lastName: z.string(),
        title: z.enum(["DR", "MR", "MRS", "MS", "PROF"]).optional(),
        role: z.string().max(100).optional().describe("Profession category: one of the organisation's Role answers, by key or label (for MM Group: PHYSICIAN, PHARMA, ...). Also becomes the companion registration's type display."),
        bio: z.string().optional(),
        organization: z.string().optional(),
        jobTitle: z.string().optional(),
        phone: z.string().optional(),
        additionalEmail: z.string().optional(),
        photo: z.string().optional(),
        city: z.string().optional(),
        state: z.string().optional(),
        zipCode: z.string().optional(),
        country: z.string().optional(),
        specialty: z.string().optional(),
        registrationType: z.string().optional(),
        tags: z.array(z.string()).optional(),
        status: z.enum(["INVITED", "CONFIRMED"]).optional(),
      })).min(1).max(100),
    }},
    { name: "create_registrations_bulk", description: "Bulk-create up to 100 registrations in one call. Returns per-row { created, errors }. Pre-dedups by email within the payload; CANCELLED rows don't block a re-registration. Each row needs email/firstName/lastName/ticketTypeId; optional title, organization, jobTitle, phone, country, specialty, status (PENDING/CONFIRMED/WAITLISTED, default CONFIRMED — an approval-gated ticket type forces PENDING). Sales windows are enforced per row (SALES_NOT_STARTED/SALES_ENDED). Paid tickets start UNASSIGNED and each paying registrant is emailed their confirmation + quote/pay link; free tickets start COMPLIMENTARY (no email). Use list_ticket_types to get ticketTypeId.", params: {
      registrations: z.array(z.object({
        email: z.string(),
        firstName: z.string(),
        lastName: z.string(),
        ticketTypeId: z.string(),
        title: z.enum(["DR", "MR", "MRS", "MS", "PROF"]).optional(),
        organization: z.string().optional(),
        jobTitle: z.string().optional(),
        phone: z.string().optional(),
        country: z.string().optional(),
        specialty: z.string().optional(),
        status: z.enum(["PENDING", "CONFIRMED", "WAITLISTED"]).optional(),
      })).min(1).max(100),
    }},
    { name: "create_live_poll", description: "Draft a live poll on the webinar (WEBINAR events only). It is saved as a DRAFT and is NOT shown to attendees: a person launches it from the Webinar Console. You cannot launch, close or edit polls. 2 to 6 options, no two the same. Limits: 30 drafts an hour, at most 20 drafts waiting per webinar, and a question that matches a waiting draft is refused. For several polls, call once per poll.", params: {
      question: z.string().describe("The question, 3 to 300 characters"),
      options: z.array(z.string()).min(2).max(6).describe("The answer options, 2 to 6, each up to 120 characters"),
      allowMultiple: z.boolean().optional().describe("Voters may pick more than one option (default false)"),
    }},
    { name: "create_survey", description: "Create an extra survey on the event. It is created CLOSED, so nobody can answer it until a person opens it on the Survey page; it is never the certificate (CME) survey. You cannot open, edit or delete surveys, or write their intro and thank-you text. Question types: rating_1_to_5, single_select (2 to 20 options), text. 1 to 50 questions. Limits: 5 surveys an hour, at most 10 surveys per event, and a name the event already uses is refused.", params: {
      name: z.string().describe("Survey name, 1 to 120 characters"),
      questions: z.array(z.object({
        type: z.enum(["rating_1_to_5", "single_select", "text"]),
        label: z.string().describe("The question as attendees see it, up to 500 characters"),
        required: z.boolean().optional().describe("Default false"),
        options: z.array(z.string()).optional().describe("single_select only: 2 to 20 options"),
        maxLength: z.number().int().optional().describe("text only: longest answer, default 2000"),
      })).min(1).max(50),
      responseMode: z.enum(["ONCE", "ONCE_PER_DAY"]).optional().describe("How often one person may answer (default ONCE)"),
    }},
    { name: "create_zoom_meeting", description: "Create a Zoom meeting or webinar linked to an existing session. Requires Zoom to be configured for the organization and enabled for the event. Irreversible on the Zoom side: confirm with the person first.", params: {
      sessionId: z.string().describe("ID of the session to link the Zoom meeting to"),
      meetingType: z.enum(["MEETING", "WEBINAR", "WEBINAR_SERIES"]).optional().describe("Type of Zoom meeting (default: MEETING)"),
      passcode: z.string().max(10).optional().describe("Optional meeting passcode (max 10 chars)"),
      waitingRoom: z.boolean().optional().describe("Enable waiting room (default: true)"),
    }},
  ];

  // Register all event-level tools (scoped to authenticated org)
  for (const t of [...readTools, ...writeTools]) {
    // The actions that cannot be undone, or that reach many people at once,
    // pause for the person: an MCP client must ask them and call again with
    // confirm: true (the in-app door strips this parameter from what its
    // model sees and sets it only after the Approve click). See approvals.ts.
    const needsApproval = requiresApproval(t.name);
    const params = needsApproval
      ? {
          ...t.params,
          [APPROVAL_CONFIRM_PARAM]: z
            .boolean()
            .optional()
            .describe("This action needs the person's explicit approval. Tell them exactly what will happen, wait for their yes, then call again with confirm: true."),
        }
      : t.params;
    server.tool(
      t.name, t.description,
      { eventId: z.string().describe("Event ID"), ...params },
      async (args) => safeTool(t.name, async () => {
        const { eventId, ...rest } = args;
        const input = rest as Record<string, unknown>;
        const confirmed = input[APPROVAL_CONFIRM_PARAM] === true;
        delete input[APPROVAL_CONFIRM_PARAM];
        if (needsApproval && !confirmed) {
          apiLogger.info({ msg: "mcp:approval-required", tool: t.name, eventId, organizationId, source: SOURCE });
          return JSON.stringify({
            error: `"" needs the person's explicit approval. Tell them exactly what will happen (who is affected, how many), wait for their yes, then call it again with confirm: true.`,
            code: APPROVAL_REQUIRED_CODE,
          }, null, 2);
        }
        const orgId = await getOrgIdSecure(eventId as string, organizationId);
        return runTool(t.agentTool || t.name, input, { eventId: eventId as string, organizationId: orgId, userId: SYSTEM_USER_ID, source: SOURCE, counters: { creates: 0, emailsSent: 0 }, principal: toolPrincipal });
      }),
    );
  }

  // ── MCP Resources ──────────────────────────────────────────────────────────

  // Static resource: all events (scoped to authenticated org)
  server.resource(
    "events-list",
    "ea-sys://events",
    { description: "List of all events in the organization" },
    async (uri) => safeResource("events-list", uri.href, async () => {
      const events = await db.event.findMany({
        where: { organizationId },
        select: { id: true, name: true, slug: true, status: true, startDate: true, endDate: true, venue: true, city: true,
          _count: { select: { registrations: true, speakers: true, eventSessions: true } } },
        orderBy: { startDate: "desc" },
      });
      return { contents: [{ uri: uri.href, text: JSON.stringify(events, null, 2), mimeType: "application/json" }] };
    })
  );

  // Template resources: per-event data
  const eventResourceTemplate = new ResourceTemplate("ea-sys://events/{eventId}/info", { list: undefined });

  server.resource(
    "event-info", eventResourceTemplate,
    { description: "Event details including name, dates, venue, status, and counts" },
    async (uri, params) => safeResource("event-info", String(uri), async () => {
      const eventId = String(params.eventId);
      const event = await db.event.findFirst({
        where: { id: eventId, organizationId },
        select: {
          id: true, name: true, slug: true, status: true, eventType: true,
          startDate: true, endDate: true, venue: true, city: true, country: true,
          _count: { select: { registrations: true, speakers: true, eventSessions: true, tracks: true, abstracts: true } },
        },
      });
      if (!event) return { contents: [{ uri: String(uri), text: "Event not found.", mimeType: "text/plain" }] };
      return { contents: [{ uri: String(uri), text: JSON.stringify(event, null, 2), mimeType: "application/json" }] };
    })
  );

  // Helper: verify eventId belongs to this org (for resources)
  async function verifyEventAccess(eventId: string): Promise<boolean> {
    const event = await db.event.findFirst({ where: { id: eventId, organizationId }, select: { id: true } });
    return !!event;
  }

  server.resource(
    "event-registrations-summary",
    new ResourceTemplate("ea-sys://events/{eventId}/registrations/summary", { list: undefined }),
    { description: "Registration counts by status and payment status" },
    async (uri, params) => safeResource("event-registrations-summary", String(uri), async () => {
      const eventId = String(params.eventId);
      if (!await verifyEventAccess(eventId)) return { contents: [{ uri: String(uri), text: "Event not found or access denied.", mimeType: "text/plain" }] };
      // tenancy: Registration is swept — the read must ride the tenant store.
      return runWithTenant(organizationId, async () => {
      const [byStatus, byPayment] = await Promise.all([
        db.registration.groupBy({ by: ["status"], where: { eventId, ...EXCLUDE_FACULTY_WHERE }, _count: true }),
        db.registration.groupBy({ by: ["paymentStatus"], where: { eventId, ...EXCLUDE_FACULTY_WHERE }, _count: true }),
      ]);
      const data = {
        byStatus: Object.fromEntries(byStatus.map(r => [r.status, r._count])),
        byPayment: Object.fromEntries(byPayment.map(r => [r.paymentStatus, r._count])),
        total: byStatus.reduce((s, r) => s + r._count, 0),
      };
      return { contents: [{ uri: String(uri), text: JSON.stringify(data, null, 2), mimeType: "application/json" }] };
      });
    })
  );

  server.resource(
    "event-speakers",
    new ResourceTemplate("ea-sys://events/{eventId}/speakers", { list: undefined }),
    { description: "All speakers with status" },
    async (uri, params) => safeResource("event-speakers", String(uri), async () => {
      const eventId = String(params.eventId);
      if (!await verifyEventAccess(eventId)) return { contents: [{ uri: String(uri), text: "Event not found or access denied.", mimeType: "text/plain" }] };
      // tenancy: Speaker is swept — the read must ride the tenant store.
      return runWithTenant(organizationId, async () => {
      const speakers = await db.speaker.findMany({
        where: { eventId },
        select: { id: true, firstName: true, lastName: true, email: true, status: true, organization: true, specialty: true },
        orderBy: { lastName: "asc" },
      });
      return { contents: [{ uri: String(uri), text: JSON.stringify(speakers, null, 2), mimeType: "application/json" }] };
      });
    })
  );

  server.resource(
    "event-agenda",
    new ResourceTemplate("ea-sys://events/{eventId}/agenda", { list: undefined }),
    { description: "Full session agenda with tracks and speakers" },
    async (uri, params) => safeResource("event-agenda", String(uri), async () => {
      const eventId = String(params.eventId);
      if (!await verifyEventAccess(eventId)) return { contents: [{ uri: String(uri), text: "Event not found or access denied.", mimeType: "text/plain" }] };
      // tenancy: EventSession + SessionTopic/SessionSpeaker/TopicSpeaker are swept
      // (Sessions sweep) — the read must ride the tenant store.
      return runWithTenant(organizationId, async () => {
      const sessions = await db.eventSession.findMany({
        where: { eventId },
        select: {
          id: true, name: true, startTime: true, endTime: true, location: true,
          track: { select: { name: true, color: true } },
          // customRoleKey: a role the organisation added (session-roles.ts); role is its duty's built-in.
          speakers: { select: { role: true, customRoleKey: true, speaker: { select: { firstName: true, lastName: true } } } },
          // presenterLabel: a Panel Discussion / Q&A preset's "Presented by" (ALL | ALL_FACULTY | ALL_ABOVE) in place of speakers.
          topics: { select: { title: true, duration: true, presenterLabel: true, speakers: { select: { speaker: { select: { firstName: true, lastName: true } } } } } },
        },
        orderBy: { startTime: "asc" },
      });
      return { contents: [{ uri: String(uri), text: JSON.stringify(sessions, null, 2), mimeType: "application/json" }] };
      });
    })
  );

  server.resource(
    "event-abstracts-summary",
    new ResourceTemplate("ea-sys://events/{eventId}/abstracts/summary", { list: undefined }),
    { description: "Abstract counts by status and theme" },
    async (uri, params) => safeResource("event-abstracts-summary", String(uri), async () => {
      const eventId = String(params.eventId);
      if (!await verifyEventAccess(eventId)) return { contents: [{ uri: String(uri), text: "Event not found or access denied.", mimeType: "text/plain" }] };
      // tenancy: Abstract + AbstractTheme are swept — the reads must ride the store.
      return runWithTenant(organizationId, async () => {
      const [byStatus, byTheme] = await Promise.all([
        db.abstract.groupBy({ by: ["status"], where: { eventId }, _count: true }),
        db.abstract.groupBy({ by: ["themeId"], where: { eventId, themeId: { not: null } }, _count: true }),
      ]);
      const themes = byTheme.length > 0
        ? await db.abstractTheme.findMany({ where: { id: { in: byTheme.map(t => t.themeId!).filter(Boolean) } }, select: { id: true, name: true } })
        : [];
      const themeMap = new Map(themes.map(t => [t.id, t.name]));
      const data = {
        byStatus: Object.fromEntries(byStatus.map(r => [r.status, r._count])),
        byTheme: Object.fromEntries(byTheme.map(r => [themeMap.get(r.themeId!) || r.themeId, r._count])),
        total: byStatus.reduce((s, r) => s + r._count, 0),
      };
      return { contents: [{ uri: String(uri), text: JSON.stringify(data, null, 2), mimeType: "application/json" }] };
      });
    })
  );

  // ── MCP Prompts ───────────────────────────────────────────────────────────

  server.prompt(
    "setup-event",
    "Step-by-step guide to set up a new event with tracks, registration types, and sessions.",
    { eventId: z.string().describe("Event ID") },
    async ({ eventId }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `I need to set up event ${eventId}. Please help me:\n1. First, get the event info to understand the current state\n2. Create tracks for organizing sessions (e.g. Keynote, Technical, Workshop)\n3. Create registration types (e.g. Delegate, VIP, Student)\n4. Create sessions with speakers assigned to tracks\n\nStart by getting the event info, then guide me through each step.`,
        },
      }],
    })
  );

  server.prompt(
    "registration-report",
    "Generate a comprehensive registration and payment report for an event.",
    { eventId: z.string().describe("Event ID") },
    async ({ eventId }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `Generate a comprehensive registration report for event ${eventId}. Include:\n1. Total registrations by status (confirmed, pending, cancelled, waitlisted)\n2. Payment breakdown (paid, unpaid, complimentary, refunded)\n3. Registration types breakdown\n4. Check-in rate\n\nUse get_event_stats and list_registrations to gather the data, then present a clear summary.`,
        },
      }],
    })
  );

  server.prompt(
    "speaker-management",
    "Manage speakers: list, invite, and track confirmations.",
    { eventId: z.string().describe("Event ID") },
    async ({ eventId }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `Help me manage speakers for event ${eventId}. Start by listing all speakers and their status, then help me:\n1. Identify speakers who haven't confirmed yet\n2. Draft invitation emails for new speakers\n3. Check which sessions still need speakers\n\nStart with list_speakers to see the current state.`,
        },
      }],
    })
  );

  server.prompt(
    "agenda-builder",
    "Build event agenda: create tracks, sessions, and assign speakers.",
    { eventId: z.string().describe("Event ID") },
    async ({ eventId }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `Help me build the agenda for event ${eventId}. I need to:\n1. Review existing tracks (or create new ones)\n2. Create sessions with proper time slots\n3. Assign speakers to sessions\n4. Add topics within sessions if needed\n\nStart by getting the event info and listing existing tracks and speakers.`,
        },
      }],
    })
  );

  server.prompt(
    "abstract-review",
    "Review workflow: assign reviewers, check scores, update statuses.",
    { eventId: z.string().describe("Event ID") },
    async ({ eventId }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `Help me manage the abstract review process for event ${eventId}. I need to:\n1. See current abstract submissions and their statuses\n2. Check review criteria and themes\n3. Review scores and make decisions (accept/reject/revision)\n\nStart by listing abstracts and review criteria to understand the current state.`,
        },
      }],
    })
  );

  server.prompt(
    "event-communications",
    "Draft and send event emails: announcements, reminders, updates.",
    { eventId: z.string().describe("Event ID") },
    async ({ eventId }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `Help me with communications for event ${eventId}. I need to:\n1. See existing email templates\n2. Draft and send emails to registrations or speakers\n3. Target specific groups (e.g. unpaid registrations, confirmed speakers)\n\nStart by listing email templates and getting the event info.`,
        },
      }],
    })
  );

  server.prompt(
    "pre-event-checklist",
    "Pre-event readiness check: registrations, payments, agenda, speakers.",
    { eventId: z.string().describe("Event ID") },
    async ({ eventId }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `Run a pre-event readiness check for event ${eventId}. Check:\n1. Registration numbers and any pending payments\n2. Speaker confirmations — who hasn't confirmed?\n3. Agenda completeness — any empty time slots?\n4. Abstract review status — any still under review?\n\nUse get_event_stats, list_speakers, list_sessions, and list_abstracts to gather data, then give me a readiness summary with action items.`,
        },
      }],
    })
  );

  // ── CRM (sponsorship pipeline) ──
  // Registered from inside the CRM module (src/crm/agent-tools.ts) so the tool
  // logic stays behind the import boundary; this file is the named exemption.
  // A key that acts with a role is judged as that role here too (Nov 12,
  // 2026). Without it the CRM registrations saw a FULL key, and the door's
  // gate asked only each tool's one key: a role without deal values was shown
  // them, and the catalogue tools skipped the write key their routes ask.
  const crmPrincipal = actor.principal ?? options?.keyPrincipal ?? undefined;
  registerCrmMcpTools(server, organizationId, SYSTEM_USER_ID, { ...actor, principal: crmPrincipal, source: SOURCE });

  // ── Budget & Procurement (dark until PROCUREMENT_MODULE_ENABLED) ──
  // Same shape as the CRM: the module hands core one registration function,
  // which registers nothing while the flag is off or for an API key.
  // The writes register only for the in-app door ("agent"), where
  // SYSTEM_USER_ID is the signed-in person; the MCP door keeps its reads.
  registerProcurementMcpTools(server, organizationId, actor, { actorUserId: SYSTEM_USER_ID, source: SOURCE });
}
