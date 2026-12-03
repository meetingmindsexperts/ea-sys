# CLAUDE.md - Project Context for AI Assistants

This file provides context for AI assistants (like Claude) working on this codebase.

## Project Overview

**EA-SYS (Event Administration System)** is a full-stack event management platform built with Next.js. It enables organizations to manage conferences, meetings, and events including registrations, speakers, schedules, accommodations, and communications.

## Tech Stack

- **Framework:** Next.js 16 (App Router)
- **Language:** TypeScript
- **Database:** PostgreSQL with Prisma ORM
- **Authentication:** NextAuth.js v5 with JWT strategy
- **Styling:** TailwindCSS + Shadcn/ui components
- **State Management:** TanStack Query (React Query) for client-side caching
- **Email:** AWS SES (`@aws-sdk/client-sesv2`, ap-south-1). The ONLY active provider: `getProvider()` returns it unconditionally. Brevo, SendGrid and Postmark are commented out in [src/lib/email.ts](src/lib/email.ts), so `BREVO_API_KEY` / `SENDGRID_API_KEY` / `EMAIL_PROVIDER` are dead (the last is read once, as a log label).
- **Deployment:** AWS EC2 t3.large via Docker (events.meetingmindsgroup.com) — primary production; Vercel also connected but photo uploads are not supported there (no writable filesystem in serverless)

## Project Structure

> Regenerated **August 6, 2026** from the actual tree. This is an **orientation
> map of directories** — deliberately not a file index, because an index is what
> rots. For "which files implement domain X", read
> [docs/DOMAIN_MAP.html](docs/DOMAIN_MAP.html); for the durable invariants, read
> [AGENTS.md](AGENTS.md). When you add a top-level directory (a new `src/lib/*`
> module, a dashboard page group, a worker job), add it here.

```
ea-sys/
├── src/
│   ├── app/                       # Next.js App Router
│   │   ├── (auth)/                # login, register, accept-invitation, forgot/reset-password
│   │   ├── (dashboard)/           # everything behind auth
│   │   │   ├── dashboard/         # org-wide home
│   │   │   ├── events/            # event list + creation
│   │   │   │   └── [eventId]/     # ~28 per-event pages, grouped by workflow:
│   │   │   │                      #  Setup: settings · content · tickets · agenda ·
│   │   │   │                      #    sponsors · media · setup (hub) · readiness
│   │   │   │                      #  People: registrations · speakers · reviewers ·
│   │   │   │                      #    accommodation · imports · onsite-staff (in settings)
│   │   │   │                      #  Program: session-proposals · abstracts
│   │   │   │                      #  Money: invoices · promo-codes · reimbursements
│   │   │   │                      #  Live day: check-in (+ /kiosk, /desk) · webinar
│   │   │   │                      #  After: analytics · certificates · survey
│   │   │   │                      #  Comms: communications · email-templates
│   │   │   │                      #  Other: dinner (RSVP) · agent (AI) · my-details
│   │   │   ├── crm/               # CRM module UI (deals/companies/contacts/tasks/
│   │   │   │                      #   products/templates/reports/inbox/activity)
│   │   │   ├── procurement/       # Budget & Procurement UI (budgets · requests · orders ·
│   │   │   │                  #   suppliers · products · approvals). LIVE in production
│   │   │   ├── hr/                # HR module UI (attendance grid · leave · holidays)
│   │   │   ├── agent/             # org-level AI Agent page; the per-event one is
│   │   │   │                  #   events/[eventId]/agent
│   │   │   ├── admin/             # SUPER_ADMIN: docs viewer · help-queries · infra
│   │   │   ├── contacts/ invoices/ media/ activity/ logs/ settings/   # org-level
│   │   │   ├── my-registration/ my-reviews/ profile/                  # per-user portals
│   │   │   └── layout.tsx         # sidebar + header shell
│   │   ├── catalogue/             # PUBLIC event catalogue + [kind]/[topic] topic pages
│   │   │                          #   (specialty / country). robots.ts, sitemap.ts and
│   │   │                          #   llms.txt/ sit beside it at the app root. Guide:
│   │   │                          #   docs/PUBLIC_CATALOGUE_SEO.md
│   │   ├── e/[slug]/              # PUBLIC event pages (no auth); page.tsx is the
│   │   │                          #   server-rendered event page (Nov 4, 2026)
│   │   │   │                      #   register · group/register · abstract/register ·
│   │   │   │                      #   proposal/register · complete-registration ·
│   │   │   │                      #   confirmation · agenda · session/[id] · survey ·
│   │   │   │                      #   rsvp · reimbursement · speaker-form ·
│   │   │   │                      #   speaker-agreement · presenter-agreement ·
│   │   │   │                      #   login · my-registration · forgot/reset-password
│   │   │   └── submitAbstract/    # LEGACY — permanent redirect to abstract/register
│   │   ├── api/
│   │   │   ├── events/[eventId]/  # the big one — ~40 per-event route groups mirroring
│   │   │   │                      #   the dashboard pages above
│   │   │   ├── public/events/[slug]/  # unauthenticated: register · group-register ·
│   │   │   │                      #   checkout · abstract-start · submitter · survey ·
│   │   │   │                      #   rsvp · agenda · sessions · validate-promo …
│   │   │   ├── mcp/               # MCP Streamable HTTP + OAuth 2.1 (register/token/
│   │   │   │                      #   revoke/authorize) — see src/lib/mcp-oauth.ts
│   │   │   ├── crm/               # CRM REST surface
│   │   │   ├── procurement/       # Budget & Procurement REST surface (45 route files)
│   │   │   ├── hr/                # HR REST surface
│   │   │   ├── integrations/      # QuickBooks OAuth + reads. The redirect URI is
│   │   │   │                  #   registered in Intuit's console, so this path must not move
│   │   │   ├── agent/             # org-level agent execute
│   │   │   ├── cron/              # LEGACY shims — the worker tier is the live runner
│   │   │   ├── admin/ organization/ contacts/ invoices/ billing-accounts/
│   │   │   ├── registrant/ my-reviews/ profile/ notifications/ activity/
│   │   │   ├── media/ upload/ import/ email-logs/ help-chat/ logs/
│   │   │   ├── auth/ webhooks/    # NextAuth · Stripe (global + per-org)
│   │   │   └── health/ openapi.json/
│   │   ├── .well-known/           # OAuth protected-resource + authorization-server metadata
│   │   ├── mcp-authorize/         # OAuth consent screen (outside the dashboard shell)
│   │   ├── admin/docs/[...path]/  # shareable direct-URL doc server: operator, + ADMIN where
│   │   │                          #   ADMIN_DOC_LINKS_ENABLED=true (master only), + ANYONE for an
│   │   │                          #   HTML doc the operator switched to public (PublicDoc table,
│   │   │                          #   src/lib/public-docs.ts). The viewer at (dashboard)/admin/docs
│   │   │                          #   stays operator-only
│   │   ├── uploads/[...path]/     # streams files from public/uploads/ (standalone mode)
│   │   ├── api-docs/              # public Scalar OpenAPI reference
│   │   ├── health/ worker/health/ # liveness probes (app + worker proxy)
│   │   ├── auth/profile/          # LEGACY redirect → /profile
│   │   └── verify-email/          # internal-domain email verification
│   ├── services/                  # SHARED DOMAIN LOGIC — the anti-drift layer.
│   │                              #   Called by REST + MCP + cron; errors-as-values;
│   │                              #   never imports next/server. READ services/README.md
│   │                              #   BEFORE extracting a new one. Shipped: registration ·
│   │                              #   group-registration · speaker · abstract · session ·
│   │                              #   accommodation · payment · promo-code · billing-account
│   ├── crm/                       # CRM module — hard namespace boundary, one-way
│   │                              #   imports crm→core only (components/hooks/lib/services).
│   │                              #   integrations/ = its ports to storage, PDFs, QuickBooks,
│   │                              #   events (Nov 6, 2026). Licensed per organisation; rules
│   │                              #   in §0 of src/crm/README.md
│   ├── hr/                        # HR module (attendance + UAE leave) — same one-way
│   │                              #   boundary as crm. MASTER SILO ONLY, gated by
│   │                              #   HR_MODULE_ENABLED; schema is tenant-correct anyway.
│   │                              #   lib/ (pure: balance engine, precedence, dates) ·
│   │                              #   services/ · hooks/
│   ├── procurement/               # Budget & Procurement module. LIVE IN PRODUCTION since
│   │                              #   Sep 14, 2026, gated by PROCUREMENT_MODULE_ENABLED. Same
│   │                              #   one-way boundary as crm/ and hr/. components/ · hooks/ ·
│   │                              #   lib/ · services/ (QuickBooks moved to src/lib/quickbooks/)
│   │                              #   Surfaces: (dashboard)/procurement/ + api/procurement/
│   ├── analytics/                 # first-party visitor analytics (no third-party JS, no
│   │                              #   cookies). core/ is written for extraction and may not
│   │                              #   import EA-SYS; react/ · store/ · buffer.ts
│   ├── lib/                       # cross-cutting server + shared libs
│   │   ├── agent/                 # AI-agent + MCP tool definitions & executors
│   │   │   └── tools/             # per-domain executor files (events, registrations, …)
│   │   ├── ai/                    # provider abstraction (Anthropic, OpenAI)
│   │   ├── certificates/          # render · issue-worker · bundle · tokens
│   │   ├── zoom/ webinar/         # Zoom API clients · webinar state machines
│   │   ├── quickbooks/            # QuickBooks Online connector (OAuth, reads, CRM Estimate
│   │   │                          #   writes); shared by Budgets, the CRM and later invoices
│   │   ├── tenant/                # multi-tenancy spine (host resolver, RLS assert)
│   │   ├── contracts/             # interfaces one module reads another through (crm-revenue);
│   │   │                          #   module-wiring.ts hands over the implementation
│   │   │                          #   module-entitlements.ts = which organisation has which module
│   │   ├── pdf/                   # shared PDF layout primitives (invoice/quote/receipt)
│   │   ├── survey/ rsvp/ reimbursement/ speaker-profile/ help-chat/ infra/
│   │   ├── approvals/ permissions/ travel-grant/   # approvals primitive · custom-role
│   │   │                              #   catalogue + route guard · travel-grant rules
│   │   ├── auth.ts auth-guards.ts event-access.ts   # authN + RBAC + event scoping
│   │   ├── db.ts logger.ts utils.ts                 # Prisma · Pino · helpers
│   │   └── email.ts               # email service (AWS SES in prod; Brevo/SendGrid alt)
│   ├── components/                # React components, grouped by domain
│   │   ├── ui/                    # Shadcn/ui primitives
│   │   ├── layout/                # Header, Sidebar
│   │   └── …                      # speakers/ registrations/ certificates/ webinar/ …
│   ├── hooks/use-api.ts           # React Query hooks (the client data layer)
│   ├── mcp/                       # legacy stdio MCP transport (local dev only)
│   ├── contexts/ constants/ types/
│   └── proxy.ts                   # Next.js middleware (role redirects; renamed in 16.1)
├── worker/                        # BACKGROUND WORKER TIER — separate Node container
│   ├── index.ts                   # node-cron scheduler
│   ├── jobs/                      # 28 jobs: scheduled-emails · cert-issue · dtcm-issue · webinar-* ·
│   │                              #   invoice-reconciliation · approval-escalation ·
│   │                              #   quickbooks-health · hr-year-roll · crm-* · *-prune ·
│   │                              #   daily-digest · log-archive · mirror-archive · oauth-cleanup
│   └── lib/                       # advisory-lock (singleton) · health-server · shutdown
├── prisma/
│   ├── schema.prisma  migrations/ # generator + datasource; migrations forward-only, additive + idempotent
│   ├── models/                    # the models, one file per area: core · registrations · program ·
│   │                              #   communications · engagement · operations · crm · hr · procurement
│   ├── rls/                       # per-domain RLS policies (not applied on production yet; never by migration)
│   └── seed-*.ts                  # e2e · docs-screenshots · tenancy · local scenarios
├── __tests__/                     # vitest unit/route tests (the main suite)
├── tests/tenancy/                 # RLS isolation harness (real Postgres + pgbouncer)
├── e2e/                           # Playwright specs (+ e2e/screenshots for the manual)
├── loadtest/                      # k6 scripts (capacity rehearsal)
├── docs/                          # DOMAIN_MAP · runbooks · reviews · plans
├── infra/                         # dr/ (Singapore DR) · cloudwatch/ · fail2ban/
├── scripts/                       # deploy.sh + one-off ops/reconciliation scripts
├── deploy/  docker/               # nginx.conf (THE site config, = the box; NGINX.md) · Dockerfile.dev
└── public/                        # static assets · user-guide.html · uploads/ (volume)
```

Root files worth knowing: `Dockerfile` + `Dockerfile.worker` (the two prod images),
`docker-compose.prod.yml` (blue/green web + worker + mediamtx), `mediamtx.yml`
(RTMP→HLS live streaming), `AGENTS.md` (invariants), `CHANGELOG.md`.

## Key Files

**For "which files implement domain X", read [docs/DOMAIN_MAP.html](docs/DOMAIN_MAP.html); for
the durable rules, read [AGENTS.md](AGENTS.md).** This section is deliberately NOT a file index.
It was one until September 2026, reached 127 entries, and rotted exactly as the structure tree
above warns: it never mentioned procurement, HR, certificates or QuickBooks. What remains is the
spine you need in order to start, and the files where the obvious call is the wrong one.

### The spine

