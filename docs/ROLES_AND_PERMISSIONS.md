# Roles and permissions: who can do what

> **Read this before changing any role guard, and change it in the same commit.**
> Every claim was verified against the code on **2026-09-21** by resolving each
> predicate to its role set, not by reading comments or older documents. The
> boundary table in §4 is pinned by `__tests__/lib/roles-and-permissions-doc.test.ts`:
> it evaluates every predicate for all eleven roles and fails when a row here
> stops matching the code. A permissions table nobody updates is worse than no
> table, because it gets quoted (the rule [DATA_EXPORTS.md](DATA_EXPORTS.md)
> already lives by).

**Custom roles Phase 2 (from Oct 1, 2026).** Swept routes now check a
permission key with `requirePermission()` instead of the predicates named
below, with the same role sets except where
[CUSTOM_ROLES_PLAN.md](CUSTOM_ROLES_PLAN.md) §6 "Behaviour changes so far"
lists an owner-approved change. The changes that touch this page are folded
in below (Oct 2, 2026).

This page is the one place that answers "what can a Member do". The older
summaries in ROADMAP, HANDOVER, ARCHITECTURE and the security posture document
point here. The user guide's chapter 15 is the same content in operator words.

---

## 1. The roles, in one line each

Eleven roles on `User.role`, plus two principals that are not roles.

