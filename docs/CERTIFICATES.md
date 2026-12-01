# Certificates — Architecture + Operational Reference

**Last updated:** 2026-07-13

The certificate system in EA-SYS is built around the **v3 PDF-overlay
model**: organizers upload a finished cert PDF (or PNG/JPG that gets
server-converted), drag positioned text boxes onto it via a canvas
editor, and at issue time the renderer paints per-recipient token-
substituted text on top. Replaced the v2 compose-from-assets model in
the 2026-06-02 architecture flip — organizer feedback was that
designers want to own the entire cert visual, not have us assemble
banners + signatures + footer logos from individual pieces.

The user-facing guide for this system is in
[`public/user-guide.html` §18 Certificates](../public/user-guide.html#s18).
This doc is the dev/ops reference.

## Models

```
Event ──┬─── CertificateTemplate (N per category)
        │      ├─ name, category (ATTENDANCE | APPRECIATION)
        │      ├─ backgroundPdfUrl, textBoxes: Json
        │      ├─ emailSubject, emailBody (UNREAD since Sep 18, 2026; kept, never dropped)
        │      └─ sortOrder
        │
        ├─── CertificateIssueRun (1 per Issue click)
        │      ├─ certificateTemplateId (FK, SetNull on template delete)
        │      ├─ status: PENDING|RENDERING|AWAITING_REVIEW|SENDING|COMPLETED|FAILED|CANCELLED
        │      ├─ emailSubject, emailBody (snapshot at Issue time)
        │      ├─ rendererStartedAt/FinishedAt, emailerStartedAt/FinishedAt
        │      ├─ lastTickAt (stall detector heartbeat)
        │      └─ totalCount, renderedCount, emailedCount, failedCount
        │
        ├─── CertificateIssueRunItem (1 per recipient per run)
        │      ├─ runId FK
        │      ├─ registrationId XOR speakerId
        │      ├─ recipientName, recipientEmail (snapshot)
        │      ├─ renderedAt, issuedCertificateId, emailedAt
        │      └─ errorPhase, errorMessage
        │
        ├─── IssuedCertificate (immutable audit row)
        │      ├─ type (ATTENDANCE | APPRECIATION)
        │      ├─ certificateTemplateId (FK, SetNull on template delete)
        │      ├─ serial (GLOBALLY unique), pdfUrl
        │      ├─ recipientSnapshot Json (frozen at issue)
        │      ├─ cmeHoursSnapshot
        │      └─ @@unique([eventId, certificateTemplateId, registrationId])
        │      └─ @@unique([eventId, certificateTemplateId, speakerId])
        │
        └─── CertificateSerialCounter (atomic counter per category)
               └─ @@id([eventId, type])
```

### Why `@@unique([eventId, certificateTemplateId, registrationId])` (PER-TEMPLATE)

The invariant is **one cert per recipient per _template_ per event**
(migration `20260625140000`, superseding the old per-**category** rule).
Per-template uniqueness is the whole multi-role feature: a person can hold
a Speaker cert **and** a Moderator cert **and** an Organizing-Committee cert
in the same event, each from a different template. The dual unique
constraints on IssuedCertificate (registration AND speaker variants) enforce
this at the database level, catching concurrent operator clicks + MCP retries
that race past the application-level eligibility exclusion.

> **Note (2026-07-13):** an earlier version of this doc described
> `@@unique([eventId, type, registrationId])` (per-category) and argued for
> it — that predates the multi-role migration above and was corrected in the
> July-13 certificates review (M7).

> **`serial` is unique GLOBALLY, not per-event**, while its display prefix
> derives from the non-unique `Event.code`. Two same-code events (e.g. a
> monthly meeting cloned each cycle) can therefore mint the same serial and
> collide on this index — surfaced as a distinct serial-collision error since
> the July-13 review (M1). The durable fix (`@@unique([eventId, serial])`) is
> a deferred schema change tracked in ROADMAP.

### Why `SetNull` on template delete

Deleting a template doesn't orphan IssuedCertificate rows — the FK is
nullable + SetNull on delete. The DELETE API still **blocks** with 409
when issued history exists (audit-trail integrity), but the FK is a
belt-and-braces fallback in case the API guard is ever bypassed.

## File layout

```
src/
├── lib/certificates/
│   ├── types.ts                  # CertificateTextBox, CertificateData, etc.
│   ├── render.ts                 # pdf-lib overlay renderer
│   ├── template.ts               # mergeBody() + token resolver for IN-PDF text
│   ├── eligibility.ts            # eligibleForType(type, eventId, tag) — tag-driven
│   ├── issue-worker.ts           # cron-driven RENDER → SEND state machine
│   ├── email-tokens.ts           # CLIENT-SAFE constants + COVER_EMAIL_TOKENS spec
│   ├── email-tokens-resolver.ts  # SERVER-ONLY resolveCoverEmailTokens()
│   └── sample-data.ts            # synthetic recipient for Preview
├── app/api/events/[eventId]/certificates/
│   ├── settings/route.ts         # GET/PATCH CME hours + accreditations
│   ├── templates/route.ts        # GET (list) + POST (create)
│   ├── templates/[templateId]/route.ts  # PATCH + DELETE
│   ├── eligible/route.ts         # GET availableTags (no tag) + filtered (with tag)
│   ├── preview/route.ts          # GET ?templateId=X (synthetic recipient)
│   ├── issue/route.ts            # POST {templateId, tag, emailSubject, emailBody}
│   └── runs/[runId]/{,/send,/cancel}/route.ts  # run status + state transitions
├── app/api/upload/pdf/route.ts   # multipart upload, PDF/JPG/PNG, image→PDF
├── app/api/cron/certificate-issues/route.ts  # Bearer-auth cron entrypoint
├── app/(dashboard)/events/[eventId]/certificates/page.tsx  # Templates/CME/Preview/Issue tabs
├── components/certificates/
│   ├── certificate-canvas-editor.tsx  # pdfjs-dist rasterize + react-rnd drag/resize
│   └── cert-email-editor-dialog.tsx   # Tiptap dialog for cover email
└── lib/agent/tools/certificates.ts    # MCP tools (list/create/update/delete templates + CME)
```

## Issue lifecycle (state machine)

```
              POST /issue
                  │
                  ▼
          PENDING (run + items created in one tx)
                  │
                  │  worker tick (every 3 min — worker/jobs/cert-issue.ts;
                  │  the /api/cron/certificate-issues route is a disabled
                  │  legacy rollback handle)
                  ▼
          ┌─ RENDERING ─┐
          │    ↻ 50 items/tick
          │    │ per item:
          │    │   - load recipient via FK
          │    │   - allocate serial via SerialCounter upsert
          │    │   - render PDF via pdf-lib (loadBg + textBoxes overlay)
          │    │   - store PDF to disk/Supabase
          │    │   - INSERT IssuedCertificate (catches P2002 → reuse existing)
          │    │   - UPDATE item.renderedAt + issuedCertificateId
          │    │   - INCR run.renderedCount
          │    │   - heartbeat lastTickAt
          └────┘
                  │
                  │  all items renderedAt != null
                  ▼
          AWAITING_REVIEW ── operator spot-checks PDFs ── click "Send emails"
                  │
                  ▼
          ┌─ SENDING ─┐
          │    ↻ 25 items/tick  (AWS SES sustained 14/sec; 25/tick = ~25/min safe)
          │    │ per item:
          │    │   - load IssuedCertificate pdfUrl
          │    │   - resolve cover email tokens
          │    │   - HTML-escape user-controlled values
          │    │   - wrapWithBranding + inlineCss (per-event branding pipeline)
          │    │   - sendEmail with PDF attachment
          │    │   - log to EmailLog (entityType: REGISTRATION|SPEAKER)
          │    │   - UPDATE item.emailedAt
          │    │   - INCR run.emailedCount
          └────┘
                  │
                  │  all items emailedAt != null
                  ▼
          COMPLETED
```

### Stall detector

Cron tick has a `lastTickAt` heartbeat. The orchestrator at the top of
`tickAllRuns()` reclaims any non-terminal run whose lastTickAt is older
than 10 minutes back to its prior state (PENDING for RENDERING,
AWAITING_REVIEW for SENDING). Protects against crashed workers leaving
runs stuck.

### Failure isolation

Per-item failures (render error / email-send error) mark the item
`errorPhase` + `errorMessage` and increment `run.failedCount`. The run
**continues** — one bad recipient doesn't kill the batch. Run-level
failures (template deleted mid-run, event not found, etc.) call
`failRun()` which flips status to FAILED with the reason.

## Token systems

There are **two separate token resolvers** with overlapping but
distinct token sets:

### In-PDF tokens (`mergeBody` in template.ts)

Used for text boxes painted onto the cert visual.

**Do not maintain a list here.** The canonical list is
`src/lib/certificates/token-catalog.ts` — it is client-safe, the canvas editor
renders it directly, and `__tests__/lib/certificate-tokens.test.ts` asserts
`resolveTokens()` returns exactly those keys. The table below is a snapshot for
orientation only; the catalog wins.

| Token | Meaning |
|---|---|
| `{{recipientName}}` | "Dr. Sample Attendee" |
| `{{organizationName}}` | issuing organisation |
| `{{eventName}}` | event.name |
| `{{eventSubtitle}}` | always empty — no subtitle column on Event yet |
| `{{eventDateRange}}` | "5th - 7th December 2025" |
| `{{venueLine}}` | "at Conrad Dubai, UAE" |
| `{{role}}` | the template's role label ("Speaker", "Moderator") |
| `{{abstractTitle}}` | recipient's abstract title (APPRECIATION only) |
| `{{sessionTitles}}` | recipient's sessions, comma-separated (APPRECIATION only) |
| `{{accreditationName}}` | free-text accreditor name, else the body's standard name |
| `{{accreditationBody}}` | "Dubai Health Authority (DHA)" |
| `{{accreditationReference}}` | "DHA-CPD-2026-0142" |
| `{{cmeHours}}` | "18", "5.5" or "3.75": up to two decimals, no trailing zeros (`src/lib/certificates/cme-hours.ts`, the one rule for what may be entered and how it prints) |
| `{{certificateSerial}}` | the issued serial ("PREVIEW-DRAFT-…" in previews) |
| `{{issuedDate}}` | "17th June 2026" |

**Why `{{accreditationName}}` exists separately from `{{accreditationBody}}`:**
`AccreditationEntry.body` is a closed 6-value enum, and `OTHER` renders the
literal "The Accrediting Body" — unusable on a certificate. The OSH Monthly
Meeting 2026 templates hit exactly this (the Oman Medical Specialty Board is
not in the enum) and typed their accreditor into a text box by hand, which no
clone or later event could inherit. `AccreditationEntry.name` is the free-text
override, set in the CME/CPD tab, and `{{accreditationName}}` prefers it.
`{{accreditationBody}}` is unchanged, so existing templates keep working.

### Cover-email tokens (`resolveCoverEmailTokens` in email-tokens-resolver.ts)

Used for the cover email subject + body. Additional tokens beyond the
in-PDF set:

| Extra token | Meaning |
|---|---|
| `{{organizationName}}` | org.name |
| `{{title}}` / `{{firstName}}` / `{{lastName}}` | Name parts; `title` is the display label ("Dr."), empty when none (Sep 17, 2026) |
| `{{certificateType}}` | "Certificate of Attendance" / "Certificate of Appreciation" |
| `{{certificateSerial}}` | The cert's unique serial number |
| `{{abstractTitle}}` | APPRECIATION-only: speaker's accepted abstract title (POSTER preferred) |

Unknown tokens render as empty string + log warn (`cert-template:unknown-token`
or `cert-email-token:unknown`). Typo'd tokens never print literally
on a delivered cert — they degrade gracefully.

## Eligibility (tag-driven) [SUPERSEDED Nov 11, 2026]

> **Replaced by assignments.** Who receives a certificate is now a `CertificateAssignment` row,
> not a tag. Read "Who receives a certificate: assignments, not tags (Nov 11, 2026)" at the end
> of this file. What follows is the June 2026 design, kept as the record of why the selector
> was manual in the first place (that part still holds: nothing is eligible automatically).

Per 2026-06-02 evening organizer decision: **no auto-eligibility**.
Eligibility is operator-controlled via tags:

```
ATTENDANCE template + tag X
  → registrations in event WHERE Attendee.tags HAS X
                          AND status != CANCELLED
                          AND not already holding an ATTENDANCE cert

APPRECIATION template + tag X
  → speakers in event WHERE Speaker.tags HAS X
                      AND not already holding an APPRECIATION cert
```

Tags live on `Attendee.tags` (Registration → Attendee FK) and
`Speaker.tags`. Abstract submitters are stored as Speaker rows (Abstract
has a required `speakerId` FK), so submitters inherit `Speaker.tags`.

The `/eligible` endpoint has two modes:
- `?templateId=X` (no tag) → returns `availableTags: [{ tag, count }]`
  for the picker UI
- `?templateId=X&tag=Y` → returns the filtered recipient list + the
  same `availableTags` overview

## Upload route

`POST /api/upload/pdf` accepts PDF/JPG/PNG. Magic-byte detection:

| Format | Magic |
|---|---|
| PDF | `%PDF-` = `25 50 44 46 2D` |
| PNG | `89 50 4E 47 0D 0A 1A 0A` |
| JPEG | `FF D8 FF` |

Images get wrapped in a single-page PDF via `pdf-lib`'s `embedPng` /
`embedJpg` — page dimensions = image's intrinsic pixel dimensions
interpreted as PDF points, image fills page edge-to-edge. The
canvas editor + renderer downstream only ever see PDFs.

Security guards:
- `eventId` is validated against a cuid regex BEFORE touching the
  filesystem (defense against `../../media` traversal)
- `eventId` is verified against the user's organization via
  `db.event.findFirst` — cross-tenant write is structurally impossible
- File size cap: 10 MB
- Rate limit: 50/hr per user
- denyReviewer guard

## MCP tools

| Tool | Purpose |
|---|---|
| `list_certificate_templates` | List all templates + CME settings |
| `create_certificate_template` | Create template (name, category, optional bg + boxes + email defaults) |
| `update_certificate_template` | Patch template fields by id (incl. cover-email defaults) |
| `update_cme_settings` | Patch event cmeHours + accreditations |

The Issue flow itself is NOT exposed via MCP — operator-only, requires
the cover-email confirmation step. If we ever expose it, it'd need a
sane default for the email subject/body params since MCP callers can't
launch a dialog.

## Performance characteristics

| Metric | Value | Notes |
|---|---|---|
| Render rate | ~50 certs/min | RENDER_BATCH_SIZE × 1 tick/min |
| Email rate | ~25 emails/min | SES sustained 14/sec; 25/min stays comfortably under |
| 300-attendee event | ~6 min render + ~12 min email | ~18 min total |
| 5000-attendee event | ~1.5 hr render + ~3.3 hr email | ~5 hr total |
| Token resolution | 1 DB query per recipient (only when `{{abstractTitle}}` is in the template) | Otherwise pure in-memory |
| Preview endpoint | 30/hr/user rate limit | Allows ~30 design-iteration cycles |

For higher throughput (100k+ certs), the constraints are:
1. AWS SES rate (provision higher quota with AWS)
2. Worker tick frequency (currently every 3 min; could go tighter)
3. RENDER_BATCH_SIZE (currently 50; can go higher if EC2 has CPU
   headroom — pdf-lib rendering is CPU-bound)

## Per-recipient resend (June 3, 2026)

Operator feedback drove four additions on top of the issue-run flow:

### Resend route + tracking

`POST /api/events/[eventId]/certificates/issued/[certificateId]/resend`
re-fires the delivery email for one already-issued certificate. Uses
the EXISTING `pdfUrl` (no re-render) and the cover-email snapshot from
the original `CertificateIssueRun` row (no template re-fetch) so the
resend is a faithful **replay** of what the recipient would have seen
the first time. Legacy certs (no run row, or null snapshot) fall back
to the system defaults the cron worker uses.

Two new columns on `IssuedCertificate` (migration
`20260603120000_add_certificate_resend_tracking`, additive only):

- `lastResentAt: DateTime?` — most recent resend timestamp; null until first resend
- `resendCount: Int @default(0)` — `0` means "sent once via original run, never resent"

These are **distinct from `lastReprintedAt` / `reprintCount`** —
reprint re-renders the PDF, resend re-fires the email reusing the
existing PDF.

The route:

1. `denyReviewer` + 30/hr/user rate limit
2. Primary `where: { id, eventId, event: { organizationId } }` —
   single atomic binding for all three; no secondary JS check
3. Refuses revoked (409 `CERT_REVOKED`), unrendered (409 `PDF_NOT_RENDERED`),
   and missing-PDF (409 `PDF_MISSING`) cases
4. Loads PDF via `loadPdfBytes()` with **path-traversal + SSRF guards**:
   local paths must resolve under `public/uploads/certificates/`;
   remote URLs must be `https://` + hostname matches the
   `REMOTE_PDF_HOST_ALLOWLIST` (today: `*.supabase.co`). Each rejection
   logs distinctly (`pdf-path-traversal` / `pdf-invalid-url` /
   `pdf-non-https` / `pdf-host-disallowed` / `pdf-fetch-failed`)
5. Resolves cover-email tokens via shared `resolveCoverEmailTokens()` —
   recipient-specific values are `escapeHtml()`-sanitized
6. Sends via `sendEmail()` with the per-event branding pipeline applied
7. **Bumps `resendCount++` and `lastResentAt = now()` ATOMICALLY AFTER
   the SES send succeeds** — failed sends do NOT poison the counter
8. Writes an `EmailLog` row via the `logContext` chain with
   `templateSlug: "certificate-delivery"` so the EmailLogCard pill
   renders on the same detail sheet

### Listing route

`GET /api/events/[eventId]/certificates/issued?registrationId=…` or
`?speakerId=…` — XOR (exactly one id required). Returns per-recipient
cert rows with template name, serial, issued/sent/resent timestamps,
resendCount, and any revocation metadata. Used by the
`IssuedCertificatesCard` component which mounts above `EmailLogCard`
on both the registration detail sheet (Activity tab) AND the speaker
detail page.

### EmailLog discriminator

Both the cron worker and the new resend route now thread
`templateSlug: "certificate-delivery"` through `logContext`, so the
`EmailLogCard` renders a small amber `<Award>` "Cert" pill next to any
cert-delivery row. Cron and resend rows are visually identical — the
distinction is the row's `triggeredByUserId` and timing.

### Canvas-editor UX

`certificate-canvas-editor.tsx` gained:

- **Undo / Redo** with commit-point granularity (one step per drag-end,
  resize-end, add, delete, duplicate, textarea-focus, font/align
  change). Stack depth 30 per-side. Toolbar buttons + Cmd/Ctrl+Z /
  Cmd/Ctrl+Shift+Z / Cmd/Ctrl+Y. Shortcuts only fire when focus is on
  the editor wrapper (tabIndex=0) — textarea Cmd+Z stays the
  browser's built-in.
- **Y-axis arrow nudge** on the selected box: Up/Down = 1pt,
  Shift+Up/Down = 10pt, bounds-clamped. Y-axis only by explicit
  organizer request (X/W/H are direct-input via the side panel).
  Consecutive presses within 500ms coalesce into one undo step so
  holding the key doesn't fill the stack.

### Deferred review-pass findings

The independent review-agent pass on commit `0c56c9a` surfaced 4 HIGHs
(all fixed in `58168b4`), 7 MEDIUMs, and 7 LOWs. The MEDIUM/LOW items
were consciously deferred — see [ROADMAP.md](ROADMAP.md)
§"Certificates — operator-feedback round, deferred review findings
(June 3, 2026)" for the trigger-driven backlog.

## On-demand delivery + bulk reissue (July 9, 2026)

The June-3 resend **replays the frozen original** (old PDF + old cover-email
snapshot). A later round added the ability to **re-render from the *current*
template** (so a corrected greeting / design propagates), to do it in **bulk**,
and to **issue on demand to one person**. Shared core:
`src/lib/certificates/deliver.ts`.

### Shared service — `deliver.ts`
- `issueCertificateBundle(ctx, { templateIds[], registrationId|speakerId })` —
  **(July 10, 2026 — the flow the card uses now)** issue SEVERAL templates to
  ONE recipient as ONE bundle email (one PDF per cert). Issue-or-reuse per
  template via `findOrIssueCertificate` (an already-held template is
  **re-attached** with its existing serial, never duplicated — unlike the
  strict single API below); cover email = the event's Certificate Delivery
  email template for the category when exactly one cert materializes, else
  the bundle template. Per-template
  failures (revoked / render error) collect into `failures[]` (partial send);
  all-failed → `ALL_TEMPLATES_FAILED`. Audits only newly minted certs.
  **Tags ENFORCED** (2026-07-10 correction, same day): a selected template is
  issued only when the recipient holds its tag — same `selectAutoIssueTargets`
  predicate as bulk email + survey auto-issue; non-matching selections land in
  `failures[]`, zero matches blocks with `NO_MATCHING_TAG` (422). The card's
  dialog mirrors the gate client-side via a `recipientTags` prop (non-matching
  templates disabled with the reason; untagged person → amber "tag them
  first" notice). The initial ship treated operator selection as a tag
  override — reversed the same day per the organizer: "no tag, no
  certificate" has NO exceptions.
- `issueSingleCertificate(ctx, { templateId, registrationId|speakerId })` —
  issue ONE template to ONE recipient on demand (render → create cert → email).
  **Tag-independent** — a deliberate operator override; the tag gate only governs
  auto/bulk *selection*. Returns 409 `ALREADY_ISSUED` when they already hold the
  template's cert (per-template `@@unique`). No route caller since the
  multi-select card switch — kept as a service API.
- `reRenderAndResendCert(ctx, certificateId)` — re-render an EXISTING cert from
  the CURRENT template, update `pdfUrl`, resend with the **current** cover email.
  Bumps `reprintCount` (render attempts) + `resendCount` + the new
  `reissueCount` / `lastReissuedAt` (delivered refreshes). Org-scoped lookup;
  logs every rejection.
- The render/recipient helpers (`loadEventContext`, `loadRecipient`,
  `allocateSerial`, `loadPosterAbstractTitle`, `formatRecipientName`,
  `EventContext`) were extracted from `issue-worker.ts` into `cert-context.ts`
  so the worker can call `reRenderAndResendCert` without a circular import
  (worker → deliver → cert-context; deliver does **not** import the worker).

### Routes
- `POST .../certificates/issue-single` — on-demand issue (synchronous),
  30/hr/user. Body `{ templateIds: string[] (1..10), registrationId|speakerId }`
  (legacy `templateId` still accepted) → `issueCertificateBundle`. The card's
  Issue dialog is a **multi-select checkbox list** of the facet's templates,
  with already-held ones annotated "will be re-attached".
- `POST .../issued/[certId]/reissue` — single re-render + resend (synchronous);
  shares the 30/hr `cert-resend` bucket. **The IssuedCertificatesCard "Resend"
  button now calls THIS** (re-render latest), not the frozen `/resend` route.
- `POST .../certificates/bulk-reissue` `{ templateId, tag? }` — bulk re-render +
  resend to every already-issued cert for a template (optional attendee/speaker
  tag filter). 10/hr/user; guarded against a concurrent reissue run for the same
  template.

### Reissue runs (worker)
`CertificateIssueRun.reissue Boolean` (migration `20260709100000`, additive).
A reissue run **skips the render + AWAITING_REVIEW gates**: `processRun` routes
`run.reissue` to `processReissuePhase`, which drains each item
(`issuedCertificateId` set → the existing cert) via `reRenderAndResendCert`
(EMAIL_BATCH_SIZE/tick, SES-safe). Per-item failure isolation via
`markItemFailed`; re-entrant (re-drains only `emailedAt: null`).
`reclaimStalledRuns` keeps a stalled reissue run **in SENDING** (refresh
`lastTickAt`) rather than bouncing it to AWAITING_REVIEW (which has no reissue
handler). **All reissue logic sits behind `if (run.reissue)` — the existing
issue / auto-issue path is byte-for-byte unchanged.**

### UI (IssuedCertificatesCard)
- **Issue certificate** — template picker → single issue.
- **Resend latest version** (per row) — re-render + resend from the current template.
- **Resend all (N)** — re-render + resend every non-revoked cert the person holds,
  one email each, partial-failure safe with a live progress counter.
- Each row shows "Reissued N times (latest template)" from `reissueCount`.

Independent adversarial review (July 9): **SAFE TO SHIP, 0 blocker / 0 high**.
The `CertificateIssueRunItem` uniqueness is enforced as **partial unique indexes**
(`WHERE speakerId IS NOT NULL`), so a bulk `createMany` of N items sharing a NULL
facet cannot collide. Deferred MEDIUM/LOW → see
[ROADMAP.md](ROADMAP.md) §"Certificate rework — deferred review findings (July 9, 2026)".

## Issue without email + per-run ZIP download (July 22, 2026)

Organizer request: issue a certificate WITHOUT sending the delivery email
(hand the PDF over personally), or issue + email as before.

**Single issue — "issue only" option.** `issueCertificateBundle()` takes
`sendEmail?: boolean` (default true; `POST .../issue-single` accepts the same
field). When false: the tag gate, mint/reuse dedup, and audit all run
unchanged (audit rows carry `emailSkipped: true`), but the cover-email step is
skipped entirely and the result reports `emailed: false`. A recipient with
**no email on file** can still be issued to in this mode (the
`NO_RECIPIENT_EMAIL` 409 only fires when an email would actually be sent).
The card's Issue dialog has a **"Send certificate email to the recipient"**
checkbox (default on); unticked, the button reads "Issue only (no email)" and
the operator downloads via each row's Open button. The email can still go out
later via Resend. **Bulk runs deliberately did NOT get this option** (owner
decision, July 22) — the AWAITING_REVIEW gate already holds emails until the
operator clicks Send, and the certs are fully rendered + downloadable at that
point.

**Per-run "Download all (zip)".** `GET .../certificates/runs/[runId]/download`
zips every rendered cert of a run (entry names `{serial} - {recipientName}.pdf`
via `certZipEntryName` in [zip.ts](../src/lib/certificates/zip.ts)). Follows
the **invoices ZIP-export pattern** (jszip in-memory — deliberately NOT a
second zip mechanism): hard caps (500 certs / 300 MB per export → 400
`EXPORT_TOO_LARGE`), per-PDF failure isolation, 20/hr/user rate limit,
org-bound, 409 `NOT_RENDERED` while PENDING/RENDERING. Cert collection per
run item goes through the shared **`collectRunItemCertRows`** in
[bundle.ts](../src/lib/certificates/bundle.ts) — extracted from the worker's
send phase so "what the zip contains" can never drift from "what the emails
attach". The run panel shows a **Download all (zip)** button from
AWAITING_REVIEW onward (incl. FAILED/CANCELLED runs whose already-rendered
certs are still real).

## Bulk-email certificate send — audience is ALL registrations (July 10, 2026)

The Communications → **Send Certificates** tile used to pre-filter the
audience to `status = CHECKED_IN`, so CONFIRMED (never-scanned) registrants
were invisible to the send — organizer-reported bug. Per the organizer's
decision (2026-07-10): **check-in status does NOT gate certificates; the
template tag is the only routing rule** ("no tag, no certificate").

Behavior after the fix:

- The **Send Certificates tile** ([communications/page.tsx](../src/app/(dashboard)/events/[eventId]/communications/page.tsx))
  targets **all registrations** — no status pre-filter. The organizer can
  still narrow via the dialog's "Filter recipients" section (an explicit
  status filter is respected as-is).
- **CANCELLED registrations are always excluded** when no explicit status
  filter is set — enforced server-side in `executeBulkEmail`'s registration
  `where` ([bulk-email.ts](../src/lib/bulk-email.ts)), mirroring the
  Issue-tab eligibility rule above. The client-side recipient counters
  (Communications page + registrations list) mirror the same rule via a new
  `emailType` field on `BulkEmailEffectiveFilters`, so count == send.
- **Recipients holding none of the selected templates' tags are SKIPPED,
  not failed** ([bulk-issue.ts](../src/lib/certificates/bulk-issue.ts)):
  they get no email, land in a new `skippedCount` (returned through
  `BulkEmailResult`, surfaced in the worker's `scheduled-email:sent` log +
  admin notification), and are warn-logged per recipient
  (`cert-bulk:no-applicable-certs`) so the routing stays auditable. Before
  this, an all-registrations send with 50 tagged people out of 300 would
  have reported 250 "failures".

The manual **Issue tab** flow was already correct (tag-scoped pool over all
non-CANCELLED registrations, no check-in gate) and is unchanged.

**Preview from the send dialog (July 10, 2026 follow-up):** the bulk-email
dialog's footer **Preview** button used to toast "Preview isn't available for
this email type" for certificate sends (`emailTypeToSlug` returned null — the
cert cover email isn't an `EmailTemplate` slug). Now:

- **Cover email** — `POST /email-preview` accepts `slug: "certificate"` +
  `certificateTemplateIds`, rendered by `buildCertCoverEmailPreview()`
  ([bundle.ts](../src/lib/certificates/bundle.ts)): same subject/body
  precedence as the real send (custom override → single template's saved
  cover → category/multi system default), sample recipient "Dr. Sample
  Attendee", PREVIEW-DRAFT serials, real event branding. No DB writes.
- **Certificate PDF** — each template row in the dialog's picker has a
  per-template **Preview** link opening the existing
  `GET /certificates/preview?templateId=…` sample PDF in a new tab
  (available for tagless templates too — design check is independent of
  routing).

**Cover-email source picker (same day):** instead of typing a subject/message
from scratch, the dialog's **Cover email** dropdown pre-fills the editable
Subject/Message fields from a **saved email template** from Communications →
Email Templates (active custom templates; `stripDocumentWrapper` applied so a
legacy full-document template doesn't nest inside the branding wrapper).
"Certificate email template" clears the fields (the event's Certificate
Delivery template for the category, or the bundle one, applies). Until Sep 18,
2026 the picker also offered a selected certificate template's own saved
cover; that layer is gone (see the section at the end of this file). The
FIELDS remain the source of truth for the send — the picker
is a copy action, so edits after picking just diverge. To make saved email
templates render correctly as covers, the cert token resolver
([email-tokens-resolver.ts](../src/lib/certificates/email-tokens-resolver.ts))
now also resolves **`{{firstName}}`/`{{lastName}}`** (threaded from the
bulk-send recipient; `{{firstName}}` falls back to the full `recipientName`
on the manual-Issue path, which snapshots only the full name) and
**`{{eventDate}}`/`{{eventVenue}}`** aliases. Unknown tokens still render
empty + warn (`cert-email-token:unknown`).

## Bundle cover email is an editable template (July 10, 2026)

The cover email for any send carrying **2+ certificate PDFs in one email**
(per-person Issue multi-select, Communications certificate send, survey
auto-issue bundles) used to be a hardcoded string
(`SYSTEM_DEFAULT_*_MULTI`). It is now a first-class, per-event **editable
EmailTemplate**: slug `certificate-bundle-delivery` ("Certificate Delivery
(Multiple Certificates)") under **Communications → Email Templates**, seeded
with content identical to the old hardcoded default — nothing changes until
an organizer edits it.

- Senders resolve it via `loadBundleCoverEmailTemplate(eventId)`
  ([bundle.ts](../src/lib/certificates/bundle.ts) →
  `getEventTemplate`, which itself falls back to the seeded default); the
  hardcoded constants remain only as a lookup-failure safety net.
- Wired into: `issueCertificateBundle` (deliver.ts), `coverEmailFor`
  (bulk-issue.ts — loaded ONCE per batch), `buildCertCoverEmailPreview`
  (bundle.ts), and the Issue-tab multi-run dialog pre-fill
  (certificates page, via `useEmailTemplates` + the client-safe
  `CERT_BUNDLE_COVER_TEMPLATE_SLUG` constant in email-tokens.ts).
- Precedence is unchanged: an operator's custom subject/message override
  still wins; a SINGLE-cert email uses the event's Certificate Delivery email
  template for its category (until Sep 18, 2026, the certificate template's
  own saved cover).
- Tokens: the cert cover-email resolver set (recipientName, firstName,
  lastName, eventName, eventDateRange, eventDate, eventVenue, venueLine,
  organizationName, certificateList, certificateSerial, certificateType) —
  documented in `TEMPLATE_VARIABLES["certificate-bundle-delivery"]`.

## One-certificate cover emails are editable templates too (Sep 17, 2026)

> **Superseded in part on Sep 18, 2026:** the per-template cover layer this
> section describes (the certificate template's own saved cover winning over
> the Email Template, the "Cover email" button in the certificate editor,
> "Use the email template instead", the editor note, the send dialog's
> "saved cover" option) was removed the next day. The Email Templates, the
> previews, the `{{title}}` fix and the lookups stand. See the final section.

Owner request: the default single-certificate email belonged under Email
Templates, not only inside the certificate editor. Two more per-event system
EmailTemplates, seeded with the previous hardcoded wording (imported from
`email-tokens.ts`, not copied, so the seed cannot drift):
`certificate-attendance-delivery` ("Certificate Delivery (Attendance)") and
`certificate-appreciation-delivery` ("Certificate Delivery (Appreciation)").

- **Precedence, field by field** — `pickSingleCoverEmail(template,
  eventCover)` in [email-tokens.ts](../src/lib/certificates/email-tokens.ts),
  pure and client-safe: the certificate template's own saved cover →
  the event's Email Template for the category → the built-in constants
  (lookup failure only). An operator's per-run override still wins above all.
- **Server** — `resolveSingleCoverEmail(eventId, template)` and
  `loadCategoryCoverEmailTemplate` in [bundle.ts](../src/lib/certificates/bundle.ts),
  plus `resolveDefaultCoverEmail(eventId, certCount, category, template?)`,
  which picks by how many certificates the email carries and is shared by
  "Resend all", its preview, `issueCertificateBundle` and the Issue worker's
  fallback for a run with no snapshot. Wired into every one-certificate path:
  `issueSingleCertificate`, `reRenderAndResendCert`, both resend previews,
  `buildCertCoverEmailPreview`, and `coverEmailFor` in bulk-issue.ts (both
  categories loaded once per batch). "Resend all" for someone holding one
  certificate passes that certificate's template, so its own wording is kept
  exactly as "Resend latest version" keeps it (review M1).
- **Dashboard** — `eventCoverFromTemplateList` reads the same rows from the
  Email Templates list: the Issue dialog pre-fill, the per-template cover
  editor pre-fill, and the bulk-email dialog's "Cover email" source picker.
  The per-template editor says whether the template has its own wording
  and offers **Use the email template instead** (PATCH both fields to null).
  A manual run freezes whatever its dialog showed, so the Issue and Cover
  email buttons wait for the Email Templates list, a failed load says so in
  the dialog, the dialog seeds its fields only when it opens (a background
  refetch no longer replaces a draft), and on a template with no wording of
  its own **Save for this template** stays off until something is changed
  (review M2). The bulk-email dialog's certificate-wording options wait for
  the same list.
- **Email Templates editor preview and test send** render these three
  templates through the certificate pipeline (`buildCertCoverTemplatePreview`,
  sample recipient "Dr. Sample Attendee" with real event data), so the dates,
  certificate type and title read exactly as in a real certificate email; the
  Communications send dialog's Preview shares the same renderer
  (`renderSampleCoverEmail`). The send dialog's blank-fields option is called
  **Certificate email template** and names which template each selected
  certificate uses (`describeCertificateCoverSources`), e.g.
  "CME → Certificate Delivery (Attendance)".
- **Lookups** — the one-certificate senders pass the rendered recipient's
  name parts to the sender, so `{{title}}` costs no second lookup; the bulk
  reissue worker shares a per-batch `coverEmailCache`, so the category
  template is read once per batch; "Resend all" tells the sender when its
  recipient lookup found nobody.
- **Email Templates editor note** — on the two new templates,
  [cover-template-override-note.tsx](../src/components/certificates/cover-template-override-note.tsx)
  lists the certificate templates that use their own wording, since edits
  there do not reach them (review M4).
- **Known trap this addresses** — the editor used to pre-fill with the
  built-in text, so opening it and saving copied that text into the
  template, which then silently overrides the Email Template. Production on
  Sep 17 had 8 of 9 templates with a saved cover (2 of them byte-equal
  copies of the built-in text on a test event).
- **`{{title}}` fix** — the certificate resolver did not know `{{title}}`,
  so OSH Monthly Meeting 2026's saved "Dear {{title}} {{lastName}}" went out
  as "Dear  Al Olama,". It now resolves, and `sendCertificateBundleEmail`
  loads the recipient once (`completeRecipientNameParts`) when the wording
  uses a name part the caller did not pass: the Issue worker's run items
  keep only the full name, so that path would have printed "Dear ,".

## The thank-you carries certificates issued without emailing; certificate emails CC the additional email (Sep 18, 2026)

Found on OOPVF2026: an organizer issued a CME certificate from the
registration page with "Send email" unticked (`emailSkipped: true` on the
`CERT_ISSUED` audit row), the person then answered the survey, and the Survey
Thank You, whose saved wording promised an attachment, went out with nothing
attached and no CC. The thank-you carried only survey-issued certificates.
Two owner decisions:

- **What the thank-you attaches** (`selectCertsToAttach` in
  [survey-thankyou-sweep.ts](../src/lib/certificates/survey-thankyou-sweep.ts)):
  every rendered, unrevoked certificate the person holds on the event that
  has never gone out in a sent email, whether the survey issued it or an
  operator issued it from the registration page. The sent-email record is
  the delivery marker: every certificate sender names its attachment
  `<serial>.pdf`, so a `SENT` EmailLog row carrying that name means
  delivered (rows before Aug 3, 2026 carry no attachment names, so a
  certificate emailed before then could ride once more; harmless). A
  survey-issued certificate whose cover email already went (`emailedAt` on
  its run item) is not attached again. A certificate from a **manual
  Issue-tab run** is left to that run: its review gate, its cover email and
  Resend. The thank-you never bypasses an operator's review.
- **CC** — `sendCertificateBundleEmail` and the thank-you pass the
  recipient's `additionalEmail` to `brandingCc`, like every other attendee
  email. Callers that hold the person pass `recipientAdditionalEmail`
  (bulk sends carry it on `CertificateBulkRecipient`); a run item or a
  resend does not, so the sender loads it (`resolveRecipientAdditionalEmail`,
  failure-isolated: the email still goes to the primary address, with a
  `cert-bundle:recipient-additional-email-load-failed` warning). This
  reverses the Sep 9 "certificate delivery stays primary-only" note.

Not code: on OOPVF2026 the Survey Thank You template still carries the OSH
wording the clone brought over (Dubai Health Authority, the osh@ address); the
organizer edits it under Communications → Email Templates.

## Preview-before-resend + sent-email audit copy (July 10, 2026)

Both resend actions on the per-person Certificates card now show a
**read-only preview** of exactly what will be emailed before the operator
confirms, and every certificate email's **final rendered HTML is stored**
as an audit copy.

- **Shared renderer** — `renderBundleEmailContent()`
  ([bundle.ts](../src/lib/certificates/bundle.ts)) is the extracted
  content step of `sendCertificateBundleEmail` (tokens → escape → branding
  → inlineCss), so previews are byte-identical to sends by construction.
- **Preview services** — `previewReissueEmail(ctx, certId)` (per-row
  "Resend latest version") and `previewResendBundleEmail(ctx, facet)`
  ("Resend all") in [deliver.ts](../src/lib/certificates/deliver.ts); both
  are pure reads (no render/update/send). Route:
  `POST .../certificates/issued/resend-preview` (60/hr/user), body
  `{ certificateId }` or `{ registrationId|speakerId }`.
- **Resend-bundle cover parity** — `resolveResendBundleCover()` is shared
  by the resend-bundle route AND its preview: 2+ certs → the event's
  editable `certificate-bundle-delivery` template (the route previously
  used only the hardcoded default — fixed here); it also now threads
  `recipientFirstName/LastName` for the template tokens.
- **UI** — both confirm dialogs render the preview (To/Subject header +
  sandboxed iframe) above the Resend button; a preview failure degrades to
  the old no-preview confirm with a warning, never blocking the resend.
- **Audit copy** — `EmailLog.htmlBody` (`@db.Text`, additive migration
  `20260710160000`) stores the final rendered HTML for opt-in senders:
  `EmailLogContext.storeBody`, set by `sendCertificateBundleEmail` (covers
  ALL cert email paths — single, bundle, bulk, auto-issue, reissue).
  `getEmailLogsFor` maps it to a `hasBody` flag (the text never rides in
  list payloads); `GET /api/email-logs/[id]/body` (org-scoped,
  denyReviewer) returns it; the activity timeline shows a **"View email"**
  action on rows with a stored copy (sandboxed iframe dialog). Rows
  written before the migration have no copy (the endpoint 404s with
  NO_STORED_BODY).

## Built-in "standard" templates (July 27, 2026)

`POST /api/events/[eventId]/certificates/templates/starter` with
`{ category }` creates a ready-made template — generated background PDF plus
pre-positioned, fully tokenized text boxes. Surfaced as **Use standard** beside
**+ Add** on each category card. The organizer edits it in the canvas editor, or
hits the existing **Duplicate** to spin role variants off it.

**Modelled on OSH Monthly Meeting 2026**, the only real certificate setup
configured on any event as of July 2026, and therefore the house convention:
A4 portrait exported at 300 DPI (page coordinate space **2480 × 3508**, not the
595 × 842 of true A4), one centred column at `x=240 / width=2000`, Times-Roman /
Times-Bold, navy `#1a2e5a`, body 60pt, headline 90pt.

Matching that scale is deliberate: designers export raster-backed PDFs at print
DPI, so an organizer can swap our generated background for their designer's
artwork and every text box still lands where it should. A starter built at true
A4 points would collapse into the top-left corner the moment a 2480-wide
artwork replaced it.

**What it fixes about the setup it copies.** Of OSH's nine boxes only
`{{recipientName}}` is a token — the event name, date, accreditor, accreditation
number and CME hours are typed literals. So each of its four role variants was
made by duplicating and retyping, and none of it tracks the event record. Every
one of those lines is a token in the starter, and the appreciation wording uses
`{{role}}` inline against a default template role of "Speaker" — duplicate,
change one field, and the sentence re-words itself.

**Two derived-not-duplicated invariants**, both enforced by
`__tests__/lib/starter-template.test.ts`:

1. The background PDF and the text boxes are computed from the **same** layout
   constants in `starter-template.ts`. A background shipped as a binary asset
   would drift the first time a coordinate moved — the rule under the
   recipient's name would stop being under the recipient's name, and nothing
   would fail.
2. Every token in every starter box is checked against the catalog. A box
   referencing an unresolved token prints a blank line on every certificate and
   logs a warn per render — silent on the page, so it has to be loud in CI.

**The background carries no text**, only the frame and rules. Every word a
reader sees is a text box, so all of it is editable without a designer — which
is the dependency the feature exists to remove. A test asserts the background
embeds no fonts.

**It adapts to the event.** Accreditation, CME-hours and venue lines are omitted
when the event has none configured, rather than shipping
`Total Hour/s Awarded:` with nothing after the colon. The response returns
`omittedSections` so the UI can say what was skipped and why. A test asserts no
starter box ever ends in a dangling `:`.

Auto-issue starts **off** — same reasoning as the clone in `/duplicate`: a
starter that auto-issued on creation would mail certificates to a tag audience
nobody has reviewed.

## Deferred / not implemented

- **Tag-scoped bulk reissue in the UI** — the certificates-page
  "Resend to everyone (N)" button (Issue tab, per template — SHIPPED July 9, 2026)
  resends to **everyone** who holds the cert; the endpoint's optional `tag`
  filter (resend only to recipients holding a tag) stays API/MCP-only for now.
- **MCP Issue tool** — operator must use the dashboard for issuing
  (email dialog is interactive)
- **Mid-run email edit** — once a run is created, the cover-email
  snapshot is frozen. To change, cancel + re-issue.
- **Test email to operator** — "send a test to me first" button on
  the Issue dialog. Useful, deferred.
- **Per-recipient template override** — multiple-template auto-routing
  via eligibility rules. Operator picks template per Issue run; if
  different cohorts need different designs, run Issue multiple times.

## See also

- [HANDOVER.md](HANDOVER.md) — operational handover for new engineers
- [MCP_REFERENCE.md](MCP_REFERENCE.md) — full MCP tool catalog
- [user-guide.html §18](../public/user-guide.html#s18) — operator-facing guide
- [CLAUDE.md](../CLAUDE.md) — codebase notes

## The per-template cover email is gone; one wording per category per event (Sep 18, 2026)

Owner decision, after an organizer asked why the same moment had "so many
emails": the cover email a certificate design carried of its own
(`CertificateTemplate.emailSubject` / `emailBody`, the "Cover email" button
in the certificate editor, "Use the email template instead", the Email
Templates editor's note listing templates with their own wording, and the
Communications send dialog's "saved cover" option) was removed. **The three
Email Templates are now the only wording:** Certificate Delivery
(Attendance), (Appreciation) and (Multiple Certificates), plus whatever an
operator types on a single Issue run.

- **Precedence, field by field** — `pickSingleCoverEmail(category,
  eventCover)`: the event's Email Template for the category → the built-in
  constants (lookup failure only). A per-run override typed on the Issue
  dialog still wins above both. `resolveSingleCoverEmail(eventId, category,
  cache?)` and `resolveDefaultCoverEmail(eventId, certCount, category)` lost
  their template arguments; `LoadedCertTemplate` and the auto-issue template
  select no longer carry the two fields; an auto-issue run's snapshot is
  always empty, so the worker resolves the Email Template at send time.
- **Writers** — the certificate template REST POST/PATCH, the duplicate
  route and the MCP `create_` / `update_certificate_template` tools no
  longer accept the two fields (a REST client still sending them has them
  stripped by Zod; package 0.4.37, MCP clients reconnect).
- **The columns stay** in the schema, unread, because a column is never
  dropped (blue-green). Verified read-only on production before the change:
  nine certificate templates, all nine carried a cover. Two events held the
  built-in text (no change). **OSH Monthly Meeting 2026** (six templates, one
  shared edited wording, no Attendance email template row yet) and
  **OOPVF2026** (one CME template with edited wording, an untouched seeded
  Attendance email template) fall back to the Attendance Email Template's
  seeded default; the owner chose this over moving the wording across
  ("Yes, no data move"). Their organizers edit Communications → Email
  Templates → Certificate Delivery (Attendance) if the default is not what
  they want.
- **Trade accepted** — one cover wording per category per event. A
  certificate that needs different words (a poster appreciation naming the
  paper) uses `{{abstractTitle}}` in the shared Appreciation email or a
  per-run override.

## Who receives a certificate: assignments, not tags (Nov 11, 2026)

**The rule:** a person receives a certificate template when they are ASSIGNED it, one
`CertificateAssignment` row per person per template. `src/lib/certificates/assignments.ts`
is the one place that says so, and every door asks it: the Issue tab (`eligibility.ts`), the
bulk certificate email (`bulk-issue.ts`), the person's own card (`deliver.ts`), the survey
auto-issue sweep (`auto-issue.ts`) and the agent. Writes go through
`src/services/certificate-assignment-service.ts`.

It replaced `CertificateTemplate.autoIssueTag`, a free-text word matched exactly against
`Attendee.tags` / `Speaker.tags`. The column stays (never dropped, an older image still reads
it) and nothing reads or writes it; `certificate-assignments.test.ts` fails if code under
`src/` uses it again.

### Why

Read-only production numbers on Nov 11, 2026, the day of the change:

- The tag was a hand copy of facts the system already held. At the two conferences that used
  check-in, the `Cme` count equalled the checked-in count exactly (64 and 64, 67 and 67).
- 804 registrations at finished events carried `Cme` with no certificate, 543 of them at four
  events with no template at all. Nothing recorded whether they were owed one.
- Of 859 certificates, 103 came from survey auto-issue; 743 went to registrations with no
  survey answer.
- No event-wide list or export of issued certificates existed.
- A registration was swept once, so tagging someone after they answered sent nothing, silently.

A tag is a word two places must spell the same. An assignment points at the template, so it
cannot be mistyped, survives a rename, belongs to one registration at one event, records who
added it and how, and lets one person hold several.

### Model

`CertificateAssignment` (migration `20261111120000_certificate_assignment`): `eventId`,
`organizationId` (denormalized, RLS policy in `prisma/rls/certificate.sql`),
`certificateTemplateId`, exactly one of `registrationId` / `speakerId`, `source`
(`MANUAL` | `EMAIL_LIST` | `AGENT` | `TAG_BACKFILL` | `ISSUED_BACKFILL`, a plain string so a
new source needs no migration), `assignedByUserId`, `createdAt`.
`@@unique([certificateTemplateId, registrationId])` and `([certificateTemplateId, speakerId])`.
Cascades from the event, the template, the registration and the speaker.

Routing is what it was: an ATTENDANCE template is assigned to a registration, an APPRECIATION
template to a speaker. A cancelled registration keeps its row and every reader leaves it out
(`LIVE_ASSIGNMENT_WHERE`, `assignedRegistrationWhere`), so reinstating it restores what it had.

A row is a decision, not a delivery. Whether the certificate exists and was sent is read from
`IssuedCertificate` and the run items, never stored on the assignment.

### Survey auto-issue: order no longer matters

A certificate is owed once a person is assigned AND has answered the certificate survey,
whichever happens last. The sweep still stamps `Registration.certAutoIssueCheckedAt` so a row
is not scanned every tick; assigning a person who has already answered, or turning a
template's switch on, clears that stamp again (`reopenForSweep`), and the next tick issues.

Three writers decide together whether an answered person is owed a certificate: the sweep
(reads the switch and the assignments, then stamps), `assignCertificate` (adds a row, then
re-opens) and `setTemplateAutoIssue` (re-opens everyone assigned). At READ COMMITTED they
race: the sweep reads "not assigned", an assignment commits, the sweep stamps, and nobody
looks at that person again. So all three take one per-event advisory transaction lock
(`lockCertificateAssignments`) as the FIRST statement of their transaction and read what they
decide on after it. Proven on a real Postgres in
`tests/integration-db/certificate-assignments.db.test.ts` ("the sweep WAITS for an assignment
that is being written, then sees it").

The sweep finds its candidates before it has the lock, and waiting for the lock can take
seconds. So once it has it, it locks its own row (`FOR UPDATE`) and reads it again: a
registration cancelled, whose survey was reset, or that was already handled in that time is
left exactly as it is, not stamped and not sent (`skippedChanged` in the sweep's log line).
Its failure path writes only while the row still holds the attempt count it read, so a
re-open made meanwhile is never overwritten by a stale "gave up" stamp.

What the sweep sends one registration is decided in ONE place,
`planSurveyReleases` (`src/lib/certificates/survey-release.ts`): the auto-issue templates
assigned to the registration and to its linked speaker, minus any it holds (revoked counts)
and any a run that has not finished is already sending. The confirmation below counts with
the same function.

### The send-now confirmation (owner, Nov 11, 2026)

Survey auto-issue sends with no review step, so two actions can release a batch at once:
assigning people who have already answered to a template that sends automatically, and
turning the switch on for a template whose people have already answered. Both are refused
with `CONFIRM_SEND_NOW` and a `sendNow` count (HTTP 409 on REST) until the caller repeats the
request with `confirmSendNow` set to THAT NUMBER. It is enforced in the service, so the
dashboard, the email list and the agent cannot skip it. `setTemplateAutoIssue` is the one
writer of `autoIssueOnSurvey` on an existing template.

Three rules, from the review of the first version (`631e95bd`):

- **The count is everything that goes out.** Re-opening a person hands them back to the sweep,
  which sends EVERY auto-issue certificate they are owed, not only the template being
  assigned. A person the migration carried onto "CME Day 1" who had already answered is owed
  Day 1 and was deliberately not sent it; assigning them "CME Day 2" sends both. So the
  service writes the change, asks `planSurveyReleases` what re-opening sends, and rolls the
  transaction back unless the caller agreed to that number. The refusal names the templates
  (`sendNowByTemplate`) and the sentence says so when other templates are included. Only
  registrations with something to send are re-opened.
- **The confirmation is a number, not a yes.** `confirmSendNow: 5` agrees to five. If more
  people have answered since the number was shown, the call is refused again with the new
  count. A bare `true` is invalid input.
- **Sending needs `certificates.issue`.** Assigning and the switch are template setup
  (`certificates.templates.manage`, which an organisation API key holds). When either would
  send now, the caller must also hold `certificates.issue` on the event
  (`mayReleaseCertificates`), or the call is refused with `SEND_NOW_NOT_PERMITTED` (HTTP 403)
  and nothing changes. So an API key can assign people who have not answered yet, and cannot
  email certificates to people who have. Assigning people who have not answered needs only
  the template key.

### Doors

The Recipients tab is THE place (owner, Nov 11, 2026: "assigning and viewing and searching
can be at one place"). The others are shortcuts to the same two calls.

| Door | Where |
|---|---|
| **Everyone at the event, a cell per certificate**: search, filter, tick people or "select all N that match", assign or remove; "Assign" in a cell for one person | Certificates, Recipients tab (`certificate-recipients-panel.tsx`) |
| "Select by IDs": paste registration numbers, full ids or emails; the matches are ticked (added to the ticks already made, where the Registrations page replaces them) and assigned with the bar's own button. The Registrations page's matcher, `src/lib/resolve-pasted-ids.ts`; a shared address goes to the earliest live registration (`pastedIdRows`), and the dialog names it and any matched speaker outside the invited group. The search box treats digits as one registration number, exactly (`parseSerialQuery`) | Certificates, Recipients tab |
| "Add from a list of emails" (a webinar attendance export), with a check step that shows unmatched addresses first | Certificates, Recipients tab |
| Shortcut: select people, "Assign certificate" (assign or remove) | Registrations and Speakers pages, `assign-certificate-dialog.tsx`. Kept for filters Recipients does not have (payment, country, documents); the header box there selects one page |
| Shortcut: one person | their Certificates card: unassigned templates show "Assign" |
| Agent / MCP | `assign_certificate`, `unassign_certificate`, `list_certificate_recipients` |

REST: `GET/POST/DELETE /api/events/[eventId]/certificates/assignments` and
`GET /api/events/[eventId]/certificates/recipients` (`?format=csv` for the export, recorded by
`recordExport`). Assigning and removing ask `certificates.templates.manage`: who receives a
template is part of its setup, the key that set the tag and that turns the switch on. It is
also a key the API key already holds. What that key cannot do is SEND: an assignment or a
switch that would email certificates now also needs `certificates.issue` (the confirmation
section above). Reading asks `certificates.read`.

Someone who HOLDS the certificate cannot be unassigned (`keptIssued`): the row is what
explains the certificate on the report, and taking a certificate back is revoking it.

A request that still carries a tag (`POST .../issue` with `tag`, `GET .../eligible?tag=`) is
refused with `TAGS_RETIRED`. Reading it as "everyone assigned" would send to a different set
of people than a stale page showed.

### The Recipients report

`src/lib/certificates/recipients-report.ts` gives the same facts in two shapes:

- `loadRecipientReport`: one row per person per certificate. The CSV export and the agent.
- `loadCertificatePeople`: one row per PERSON at the event, assigned or not (every
  registration that is not cancelled, a cancelled one only while it is still on a list, and
  every speaker), with a cell per certificate they hold. The Recipients tab, through
  `GET .../certificates/recipients?view=people`. It is built from the first, so a state never
  reads differently on the two.
- `certificatesByRegistration`: what each registration is assigned and where it stands, for
  the Registrations page's "Full details" export (Nov 12, 2026): its last two columns,
  "Certificate Assigned" and "Certificate Status", in the Recipients tab's own words. Built
  from the first as well. The route asks `certificates.read` on the event; a role that
  exports registrations without it (the desk, a marketing role) gets both cells blank. Only
  what the REGISTRATION is assigned: a speaker's appreciation certificate is not on their
  registration's line.

The tab loads both kinds in one request and filters on the page
(`src/lib/certificates/people-filter.ts`, pure and tested): search, registration type,
checked in, survey, certificate, status. A status needs a certificate to be asked about: with
one chosen it is that certificate's cell; with "All certificates", "Not assigned" means on
none of the lists shown and a state means some certificate of theirs is in it. "Select all N
that match" takes every person the filters found, on every page, up to
`MAX_ASSIGNMENT_BATCH`.

Four rules from the review of the first version (`a5134945`):

- **Who may see everyone.** `certificates.read` is its own key. Listing every attendee needs
  `registrations.read` on the event, and every speaker `speakers.read`; the route asks both
  and passes the answer to the loader (`CertificatePeopleAccess`). Without a list's key the
  caller sees the people already on a certificate's list (plus the answered-on-no-list ones
  the report has always shown), and the response says so (`everyone`).
- **Speakers are not all speakers.** An event's speaker records include abstract submitters,
  session proposers and speakers who declined. Each speaker carries one group
  (`speakerBucketOf`: declined or cancelled first, else `speakerKindOf`, the Speakers page's
  own tabs, read through the caller's abstract and proposal keys). The speakers view opens on
  "Invited speakers" plus anyone already on a list, so "select all" cannot hand an
  appreciation certificate to every abstract author. The other groups are one choice away.
  Since Nov 20, 2026 someone who has submitted is still in "Invited speakers" when the
  organisers put them on the Faculty type (a speaker they added themselves, or a
  registration made Faculty by hand); the Faculty registration the old abstract sign-up
  gave an author does not count.
- **A link that says "N assigned" lands on those N.** A template's "N assigned" link and the
  summary cards open the list with Status = Assigned (`initialStatus`); a tab chosen by hand
  opens on everyone.
- **Selected people can be listed first.** Select by IDs (the pasted people) and "Show them
  first" in the bar (everyone ticked) hold those people at the top of page one (`listFirst`),
  whatever the search and filters show. THE ORDER CHANGES ONLY ON A CLICK THAT SAYS SO: those
  two, "Back to the normal order", and switching between attendees and speakers. Never
  because a box was ticked or unticked, a certificate was assigned in a cell, or the selection
  was cleared: a row moving then puts a different person under the cursor for the next click
  (the first version only ignored the held set while nothing was ticked, so it came back on
  the next tick; review of `4f4c29a2`). A line above the table says how many are listed
  first. The count beside the filters is what the FILTERS found, and the header checkbox
  ticks only the rows on the page that the filters show; a person held first from outside
  them is marked "outside the current filters" and ticked on their own line.
- **The ticks survive a search.** Tick people, search for another, tick them too. The bar says
  how many ticked people the current list does not show, the dialog is handed only people
  still at the event (`liveSelection`), and a person dealt with in their own cell is unticked.
  Switching between attendees and speakers clears the ticks.

The list is sorted by surname, then first name (a title must not decide the order). The
columns come from the page's own template list, so a certificate created a moment ago is
there; the report only supplies the counts.

Each row carries: assigned (who, when, how), survey answered, certificate (number, date,
hours) and one state from `recipient-states.ts` (client-safe, shared by the tab, the CSV and
the agent):

| State | Means |
|---|---|
| Sent | emailed or handed over (`isReleased`, the rule the portal uses, so "Sent" is what the person can download) |
| Issued, not sent yet | made, waiting in a run's review step |
| Sending | a run is in flight, or they answered and the next sweep takes them |
| Waiting for survey | the template sends automatically and they have not answered |
| Ready to issue | nothing sends it on its own: the template is manual, or the sweep already passed them |
| Could not send | auto-issue gave up after its retries |
| Revoked / Registration cancelled | as named |

Plus `answeredNotAssigned`: answered the certificate survey, not cancelled, assigned nothing,
on the registration or on its linked speaker (a faculty member whose speaker record holds an
appreciation certificate is not "on no list").

The Issue tab's pool (`eligibility.ts`) leaves out a person whose certificate is already on
its way in a run that has not finished (`liveRunItemFor`), survey auto-issue included, so an
Issue pressed while the sweep's run is in flight does not email the same certificate twice.

### The migration and what it does not do

The backfill copied every tag match (exact, as the code matched) and everyone who already held
a certificate (minus revoked) into rows. Locally, on a copy of production: 399 tag pairs
became 399 rows, 10 holders with no tag were added, a second run inserted nothing.

It writes rows only. It does NOT clear anyone's sweep stamp, so applying it sends no
certificate: a backfilled person who had answered before the migration shows as "Ready to
issue". The migration runs a few minutes before the new code serves, so a tag added in that
window is picked up by running the same block again:

```
docker exec ea-sys-worker npx tsx scripts/backfill-certificate-assignments.ts          # dry run
docker exec ea-sys-worker npx tsx scripts/backfill-certificate-assignments.ts --write
```

The script reads the statements out of the migration file (between the BACKFILL markers), so
there is one copy. Rollback: `docs/ROLLBACK.md`.

Being on a list and never sent is not harmless for ever: the next time such a person is
re-opened (another auto-issue certificate assigned to them, a switch turned on), the
certificate they were already owed goes out with it. The confirmation counts and names it, so
staff see it first; to keep someone from ever receiving it, take them off that list.

The script never puts back a person staff REMOVED after the deploy. Tags are never cleared,
so the statements alone would re-add them; each removal is an audit row
(`CERTIFICATE_UNASSIGNED`), and a new row for a removed person is taken out again before the
transaction commits (`heldBack` in the output). A removal of more than 200 people names only
the first 200, so every new row for that template is held back.

### Not built

- A "Certificate" column in the registrations CSV import. The email list on the Recipients tab
  covers the same job without touching an import that moves seats; see `docs/ROADMAP.md`.
- The tenancy suite gained tests for the new table that have not been run locally (the
  pooler was not up); they run in CI.

## Issue tab: the cover email can start from a saved template (Dec 1, 2026)

The cover-email step of a manual run (`cert-email-editor-dialog.tsx`, opened by "Issue
certificates to N people") has a **Start from** picker: "Certificate email" (the wording the
dialog opens with: the event's category template for one certificate, the bundle template for
several) or any of the organiser's own active saved email templates. Both this picker and the
send dialog's "Cover email" list and copy through `src/lib/certificates/cover-sources.ts`
(`savedCoverTemplates`, `coverFromSavedTemplate`, which takes only the body of a template saved
as a whole document).

**A saved template is shown as a preview, not as fields** (owner, Dec 1, 2026): the subject
field, the editor and the token list are hidden, and the email is rendered by the send dialog's
own certificate preview (`POST /email-preview`, `slug: "certificate"`; sample details, the
event's branding; in a sandboxed frame). Its wording is changed under Communications, Email
Templates. "Certificate email" keeps its editor. The run stores the subject and body on confirm
(`CertificateIssueRun.emailSubject` / `emailBody`), so nothing changed on the server.

Two things the step says before a send (review of f85246d3f): the placeholders a certificate
email does NOT fill, which would be sent blank (`coverEmailFilledTokens()` in `email-tokens.ts`,
kept in step with the resolver by a test; a speaker email's `{{speakerName}}` or
`{{organizerSignature}}`, for example), and a template too long for the issue route (subject
200, body 10,000).

The Issue certificates card is the FIRST card on the tab since the same day (owner); the
auto-issue summary and the run lists follow, and a run opened from them (View, Resume) says
"Showing above" and scrolls the card into view.