- [prisma/models/](prisma/models/) - the database, ~150 models in nine area files (split from `prisma/schema.prisma` on Sep 25, 2026; that file now holds only the generator + datasource and a map of the files). This is the reference; the Database Models section below is orientation only. Tools that read the schema text use `prisma/schema-text.ts`.
- [src/lib/auth.ts](src/lib/auth.ts) - NextAuth v5 configuration and the credentials authorize path.
- [src/lib/auth.config.ts](src/lib/auth.config.ts) - `SESSION_CONFIG` (48h), consumed by BOTH NextAuth instances (Node + Edge) so the two cannot drift. Background: [docs/SESSION_ARCHITECTURE.md](docs/SESSION_ARCHITECTURE.md).
- [src/lib/permissions/require-permission.ts](src/lib/permissions/require-permission.ts) - `requirePermission(session, key, { route, eventId })` (**`route` is required**): THE route guard since custom roles Phase 6 (Oct 6, 2026). `src/lib/auth-guards.ts` now holds only account-type lists (`TEAM_ROLES`, `ASSIGNABLE_USER_ROLES`); the old role guards and allow-lists are deleted.
- [src/lib/event-access.ts](src/lib/event-access.ts) - `buildEventAccessWhere()`: event scoping for REVIEWER, SUBMITTER and REGISTRANT only (reached through `requirePermission`'s `linkedRoles`). Staff lookups use `gate.eventWhere` / `eventWhereFor()` since custom roles Phase 6 (Oct 6, 2026); `accessUserFrom` is deleted.
- [src/lib/db.ts](src/lib/db.ts) - the Prisma client, plus `tenantTransaction`, `dbOperator` (the privileged cross-tenant lane, import-gated by `check-tenant-als.sh`) and `classifyPrismaError`.
- [src/lib/email.ts](src/lib/email.ts) - `sendEmail()` is the ONE sender; also `getEventTemplate()`, the branding wrapper and CSS inlining. AWS SES is the only live provider.
- [src/lib/logger.ts](src/lib/logger.ts) - Pino. Exports `apiLogger` / `authLogger` / `dbLogger` / `eventLogger`.
- [src/proxy.ts](src/proxy.ts) - Next.js middleware (renamed from `middleware.ts` in Next 16.1): per-role route confinement.
- [src/hooks/use-api.ts](src/hooks/use-api.ts) - the client data layer, 168 React Query hooks.

### Where the obvious call is the wrong one

- `src/lib/public-availability.ts` - THE rule for whether the public can register and at which rate (Nov 4, 2026): `tierAvailability` (a rate's seats under its type and its sales window), `eventIsFull` (the event-wide cap), `mainRegisterTarget` / `mainLinkTiers` (where the main Register link lands: ticked rates only, never a sponsor-code rate). The public event API, the register page and the event page at `/e/{slug}` all call it. **Never re-derive availability on a new public surface**: the event page's first version did and said "Register" while the form said full
- `src/lib/registrant-access.ts` - `ownRegistrationWhere(scope)`: THE rule for which registrations a signed-in person may see or act on (Nov 5, 2026). Linked by `userId`, plus UNLINKED ones carrying their address only once `User.emailConfirmedAt` is set (by the confirmation link opened while signed in to that account, or by a link sent to the address and completed with a new password: accepting an invitation, and since Dec 3, 2026 a password reset; a staff email change clears it). Both password doors go through `src/lib/proven-address.ts` (`confirmProvenAddress` wipes an unconfirmed sign-up's typed details BEFORE it confirms; never set the flag ahead of that wipe, and never let a reset set `emailVerified` or attach an organisation) and call `markSessionsRevoked` (`src/lib/session-revocation.ts`), so a session from before the link was completed is signed out on its next request; `loadRegistrantScope` gives such a session nothing. **A new door that bumps `tokenVersion` and confirms an address must do both**, and **an email whose link sets a password is sent with `storeBody: false`** (a stored body is shown to everyone who may read the organisation's email log; the reset and the team invitation are pinned in `session-revocation.test.ts`). The same proof gates claiming an unclaimed Speaker record (`upsertEventSpeaker`'s `accountConfirmed`) and attaching a new registration to an existing account. **Never write `attendee: { email }` into a registrant query, and never trust `emailVerified` for this**: submitter sign-up and admin-created accounts set it without proof
- `src/lib/webinar/viewer-entitlement.ts` - THE rule for who may watch a webinar and use its attendee features (security review, Nov 5, 2026): `viewerAccessWhere` (CONFIRMED or CHECKED_IN, and paid or nothing owed on its type and rate; free rows are often UNPAID on prod) and `isViewerRoomOpen` (the anchor session LIVE). zoom-join, stream-status, presence, Q&A, polls, handouts, the recording and the end survey all call it. **Never write `status: { not: "CANCELLED" }` into a webinar attendee route**: that is how pending-approval registrants could watch. WHOSE registration, since Nov 24, 2026 (owner): one in the viewer's account, or, on a WEBINAR registration that owes nothing and is on a type open to anyone (never one that needs approval), one on the account's own address that no account holds (an older account that registered without signing in; they were told "Register to join"). That allowance (`unheldOnOwnAddressWhere`) opens the room and its replay and nothing else: it never attaches the registration, and My events, details, payment and certificates still go by `registrant-access.ts`. **Never call `viewerRegistrationWhere` from a route** (it is the account-only half; a test keeps the name inside the file), and never widen the allowance to a priced registration, an approval type or a conference. A viewer the organisers REMOVED (Nov 25, 2026: `Registration.webinarRemovedAt`, set only by `PUT /api/events/{id}/webinar/viewers/{registrationId}` from the console's Live now card) is outside `viewerStandingWhere`, so every door refuses them; `viewerRefusal` answers `REMOVED_FROM_WEBINAR` first and the presence heartbeat answers it too, so their page stops the player within about 30 s. The video stream is not checked per viewer: the page is what stops
- `src/lib/webinar/session-stream.ts` - THE answer to "what is this session's video stream, and whose is it" (Nov 12, 2026): our own Zoom webinar's (live streaming on and a key) or a partner's `ExternalStream` row, which wins while it exists. stream-status, zoom-join, the publish check (`mediamtx-auth`), the room route, the console, the stream watchdog and the overrun rule all ask it. **Never read `streamKey` from a table in a new place** (a test lists every file that names it; a new one fails until it is added): a reader that knows only `ZoomMeeting` shows a partner's webinar as "no stream". Only a Zoom stream can be started, stopped or restarted by us. A webinar's source is `settings.webinar.source` (`video-source.ts`), chosen at creation: "external" means no Zoom webinar is ever made for it, and **every door that creates a Zoom meeting on an existing session asks `zoomMeetingRefusal` first and writes through `createZoomMeetingRow`**, never `db.zoomMeeting.create`. A partner's key is accepted by the rule in `external-stream.ts` (current password version, switched on, inside its period); it is issued, replaced and switched only by `src/services/external-stream-service.ts`, whose `revealExternalStreamCredentials` is the ONE function that returns the key (audited; call it only for a `zoomHost.view` holder). A running partner stream is ended through MediaMTX's control API (`mediamtx-control.ts`), which is protected by our own webhook: **never add `action: api` to `authHTTPExclude` in `mediamtx.yml`**. Plan: docs/EXTERNAL_STREAM_AND_PRERECORDED_PLAN.md
- `src/lib/webinar/replay.ts` - THE rule for which replay an attendee is offered (Nov 10, 2026): the organiser's uploaded replay (`settings.webinar.replayUrl`, a Vimeo link, played in our page), else Zoom's recording, and on a webinar only while "Show the recording to attendees" is on. The session page's detail and recording routes, the webinar emails and the portal's replay page (`src/lib/registrant-replays.ts`, `/my-account/replay/{eventId}`) all ask it. **Never link or embed `replayUrl` directly, and never re-derive "is there a replay"**: the link is parsed again on every read, counts only once the webinar is over, and is never sent in an email
- `src/components/public/event-notice.tsx` - `PublicEventNotice`: THE full-page message on a public event page (Nov 17, 2026): not found, closed, not live yet, a link that no longer works. It keeps the event's banner, name, dates and footer around the message; the branding comes from the `[slug]` layout (`event-branding-context.tsx`, only for a Published, Live or Completed event), not from the page's own request. **Never write a `min-h-screen` card for a message on a page under `/e/[slug]`** (a test counts them per file), and pass `missingEvent` only on a real 404, never on a failed load
- `src/lib/public-brand.ts` - THE attendee-facing brand (Nov 10, 2026): HCPs see Meeting Minds Experts, staff see MM Group. `readPublicBrand(settings, org)` over `Organization.settings.publicBrand`, set in Settings; `public-brand-server.ts` loads it by host. **Never hard-code a brand name or logo on an HCP-facing page**: read it here. One sign-in door for everyone; plan in docs/HCP_PORTAL_AND_BRAND_PLAN.md
- `src/lib/abstract-reviewer-access.ts` - THE rule for who may review an abstract (Nov 9, 2026): ASSIGNED to it (since Nov 10, 2026 the event's reviewer pool alone grants nothing: it is the list an organiser assigns from and emails), never the account's role (most reviewers are speakers, so SUBMITTER), and never your own abstract. The portal feed, the review page's read and `submitAbstractReview` all call it. **Never write `role === "REVIEWER"` into a review path**: production emailed a SUBMITTER a review it then refused
- `src/lib/person-fields.ts` - THE rule for whether a form asks and demands Title, Role and Specialty (Nov 13, 2026): the organisation's switches (`Organization.settings.personFields`, Settings, Form fields; Title is on or off only) with each event's own choice laid over them (`Event.settings.personFieldChoices`; the organisation is the ceiling). Checked by `person-field-check.ts`, which the forms and the routes share; read on the server by `person-field-rules.ts`. A door that belongs to an event calls `checkEventPersonFields(event, values)` or `loadEventPersonFieldRules(event)`; only account sign-up and My account call the organisation-only reader. **Never demand these fields in a schema or a form's own check** (take them leniently: `optionalTitle`, `optionalRoleAnswer`, `optionalSpecialty`), and a route that takes them must be classed in `person-field-doors.test.ts`. A submitter's browser judges "profile complete" by the `fieldRules` that `GET abstracts/my-profile` sends, never a default. **Role is text since Nov 16, 2026** (step 1b): the field `role` is the physical column `"roleKey"` on Attendee, Speaker, Contact and AccountProfile, and `roleLegacy` is the old enum column, kept in step by the trigger `person_role_key_sync` for an older image only. **Never read or write `roleLegacy`** (the client omits it; a `db push` database has no trigger), and raw SQL names `"roleKey"`. Doors take Role as text (`roleAnswer` / `optionalRoleAnswer`) and store it only through the answer check (`roleAnswerProblem`, via `checkEventPersonFields`, `roleAnswerRefusal` or the registration, speaker and group services); a written Role (CSV, agent) is read with `answerKeyFor`. **Never put a fixed list of roles back into a schema, a tool or a form.** Plan: docs/ORG_FIELDS_PLAN.md
- `src/lib/event-slug.ts` - THE rule for an event's web address (Nov 16, 2026): letters, digits and hyphens only, Greek letters written out (β becomes beta), accents removed; `normalizeEventSlug` for a typed slug (case kept), `eventSlugFromName` for one made from a name (lower case), `isValidEventSlug` for a stored one. The Settings save cleans a CHANGED slug and never rewrites an unchanged one (a live link); create, clone and the EventsAir import check uniqueness whatever the case. **Never write `Event.slug` from text that has not been through it**: a pasted name with spaces and a β broke every link to a webinar and Zoom's stream setup on prod
- `src/lib/registration-closure.ts` - THE rule for whether an event's PUBLIC registration is closed (Nov 26, 2026): `registrationClosedReason(event, anchorSession, now)`, the "Registration Open" switch, then the organiser's "Close registration on" date (`settings.registrationClosesAt`), then, on a webinar, the room's own end rule (`webinarRoomEnded`; a webinar without a session goes by its end). The server half that loads the webinar's session is `registration-closure-server.ts`. The register and group register routes, the public event API, the event page, the catalogue, the desk QR and the abstract sign-up's rates all ask it; staff adding a registration are exempt. **Never read `settings.registrationOpen` anywhere else** (`registration-closure-readers.test.ts` refuses it): until that day seven files each read it on their own, and a webinar's form stayed open after its room closed. The event Overview's reminder to set a close date (or that an ended event is still open) is `registrationCloseReminder` in the same file
- `src/lib/abstract-intake.ts` - THE rule for whether an event still takes abstracts from AUTHORS (Nov 20, 2026): `abstractIntakeClosed(event)`, the switch (`allowAbstractSubmissions`, never a webinar) and then the deadline. The public sign-up, its sign-in half (`abstract-start`), an author's create (`POST abstracts`), sending in a draft (`PUT abstracts/[id]`) and the author's own screens all ask it; staff are exempt (an entry on someone's behalf after the deadline is deliberate). **Never check `abstractDeadline` or `allowAbstractSubmissions` in a new place**: until that day only the sign-up asked, and authors with an account went on submitting after the deadline. The author's browser decides from the same two settings, so they are on the restricted settings whitelist (`RESTRICTED_SETTINGS_KEYS` in `event-visibility.ts`): **a setting an author's screen decides from must be on that whitelist**, or the screen reads every event as closed
- `src/lib/abstract-author-change.ts` - THE rule for whether an abstract can be given to another author (Dec 1, 2026): `authorChangeRefusal`, yes while Submitted, Under review, Revision requested or Not accepted; never a draft (its author's private work), an accepted one (the presenter agreement, a Complimentary registration and a place on the programme belong to the person and do not move), a withdrawn one, or one with a session on the programme. "Change author" on the abstract's page (`ChangeAuthorButton`, key `abstracts.update`) and `changeAbstractAuthor` in `abstract-service.ts` both ask it; the service also refuses a new author who is assigned to review the abstract or has reviewed it, moves the one link with a write guarded on the author and status it read, writes a `CHANGE_AUTHOR` audit row and emails nobody. The reviews, reviewers, number, co-authors and status stay with the abstract; who sees it afterwards is `isOwnAbstract`, unchanged. The per-author limit is not asked (an organiser acting for an author is exempt, as when adding an abstract on someone's behalf). **Never write `Abstract.speakerId` on an existing abstract anywhere else**
- `src/lib/abstract-author-view.ts` - THE rule for what an abstract's AUTHOR is shown of its review (Dec 1, 2026): the status the organisers set, never a score (the mean or one review's, on a page or in an email), never how many reviews or reviewers it has, and the reviewers' written notes only while a revision is requested (`authorSeesReviewNotes`, `reviewNotesForAuthor`). The author's list (`GET abstracts` drops `meanOverallScore`, `reviewCount`, `assignedReviewerCount` and `_count` for a SUBMITTER, and on their own row for anyone who does not hold `abstracts.decide` on the event), the reviews read (`GET abstracts/[id]/submissions` answers the author `{ authorView: true, submissions: [{ reviewNotes }], aggregates: null }`) and the status email's values (`buildAbstractDecisionVars`: `{{reviewScore}}` is always empty, `{{reviewNotes}}` only on a revision request) all ask it. **Never send an author a score or a review count from a new place, and never decide "may the author read the notes" anywhere else**: until that day 112 MEHF2027 authors could read the mean score and every reviewer's notes before any decision
- `src/lib/abstract-score.ts` - THE scale a reviewer scores each criterion on (Nov 19, 2026): 0 to 5, 10 or 100, the organiser's choice per event (`Event.settings.reviewScoreScale`, read with `readReviewScoreScale`; Settings, Abstracts, Review Criteria). Only criterion scores are on it: `computeWeightedOverallScore(scores, scale)` always projects onto 0 to 100, so `overallScore` and every average mean the same on any scale. It is FIXED once the first review is submitted (owner): stored criterion scores are raw numbers and nothing converts them. A review says which scale its scores are on (`scoreScale`; absent means 10) and `submitAbstractReview` refuses one that is not the event's (`SCALE_MISMATCH`): a form open while the scale changed, or an assistant with an older tool description, is never silently misread. The one writer is `PUT review-criteria/scale` (409 `SCALE_LOCKED`); the event edit drops the key (`ROUTE_OWNED_SETTINGS_KEYS`). **Never write a criterion range (`max(10)`, "0-10") anywhere else**: a schema that does not know the event bounds by `MAX_REVIEW_SCORE_SCALE` and the service checks the event's own
- `src/lib/author-rates.ts` - THE rule for what the abstract sign-up offers an author (Nov 20, 2026): `authorRateOptions` gives each registration type with its rate, the presenter rate where the event has any, otherwise the ordinary rate on sale: the first open rate among the names ticked for the main Register link (never a sponsor's, never an unticked rate such as a free "Complimentary", never a type's own price, nothing while registration is switched off). The form renders it and both doors resolve it again on the server (`resolvePresenterRateSelection` in `presenter-signup.ts`). **An abstract sign-up never makes a Faculty registration**: with nothing on offer, or for someone already registered on the event, `ensureSubmitterRegistration` links only. **Never call `ensureSpeakerCompanionRegistration` without `linkOnly` from an abstract door**, and Pay Now stays off there unless the event's own switch is on (`settings.presenterRegistration.payNowEnabled`, off by default; MM Group's house rule is always pay later, and the switch is kept for other organisations: owner, Nov 20, 2026, do not remove it). Plan: docs/ABSTRACT_AUTHOR_REGISTRATION_PLAN.md
- `src/lib/author-payment-hold.ts` - THE rule for whether an abstract author may pay online yet (Nov 23, 2026): `authorPaymentOnHold(registration, eventSettings)`, true for the registration the abstract sign-up made (`PUBLIC_SUBMITTER`) while the event's switch is off (Settings, Abstracts, "Let abstract submitters pay online"; `settings.presenterRegistration.payNowEnabled`, off by default, event-wide on purpose). The checkout (which refuses, `AUTHOR_PAYMENT_ON_HOLD`), the pay page, My events, the event's registration page, every resend of the confirmation and the payment reminder, single and bulk, all ask it; a page is told the answer by its API (`paymentOnHold`) and never reads the event's settings. **Never offer Pay Now, build a pay link, send the registration confirmation or open a checkout in a new file without it**: a test lists every file that names one of those calls (`author-payment-hold.test.ts`; it goes by names, so the checkout's refusal is the backstop), and until that day only the sign-up's own emails obeyed the switch while five other doors took the money. A clone never copies the switch
- `src/lib/speaker-kinds.ts` - THE rule for whether a speaker is invited faculty or an abstract author (Nov 20, 2026): `speakerKindOf`, asked by the Speakers page's tabs, the Registrations page's Speaker filter (`author-facts-server.ts`) and the certificate recipients' groups. Someone who has submitted is "invited" only when the ORGANISERS put them on the Faculty type: a speaker they added themselves (no sign-up door on the record) whose registration is on Faculty, or a registration made Faculty by hand (`createdSource` `FACULTY_ADMIN`: Add registration as Faculty, and Make Faculty). **Never read "invited" from the Faculty type alone, from `submitterSource` alone, or from a place on the programme**: the old abstract sign-up gave every author a Faculty registration, a record staff made to enter an author's abstract has no door either, and an accepted author is scheduled like any speaker. The abstract door never stamps `submitterSource` over a record the organisers made (`submitterSourceStamp` in `speaker-companion.ts`): **never make it stamp one again**, or every invited speaker who submits reads as a sign-up. The one way onto Faculty for a registration that exists is `makeRegistrationFaculty` in `src/services/make-faculty-service.ts` (only for a speaker's registration; a fee is waived only when the caller sends back the amount it was shown and may see amounts; a payment held, counted by `heldPaymentSum` and read again behind the row lock, refuses it until refunded); it is the only caller that may pass `toFaculty` to `updateRegistration` (a test lists the files that name it). Plan: docs/ABSTRACT_AUTHOR_REGISTRATION_PLAN.md
- `src/lib/abstract-presentation-types.ts` - THE rule for an abstract's presentation types (Nov 24, 2026): the ORGANISATION's list (`Organization.settings.presentationTypes`; the five built-ins keep their keys and their behaviour by key: `ORAL_POSTER` the either-way choice, `POSTER` the poster certificate), what an event offers (`offeredPresentationTypes` over `Event.settings.abstractPresentationTypes`), a type's name (`presentationTypeLabel`) and a form's choices. The server loads the list with `abstract-presentation-types-server.ts` (`loadPresentationTypesStrict` for a door that decides what may be stored); a page gets it from `GET /api/events/{id}/presentation-types` (`usePresentationTypes`). **Never write a type's name as a string or a list of the type keys anywhere else** (`presentation-type-names.test.ts` refuses it): the names had drifted across four files. **The columns are text since Nov 24, 2026** (step 2): `presentationType`, `requestedPresentationType` and `recommendedFormat` are the physical columns `"presentationTypeKey"`, `"requestedPresentationTypeKey"` and `"recommendedFormatKey"`; the old enum columns are the `...Legacy` fields, kept in step by triggers for an older image only. **Never read or write a `...Legacy` field** (the client omits them; a `db push` database has no trigger), and raw SQL names the `Key` columns. A door's schema takes `presentationTypeKeySchema` (a key's shape) and asks the rule whether the event offers it. **The list is edited in one place** (step 3): the event Content page's Presentation Types card, through `PUT /api/organization/presentation-types` and `src/services/presentation-type-service.ts` (key `abstracts.types.manage`); never write `settings.presentationTypes` anywhere else. The assistant reads a recommendation by name or key (`resolveWrittenRecommendation` in `recommended-formats.ts`, step 5) and reports every type with its name beside the key. Plan (all five steps built): docs/ABSTRACT_PRESENTATION_TYPES_PLAN.md
- `src/lib/abstract-requested-type.ts` - THE way to write an abstract's presentation type (Nov 19, 2026): `requestedPresentationType` is what the AUTHOR asked for (at submission, an import, the author's own edits: `authorTypeWrite`) and `presentationType` is the organiser's decision (`organiserTypeWrite`, which never names the request); an edit picks between them with `editTypeWrite` (a change to a DRAFT is the author's, whoever types; after submission it is the organiser's; an unchanged type writes nothing, since the edit page sends it on every save). The organiser's write never guesses a missing request. **Never write `presentationType` on an Abstract directly**: that is how the author's choice was overwritten. Readers keep reading `presentationType`
- `src/lib/like-escape.ts` - `equalsIgnoringCase(value)`: THE way to ask "is exactly this address, whatever its case" (Nov 10, 2026). Prisma compiles `{ equals, mode: "insensitive" }` to ILIKE, where `_` matches any character, so an account on `john_smith@` matched `john.smith@` and the ownership rule linked the other person's registrations to it. **Never write `{ equals: email, mode: "insensitive" }` where an address decides whose a record is**; about 30 older uses that do not decide ownership remain (ROADMAP). Proven on Postgres in `tests/integration-db/email-equals-wildcard.db.test.ts`
- `src/lib/certificates/assignments.ts` - THE rule for who receives a certificate (Nov 11, 2026): the people ASSIGNED it, one `CertificateAssignment` row per person per template, an ATTENDANCE template to a registration and an APPRECIATION one to a speaker. The Issue tab, the bulk certificate email, the person's own card, the survey auto-issue sweep and the agent all ask it; writes go through `src/services/certificate-assignment-service.ts`, which refuses with `CONFIRM_SEND_NOW` when an assignment or a template's switch would email certificates at once, until the caller sends back the count it was shown, and with `SEND_NOW_NOT_PERMITTED` unless the caller also holds `certificates.issue`. That count and what the sweep sends are one function, `planSurveyReleases` in `survey-release.ts`: **never count a send-now any other way**, the first version counted one template while the sweep sent every one the person was owed. It replaced a free-text tag (`CertificateTemplate.autoIssueTag`, now unread). **Never match a tag to decide who gets a certificate, and never write `autoIssueOnSurvey` on an existing template except through `setTemplateAutoIssue`**: the sweep, assigning and the switch share one per-event lock (`lockCertificateAssignments`), taken first, or an assignment and a survey answer landing together miss each other for good. The report is `recipients-report.ts`; details in docs/CERTIFICATES.md
- `src/services/speaker-presentation-service.ts` - THE rule for a speaker's presentation files (Nov 19, 2026): slides or a video, up to three per talk (an upload adds a file or replaces one named file), from the staff's speaker page and from the speaker's own form link (which stays open after that form is submitted). The bytes never pass through the app on S3: the browser uploads by a signed form (`signDirectUpload` in `storage.ts`, a POST policy that pins the key, the type and the size) and the row is READY only once `completePresentationUpload` has checked the object that landed; the version checked is recorded and every read names it. **Never read these files with `readStoredFile`** (it buffers the whole object, and they run to hundreds of MB): download through `presentationDownload`, which answers a short-lived signed link. **Never accept the file through an app route on S3**: the `file` routes exist for the local provider only. Types, caps and signatures are in `src/lib/speaker-presentations.ts`. What a speaker's form link asks for (photo, bio, passport, cover letter, presentation) is the organiser's choice: `askedProfileItems` in `src/lib/speaker-profile/constants.ts` (the event's `settings.speakerProfile.items`, or the speaker's own `Speaker.profileFormItems`), and every public door of the form asks `askedItemsForForm` before it shows or takes an item. **Never demand a form item a route does not first check is asked.** Off on S3 until `SPEAKER_PRESENTATIONS_ENABLED=true` (`presentationsAvailable()`): the bucket needs the owner's AWS steps first. Plan: docs/SPEAKER_PRESENTATIONS_PLAN.md
- `src/services/payee-profile-service.ts` - THE rule for the payment details a speaker gave on a reimbursement claim, kept for their next one (Dec 1, 2026): `PayeeProfile`, one row per person per organisation, keyed by ADDRESS (most speakers never sign in). The claim form's link is shown a MASKED summary only (`src/lib/reimbursement/saved-details.ts`) and says "use these"; the server copies the values, and a copy of the passport file, into the claim. The form's GET and POST both ask `loadSavedDetailsForClaim`, which offers nothing to a differently named speaker on the same address. A part a claim took from the file is never sent back to the link either (`identityFromFile` / `bankFromFile` on the claim; a submitted claim's GET sends no passport or bank details at all). A submitted claim writes the profile and never fails because of it. In My account the door is `scope.confirmed` (`registrant-access.ts`), never the address alone. **Never import `db.payeeProfile` anywhere else, never send a full account or passport number to the token page, and never put these details on Contact** (contacts feed Mailchimp and many roles see them). Reference: docs/SPEAKER_REIMBURSEMENT.md §9
- `src/lib/reimbursement/secret-fields.ts` - THE way to read or write `passportNumber` and `bankDetails` on a reimbursement claim or a payee profile (Dec 1, 2026): encrypted where stored (`enc:v1:...`), with the key `PII_ENCRYPTION_KEY`, so a database dump, a SQL session or a local copy of production shows nothing. Both forms are always read; new values are encrypted while `PII_ENCRYPTION_WRITE=true`. A SCREEN or a file takes `claimForDisplay` (the marker `[cannot be read]`, never a blank); LOGIC takes `textOrNull` / `jsonOrNull` (unreadable means not there, so it is never offered or copied). **Never read these two columns straight from a row in a new place, and never key this off `NEXTAUTH_SECRET`.** An image older than this code cannot read an encrypted value: `scripts/encrypt-reimbursement-details.ts --undo --write` before rolling back past it. Runbook: docs/SPEAKER_REIMBURSEMENT.md §10
- `src/lib/registrant-certificates.ts` - `findReleasedCertificates()`: which certificates a person may see and download on My events. A certificate's own run pointers do NOT say whether it was sent (a reusing run leaves them alone), so "released" is read from the run items that were emailed; the list and the download route share it

- `src/lib/email-token-map.ts` - THE table of the tokens a saved template or a typed email may use (Nov 27, 2026): each token once, with the audiences a send sets it for (`tokensSetFor`), the editor's group and words. Read by the template editor (accepted tokens, the Variables panel), the send dialog's preview, and the check made when a send is sent or scheduled (`emailTokenRefusal` in `precheckBulkEmailViability`, code `TOKENS_NOT_SET`: "`{{honorarium}}` is filled only when sending to speakers"). The VALUES come from `src/lib/email-token-values.ts` (`everyAudienceTokenValues`, `speakerTokenValues`, and `applyTypedSubjectAndNote`, which renders a typed subject and message last with what a template gets), spread by the bulk pipeline and both per-person sends. **Never add a token list anywhere else, and never assign a mapped token by hand in a sender** unless it is that sender's own (`email-token-writers.test.ts` lists them): add the token to the map and its value to a builder, and the drift tests (`email-sender-drift-*.test.ts`) send it to every audience, from Communications and from a person's record, until both agree. A built-in template's own tokens stay in its registry entry (`variables`). Until that day three hand-written lists described the same tokens, and a copy of the payment reminder was refused on `{{amount}}` for a whole audience. Plan: docs/EMAIL_TOKEN_MAP_PLAN.md
- `src/lib/email-preview-data.ts` - `buildRealPreviewOverrides(eventId)` — async real-data layer for email previews/test-sends (first session + Zoom passcode/recording state, abstract titles/count, a representative speaker's real presentationDetails, real login/review links). Run by BOTH preview routes in parallel with their event lookup; failure-isolated (samples still render). The module header documents which tokens deliberately STAY representative samples (per-recipient minted links, payment artifacts, un-issued serials, entryBarcode)
- `src/lib/submission-share.ts` and `src/lib/registration-share.ts` - The field catalogues for the shared views (Sep 29, 2026). **A field that is not in the catalogue can never be shared**, so a new shareable field is added there, never in a route; the public route projects every row through it and selects contact columns only when switched on. Sponsor attribution on registration views uses the same three-way rule as the Registrations page filter (`sponsorAttributionWhere`), which is pinned by `sponsor-attribution.test.ts`; keep the two in step.
- `src/lib/email-change.ts` - Shared helpers for the dedicated Change Email flow: `normalizeEmail()` (trim+lowercase+Zod-validate) + `repointOrgContactEmail(tx, …)` (returns `"updated" | "merged" | "none"`; when a Contact at the target email already exists in the org, deletes the old row as a silent merge). Consumed by all three PATCH `/email` routes. **Rule: `email` is immutable on Speaker/Registration/Contact via general PUT** — callers must use the dedicated PATCH routes. The PUT handlers return 400 `EMAIL_IMMUTABLE` with a pointer rather than silently stripping the field.
- `src/lib/speaker-agreement.ts` - `buildSpeakerEmailContext()` (single source of truth for speaker email vars: title, prefixed name, presentation HTML/text blocks, **moderator run-sheet blocks** (`{{moderatorDetails}}` — sessions the speaker moderates with per-topic speakers/durations/computed times), sessions, topics, dates, tracks, roles) + `generateSpeakerAgreementDocx()` (mail-merges an uploaded .docx via `docxtemplater` v3 with `{token}` delimiters; returns null when no template configured; path-traversal guarded). Used by both the single-send speaker email route and the bulk-email pipeline
- `src/app/api/profile/route.ts` - Per-user GET/PATCH for `User.emailSignature` (HTML, max 10000 chars). **STAFF-ONLY since Aug 7, 2026** (`isTeamRole` gate on both verbs, refusals logged): the signature is appended to ORGANISER emails, so an org-null role (reviewer / submitter / registrant) could only ever store data that never renders. They edit their details on My Details or on their registration instead. Supersedes the original "every authenticated user regardless of role" rule
- `src/services/` - **Services layer (new — April 22, 2026).** Shared domain logic called by REST routes, MCP agent tools, cron workers, and (soon) external APIs. Errors-as-values result shape, already-typed inputs (no `string`→`Date` inside services), caller identity via `source: "rest" | "mcp" | "api"` written into `AuditLog.changes.source`. Service never imports from `next/server` — if it knew about HTTP, non-HTTP callers couldn't use it. See `src/services/README.md` for the full convention. **When extracting a new service, read the README first.** Services shipped: `accommodation-service`, `abstract-service`, `speaker-service`, `registration-service`, `promo-code-service`, `billing-account-service`, `payment-service` (refund + credit-note + cancel), `event-service` (`createEvent`, the one creation path for the dashboard, the agent and the Blueprint; seeds the ORGANISATION's starting registration types from `Organization.settings.defaultRegistrationTypes`, never a hard-coded list).
- `src/services/speaker-service.ts` - `createSpeaker()` — single-create path. Called by REST POST `/api/events/[id]/speakers` + MCP `create_speaker`. 3 error codes (EVENT_NOT_FOUND, SPEAKER_ALREADY_EXISTS, UNKNOWN). Normalizes empty-string optional fields to null as a last line of defense for direct-to-service callers. Bulk paths (`MCP create_speakers_bulk`, `/import-registrations`) intentionally NOT in this service — different mechanics.
- `src/services/payment-service.ts` - the money-movement service (July 8, 2026). `refundRegistration()` (full/partial, credit-note-gated, `refundedAmount` optimistic lock, Stripe partial or offline-record; 8 codes incl. CREDIT_NOTE_REQUIRED / LOST_LOCK / STRIPE_FAILED), `issueCreditNoteForRegistration()` (paid gate + amount cap via `createCreditNote`; 5 codes), and `cancelRegistration()` (refund-BEFORE-cancel: for a PAID reg with `refund:true`, auto-issue a full credit note + refund the remaining, then cancel — release seat via `planSeatTransition`/`releaseSeat` + release promo usage; refund failure ABORTS the cancel; 4 codes). Called by the refund / credit-notes / cancel routes (all delegate; auth + rate-limit + event-access + HTTP mapping stay in the route). Owns audit + admin notification + `refreshEventStats`. `src/services/registration-service.ts` - `createRegistration()` — single-create path. Called by REST POST `/api/events/[id]/registrations` + MCP `create_registration`. 9 error codes (EVENT_NOT_FOUND, TICKET_TYPE_NOT_FOUND, SALES_NOT_STARTED, SALES_ENDED, SOLD_OUT, PRICING_TIER_NOT_FOUND, ALREADY_REGISTERED with `meta.existingRegistrationId`, INVALID_PAYMENT_STATUS, UNKNOWN). Owns: atomic tx with duplicate-check-inside-tx + the seat claim, which is `claimSeats` in `src/lib/registration-seat-db.ts` (one guarded raw SQL `UPDATE ... WHERE "soldCount" + N <= "quantity"` per counter, the type first and then the rate when there is one; not a Prisma `updateMany`, which cannot compare two columns) followed by the event-wide cap (`claimEventSeats`), a refusal thrown as the typed `RegistrationServiceSentinel` (`SOLD_OUT` / `EVENT_FULL`) so the transaction rolls back; paymentStatus defaulting (UNASSIGNED for paid / COMPLIMENTARY for free); the Phase 0 confirmation-email gate (`price > 0 && finalPaymentStatus ∈ OUTSTANDING_PAYMENT_STATUSES`) so MCP cannot skip the email silently; empty-string → null normalization on all optional attendee fields. Public register path (`/api/public/events/[slug]/register` — Stripe checkout + REGISTRANT account) and MCP bulk (`create_registrations_bulk`) intentionally NOT in this service.
- `src/lib/registrant-account.ts` - `ensureRegistrantAccount()` — the create-or-link REGISTRANT account block shared by the public `register` + token-gated `complete-registration` routes (was two byte-identical ~60-line copies). Existing user → link this reg + sweep sibling unlinked registrations on the same email + first-time-only terms stamp; else create a REGISTRANT (`isTrustedInternalEmail` org-attach, `needsEmailVerification` verify link, admin SIGNUP notify). **Failure-isolated by contract** (account creation must never block the registration — wrapped try/catch, logs `registrant-account:create-or-link-failed` at error) and **no-ops when no password** (guest registration). Each caller passes its own `signupMessage` wording. NOT the same concern as `registration-service` (which mints the registration row); this only handles the User account behind it.
- `src/lib/mcp-oauth.ts` - OAuth 2.1 service lib (RFC 7591 DCR + RFC 6749 authorization code + refresh_token grants + RFC 7009 revocation + mandatory PKCE S256). Core functions: `hashToken`, `verifyPkce` (timing-safe), `validateOAuthAccessToken` (hot path, fire-and-forget `lastUsedAt` update), `issueAuthCode`, `exchangeAuthCode` (transactional code→token swap), `exchangeRefreshToken` (rotates refresh, revokes old row), `revokeToken`, `registerClient`, `getClient`, `verifyClientSecret`. Tokens stored SHA-256 hashed, never in plaintext
- `src/app/api/cron/mcp-oauth-cleanup/route.ts` - Hourly cron (Bearer `$CRON_SECRET`) that deletes expired auth codes and tokens past a 7-day grace period

**MCP client caching caveat** — MCP clients (claude.ai web, Claude Desktop, n8n, etc.) cache the tool list at connection time. When this server adds or changes tools, **existing connected clients must disconnect and reconnect to see the changes**. Claude Desktop: fully quit and relaunch (Cmd+Q / Alt+F4 — window close isn't enough). claude.ai web: Settings → Integrations → disconnect the EA-SYS connector, then re-add. We bump `package.json` version (read into `serverInfo.version` by `mcp-server-builder.ts`) on every tool-changing deploy as a best-effort cache-invalidation hint, but client caching is spec-allowed behavior and can't be force-invalidated from the server side. Include this in user-facing release notes for any deploy that adds MCP tools.
- `src/lib/abstract-review.ts` - Sprint B aggregation helper — `computeSubmissionAggregates(abstractId)`, `computeWeightedOverallScore(items)`, `readRequiredReviewCount(settings)`, `consolidateReviewNotes(submissions)`; single source of truth for abstract score rollups across dashboard + MCP
- `src/lib/storage.ts` - File storage abstraction; `uploadMedia()` saves to `/uploads/media/{YYYY}/{MM}/`; `deleteMedia()` removes from storage + DB; three providers behind `STORAGE_PROVIDER`: `local` filesystem, `supabase`, and **`s3` (PRODUCTION since Sep 7, 2026: bucket `ea-sys-uploads`, ap-south-1, SSE-KMS CMK, versioned; keys are the stored path minus `/uploads/`, so the DB never changed; MAINT-002)**; 2MB limit with magic byte validation. **⚠ `deletePhoto()` must NOT be called directly by entity deletes** — photo paths are shared across rows; go through `deletePhotoIfUnreferenced()` (see next line, INC-004)
- `src/lib/photo-cleanup.ts` - `deletePhotoIfUnreferenced(url)` — the INC-004 guard (July 29, 2026): counts remaining references across Attendee + Speaker + Contact (the schema's three `photo` columns) and unlinks the file only at zero; never throws (a skipped unlink logs `photo-cleanup:still-referenced`; fail-safe — an orphan file is cheap, a destroyed shared file is data loss). Called by the speaker / registration / contact DELETE routes
- `src/lib/barcode.ts` - Code 128 rendering (`renderBarcodePng`, server-only — requires bwip-js) + QR rendering (`renderQrPng`, Aug 3 2026 — used for the DTCM compliance UUID, which is unscannable as Code 128 at badge width) + the entry-barcode serial-suffix pair (July 29, 2026): `entryBarcodeValue(qrCode, serialId)` → `{qrCode}-{serial padded 3}` encoded in every rendered barcode (badge/PNG/email) while the STORED qrCode stays bare, and `scannedEntryCodeCandidates(scanned)` → the lookup candidates so check-in accepts both forms (legacy + suffixed; DTCM values never stripped)

## Database Models

**[prisma/models/](prisma/models/) is the reference: ~150 models.** This section
cannot be a model list and does not try to be. It holds only the models whose BEHAVIOUR would
surprise you, where reading the columns is not enough to know how the thing works.

- **Event** - Events with status tracking; includes `eventType` (CONFERENCE/WEBINAR/HYBRID), `tag`, and `specialty` fields; `registrationWelcomeHtml` and `registrationTermsHtml` for public registration form content; `taxRate` (Decimal), `taxLabel`, and `bankDetails` for tax/payment configuration; `emailFromAddress` and `emailFromName` for per-event sender email; `badgeVerticalOffset` (Int) for badge print positioning; `speakerAgreementTemplate` (JSON `{ url, filename, uploadedAt, uploadedBy }`) is the pointer to an uploaded .docx mail-merge template used to generate per-speaker personalized agreement attachments. **`settings` JSON** holds feature-specific configs: `settings.webinar` (webinar auto-provision config), `settings.sponsors` (LEGACY: promoted to the `Sponsor` TABLE on Sep 2, 2026. Every application read now goes through [src/lib/sponsors.ts](src/lib/sponsors.ts); `readSponsors()` in `src/lib/webinar.ts` is the superseded JSON reader kept for the reconcile script. `readWebinarSettings()` is unaffected)
- **TicketType** - Registration type configurations (displayed as "Registration Types" in UI); `ticketTypeId` is the single source of truth — `attendee.registrationType` is auto-synced; `virtualPrice` (Decimal?, nullable) is the flat price charged when a registrant picks VIRTUAL attendance on a HYBRID event (null ⇒ virtual uses the in-person `price`; pricing tiers apply to in-person only in v1); **`requiresDocument` / `documentRequired` / `documentLabel` / `documentInstructions`** are the per-type supporting-document policy (Aug 13, 2026) that replaced the `/resident|trainee/i` name match — the two booleans stay separate so "ask but do not block" remains expressible; see [supporting-document.ts](src/lib/supporting-document.ts). **`isFaculty` (Boolean, default false)** marks the auto-provisioned hidden "Faculty" type that backs speaker companion registrations — **hidden from public registration** (filtered out of the public ticket list + the register POST) and **excluded from delegate-focused counts/stats** via `EXCLUDE_FACULTY_WHERE` in [src/lib/faculty-filter.ts](src/lib/faculty-filter.ts) (operational surfaces — badge/check-in/survey/DTCM — deliberately keep faculty). **The name "Faculty" is reserved for it (Nov 12, 2026)**: every door that creates or renames an ordinary type asks `reservedTypeNameRefusal` in the same file (a test lists the doors)
- **Registration** - Event registrations; `userId` (nullable FK) links to User for registrant self-service; `paymentStatus` includes `COMPLIMENTARY` for admin-set comp registrations and `INCLUSIVE` for sponsor-paid (requires `sponsorId`); `sponsorId` (nullable) is a real FK to the `Sponsor` table (`onDelete: SetNull`; the inline schema comment saying otherwise is itself stale) — preserved on payment-status flips away from INCLUSIVE so the historical attribution survives a revert; `pricingTierId` (nullable FK to `PricingTier`) captures which sales window the registration falls under for finance reporting; `billingState` and `billingZipCode` for invoice/billing; `termsAcceptedAt` (DateTime) records when registrant accepted T&C; `refundedAmount` (Decimal, default 0) is the **running total refunded** (partial refunds accumulate; the reg stays PAID while `0 < refundedAmount < paidTotal`, flips to REFUNDED only when fully refunded — see the gated-partial-refund feature); `attendanceMode` (enum `AttendanceMode` IN_PERSON|VIRTUAL, default IN_PERSON) — only a choice on HYBRID events; VIRTUAL ⇒ no qrCode/badge/DTCM, uncapped (skips `soldCount`), priced via `TicketType.virtualPrice`, and the confirmation email swaps the barcode for a "joining instructions will be sent" message. **`createdSource` (enum `RegistrationCreatedSource`)** tags the entry path; **`SPEAKER_COMPANION`** marks the auto-created companion registration backing a Speaker (the "attendee facet" — comp, on the `isFaculty` ticket type, qrCode minted, badge "Faculty", no `soldCount`). A speaker's companion is linked via `Speaker.sourceRegistrationId` and gives the speaker badge/barcode/DTCM/check-in/survey through the normal machinery — see [src/lib/speaker-companion.ts](src/lib/speaker-companion.ts) + [docs/SPEAKER_AS_ATTENDEE_PLAN.md](docs/SPEAKER_AS_ATTENDEE_PLAN.md)
- **Speaker** - Event speakers; includes `title` (Title enum), `photo`, `city`, `state`, `zipCode`, `country`, `specialty`, and `registrationType` fields; `specialty` is set during submitter registration and editable from dashboard; speakers can be added manually, via CSV import, or imported from the event's registrations. **A Speaker is a first-class, independent entity — it does NOT require a registration** (sponsor/society-suggested faculty are typically manually added and never register). `sourceRegistrationId` (nullable FK → Registration, `SetNull`) is an **optional** pointer set only on the import-registrations path; it lets the speaker's Activity timeline surface the linked registration's activity (pointed, not duplicated) and is **null** for independent speakers. **A move to CONFIRMED settles the speaker's Faculty registration** (Nov 12, 2026): Pending becomes Confirmed and Unpaid becomes Complimentary, only on an `isFaculty` type and never where money is involved (`settleFacultyRegistration` in `src/lib/speaker-companion.ts`, called by `updateSpeaker`); a registration on a delegate type is the person's own and is left alone. Future "unify Speaker/Registration into one Person identity" is a roadmap item, constrained to `Speaker → Person?` (optional) so independent speakers never break.
- **EventSession** - Schedule sessions; session times validated against event dates; supports session-level roles via `SessionSpeaker` and per-topic speakers via `SessionTopic`/`TopicSpeaker`; **`type` (enum `SessionType`, default SESSION)** — non-SESSION values (REGISTRATION/BREAK/LUNCH/NETWORKING) are **break items**: plain agenda time blocks that may never carry speakers/topics/abstract/Zoom (service-enforced `BREAK_ITEM_HAS_PROGRAM`), render as muted bands, have no public detail page, and are excluded from session counts
- **AbstractTheme / AbstractSubTheme** - Per-event submission categories, two levels. A theme is required to submit ONLY when the event has themes; a sub-theme ONLY when the CHOSEN theme has sub-themes (conditional by necessity — an absolute rule would make submission impossible on an event with none, and event-wide keying would make adding sub-themes to one theme demand them on all). Rules live in [src/lib/abstract-theme-requirement.ts](src/lib/abstract-theme-requirement.ts), shared by the 3 submit forms + both write routes. Sub-themes ride nested inside `GET /abstract-themes` (no list endpoint) so both dropdowns read one source; `@@unique([themeId, name])`, theme→sub cascade, `Abstract.subThemeId` SET NULL with an application-level refuse-while-in-use guard
- **WebinarPoll** / **WebinarPollResponse** - Polls pulled from Zoom's `/report/webinars/{id}/polls`. Collapsed to **one logical poll per webinar** — Zoom's report returns a flat list of (participant, question, answer) tuples with no poll-id field, so we can't distinguish multiple polls. `WebinarPoll` has nullable `zoomPollId` + title + JSON question list; `WebinarPollResponse` has one row per participant submission with JSON answers map. Responses use replace-all strategy (deleteMany + createMany in a transaction) since Zoom doesn't give stable submission ids
- **WebinarPresence** (June 23, 2026) - **Real-time** lobby/live presence of registered webinar attendees on our gated session page (heartbeat-driven), one row per `(sessionId, registrationId)` (`@@unique`); `eventId`, `firstJoinedAt`, `lastSeenAt`, `joinCount`, `phase` (`"lobby"|"joined"`). "Who's here now" = rows with `lastSeenAt` in the last 60s. Written by `POST .../sessions/[id]/presence` as an `upsert` (no transaction, escalate-lobby→joined-only). **This is OUR-page presence — distinct from the authoritative post-event `ZoomAttendance`.** Kept 90 days, then archived to `logs/archive/webinar-presence/` by the `webinar-presence-archive` job (owner, Nov 5, 2026: archive, never delete outright). Paired with a write-once `Registration.webinarFirstJoinedAt` (the durable "Joined" badge). Kept off the hot `Registration` row to avoid lock/vacuum churn
- **RsvpCampaign / RsvpItem / RsvpInvite / RsvpResponse** (July 8, 2026; generalized August 14, 2026, migration `20260814120000`). **`RsvpCampaign` = ONE RSVP** — a gala dinner, a set of parallel workshops, a site visit. An event runs several, each owning its own options AND its own guest list. Carries `name`, `description?`, `selectionMode` (`RsvpSelectionMode` SINGLE/MULTI), `allowGuests`, `collectDietary`, `isActive`, `sortOrder`. `RsvpItem` = one thing to say yes to (`campaignId`, `name`, `startsAt`, `location?`, `rsvpDeadline?`, `isActive`). `RsvpInvite` = one invited person **per campaign** (unique `token`, name/email, soft-ref `registrationId?`/`speakerId?`, `dietary?`, `status` PENDING/RESPONDED), **`@@unique([campaignId, inviteeEmail])`** — the load-bearing line: it was `([eventId, inviteeEmail])`, which meant a person held ONE invite per event, so a dinner list and a workshop list could not coexist. A person on two RSVPs holds **two invites and two links** (deliberate: separate deadlines, separate chase cycles, and one hub link would re-expose the dinner list). `RsvpResponse` = the per-item answer (`attending`, `guestCount`), `@@unique([inviteId, itemId])`. **⚠ The physical tables keep the old names via `@@map`** (`RsvpItem`→`RsvpDinner`, `RsvpResponse`→`RsvpDinnerResponse`, `startsAt`→`dinnerAt`, `itemId`→`dinnerId`) because an `ALTER TABLE ... RENAME` is not blue/green safe. See [docs/RSVP.md](docs/RSVP.md).
- **Employee / LeaveCode / AttendanceEntry / AttendanceRule / LeaveGrant / PublicHoliday** - The HR module (master silo only, `HR_MODULE_ENABLED`). Every table carries `organizationId` and an RLS policy in `prisma/rls/` from day one, because a flag flips in a deploy and a tenant-blind data shape cannot. Calendar columns are `@db.Date`, and in code a date is a **`YYYY-MM-DD` string, never a `Date`** (`getDay()` answers in the reader's timezone). **`AttendanceEntry` holds only the days that CARRY INFORMATION** — an ordinary working day has no row; the effective status is derived by [hr-effective-status.ts](src/hr/lib/hr-effective-status.ts), which is the ONE place precedence lives (not-employed → explicit entry → public holiday → weekend → standing rule → assumed P). **`AttendanceRule`** (scope ORG or EMPLOYEE, date range, code, reason) is a standing statement that **stores no days at all**: 252 of 386 imported work-from-home days were twelve company-wide dates and 120 more belonged to one permanently remote person, so 386 rows were holding 27 facts. Creating a rule writes nothing per person and deleting one removes nothing, which is what makes it reversible. A rule can carry any leave code, so **both balance paths expand rules** or a company-wide shutdown booked as AL would be invisible to payroll. `LeaveGrant` records what was carried into a leave year (`Employee.carryoverDays` is only the pre-go-live seed and is never overwritten, so last year's closing balance stays recomputable). Naming trap: **`-HD` means half DAY, `SL-H` means half PAY.**

## API Patterns

All API routes follow this pattern:
```typescript
export async function GET/POST/PUT/DELETE(
  req: Request,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const [session, { eventId }] = await Promise.all([auth(), params]);

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // The operation's permission key (custom roles): 403 + log when not held.
  const gate = requirePermission(session, "speakers.update", { route: "events/[eventId]/speakers:POST", eventId });
  if (!gate.ok) return gate.response;

  // The grant's own event filter (org + scope: assigned events, webinars, ...)
  const event = await findGatedEvent(gate, { select: { id: true } });

  // ... handle request
}
```

**Important:** Every handler asks `requirePermission()` for its operation's key and looks the event up through `findGatedEvent(gate, ...)` (`src/lib/tenant/event-tenant.ts`, Nov 16, 2026), which is `db.event.findFirst({ where: gate.eventWhere, ... })` made inside the caller's tenant lane. **Never write the bare `db.event.findFirst({ where: gate.eventWhere })`**: outside a lane it returns null once Event has a row policy, and a test (`event-lane-ratchet.test.ts`) refuses it. A **public** route or page reads its event with `findPublicEvent(req, slug, scope, { select })` (same file), which enters the lane of the organisation the host names before the read; the other doors (lists, dashboard pages, the worker) are in AGENTS.md, Conventions. Never add a role comparison or the deleted `denyReviewer` back to a route: `scripts/check-permission-guards.sh` fails CI on it. Reviewers, submitters and registrants reach their routes through `linkedRoles`.

## Styling

- **Primary Color:** Cerulean Blue (#00aade)
- **Gradient:** Cerulean to Light Blue
- **Accent:** Amber/Yellow
- Uses oklch color format in CSS variables
- Gradient utilities: `bg-gradient-primary`, `btn-gradient`

## Environment Variables

```env
DATABASE_URL="postgresql://..."       # Pooled connection
DIRECT_URL="postgresql://..."         # Direct connection (migrations)
NEXTAUTH_SECRET="..."                 # JWT secret
NEXTAUTH_URL="http://localhost:3113"  # App URL (dev server runs on :3113 — see package.json "dev" script)
NEXT_PUBLIC_APP_URL="..."             # Public app URL
BREVO_API_KEY="..."                   # Email service (Brevo)
SENDGRID_API_KEY="..."                # Email service (SendGrid, alternative to Brevo)
EMAIL_PROVIDER="..."                  # Optional: "sendgrid" or "brevo" (auto-detected from API keys if omitted)
EMAIL_FROM="..."                      # Sender email
EMAIL_FROM_NAME="..."                 # Sender name
LOG_LEVEL="info"                      # debug, info, warn, error
ADMIN_DOC_LINKS_ENABLED="true"        # master only: org ADMINs may open /admin/docs/<path> shared links (unset = SUPER_ADMIN only)
STORAGE_PROVIDER="s3"                 # "local" (default) | "supabase" | "s3". PRODUCTION is s3 (since Sep 7, 2026)
NEXT_PUBLIC_SENTRY_DSN="..."          # Sentry DSN for client error tracking
ANTHROPIC_API_KEY="..."               # Required for AI Agent feature
SPEAKER_PRESENTATIONS_ENABLED="true"  # production (s3) only: speakers' presentation uploads; set AFTER the bucket steps in docs/SPEAKER_PRESENTATIONS_PLAN.md §7 (unset = hidden; always on with local storage)
STREAM_RECORDING_ENABLED="true"       # production only: recording a partner's stream; set AFTER the owner's steps in docs/PARTNER_STREAM_RECORDING_PLAN.md §8 and after its step 4 is built (unset = no recording is ever started)
EMAIL_BULK_SEND_RATE="10"             # bulk emails a second from one process (default 10, under the SES account's 14 a second; 0 = no pacing). src/lib/email-send-pacing.ts
SES_EVENTS_TOPIC_ARN="arn:aws:sns:..." # production only: the SNS topic whose signed bounce and delivery reports POST /api/webhooks/ses believes (unset = the route is shut; docs/runbook-ses.md)
ENABLE_ADMIN_ALERTS="true"            # local only: email admin alerts from a copy of the app on this machine (off by default; a deployed image always alerts)
PII_ENCRYPTION_KEY="..."              # production only: encrypts passport numbers and bank details on reimbursement claims and payee profiles. Its own key, never NEXTAUTH_SECRET; kept OUT of the nightly .env backup; lose it and those details are gone (docs/SPEAKER_REIMBURSEMENT.md §10)
PII_ENCRYPTION_WRITE="true"           # production only: new values are written encrypted (unset = written plain; both forms are always read)
```

## Common Commands

```bash
npm run dev          # Start dev server (localhost:3113, on the LOCAL test DB)
npm run build        # Build for production
npm run lint         # Run ESLint
npm run gate         # THE pre-push gate: what CI gates on (less its container suites) + the browser suite, on one commit (AGENTS.md rule 5)
npm run e2e:rls      # The browser suite, every GET route and every page with ROW SECURITY ON (needs the tenancy Postgres). Run it, WITH `npm run test:tenancy`, before committing a change to lanes or policies; what a green run does not show is listed in docs/SANDBOX.md
npx prisma generate  # Generate Prisma client
npm run db:refresh   # Reset the local test DB from the latest live DR dump
npm run uploads:refresh  # Pull the uploaded FILES those rows point at (photos/banners/certs)
npm run db:push      # Sync schema.prisma → LOCAL test DB (guarded; see the caveat below)
npx prisma studio    # Open Prisma Studio
npx tsc --noEmit     # Type check
```

## Local database & the `prisma migrate` rule

**We develop and test against a LOCAL Postgres DB, never prod.** The
`ea_sys_prod_local` container (`postgres:17`, `localhost:54322`, docker-compose)
holds a full copy of prod data seeded from the latest Singapore DR dump via
`npm run db:refresh`. `.env` / `.env.local` point at it, so every `npm run dev`,
test, and `tsx` script hits local. Full setup + guards:
[docs/LOCAL_DEV_DATABASE.md](docs/LOCAL_DEV_DATABASE.md). Reach prod only,
read-only, via `npm run prod:psql`.

**The dump carries rows, not files.** Uploads live on the box + the DR bucket,
never in git, so a freshly refreshed local DB renders broken images (org logo,
banners, speaker photos, certificate backgrounds) until you also run
`npm run uploads:refresh` ([scripts/dev-uploads-refresh.sh](scripts/dev-uploads-refresh.sh)
— read-only S3 sync into the gitignored `public/uploads/`, no `--delete`).
Counts + the what-is-NOT-in-the-bucket note: docs/LOCAL_DEV_DATABASE.md.

**RULE — never run `prisma migrate dev` or `prisma migrate reset` anywhere.**
Those are the [INC-002](docs/INCIDENTS.md) footgun — an interactive `migrate dev`
"reset the database?" prompt wiped all of prod on 2026-07-30. For local schema
work use `npm run db:migrate` (see the caveat below) or `npm run db:refresh`. The **only**
sanctioned `prisma migrate` invocation is `prisma migrate deploy` (non-destructive;
applies the committed `prisma/migrations/*` to prod), which the box/CI deploy path
runs and `npm run db:migrate` wraps. Do not confuse the two command families.
Migrations themselves stay additive + idempotent, and are never squashed/deleted
(owner, July 20).

**RULE — never pass a real database to `--shadow-database-url`.** A shadow
database is scratch space and Prisma **resets** it. On 2026-08-25 a
`prisma migrate diff --shadow-database-url "$DIRECT_URL"` emptied the whole local
prod copy, because locally `DIRECT_URL` and `DATABASE_URL` are the same database.
It is the same family as the `migrate dev` footgun with one difference that makes
it worse: the destructive behaviour is implied by a **noun**, not announced by a
flag like `--accept-data-loss`, so it does not look dangerous. To check a
migration against the schema, use `prisma validate` + apply the SQL to local with
`psql -v ON_ERROR_STOP=1 -f` and re-run for idempotency.

**Local work has an undo: `npm run db:snapshot` / `npm run db:restore`**
([db-snapshot.sh](scripts/db-snapshot.sh) / [db-restore.sh](scripts/db-restore.sh),
Aug 26 2026). `pg_dump -Fc` into the gitignored `.local-snapshots/`, newest 10
kept. `db:push` takes one automatically and **fails closed** if it cannot; restore
snapshots the current state first, so neither script can lose data. Both address
the container **by name and never read a URL**, so unlike a URL-driven script they
cannot be aimed at prod — pinned by a source assertion. `db:reset` is now refused
outright (it runs the forbidden `migrate reset`); data-loss flags need
`LOCAL_DATA_LOSS_OK=1`. The point is a seatbelt rather than a longer list of
forbidden commands: a snapshot covers the footguns nobody has thought of yet,
which is exactly the class the shadow-database one fell into.

**CAVEAT — `npm run db:push` cannot succeed against the local DB, and this is
structural** (found Aug 26 2026 while verifying the snapshot work). Migration
`20260602100000` created `CertificateIssueRunItem`'s two recipient uniques as
**PARTIAL** indexes (`WHERE "registrationId" IS NOT NULL`), which Prisma cannot
represent, so `schema.prisma` declares plain `@@unique`. The July-22 chain-sync
migration swaps them partial→full **only on the fresh-DB path** and deliberately
leaves prod on the partial pair. The local DB is a restore of a prod dump, so it
has the partial pair too, and every `db:push` tries to create the full index and
dies on the name collision. Nothing is wrong with your schema edit. Use the
documented flow instead: hand-author the migration SQL (or `migrate dev
--create-only`, which writes the file and never touches a database), then
`npm run db:migrate`. **Consequence worth knowing for any database built from
the chain** (the test databases, the sandbox): it gets the FULL indexes while
production keeps the PARTIAL ones. Functionally identical (Postgres treats NULLs as distinct in a
composite unique), but the two databases genuinely differ, and `db:push` will
behave differently on each.

## Rate Limits

Every write endpoint that calls `checkRateLimit` returns HTTP `429` (or a tool-level error with `code: "RATE_LIMITED"` inside the MCP JSON-RPC envelope) with:
- `retryAfterSeconds` — seconds until the window resets
- `limit` — the ceiling for the window
- `windowSeconds` — length of the window
- `Retry-After` header on HTTP responses (per RFC 9110)

Clients (including AI agents) should parse `retryAfterSeconds` and back off. Do NOT sleep a fixed 30s — use the returned value.

| Endpoint / bucket | Limit | Window |
|---|---|---|
| `/api/mcp` (per API key / OAuth token) | 100 | 1 hr |
| `/api/mcp/oauth/token` (per client_id) | 60 | 1 hr |
| `/api/mcp/oauth/register` (per IP) | 10 | 1 hr |
| `send_bulk_email` MCP tool (per event) | 10 | 1 hr |
| `research_sponsor` MCP tool (per user+event) | 30 | 1 hr |
| CRM email blast / deal email (per org) | 10 | 1 hr |
| CRM inbox reply (per user) | 60 | 1 hr |
| `speaker-agreement-template` upload (per user) | 10 | 1 hr |
| DET eTicketing credentials save (per org) | 10 | 1 hr |
| EventsAir credentials save (per org) | 10 | 1 hr |
| EventsAir test connection (per org) | 30 | 1 hr |
| DET eTicketing test connection (per org) | 30 | 1 hr |
| Public register — burst (per IP) | 15 | 60 s |
| Public register — sustained (per IP) | 100 | 15 min |
| Public register — per email address | 10 | 15 min |
| Public checkout (per IP) | 15 | 60 s |
| Public register preflight `check-email` (per IP) | 200 | 1 hr |
| Public `zoom-join` (per IP) | 60 | 1 hr |
| Mobile refresh (per IP) | 30 | 1 hr |
| Account sign-up `/api/auth/signup` (per IP burst / per IP / per address) | 5 / 20 / 3 | 60 s / 1 hr / 1 hr |
| Resend account confirmation (per IP) | 10 | 1 hr |
| My Details save `/api/registrant/account-details` (per user) | 30 | 1 hr |
| Take survey link `/api/registrant/registrations/[id]/survey-link` (per user) | 20 | 1 hr |
| Self-edit on the event's registration page `PUT /api/registrant/registrations` (per user) | 30 | 1 hr |
| Send reviewer invitation, to one, some or all `/api/events/[id]/reviewers/send-invitations` (per user; requests, a large committee is several) | 60 | 1 hr |
| Certificate assignments `/api/events/[id]/certificates/assignments` (per user; assign and remove) | 300 | 1 hr |
| Bulk reviewer assignment `/api/events/[id]/abstracts/reviewer-assignments` (per user; assign and remove, up to 5,000 pairs a request) | 60 | 1 hr |
| Bulk status and type `/api/events/[id]/abstracts/bulk-update` (per user; requests, up to 500 abstracts each, a long change is several) | 60 | 1 hr |
| Bulk payment status, badge or cancel `/api/events/[id]/registrations/bulk-update` (per user; requests, up to 500 registrations each) | 60 | 1 hr |
| Delete an abstract `DELETE /api/events/[id]/abstracts/[abstractId]` (per user; attempts, one abstract a request) | 60 | 1 hr |
| Change an abstract's author `PUT /api/events/[id]/abstracts/[abstractId]/author` (per user; attempts) | 60 | 1 hr |
| Make Faculty `POST /api/events/[id]/registrations/[registrationId]/make-faculty` (per user; previews count) | 120 | 1 hr |
| Form fields read `/api/public/person-fields` (per IP; every form asks once per page) | 600 | 60 s |
| Form fields save `/api/organization/person-fields` (per organisation, shared by everyone who may edit the list) | 60 | 1 hr |
| Presentation types change `/api/organization/presentation-types` (per organisation; one change a request) | 120 | 1 hr |
| Speaker presentation upload, staff `/api/events/[id]/speakers/[id]/presentations` (per user; uploads started) | 120 | 1 hr |
| Speaker presentation, the speaker's own link `/api/public/events/[slug]/speaker-form/[token]/presentations*` (per IP / per token; every call) | 240 / 120 | 1 hr |
| Webinar post-event report `/api/events/[id]/webinar/post-event-report` (per user; the page / a file: PDF, Word and CSV together) | 120 / 30 | 1 hr |
| Remove or let back a webinar viewer `PUT /api/events/[id]/webinar/viewers/[registrationId]` (per user) | 120 | 1 hr |
| Schedule a webinar's email sequence `PUT` / `POST /api/events/[id]/webinar/sequence` (per event, shared by everyone) | 30 | 1 hr |
| Own payment details save `PUT /api/registrant/payee-profile` (per user) | 30 | 1 hr |
| Own passport copy upload `POST /api/registrant/payee-profile/passport` (per user) | 20 | 1 hr |
| Own passport copy view `GET /api/registrant/payee-profile/passport` (per user) | 60 | 1 hr |
| Login FAILURES per email (every login door; successes not counted) | 10 | 15 min |
| Login FAILURES per IP (every login door; successes not counted) | 100 | 15 min |

Thresholds are best-effort; in-memory store means limits reset on EC2/Docker restart. For stricter SLAs migrate to Redis (Vercel KV / Upstash) — the `checkRateLimit` interface is store-agnostic.

## Role-Based Access Control (RBAC)

> The per-role matrix verified against the code and pinned by test is [docs/ROLES_AND_PERMISSIONS.md](docs/ROLES_AND_PERMISSIONS.md) (Sep 21, 2026). The prose below is each role's history and reasoning. **Since custom roles Phase 6 (Oct 6, 2026) access is decided by permission keys** (`src/lib/permissions/`), frozen per built-in role in `system-role-grants-snapshot.test.ts`; where the prose below names `denyReviewer`, `WRITE_ROLES`, `canViewFinance` or the other role predicates, read it as history: those are deleted.

### Roles
- **SUPER_ADMIN / ADMIN** - Full access to all features (org-bound)
- **ORGANIZER** - Full control of every event in the org (org-wide: `buildEventAccessWhere` scopes it by organisation, never by assignment; older docs said "assigned events only"); no organisation administration
- **MEMBER** - Org-bound **read-only viewer**. Same event scope as ORGANIZER (sees all org events) but **every** write is blocked (`denyReviewer()` includes MEMBER → all non-abstract POST/PUT/DELETE return 403) — EXCEPT the registration-desk opt-ins (`REGISTRATION_DESK_ALLOW` includes MEMBER: add registration, check-in, badge, record payment). **⚠ Doc-drift corrected July 10, 2026 (payments review L3): MEMBER has been finance-CAPABLE since the June 17 'desk staff record payments' decision** — `FINANCE_ROLES` in [src/lib/finance-visibility.ts](src/lib/finance-visibility.ts) is `SUPER_ADMIN/ADMIN/ORGANIZER/MEMBER/ONSITE` (fails closed for unknown roles), so MEMBER SEES money and `redactFinancialFields()`/`denyFinance()` no longer fire for it. The historical description below reflects the pre-June-17 model: `denyFinance()` 403s MEMBER on invoice list/detail/PDF + quote PDF GET routes; the registration-detail / tickets / event GET APIs run `redactFinancialFields()` for MEMBER (strips amounts, invoices, billing, bank/tax, prices — **keeps `paymentStatus`**, which is operational not financial); the agent refuses `FINANCE_ONLY_AGENT_TOOLS` (`list_invoices`, `list_unpaid_registrations`) for MEMBER and redacts financial fields from mixed tool results; the registration detail-sheet hides the Billing & Payments tab and the Tickets page renders `—` for masked prices. **Can use the AI Agent in read-only mode** — the route allows MEMBER but `isReadOnlyTool()` refuses anything not matching `list_`/`get_`/`search_` (fails closed). **⚠ Doc-drift corrected Aug 14, 2026 (owner): MEMBER is INTERNAL STAFF** — org employees who need operational visibility without edit rights. The previous description ("leadership / auditors / sponsor-side stakeholders") was wrong and had a measurable cost: a security reviewer read it, reasoned from "external sponsor-side observer", and produced a trust model exactly backwards, because **ONSITE is the less-trusted population — temp staff, contractors and vendors** (assignment-gated per event), while MEMBER is internal but org-wide in reach. Both dimensions matter and neither dominates; see [supporting-document-visibility.ts](src/lib/supporting-document-visibility.ts), which excludes both for that reason. Invited via Settings → Users like ADMIN/ORGANIZER. Amber badge in the UI.
- **REVIEWER** - Abstracts-only access to assigned events (org-independent, scoped by `event.settings.reviewerUserIds`)
- **SUBMITTER** - Abstracts-only access to own submissions (org-independent, scoped by `Speaker.userId`)
- **REGISTRANT** - Self-service access to own registrations only (org-independent **unless internal-domain — see below**, scoped by `Registration.userId`); can edit personal details, view payment status, make payments via Stripe; no dashboard/events access
- **CRM_USER** - **Since Oct 19, 2026 a custom role may add event work** (events, desk and organisation keys, never Budgets or HR; `CRM_USER.extendableAreas`): the person then works only what the role grants, page confinement follows the session's `extraAreas`, and each organisation page opens only with its own key (`ORG_PAGE_KEYS`). Without such a role, everything below holds. Org-bound **sales-team role, CONFINED to the CRM** (sponsorship pipeline). Added July 15, 2026 (additive enum migration `20260715070000_add_crm_user_role`). Can **fully work the CRM** — own deals, companies, CRM contacts, tasks, notes, reports, CSV export — and **sees deal values** (`canViewDealValues` includes it), but is walled off from everything else: no events, registrations, speakers, invoices, or settings. **NOT in `FINANCE_ROLES`** — it sees CRM *deal* money, not event invoices/registration payments (different money; the CRM has its own visibility predicates in [src/crm/lib/crm-roles.ts](src/crm/lib/crm-roles.ts) — `canViewCrm`/`canOwnDeals`/`canViewDealValues`). Enforced in depth: (1) **Event access** — [buildEventAccessWhere](src/lib/event-access.ts) returns `{ id: { in: [] } }` (zero events); the CRM's deal/report event picker uses the name-only `GET /api/crm/events-lite` instead. (2) **API** — in `denyReviewer`'s restricted set (blocked from all non-CRM writes); the `/api/crm/*` routes gate via their own `requireCrmWrite` → `canOwnDeals`. It IS in `canViewContacts` (owner decision) so it can search the event contact store to link a rep to their registration. (3) **Middleware** ([src/proxy.ts](src/proxy.ts)) — redirects it to `/crm` from every non-CRM dashboard path. (4) **UI** — sidebar shows only the CRM entry; header "CRM User" badge (green). Org-bound team member (`TEAM_ROLES`), invited from **Settings → Users**.
- **ONSITE** - Org-bound **registration-desk staff**, scoped **PER EVENT** (per-event model July 7, 2026; role added June 16, 2026). A temp desk worker is assigned to specific events and sees/acts on **only those events** — NOT every event in the org. Assignment lives in **`Event.settings.onsiteUserIds`** (JSON array, mirroring `reviewerUserIds`), managed from the **Settings → Onsite Staff** tab (create a temp account + assign to event(s), remove-from-event, delete account; one temp can span multiple events). Can ONLY: **add a registration**, **check attendees in**, **view the registrations list**, and **print badges** — for assigned events. **Undo (July 11, 2026, `706ba17`):** the desk can reverse a mistaken check-in via `DELETE .../check-in` → `undoCheckIn()` in [check-in.ts](src/lib/check-in.ts), which clears status + `checkedInAt` together (audited `CHECK_IN_UNDO`, no seat change). An 'Undo Check-in' button appears on the registration detail sheet when CHECKED_IN. **NB — do NOT 'undo' by hand-flipping status:** that leaves `checkedInAt` set and `checkInGate` then refuses the attendee forever with ALREADY_CHECKED_IN. **ONSITE is finance-CAPABLE** (`canViewFinance("ONSITE")` is true — `FINANCE_ROLES` includes it since the June 17 "desk staff record payments" decision), so it sees payment amounts for its assigned events (this is why the cross-event gap below also leaked payment data). Everything else is blocked. Enforced in depth: (1) **Event visibility** — [buildEventAccessWhere](src/lib/event-access.ts) ONSITE branch scopes to `settings.onsiteUserIds` (org-bound AND assigned); unassigned ⇒ zero events. (2) **API** — ONSITE is in `denyReviewer`'s restricted set; the create-registration, check-in (POST+PUT), badge-print, and payments routes opt it back in via `denyReviewer(session, { allow: REGISTRATION_DESK_ALLOW })` **AND** route their event lookup through `buildEventAccessWhere`, so an ONSITE user assigned to Event A gets a **404** on Event B's list/create/edit/check-in/badge. This is the [security fix](__tests__/api/onsite-cross-event-isolation.test.ts) for the adversarial-review BLOCKER — before it, those 5 desk routes org-scoped only, so ONSITE could operate on any event in the org. The other 27 write routes block ONSITE entirely. (3) **Middleware** ([src/proxy.ts](src/proxy.ts)) — confines ONSITE to `/events` (list, now assignment-scoped) + an event's `/registrations*` + `/check-in*` paths; the API layer is the authoritative cross-event gate (middleware can't read settings at the Edge). (4) **UI** — sidebar = Events + the event's Registrations + Check-In; header "Onsite Staff" badge; registrations list keeps Add/Print Badge/Export, hides bulk/import/share; detail sheet keeps Check In + Print Badge, hides Edit/Delete/Send Email/Download Quote. Invited from **Settings → Onsite Staff** (org admins); cyan badge. Migration `20260616120000_add_onsite_role` (additive enum). Per-event scoping is settings-JSON only (no migration).

- **HR_USER** - Org-bound **HR role, CONFINED to the HR module** (attendance + UAE leave). Added August 27, 2026 (additive enum migration `20260827120000_add_hr_user_role`). Modeled directly on CRM_USER: it can fully work HR — employees, attendance, standing rules, leave balances, holidays, leave codes — and sees **nothing else**: no events, registrations, speakers, invoices, contacts or settings. **The module itself is gated by `HR_MODULE_ENABLED`** ([module-flags.ts](src/lib/module-flags.ts)), master silo only; with the flag unset the routes 404 for everyone including this role. Enforced in depth: (1) **Event access** — [buildEventAccessWhere](src/lib/event-access.ts) returns `{ id: { in: [] } }` (zero events). (2) **API** — in `denyReviewer`'s restricted set (absent from `WRITE_ROLES`, so blocked from every non-HR write); the `/api/hr/*` routes gate via their own `denyNonHr` → `canViewHr`/`canWriteHr` in [hr-roles.ts](src/hr/lib/hr-roles.ts), which **refuses API keys** (HR is a per-person surface, and elsewhere a key is admin-equivalent). (3) **Middleware** ([src/proxy.ts](src/proxy.ts)) — confines it to `/hr`. (4) **UI** — sidebar shows only the HR entry. Org-bound team member (`TEAM_ROLES`), invited from **Settings → Users**. **The expensive part of adding it was the sweep, not the enum value**: the write guard was then `RESTRICTED_WRITE_ROLES`, the ONE deny-list among the role predicates, so a role absent from it could write to every non-HR route while every other predicate (`FINANCE_ROLES`, `BARCODE_ROLES`, `canViewContacts`, login-visibility, registration-export) was an allow-list that excluded a new role for free. **INVERTED Sep 16, 2026**: it is now `WRITE_ROLES`, an allow-list, so an unrecognised role fails CLOSED. Every predicate is an allow-list today; see [auth-guards.ts](src/lib/auth-guards.ts). **Note the population:** HR holds colleagues' sick-leave records, which is health-adjacent personal data about named employees — see [docs/HR_MODULE_PLAN.md](docs/HR_MODULE_PLAN.md) §10.
- **BASE** ("Base role") - Org-bound team role with **no default permissions and no area of its own** (Oct 23, 2026; additive enum migration `20261023120000_add_base_role`; [docs/BASE_ROLE_PLAN.md](docs/BASE_ROLE_PLAN.md), which stores the custom roles plan's D15 "no base access" as this value). Everything comes from the custom roles the person holds, extended into events, the desk and single organisation pages (`BASE.extendableAreas`), never Budgets, CRM or HR, and never HR-tickable. Grantable only while `CUSTOM_ROLES_ENABLED` (`isRoleGrantableHere`); not in `NOTIFIED_ROLES`. Page confinement keeps a custom role's areas for an empty base (`emptyBaseRedirect` in [route-confinement.ts](src/lib/route-confinement.ts)) and lands it on Events, or on its first organisation page when it has only those. First use: a marketing colleague with a "Marketing" custom role (see events, see and export registrations and contacts); the exports blank money and barcodes because the role lacks `finance.view` / `barcode.view`. Rollback hazard: an image older than the migration cannot read a `BASE` user (docs/ROLLBACK.md).
- **WEBINARS** - **RETIRED Oct 7, 2026 (owner: "Member + the Corporate custom role covers everything"): no longer assignable from any door (`RETIRED_ROLES` in team-roles.ts), no production account holds it; the enum value, its system grants and the `WEBINAR` grant scope stay.** History follows. Org-bound **webinar team** (added August 4, 2026; owner spec: "ONSITE role + webinar full control, not organizer"). **TWO-TIER access** (tier 2 widened Aug 10, 2026 — see below): **(1)** ALL of the org's **WEBINAR-type events** — **full organizer-grade control**, automatically (no assignment): create webinar events (the events POST hard-refuses any other type with 403 `WEBINAR_ONLY` — no silent coercion), registrations (incl. delete/bulk/imports), communications (bulk email, schedules, templates, previews, email activity/logs), the whole Webinar Console, sessions/agenda/tracks/Zoom, speakers, registration types/tiers, media, sponsors, survey, content + event settings (event PUT). **(2)** Non-webinar events — **MEMBER parity: it sees EVERY event in the org and holds the registration desk on all of them** (view the list, add a registration, check in, print badges, record payments). **Aug 10, 2026 (owner: "they are internal users but they see limited data") this replaced the old per-event `Event.settings.onsiteUserIds` assignment**, which no longer affects this role at all — the Onsite Staff tab still accepts WEBINARS accounts (harmless, now redundant; ONSITE still needs it). The change cost one line because the two roles' write guards were ALREADY identical — both absent from `WRITE_ROLES` (then `RESTRICTED_WRITE_ROLES`), both in `REGISTRATION_DESK_ALLOW`, both in `FINANCE_ROLES` — so event scope was the only thing separating them. **Not yet at full MEMBER parity:** the ~59 event GETs (agenda/sessions, speakers, tickets, analytics) still resolve on the manage surface, so a conference's agenda 404s; widening them is the deferred read sweep in ROADMAP §"WEBINARS MEMBER-parity read sweep". **First one moved (Sep 8, 2026):** the registrations `tags` GET now resolves on the desk surface, because the list it feeds already did and a WEBINARS user on a conference got the rows with a 404 behind them (eight prod warnings in one minute while an organiser was temporarily on that role); pinned with the real builder in `event-tags-desk-surface.test.ts`. **Blocked:** org-level surfaces (org settings/users write, API keys, CRM, contacts — `canViewContacts` false, sign-in activity), refunds/credit-notes/cancel (money movement stays ADMIN/ORGANIZER), certificates (v1), reimbursements, AI agent, event DELETE, clone, promo codes (webinar-hidden module anyway). **Predicates:** IN `FINANCE_ROLES` (desk records payments — ONSITE parity), `BARCODE_ROLES` (badge printing), `ZOOM_HOST_ROLES` (**holds Zoom host credentials — the producer role**), registration-export; in `TEAM_ROLES` (Settings → Users invite, "Webinars" label, violet badge). **Enforcement architecture (fail-closed):** WEBINARS is in `denyReviewer`'s restricted set — every capability is an explicit opt-in via `denyReviewer(session, { allow: WEBINAR_STAFF_ALLOW })` **ALWAYS paired with** a `buildEventAccessWhere` event lookup, whose WEBINARS branch resolves ONLY `{ organizationId, eventType: "WEBINAR" }` (manage surface, the default) — so a route that opts the role in but keeps a hand-rolled org-scoped lookup would fail open on conferences: **never do that** (the invariant is documented on `WEBINAR_STAFF_ALLOW` in [auth-guards.ts](src/lib/auth-guards.ts)). Desk routes (registrations list/create/detail/check-in/badges/payments/activity + the events list/detail GET) pass `buildEventAccessWhere(..., { surface: "desk" })`, which since Aug 10, 2026 widens ONLY this role's resolution to **every event in the org**. **The manage surface deliberately did NOT follow, and must not:** ~55 route files sit behind `WEBINAR_STAFF_ALLOW`, so widening the default would open all of them on conferences in a single edit — pinned by a mutation-verified test. A missed route = 403/404 (feature gap), never a leak. ~45 route files swept; scheduled-email row mutations bind through `event: buildEventAccessWhere(...)` relation wheres; speakers POST carries a route-level access pre-check because the service's internal event check is org-only. Middleware confines the UI to `/events*` (incl. `/events/new`) — `/settings`, `/logs`, `/contacts`, `/crm`, `/admin`, `/dashboard` redirect to `/events`; sidebar is two-tier (webinar event → full module set through `webinarModuleFilter`; conference → Registrations + Check-In pair; loading → blank). 16-test matrix in [webinars-role-isolation.test.ts](__tests__/api/webinars-role-isolation.test.ts) (two-tier where shapes, allow-list matrix, predicate truth table, WEBINAR_ONLY create gate). **Adversarial review same day (0 BLOCKER / 2 HIGH / 3 MED / 5 LOW) — all HIGHs+MEDs + L-4 shipped in-band:** H-1 the **org-wide invoice ledger** (`/api/invoices` + export) explicitly refuses WEBINARS (finance-capable ≠ org-ledger access; `/invoices` added to the proxy block list; also fixed the routes' stale "MEMBER/ONSITE barred" doc-drift); H-2 the scheduled-email PATCH/DELETE/retry **primary `updateMany` writes** now bind through `event: buildEventAccessWhere(...)` (they were org-scoped with the builder only on the fallback read — the exact invariant-violation class); M-1 `/api/email-logs` + body are **desk-confined** for WEBINARS and refuse CONTACT/USER/OTHER entity types (the CONTACT allowance was a side-door around its contacts exclusion); M-2 the event PUT refuses an `eventType` flip for WEBINARS (two-step bypass of the create gate); M-3 the registrations page + detail sheet render the **desk-limited UI** for WEBINARS on non-webinar events (`isDeskOperator` widened); **L-4 (owner-acked): registration DELETE reverted to ADMIN/ORGANIZER** — no refund powers ⇒ no row deletion, even on its own webinars. +7 route-level pins in [webinars-role-regression-matrix.test.ts](__tests__/api/webinars-role-regression-matrix.test.ts) (the H-2 class is now a failing test, not a review find). Deferred L-1/L-2/L-5 + a `WEBINAR_STAFF_ALLOW`⇒`buildEventAccessWhere` CI grep-gate in ROADMAP §"WEBINARS role review". Migration `20260803190000_add_webinars_role` (additive enum).

### Architecture: Org-bound vs. Org-independent Users
- **Team members** (ADMIN, ORGANIZER, MEMBER, **ONSITE**) have a required `organizationId` and are scoped to their organization. MEMBER is the read-only variant; ONSITE is the registration-desk variant. The "team members" set is `TEAM_ROLES` in [src/lib/auth-guards.ts](src/lib/auth-guards.ts) (`isTeamRole()`); the Settings → Users list filters to it, so org-bound registrants (below) don't appear as staff.
- **Reviewers**, **Submitters**, and **Registrants** have `organizationId: null` — they are independent entities scoped only by event assignment
- This allows one reviewer to review events across multiple organizations; submitters self-register per event; registrants create accounts during public registration
- `User.organizationId` is nullable in the schema; non-null assertion (`!`) is used in admin-only code paths
- **Internal-domain rule (June 16, 2026):** registering with an **internal-domain** email ([src/lib/internal-domains.ts](src/lib/internal-domains.ts)) gets the org attached, even as a REGISTRANT. **Two tiers:** **(a) VERIFIED** — `meetingmindsdubai.com` (real mailboxes): created **org-null** at registration + sent a **verify-email link** ([src/lib/email-verification.ts](src/lib/email-verification.ts) → [/verify-email](src/app/verify-email/page.tsx) → `POST /api/auth/verify-email`); clicking it sets `User.emailVerified` **and** attaches the org. Until then they're a normal external registrant (registration works; verification only unlocks internal/org status). **(b) TRUSTED** — `meetingmindsexperts.com` / `meetingmindsgroup.com` (temp accounts, addresses may not be real mailboxes): org attached **immediately, no verification**; admins delete them from Settings → Users when done. An admin **invite/promote** is a trusted human action and works regardless of verification — the gate only governs the *automatic* org-attach at registration. So an internal person is org-bound from the start and can later be **promoted** to a team role (`POST /api/organization/users` updates an existing org-independent — or org-bound non-team — account's org + role in place, keeping its password + registrations) instead of being blocked by the global email-uniqueness check. A *different* org's user is still refused. `/my-registration` is session-scoped (not role-gated), so a promoted staff member keeps access to their own registrations.

### Restricted Role Enforcement (3-layer, applies to REVIEWER, SUBMITTER, and REGISTRANT)
1. **API Layer:** `denyReviewer(session)` guard on all POST/PUT/DELETE handlers (except abstract operations and `/api/registrant/registrations` self-edit) returns 403 for REVIEWER, SUBMITTER, and REGISTRANT
2. **Middleware Layer:** `src/proxy.ts` (Next.js middleware; renamed from `middleware.ts` in Next 16.1) redirects REVIEWER/SUBMITTER from non-abstract event routes; REGISTRANT is redirected to `/my-registration` from all dashboard routes
3. **UI Layer:** Write-action buttons hidden; a REGISTRANT's sidebar lists only its own portal pages (My events, My certificates; since Nov 9, 2026, before which it had none); header shows "My portal" for all three (Nov 9, 2026: one person can review on one event and submit to another)

### Event Scoping
- `buildEventAccessWhere(session.user)` from `src/lib/event-access.ts` scopes event queries by role
- Admins/Organizers see all org events
- Reviewers see only events where their userId is in `event.settings.reviewerUserIds` (no org filter)
- **ONSITE** sees only events where they hold an `EventStaffAssignment` row (since Oct 6, 2026; the `event.settings.onsiteUserIds` JSON it replaced is no longer read or written) (org-bound AND assigned — the per-event registration-desk model). Every ONSITE-reachable desk route (registrations list/create, detail PUT, check-in, badge, payments) routes its event lookup through `buildEventAccessWhere`, so it's assignment-gated, not just org-gated.
- Submitters see only events where they have a linked Speaker record (`speakers.some.userId`)
- Registrants see only events where they have a linked Registration record (`registrations.some.userId`)

### Reviewer Assignment
- Reviewers are assigned per-event via `Event.settings.reviewerUserIds` (JSON array of User IDs)
- `Speaker.userId` (nullable FK) links speakers to User accounts
- The Reviewers page lets admins add reviewers via two methods: pick from speakers, or invite by email
- **ONE reviewer email (Nov 10, 2026)**: the event's `reviewer-invitation` template, sent only by hand, and since Nov 19, 2026 always from the email dialog (`BulkEmailDialog`, its Reviewer Invitation type), so it can be previewed first: Send invitation on a row, on ticked rows or to all on the Reviewers page, and the Reviewers card on Communications. The dialog sends through `reviewers/send-invitations` (`reviewerIds` names one or some of the pool, never anyone off it; the dialog's CC, BCC and attachments ride along on every invitation, a new reviewer's set-password link included (owner, Nov 19, 2026: "CC is for documenting and BCC is internal"; the review had rated it HIGH, the owner accepted it, the dialog warns); it sends for 30 seconds per request and the client carries on from `nextAfter`; everyone chosen is emailed, nothing records who was emailed before), which calls `sendReviewerInvitation` in `abstract-reviewer-notify.ts`. Preview comes from `previewReviewerInvitation` in the same file, the sender's own render, and mints no link: one reviewer's own copy, or a new reviewer's copy for a send to several. `reviewers/[reviewerId]/resend-invitation` is kept for API clients; no screen calls it. Adding a reviewer sends nothing and assigning an abstract sends nothing: My Reviews shows a reviewer what they hold. The `reviewer-assignment` and `reviewer-pool-invitation` templates and "Send assignments" are gone (`RETIRED_SYSTEM_TEMPLATE_SLUGS`: their saved rows are kept and hidden; the `notifiedAt` / `notifyClaim*` columns on `AbstractReviewer` are unread). Removing a reviewer deletes their assignments on the event first, then takes them off the pool (submitted reviews are kept). An abstract's own author cannot be newly assigned (`OWN_ABSTRACT`)
- **Bulk status and type (Nov 19, 2026)**: Set status or type on the Abstracts page's ticked rows (`POST abstracts/bulk-update`, key `abstracts.update` as for one abstract). `bulkUpdateAbstracts` in `abstract-service.ts` adds no rule: each status change IS `changeAbstractStatus` (the review-count gate, the override, withdrawn is final, the claim, the audit row), and what it refuses is skipped and named. **Never write a second status rule there.** A type given with a status rides in the same claim (`presentationType` on `changeAbstractStatus`), so a refused status leaves the type alone. Authors are emailed only with `notifyAuthors: true` (owner: decisions are applied first and announced from Communications); `notify: false` is what skips the email. `notifyAbstractStatusChange` ANSWERS what became of the email (`sent`, `failed`, `no-recipient`) and never throws: **never read "it did not throw" as sent**. It works about 25 seconds per request and answers `remaining`, which the page sends again
- **Bulk assignment (Nov 12, 2026)**: the Abstracts page assigns many (abstract, reviewer) pairs at once, from ticked rows, pasted abstract numbers, or a pasted sheet of "abstract number, reviewer name" (`src/lib/abstract-reviewer-sheet.ts` reads it and matches a NAME to the pool only when exactly one person fits). `assignReviewersBulk` / `unassignReviewersBulk` in `abstract-service.ts` ask the same pair rule as the single assign, `reviewerAssignmentRefusal`: **never write the reviewable-status or own-abstract check a second time**. Bulk takes people on the pool only, never changes an existing assignment's role or flag, and bulk remove never takes an assignment with a submitted review
- New reviewer accounts are created with `organizationId: null`. What differs per reviewer in the one email is `{{portalAccess}}`, written by the system (`src/lib/reviewer-portal-access.ts`): an account with no password yet gets a freshly minted set-password link (10 days; the link it held is withdrawn only after the email is out, so a refused send costs nothing) plus the portal button, one that can sign in gets the portal button only. **"Can this reviewer already sign in" is `reviewerAccountIsSetUp()` in `abstract-reviewer-access.ts`, never `emailVerified` alone**: a registrant has a password and no `emailVerified`, and a set-password link would replace it; it is true for every role but REVIEWER, so a staff account on a pool is never mailed one. A reviewer's title and additional email come from their speaker record on the event (`reviewerSpeakerRecords`): the additional email is copied on the invitation, the set-password link included (owner), while the account stays on the main address. **A reviewer invitation is never a bulk email** (`bulkTemplateSlugFor("invitation", "reviewers")` is null, or it would fall through to the speaker invitation): the dialog offers it and sends it through its own sender, never `executeBulkEmail`, and it cannot be scheduled (the set-password link is minted as it is sent)

### Submitter Registration
- Submitters self-register via `/e/[slug]/register` (public page, no auth)
- Registration creates User (role=SUBMITTER, organizationId=null) + finds-or-creates Speaker linked to event
- After login, submitters see only the event they registered for, with access to Abstracts only
- Submitters can submit abstracts (auto-linked to their speaker record), edit own abstracts (DRAFT/SUBMITTED/REVISION_REQUESTED), and view review feedback

### Registrant Registration
- Registrants create an account during public registration at `/e/[slug]/register/[category]` (2-step form: email+password → personal details)
- Registration creates User (role=REGISTRANT, organizationId=null) and links Registration via `Registration.userId`
- Existing unlinked registrations by the same email are auto-linked to the new user account
- After login, registrants see only `/my-registration` portal with their registration details, edit form, and payment status
- If a registrant later registers as a submitter, their role can upgrade from REGISTRANT to SUBMITTER
- Self-edit API at `/api/registrant/registrations` (GET for list, PUT for attendee detail updates with ownership verification)

## Code Conventions

0. **After every code change:** Run `npm run lint` and `npx tsc --noEmit`. Fix ALL errors and warnings before considering a task complete. Do not skip this step.

1. **API Routes:** Use Promise.all for parallel queries, validate with Zod
2. **Error Handling:** Use try/catch with apiLogger for errors
3. **Auth:** All dashboard routes require authentication via `auth()`
4. **Auth Guards:** Every API route calls `requirePermission(session, key, { route, eventId })` and finds its event with `findGatedEvent(gate, ...)`; never a role check (the role predicates were deleted in custom roles Phase 6)
5. **Forms:** Use react-hook-form with Zod validation
6. **Toasts:** Use sonner for notifications
7. **State:** Use React Query for server state, local useState for UI state
8. **Data Fetching:** Use hooks from `src/hooks/use-api.ts` for client-side data
9. **Guard clauses, not nested `if`s:** Prefer early returns — flatten `if (cond) { …body… }` into `if (!cond) return; …body…` so the happy path reads un-indented. Keep to ~one level of nesting; when a branch grows its own sub-branches, extract it into its own function (e.g. the cert worker's reissue branch → `processReissueRun`). Prefer a small guard-clause helper over a nested ternary (e.g. `cohortTagFilter`). JSX conditional rendering (`cond ? <A/> : <B/>`) is exempt.
10. **Log every failure path:** No silent `400/403/404/409/429/500`s or `.catch(()=>{})`. Every `safeParse`→400 logs the field errors; every rejection returned as an error-value is logged at the route boundary with its code. Errors log at `error`, business rejections at `warn`, successes at `info`. Logging is a hard requirement.

## Performance Optimization

### API Routes
- **Parallel queries:** Use `Promise.all()` for independent database calls
  ```typescript
  const [session, event, tickets] = await Promise.all([
    auth(),
    db.event.findFirst({ where: { id } }),
    db.ticketType.findMany({ where: { eventId: id } })
  ]);
  ```
- **Select only needed fields:** Use Prisma `select` instead of returning full objects
  ```typescript
  db.event.findFirst({
    where: { id },
    select: { id: true, name: true, status: true }  // Not the entire record
  });
  ```
- **Cache headers:** Add appropriate cache headers for public endpoints
  ```typescript
  response.headers.set("Cache-Control", "private, max-age=0, stale-while-revalidate=30");
  ```

### Database
- Use indexes for frequently queried fields (already defined in schema)
- Composite indexes on `Registration` for common query patterns: `[eventId, status]` and `[eventId, ticketTypeId]`
- Avoid N+1 queries - use `include` for related data in single query
- Use `findFirst` instead of `findUnique` when filtering by non-unique fields
- Don't add explicit `@@index` on fields that already have `@unique` (unique creates an implicit index)
- **Event existence checks:** Always use `select: { id: true }` when the event lookup only validates access (don't fetch full event objects)
- **Parallelize independent queries:** Event lookup + entity lookup should use `Promise.all()` when they don't depend on each other

### Server Pages
- **Parallelize `params` + `auth()`:** Always use `Promise.all([params, auth()])` in server page functions
- **Parallelize independent DB queries:** When a page needs both an event and related data (e.g., speakers), fetch them in parallel with `Promise.all` after auth
- **Use `select` over `include`:** Server pages should use Prisma `select` to fetch only columns rendered in the template, not full objects

### Frontend
- Use `Suspense` boundaries for loading states
- Lazy load heavy components with `dynamic()` imports
- Minimize client-side state; prefer server components where possible

### Build & Module Optimization

The project uses several optimizations to reduce module load times:

**Next.js Config** (`next.config.ts`):
- `optimizePackageImports` - Tree-shakes large packages like `lucide-react` (44MB), Radix UI, and `@tiptap/*`
- `serverExternalPackages` - Excludes `pdfkit` from bundling (Turbopack rewrites `__dirname` to `/ROOT/`, breaking font file resolution)
- `transpilePackages` - Better tree-shaking for `@getbrevo/brevo`
- `turbopack` - Faster builds with Next.js 16's default bundler

**Lazy Initialization Patterns**:
- **Brevo SDK** (`src/lib/email.ts`): Uses named imports instead of wildcard (`import * as brevo`), API client lazy-initialized on first use
  ```typescript
  // Good - named imports, lazy init
  import { TransactionalEmailsApi, SendSmtpEmail } from "@getbrevo/brevo";
  let apiInstance: TransactionalEmailsApi | null = null;
  function getApiInstance() { /* create on first call */ }

  // Bad - loads entire SDK at module load
  import * as brevo from "@getbrevo/brevo";
  const apiInstance = new brevo.TransactionalEmailsApi();
  ```
- **Logger** (`src/lib/logger.ts`): No synchronous file system operations at module load; pino transports handle directory creation

**Prisma Client** (`src/lib/db.ts`):
- Singleton pattern with `globalThis` caching in development only (prevents HMR connection leaks)
- In production (Vercel), each serverless function gets its own instance — no global caching needed

**Middleware** (`src/proxy.ts`, renamed from `middleware.ts` in Next 16.1):
- Matcher scoped to only dashboard routes (`/events/*`, `/dashboard/*`, `/settings/*`)
- Redirects REVIEWER and SUBMITTER from non-abstract event routes to `/events/[eventId]/abstracts`
- Public routes (`/e/*`), API routes (`/api/*`), auth pages, `/uploads/*`, and static assets skip middleware entirely

**Header Component** (`src/components/layout/header.tsx`):
- Uses React Query hooks (`useEvents`, `useEvent`) instead of manual `useEffect` fetching
- Data cached across navigation, preventing duplicate API calls

### React Query (Client-Side Caching)
Dashboard pages use React Query for client-side data caching. This provides:
- **Instant navigation:** Cached data displays immediately when returning to pages
- **Background refresh:** Data updates silently while showing cached content
- **Optimistic UI:** Mutations update cache immediately for responsive feel

**Configuration** (`src/components/providers.tsx`):
- `staleTime: 5 minutes` - Data considered fresh for 5 minutes
- `gcTime: 30 minutes` - Unused cache kept for 30 minutes
- `refetchOnWindowFocus: true` - Refresh when tab becomes active

**Using React Query hooks** (`src/hooks/use-api.ts`):
```typescript
// Fetching data (useTickets fetches registration types)
const { data: regTypes = [], isLoading, isFetching } = useTickets(eventId);

// Mutations with cache invalidation
const createRegType = useCreateTicket(eventId);
await createRegType.mutateAsync(formData);

// Manual cache invalidation
const queryClient = useQueryClient();
queryClient.invalidateQueries({ queryKey: queryKeys.tickets(eventId) });
```

**Available hooks:**
- `useTickets`, `useCreateTicket`, `useUpdateTicket`, `useDeleteTicket` (for registration types)
- `useRegistrations`, `useSpeakers`, `useImportRegistrationsToSpeakers`, `useSessions`, `useTracks`
- `useAbstracts`, `useHotels`, `useAccommodations`
- `useEventMedia`, `useUploadEventMedia`, `useDeleteEventMedia` (event-scoped media library)
- `useReviewers`, `useAddReviewer`, `useRemoveReviewer`
- `useEvents`, `useEvent`
- `useMedia`, `useUploadMedia`, `useDeleteMedia` (media library)
- `useSendCompletionEmails` (bulk send completion tokens to CSV-imported registrants)

## Recent Features

The last few things that landed, as one-liners — enough to orient, no more. **The
full history is in [CHANGELOG.md](CHANGELOG.md)**, newest first; read it when a task
actually touches that history, not by default.

- **Certificate assignments** (Nov 11): who receives a certificate is the people assigned it, not a tag. The Certificates page's Recipients tab is the one place for it: everyone at the event with a cell per certificate, search and filters, assign or remove (also from Registrations, Speakers or a pasted list of emails), CSV export; survey auto-issue no longer depends on the order of assigning and answering. Reference: `docs/CERTIFICATES.md`
- **Public catalogue and event pages** (Nov 4): `/catalogue` (opt-in per event: Settings, Registration, "Show in the event catalogue"), topic pages per specialty and country, `/e/{slug}` as a server-rendered event page instead of a redirect into the form, plus robots.txt, sitemap.xml, llms.txt and JSON-LD for search engines and AI assistants. Guide: `docs/PUBLIC_CATALOGUE_SEO.md`
- **My portal** (Nov 4, journey Nov 9): `/my-registration` lists every event as a journey (registered, payment, check-in, survey with a Take survey button, certificate), plus My certificates and My abstracts under it, in a sidebar every attendee account now has; each event's own page stays the place to view, edit and pay. Plan: `docs/MY_PORTAL_PLAN.md`
- **Shared views** (Sep 29): read-only secret links at `/e/<slug>/shared/<token>`: one per event for abstracts and for session proposals, up to 10 named registration views for staff. The organiser picks statuses, filters and fields; contact details are off by default and confirmed; amounts and reviews can never be shown. Plans: `docs/SUBMISSION_SHARE_PLAN.md`, `docs/REGISTRATION_SHARE_PLAN.md`
- **Approval chains** (Sep 28): a named spend-request chain (2 to 4 people, final approver last, with a stand-in) and a budget approver with a backup, set by the super admin, who never approves; approving then signing off is allowed and flagged, not blocked

**Keep this list short.** A new entry goes in [CHANGELOG.md](CHANGELOG.md), not here.
If this section is growing past a handful of bullets it is drifting back into being a
changelog — which is what made this file 1.2 MB and cost ~274,000 tokens of context on
every session before anyone typed a word. Durable rules belong in
[AGENTS.md](AGENTS.md); this file is orientation.

## Current Mode

**Single Organization Mode** (multi-org support planned for later):
- Staff accounts are made only by invitation. An attendee may create an account at `/signup` (Nov 9, 2026; `/register` redirects there): the public registration form's questions, an unticked marketing box, and email confirmation before it can sign in (`AccountProfile.signedUpAt` is the marker; `docs/ACCOUNT_SIGNUP_PLAN.md`)
- Team members (Admin/Organizer) must be invited by an admin via Settings → Users
- Reviewers are org-independent (`User.organizationId = null`) — invited per-event via the Reviewers page
- Submitters are org-independent (`User.organizationId = null`) — self-register per event via `/e/[slug]/register`
- Registrants are org-independent (`User.organizationId = null`) — create accounts during public event registration, see only `/my-registration` portal
- Public event registration is open to all at `/e/[event-slug]`

- **Zoom integration** — Fully decoupled, optional Zoom module for live meetings, webinars, and webinar series linked to event sessions; `ZoomMeeting` Prisma model with 1:1 relation to `EventSession`; `src/lib/zoom/` server module (OAuth client with in-memory token cache + debug-level cache hit logging, meetings/webinars CRUD with per-operation logging, org-aware JWT signature generation with dev/prod SDK mode); all credentials stored AES-256-GCM encrypted per-org in `Organization.settings.zoom` — Server-to-Server OAuth (accountId, clientId, clientSecret) + General App SDK with separate Dev and Prod keys (sdkKeyDev/sdkSecretDev, sdkKeyProd/sdkSecretProd, sdkMode toggle) — no env vars needed; secrets optional on update (existing encrypted values preserved if left blank); per-event toggle via `Event.settings.zoom.enabled`; 7 API routes (credentials CRUD with dev/prod SDK, test connection, event settings, session meeting CRUD with startUrl/passcode, panelist sync with rate limit, public join with org-aware signature, public session detail with event branding + speakers); branded public session landing page at `/e/[slug]/session/[sessionId]` with event banner, session details, speaker photos/bios sidebar, Live/Upcoming/Ended badges, prominent "Join Meeting" CTA opening Zoom web client, meeting details card; DRAFT events allowed for testing; session edit dialog shows "Start as Host" (opens Zoom as host), "Attendee Join Link", "Copy Link", "Open Embed Page", meeting ID + passcode; `ZoomSessionBadge` on session cards in calendar tooltip + session list; rate limiting on all Zoom endpoints (create 30/hr, join 60/hr, credentials 10/hr, panelists 30/hr) with `apiLogger.warn` on every rejection; full logging coverage: `zoom:creating-meeting`, `zoom:api-call` (with durationMs), `zoom:api-error` (with zoomErrorCode), `zoom:token-cache-hit`, `zoom:oauth-token-refreshed`, `zoom:join-via-sdk`/`zoom:join-via-url`, `zoom:panelists-synced`, `zoom:credentials-saved`; performance: OAuth token cache with 5-min pre-expiry, Promise.all on all parallel queries, Prisma select everywhere, no N+1 patterns; `@zoom/meetingsdk@^6.0.0` in `serverExternalPackages`; **Component View (in-page embed) works under React 19** via `src/components/zoom/zoom-web-embed.tsx` — but NOT by npm-importing `@zoom/meetingsdk/embedded` (that UMD externalizes React + uses React-18 `ReactCurrentOwner`, which React 19 removed → crash). It loads the SDK + its own React 18 from Zoom's CDN as isolated globals via `src/lib/zoom/load-embedded-sdk.ts` (`NEXT_PUBLIC_ZOOM_EMBED_LOADER=cdn` default; `npm` flip-back for when Zoom ships React-19 support). See the June 23 "Zoom embed React-19 crash fixed via CDN loader" entry above. The iframe fallback `src/components/zoom/zoom-embed.tsx` (pointing at `zoom.us/wc/join/`) is still preserved as a belt-and-braces escape hatch but not imported by default; Client View (`@zoom/meetingsdk` top-level entry, non-embedded) remains blocked because it mounts into the host fiber tree; supports Meeting (interactive, 1K), Webinar (broadcast, 10K), Webinar Series (recurring, type 9); migration `20260408000000_add_speaker_accommodation_and_zoom`; docs at `docs/ZOOM_INTEGRATION.html`

- **Live streaming (MediaMTX)** — Self-hosted RTMP→HLS media server, the **second live-video path** alongside the Zoom SDK embed. **Why it exists:** the `ZoomWebEmbed` path makes every viewer a Zoom meeting participant (counts against the org's Zoom capacity/seat limits, heavier client, interactive). For a large broadcast-only audience that just needs to *watch*, that's the wrong tool — so a session can instead enable one-way live streaming where the host pushes a **single** RTMP feed and unlimited attendees watch a one-way HLS stream at near-zero marginal cost, no Zoom seat per viewer. **What it is:** `bluenviron/mediamtx` (open-source single-binary media server: RTMP/HLS/WebRTC/RTSP) running as the `ea-sys-mediamtx` Docker container on the same EC2 box (NOT on Zoom's infra — note this contradicts an outdated line in `docs/ZOOM_INTEGRATION.html` that says all streaming runs on Zoom; that's true only for the embed path). **Flow:** session with `ZoomMeeting.liveStreamEnabled` + `streamKey` → host streams to `rtmp://{host}:1935/live/` with the stream key (via Zoom's "Stream to Custom Live Streaming Service" or OBS) → MediaMTX ingests on :1935, remuxes to HLS (mpegts, 7×4s segments: 4s because a mid-stream change from 2s froze iOS players on Nov 5, 2026; see [mediamtx.yml](mediamtx.yml)) → nginx proxies `/stream/` → MediaMTX :8888 → CloudFront (since Nov 9, 2026, `HLS_CDN_BASE`; [docs/HLS_CDN_PLAN.md](docs/HLS_CDN_PLAN.md)) → public [LivePlayer](src/components/zoom/live-player.tsx) plays `{HLS_CDN_BASE}/stream/live/{streamKey}/index.m3u8`, falling back to the box once. **Status:** [stream-status route](src/app/api/public/events/%5Bslug%5D/sessions/%5BsessionId%5D/stream-status/route.ts) (public, 360/hr per IP) probes the MediaMTX HLS endpoint (`MEDIAMTX_HLS_URL` env, defaults `http://localhost:8888`) to detect live/idle/ended and flips `ZoomMeeting.streamStatus` (IDLE→ACTIVE→ENDED); the player polls it. Only RTMP and HLS listen (RTSP/WebRTC/SRT off, HLS published on 127.0.0.1 only) and every publish is checked by `POST /api/webhooks/mediamtx-auth` against an HMAC password, since the Nov 5, 2026 security review: the viewer's HLS URL contains the key, so the key alone must never authorise a publish. Admin sees RTMP URL / stream key / HLS URL / attendee page in the `StreamingInfoCard` on the session Zoom form. The nginx `/stream/` → `:8888` proxy is in `deploy/nginx.conf`, which since Sep 24, 2026 is the live box file itself (see `deploy/NGINX.md`). Schema fields on `ZoomMeeting`: `liveStreamEnabled`, `streamKey`, `streamStatus`. Docs at `docs/LIVE_STREAMING.md` / `.html`.

## Logging

Pino-based structured JSON logging with three output modes:

- **Development**: Pretty-print to console + JSON to `logs/app.log` and `logs/error.log`
- **Vercel (production)**: stdout (Vercel's built-in logs) + database (`SystemLog` table) for the `/logs` web viewer
- **EC2/Docker (production)**: stdout + `logs/app.log` + `logs/error.log` + **warn+error → `SystemLog` table** (Aug 4, 2026 — the DB stream was historically Vercel-only, so on the EC2 box the table was NEVER written and everything reading it — the `/admin/infra` "Error rate" + "Abuse & auth" cards, the `/logs` database source — showed zero forever). warn+ only (no info flood); kept: the `log-archive` job (1st of the month) moves each month older than the previous one to `logs/archive/` (copied nightly to the DR bucket) and deletes those rows; nothing else deletes them (`system-log-prune`, the 30-day sweep, was retired Nov 16, 2026: it ran first, so no month after August 2026 was ever archived); both web AND worker containers write it.

### Log Viewer (`/logs`)
- SUPER_ADMIN-only web UI at `/logs` with retro terminal theme
- Sources: **Database** (default), **File**, and **CloudWatch** (containers, app log, nginx errors) through Logs Insights. The old **Docker** source is gone (W0-3, Nov 9, 2026): it needed the host Docker socket in the web containers, which made them root-equivalent on the box. When the app itself is down, use `npm run prod:diagnose` from a laptop (infra/cloudwatch/README.md §"App not loading")
- Filters: level (error/warn/info), time range (10m to all), search text
- Auto-refresh (configurable interval), export filtered or all logs to text file
- **Download All** — fetches all logs from current source and exports
- **Clear Logs** — deletes database logs for selected timeframe (database source only); DELETE endpoint at `/api/logs`
- **Over MCP, for the operator only** (Nov 13, 2026): `get_system_log_summary` gives the same table as a summary (message names, counts, times, true totals) to an assistant the operator connects. Asked with `accounts: true` (Dec 3, 2026) it also counts the password resets and account sign-ups in the window, from the database and on the privileged lane (`operator-account-activity.ts`): the log holds only what went wrong, the counts say how much happened. Numbers only. The Admin, Infra page shows the same counts for the last 24 hours on a card under Abuse & auth, in the operator's view only (`accounts` in the snapshot; `readAccountActivityAsOperator`, which has no caller check of its own: only `aws-ops.ts` may call it, and only for the platform scope, which the Infra route sets after `canActAsPlatformOperator` and the worker's daily digest sets as a system caller). Behind the same wall as this page (`canActAsPlatformOperator`), listed only for the operator's own sign-in and never for an API key, and deliberately outside the shared tool registry: `src/lib/agent/operator-log-tool.ts`. **Never move it into `registerAllMcpTools` or give it a permission key** (the log table has no organisation column), and **never let it return text from a log line**: anyone on the internet can write that text and the reader holds write tools; an example is identifiers, numbers and codes only

### Database Logging (Vercel)
- `SystemLog` model stores log entries in PostgreSQL (level, module, message, timestamp)
- Pino writes to a custom `Writable` stream that buffers entries and batch-inserts every 2s or 20 entries
- Debug-level logs are skipped to reduce DB load
- Lazy Prisma import to avoid circular dependency (`db.ts` → `logger.ts`)

### Logger Modules
- `apiLogger` — API route logging
- `authLogger` — Authentication events
- `dbLogger` — Database operations
- `eventLogger` — Event-related operations

### Coverage
- All API route catch blocks log via `apiLogger`
- Middleware logs CSRF rejections, size limit violations, restricted role redirects
- Auth JWT callback logs DB lookup failures
- Server pages log DB query failures before re-throwing
- File upload handler logs path traversal attempts and read errors
- CSV import logs validation errors

View file logs: `tail -f logs/app.log`

## Documentation

One line each: what the document is, and when to read it. **The document itself is the
detail; the CODE is the truth.** A status word here ("BUILT", "PLANNED") describes the
DOCUMENT as written, not the current state of the system, so check `src/` before relying
on it. Until September 2026 this section carried ~43 KB of per-document summaries, which
were a second copy of each document and had drifted from both the docs and the code.

- `AGENTS.md` (repo root) - The invariants file (July 14, 2026). Short, durable orientation for *any* AI coding agent — the cross-tool convention (Codex / Cursor / Copilot / Zed auto-load a root-level `AGENTS.md`).
- `docs/DOMAIN_MAP.html` - The context-reload index (July 13, 2026). Read this FIRST when touching an unfamiliar domain.
- `docs/ROADMAP_OVERVIEW.html` - The product roadmap shared with leadership (Nov 6, 2026): every module's status, now/next/later, the decisions waiting on someone, key dates. Plain words, no engineering detail; `docs/ROADMAP.md` stays the engineering backlog. **Keep it current:** when a module ships, changes status or a decision is made, update its card, the board, the summary counts and the "As of" date in the same change; before it is shared, re-read each card's "In production" figure from prod (`npm run prod:psql`, read-only). A status says what production shows, not what the code can do: a module released but unused is "Live, not used yet".
- `docs/BUDGET_PROCUREMENT_MODULE.html` - Budget & Procurement Module spec, rev. 3.6 (Sep 10, 2026). This is the SPEC; the MODULE IS BUILT AND LIVE IN PRODUCTION (since Sep 14, 2026, gated by `PROCUREMENT_MODULE_ENABLED`).
- `docs/BUDGET_PROCUREMENT_BUILD_PLAN.md` - Budget & Procurement build plan (Sep 10, 2026). This is the PLAN; the module shipped from Sep 14, 2026 onward.
- `docs/SPEND_REQUEST_E2E_VERIFICATION.html` - The spend request walkthrough, screen by screen (re-captured Sep 24, 2026 on the current build, 97 screens): budgets, suppliers, requests, orders, receiving, cancelling, currencies, close-out, the slow-approver reminders and the PO PDF. `SPEND_REQUESTS_WALKTHROUGH.html` is now a pointer to it.
- `docs/CRM_STATUS.html` - CRM live status board (July 14, 2026). The page to read — and to KEEP CURRENT — for anything CRM.
- `src/crm/README.md` - The CRM module developer entry point. The file to read before touching anything under `src/crm/`: scope (what's in/out of v1), the code layout.
- `docs/CRM_MODULE_PLAN.md` - CRM module assessment + implementation blueprint — IN BUILD (un-parked July 14, 2026; was PARKED July 13).
- `docs/FROM_SCRATCH_REBUILD.md` - Full production-box rebuild runbook (July 13, 2026). The ordered checklist for standing up a replacement EC2 from nothing: IAM role (all 3 inline policy JSONs snapshotted), SG ports (incl. the oft-forgotten 1935 RTMP).
- `deploy/NGINX.md` - The ONE nginx site config (`deploy/nginx.conf` = the live box file, Sep 24, 2026) and how to change it: edit the box, `nginx -t`, reload, `npm run nginx:drift` (read-only SSM diff), copy into the repo. Also the pending nginx-owns-compression step.
- `docs/INCIDENTS.md` - Incident log & outage post-mortems (INC-001: on-box `docker build` froze the swapless t3.large) + a reusable "how to diagnose a frozen box" appendix.
- `docs/CI_PIPELINE.html` - CI/CD pipeline reference + GitHub-VM capacity menu (July 22, 2026). The post-split `deploy.yml` shape (parallel `checks`/`tests`/`build` → `build-push` → `deploy`; non-gating `tenancy` + `sourcemaps` beside).
- `docs/REPO_PRIVATE_RUNBOOK.md` - Making the GitHub repository private (Nov 25, 2026). NOT DONE: the order to do it in (the server's read-only deploy key and one proven deploy, a rehearsal of the pipeline on a private repository's smaller build machine, the standby's token, a payment method for builds, the fork, then the switch) and what changes (deploys fetch from GitHub; builds get 2 CPUs and 8 GB instead of 4 and 16 and are paid, about 40 dollars a month; secret scanning ends for a personal account's private repository).
- `docs/ROLLBACK.md` - Rollback runbook (July 10, 2026; code path DRILLED on prod July 14, 2026 — it works).
- `docs/DDOS_RESPONSE_PLAN.md` - DDoS incident runbook (Aug 3, 2026) — the *during-the-incident* half of the security posture (AWS_OPERATIONS §4 is the static half): the 4-scenario triage table (organic rush vs few-IP abuse vs distributed L7 vs volumetric —…
- `docs/AWS_OPERATIONS.md` - Master AWS CLI runbook — daily ops (SSM access, instance health, CloudWatch logs, SES, S3) + performance troubleshooting (CPU/memory/disk spikes, the t3 CPU-credit-throttle trap, which-container triage, DB pool exhaustion.
- `infra/dr/README.md` - Disaster-recovery deep runbook (Singapore break-glass box, surgical recovery, promotion/return)
- `infra/cloudwatch/README.md` - CloudWatch agent setup + Insights queries + alarm pipeline
- `docs/runbook-ses.md` - SES email runbook (sender verification, DMARC, bounce triage)
- `docs/DEVELOPMENT_STATUS.md` - Feature status and roadmap
- `docs/CODEBASE_SIZE_BY_DOMAIN.md` - Route and file counts per domain (Sep 8, 2026). Derived from the tree (345 API route files, ~1,070 source files at `ded1c939`), bucketed into the domain map's domains with the first-match caveat stated.
- `docs/DEPENDENCY_LOG.md` - Dependency log (Sep 7, 2026). Every dependency change that reached `main`, newest first: what moved, why, the exposure reasoning for security bumps, how it was verified (each entry names the e2e baseline it was diffed against.
- `docs/PLATFORM_DECISIONS.md` - The 8-item pre-platform decision round (Aug 4, 2026) — the single revisit point for what remains before the platform instance can launch.
- `docs/MULTI_TENANCY.md` - Forward-looking multi-tenant / white-label SaaS reference (NOT shipped: EA-SYS is single-org today). §0: direction since Nov 18, 2026 is ONE instance for everyone, in small steps (the road is in ROADMAP, "One instance for everyone"); the July 22 two-silo record below it is kept as history.
- `docs/MULTI_TENANCY_IMPACT.md` - Codebase-grounded Impact & Blast-Radius assessment (companion to MULTI_TENANCY.md; June 24, 2026, from a 3-lens read-only audit; §7/§8 recast July 22.
- `docs/RSVP.md` - Dinner RSVP feature (2026-07-08). Per-dinner RSVP with a personalized token link covering all the event's dinners; organizer console (manage dinners, import from Registrations/Speakers, roster + per-night headcount tiles + CSV.
- `docs/TRAVEL_GRANT.md` - Travel Grant reference (2026-08-25) — PARTIALLY BUILT. An abstract author based OUTSIDE the UAE is offered a travel grant.
- `docs/TRAVEL_GRANT_PLAN.md` - Travel Grant plan + decision record (2026-08-25). The nine locked owner decisions (D1 eligibility-and-interest only with nothing financial · D2 one record per person per event · D3 a block in the existing confirmation email…
- `docs/TRAVEL_GRANT_COUNTRIES_PLAN.md` - Making the exempt country configurable — PLANNED, NOT BUILT (2026-08-25). `classifyResidency()` has the UAE hard-coded, which is a customer's geography baked into a shared feature and wrong for every tenant except MM Group —…
- `docs/COMMITTEE_MEMBERS.md` - Design decision record: how committee members are modeled (2026-07-08). Committee = a tag (`committee` + optional `committee-organizing`/`committee-scientific`).
- `docs/GROUP_REGISTRATION_PLAN.md` - Group registration blueprint — PLANNED, NOT BUILT (July 30, 2026; refreshed Aug 6, 2026 against the post-tenancy-sweep codebase — owner: "refresh the plan, hold the build").
- `docs/MULTI_CURRENCY_PLAN.md` - Pricing in USD / AED / EUR, currency set at the EVENT level: PLANNED, NOT BUILT (Aug 12, 2026).
- `docs/HR_MODULE_PLAN.md` - HR module (attendance + UAE leave tracker): the PLAN. The MODULE IS BUILT (Aug 27, 2026; `src/hr/`, `/api/hr/*`, gated by `HR_MODULE_ENABLED`).
- `docs/PER_TYPE_DOCUMENT_UPLOAD_PLAN.md` - Organizer ticks a box per registration type to demand a supporting document — BUILT Aug 13, 2026 (planned + shipped same day; header records 3 deviations from the plan and why).
- `docs/ORG_FIELDS_PLAN.md` - Person fields owned by the organisation (Nov 13, 2026). PLANNED, NOT BUILT. Role, Specialty and Title get their label and answer list from the organisation, an event uses a field or not, admins and organisers edit them, and a field follows the person everywhere; then fields a tenant creates. Section 1 holds the owner decisions, section 2 the inventory of medical fields, section 8 what is open. Step 0 is `docs/ATTENDEE_FIELDS_REFACTOR_PLAN.md`.
- `docs/EMAIL_TOKEN_MAP_PLAN.md` - Email tokens, one map per audience (Nov 27, 2026). BUILT (steps 0 to 3, and typed emails): the record of why the token map exists, what each step did, what the before-and-after recordings proved, and what the reviews found. The rule itself is in Key Files (`src/lib/email-token-map.ts`).
- `docs/SPONSOR_ATTRIBUTION_PLAN.md` - Sponsors, their promo codes, and reporting what they brought. PHASE 1 SHIPPED Sep 2, 2026 (`529e490a`); phases 2 and 3 not started, see [ROADMAP](docs/ROADMAP.md) §"Sponsor attribution".
- `docs/MULTI_SURVEY_PLAN.md` - Several surveys per event, one of them the certificate (CME) survey, reserved and locked: BUILT Oct 6, 2026 (steps 1 to 5: Survey table, builder, per-survey links, the end-of-webinar popup, the thank-you email link). §13 holds the owner decisions, §14 what was built.
- `docs/CUSTOM_ROLES_PLAN.md` - Customizable roles: permission-based access for org staff. IN BUILD (Sep 15, 2026; owner: "no longer WEBINARS and MEMBER, completely customizable"). Phase 0 COMPLETE Sep 30 (allow-lists, G1 to G9, `no-inline-role-lists.test.ts`). Phase 1 slice 1 BUILT Sep 30: `src/lib/permissions/{catalogue,system-roles,can}.ts` and the parity test; it EXTENDS the procurement roles' `PermissionSet` tables, never a second role system. Slices 2 to 4 BUILT Oct 1 (grant scopes, keys out of the cookie, `requirePermission()` and the route status matrix in `__tests__/api/route-matrix/`). Phase 2 (the route sweep) DONE Oct 5: all 18 domains swept (events, tickets and promo, sessions, speakers, abstracts and proposals, accommodation, communications, certificates, webinar, faculty extras, contacts, registrations desk, money, the remaining event routes, organisation settings and users, the CRM, HR and procurement, plus the organisation-level leftovers; 335 route files, gated by `scripts/check-permission-guards.sh`). A swept route calls `requirePermission(session, "<key>", { route, eventId })` and looks the event up through `gate.eventWhere`; never add `denyReviewer` or a role comparison back to one. The plan's "Behaviour changes so far" table lists every intended change.
- `docs/HCP_PORTAL_AND_BRAND_PLAN.md` - HCP portal, brands and addresses (Nov 10, 2026): HCPs see Meeting Minds Experts, staff MM Group; the decision record, where things stand, the open owner questions and the order of work (one sign-in door now, a separate HCP address later). Read it before touching sign-in pages, branding or domains.
- `docs/PUBLIC_CATALOGUE_SEO.md` - The public catalogue, topic pages and event page (Nov 4, 2026): how an event gets listed, where every part of the public page comes from, and what robots.txt, the sitemap, llms.txt and the JSON-LD say. The operator's guide; read it before changing anything public.
- `docs/SUBMISSION_SHARE_PLAN.md` - Shared abstracts / session proposals page (Sep 29, 2026). BUILT and deployed (`7f319d28`); the plan carries the owner rulings and the pre-build review.
- `docs/REGISTRATION_SHARE_PLAN.md` - Shared registration views for staff (Sep 29, 2026). BUILT and deployed (`4edff7bb`). Note R3: a view is a convenience, not a restriction, for staff who have their own sign-in.
- `docs/ONSITE_DESK_PLAN.md` - Onsite desk: one-step walk-ins and completing registration at the venue by QR or desk tablet (Oct 28, 2026). BUILT: step 1 (`Registration.completedAt`, the "Form not completed" filter, the completion form matching the public form), step 2 (the full-screen desk page `/events/[id]/check-in/desk`: search or scan, one-step walk-in via `POST .../registrations/walk-in`, `recordManualPayment()` in payment-service) and step 3 (Complete onsite: a 30-minute details-only link by QR or `mode=tablet`, `POST .../onsite-link`, the waiting list, Edit on the desk row). Step 6 (Nov 11, 2026): the Walk-in QR's Free tab, for an event whose rate on sale costs nothing for every registration type (`freeDeskRate` in `src/lib/desk-qr-rules.ts`; never reopens a closed rate).
- `docs/VENUE_FLOOR_PLAN_EDITOR_PLAN.md` - Venue floor plan editor and PDF export (Oct 23, 2026). IN BUILD (phases 0a to 2b built Oct 23 and 24: PDF export, plan model, editor, polish, the architectural 2D look and fixtures; two floors, Ground and Level 1, built Oct 26 (section 9); next: section 10, the exhibitor floor plan planned Oct 30: placed stands with editable numbers, the venue drawing behind the plan, one exhibitor link per event, a Conrad demo): drag, resize and turn rooms, draw walkways, choose doors, place stands, later a scaled floor plan image to trace over; the 3D venue builds whatever the 2D plan says. Revisits D10 (fixed plan). §5 holds the owner decisions.
- `docs/BUDGET_AI_PLAN.md` - Budget history, comparison and AI drafting (Sep 28, 2026). PLANNED, NOT BUILT; stage 0 waits on finance's real CSVs and definitions.
- `docs/DTCM_ETICKET_PLAN.md` - Buying Dubai DTCM codes from DET's eTicketing API inside EA-SYS, replacing the separate Laravel barcodes app (Nov 3, 2026). Steps 0 to 5 BUILT (`Event.dtcmPerformanceCode`, required while DTCM is on; the DET client in `src/lib/dtcm-eticket/` and the Settings → Integrations credentials card; each event's registration type → DET section mapping in `Event.settings.dtcm`; buying one code at the desk through `src/services/dtcm-eticket-service.ts` with a `DtcmOrder` row per attempt, from the registration sheet and since Nov 11, 2026 from the onsite desk's row (`check-in/desk-dtcm.tsx`, `src/lib/desk-dtcm.ts`; DET leads, a spare code is the alternative); the bulk run (`DtcmIssueRun`, worker job `dtcm-issue`, `src/services/dtcm-issue-run-service.ts`); reversing unused tickets; all sandbox-verified). Step 6 (retire the Laravel barcodes app) waits on one live Dubai event. §10 holds the UAT sandbox findings. `docs/DTCM.md` is how codes work today.
- `docs/ABSTRACT_PRESENTATION_TYPES_PLAN.md` - Presentation types the organiser owns (Nov 24, 2026). BUILT (all five steps, Nov 24, 2026): one list per organisation that an organiser adds to, renames and retires, each event ticking what it offers; the five built-ins keep their behaviour by key. Sections 2 and 8 hold the owner decisions, section 6 the five steps, section 5 every reader.
- `docs/ABSTRACT_AUTHOR_REGISTRATION_PLAN.md` - Abstract authors are not Faculty (Nov 19, 2026). IN BUILD: steps 1 to 6 built Nov 20, 2026 (sign-up makes a registration on the author's own type, to pay later; the Abstract and Speaker filters on Registrations; payment status, badge or cancel on ticked rows; Complimentary offered at acceptance; the Speakers page keeps authors apart; Make Faculty). Step 7 (removing the Pay Now switch) was reversed by the owner: the switch is kept. Step 8 (the authors the old sign-up put on Faculty, and the words) remains. Revokes D4 of the presenter plan. Sections 4, 5 and 5a hold the approach and the decisions.
- `docs/ROLES_AND_PERMISSIONS.md` - The per-role permission matrix (Sep 21, 2026), verified against the code and pinned by `roles-and-permissions-doc.test.ts`.
- `docs/CLAUDE_AI_AGENT_GUIDE.md` - One-page team guide to using EA-SYS from claude.ai (Sep 21, 2026), written for the events team, not developers.
- `docs/AGENT_ARCHITECTURE_REVIEW.md` - Event Agent architecture review: one agent, two doors (Sep 21, 2026); all five phases SHIPPED the same day (Phase 4, the deletion of the hand-written definitions, last).
- `docs/PROCUREMENT_ROLES_PLAN.md` - Custom roles for Budget & Procurement: BUILT Sep 16, 2026, on main (planned Sep 15; kept as the design record).
- `docs/IDENTITY_AND_ROLES.md` - Operator runbook: "one person, many hats." The two-layer identity model (event-scoped *facets* — speaker/registration/badge/abstract — stack freely by email and never duplicate.
- `docs/ZOOM_INTEGRATION.html` - Zoom SDK integration guide (architecture, setup, file list)
- `docs/ZOOM_PARALLEL_WEBINARS_PLAN.md` - Running two webinars at the same time (Nov 11, 2026). PLANNED, NOT BUILT. Every webinar is created under one Zoom user (`/users/me`), and one Webinars licence runs one webinar at a time; the plan is a second licensed user in the same Zoom account and a host chosen per webinar. Section 7 holds the owner decisions the build waits on.
- `docs/EXTERNAL_STREAM_AND_PRERECORDED_PLAN.md` - A partner streams into our webinar from their own platform, and pre-recorded webinars (Nov 12, 2026). IN BUILD (part A steps 1 to 7 built: the table, the resolver, a partner's key and its publish rule, cut the feed, the video source chosen at creation, the console's Partner stream card with its handover message, and the page attendance report with minutes watched (Nov 16, 2026); step 8, the production rehearsal, remains; the choice is offered only on a server set up for it, `partnerStreamReadiness()` in `src/lib/webinar/partner-stream-readiness.ts`; section 5 has the steps; owner steps in `docs/LIVE_STREAMING.md` §11b). The stream door, its password and the gated player exist; the key lives on our own Zoom webinar's row, so part A adds a webinar with no Zoom behind it (an `ExternalStream` row, one `session-stream.ts` every reader asks, a key that expires and can be replaced, cut the feed). Part B (on demand, or scheduled playback) follows it. Section 9 holds the owner decisions.
- `docs/PARTNER_STREAM_RECORDING_PLAN.md` - Recording a partner's stream (Nov 24, 2026). IN BUILD (steps 1 to 4 built and dark: the tables, `stream-recording-service.ts`, shipping the pieces to S3, the console's Start, Stop and Finish, the MP4 made by the worker with ffmpeg, Download, Delete and the 12 month retention; step 5's guides are written and its rehearsal waits on the owner; section 7 has the steps, section 8 the owner's exact commands). The stream server writes 6 second pieces to a small buffer folder, the worker ships each to S3 within seconds, an MP4 is made at the end for staff to download; phase 2 lets our page play the recording to attendees. Section 2 says what was read in the stream server's source and what step 0 must still prove; section 6 holds the owner decisions the build waits on.
- `docs/LOW_LATENCY_STREAM_PLAN.md` - Shorter delay on the custom stream (Nov 25, 2026). PLANNED, NOT STARTED (revised Nov 26 after an outside review): measure first, three readings (the console's delay meter splits Zoom's part from ours), then low-latency HLS in a lab over HTTPS, CloudFront tested two ways (MediaMTX says its low-latency playlists cannot be cached), a k6 load test through CloudFront, a production trial on a quiet day. Expect about 30 s to become 18 to 21 s; Zoom's own part does not change. Builds on `docs/LIVE_STREAMING.md` §14.
- `docs/WEBINAR_STREAMING.html` - Webinar streaming in plain words (Nov 5, 2026): Zoom → MediaMTX → HLS → LivePlayer, the two viewing modes, the rules (stream check, player recovery and stall watchdog, waiting room, ended rule, auto-close and overrun, thank-you timing), scale, what the logs say about stream starts and drops, and known gaps.
- `docs/WEBINAR_TROUBLESHOOTING.html` - What can go wrong with a webinar and how the webinar team fixes it (Nov 24, 2026): 101 scenarios by stage (setting up, registering and getting in, going live with our Zoom or a partner's stream and recording it, watching, during, after), each as what is seen (the exact on-screen words), why, and what to do, with the cases that need a developer marked; plus a checklist and the system's known gaps. Written for the team, not developers. **When a webinar screen or message changes, change it here too.**
- `.env.example` - Environment variable template. **NOT tracked by git** (`.gitignore` ignores `.env*`), so a fresh clone will not have it.