| Role | Bound to an organisation | Sees which events | In one line |
|---|---|---|---|
| **SUPER_ADMIN** | yes (an org-less Super Admin is the platform operator) | every event in the org (every event, when org-less) | Everything an Admin can do, plus the operator surfaces (Logs, ID lookup, Backups, Help queries, Agent messages, Docs, alert silencing), INTERNAL API-key and OAuth tiers, the Roles and System tabs, HR without a grant, CRM purge. |
| **ADMIN** | yes | every event in the org | Full control of every event and of the organisation: settings, users and invites, integrations, API keys, Activity, sign-in activity, CRM incl. export, budget authoring and the catalogue. |
| **ORGANIZER** | yes | **every event in the org** (org-wide, never "assigned events only") | Full control of every event: registrations, money movement, speakers, programme, communications, certificates, reimbursements, travel grants. Contacts read, write and export. No CRM and no Budgets of its own since Oct 7, 2026 (a custom role adds them). May create Onsite Staff accounts and assign them. Cannot touch org settings, users, API keys, integrations, the Activity page or sign-in activity, and cannot approve a claude.ai (MCP OAuth) connection (admins only since Oct 6, 2026). |
| **MEMBER** | yes | every event in the org | Internal staff who read everything, **amounts included**, and run the registration desk (add, edit, check in, badges, record a payment). No other write. **No invoices since Nov 20, 2026 (owner):** no Invoices page on an event, no organisation invoice book, no invoice export, and no invoice, receipt or quote PDF; a custom role, made by a super admin, gives them back to one person. The payer's name on the Registrations list is plain text for a Member (its page asks `invoices.ledger`). Reads survey answers (since Oct 2, 2026) and lists a speaker's documents without opening the files. Never sees entry or DTCM barcodes, cannot export registrations or webinar attendance, cannot open supporting documents. No CRM and no Budgets since Oct 7, 2026 (a custom role adds them). AI Agent with the same permissions as its screens (since Oct 5, 2026): the desk actions, never the reviewers list, media library, scheduled emails or certificate templates. |
| **ONSITE** | yes | **only events it is assigned to** (Settings, Team) | Temporary desk staff and contractors. On an assigned event: the registrations list, add and edit, check in and undo, badges, record a payment, export the list, entry and DTCM codes, spare DTCM codes. Sees amounts. Also reads, on an assigned event, the registration types, promo codes, agenda, speakers, abstracts and proposals, and the webinar console's attendance screens, and the event's invoices, quotes and invoice CSV (kept as found by the owner, Oct 1 to 5, 2026). Never the organisation's invoice book, which it could read until Oct 5, 2026; it reads the payer list (for the add-registration form) but not a payer's detail. Nothing else, and unassigned events do not exist for it. |
| **WEBINARS** | yes | WEBINAR-type events for management; every org event for the desk | **Retired Oct 7, 2026: no longer assignable** (the webinar team are MEMBER plus the "Corporate" custom role; production had no WEBINARS account left). A leftover account keeps what follows. Organizer-grade control of webinar events, registration desk on every other event (Member parity, no assignment needed). Never: org settings or users, API keys, CRM, contacts, sign-in activity, refunds, credit notes, cancellations, certificates (including the certificate bulk email, since Oct 6, 2026), reimbursements, the AI Agent, event delete or clone, promo codes, the org invoice ledger. |
| **CRM_USER** | yes | none | The sponsorship pipeline only: deals, companies, CRM contacts, tasks, inbox, deal values, archive. Contact-store read. No events, no CSV export, no purge. Since Nov 12, 2026 it sees the product catalogue and puts products on deals but cannot change the catalogue, and cannot open Reports (CRM Home keeps the open pipeline total, and the board still shows every deal); a custom role adds either. **A custom role may add event work** (events, the desk and organisation keys; Oct 19, 2026), for example a Sales role that sees events and manages sponsors: the person then works only what that role grants (`CRM_USER.extendableAreas`). |
| **HR_USER** | yes | none | The HR module only (attendance, leave, holidays). Nothing else. |
| **BASE** | yes | only what its custom roles grant | The **"Base role"** (Oct 23, 2026; [BASE_ROLE_PLAN.md](BASE_ROLE_PLAN.md)): **no default permissions and no area of its own**. Everything comes from the custom roles the person holds, which may extend into events, the desk and single organisation pages (`BASE.extendableAreas`), never Budgets, CRM or HR, and the person cannot be ticked for HR access. Without a custom role the person signs in to an empty Events list. Lands on Events when a role adds event or desk work, else on its first organisation page (a contacts-only role lands on Contacts). Never notified (not in `NOTIFIED_ROLES`). Grantable only while custom roles are on (`CUSTOM_ROLES_ENABLED`). First use: a marketing colleague with a role that sees events and exports registrations and contacts; the exports then leave money and barcodes blank because the role holds neither finance nor barcode access, and the contacts export leaves out phone, notes and ID numbers unless the role also holds "Export private contact details" (every built-in role that exports contacts holds it). |
| **REVIEWER** | no | events whose reviewer pool lists them | Read and score the abstracts assigned to them on those events, from `/my-reviews`. Nothing else. Reviewing itself is not exclusive to this role: see below the table. |
| **SUBMITTER** | no | events holding their speaker record | Their own abstracts and session proposals, and My Details. Nothing else. |
| **REGISTRANT** | no | events holding their registration | `/my-registration` only: view and edit their own details, pay, download their quote or invoice. |
| **API key** (role `null`) | the org that issued it | every event in the org | Admin-equivalent on REST and MCP for the org's event data, barcodes and exports included. Refused on the operator surfaces, sign-in activity, supporting documents, HR, Budgets and Procurement, CRM purge and quote defaults, and custom-role management. A SUPER_ADMIN may issue an INTERNAL-tier key that bypasses the hourly MCP limit. |
| **Custom role** (permission set) | the org | n/a | Not a `User.role`. A named set of Budgets and Procurement permissions a Super Admin creates under Settings, Roles and tags onto a person **on top of** their base role; several sets add up. Budgets keys always; any other key once `CUSTOM_ROLES_ENABLED` is on, but only inside the parts of the app the person's base role works in (assignment refuses the rest, `OUTSIDE_AREAS`), and never `roles.manage`, `users.manage`, `apiKeys.manage` or `mcp.connect` (admin-only, Oct 6, 2026). A role change clears a person's custom roles. |

