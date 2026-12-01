# CRM module

> The file to read before you touch anything under `src/crm/`.

This is EA-SYS's sponsorship/exhibitor **sales CRM**: accounts (called companies in the code, the API and the database; renamed in the UI and the page URL on Oct 27, 2026, `/crm/companies` redirects), a deals
pipeline, the people we negotiate with, follow-up tasks, and notes. It is a
**bounded module inside the main app** — its own namespace end to end, but not a
separate deployable.

**Read these in order the first time:**

| Doc | What it is |
|---|---|
| this file | code layout, conventions, the invariants specific to this module |
| [`docs/CRM_STATUS.html`](../../docs/CRM_STATUS.html) | **live status** — what's done, pending, and *actually wired* vs not. Keep it current. |
| [`docs/CRM_MODULE_PLAN.md`](../../docs/CRM_MODULE_PLAN.md) | the blueprint + the locked owner decisions (§9) |
| [`docs/CRM_TENANCY_SWEEP.md`](../../docs/CRM_TENANCY_SWEEP.md) | the CRM multi-tenancy sweep as-executed (RLS policy layer + C1/C2/C4 wiring) — DONE, behavior-preserving on master |
| [`/AGENTS.md`](../../AGENTS.md) | the app-wide invariants this module also obeys |
| [`src/services/README.md`](../services/README.md) | service-layer conventions (CRM services follow them) |

---

## 0. The product boundary (Nov 6, 2026)

The CRM can be licensed per organisation. Five rules hold it as a module that
could be lifted out, without making it a separate deployment today:

1. **Entitlement before permission.** An organisation must HAVE the CRM
   (`Organization.enabledModules`, `src/lib/module-entitlements.ts`) before any
   permission in it matters. `requireCrmRead` (so every route), the `/crm`
   layout, the sidebar, the MCP tools and the workers all ask. Switching it off
   suspends: nothing is deleted, inbound mail waits under `held/<org>/`.
   The entitlement gates the CRM's own use, never another module's reading of
   facts: Budgets still counts a suspended CRM's won deals.
2. **Infrastructure only through `src/crm/integrations/`.** Storage, quote PDF
   and letterhead, accounting (QuickBooks) and events each sit behind a
   CRM-owned port with EA-SYS's implementation as the default.
   `__tests__/crm/crm-integration-ports.test.ts` fails on a direct import.
3. **Other modules read the CRM through a contract.** `src/lib/contracts/`
   holds the interface, the CRM implements it, `src/lib/module-wiring.ts` (the
   named ESLint exemption) hands it over. Procurement never names a CRM model
   (`__tests__/procurement/no-crm-tables.test.ts`).
4. **Email identity is per organisation** (`src/lib/crm-email-identity.ts`):
   sender, reply mailbox, reply domain and capture address. The `CRM_*`
   environment belongs only to the organisation it names.
5. **Money and responsibility are audited in the transaction**
   (`src/crm/lib/crm-audit.ts`); History stays best-effort beside it.

Personal data on request: export or erase one contact
(`services/crm-privacy-service.ts`); retention periods per organisation, off by
default (`lib/retention-rules.ts`, the `crm-retention` job).

## 1. What it is for (scope)

**Primary use case (locked, plan §9): a sponsor/exhibitor sales pipeline joined to
event data.** The thing no off-the-shelf CRM can do against our data is the join —
*"Abbott → BRIDGES 2026 → Gold → $40k → Negotiation"*. That join is the module's
entire reason to exist, so `CrmDeal.eventId` is a first-class link and `CrmCompany`
(the account) is the centre of gravity, not the person.

**In scope (v1):**

- **Companies** — first-class accounts (today `Contact.organization` is a string).
- **Deals** — a kanban pipeline: stages, value, owner, expected close, win/loss,
  tied to an event **or a corporate project**. **One of the two is REQUIRED, never
  both** (owner decisions, July 15 and Nov 12, 2026): `createDeal` returns
  `EVENT_REQUIRED` with neither and `EVENT_AND_PROJECT` with both, and `updateDeal`
  moves a deal from one to the other in one write but refuses to leave it on nothing.
  Both columns stay nullable so a deal survives its event being deleted
  (`onDelete: SetNull`); the rule is `resolveDealTarget` in `lib/deal-attribution.ts`.
- **Corporate projects** (Nov 12, 2026; `services/project-service.ts`, `/api/crm/projects`)
  — work that is not an event in EA-SYS (a client's own meeting, an advisory board):
  name, client account, days, place, owner. Anyone who may create deals may create
  one. A project can be **linked to an event**, only to correct a duplicate; its deals
  then count under that event everywhere deals are counted per event, and unlinking
  puts them back. See §3.9.
- **Email** — outbound sends to an event's sponsors (the *Email sponsors* button on the
  board) or to one deal's contacts (the *Email* button on a deal), with per-contact
  personalization + attachments + built-in templates. See §3.7.