**Reviewing follows the assignment, not the role (Nov 9, 2026; assignment only since Nov 10, 2026).** Any account assigned an abstract reads and scores it from `/my-reviews`; being on the event's reviewer pool alone shows no abstract (the pool is who an organiser assigns from and emails). A REVIEWER account's event Abstracts list, abstract page and status change follow the same rule. An assigned person has the My Reviews sidebar link: most reviewers are speakers, so their account is a SUBMITTER. It grants review work only: their event pages and their other access do not change. A SUBMITTER or REGISTRANT must confirm its address first (`User.emailConfirmedAt`), because anyone can create those accounts on any address through a public form; a REVIEWER comes only from an emailed invitation or an admin and is not asked. Nobody reviews their own abstract, and a REVIEWER cannot set its status either. A declared conflict stops the review, the status change and the named view of other reviews, and hides the abstract on the review page; a REVIEWER account can still read it on the event Abstracts list. **One person, one portal:** the header reads "My portal" for these three accounts and the sidebar shows what the person holds, because someone can review on one event and submit to another. A REVIEWER who signs in to submit an abstract becomes a SUBMITTER after proving the password, as a REGISTRANT always has; they keep scoring from My Reviews and lose, on every event at once, the event Abstracts list, its status dialog, the named reviews and session proposal reads on their pool events. Nothing warns them on the form yet. The rule is [abstract-reviewer-access.ts](../src/lib/abstract-reviewer-access.ts).

Internal-domain rule: a person registering with a `meetingmindsdubai.com`
address (after verification) or a `meetingmindsexperts.com` /
`meetingmindsgroup.com` address (at once) gets the org attached even as a
REGISTRANT, so "org-bound" alone is never a sufficient check.

---

## 2. Writes: three tiers

1. **Full write:** SUPER_ADMIN, ADMIN, ORGANIZER (`WRITE_ROLES`). Every other
   role is refused on every non-abstract write unless a route opts it in. The
   list is an allow-list since Sep 16, 2026: a role string the code does not
   know fails closed.
2. **Desk opt-in** (`REGISTRATION_DESK_ALLOW` = ONSITE, MEMBER, WEBINARS):
   add a registration, edit one, check in and undo, print badges, record a
   payment, assign a spare DTCM code (which also needs the barcode boundary in
   §4, so MEMBER is refused there). Every desk route resolves its event through
   the scoping in §3, so ONSITE reaches only its assigned events.
3. **Webinar opt-in** (`WEBINAR_STAFF_ALLOW` = WEBINARS): about 55 route files
   on WEBINAR-type events only: create webinar events (a conference is refused
   with `WEBINAR_ONLY`), event settings and content, registrations including
   bulk and imports, communications, email templates, scheduled emails,
   sessions, tracks, Zoom, speakers, registration types, media, sponsors,
   survey. Every one of them pairs the opt-in with the §3 lookup, so the same
   route fails closed on a conference.

Abstract routes carry their own rules: a REVIEWER scores what it is assigned
or pooled on, a SUBMITTER writes its own DRAFT rows, staff decide.

---

## 3. Event scope (`buildEventAccessWhere`)

| Role | Resolves to |
|---|---|
| SUPER_ADMIN, ADMIN, ORGANIZER, MEMBER | every event in the org |
| SUPER_ADMIN with no org | every event (platform operator) |
| ONSITE | org events where the user holds an `EventStaffAssignment` row (the `settings.onsiteUserIds` JSON is not read since Oct 6, 2026) |
| WEBINARS | `eventType = WEBINAR` on the manage surface; every org event on the desk surface (events list and detail, registrations list, create, detail, check-in, badges, payments, activity) |
| CRM_USER, HR_USER | no event at all |
| REVIEWER | events whose `settings.reviewerUserIds` contains the user |
| SUBMITTER | events with a Speaker row linked to the user |
| REGISTRANT | events with a Registration row linked to the user |
| API key | every event in the org |

A route that opts a restricted role in but keeps a hand-rolled org-scoped
lookup fails open. The invariant is documented on `WEBINAR_STAFF_ALLOW` and
pinned by the ONSITE cross-event isolation and WEBINARS regression tests.

---

## 4. Visibility boundaries, exact sets (pinned by test)

Every boundary is a permission key, decided by `can()` (custom roles Phase 6,
Oct 6, 2026: the role predicates that used to name these rows, `WRITE_ROLES`,
`canWrite`, `canViewFinance` and the rest, are deleted). Several keys
deliberately disagree; reaching for one because it is close enough is the
signal to use or add the right one. The test reads this table by the
backticked key, judges it for each built-in role (on an event the role is
assigned to; on a conference, so the Webinars role's webinar-only keys read
"no"), and compares the role and API-key columns to the code. Custom roles can
add keys to a person within their base role's areas; this table is the
built-in roles only.

| Boundary | Permission | Roles | API key |
|---|---|---|---|
| Edit an event (and the other management writes, on a conference) | `events.update` | SUPER_ADMIN · ADMIN · ORGANIZER | yes |
| Registration desk: check in (and add, edit, badge, record payment) | `registrations.checkin` | SUPER_ADMIN · ADMIN · ORGANIZER · MEMBER · ONSITE · WEBINARS | yes |
| Money: amounts, prices, payments (the Invoices pages and PDFs also ask `invoices.read` / `invoices.ledger`, which MEMBER does not hold since Nov 20, 2026) | `finance.view` | SUPER_ADMIN · ADMIN · ORGANIZER · MEMBER · ONSITE · WEBINARS | yes |
| Door credentials: entry barcode, DTCM code | `barcode.view` | SUPER_ADMIN · ADMIN · ORGANIZER · ONSITE · WEBINARS | yes |
| Contact store, read | `contacts.read` | SUPER_ADMIN · ADMIN · ORGANIZER · MEMBER · CRM_USER | yes |
| Contact store, export | `contacts.export` | SUPER_ADMIN · ADMIN · ORGANIZER · MEMBER | yes |
| Registrations CSV export | `registrations.export` | SUPER_ADMIN · ADMIN · ORGANIZER · ONSITE · WEBINARS | yes |
| Sign-in activity and who is online | `loginActivity.read` | SUPER_ADMIN · ADMIN | no |
| Supporting documents (resident letters and the like) | `supportingDocs.view` | SUPER_ADMIN · ADMIN · ORGANIZER | no |
| Zoom host credentials (start URL, passcode, stream key) | `zoomHost.view` | SUPER_ADMIN · ADMIN · ORGANIZER · WEBINARS | yes |
| Speaker reimbursements (passports, bank details) | `reimbursements.manage` | SUPER_ADMIN · ADMIN · ORGANIZER | no |
| Delete an abstract, with its reviews (ADMIN since Nov 17, 2026; an ORGANIZER edits and decides but does not delete) | `abstracts.delete` | SUPER_ADMIN · ADMIN | no |
| CRM, read the board | `crm.read` | SUPER_ADMIN · ADMIN · CRM_USER | yes |
| CRM, own deals and write | `crm.write` | SUPER_ADMIN · ADMIN · CRM_USER | yes |
| CRM, see deal values | `crm.dealValues.view` | SUPER_ADMIN · ADMIN · CRM_USER | yes |
| CRM, archive and restore | `crm.delete` | SUPER_ADMIN · ADMIN · CRM_USER | yes |
| CRM, CSV export | `crm.export` | SUPER_ADMIN · ADMIN | yes |
| CRM, default quote terms | `crm.quoteDefaults.manage` | SUPER_ADMIN · ADMIN | no |
| CRM, change the product catalogue (add, edit, archive, restore, link to QuickBooks) | `crm.products.manage` | SUPER_ADMIN · ADMIN | yes |
| CRM, open Reports (and the report tool) | `crm.reports.view` | SUPER_ADMIN · ADMIN | yes |
| CRM, permanent purge | `crm.purge` | SUPER_ADMIN | no |
| Staff (appears in Settings, Users; may hold a signature) | `TEAM_ROLES` | SUPER_ADMIN · ADMIN · ORGANIZER · MEMBER · ONSITE · CRM_USER · WEBINARS · HR_USER · BASE | n/a |
| Grantable by an invite or a role change | `ASSIGNABLE_USER_ROLES` | ADMIN · ORGANIZER · MEMBER · ONSITE · CRM_USER · HR_USER · BASE · REVIEWER | n/a |