- **CRM contacts** — the people we *negotiate with* (reps, exhibitor sales,
  procurement). See §3 — these are **not** the event contact store.
- **Tasks** — follow-ups with email reminders.
- **Notes** — the manual "we actually phoned them" activity log.
- **Filters** — sales rep, date range, value (finance-gated), lifecycle, industry.
- **Reports & export** — pipeline-by-stage, win/loss + win rate, per-rep leaderboard, a group-by breakdown (pipeline / rep / event / deal type / lost reason / expected-close month / closed month; `bucketDeals` in `lib/reports.ts`, one row fetch under the report's own `where`), and CSV export of the filtered deal list (values finance-gated).

**Out of scope (v1) — do not build these without a fresh decision:**

- Full two-way mailbox sync (Gmail/Outlook). *NOTE: an inbound-reply inbox now EXISTS
  (sponsor replies thread back into CRM → Inbox via SES; see `inbound-email-worker.ts`).
  What remains out of scope is replicating a full bidirectional mailbox sync — integrate
  a real Freshsales/HubSpot via n8n if that's ever needed.*
- Lead scoring / workflow automation.
- Hard delete as an ordinary action (a deal is revenue history — close it LOST; a company
  is merged, not deleted). **The one exception**: a SUPER_ADMIN may permanently delete an
  *archived* deal / company / contact — see §3.6.
- Multi-currency pipeline rollups (currency is stored per deal; report per-currency).

The stabilization-first concern that parked this module has **not** gone away: if a
real conference lands mid-work, the conference wins. The CRM schema is additive and
unreferenced by any live path, so pausing costs nothing.

---

## 2. Layout

```
src/crm/
  services/         domain logic — one file per aggregate, errors-as-values
    company-service.ts        find-or-create accounts (dedup)
    pipeline-service.ts       seed + edit the org's stage list (DEFAULT_PIPELINE_STAGES)
    deal-service.ts           THE important one — create/update, stage moves, close, deal↔contacts
    project-service.ts        corporate projects — create/update, the audited event link, archive
    crm-contact-service.ts    business contacts + link-to-event-contact
    task-service.ts           tasks + the reminder stamp
    note-service.ts           author-only notes
    sponsor-email-service.ts  outbound email — an event's sponsors OR one deal's contacts (reuses core sendEmail)
    crm-email-template-service.ts  editable per-org email templates (seed-once + CRUD; audits to core AuditLog)
    crm-product-service.ts    product/service catalog (seed-once + CRUD) + deal line items (add/edit/remove)
    crm-import-service.ts     Freshsales CSV import (companies/contacts/deals; dry-run-first, externalId upserts)
  lib/
    crm-roles.ts        PURE role predicates (canViewCrm / canOwnDeals / canViewDealValues / canDeleteCrm)
    crm-visibility.ts   SERVER-ONLY HTTP guards (denyCrmAccess / denyCrmWrite / denyCrmDelete)
    crm-route.ts        shared route boundary: auth + redaction + error→HTTP + write rate limit
    crm-types.ts        client-safe types + display constants (labels, colours, activity-action labels)
    crm-activity.ts     SERVER-ONLY: recordCrmActivity (the ONE change-log writer) + diffFields
    crm-notifications.ts SERVER-ONLY: notifyCrmUser (the ONE notification writer) + feed reads/mark-read
    deal-filters.ts     pure filter → Prisma-where parsing (the finance gate lives here)
    reports.ts          pure report math (pipeline/win-loss/leaderboard; redacted values stay null, never 0)
    sponsor-recipients.ts  PURE email-recipient resolution (dedup + narrow-never-widen intersection)
    crm-email-templates.ts client-safe built-in email templates (pre-fill only)
    pipeline-reconcile.ts  PURE planner: bring an org's stages to the canonical seed
    freshsales-import.ts   PURE import layer: header synonyms, row mappers, the re-import conflict rule
    use-crm-filters.ts  URL-backed filter state hook
  hooks/
    use-crm-api.ts      all React Query hooks (queries + mutations)
  components/           deal-board, *-detail-body (the record pages' content), create/edit/email dialogs,
                        record-layout.tsx (RecordHeader/RecordGrid/RecordCard/Facts — the shared record-page shell),
                        crm-overview.tsx (the Home/landing page's content), sortable-th.tsx (shared sortable header),
                        crm-activity-timeline, crm-load-error, event/company comboboxes, filters/
  agent-tools.ts        the CRM's MCP tool registrations (imported ONLY by the exempted register-mcp-tools.ts)
  reminders-worker.ts   the CRM task-reminder tick (runTick)

src/app/api/crm/*                REST surface — deals/companies/contacts/tasks/notes/pipeline-stages
                                 + activity (per-record) + activity/{feed,export} (org-wide + CSV),
                                 reps, events-lite, reports, sponsor-email/{recipients,send}
src/app/(dashboard)/crm/*        tabbed shell (Home · Deals · Accounts · Projects · Contacts · Inbox · Reports
                                 · Activity · Products · Templates; Tasks is reached by a button on Home and Deals) + Home (page.tsx → crm-overview) + list pages
                                 + RECORD PAGES /{deals,accounts,contacts}/[id]
scripts/reconcile-crm-pipeline.ts  one-off: bring an org's pipeline to the current stage list
worker/jobs/crm-reminders.ts     the cron shim that calls reminders-worker
prisma/schema.prisma             the Crm* models
__tests__/crm/*                  tests
```

**Data model (12 models):** `CrmCompany`, `CrmPipelineStage`, `CrmDeal`, `CrmContact`,
`CrmDealContact` (join, with a per-deal role), `CrmTask`, `CrmNote`, `CrmActivity`
(the change log — §3.6), `CrmNotification` (the in-app bell feed — §3.8),
`CrmEmailTemplate` (editable per-org email templates — §3.7),
`CrmProduct` (the product/service catalog) and `CrmDealProduct` (a deal line item —
snapshots name/category/sku at add-time; `unitPrice` set on the deal, pre-filled from
the catalog price; the deal Value stays MANUAL). `archivedAt` carries soft-delete on
company/deal/contact/task + email templates + products.
Plus enums for deal/task status, lifecycle, deal-contact role, and the activity entity.
See the `// CRM MODULE` block in `prisma/schema.prisma` — every model is heavily
commented with *why* its FK policies are what they are.

**Detail surfaces are PAGES, not sheets.** Deal, account and contact each have a
dedicated record page (`/crm/{deals,accounts,contacts}/[id]`) built from a `*-detail-body`
component on the shared two-column `record-layout` shell; clicking a board card / list
row navigates there. The old slide-out sheets are gone — no CRM detail sheet remains.

---

## 3. The load-bearing things

If you internalize nothing else, internalize these. Each exists because getting it
wrong causes a real bug, and several were caught the hard way during the build.

### 3.1 The import boundary is one-way, and enforced

`src/crm/` may import core (`@/lib/db`, `auth-guards`, `email`, `logger`,
`finance-visibility`, …). **Core must never import `src/crm/`.** This is enforced by
an ESLint `no-restricted-imports` rule in `eslint.config.mjs`, not by discipline —
"we'll remember" is exactly how the webinar module's namespace started leaking.

The permitted core-side touch points are listed BY NAME in the ESLint config's
exemption list — that list is the source of truth, count them there (it has grown
past the original three: the sidebar entry, the MCP registration line, the worker
job shim, plus the MCP builder entries reserved for the future tools). Adding one
is a deliberate act — you edit that exemption list, and you should have a reason.
(One was added and then reverted during the CrmContact rework; that's the bar.)

### 3.2 CRM contacts are a DIFFERENT population from event contacts

`Contact` = the **event** contact store: HCPs (doctors, nurses, allied health).
`CrmContact` = the **business** people we negotiate with (reps, procurement).

They are separate tables **on purpose**. Every `Contact` row is mirrored to the
external `contacts_centralv1` marketing table by `contacts-central-sync`, which
selects with **no where-clause**, and that feeds `mailchimp_*`. A pharma rep in
`Contact` would be marketed to as if they were a doctor. Separate tables make that
leak **structurally impossible**, not merely "prevented by remembering to filter".

The person who is genuinely **both** (a rep who also attends the conference) is
*linked* via `CrmContact.contactId` — one human, one record, two hats. A pointer,
never a copy. Same shape as `Speaker.sourceRegistrationId`.

**Never write a business contact into `Contact`, and never inline CRM fields into the
event contact surfaces.**

### 3.3 Visibility is the CRM's own boundary — not a reused predicate

The CRM needs "staff + MEMBER-can-read-but-not-write-and-not-see-money, never
ONSITE/REVIEWER/SUBMITTER/REGISTRANT". No existing predicate has that shape
(`canViewContacts` includes MEMBER but nothing about money or ownership;
`FINANCE_ROLES` includes ONSITE; `denyReviewer` blocks MEMBER who we *want* reading
the board). So the CRM has its own, in `crm-roles.ts`:

| predicate | who | used for |
|---|---|---|
| `canViewCrm` | staff + MEMBER (+ API keys) | reading the board at all |
| `canOwnDeals` | staff only (MEMBER excluded) | owning deals, any write |
| `canViewDealValues` | staff only | seeing / filtering by money |
| `canViewCrmInbox` | staff only | reading sponsor correspondence |
| `canDeleteCrm` | admin tier + CRM_USER | archive / restore |
| **`canExportCrm`** | **admin and above** (+ API keys) | **any CSV export** |
| `canPurgeCrm` | SUPER_ADMIN sessions only, **API keys refused** | permanent delete |

**`canExportCrm` is the module's narrowest READ boundary, and the only one tighter
than WRITE** (owner decision, August 7 2026). ORGANIZER and CRM_USER may edit and
archive records but may **not** export: reading the board is bounded and stays
inside the app; an export is one request that yields the entire commercial book as
a portable file, detached from the app and from any future revocation. A rep
walking to a competitor with that CSV is the specific loss this exists to prevent.
API keys ARE allowed (unlike purge) because the MCP read tools already serve the
same rows to a valid key — refusing the CSV endpoint alone would be theatre. If
that changes, the MCP surface must move in the same commit.

Enforced by `requireCrmExport` in `crm-route.ts`, which wraps `requireCrmRead`
(export is a *read* that is narrower than the other reads — chaining it through
the write gate would work today but would silently couple the two sets). A drift
test in `crm-route-gate-drift.test.ts` asserts that **every CRM route emitting a
CSV calls it**, keyed on the source containing `toCsv`/`text/csv` — because the
failure mode is a future third export route reaching for `requireCrmRead` like
its neighbours do.

**Two keys only an admin holds by role (owner, Nov 12, 2026).**
`crm.products.manage`: every change to the product catalogue (add, edit,
archive, restore, link to QuickBooks). Each handler under `/api/crm/products`
that changes it calls `denyCrmProductsManage(ctx)` after `requireCrmWrite` (so
`crm.write` is needed too); archive and restore of a product need this key and
not `crm.delete`. Reading the catalogue and
putting a product on a deal stay with everyone who works deals.
`crm.reports.view`: the Reports page, `GET /api/crm/reports` (`denyCrmReports`)
and the `get_crm_report` tool. It hides the summaries, not the deals: the board
still shows every deal to everyone in the CRM. CRM Home's two totals are deliberately NOT behind
it: they come from `/api/crm/reports/headline`, a pick from the same report, on
the read gate alone. Never add a field to the headline without asking whether it
belongs behind the key. `crm-admin-only-keys.test.ts` reads the route sources,
so a new product or report handler fails until it asks.

**Roles that reach the CRM:** SUPER_ADMIN / ADMIN / ORGANIZER (full, via the event platform), **MEMBER** (read-only, no money), and **`CRM_USER`** — a dedicated sales-team role CONFINED to the CRM (full pipeline + sees deal values, but blocked from events/registrations/invoices/settings via the proxy redirect, a zero-event `buildEventAccessWhere` branch, `denyReviewer`, and the sidebar). CRM_USER is NOT in `FINANCE_ROLES` (CRM deal money ≠ event finance). It uses `/api/crm/events-lite` for the name-only event picker since it has no event-API access.

`CrmDeal.dealValue` is in `FINANCIAL_KEYS`, so the existing `redactFinancialFields`
strips it for MEMBER unchanged. The column is named `dealValue`, **not** `value`, on
purpose: the redactor is a recursive strip-by-key-name, and a bare `value` would also
blank survey answers (which are `{ …, value }`). Don't rename it.

> Rule of thumb (from AGENTS.md): if you're reaching for an existing predicate
> because it's "close enough", that's the signal to write a new one.

### 3.3a A capped list must report its true total

Every CRM list route caps its page (`src/crm/lib/list-caps.ts`) — the board at
2,000, contacts and companies at 1,000. A cap is a **rendering budget**, not a
correctness mechanism, so each route also returns `{ total, truncated }` from a
count against the **same `where`** and the UI renders a banner.

The bug this rule exists to prevent: the board used to return at most 1,000 rows
and say nothing, so an org with 10,412 deals saw a pipeline with 1,000 deals in
it. That is not a visibly broken screen — it is a plausible one, and every total
anyone read off it was wrong. Silent truncation on a sales pipeline is worse than
an obviously empty screen, because nobody goes looking for the missing rows.

Two things to keep right when adding a list:
- **Count the same `where` object** the page used. A divergent count is worse
  than no count — the banner would state a wrong number confidently.
- **Compare `total` against what was RETURNED**, not against the cap. Keying on
  `returned === CAP` false-positives on an org holding exactly CAP rows.

### 3.4 State transitions are conditional claims, never blind writes

A kanban board is the most concurrent surface in the product — two people drag the
same card, both releases fire. So every state change is a **claim**: an `updateMany`
whose `where` includes the state you *believed* you were transitioning from. Zero rows
affected = someone got there first → 409, and the UI rolls back its optimistic move.

- `moveDealStage()` — `where { id, stageId: fromStageId }`
- `closeDeal()` / `completeTask()` — `where { …, status: OPEN }`

Never `update`-by-id a status/stage. Check-then-act on a shared row is always a bug
here (this codebase has been bitten enough to have this as a house pattern — same as
check-in and abstract-status).

### 3.5 Every relation id from a request body is bound to the org before use

`companyId`, `eventId`, `ownerId`, `stageId`, `crmContactId`, `contactId` — all arrive
from the client. Each is validated against `{ id, organizationId }` **before** it's
written. An unbound nested id straight from the URL is this codebase's single
most-repeated IDOR (accommodation H1, invoices H9, contacts H1). The services do this
in `validateRelations` / `resolveStage`; don't skip it in a new path.

### 3.6 Soft-delete is the default; the ONE hard-delete is SUPER_ADMIN-only

Deal / company / contact / task **soft-delete by default** — `archivedAt` is set, never a
row removed, so the record and its history survive and it can be restored. Every list /
board / report / CSV filters `archivedAt: null`; the reminder worker skips archived
tasks. Archive/restore is **admin + CRM_USER only** (`canDeleteCrm`, narrower than the
write predicate — ORGANIZER may edit but not archive).

**The one deliberate exception (owner request, July 20 2026): a SUPER_ADMIN may
PERMANENTLY delete ARCHIVED deals, companies and CRM contacts** — per-record ("Delete
permanently" on the record page) or in bulk ("Empty archive" in each archived list view).
This is `crm-purge-service.ts` + `POST /api/crm/purge`, gated by `requireCrmPurge`
(`canPurgeCrm` — SUPER_ADMIN sessions only). It is the **narrowest** CRM predicate and the
only one that **refuses API keys** — erasing revenue history is a human decision, not an
automatable one. Two other rules keep it safe: it is **archived-only** (an active record
is never purgeable — `NOT_ARCHIVED`), and **every purge snapshots the row into a core
`AuditLog` entry** (the deleteStage precedent: after the delete, the audit row is the only
record it existed). A company still referenced by any deal is refused (`COMPANY_HAS_DEALS`
— the FK is `Restrict`); the bulk purge runs deals→companies→contacts so a company whose
only deals were just purged becomes deletable in the same pass, and it **reports** every
per-record refusal rather than silently skipping.

**Archive integrity (Oct 28, 2026), from an external test list:**
- The purge's `AuditLog` row is written **inside** the delete's transaction, so a failed
  audit rolls the delete back, and the delete itself matches `archivedAt IS NOT NULL`, so a
  restore that lands after the read wins (`NOT_ARCHIVED`).
- **Nothing is silently attached to an archived record.** Find-or-create by email or name
  refuses an archived match (`CONTACT_ARCHIVED` / `COMPANY_ARCHIVED`, naming its id),
  and a new contact, deal or deal link cannot point at an archived account or contact.
  An edit that keeps an already-archived account is still allowed. Two automatic paths
  differ by design: partnerships capture **restores** a contact who writes in (History
  says why), and the CSV import keeps its older rule of updating archived matches and
  **reporting** them, never restoring.
- A PATCH that sends `archived` with other fields is a 400 (`crm-archive-patch.ts`); the
  deal PATCH names `stageId` / `status` and points at their own routes.
- A lost History line is an accepted loss, logged with the record, action and the
  names of the changed fields, never their values (see `crm-activity.ts`).

The "detailed activity log" (`CrmActivity`) is written by **exactly one function**,
`recordCrmActivity` in [`lib/crm-activity.ts`](lib/crm-activity.ts) — every service
calls it and nothing else writes the table, so the trail can't drift between callers
(the no-cross-caller-duplication rule; the per-service `writeAudit` helpers this
replaced were the smell). Edits record field-level before→after via `diffFields`. It is
the CRM's own store, **not** the core `AuditLog` — org-scoped, diff-shaped, and actually
read in the UI. Deal money in a log payload is redacted for MEMBER by the same
`FINANCIAL_KEYS` machinery the board uses.

### 3.7 CRM email reuses the CORE send, never the event bulk-email pipeline

Outbound CRM email (sponsor blast + per-deal send) lives in `sponsor-email-service.ts`
and OWNS the audience + token logic, but it renders + sends through the **core**
primitives — `sendEmail` / `renderAndWrap` / `brandingFrom` (crm→core, allowed). It does
**not** touch the event `executeBulkEmail` pipeline (built around event recipient types —
registrations/speakers — and importing it here would drag those concerns across the
boundary the wrong way). Two entry points (`sendSponsorProspectus` for an event's
sponsors, `sendDealEmail` for one deal) funnel through one shared `dispatchCrmEmail`
(validate → **narrow-never-widen** intersection → batch with per-recipient failure
isolation). The audience is the pure, unit-tested `sponsor-recipients.ts`
(`collectSponsorRecipients` dedups on `emailKey`; a single deal is a one-element list, so
the same logic + tests cover both). Each success writes an `EmailLog` row (entity `OTHER`
+ the crmContactId — `EmailLogEntityType` has no CRM value, so no schema change) and a
CRM history row; the routes multiplex (`?eventId=` | `?dealId=`; send requires exactly
one). Staff-only + a dedicated `crm-sponsor-email:org` 10/hr bucket.

The **templates** the compose dialog offers are editable per-org rows (`CrmEmailTemplate`,
managed on the **Templates** tab), **not** hardcoded — seeded once from the
`crm-email-templates.ts` constants by `ensureCrmEmailTemplates` (the constants survive
only as the seed). Templates are config, so they audit to the **core `AuditLog`** (like
`pipeline-service`), not the entity-typed `CrmActivity`. Create/edit = write access;
archive = `canDeleteCrm` (admin + CRM_USER).

### 3.8 Notifications are the CRM's OWN feed, with ONE writer

In-app notifications (`CrmNotification` + the bell in the CRM shell header) are
**deliberately separate from the core notification service** (owner decision,
July 17): the event platform's bell reads `Notification`, the CRM bell reads
`CrmNotification`, and neither feed leaks into the other — do NOT "unify" them.
In-app only: no email (the reminders worker already emails task owners), no push.

`notifyCrmUser()` in [`lib/crm-notifications.ts`](lib/crm-notifications.ts) is the
**only** insert path (the recordCrmActivity one-writer rule again), and it owns the
two cross-cutting rules so no call site can forget them: a user is **never notified
about their own action** (actor/recipient compare lives in the writer), and it
**never throws** (the mutation it describes already committed — failures log and
are swallowed; callers `void`-call it after the real write).

Triggers: deal assigned (create/re-assign), your deal stage-moved / won / lost
(a drag into a mapped terminal column announces the OUTCOME, not a stage move),
task assigned, the reminders worker's task-due nudge (minted right after the
`remindedAt` claim, so it rides the same idempotency as the email and reaches
mailbox-less temp accounts), and an email arriving in the inbox. That last one goes
to the first of the deal's owner, the contact's owner and the account's owner who may see the
inbox (`emailNotificationCandidates` in [`lib/email-notification-recipient.ts`](lib/email-notification-recipient.ts)
for the order, `inboxNoticeRefusal` in [`services/crm-inbox-notice-eligibility.ts`](services/crm-inbox-notice-eligibility.ts)
for who may be told: in the organisation, not deactivated, `crm.read` + `crm.inbox.read`; Nov 25, 2026; asked by
both inbound doors). An unverified email that has just created its contact skips the account step. Until then it reached only a deal's
owner, and 98 of the first 113 emails received were on conversations with no deal.
The email FORWARD copy still goes to the deal owner only. Titles/messages carry **no deal money**, so the
FINANCIAL_KEYS redaction question never arises for this feed. Reads/mark-read are
scoped to the caller's own `userId` + org in the `where` clause — a foreign id
matches nothing (no IDOR by construction). API-key callers get an explicit 400
`NO_USER_CONTEXT` (notifications are per-user; a key has no user).

---

### 3.9 "The deals of an event" is a rule, not a column

Since corporate projects (Nov 12, 2026), a deal counts under an event in two
ways: `deal.eventId`, or `deal.project.eventId` when its project was linked to
that event to correct a duplicate. `lib/deal-attribution.ts` is the one place
that knows: `dealsOfEventWhere(eventId)` for a query, `attributedEventId(deal)`
for a row. The board's event filter, the reports, the CSV export, the event's
sponsor email and the Budget revenue contract (`integrations/revenue-provider.ts`)
all ask it.

**Never write `where: { eventId }` on `crmDeal` to mean "this event's deals".**
It reads correctly, passes every test with no linked project in it, and leaves
a linked project's money out of that one surface. What is NOT covered, on
purpose: how one deal presents itself (email branding, `{{event…}}` tokens, the
quote's tax rate) still reads the deal's own event.

Whatever moves revenue between an event's figures and none is audited inside
the same transaction as the change: linking or unlinking a project
(`CRM_PROJECT_EVENT_LINK_CHANGED`; a project CREATED already linked carries the
event on its `CRM_PROJECT_CREATED` row), and moving one deal between events or
between an event and a project (`CRM_DEAL_TARGET_CHANGED`). Not audited: an
event deleted while a project is linked to it (the database clears the link).

A deal holding BOTH an event and a project is never written by this code; the
image before this feature can write one after a rollback (docs/ROLLBACK.md).
`dealsOfEventWhere` counts it under its own event only, so the two halves of
the rule agree and nothing is counted twice.

## 4. Code conventions

Follows the app-wide rules in [`/AGENTS.md`](../../AGENTS.md) and the service
conventions in [`src/services/README.md`](../services/README.md). CRM-specific points:

- **Services are the one home for any op called from >1 entry point.** REST + MCP +
  worker all delegate; they never re-implement. Errors are returned as values
  (`{ ok: false, code }`), never thrown across the boundary. A service never imports
  `next/server`.
- **Routes are thin.** Auth, money-redaction, error→HTTP mapping and the default write
  rate limit all live in `crm-route.ts` (`requireCrmRead` / `requireCrmWrite` /
  `redactForCaller` / `crmErrorResponse`). A handler that hand-rolls its own guard is
  how one ends up missing — a **source-level drift test**
  (`crm-route-gate-drift.test.ts`) fails if any `/api/crm/**` handler forgets a gate.
- **The write rate limit lives inside `requireCrmWrite`**, not in each route, so an
  unprotected CRM write is not expressible.
- **Every mutation writes an audit row** (fire-and-forget with a logged catch) and
  **every failure path logs** (no silent 4xx/5xx). Deletes snapshot the row into the
  audit `changes`, since after the delete the audit entry is the only record it
  existed.
- **Client/server split is real.** Anything imported by a `"use client"` component
  (components, `crm-types.ts`, `crm-roles.ts`, `use-crm-filters.ts`) must **not** pull
  a Node builtin into its graph. `crm-roles.ts` (pure) is client-safe;
  `crm-visibility.ts` (imports the logger → `fs`) is server-only. Mixing them broke the
  build once — the symptom in the wild is "the button does nothing, no logs".
- **Filters that could widen a result set must fail closed.** A bad date or unknown
  status is *ignored*, never allowed to drop the predicate and return everything
  (the bulk-email lesson). And the value filter is **server-gated** — see §3.3.
- **Dedup by a normalized key in the index, not by asking every writer to normalize.**
  `CrmCompany.nameKey` and `CrmContact.emailKey` (trim+lowercase) carry the unique
  index. Export the key function so backfills/imports derive the *same* key the
  runtime does.

---

## 5. Adding things — quick recipes

**A new field on an existing model:** additive + nullable migration only (prod shares
one DB across the blue-green swap — see AGENTS.md rule 4). Add to the service's input
type, the route's Zod schema, the client type in `crm-types.ts`, and the relevant
form/detail component.

**A new operation:** put the logic in the right `*-service.ts` (never in the route);
add a thin route that delegates; add a hook in `use-crm-api.ts`. If it's a state
transition, make it a conditional claim (§3.4).

**A new route:** it MUST call `requireCrmRead` or `requireCrmWrite` (the drift test
enforces this). Reads use `requireCrmRead`; any mutation uses `requireCrmWrite`.

**An MCP tool** (not built yet): goes in `src/crm/agent-tools.ts`, registered via one
line in `mcp-server-builder.ts` (a permitted touch point), and bump `package.json`
version (the MCP cache-invalidation hint). See the plan §7.7.

**Always run the gate before you push:** `npx tsc --noEmit && npm run lint &&
npm run test && npm run build`.

**Real-DB integration tests (`npm run test:integration-db`):** the mocked suite
(`__tests__/crm/*`) is fast but can't verify what only Postgres enforces — a
`@@unique` race, a `$transaction` rollback, a conditional-claim `updateMany`, the
junction `organizationId`. Those go in `tests/integration-db/*.test.ts` (the shared real-Postgres harness,
also home to the procurement, worker and registration suites), which run against
a REAL Postgres (`db` pointed at a `crm_test` database on the shared test
container — `docker compose --profile crm-test up -d`, then `INTEGRATION_TEST_DATABASE_URL`
per `.env.example`). Mirrors the tenancy harness; a separate vitest project, so it
stays out of the fast `vitest run`. CI runs both. **New CRM logic whose
correctness depends on a DB constraint/transaction gets a real-DB test here.**

---

## 6. Status & what's next

The current, honest state — done / pending / linked-vs-not — is in
[`docs/CRM_STATUS.html`](../../docs/CRM_STATUS.html), and that is the page to keep
current. As of Jul 24, 2026 the module is **deployed and live in production** (migrations
applied; the CRM entry is visible in the staff sidebar; the inbound-reply email pipeline
runs on SES). Notable open items: **pipeline-stage
management UI** (rename/add/reorder is script/seed only today — no in-app editor), **MCP
tools**, the `Contact.organization → CrmCompany` backfill, the won-deal →
`Event.settings.sponsors[]` handoff, and the **Week-4 adversarial review** — which,
given that three separate guards (the build, a drift test, and an owner review) each
caught things during the build, should be treated as required, not a formality.

**Shipped surfaces (July 27 session — UI improvement pass).**

- **CRM Home / Overview** (`/crm` → `crm-overview.tsx`; new first tab). `/crm` used to
  redirect straight to the board; it now lands on an action-oriented "what needs me today"
  page: a KPI strip (open pipeline · deals needing attention · overdue tasks · unread
  replies, or win-rate when the caller has no inbox access), a "deals needing attention"
  panel (OPEN deals overdue or closing ≤7 days), "my tasks" (overdue first), and a
  "recent for you" feed. Built ENTIRELY on existing endpoints (report/tasks/deals/inbox/
  notifications — no new server surface); finance-gated (money "—" for MEMBER); inbox KPI
  staff-gated. The Home tab is matched EXACTLY (`/crm`) so it doesn't light up for every
  sub-route.
- **Org-wide Activity view + CSV export** (the **Activity** tab, `/crm/activity`). The change
  log (`CrmActivity`) was only readable one record at a time; now the whole org's history is
  filterable by **user (actor), timeframe (date range), entity type and action**, cursor-paged
  ("Load older"), with a **CSV export** honouring the active filters. Shared query layer in
  `crm-activity.ts` (`buildOrgActivityWhere` / `parseOrgActivityFilters` / `listOrgCrmActivity`
  / `…ForExport`) + a client-safe `formatActivityChangeSummary` in `crm-types.ts`, both used by
  the feed AND the export so a filter/summary can't drift. Read-gated (same readers as per-record
  history) and money+prose-redacted end to end — the export redacts BEFORE building the Summary
  column, so a MEMBER's CSV can't leak a value or a prose channel; cells formula-injection-escaped;
  export rate-limited 30/hr/org. **No schema change** (the `(organizationId, createdAt)` index
  already existed — this was a missing read surface, not a data problem). **Retention/auto-archive
  deliberately NOT built** (owner decision: skip for now — the table grows unbounded, fine at
  current volume).
- **Filter consistency + sortable columns on Companies & Contacts.** Both lists moved from local
  React state to **URL-backed filters** (`useCrmFilters`) like the board/reports/tasks, so a
  filtered/sorted view is shareable, bookmarkable and back-safe; each page wrapped in a Suspense
  boundary. Added **sortable column headers** (shared `sortable-th.tsx`) with `aria-sort` (WCAG):
  Name/Contacts/Deals on Companies, Name/Score/Deals on Contacts. Sort is offered ONLY on
  unambiguous columns — never a cross-currency "deal value".

**Shipped surfaces (July 15 session).**

- **Dedicated record pages** for deal, account AND contact (`/crm/{deals,accounts,contacts}/[id]`)
  on a shared **two-column record layout** (`record-layout.tsx`: header + main work area +
  sticky facts sidebar). Replaced the slide-out sheets — **no CRM detail sheet remains**;
  records cross-link (account→deals/people, contact→deals/company).
- **Outbound email** — the sponsor blast + the per-deal send + built-in templates (§3.7).
- **Pipeline stages** are now New → Proposal → Negotiation → Contract Signed → Purchase
  Order → Invoice Sent → **Won** → **Lost** (Won/Lost keep those names — `closeDeal` is
  name-bound). `ensurePipelineStages` never mutates an existing org's pipeline, so an
  existing org is brought over by `scripts/reconcile-crm-pipeline.ts` (pure
  `pipeline-reconcile.ts` planner; dry-run first; deals in dropped columns move to New).
- **Deal requires an event or a corporate project** (§1) — enforced at create/edit.
- **Product/service catalog + deal line items** (`crm-product-service.ts`, the **Products**
  tab, the Products card on the deal page) — seeded from Meeting Minds' service list
  (`crm-products-seed.ts`, 131 products); `category` = the functional group, `source` =
  In-House/Out-Sourced. A deal is itemized from catalog products (qty × unit price, price
  set on the deal); the deal **Value stays manual**. Line prices are finance-gated (`price`
  / `unitPrice` in `FINANCIAL_KEYS` → redacted for MEMBER); line rows snapshot
  name/category so a catalog edit never rewrites a deal.
- **Editable email templates** — the compose picker is backed by a per-org store (§3.7),
  managed on the **Templates** tab.
- **Reps picker excludes ORGANIZER** (`/api/crm/reps`) — sales team + admins only.
- **Edit + soft-delete (archive) + change-log** on every record (§3.6).
- **In-app notifications** (July 17) — the CRM's own bell in the shell header (§3.8):
  deal assigned / stage moved / won / lost, task assigned, task due. Separate from
  the core notification bell by design; migration `20260717120000_add_crm_notification`.