Two boundaries also read the person, not only the role, and are described in §7:
HR (`hr.read` / `hr.write`: SUPER_ADMIN, HR_USER, or any staff account with the
per-person HR access tick; API keys refused) and Budgets and Procurement
(`procurement-visibility.ts`: role sets plus person grants plus custom roles).

The consequences worth remembering: MEMBER sees money but not barcodes, ONSITE
sees both, CRM_USER reads the contact store but never an event, and an API key
is treated as an administrator everywhere except the per-person surfaces.

---

## 5. Actions kept to SUPER_ADMIN, ADMIN and ORGANIZER

Each of these runs the write guard with **no** allow-list, so the desk and
webinar roles are refused even on their own events:

- Refund, credit note, cancel with refund (also behind the money boundary).
- Delete a registration (a desk role may add and edit, never delete).
- Delete or clone an event.
- Certificates: templates, issue runs, resend, revoke.
- Speaker reimbursements and travel grants.
- Reset a submitted survey.
- Reviewer pool and per-abstract reviewer assignment.
- Bulk email and email templates on conference events (WEBINARS holds these on webinar events only).
- Promo codes (a webinar-hidden module anyway).

---

## 6. Organisation administration and operator surfaces

- **Settings tabs.** General and Team open for the org roles that reach Settings; org-setting writes are ADMIN and above. The Onsite staff card on Team, and Billing: ORGANIZER and above. Integrations and API keys: ADMIN and above (an INTERNAL-tier key: SUPER_ADMIN). Roles: SUPER_ADMIN, while the procurement module is on. System: SUPER_ADMIN.
- **Presentation types** (the organisation's list of abstract presentation types, edited on an event's Content page, Abstracts tab; Nov 24, 2026): whoever holds `abstracts.types.manage`, which is SUPER_ADMIN, ADMIN and ORGANIZER (owner decision D5: the holders of "Abstract themes"), or a custom role given it. Ticking which types one event offers is part of editing the event (`events.settings`).
- **Form fields** (the Settings tab that edits the answers the organisation's forms offer; today the Specialty list): whoever holds `formFields.manage`, which is SUPER_ADMIN, ADMIN and ORGANIZER (owner, Nov 13, 2026), or a custom role given it. The forms themselves read the answers with no key. Since Dec 3, 2026 the tab also holds the two lists that were on General (the registration types a new event starts with, and the session roles): `org.settings` edits them, everyone else on the tab reads them, and someone holding `org.settings` alone gets the tab with those two cards only (the session roles also need `sessions.read` to be read at all, which every built-in holder of `org.settings` has).
- **Inviting and changing roles.** ADMIN and above invite any assignable role and change an existing account's role. An ORGANIZER may create ONSITE accounts only (`ONSITE_ONLY`). HR_USER is grantable only when the HR module is on. SUPER_ADMIN is never grantable from the app. Inviting an existing external account (reviewer, submitter, registrant) promotes it in place, keeping its password and registrations.
- **Activity page** (the org audit trail) and **sign-in activity**: SUPER_ADMIN and ADMIN.
- **Operator surfaces** (`denyNonOperator`: SUPER_ADMIN only, and org API keys refused): Logs and the log archive, ID lookup, Backups, Help queries, Agent messages, the Docs viewer, alert silencing, the organisation list. Infra / Ops opens for ADMIN with its own org's scope and for the operator across tenants. **Shared doc links** (`/admin/docs/<path>`, one doc per URL, no listing) also open for ADMIN where the deployment sets `ADMIN_DOC_LINKS_ENABLED=true` (master only, Sep 24 2026); the Docs viewer itself stays operator-only.
- **AI Agent** (per event): whoever holds `agent.use` (SUPER_ADMIN, ADMIN, ORGANIZER, MEMBER). Since Oct 5, 2026 every tool call needs the key its REST route asks (`src/lib/agent/tool-permissions.ts`), judged on the call's event, so the agent can do exactly what the person can do on the screens. A tool with no key is refused.
- **Help assistant**: every signed-in role; its answers are role-aware.
- **Profile** (name, email signature): staff roles only; external roles edit their details on My Details or their registration.

---

## 7. Modules with their own predicates

### 7.1 CRM (`src/crm/lib/crm-roles.ts`)

See the CRM rows in §4. Two deliberate asymmetries: an ORGANIZER may edit and
archive deals but not export them; CRM_USER may export nothing and purge
nothing. Two keys only an admin holds by role (owner, Nov 12, 2026):
`crm.products.manage`, asked on top of `crm.write` for every change to the
product catalogue; archive and restore of a product need it and not
`crm.delete`, which is about deals and accounts. And `crm.reports.view`, the
Reports page and `get_crm_report`: it hides the summaries, not the deals,
which everyone in the CRM still reads on the board.
CRM Home's two totals come from `/api/crm/reports/headline`, which everyone in
the CRM may read. The sidebar hides CRM from ORGANIZER since Sep 15, 2026 by owner
decision; the API still answers.

### 7.2 HR (`src/lib/hr-visibility.ts`)

Behind `HR_MODULE_ENABLED`. Readable and writable by SUPER_ADMIN, HR_USER, and
any staff account whose per-person HR access tick is set (Settings, Users).
ADMIN alone is not enough, because the module holds colleagues' sick-leave
records. API keys are refused. HR audit rows are excluded from the org Activity
feed and shown on their own tab to the same population.

### 7.3 Budgets and Procurement (`src/lib/procurement-visibility.ts`)

Behind `PROCUREMENT_MODULE_ENABLED`. Access is a role set, plus three
per-person grants, plus custom roles; a custom role or a grant admits a person
whatever their base role.

| Capability | Who |
|---|---|
| Read budgets, requests, orders | SUPER_ADMIN · ADMIN, or anyone holding a grant or a custom role (ORGANIZER and MEMBER since Oct 7, 2026) |
| Author a budget (create, edit, submit, new version) | SUPER_ADMIN · ADMIN, or `procurement.budgets.create` / `.edit` |
| Manage the product catalogue | SUPER_ADMIN · ADMIN, or `procurement.catalogue.manage` |
| Raise a spend request | the per-person request grant, or `procurement.requests.create` (the final approver's account is refused as a requester) |
| Approve or reject | the per-person approval ceiling in AED, or unlimited; the ceiling always lives on the person, never on a role. When the super admin saves an approval chain (Settings, Approvals tab since Oct 6 2026; first shipped under Roles on Sep 28 2026), the chain names WHO decides spend requests (2 to 4 people in order, the last unlimited) and budgets and moves (one approver), whatever the amount; each must still hold approval access |
| Stand in for the last level of a chain | the person the super admin names as stand-in (spend requests) or backup (budgets), checked live at each decision; may hold the settle grant; needs Budgets access |
| Set the approval chains | SUPER_ADMIN only; the super admin is never an approver |
| Sign off a closed budget | the per-person settle grant, or `procurement.budgets.signoff`; a signer who approved some of the event's purchases may sign off, and the close-out names them |
| Decide a proposed supplier | the settle grant, SUPER_ADMIN, an unlimited approver, or `procurement.suppliers.decide` |
| See a supplier's bank details and tax number | SUPER_ADMIN · ADMIN, the settle grant, or `procurement.suppliers.financials.view` |
| Create and edit custom roles, tag them on people | SUPER_ADMIN only |

Custom roles: twenty permission keys, four starter roles seeded on first open
(PO Author, PO Approver, Requester, Finance Settle), several roles on one
person add up, and two combinations are refused at save time and again at the
route: the final approver cannot also raise requests, and signing off a closed
budget cannot sit beside approving. Since Oct 7, 2026 (owner) ORGANIZER and
MEMBER hold no CRM and no Budgets access of their own: a per-person grant or a
custom role gives it, and the sidebar follows the permissions. Design record: [PROCUREMENT_ROLES_PLAN.md](PROCUREMENT_ROLES_PLAN.md).

### 7.4 Event Blueprint (`blueprints.*`, docs/EVENT_BLUEPRINT_PLAN.md)

Behind `BLUEPRINT_MODULE_ENABLED` (Oct 8, 2026). Org-level keys; API keys hold
none of them. Owner ruling, Oct 8, 2026:

| Capability | Key | Who by role |
|---|---|---|
| See blueprints and templates | `blueprints.view` | SUPER_ADMIN · ADMIN · ORGANIZER · MEMBER |
| Start, fill in, submit; save templates | `blueprints.edit` | SUPER_ADMIN · ADMIN · ORGANIZER |
| Move a submitted blueprint through its stages | `blueprints.manage` | SUPER_ADMIN · ADMIN |
| Approve, which creates the event | `blueprints.approve` | SUPER_ADMIN · ADMIN |

Approval is refused to the blueprint's owner and to anyone who edited it since
it was submitted (separation of duties), and while the server's completeness
check finds anything missing. A custom role may grant any of the four once
custom roles are switched on.

---

## 8. What the middleware does with a URL (`src/proxy.ts`)

The API layer is the authoritative gate; the middleware confines the UI so a
typed URL lands somewhere sensible.

| Role | Allowed | Everything else |
|---|---|---|
| REGISTRANT | `/my-registration`, `/api/*` | redirected to `/my-registration` |
| CRM_USER | `/crm*`, `/api/*`; plus `/events*` while a held custom role grants event or desk keys, and each organisation page (`/agent`, `/contacts`, `/settings`, ...) only while the role grants that page's key (`ORG_PAGE_KEYS`; the session's `extraAreas`, e.g. `org:/agent`) | redirected to `/crm` |
| HR_USER | `/hr*`, `/api/*` | redirected to `/hr` |
| ONSITE | `/events` (list), an event's `/registrations*` and `/check-in*`, `/api/*` | dashboard, settings, logs, contacts redirect to `/events`; any other event page redirects to that event's registrations |
| WEBINARS | `/events*` including `/events/new`, `/api/*` | dashboard, settings, logs, contacts, crm, admin, invoices redirect to `/events` |
| REVIEWER, SUBMITTER | an event's `/abstracts*`, `/session-proposals*`, `/my-details`, `/my-reviews*`, `/api/*` | dashboard, settings, logs, profile redirect to `/events`; any other event page redirects to that event's abstracts |
| everyone else | no confinement | |

---

## 9. Known gaps and deliberate differences

- The two exports [DATA_EXPORTS.md](DATA_EXPORTS.md) §6 recorded as wider than
  intended are closed: the webinar attendance CSV needs
  `webinar.attendance.export` (Oct 2, 2026) and the analytics CSV with the
  per-attendee check-in log needs `analytics.read`, staff only (Oct 5, 2026).
- Sidebar and API disagree for ORGANIZER on CRM and Budgets, by owner decision
  (§7.1, §7.3): the entries are hidden, the routes answer.
- WEBINARS still resolves about 59 event GETs (agenda, speakers, tickets,
  analytics) on the manage surface, so a conference's agenda answers 404 for
  it; widening them one by one is the read sweep in ROADMAP.
- MEMBER and ONSITE can both record payments and see amounts although one is
  internal and the other a contractor; that is the June 17, 2026 "desk staff
  record payments" decision, and it is why the barcode and supporting-document
  boundaries exclude MEMBER on a different axis.

---

## 10. Where else roles are described

- [AGENTS.md](../AGENTS.md), "Roles and visibility": the invariants, for anyone changing a guard.
- [DATA_EXPORTS.md](DATA_EXPORTS.md): every file that leaves the system, by role.
- [IDENTITY_AND_ROLES.md](IDENTITY_AND_ROLES.md): one person, many hats; what a role change gains and loses.
- [CUSTOM_ROLES_PLAN.md](CUSTOM_ROLES_PLAN.md) §5: the same matrix in permission-catalogue terms, written for the org-wide custom-roles plan.
- [SECURITY_AND_PRIVACY_POSTURE.md](SECURITY_AND_PRIVACY_POSTURE.md) §4: the client-facing summary.
- `public/user-guide.html` chapter 15: the operator-facing summary the help assistant reads.
