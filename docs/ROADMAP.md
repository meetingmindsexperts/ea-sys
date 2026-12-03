# EA-SYS — Product Roadmap & Project Status

**Project:** EA-SYS (Event Administration System)
**Owner:** MeetingMinds Group
**Last Updated:** September 28, 2026
**Platform URL:** events.meetingmindsgroup.com

---

## One instance for everyone: the road (direction set Nov 18, 2026): started

**Direction (owner, Nov 18, 2026):** one instance for every organisation, reached in small steps over weeks, with nothing breaking on the way. No second deployment is built; production becomes the platform and MM Group is its first tenant ([MULTI_TENANCY.md](MULTI_TENANCY.md) §0). The order below is a proposal and is expected to change as steps land.

**How each step is done**

- One small change at a time: its own commit, its own gate, its own review, pushed on its own.
- A step that changes what MM Group's people see or are told is asked first.
- Anything touching lanes, policies or a policied table's writers is run under row security before it is committed: the tenancy harness, the whole product as the restricted role, and the two tenants (Acme and Globex).
- Nothing is switched on in production without a way back that has been rehearsed, and never in a week with a live event.

**Stage 0. The safety net (no product code).** The checks every later step leans on.
- The rehearsal as one command (item 4 of the section below). **Half done, Nov 18:** `npm run e2e:rls` runs the whole product under row security with one organisation (the browser suite, every route, every page, then the server log). **What a green run does not show** is listed in SANDBOX.md and item 24. **Still by hand:** the two tenants (the isolation suite, every address asked with the other tenant's ids, the registration writes). Next small step.
- What the command works around today: the e2e seed's empty organisation columns (item 2, stamped by the command's setup). Separate, and in the way of the two-tenant half: a sandbox database that cannot be updated (item 20).
- **Found by the command's first run, and not about row security: the alert path could feed itself** (item 22). Fixed Nov 18, with the owner's yes.

**Stage 1. What would go wrong the day row security is on.** Product code, each change invisible on production today: audit writes outside a lane (item 25, one route fixed, the class not swept, and the sign-in doors that would fail), reads that guard a delete (item 26: routes, jobs and helpers swept Nov 18; the services not yet proven), ~~the two prune jobs~~ and ~~the sponsor tier check~~ (items 9 and 10, fixed Nov 18), `charge.refunded` (item 11), the partner stream door (item 12), the small ones (item 13), the registration link sweep with no organisation term (item 21).

**Stage 2. The tables still outside row security.** Organization's own policy (its section below), then every table `rls-coverage.test.ts` lists as deliberately without one: decide each (a policy, or a written reason it needs none).

**Stage 3. Production made ready, row security still ignored.** Collect the detector's week (on or after Nov 23) and widen it past Event (item 17); restamp rows with no organisation (item 18); the restricted database role and the operator connection on the production database (owner steps); the policies applied to production, where they do nothing while the app connects as the owner, and `verify-tenant-isolation.ts` run against them.

**Stage 4. Row security on, for MM Group alone.** A quiet week, the switch and the way back scripted and rehearsed as ONE step (it is three settings on the web containers and the worker: the database role, `RLS_SET_LOCAL=1`, the operator connection; changing only the role blanks every page with no error, MULTI_TENANCY.md §0), then weeks of ordinary use before anything else.

**Stage 5. Accounts per organisation** ([PLATFORM_DECISIONS.md](PLATFORM_DECISIONS.md) §6), the largest single piece. **Revised Nov 19, 2026: doctors keep ONE account across the organisers of a network (Medhat and the owner); accounts per organisation now applies to staff and to an organiser outside the network. Read the box at the top of §6 before planning this stage; most of what follows is about staff.** As first written: today reviewers, submitters and registrants belong to no organisation and an email is unique across the system. MM Group's existing accounts move with it.

**Stage 6. What was built for a single organisation.** HR and the contacts sync; the single stream server; the CRM's shared reply mailbox; identifiers that are unique across the system (entry barcodes, DTCM codes, payment ids); per-organisation email sending (decided, not built); refusing an unknown address (`TENANCY_ENFORCE_HOST`); an organisation of its own for the operator.

**Stage 7. A second organisation.** Onboarding and offboarding as written steps (PLATFORM_DECISIONS §1), capacity on one server during a live event, and the first real customer.

## Email token map: what the Nov 27 reviews left (recorded Nov 27, 2026): not started

The token map (`src/lib/email-token-map.ts`, docs/EMAIL_TOKEN_MAP_PLAN.md) is built, steps 0 to 3 and typed emails. Left by its reviews, none of them a failure of a send that works:

1. **LOW: the assistant is not told which tokens a typed email may use.** `send_bulk_email`'s description (`register-mcp-tools.ts`) lists none, and the system prompt still says the system does not replace template variables. A refused attempt names the token and the reason, and costs one of the tool's 10 an hour. Fix: say in the description that tokens are replaced, name the common ones per audience from the map, and bump the package version (clients cache the tool list).
2. **LOW: `{{amount}}` is empty for a group member, a paid or a cancelled registration**, so "Your balance of  is due" reads oddly in a typed email sent to all registrations. The same rule as a saved template. A line in the send dialog when the text names `{{amount}}`, pointing at the owes-money filter, would do.
3. **LOW: a typed subject may carry a block token** (`{{paymentBlock}}` puts markup in the subject line). The map does not tell a block from a word; a flag on the block tokens and a subject-only check would.
4. **LOW: the preview of a typed email fills `{{subject}}` inside the message and the tokens of other audiences from samples unless the send dialog passes its audience** (it does; the per-person sheets do not). The per-person sends are immediate, so a refusal there arrives in the same click.
5. **LOW: an event's own saved copy of Custom Notification that never places `{{subject}}`** still has its typed subject checked, so a stray `{{x}}` typed there is refused where it used to be ignored.

From the review of `{{profileFormLink}}` (cc58509fc, Nov 27, 2026):

6. **DONE Dec 1, 2026 (the list is built in the shared speaker context and both forms are in the map). MED: a copy of the built-in Speaker Profile Form Request cannot be sent.** It also carries `{{profileFormAsks}}` (the list of what the form asks this speaker for), which only the speaker page's own send fills, so the copy is refused, and with "check its spelling", which misleads. A saved template naming only `{{profileFormLink}}` works. Fix: put `profileFormAsks` in the map for speakers and fill it in `profileFormLinkForSend` (`form-link.ts`) from `askedProfileItems`; the bulk recipient read then needs `Speaker.profileFormItems`.
7. **LOW: the profile form link never expires and cannot be withdrawn**, and it now rides on bulk sends, which carry the dialog's CC and BCC and the speaker's additional email (the dialog warns that copies include personal links, as for the agreement and RSVP links). A holder can see the speaker's name, email, photo, bio and file names, replace the photo and documents while the form is open, and add or delete presentation files after it; not download the passport. Owner's call whether a "new link" action on the speaker page is wanted.
8. **LOW: the editor accepts `{{profileFormLink}}` (and `{{honorarium}}`, and since Dec 1, 2026 `{{profileFormAsks}}` and its text form) in every built-in template sent from Communications**, eleven of them, while only the speaker ones fill it; in the others each email is refused as it is built, loudly. `BUILT_IN_BULK_TOKEN_KEYS` is one list for all of them; a per-audience list would close it.
9. **LOW: the agreement and presenter-agreement detectors have the gap the profile form link's had** (`templateUsesAgreementBlock`, `templateUsesPresenterAgreementLink`): a token typed with spaces in a typed email is not seen and renders empty. Saved templates are normalised on save. Fix: `normalizeTemplateTokens` before the test, as `templateUsesRsvpToken` and `profileFormLinkForSend` do.

From the review of `{{profileFormAsks}}` (7e65e2ddb, Dec 1, 2026):

10. **LOW: the email's list names "presentation" where the server has presentation uploads switched off.** The form drops that item when `presentationsAvailable()` is false (`speaker-form/[token]/route.ts`); the list (`buildSpeakerEmailContext`, and the speaker page's own send before it) does not, so the email asks for an item the form does not show. Production has uploads on. Fix: one helper (asked items less an unavailable presentation) for the form route, the dedicated send and the context.
11. **LOW: a block token typed into a subject line, or placed in a saved template's TEXT part, goes out as markup**: `{{profileFormAsks}}` as `<ul ...>`, as `{{presentationDetails}}` does. A copy of a built-in template is fine (its text part uses the `...Text` form). Fix: both senders pass `renderAndWrap` the text form for the subject and the text part, as the bulk pipeline does for `{{recordingBlock}}`.

## Settings reorganisation: what the Dec 3 review left (recorded Dec 3, 2026): not started

From the review of c282cb96a (Onsite Staff on the Team tab, two approval columns). All LOW; items 3 to 5 are older than the commit.

1. **An old `?tab=onsite` link opens the top of Team**, and the Onsite card is under the whole team table (no paging), so on a long team list it is below the fold. Fix: scroll to the card when the link names it.
2. **The two approval cards are tight between 1024 and about 1150 px with the sidebar open**: a level's Remove button wraps under its select. Nothing overflows (seen at 1040 px). `xl:grid-cols-2`, as the Form fields tab uses, would stack them sooner; the owner asked for two columns.
3. **The user guide calls the Team tab "Users"** in about 14 places ("Settings › Users › Add User"), beside the three that now say Team.
4. **`events.staff.assign` alone opens no page for a Base or CRM base**: the key is not in `ORG_PAGE_KEYS["/settings"]`, so a custom role holding only it is sent away from Settings; with a second Settings key the card works and the Team table above it is empty (`users.read` refused, logged on every visit).
5. **The "assigned events" warning on a role points at the Onsite card**, which takes ONSITE accounts only: a holder on another base cannot be assigned there.
6. **Session roles is a blank card for someone holding `org.settings` without `sessions.read`** (review of 023660e03; older than the move): the read is switched off (`use-session-roles.ts`), so there are no rows, no "Add a role" and no message, though the save would be accepted. Only a custom role on a Base or CRM base can be in that state. Fix: say that the list needs the programme read, or let `org.settings` read it.

## Select by IDs on the Speakers card: what the Dec 1 review left (recorded Dec 1, 2026): not started

From the review of 2a1a10dcb. All LOW; items 2 to 5 are older than the commit.

1. **A pasted list of speakers opens on "Speaker Invitation"**, the Speakers card's usual default, and the box matches every speaker record (abstract authors, declined and cancelled included). The type is the first thing in the dialog. Owner's call whether a pasted list should open on a custom email instead.
2. **A pasted list of REGISTRATIONS still defaults a scheduled send to "everyone matching the filters"**, and the paste cleared every filter, so that is the whole event. The dialog says so ("Your row selection is ignored") and the header changes to "all N registrations". It is the house rule for ticked rows; a pasted list is not one a filter can express. Fix: one line, `fixedListOnly` for a pasted list on either card. Owner's call.
3. **The build drops a space in four more sentences**: a text run that follows `{expression}` and holds an HTML entity loses its leading space. `tickets/page.tsx` (two places, "3 seatsalready sold"), `catalogue-settings-card.tsx` ("events arein the catalogue"), `csv-import-dialog.tsx` ("Update existing registrationswith"). Fix: reword without the entity or write `{" "}`, and a test that refuses the pattern.
4. **`recipientIds` has no count cap of its own** on the bulk email routes (the middleware's 1 MB body limit bounds it). Needs a direct API call; the page cannot match more ids than there are rows.
5. **The paste box splits on spaces**, so a column copied from a mail client (`Jane Doe <jane@x.com>`) reads as three lines, none found. They are listed as not found, so nothing is sent wrongly.

## Password reset confirms the address: what the Dec 3 review left (recorded Dec 3, 2026): not started

Review of 887630ae8. The HIGH (reset and invitation emails stored with their link) and the MED's restart case are fixed in the next commit. What remains:

1. **MED, the doors that read by `userId` alone.** A session a reset or invitation revoked is signed out on its next request by a mark in the server's memory (`src/lib/session-revocation.ts`). When the mark is missed (the session check's own read fails, or the request is served by another server on the same database, such as the Vercel copy) that session lives up to five more minutes. `loadRegistrantScope` and `mustConfirmEmailToReview` refuse it even then. These do not, and a reset now attaches the person's earlier records to the account: the self-edit `PUT /api/registrant/registrations`, a registration's invoices, invoice PDF, quote and barcode by id, `abstracts/my-profile` (GET and PATCH), the author's abstract routes, `submitter-context`, `buildEventAccessWhere`, and the webinar viewer doors. The fix is one helper that compares the session's version with the database, called by each (or by `requirePermission`'s linked-role path). Nothing lists the newly attached ids to such a session, so it must already know them.
2. **Owner decision: the Vercel copy.** Every in-memory guard (this mark, the sign-in throttle, the rate limits) is per server, and a second server on the same database does not share them. Decide whether the Vercel deployment should keep serving sign-in at all.
3. **Owner decision: the reviewer invitation's stored body.** Its set-password link (10 days) is stored in the event's email log like any email, readable by staff who may read that log. Left as it is because the owner already ruled that the typed CC and BCC receive the same link (Nov 19, 2026); say so if stored bodies should be different.
4. LOW. The wipe before confirming covers an account made at /signup only. An account made by the public registration form, whose maker then saved My details with the marketing box ticked, keeps those after the owner's reset (`clearUnconfirmedSignupProfile` matches `signedUpAt`).
5. LOW. A genuine /signup owner who forgot the password loses the details and consent they typed when they reset, and nothing tells them (the wipe cannot tell them from a stranger).
6. LOW, platform only. `registrant/registrations` GET, `registrant-portal.ts` and `registrant-account.ts` still call `linkConfirmedRegistrations` with no organisation, and `ownRegistrationWhere` names none: on a database with two organisations and no row security, the first My events visit attaches the other organisation's registrations on that address. Production has one organisation.
7. LOW. `scripts/confirm-proven-accounts.ts` trusts the latest reset or invitation; an admin who later promoted the account with a typed password handed to someone else is not seen (a trusted-admin path). The session callback's two new conditions are pinned by source text only, the script's `main()` is untested, and the guarded confirm has no real-database test. The confirm page no longer tells a Meeting Minds address on a team link to open the link again after a reset (the link still works and is what joins the team). A revoked session's request logs `registrant-scope:revoked-session` beside the caller's own `...:user-not-found`.

## Renaming a custom email template: what the Dec 1 review left (recorded Dec 1, 2026): not started

From the review of 66a9fc2ed (`renameCustomEmailTemplate`). All LOW.

1. **A rename that commits while the worker is setting up a send of that template fails that send.** The worker reads a row's `filters` once (`scheduled-emails-worker.ts`), then loads the template by the old slug; the row goes FAILED. The row itself was moved, so Retry works, and nothing is sent wrongly. Fix: re-read `filters` after the claim.
2. **A new or renamed template can take a slug that a waiting scheduled send still names**, left behind when its own template was deleted (delete cancels nothing), and that send then goes out with the other template's text. Older than the rename, through New template. Fix: refuse a create or rename onto a slug a PENDING or FAILED send of the event names, or cancel a template's waiting sends when it is deleted.
3. **The RSVP invitation batch resumes by slug** (`rsvp-campaigns/[campaignId]/invites/send`): a batch that died part way, a rename within its ten minutes, and a retry would mail again those already mailed. Unlikely.
4. **A screen left open on the old slug** (the send dialog, a registration or speaker sheet in another tab) is told the template "was not found or is inactive". Nothing is sent or stored.
5. **The update that follows a rename in the same PUT is not guarded**: if the template is deleted in between, the rename has happened and the request answers 500. Only an API client sends a name together with content.
6. **The assistant's `update_email_template` changes a name alone, never the slug**, and only together with a subject or body. Owner's call whether it should rename as the editor does.
7. **The email history lists a renamed template's per-person sends under two slugs** in its template filter (old and new). Bulk sends of a saved template were always logged as "bulk-template".
8. **Two custom templates can show the same name** when one's slug never matched its name (a copy, or a name set by the assistant): the rename checks the slug, not the name.

## Image resizer: what the Dec 1 review left (recorded Dec 1, 2026): not started

From the review of 4ae479ad7 (`images.remotePatterns` narrowed to our own folder on EventsAir and our own `/uploads/`). The package update (Next.js 16.4.6, which brings the fixed image library) is the real fix for what the resizer decodes; these narrow who can feed it.

1. **LOW: our own uploads still reach the resizer, and any same-origin path is accepted** (`images.localPatterns` is unset). Any signed-in account can upload a photo (500 KB; the first bytes must be JPEG, PNG or WebP) to public `/uploads/photos/`, and the sponsor research tool saves a fetched logo by its declared type, not its bytes. Fix: `localPatterns` for `/uploads/photos/**` and `/uploads/media/**` only, and check the bytes in `research_sponsor`.
2. **LOW: `**.meetingmindsgroup.com` is every subdomain at any depth and any port.** A subdomain on another platform, or a dangling DNS record, could feed the resizer. Fix: name the application's hosts one by one, `port: ""`. Decide with the one-instance work, where an organisation may get its own subdomain.
3. **LOW: `downloadExternalPhoto` keeps any address containing `.supabase.co/storage/` as it is** (`src/lib/storage.ts`, also R2-L5), and the resizer now refuses that host, so such a photo is stored and then shows broken. Fix: keep it only on the Supabase provider and only for the project's own host; otherwise copy it to our storage like any other.
4. **LOW: a hand-typed or API-written photo address on any other host is a broken picture** on the four places that resize a photo (the contact page, the public session page, the panelists card, the speakers preview); in `npm run dev` it is a thrown render error. Older than this change. Fix: `unoptimized` when the address does not start with `/uploads/`.
5. **LOW: the certificate background loader has its own Supabase wildcard** (`REMOTE_PDF_HOST_ALLOWLIST` in `src/lib/certificates/pdf-loader.ts`): a server-side fetch from any Supabase project, written by staff only. On S3 no such address is ever made; it can be empty there.
6. **Cleaner end state:** the 539 EventsAir photos are old rows (both imports now copy photos to our storage). A one-off copy of them lets the EventsAir entry be removed altogether.

## Payee profile: what the Dec 1 review left (recorded Dec 1, 2026): not started

Review of `ba1a91f6c` (0 BLOCKER, 1 HIGH, 3 MED, 5 LOW). Fixed in the follow-up: the HIGH, M1, M3, L1, L2, L3. Left:

- **M2, DECIDED: accepted by the owner (Dec 1, 2026, "I accept the cc risk").** My account shows a speaker's bank and passport details in FULL to an account that has "proven its address", and that proof is also set by accepting an invitation. A reviewer invitation's set-password link is copied to its CC and BCC (owner, Nov 19, 2026), so a copied recipient who sets the password for a new reviewer that has claimed before could read and rewrite that person's details. Nothing to build; recorded in docs/SPEAKER_REIMBURSEMENT.md §9.
- **L4.** A passport file can be left with no row naming it: an upload followed by a failed profile write, or two replacements at once. An orphan is harmless and nothing sweeps them.
- **L5.** "Use the passport details on file" together with a passport uploaded on the same claim leaves the profile with the old number beside the new copy. Usually a clearer scan of the same passport; a test pins the behaviour.
- **Older, not from this change:** the public `GET` of a claim sends no `Cache-Control: no-store`.
- **A viewer for the passport copy in My account** (owner asked, Dec 1, 2026): BUILT the same day, after M2 was decided.
- **Certificates Issue tab, what the review of `f85246d3f` left** (0 BLOCKER, 0 HIGH, 1 MED, 4 LOW; the MED and three LOWs fixed). Left: the "Start from" picker keeps naming a wording after the fields under it were edited, and nothing tests the dialog's state in a browser. OLDER, for the owner to decide: the issue route and the certificate token resolver never run `normalizeTemplateTokens`, so a placeholder partly styled in the editor (`{{<b>recipientName</b>}}`) survives rendering and the send is then refused for every recipient; and the certificate email's `{{eventDate}}` is formatted in UTC where other emails use the event's time zone.
- **My reimbursements, what the review of `99598563e` left** (0 BLOCKER, 1 HIGH, 1 MED, 3 LOW; all fixed): no test renders the account menu's link or the page's three states (loading, error, nothing here); they were checked in the browser.
- **Encryption, what the review of `504a6704c` left** (0 BLOCKER, 0 HIGH, 3 MED, 5 LOW; the three MEDs and four LOWs fixed): the console list, CSV and claim detail have no test that runs them on an encrypted row (a test pins that each opens the row, by reading the source; they were run on encrypted rows by hand on the local copy), and the conversion script's "skip a row that changed meanwhile" guard is not tested against a database.
- **Supplier bank details in Budgets are still plain text** (`Supplier.bankDetails`). The owner left them out of the reimbursement encryption (Dec 1, 2026: company accounts, a different module). The same module would take them (docs/SPEAKER_REIMBURSEMENT.md §10).

## Request timing log: what the Nov 30 review left (recorded Nov 30, 2026): not started

The nginx timing log (`deploy/nginx.conf`, group `ea-sys/nginx-timing`; CHANGELOG Nov 30, 2026).

- **MED, size during a large webinar.** Attendee pages poll: chat every 3 seconds per viewer, the session every 15 to 20, presence every 30 to 40. The reviewer's estimate for 1,000 viewers is about 25,000 lines a minute, roughly 250 MB an hour, on disk and into CloudWatch, on top of the stock access.log that already writes the same requests. The disk was 58% of 50 GB on Nov 30, and both files rotate daily, so it is growth, not a danger at today's audiences. The lever if it becomes one: log the poll routes only when they are slow (a `map` on `$request_time`), or sample them (`split_clients`).
- **LOW, the card shows one day and one ranking.** The Infra page's Slowest pages card (Dec 1, 2026) is the last 24 hours ranked by the 95th percentile. Not built: a longer range, the slowest single requests with their times of day, and a `npm run prod:slow` for when the app itself is down.
- **LOW, `/health` is not left out.** Route 53's health check asks it about every two seconds between its locations, so it is most of the log's lines (about 5 MB a day). Add `/health 0;` to the `$ea_timed` map with the next nginx change.
- **LOW, the timing log masks two route names as tokens.** nginx writes any path segment of 26 characters or more as `<token>`, and two of our own route names are that long: `partner-stream-availability` (so it is counted under `/api/events/{id}`) and `speaker-agreement-template`. A token nearly always holds a digit, a capital or an underscore and a route name never does: require one of those in the rule (`(?=[^/]*[0-9A-Z_])`) with the next nginx change, and test it on the sample paths first.
- **LOW, the Slowest pages card lists some pages once per value.** Only our own ids and masked tokens are written `{id}`. A blueprint id (`bp_...`), a Zoom panelist id, a registration rate's name under `/e/{event}/register/` and a catalogue topic stay as they are, so those pages can appear as several rows. Operator only, so it is tidiness, not a leak.
- **LOW, what leaves the server.** Addresses, ids and event addresses go to CloudWatch for 30 days, and so does whatever path text a scanner sends.

## Settings: what the stale-screen check does not cover (recorded Nov 30, 2026): not started

The event Settings page asks before a save undoes a change made since the page was opened (`src/lib/settings-staleness.ts`, CHANGELOG Nov 30, 2026). Left by its review (380134f18), all LOW:

- **It is a read then a write, not one step.** Two people saving within the same few hundred milliseconds both pass, and a failed read lets the save through unchecked. Closing it means the PUT carrying what the screen loaded (a version, or the owned slice) and the server refusing on a mismatch.
- **The event Content page saves its whole form from one load** (`content/page.tsx`, eleven columns) with no check, and so does any other page that PUTs the event from a form. The same helper would cover them.
- **No test pins that each save on the Settings page calls `okToSave`**: a fourth save path added later would be uncovered. A source test over the page's PUTs would do.
- **"Last changed by" on the Badge card does not see a change made through the older `badgeVerticalOffset` column** (the assistant's `update_event`, or an API save, on an event whose badge was never saved from Settings): the audit row carries no badge group. Not reachable from the Settings page. From the review of 3fb2cbdd6.
- **Barcodes minted before March 23, 2026** (`QR-{13 digits}-{7 characters}`, 299 modules; about 2,800 stored, a handful on events still to come) and serials of five digits or more are longer than the 200 modules the badge's 50mm scan line assumes, so a narrowed barcode on such an event can pass the warning and be too fine. The older 60mm line did not cover them either. Fix: measure the event's longest code, or warn when the event holds old-format codes.

## Badge card: what the Nov 27 reviews left (recorded Nov 27, 2026): not started

The "too narrow to scan" warning that led this section was fixed on Nov 30, 2026: it measures the bars as they print, against 50mm (CHANGELOG). Still open, all LOW:

- On a DTCM event with the QR beside the barcode, the slider's maximum is the narrower slot, so a typed width between the slot and the full row reads "Full width" yet narrows the badge of a registration that has no QR.
- The live preview and the "Preview one badge" PDF share one hourly allowance (600 per user), and the preview reads the SAVED "requires DTCM" switch while the slider reads the one on screen.
- Below the wide layout (under 1280px) the preview sits above the settings and does not follow; on a tall badge on a short screen its two PDF buttons can sit under the Save bar; under about 350px the 304px preview overflows.
- No test covers `BadgeLivePreview` or `BadgeBarcodeWidth` (they need a browser), or the save writing `detail`.

## Saved templates and {{amount}}: what the Nov 27 review left (recorded Nov 27, 2026): not started

A saved template sent to registrations now fills `{{amount}}` (the balance) and `{{paymentBlock}}` through `savedTemplatePaymentVars` in `src/lib/payment-reminder.ts`, from both the bulk sender and the registration sheet. Left:

- **MED: a saved copy of the Registration Confirmation gets the reminder's bare Pay Now as `{{paymentBlock}}`**, not the confirmation's block (tax lines, "covered by" note) that the built-in confirmation renders (`bulk-email.ts`, the registration-confirmation branch runs for the system slug only). Fix: let a saved template whose body is a confirmation copy use `buildRegistrationPaymentBlock`, or decide by which tokens the template carries.
- **LOW, older:** a `"template"` send may name the system slug `payment-reminder`, which fills Pay Now but skips the reminder's exclusions (they key on `emailType`); and the built-in reminder's `{{amount}}` is the full fee (`totalPaid: 0`), so a partial payer is asked for all of it.

## Bulk email after the Nov 24 sending-speed failures: what is left (recorded Nov 25, 2026): not started

On Nov 24, 2026 two webinar reminders due in the same second went over the mail service's 14 emails a second and 102
were refused (CHANGELOG, Nov 25). Fixed that day: bulk email is paced and a refused email is sent again
(`src/lib/email-send-pacing.ts`). Left:

1. **A send that ends with some failures cannot be retried.** The scheduled row is marked SENT with a failure count,
   and `emails/schedule/[id]/retry` takes only FAILED rows, so the people who failed can be seen ("Failed recipients")
   but not sent to again. The row keeps `emailedKeys`, so a retry that skips the people already emailed is the existing
   resume path: offer Retry on a SENT row with failures (never for a webinar phase whose time has passed).
2. **The alert about a send failure is itself an email**, sent through the same service in the same second: 10 of the
   12 alert emails on Nov 24 were refused too. They now get the transactional retry; a burst of them is still one per
   failed email until the dedup key catches up.
3. **The pacer is per process.** The worker sends scheduled bulk email; the two web containers send transactional email
   and the bulk kinds that run inside a request (the webinar registration confirmation, the assistant's
   `send_bulk_email`, a CRM blast, registration forms, evidence requests, certificates sent at once). Each bulk sender
   keeps to 10 a second on its own, so two processes together can pass 14. The retry covers it today; a shared count
   (Redis, or a database row) is the real answer if volume grows.
4. **Ask AWS for a higher sending rate** (owner step, SES console, Account dashboard, "Request a limit increase"), then
   raise `EMAIL_BULK_SEND_RATE` to match.

**From the review of a7cb314ef (0 BLOCKER, 0 HIGH, 3 MED), not fixed that day.** All three are older than the pacing or
need volumes production does not have (the largest send from inside a request in 90 days was 98 emails), and each means
changing the batch loop or a tool's limits, which was not done a few hours before a live webinar's reminders:

5. **MED: an open breaker fails the rest of a send in milliseconds.** Once five emails in a row have failed every try,
   `sendEmail` answers `circuit_open` at once and `executeBulkEmail` moves on to the next batch, so everyone left is
   failed and the row is still marked SENT (item 1). Rarer since the retry (about 20 seconds of solid refusal are needed
   now). Fix with item 1: on `circuit_open`, stop the send and mark the row FAILED, so Retry resumes through
   `emailedKeys`; or wait out the 30 second cooldown and run those people again.
6. **MED: three single emails ride the bulk stream inside a person's request**, so a speed refusal now holds that
   request for up to about 25 seconds (it used to fail at once and lose the email): the webinar registration
   confirmation (`sendWebinarConfirmationForRegistration`, awaited by the public register route), the single survey
   invitation from a registration, and a CRM inbox reply. Let `executeBulkEmail` take the stream and send these as
   transactional.
7. **MED: a bulk send run inside a web request is about ten times slower and can outlast the proxy's 60 seconds**
   (`location /` in `deploy/nginx.conf` sets no read timeout): the assistant's `send_bulk_email` (500 people, about
   50 seconds) and a CRM blast (no cap). Past 60 seconds the caller sees a gateway error while the send finishes, and
   sending again emails everyone twice. Queue these as scheduled rows, as Send now already is.
8. **LOW:** the pacer counts emails, and the service may count every recipient (To, CC, BCC), so an event-wide CC makes
   10 a second 20 against the limit (weight the turn by recipients; no recent event has a CC); the AWS client's own
   three tries sit under ours (up to 15 requests for one bulk email); a long send holds the job, so other due rows wait
   for it (5,000 people, about 8 minutes); and a deploy landing in the middle of a send leaves the row to the 10 minute
   sweep, so do not deploy within a couple of minutes of a scheduled send.

## Webinar post-event report: who attended, by role and organisation (recorded Nov 25, 2026): not started

**Asked by the owner, Nov 25, 2026:** "we need to add attendee details like role and org in the report". The report
(`src/lib/webinar/post-event-report.ts`; the page at `/events/[id]/analytics/report` and its PDF, Word and CSV files)
says how many registered and attended and from which registration type, but nothing about who they are.

**What is there to use:** `Attendee.role` (text, the organisation's own answers; its label comes from the person
fields rule, never a fixed list), `Attendee.organization` (free text as typed, so "Cleveland Clinic" and "CCAD" are two
rows until someone groups them), and beside them `specialty`, `country` and `jobTitle`. Attendance is the page record
(`WebinarPresence`) or Zoom's report, as the report already decides.

**To decide before building (owner):**
1. **Breakdowns or a list of people.** The report is written to be forwarded to a client or sponsor and names no
   attendee (its header says so, and the PDF, Word and CSV print "No attendee is named"). Counts by role and by
   organisation, for registered and for attended, keep that rule. A list of attendees with their role and organisation
   breaks it: that would be a second, staff-only file (the page attendance CSV in the console is the nearest thing
   today), not a line in the forwarded report.
2. **Organisation is typed text.** Show the top ones and fold the rest into "Other", and treat a small count as
   identifying (an organisation with one attendee names that person to anyone who knows them).
3. **Which other fields**: specialty and country are the same work once role is in.

**Build, once decided:** the breakdowns go into the report's shape once (`PostEventReport`), and the page and all three
files read them from there, with their words in `post-event-report-text.ts`; faculty stay out, as for every other
figure in the report.

## Registration that closes itself: after a webinar, and on a date the organiser sets (recorded Nov 26, 2026): BUILT Nov 26, 2026

**Built the same day** (owner: close outright after a webinar, whatever the recording switch says): one rule in
`src/lib/registration-closure.ts`, asked by every public door; "Close registration on" in Settings, Registration. See
CHANGELOG, Nov 26, 2026. Not built: the rates' own `salesEnd` on the Tickets page (a separate, per-rate choice), and
"Register to watch the recording" after a webinar (the owner chose to close outright). The record below is kept as
the reason.

**What happened:** MENA HemeConnect Wave 1 closed its room at 8:19 pm Dubai on Nov 25, 2026, and six people
registered after it (five that evening, one the next morning). The form stayed open because nothing closes
registration at the end of an event. Each got the ordinary webinar confirmation ("Save this email: it contains your
join link", the date that had passed, "We'll send you reminders 24 hours and 1 hour before") with a Join button into
a room that had closed. Only the one who registered before the thank-you went out at 8:25 pm got it. The recording
was ready in Zoom, but "Show the recording to attendees" was off, so there was nothing for them to watch.

**Asked by the owner, Nov 26, 2026:** two things.

1. **The form closes itself once a webinar is over.** Once the anchor session is over (COMPLETED, or the room has
   closed), the public form stops taking registrations. If the organiser has switched the recording on (`replay.ts`
   offers one), the form could instead read "Register to watch the recording", and the confirmation email then links
   to the replay and drops the join link and the reminder line. To decide (owner): close outright, or offer the
   recording when there is one. A conference is not covered by this item; item 2 is how it closes.
2. **A close date in Settings, beside the switch.** Settings, Registration, "Registration Open" gets an optional
   "Close registration on" date and time (the event's timezone); after it, the form is closed exactly as if the switch
   were off. Switching it on again, or clearing the date, reopens it.

**What exists today:** the switch (`Event.settings.registrationOpen`; off closes the form). `TicketType` and
`PricingTier` already have `salesStart` / `salesEnd` columns and the tickets API takes them, and the register route
refuses a rate past its `salesEnd` ("Registration sales have ended"), but the Tickets page has no field for them, so
no organiser can set one (all null on that event). Showing those fields is a separate, per-rate choice; this item is
the whole-form close.

**The build's real cost: there is no one rule.** About 20 files read `settings.registrationOpen` each in their own
way: the register, group register and abstract sign-up doors, the event page, the register pages, the event API, the
catalogue, the desk QR (`desk-qr-rules.ts`), `public-availability.ts`, the presenter and author rate rules, the clone
and more (`grep -rln registrationOpen src`). A date checked in some of them would close the form and leave the group
form, the catalogue's Register link or the desk QR open. So the first step is one function (`registrationClosed(event,
now)`, the switch, the date and the webinar-over rule together) in `public-availability.ts` or beside it, every reader
moved onto it, and a test that lists the files allowed to read `registrationOpen` directly, as the other "THE rule"
files in CLAUDE.md do. Staff adding a registration from the dashboard stay exempt, as they are today.

## The send dialog's count is not always who the email goes to: what the Nov 23 review left (recorded Nov 23, 2026): not started

"Send to all 0" no longer sends, and a Communications card whose list failed says so (`a6f25c7f`; CHANGELOG, Nov 23). Review of `a6f25c7f`: 0 BLOCKER, 1 HIGH, 2 MED, 6 LOW. The HIGH is fixed in the follow-up commit (the browser test `bulk-email-payment-filter` picked "Unpaid", which no seeded registration is, so the new rule left Send off and the gate would have gone red; it picks the status the seed holds). Also fixed: the dialog's line no longer points at scheduling and reads true for every audience; a list hidden from a role answers 404 and now reads "no access", not "could not load"; the CHANGELOG no longer overclaims for abstracts.

**Older, and the important part, for the owner to rule on. The commit said "all four screens pass a real count, so what is shown is what is sent". On the Registrations page that is not true, and was not before:**

1. **HIGH (since Sep 2, 2026): the Sponsor filter narrows the count but not the send.** The page fetches its list already narrowed to the sponsor, the dialog counts over that list, and the send carries no sponsor filter at all. With Sponsor = X and Status = Confirmed, "Email filtered" opens "Send to all 20 registrations" and the server emails every confirmed registration on the event. For someone who may send but cannot open Communications, the Sponsor filter alone does it ("Email All" shows the sponsor's count). The fix is the one the form and document filters already have: with a Sponsor filter on, the send is a fixed list of exactly the listed rows (`completionNarrowed`).
2. **HIGH or MED (since Jun 29, 2026): removing a tag inside the dialog widens the send but not the count.** The page's tag filter narrows the fetched list too. Open the dialog from a list filtered to "vip" (12 rows), remove the tag in the dialog: the count stays 12 and the send goes to the whole event. The reverse is the new MED below.
3. **MED, new with `a6f25c7f`, same root: on a tag-filtered list, changing the tag inside the dialog can read 0 and block a send the server would make.** Before, it sent with a wrong 0 on screen; now it is blocked with "this would go to nobody". Clearing the page's tag filter first is the way round. Fixing 2 fixes this.
4. **MED: a send scheduled for later is exempt from the rule by design,** so both cases above still go through as "Schedule Email".

Left, LOW:

- **A failed card flips to its placeholder and back on every window focus and on Try again** (a query with no data starts again from "pending"), and the keyboard focus on Try again is lost. Holding "failed" across a retry needs the card to remember it.
- **Offline when the page opens, the Reviewers card says "no access"** while the other three show a placeholder: `useCan` answers "denied" for an event request that is paused. In `use-can.ts`, for every page.
- **The dialog test reads the source;** nothing renders the dialog at 0. The browser check on Nov 23 did.
- **An event whose abstracts are all drafts cannot be sent the draft reminder from Communications** (older): the list never returns drafts to staff, so the card reads 0 and its Send Email is off.

## Communications page, card by card: what the Nov 23 review left (recorded Nov 23, 2026): not started

Each card on the Communications page appears when its own list arrives (`8ca632a3`; CHANGELOG, Nov 23). Review of `8ca632a3`: 0 BLOCKER, 0 HIGH, 3 MED, 5 LOW. All three MEDs are fixed in the follow-up commit: the browser test names the Registrations card (it clicked "the first Send Email on the page", which is now whichever list arrives first); the Reviewers card waits while it is not yet known whether the person may see reviewers (on a fresh page load it said "0 recipients" first); each placeholder is about the height of its filled card, so the row beneath no longer jumps a few hundred pixels under the pointer. Also fixed: the placeholder is announced to a screen reader, and the test ties each wait to its own list. Left:

- **MED, partly fixed: the placeholder heights are estimates** (measured on MEHF2027 at desktop width as an organiser). An event with many saved templates, or a person who may not send, gets a card of another height and a smaller jump remains. Exact would mean one skeleton per card shaped like its content.
- **LOW: on a fresh page load the page can show its placeholders, then the event gate's spinner, then the placeholders again** (`EventAccessGate` swaps the page out while the event loads). The gate did this before too; the page behind it used to be empty, so it did not show. A fix belongs in the gate, for every event page.
- **LOW: the "Paid" tile's note** ("212 complimentary") appears with the number, a moment after the label.
- ~~LOW: Scheduled Emails and Email Activity now ask for their data at the same time as the four lists, more than HTTP/1.1's six at a time.~~ Gone Nov 23: the site speaks HTTP/2, which has no such limit.
- **LOW: the test reads the page's source.** It pins the four waits, the reviewers rule and the list of ways a send is opened; it does not render the page.

~~Older, for the owner: a saved-template tile on a card whose list FAILED to load opened "Send to all 0 registrations" with Send enabled, and the send went to everyone.~~ Fixed Nov 23 (owner: "yes please"): Send is off whenever the dialog shows 0 and the send is for now (`showsNobodyToSendNow` in `bulk-email-audience.ts`), and each Communications card says "could not load" or "no access" in place of a 0 (`list-state.ts`). CHANGELOG, Nov 23.

## Events list trimmed: what the Nov 23 review left, and the rest of the page-speed work (recorded Nov 23, 2026): started

The events list every dashboard page loads for the header sends 14 columns instead of whole rows (`4cbc7b99`; CHANGELOG, Nov 23). Review of `4cbc7b99`: 0 BLOCKER, 0 HIGH, 0 MED, 7 LOW. Fixed in the follow-up commit: the comments say what the type check does and does not catch, the headcounts no reader shows are no longer counted, the route test covers ONSITE and WEBINARS, the CHANGELOG entry. Left:

- **LOW: a request carrying both a staff sign-in and an API key gets the trimmed list.** The sign-in is read first. Only someone trying a key from a signed-in browser meets it. Leave unless a real caller turns up.
- **LOW: the staff-only columns (`code`, `tag`, `specialty`, `city`) are optional in `EventListRow`,** because the header also runs for reviewers, submitters and registrants, who are not sent them. So the compiler does not notice one being removed from the select; the column list in `event-visibility.test.ts` does. Stricter would mean two hooks (staff, everyone). Not worth it for four columns.
- **LOW: two event lists for staff in `event-visibility.ts`** (the Events page's, with headcounts; the API's, with the search columns). They differ on purpose. Merge only if a third appears.

**Older, found on the way, for the owner to rule on (none caused by this change):**

1. **A call with an API key still receives whole Event rows** (the settings JSON, bank details, tax, the internal CC list) for any key holding `events.read`, while the API reference documents about 18 fields. Trimming it needs the list of fields n8n and the website sync read, which is not in this repo.
2. **The API reference offers `sort=registrations` and `sort=speakers`** (`openapi-spec.ts`); the route takes `startDate`, `createdAt` and `name`, and anything else silently sorts newest first.
3. **The two 401 answers of `GET /api/events` log nothing,** and its key check passes no route or address, so a refused key is not traceable to this route (house rule 10).
4. **Console notices on the screens opened for this change:** form fields without a label on Invoices, Activity, the agent page and New budget; the billing account's events dialog has no description.

**The rest of the speed work, measured Nov 20 on MEHF2027 (not started):**

- **The abstracts list** sends each abstract's full text and a whole copy of its author's speaker row: 853 kB, 229 kB compressed, the largest thing the Communications page loads.
- **The speakers list** sends every bio and each speaker's agreement text (431 kB, 73 kB compressed). The website sync reads this list with an API key: trace every reader first (INC-007).
- ~~The Communications page draws nothing until four full lists have arrived.~~ Done Nov 23 (`8ca632a3`): each card appears when its own list does.
- ~~Production serves HTTP/1.1, six requests at a time.~~ Done Nov 23: HTTP/2 is on, with the per-address limit raised to 300 (`deploy/NGINX.md`, History). Watch `limiting connections` in nginx's error log for a week.

## Abstract scoring scale and bulk status: what the Nov 19 review left (recorded Nov 19, 2026): not started

The organiser chooses what a criterion is scored out of (5, 10 or 100), and sets a status or a type on many abstracts at once (`9fd484fd`; CHANGELOG, Nov 19). Review of `9fd484fd`: 0 BLOCKER, 2 HIGH, 5 MED, 10 LOW. Both HIGHs are fixed in the follow-up commit (a review now names the scale its scores are on and is refused on another; the decision email reports whether it really went), with three MEDs (one abstract failing no longer loses the tally, the scale is returned beside raw criterion scores, the event's counts are refreshed once per request). Left:

1. **MED: the lock is any submitted review, and nothing but a cascade removes one.** A trial review, or one with only notes or only an overall score, fixes the scale for good; the way out is to delete that review's abstract or reviewer account. Counting only reviews that carry criterion scores would be more exact, but a wrong filter on a JSON column unlocks an event that should stay locked, so it wants a test on real Postgres first. Until then: choose the scale before anyone reviews (MEHF had no reviews on Nov 19).
2. **MED: count, then write, is not one step.** A review submitted in the few milliseconds between the route counting no reviews and saving the new scale is stored on the old scale. The scale a review names closes the wide window (a form left open); this narrow one needs the count taken under the event row's lock.
3. **LOW: a custom role with `abstracts.update` and without `abstracts.reviewers.assign` cannot reach Set status or type**, because the row tick boxes and the bar render for the second key only. ADMIN and ORGANIZER hold both.
4. **LOW: a bulk Withdrawn is confirmed in the dialog only.** One API call with `status: "WITHDRAWN"` withdraws up to 500 abstracts for good. Anyone who can make it could withdraw them one by one; a count echoed back by the caller (the certificate send's `CONFIRM_SEND_NOW` shape) would make a mistaken call harmless.
5. **Test gaps.** Nothing renders the dialog, the settings card or the score editor (its clamp and its preview on each scale); nothing asserts `scoreScale` in the my-reviews answer; the route matrix reaches the scale route's no-change path only.
6. **Older, found by the review, not changed:**
   - `{{reviewScore}}` is described as "(0-10)" with a sample of 9 in the template registry and the preview; it is the mean overall score, 0 to 100.
   - On the single abstract's route, decisions and the override are gated by `abstracts.update` ("Edit abstracts"), not `abstracts.decide`; the bulk route copies it, so its reach is the same.
   - A single change that sets a status and a type together emails the author the OLD type: the type is written after the email. `presentationType` on `changeAbstractStatus` would fix it if that route passed it.
   - Several review refusals return unlogged (`INVALID_OVERALL_SCORE`, `INVALID_CONFIDENCE`, `INVALID_REVIEW_NOTES`, `INVALID_CRITERION_ID`, `DUPLICATE_CRITERION_ID`, a body that is not JSON), and `INVALID_CRITERION_SCORE` names the criterion by its id in the reviewer's message.
   - The user guide says the abstract detail shows each reviewer's per-criterion scores; no dashboard screen renders them.
   - The reviewer form's "Weighted Score" preview is computed over the criteria scored so far, so it reads 100 / 100 after one criterion at full marks.

## Reviewer emails in the email dialog: what the Nov 19 review left (recorded Nov 19, 2026): not started

Every reviewer email now opens in the email dialog with Preview, and the invitation is one of its types (`dacfaafd`; CHANGELOG, Nov 19). Review of `dacfaafd`: 0 BLOCKER, 1 HIGH, 5 MED, about 9 LOW. The HIGH (a typed CC or BCC carried a new reviewer's set-password link) and four of the MEDs are fixed in the follow-up commit. Left:

1. **MED: a custom role with only the reviewers key cannot preview or attach.** Sending the invitation needs `reviewers.pool.manage`; Preview (`email-preview`) and the attachment upload (`email-attachments`) need `communications.send`. Every built-in role that holds one holds the other, so only a custom role built with the first and without the second meets it: Preview and Attach answer 403 while Send works. Not fixed because a route takes one key today and the right answer is a decision (accept either key for this one email, or say in the catalogue that sending reviewer emails needs both).
2. ~~**MED, owner's decision: should a typed CC ever go with a new reviewer's email?**~~ DECIDED Nov 19, 2026 (owner: "CC is for documenting and BCC is internal, so it is fine"): copies go with every invitation, set-password link included, as for the event's own CC list. The dialog warns. A link-free copy for the copied addresses was offered and not wanted.
3. **LOW: `resolveBulkObservers` lives in `bulk-email.ts`**, so the invitation route loads the whole bulk pipeline for a ten-line function. Move it beside `MAX_MANUAL_CC` in `email-address-list.ts` and re-export it.
4. **LOW: bare 400s.** More than 500 named reviewers (select all on a very large pool) or more than 10 BCC addresses answer "Invalid input" with no reason in the dialog. No pool is near 500.
5. **LOW: after a send to ticked rows the ticks stay.** A second press sends to the same people again; the dialog names the count.
6. **Test gaps.** Nothing renders `BulkEmailDialog`, the Reviewers page, `EmailTypePicker` or `AbstractReviewersCard`: the invitation's routing in the dialog (named or all, the upload guard, the scheduling guard) is pinned only by the browser check made by hand on Nov 19. The preview route's test passes the permission check by a mock.
7. **Older, found by the review, not changed:** `email-preview` answers 404 for an event it cannot find without a log line; "Send to all N reviewers" shows the size of the selection, not of the pool, when a ticked selection is scheduled as "matching" on a page that does not pass `fixedListOnly`; the Reviewers list shows the speaker record's address while the invitation goes to the account's, which can differ; the event's own CC list and a reviewer's additional email still receive set-password links (owner, Nov 10), so "the link was sent to this address" in accept-invitation is not strict.

## Emails to abstract authors, preview and saved templates: what the Nov 20 review left (recorded Nov 20, 2026): not started

Review of `c332aea6` (0 BLOCKER, 0 HIGH, 4 MED, 7 LOW). All four MEDs are fixed in the commit after it (a per-author preview no longer fills an abstract's tokens from the samples and names what the send would refuse; the template editor and the agent accept the abstract tokens in a saved template; only the subject and HTML decide per abstract, never the plain-text part; a per-abstract template never reaches a draft or a withdrawn abstract), with LOWs 5, 10 and 11. Recorded, not fixed:

1. **For the owner: a typed custom email that names an abstract's details is still once per author, and refused.** Only a saved template goes once per abstract, because the count the dialog shows has to be worked out on the server from text it can read, and a typed message changes with every key. The preview now says so and names the tokens. Making a typed email per abstract too is possible (the dialog would tell the count whether the text names one) and was left as a decision.
2. **LOW: reviewer notes and the mean score can be read through the preview with the send-email permission alone.** The preview fills them for an abstract on the event the caller names. Every built-in role that may send email may also read abstracts and their reviews; only a custom role can hold the first without the second. A real send with a copy to oneself shows the same, and mails the author.
3. **LOW: a hand-made request can send a built-in abstract template as a saved one** (`emailType: "template"`, `templateSlug: "abstract-status-update"`): it goes per abstract to every status but drafts and withdrawn, without the decision type's own scope. No screen and no assistant tool builds that request. The fix is to refuse a system slug on a "template" send.
4. **LOW: the template is read three times in one send** (the check before queuing, the per-abstract decision, the render). An edit landing between the last two decides from one text and renders another: a refused send, or one email per abstract with nothing of the abstract in it. The same holds between the count, the preview and a scheduled send fired later: the number confirmed is not re-confirmed.
5. **LOW: a send resumed after a crash, with the template edited in between** to add an abstract token, skips each author's first abstract (the resume list holds that abstract's id from the per-author run).
6. **Older, beside it:** a per-author send resumed after a crash can mail an author twice (the resume key is the first abstract the query happened to return, and the query has no order); an abstract title or reviewer note containing `{{...}}` aborts the whole send (the values are not passed through `untokened`); the count route cuts the ticked list at 500 and takes it in the query string; the reminder's preview omits the typed note; a per-author send keeps a recipient whose author has no email address, which the count drops.

## Home page: what the Nov 23 review left (recorded Nov 23, 2026): not started

The page at the site's own address was the January starter template (free trial, free account); it now says what an attendee can do and offers Browse events and Sign in (owner: same layout, true words). Review of `10ecff99` (0 BLOCKER, 0 HIGH, 1 MED, 6 LOW). The MED was a question, answered from production the same day: Browse events leads to the catalogue, which lists only events switched on for it, and four upcoming ones were (gcc-hh26, MEHF2027, hemnet2026, BIGSKY2027), so the button does not land on an empty page. Fixed in the commit after it: the account sentence now covers people whose registration was added for them, a wide logo gives way to the buttons on a narrow phone, "from My events", and the test reads every way a link can be written.

1. **Owner's to keep in mind: the home page is only as good as the catalogue.** An event that is not switched on for the catalogue (Settings, Registration) cannot be found from the home page. On Nov 23, 2026 the two webinars of that week were not.
2. **Older: the organisation's own logo is not checked as an address.** The attendee-facing logo is (an upload or https), but where none is set the page falls back to `Organization.logo`, which is any text up to 500 characters; it reaches the home page, the sign-in pages and the catalogue as an image address. Only an admin can write it and an image address runs nothing, so the effect is a broken or insecure image. Check it where it is saved.
3. **Older: the home page has no description or canonical address of its own**, is allowed in robots.txt and missing from the sitemap, and its words now overlap the catalogue's. Decide which of the two is the front page for search engines, then give the other a canonical link to it.
4. **Older: no `<main>` landmark on the home page**, and with no organisation for the address it reads "Events" in the header and footer.

## Watching a free webinar without confirming: what it leaves (recorded Nov 24, 2026): not started

Built Nov 24, 2026 (owner): a signed-in account watches a free webinar, and its replay, through a registration on its own address that no account holds (`viewerAccessWhere` and `unheldOnOwnAddressWhere` in `src/lib/webinar/viewer-entitlement.ts`). Review of `e024d7b0c` (0 BLOCKER, 0 HIGH, 3 MED, 6 LOW): the three MEDs are fixed in the commit after it (see the changelog). Left as it is, on purpose or for later:

1. **A priced webinar, and a registration type that needs approval, keep the old rule.** Someone with an older account who registers that way without signing in is still told "Register to join" until they confirm their address (the notice and its link are there). Opening that needs a proof that is not the confirmation link, for example a personal link in the reminder email.
2. **Attendance is credited to the registration, whoever watched.** An account made on a registered person's address (possible only where the address had no account: an imported or staff-added registration) can watch as them, ask a question under their name and answer the end-of-webinar survey, which uses up that person's one answer. It cannot issue their certificate through that door: the end survey refuses the certificate survey.
3. **The registration stays out of My events** until the address is confirmed, so the same person watches the webinar and does not find it listed. The confirm prompt on My events is still their way to attach it.
4. **A pending or waitlisted registration on the address** is told "Register to join", not "awaiting approval": `viewerRefusal` still looks only at the account's own registrations.
5. **The address is read once a minute per viewer per server**, so an account whose email was just changed keeps the old answer for up to a minute. If the read fails the old rule stands for that request and is logged (`webinar-viewer:address-read-failed`); the page asks the join once as it loads, so that person sees "Register to join" until they reload.
6. **LOW, scale: the lookup no longer uses the account index.** Measured on the local copy with the SQL Prisma writes (largest webinar 1,175 registrations): 0.03 ms before, about 1.9 ms now, since the address branch joins Attendee. Presence, the question list and handouts ask it uncached: about 13 lookups a second for 120 viewers, about 560 a second at 5,000. Two steps (the account's own registration first, by the index; the address branch only on a miss) restore it.
7. **LOW: seven route test files have no account in their database mock** (presence, replay embed, credential leaks, questions, polls, handouts, chat), so they run the "address could not be read" path. They assert nothing about the lookup's shape, so they are right, but they are not the path production runs. Nothing under `tests/integration-db` runs the filter against Postgres; it was run for real by hand on Nov 24 (let in when free, refused when priced).
8. **If the User table ever gets a row policy**, the address read runs inside the event's tenant lane and an account not visible there reads as "no address", which falls back to the old rule.
9. **Older: "nothing owed" goes by the CURRENT price of the rate or type**, not by what the registration was charged. A rate later edited to 0 makes its unpaid registrations free for watching; a 100% promo code on a priced type is Complimentary but not "nothing owed" for the allowance.
10. **Older: four of the lookups have no order** (join, presence, stream, recording), so someone with two registrations that may watch can have presence under one and questions under the other. Access is unaffected.
11. **Older: a speaker's Faculty registration is free and usually in no account**, so an account on a speaker's address watches as an attendee under the speaker's name. The same trade as item 2.

## Author payment hold: what the Nov 23 review left (recorded Nov 23, 2026): not started

Built Nov 23, 2026 (`cb9ed4749`): an abstract submitter's registration cannot be paid online while the event's switch is off (`src/lib/author-payment-hold.ts`; Settings, Abstracts, "Let abstract submitters pay online"). Review of `cb9ed4749` (0 BLOCKER, 0 HIGH, 2 MED, 6 LOW); no missed door takes money. Both MEDs and five LOWs fixed in the commit after it (see the changelog). Recorded, not fixed:

1. **Owner decision: should a held author get a payment reminder at all?** Today it is sent, with the amount and a line pointing at the bank transfer on their quote in place of Pay Now, and the recipient count is unchanged. The fuller answer is to leave held authors out of the Payment Reminder audience, the way group members are (refuse the single send, drop them from the bulk send, and count them out in the two dialogs so the number read is the number mailed). It needs the hold on each list row (the Communications page holds neither the event's settings nor the row's entry path) and has not been asked for. The body of the default reminder still says "please complete your payment to secure your spot"; an event's saved copy may say anything.
2. **LOW: a Stripe page opened while the switch was ON can still be paid after it is turned OFF.** The checkout refuses new sessions only; an open one lives about a day and the webhook rightly records money already taken. Reached by turning the switch on by mistake and off again: the result is a paid registration to refund. Expiring open sessions when the switch goes off is the fix.
3. **LOW: the emails and pages are pinned by reading their source.** The checkout refusal, the pay page's answer, the portal list, the journey and the reminder's block are tested by running them; that each email sender passes the hold, and that the event page hides its button, are source pins. Nothing sends a held author's email through the registrant resend, the staff single send or the bulk sender in a test. The bulk recipient's entry path is optional on its type (other recipient kinds have none), so dropping its select would read as "not held" there.
4. **LOW: the promo code box stays on a held author's registration page**, still labelled "before paying". A code that covers the fee settles it, so it is useful; the label is not quite right.
5. **Older: the single confirmation resends ignore the payment status.** The registrant's "Email me confirmation" and the staff single send always pass the full price, so a paid or Complimentary person gets "Payment Pending", Pay Now and a quote (a settled held author now gets "Registration Fee / Amount due"). The bulk resend does it right (`owes` in `bulk-email.ts`).
6. **Older: the pay page treats REFUNDED and INCLUSIVE as payable** (`confirmation/page.tsx`: only PAID and COMPLIMENTARY count as settled); the checkout refuses them, so the button ends in an error.
7. **Older: pay-later wording.** The no-Pay-Now block still says "Amount due" and "the quote to make the bank transfer if you have chosen to pay later", and the quote PDF says "For immediate payment.", beside "the organizing team will confirm your registration fee".

## Registrations left out of an account: what the Nov 23 review left (recorded Nov 23, 2026): not started

Built Nov 23, 2026: a registration made with an address that already has an account, without proof it is the same person, now sends that address the confirmation link (`ensureRegistrantAccount`, purpose "attach"), and the webinar page offers the link where it said "Register to join" (`ConfirmEmailNotice forJoining`, purpose "join"). Review of `4dcf86f9` (0 BLOCKER, 0 HIGH, 1 MED, 7 LOW). Fixed in the commit after it: the user-guide note had landed above the guide's first line and put the whole guide in the browser's old layout mode (the MED; a test now pins the first line); the button's email said "your new registration works either way" on a webinar; the page let the person in only when the link came from its own button; the check went on for ever after the session ended; the page could reload a moment before the registration was in the account; the email at registration did not say the registration stands. Found the day before a webinar: 5 of its 98 registrations were in that state. The same state on other upcoming events that day: 5 on the Nov 25 webinar, 2 on gcc-hh26, 113 on MEHF2027, 4 on hemnet2026, 2 on BIGSKY2027.

1. **Owner decision: the people already in that state get no email.** The link is sent only as a registration is made. A one-off send to the existing ones (about 130 addresses) is possible and has not been built or asked for. On a conference nothing blocks them: the badge, check-in and every email go by the registration. What they miss is the registration on My events and paying from the account, and both places show the confirm prompt.
2. **Older: the replay has the same dead end (ANSWERED Nov 24, 2026 for free webinars: the recording route asks `viewerAccessWhere` and the portal's replay page asks the same allowance, so a registration on the account's own address that no account holds watches the replay too; a priced one, or one on an approval type, still meets it).** After a webinar, Watch the replay answers "You must be registered for this event to watch the recording" to the same people, with no confirm prompt. The message is drawn in three places on the session page (the exit screen, the recording card and the top card, which shows no error at all), so it wants one shared place first. The portal's replay page already has the prompt.
3. **Older: a CONFIRMED account with a registration nobody attached (ANSWERED Nov 24, 2026 for free webinars, by the same allowance; a priced registration still waits for My events to attach it)** (imported, added by staff, made as a guest) is also told "Register to join" until the person opens My events or the event's My registration page, which attach it. The join route could attach on its refusal path with the same rule (`linkConfirmedRegistrations`). Few accounts are confirmed yet (the proof exists since Nov 5, 2026), so nobody has hit it.
4. **The confirm link lands on My events, not back on the webinar.** The waiting webinar tab lets the person in by itself, so it works; someone who closed that tab finds the webinar from My events or the reminder email. A return address in the link is the tidier answer and needs care (it must only ever be one of our own event pages).
5. **The email cannot name the event.** `sendEmailVerification` knows the address and the purpose only, so the email says "a registration was just submitted", not which. It arrives beside the registration confirmation, which does.
6. **Older, and it matters on the day: someone arriving after the scheduled end of a webinar that is still running is told "This session has ended"** unless they are already let in. The page asks whether the room is still open only for an admitted viewer (`authState.kind === "ok"`), so a signed-out person, or one told they are not registered, gets neither the sign-in card nor the confirm notice during an overrun. The room status is public; the page should ask it for those states too.
7. **A phone on a conference's Zoom session.** There the join card is pinned to the top while scrolling; with the notice above Register it takes over half a small screen. Narrow (signed in, not registered, unconfirmed, a phone, not a webinar): move the notice out of the pinned block there.
8. **Someone who completes an imported registration with no password** is not looked up at all (`ensureRegistrantAccount` returns before the lookup), so no link is sent; the notice on the webinar page is their way in.
9. **A Meeting Minds address** gets the "attach" wording at registration and the "team" wording from the button; the click attaches the organisation either way and only the second email says so.
10. **Tests.** The page's and the notice's behaviour are pinned by reading their source (the unit suite has no browser document); only the "tell once, on a change" rule is pinned by running it. A browser test that registers signed out, confirms and is let in would replace the source pins.
11. **Owner decision (Nov 23, 2026): no backfill for now.** Read from production that day: 406 registrations with no owner whose address has an account. 114 hang from a speaker record the account owns, all on upcoming events and nearly all MEHF2027, but that tie alone proves nothing: the sign-up links a speaker record to any registration on the same address, whoever made it (review of `58ed0f4f7`, the MED). What is provable is narrower. **106 were made by the sign-up itself**: 79 stamped `PUBLIC_SUBMITTER`, which only the sign-up writes, and 27 older Faculty companions made within two minutes of the account. 11 more sit behind confirmed accounts. Those **117** could be attached by a script with no rule broken. The other 8 of the 114 (six companions made at another time, two made by staff) want a person's look, and the remaining 281 (17 on upcoming events, 264 on past ones, mostly CSV imports) have nothing tying them to the account and wait for the confirmed address. The cause of the 106 is fixed for new sign-ups (`attachToAccount` in `presenter-signup.ts`); the existing rows attach as each person confirms. A script, if wanted: a dry run that lists the rows, run by the owner on the box.
12. **Pay now for an author: answered the same day by the author payment hold** (`src/lib/author-payment-hold.ts`; owner, option A). Item 11's fix put every new author's registration in their account, where the portal offered Pay now against the house rule (pay later) and the Resend confirmation email carried a Pay Now link whatever the event's switch said. Now the registration the abstract sign-up made carries no Pay Now on any door, and the checkout refuses, while the event's switch is off (Settings, Abstracts, "Let abstract submitters pay online"). Left as it is, on purpose or for later: a payment reminder to a held author is still SENT, pointing at the bank transfer on their quote in place of the button (the recipient count is unchanged; turn the switch on first if online payment is what is being chased; "Author payment hold" above, item 1); the switch is event-wide, never per person; a registration the organisers grant by hand is never held.
13. **A registration the organisers GRANT an author later still has no owner** (`speakers/[speakerId]/grant-companion`): on an event with nothing on offer to authors the sign-up makes none, the organisers give one, and the author does not see it on My events until they confirm. Not stamped there on purpose: the grant copies the speaker record, and an owned speaker record is not proof (item 11). The same holds for a sign-up whose stamp failed: it is logged (`presenter-signup:attach-failed`) and never retried, and a later sign-in links only.
14. **Tests.** The stamp is pinned with a mocked database in three files, and both route test files now mock `createAndLinkPayableRegistration` whole. It was run for real in a browser against the local database on Nov 23 (both doors); nothing in `tests/integration-db` or the browser suite does.
15. **Staff Change Email on an author's registration now also moves the account's sign-in address** (it does for any owned registration), and is refused when the new address has an account. A consequence of item 11's fix, not a defect.

The review of `58ed0f4f7` also found these, all there before the change:

16. **Older, HIGH: an account made on a registered delegate's address can read and change that delegate's registration, with no proof of the mailbox.** Someone posts the abstract sign-up with a delegate's address (one with no account yet) and their own password. A new account on a registered address is let through by design (answering differently would tell a stranger who is registered), and the sign-up links the new speaker record to the delegate's registration (`holdsLiveRegistration`, then `ensureSpeakerCompanionRegistration` with `linkOnly`). From there `GET abstracts/my-profile` answers that registration's entry barcode, status and payment status, and `PATCH abstracts/my-profile` writes phone, organisation, city, photo, bio and the additional email onto every registration on the event with that address (`syncSpeakerDetailsToRegistrations`); the additional email is copied on the delegate's registration emails. The name is locked. The welcome email reaching the real mailbox is the only signal. This is the Nov 5 ownership rule broken from the speaker side. The likely rule: an account that has not confirmed its address is never linked to a registration it did not make, and the profile route neither shows nor writes one. It needs the owner's decision (invited faculty who sign in to submit rely on the link today) and its own change.
17. **Older, MED: a double-submitted sign-up can cancel the registration it just made.** In `createAndLinkPayableRegistration` the second request finds the first one's row (`ALREADY_REGISTERED`) and links it; the first request, still in its after-commit work, then fails its own link claim, logs `payable-race-lost` and cancels the only registration. The compensation never checks whether the pointer already names the row it created.
18. **Older, MED: a returning author whose speaker record points at a CANCELLED registration** signs in (`abstract-start`), picks a type, gets a new registration and its confirmation email, and the new row is cancelled at once as a lost race: that door always passes `expectedLink: null` and no `sourceRegistrationId`, where the new-account door reads the real pointer.
19. **Older, LOW: an author's registration is not name-locked in the portal** (`nameLocked` covers Faculty companions only) and a registrant's own edit is never copied to the speaker record, so the badge name can drift from the speaker's. Reachable by every new author since item 11's fix.

## Speakers page tabs: what the Nov 23 review left (recorded Nov 23, 2026): not started

Review of `d39b73da` (0 BLOCKER, 0 HIGH, 1 MED, 4 LOW). All fixed in the commit after it: the new fallback to "All speakers" could turn an open "exactly the 1 listed" email into a send to every speaker when the tab emptied behind the dialog (the MED: the audience is now fixed when Email is pressed, `speakerEmailAudience`, which also cures the same fault on the "accepted authors with no registration" list, there since Nov 20); the fallback now sticks, so a tab does not spring back under ticked rows; it has a test; the changelog and a comment said more than the rule does. Recorded, not fixed:

1. **Older, to check: the other pages that open the email dialog on a filtered list** (Registrations, Abstracts, Reviewers) hand it their live list too. Their filters are sent to the server as filters, not as a fixed list of people, so the same widening is not obvious there; nobody has read them for it.

## Email preview window: what the Nov 23 review left (recorded Nov 23, 2026): not started

Review of `1b8fcf79` (0 BLOCKER, 0 HIGH, 2 MED, 11 LOW). Fixed in the commit after it: a preview could be lost without a word when the window was gone by the time it arrived (the MED: `show` now answers whether it drew, and every screen falls back to the dialog; a failed draw is logged); the test that pins "window before any await" could be blinded by a guard after an await (the other MED: it now reads the syntax tree, with the bypasses as cases); the frame never shrank back, "Mobile" was 355px not 375, the Desktop or Mobile choice was forgotten at each preview, a slow older preview could draw over a newer one, the window outlived the app's page and the session, the template editor's fallback box showed the raw subject, and wording that claimed too much. Phones and tablets keep the dialog. Recorded, not fixed:

1. **LOW: the preview window keeps a handle on the app's tab** (`window.opener`). The email cannot use it (its frame has no scripts and cannot navigate the window); a person who types another address into the preview window's own address bar hands that site the handle. It cannot be opened with `noopener` (we must write into it). Cutting the handle after opening (`win.opener = null`) may stop Firefox bringing the window forward on the next Preview: test there before adopting.
2. **LOW: phones and tablets are decided by "touch-first device"** (`pointer: coarse`), not checked on a real iPad. If organisers work on tablets and want the window, check there first: a second Preview may not bring the tab forward.
3. **LOW: reloading the preview window blanks it** until the next Preview; the status text is not announced to a screen reader (the window's title does change).
4. **Older, MED-sized, for a decision: the email frame is `sandbox="allow-same-origin"`** in the old dialog and now the window (the three other email frames in the product use an empty sandbox). The email's markup gets the app's origin for requests: an image or stylesheet address pointing at our own API is fetched with the viewer's sign-in, and a clicked link loads an app page inside the frame. Attendee-supplied values are escaped, so it takes staff-authored HTML. The price of an empty sandbox is a fixed-height, scrolling frame, since fitting the height needs the flag.
5. **Older, LOW:** links in a preview navigate the frame itself, and links that open a new tab do nothing; with pop-ups blocked, the template editor shows nothing and says nothing for a template with no content; several send dialogs log a console warning for a missing dialog description (screen readers).
6. **Dead code:** `src/components/speakers/speaker-detail-sheet.tsx` is mounted by no page. It carries the same preview change and is in the test's list; deleting it is its own change.

## Abstract intake closed for authors: what the Nov 20 review left (recorded Nov 20, 2026): not started

Review of `74f7543b` (0 BLOCKER, 0 HIGH, 1 MED, 8 LOW). Fixed in the commit after it: the new-abstract form vanished, text and all, at the first keystroke after the deadline (the MED: the decision is now made once on arrival; closing while typing keeps the form, switches the buttons off and says so at the top, beside the buttons and in a toast); My Details still offered Submit; a draft's Submit for Review stayed enabled; the notices named nobody to contact; the empty list still said "Click Submit Abstract"; the edit route asked the profile before the deadline; the public sign-up page kept its own copy of the rule; the route matrix's author-create cell had gone blind (the fixtures' switch is now on). Recorded, not fixed:

1. **For the owner: an author's unsent draft is stuck once intake closes, and staff cannot see it.** Drafts are hidden from the organising team (`abstract-draft-visibility.ts`), so "staff can still enter it" means re-typing it with Add Abstract, or reopening submissions for everyone for a while. Production, Nov 20: 4 drafts on MEHF2027 (closed), 1 on hemnet2026 (closes Nov 30). A way to let one named author's draft in after closing is the missing piece, if this comes up.
2. **LOW: "author" is `role === "SUBMITTER"` in the two write routes.** Exact today (POST admits no other linked role; a reviewer can never move their own abstract). A linked role added later would pass the intake check unasked; `!can(principal, "abstracts.update")` would fail closed. Not changed here because in PUT it would also stop a reviewer returning an assigned abstract from "revision requested" after the deadline, which is not intake.
3. **LOW, older and widened by this change: an event that has never had its Settings saved shows the switch ON and is judged closed.** Settings reads the unset key as on (`?? true`), the rule reads it as off (`=== true`, `webinar.ts`). Any Settings save writes the key. Local copy of production: 12 events have it unset, none with an author account, so nobody is affected today.
4. **LOW: on a direct load of the new-abstract page the form shows for a moment** before the event and the session arrive, then gives way to the closed notice.
5. **LOW, older: the sign-in half of the sign-up page with `source: "proposal"`** skips the abstract check and has no proposal-deadline check of its own (the sign-up half has one), so an existing account can still be made a submitter with a speaker record on a closed event. It cannot then create an abstract there. On an open event the same source skips the presenter-rate requirement, and the split between the two surfaces is in the browser only.
6. **LOW, older: the event login page and the registration page show the abstract card from the switch alone,** past the deadline; the card leads to the closed notice.

## Dialogs cut off by one long line: what the Nov 20 review left (recorded Nov 20, 2026): not started

Review of `daf0f89c` (0 BLOCKER, 0 HIGH, 1 MED, 7 LOW). Fixed in the commit after it: the same fault in four older dialogs (the MED: bulk Assign and Remove reviewers; the pasted reviewer sheet; the two Select by IDs), the missing gutter on a tablet, an unbroken "not found" token, an inert `line-clamp-1` on the Assign reviewers title, and the Assign reviewers rows checked with a real pool. Recorded, not fixed:

1. **DONE Nov 23, 2026: the fault belonged to the shared dialog, not to those six.** `DialogContent` and `AlertDialogContent` now cap their one column (`grid-cols-[minmax(0,1fr)]`) for every dialog, and the six hand-made caps are gone (`dialog-column-cap.test.ts`). Of the 150 dialogs, 134 are grids (affected) and 16 are flex boxes (never were); none of the 36 confirmation boxes passes classes of its own. Checked in a browser on ten grid dialogs with a 400-character unbreakable line added as a last child: nothing is pushed out with the cap; without it the header, body and footer went 2,600 to 3,000px past the edge (five flex dialogs were opened as a control and were unaffected either way). **No dialog relied on the growing column** (review of `ae5ee94f`, which read all 186 opening tags, every direct child and every footer): no caller sets grid columns, no direct child spans columns, and eleven dialogs hold a table. Six of those are flex dialogs; in two grid ones (`payer-detail-dialog.tsx`, the procurement CSV import) the table's own sideways scroll only works from this change on; three hold bare tables with no scroll of their own (reimbursement detail, failed recipients, the desk's day summary) and now overflow alone inside a dialog that scrolls, where before the whole dialog widened. No dialog contains the shared `Table`. **Left:** (a) a footer row too wide for its dialog would now overflow at its start, out of reach of a scrolling dialog; no footer does (all 163 labels are static or a count), and the note is in `ui/dialog.tsx`. (b) **Older, a visible desktop fault: a bare `max-w-*` on a dialog loses to the base's `sm:max-w-lg` from 640px up.** The desk's day summary and the media picker ask for 768px and render 512; the onsite staff card asks for 576 and renders 512; the sponsor tiers dialog asks for 448 and renders 512. The fix is `sm:max-w-*` on each (four lines, and those four dialogs change width). (c) **Older: no gutter on a small screen.** Below 640px those four and four more with a bare `max-w-*` (sponsors, failed recipients, the CRM's QuickBooks dialog, promo codes) are edge to edge, as is every confirmation box (its base has no gutter); from 640px up, a dialog whose own `sm:max-w-*` is wider than the screen is too (the Send Email dialog at 820px). One base change (`w-[calc(100%-2rem)]`) would give every dialog a gutter; not done here because it changes widths.
2. **LOW, older: on a phone, a reviewer's workload count is the first thing cut** in the Assign reviewers rows (the address and "N assigned" share one line, the count last).

## Abstract list filters: what the Nov 20 review left (recorded Nov 20, 2026): not started

Review of `022bbb70` (0 BLOCKER, 0 HIGH, 1 MED, 3 LOW). Fixed in the commit after it: a filter choice that no abstract had any more was remembered out of sight, could not be cleared and re-applied by itself when an abstract next took that status (it is now forgotten); the search was squeezed between the tablet and desktop widths (the row wraps below the large width); the page's wiring had no test (source pins). Recorded, not fixed:

1. **LOW: each choice's count is over the whole list,** not over what the other filters leave: with a theme or a type chosen, the status filter can read "Accepted (12)" above a list of 3. The true number is on the same row ("Showing 3 of 200").
2. **By design, for the owner to know:** when the last abstract leaves the chosen status the list opens to everything, so "Select all 5 shown" can become "Select all 200" after a colleague decides those five. The label, the filter and the ticked count all say so. The stricter choice is an empty list with "Clear the filters".

## Review scores by reviewer: what the Nov 20 review left (recorded Nov 20, 2026): not started

Review of `cd9f9a40` (0 BLOCKER, 0 HIGH, 1 MED, 5 LOW). Fixed in the commit after it: the report named who scored what on a weaker permission than the screens ask (it now needs Decide abstracts as well as Export abstracts, both judged on the event, and every abstracts export is now judged on the event, which was an older gap); a reviewer with a declared conflict of interest was listed as owing a review; the formula-cell test. Recorded, not fixed:

1. **MED, older, for the owner: the assistant's `get_abstract_scores` tool needs only "See abstracts"** (`src/lib/permissions/tool-permissions.ts`), and returns each reviewer's name, email, notes and criterion scores. A Member holds that and the assistant, so a Member can ask the assistant for what the screen and this report keep for the people who decide. The fix is one line (map the tool to `abstracts.decide`) and changes what a Member's assistant answers.
2. **LOW: two criteria with the same name give two identical column headings.** Nothing stops a duplicate name on an event; none exists today.
3. **LOW: the heading shows today's name and weight of a criterion.** One edited after reviews were given leaves "Overall (0-100)" impossible to rework from the columns. A deleted criterion is handled; an edited one is silent.
4. **LOW: in the Activity feed the download reads like the abstracts file** ("Abstract, export", with a row count that counts reviewer rows). `report: "review-scores"` is in the row's filters; the feed has no wording for it.
5. **Older, beside it:** the Abstracts page's Export menu is shown by "Edit abstracts", not "Export abstracts", so a custom role with one and not the other sees a menu that is refused, or no menu for a file it may download; neither abstracts CSV starts with a byte-order mark, so Excel opened by double-click shows accented and Arabic names wrongly (the Budgets exports do send one); both stop at 5,000 abstracts without saying so and have no rate limit.

## Members no longer see invoices: what the Nov 20 review left (recorded Nov 20, 2026): not started

Review of `fef1c1db` (0 BLOCKER, 0 HIGH, 2 MED, 9 LOW). Fixed in the commit after it: the Invoices cards on the event Overview and Event Setup were still offered to a Member (the MED this change introduced), the help assistant and three documents still said a Member reads invoices, and the refusal on the registration sheet's own invoice routes had no test. Recorded, not fixed:

1. **MED, older, and the limit of this change: the public document link returns a registration's invoice or quote to anyone holding its id**, signed in or not (`/api/public/events/{slug}/registrations/{id}/document`, 30 an hour per address). A Member sees every registration id, so "no invoice or quote PDF" holds against the screens, not against someone who builds that address. Already here as the per-registration document token (P1a); this is one more reason for it.
2. **Decided, leave it (owner, Nov 20, 2026): "View receipt" in Payment History stays shown to a Member.** It opens the card processor's receipt, or the stored proof of a bank transfer, not our receipt PDF.
3. **Decided, leave it (owner, Nov 20, 2026): Onsite staff keep invoices, quotes and the invoice export on their assigned events**, although a temp then sees more of them than an internal Member does.
4. **LOW: a Member's own registration page** (`/e/{slug}/my-registration`, signed in as staff) asks the invoice list, is answered "not found" and logs a warning on each visit; the page then offers one "Download Quote" button, which returns their invoice once paid, and no Receipt. The fix is to treat an organisation account as the owner of a registration whose `userId` is theirs, in the three registrant invoice routes.
5. **LOW, older:** the registration Activity timeline shows email subjects and attachment file names, which carry invoice and receipt numbers; a Member can put their own address as an attendee's additional email and receive the payment confirmation with its PDFs (it takes a real, audited payment); "Issue credit note" and "Refund" are shown to Member and Onsite and refused, and "Resend invoice + receipt" to Onsite; the assistant's dashboard map lists the Invoices link whatever the caller holds.

Production on Nov 20, 2026: 3 Member accounts, none with a custom role, and no custom role carries an invoice permission.

## ID and document request, title and CC: what the Nov 20 review left (recorded Nov 20, 2026): not started

Review of `286140d0` (0 BLOCKER, 0 HIGH, 0 MED, 2 LOW). Nothing needed fixing. Recorded:

1. **LOW: a malformed additional email would now block that person's request.** `brandingCc` trims and removes duplicates but does not check an address's shape, so a value such as `a@x.com; b@y.com` would make the provider refuse the whole email, as it already does for every other sender that copies the additional email. Nothing on production is malformed today (0 of 555 attendee additional emails, read Nov 20, 2026) and the forms validate the field. The door that does not is the assistant's `update_registration` tool (`src/lib/agent/tools/registrations.ts`), older. The fix covers every sender at once: `brandingCc` drops and logs an address that fails a basic shape check, and that tool validates.
2. **LOW, known: the copy carries the personal link.** The holder sees the person's name, registration type and which items are missing, and can fill the empty ones once. Milder than the links already copied by the travel grant, reimbursement, profile form and RSVP emails. No event on production has CC addresses set (Nov 20, 2026).
3. **Older, beside it:** `formatAddress` writes `Name <email>` without quoting, so a comma or a quote in a name can make the provider refuse the `to` address.

## "Not accepted" for a rejected abstract: what the Nov 20 review left (recorded Nov 20, 2026): not started

Review of `a3662d36` (0 BLOCKER, 0 HIGH, 1 MED, 7 LOW). The MED (a search for "accepted" found the rejected abstracts) and five LOWs are fixed in the commit after it. Recorded, not fixed:

1. **LOW: staff prose still says "reject".** Help text on the Abstracts page ("accepting or rejecting needs..."), Settings ("a withdrawn or rejected abstract returns the slot"), the readiness page, the header's hint and two template descriptions. None is shown to an author. Left as they are: they describe the action staff take.
2. **LOW: the Speakers page's abstract-status filter** finds nothing when "rejected" is typed into its option search; the option is listed as "NOT ACCEPTED".
3. **Older:** the bulk email schema accepts `abstract-accepted`, `abstract-rejected` and `abstract-revision`, which nothing sends; the service's "not enough reviews" message names the stored status; two lib files import the status helpers from a dashboard page folder.

## Make Faculty: what the Nov 20 review of step 6 left (recorded Nov 20, 2026): not started

Review of `66969977` (0 BLOCKER, 0 HIGH, 6 MED, 12 LOW). All six MEDs and seven LOWs are fixed in the commit after it. Recorded, not fixed:

1. **MED, part left: a partial desk payment does not lock or touch the registration row** (`recordManualPayment`, older). Make Faculty now reads the payments again behind its own row lock, which closes every order but one: the payment's transaction waiting on that lock and landing after the move, on a Faculty registration. The window is the move's own transaction. Closing it means the partial capture taking the row lock and re-reading the registration, which is a change to the payment path and its own piece of work.
2. **MED, by design, for the owner to know: a registration made Faculty by hand is a registration in its own right.** It is marked `FACULTY_ADMIN`, the mark of Add registration as Faculty, so unlike the automatic companion: deleting the speaker does not delete it, a speaker's decline does not cancel it, a change of the speaker's address is not copied to it, and its name is not locked to the speaker's. The door it first came through (public form, abstract sign-up) is no longer on it: the source breakdown counts it as staff. Chosen because it may carry a payment history and must never be deleted with a speaker record.
3. **LOW: a promo code stays attached.** The code, its discount and its use count survive the move while the price becomes 0, so a limited sponsor code keeps one use spent on a faculty member and sponsor attribution still counts the row. With the older item on releasing a code's use when a row is made Complimentary.
4. **LOW: `cancelInvoice` has no from-status guard** (older, `transitionInvoiceStatus`): an invoice that became Paid between the read and the cancel would be set Cancelled; one issued after the read is not cancelled and was never shown.
5. **LOW: a registration whose last card payment FAILED keeps its old price** when made Faculty (the re-stamp covers unpaid and nothing-owed statuses); it reads Complimentary with a price beside it.
6. **LOW: a discount larger than the price reads as nothing owed**, as on the registration's own page, so no confirmation is asked.
7. **LOW: tests.** `updateRegistration` is mocked in the service's test and its own `toFaculty` test asserts that a counter write happened, not which; nothing runs the move against Postgres. No route test covers the `registrations.update` refusal, the rate limit or who is sent `speakerRecord`.
8. **Older, found by the review, not changed:** the registration PUT lets Paid be set to Complimentary, Unpaid or Unassigned by hand while payments are held, and does not expire an open card checkout when the payment status changes; the sheet's and the PUT's "total paid" sums compare a payment's status to "succeeded", which the enum never holds, and drop refunded payments.

## Presenter Pay Now switch: kept, and what a review of its removal found (recorded Nov 20, 2026): not started

The plan's step 7 removed the switch (`2849bf15`) and the owner reversed it the same day, before it was pushed: the switch stays, per event and off by default, for organisations that collect at submission. The review of the removal found these, which hold with the switch in place:

1. **For the owner: with the switch OFF, a registration the team GRANTS to an author still offers Pay Now.** The speaker page's Grant registration sends the ordinary confirmation, with Pay Now and "complete only upon receipt of your payment" (the August design), and so does the Registration Confirmation resend from Communications to an unpaid author. Both are sent by an organiser, not at sign-up. If MM Group's "always pay later" should cover them, they should read the same switch.
2. **The flag's two hops are in no test.** `presenter-registration.ts` and `registration-service.ts` pass `suppressPayNow` along; it is asserted only at the mocked call above them and inside the email builder.
3. **Preview wording:** the email preview sample says "A quote is attached." where the live text says "A quote is attached to this email."

## The Speakers page and authors: what the Nov 20 review of step 5 left (recorded Nov 20, 2026): not started

Review of `54404a7a` (0 BLOCKER, 1 HIGH, 4 MED, 9 LOW). The HIGH, the four MEDs and six LOWs are fixed in the commit after it. Recorded, not fixed:

1. **MED, part left: the permission cases of `hasRegistration` are tested for an organiser, an API key, a mobile token and a submitter only.** A custom role with `speakers.read` and no `registrations.read`, a grant scoped to webinars on a conference, and an assigned ONSITE were checked by the reviewer's probe and are in no committed test. `loadCertificatePeople`'s grouping has no Faculty-type author in its integration test.
2. **LOW: two readers of "on the Faculty type".** The Speakers page and the certificates read the registration the speaker record POINTS at; Registrations reads each row's own type, matched to the person by pointer or address. A stale pointer to a cancelled row plus a new Faculty registration on the same address reads invited on Registrations and not on Speakers.
3. **LOW: an accepted author registered under another address is counted as having no registration**, and a second registration under the speaker's address is not refused. The same rule Make presenters uses.
4. **LOW: `onFacultyType` and `facultyByHand` are in the API-key response** (the website sync) and not in the OpenAPI Speaker schema. Additive; `registrationType: "Faculty"` already said the first.
5. **For the owner, older and found by this review: an attendee-side account with an organisation attached gets the whole speaker list.** `GET speakers` narrows to "own row only" with `!orgCtx && !isTeamRole(...)`, but a session with an organisation always has a context, so a REGISTRANT or SUBMITTER whose account carries the organisation (the trusted internal domains attach it at registration) receives every speaker's email and phone on an event they are registered for. The reviewer ran it with a mocked database; whether such an account exists on production is not checked. Fix: own-row-only for every signed-in account that is not staff.
6. **Older:** a tab that disappears while it is open (the last submitter removed) leaves an empty list with no tab highlighted; accepting an abstract does not refresh the speakers list on other pages for up to 5 minutes (the Speakers page itself now reloads on every visit).

## Make presenters and the Invited filter: what the Nov 20 review of the end-to-end fix left (recorded Nov 20, 2026): not started

Review of `8eaa3550` (0 BLOCKER, 0 HIGH, 4 MED, 9 LOW). The four MEDs and six of the LOWs are fixed in the commit after it. Recorded, not fixed:

1. ~~**MED: authors already on the Faculty type read as invited speakers.**~~ CLOSED Nov 20, 2026 by the fix for the review of `54404a7a`: the Faculty type alone no longer says invited (see the next section), so the 33 on MEHF2027 and 2 on hemnet2026 stay with the submitters. Still true of them: Make presenters leaves a Faculty-type registration alone, so an accepted one among them is not made a presenter until it is moved off Faculty (the plan's step 8).
2. **By design, for the owner to know: someone who submitted is "invited" only when the organisers put them on Faculty.** An invited speaker who registered as a delegate first is listed as an author, once they submit, until Make Faculty (plan step 6) is used on them. One who signs in to submit stays invited (the abstract door no longer stamps a record the organisers made, since the review of `66969977`); a record stamped before Nov 20, 2026 is corrected in the plan's step 8.
3. **LOW: Make presenters from Registrations does not check the ticked row is an accepted author.** It is the same permission as the two plain fields, and is meant to be run on the Abstract accepted filter; the Abstracts side checks.
4. **LOW: a registration on the Exhibitor type whose stored badge is blank is given Presenter.** It printed Exhibitor only by the type's fallback (`printedBadgeType`), which the preset does not read.
5. **LOW: the dialog still lists each skipped part on its own line**, so one registration can have two lines; the count above now counts registrations.
6. **Older, found by the review, not changed:** an author with two live registrations (a Faculty companion and an owing delegate row) has only the pointed one acted on, the other is not mentioned; `Speaker.submitterSource` was never filled for sign-ups before Jul 30, 2026, so the readers that treat a missing door as "organisers added them" (`rsvp/import-invitees-dialog.tsx`, `ensureCompanionsForSpeakerEmails`) see those sign-ups as organiser-added; a speaker's companion moved off Faculty by Change type keeps its entry path and so holds no seat on the delegate type (documented behaviour since Oct 22, 2026; it matters for step 8).

## Complimentary offered at acceptance: what the Nov 20 review of step 4 left (recorded Nov 20, 2026): not started

Review of `46993de5` (0 BLOCKER, 1 HIGH, 2 MED, 9 LOW). The HIGH and both MEDs are fixed in the commit after it. Recorded, not fixed:

1. **For the owner: should a badge type set by hand be overwritten with Presenter?** Today it is kept and named in the result (Exhibitor changes the badge's layout, and a T2 author's hand-set "Faculty" must not be lost). Faculty-type registrations are never touched; that part is decided.
2. **One accept with the box ticked spends one of the 60 bulk requests an hour** it shares with the Registrations bulk action (LOW). Its own budget, or more for a one-id call.
3. **What was not reached is named, not retried** (LOW), unlike the two sibling hooks; and numbers are cut at 30, so "no registration yet" authors beyond 30 are only in the log until step 5's list exists.
4. **The single dialog's result is a toast** (LOW): gone after 12 seconds, and lost if the page is left first.
5. **The single status dialog emails the decision at once** (older behaviour of that dialog, noticed): its accept sends the author the decision email immediately, unlike Set status or type, where that is a tick box. The wording of the new box there no longer says "before any announcement".
6. **Tests not written** (LOW): neither dialog is rendered by a test; `makePresenters` is not run over the real bulk service.
7. **Older:** changing a registration's email never checks for another live registration at the new address on the event, so two rows on one address can exist (the readers now take the oldest); a promo code's use is not released when an owing row with a discount is made Complimentary (with the step 3 item on one money predicate).

## Bulk payment status, badge or cancel: what the Nov 20 review of step 3 left (recorded Nov 20, 2026): not started

Review of `345400df` (0 BLOCKER, 1 HIGH, 5 MED, 8 LOW). The HIGH and the five MEDs are fixed in the commit after it. Recorded, not fixed:

1. **OLDER, HIGH, for the owner: the assistant's own bulk tool has none of these rules.** `bulk_update_registration_status` (`src/lib/agent/tools/registrations.ts`, key `registrations.bulk`, which API keys hold) sets Cancelled on paid, invoiced and group registrations without the cancel permission, sets Paid with no payment recorded, sets Inclusive with no sponsor, hand-flips Checked in, and writes one history entry for the lot, on up to 200 ids. The dashboard now says "money never disappears in bulk" and the assistant does not. Fix: route the tool through `bulkUpdateRegistrations` (it already accepts `source: "mcp" | "agent"`) and keep the other status changes on the single update. It changes what a connected assistant can do, so it is the owner's call when.
2. **A third copy of "nothing else is attached to the price"** (LOW): `moneyRefusal` in the bulk service, `repriceable` in the bulk type route and `settlementBlocker` in `promo-settlement.ts` overlap and differ. One predicate and one select for all three.
3. **Back to owing can leave "owes 0.00" rows** (LOW): a row made Complimentary by a code that covered the whole fee, or a Faculty row, set to Unpaid owes nothing. Skip a row that would end owing nothing.
4. **The report counts** (LOW): a row with its badge set and its payment status skipped is in both "changed" and "not done".
5. **A dropped connection on the first request loses the report** (LOW): the work was done; running it again is safe and changes nothing twice.
6. **The cancel path's wider reach** (LOW, older): cancelling without a refund cancels a speaker's Faculty registration (the speaker loses the badge and check-in), leaves `checkedInAt` on a checked-in row, and leaves an accommodation booking and a DET-bought DTCM ticket in place. One at a time before; many at a time now, behind the typed confirmation. And the single edit accepts Paid to Complimentary with no guard: only the bulk has the caution.
7. **Tests not written** (LOW): the hook's rounds (no progress, interrupted), the dialog's states, the lock token against the real update service.

## Registrations' Abstract and Speaker filters: what the Nov 20 review of step 2 left (recorded Nov 20, 2026): not started

Review of `b4493d67` (0 BLOCKER, 2 HIGH, 4 MED, 7 LOW). Both HIGHs and the four MEDs are fixed in the commit after it. Recorded, not fixed:

1. **The onsite desk sees the Accepted presenter mark and both filters** (LOW, owner's call). No new data: the desk role already holds "see abstracts" on the events it is assigned to. But this is the first screen where temporary staff see decisions before they are announced. If not wanted: give the desk the mark only, or neither.
2. **The filter refusal (403) comes after the list query** (LOW): the two permission checks need only the event and could run before it.
3. **A second copy of a visibility rule** (LOW): the route restates what `submissionVisibilityFor()` (`speaker-submission-visibility.ts`) answers for abstracts on a person.
4. **The CSV follows the filters but has no outcome column** (LOW), so an unfiltered file cannot say who is a presenter. Adding a column moves others; with the owner's pending answer on the abstracts CSV column.
5. **The labels can be up to five minutes old after a change made elsewhere** (rest of MED-1): changing an abstract's status from the Abstracts LIST now refreshes this page; the abstract's own page and the Agenda (who is on the programme) do not. The CSV export is always fresh.
6. **Older, found by the review, not from this change:**
   - **The survey filter is not sent to the export**: with "Answered: X" on, the file holds more rows than the screen.
   - **Ticked rows survive a filter change** (`selectedIds` is never pruned), so Change Type, Tags, Assign certificate, Send form, Request ID, Print Selected and the new Payment, badge or cancel act on rows no longer shown. The toolbar's count is the only cue.
   - **The clear-filters button leaves the tag and sponsor filters on**, and with only a sponsor filter on, the Email action still means everyone.

## Abstract authors' registration: what the Nov 20 review of step 1 left (recorded Nov 20, 2026): not started

Review of `08f6b291` (0 BLOCKER, 1 HIGH, 2 MED, 6 LOW). The HIGH and both MEDs are fixed in the commit after it; these are what was recorded, not fixed. Plan: [ABSTRACT_AUTHOR_REGISTRATION_PLAN.md](ABSTRACT_AUTHOR_REGISTRATION_PLAN.md).

1. **A rate's own "requires approval" is ignored on the abstract door** (LOW). The public form reads the rate's flag; `createRegistration` reads only the type's, so an author on such a rate is Confirmed where a delegate would be Pending. No rate uses it today (0 of 731 in the local copy).
2. **The form can quote a rate the server then refuses** (LOW): `authorRateOptions` does not know the event-wide cap or a type's own sales dates; `createRegistration` refuses (`EVENT_FULL`, `SALES_ENDED`) and the person keeps the account with no registration and no notice. Logged (`presenter-signup:registration-refused`).
3. **During a deploy** (LOW): for the minutes both images serve, a form from the new image posting to the old one still gets the old outcome (a Faculty registration on an event with no presenter rates). Check after the deploy: registrations on a Faculty type created in the swap window whose speaker has `submitterSource` set.
4. **An event priced by registration type alone** (no rates) offers authors nothing, by design after the review: the organisers give the registration. One draft event on production (iohnc-2026). Revisit only if such an event takes abstracts for real.
5. **Tests not written** (LOW): a route-level sign-up on an ordinary rate through each door; `suppressPayNow` with the switch on (it is removed in step 7).
6. **Older, found by the review, not from this change. For the owner to weigh:**
   - **The public registration form's own fallback** (`public/events/[slug]/register`): a direct request naming a type and NO rate, on a type whose rates are all switched off, registers at the type's own price, which is 0.00 on every event priced by rate. It needs a hand-made request (the page offers no such choice), and public registration must be open. The same shape as the free place fixed here.
   - **`pickOpenPublicRate`** (group members, the completion form) excludes sponsor and presenter rates but not an unticked free rate such as "Complimentary": the fall-through `main-register-tiers.ts` was written to stop on the main link.
   - **The abstract sign-IN door checks neither the event's status, that abstracts are open, nor the deadline**: any existing account can use it on any event and, where a rate is on offer, gets a registration to pay later.
   - **That door always passes `expectedLink: null`**: for a speaker whose pointer is a cancelled registration, a new one is created, the link claim fails and it is cancelled after its confirmation email went out, on every sign-in (read, not run).
   - **`registeredHere` on that door is an address-only match**, so an unconfirmed account on someone else's address learns the address is registered, and the form now says so in a sentence.

## Abstract requested type: what the Nov 19 change and its review left (recorded Nov 19, 2026): not started

1. ~~**After the deploy, fill the rows the old image wrote during the swap.**~~ DONE Nov 19, 2026: deployed 13:04 UTC (`ea72d754`), the read found 0 rows, nothing to fill. The migration `20261119180000` fills `requestedPresentationType` for every abstract that existed; an abstract the PREVIOUS image created between the migration and the swap has a type and no request, and nothing fills it (a fallback that guessed it was removed in review, because it recorded an organiser's earlier choice as the author's). Once the deploy is done, read on production (read-only): `select a.id, a."presentationType" from "Abstract" a, _prisma_migrations m where m.migration_name = '20261119180000_abstract_requested_presentation_type' and a."createdAt" >= m.started_at and a."createdAt" < m.finished_at + interval '30 minutes' and a."requestedPresentationType" is null and a."presentationType" is not null;`, then hand the owner an UPDATE by those ids. Expected: none or a handful.
2. **Seeds** (`prisma/seed-e2e-golden.ts`, `seed-e2e-docs.ts`) create typed abstracts with no request, which no production row has after the fill. Harmless (no badge shows), but they should use `authorTypeWrite` (LOW, review of e9760ef1).
3. **Tests not written** (LOW): the review branch with a null type, the import route (ORAL_POSTER accepted, decided rows keep no request), the corrected list label.
4. **Not decided (owner):** the CSV export puts "Requested Type" next to "Presentation Type", which moves every later column one place; a sheet or flow that reads it by position needs adjusting. Kept there for readability unless the owner wants it at the end.
5. **Older, noticed in review, not from this change:** an author cannot resubmit a REVISION_REQUESTED abstract (the edit route answers SUBMITTED_LOCKED for anything but a draft, though the code beyond it handles a resubmission); the CSV import does not check the event's offered types and does not read labels such as "Oral or Poster"; an author sees the type badge before decisions are announced; the Withdraw button's confirmation says "You can contact the organiser to reverse this" while Withdrawn is final.

## Greek letters in the money PDFs (recorded Nov 19, 2026): not started

The shared cleaner (`src/lib/pdf/pdf-text.ts`) now prints a Greek letter by name, but six renderers never call it: `invoice-pdf.ts` (through `pdf/document-layout.ts`, which upper-cases the event name), `receipt-pdf.ts`, `credit-note-pdf.ts`, `quote-pdf.ts`, `src/crm/lib/quote-pdf.ts`, `src/procurement/lib/commitment-pdf.ts`, and `badge-pdf.ts` (the attendee name). pdfkit does not throw on a character Helvetica cannot encode; it writes a code that makes every PDF reader misread the rest of that text run. Measured: "Invoice for β-Thalassemia Summit 2027, total AED 500" reads "Invoice for ;"..." in `pdftotext`, the amount gone. **Not live today** (Nov 19, prod): the two events with β are free webinars, no invoice, no paid registration, and no attendee name holds a Greek letter. It becomes live the first time a paid event, a payer, a company or an attendee has one. The fix is mechanical (route every user-typed string through `sanitizePdfText`, best inside `document-layout.ts` for the four documents built on it) but it touches finance documents, so it waits for the owner. Also: a long Greek-script name now spells out to several characters a letter, which can overflow a certificate's one-line centred box (`certificates/render.ts`, no shrink-to-fit).

## Email delivery reports: what the first step left (recorded Nov 19, 2026): not started

The first step records what the mail service reports (delivered, bounced, marked as spam) on each email and shows it in Communications and on the person's Email History, with a warning while their address is bouncing (CHANGELOG, Nov 19; owner's switch-on steps in `docs/runbook-ses.md`). Owner's choices: record deliveries as well as bounces; warn about a bounced address and still allow the send.

1. **The bulk email dialog says nothing yet.** The owner's choice was a warning with the count of bounced addresses before a bulk send. The dialog counts recipients in the browser and holds ids, not addresses, so this needs a small endpoint (the event's addresses whose newest reported email is a permanent bounce, with the person's name) and a notice in the dialog linking to Email Activity filtered to Bounced. Until then a bounced person is found on their own page or in that filter, not at the moment of sending.
2. **The 75 addresses that bounced before the switch-on are not marked.** SES holds them on the account's suppression list, each with the message id of the email that bounced, which matches `EmailLog.providerMessageId` (checked for one: the speaker of Oct 2). A one-off script that takes those ids and dates and marks the rows would make the warning appear for them at once. Without it, each is marked the next time someone emails them (SES reports a bounce of sub-type `OnAccountSuppressionList`). The script needs `ses:ListSuppressedDestinations`, which the box's role does not hold.
3. **A bounce of a copied address (cc or bcc) is logged, not shown.** The row describes the person the email was for. A colleague's dead mailbox reads only in `/logs` (`email-delivery:copy-recipient`).
4. **No list shows who is bouncing.** The Speakers and Registrations lists carry no mark; a filter "address bounced" would need a join from each row's address to its newest reported email.
5. **The CRM's emails are recorded but not shown.** A sponsorship email goes through the same `sendEmail` and gets an `EmailLog` row (`src/crm/services/sponsor-email-service.ts`), so its report IS written. The CRM's own screens read `CrmEmailMessage` and show nothing of it: a bounced sponsor email reads as sent in the deal's thread.
6. **Automated tests sent real email to made-up addresses until Nov 17** (the browser suite inherited the machine's AWS credentials; closed in `398ddca9`). That is the most likely source of the account's 493 bounces in 90 days against 6,590 sends, found while checking this. The sender reputation is healthy (0.69%). Worth a second look once reports are recorded: any bounce on a row with no event and a test-looking address means another path still does it.
8. **What the reviews of the first step left** (review of `576dbb87`: 0 BLOCKER, 1 HIGH, 5 MED, about 12 LOW; review of its fixes, `0dcddddb`: 1 BLOCKER, 0 HIGH, 2 MED, 7 LOW. The BLOCKER was in the tests, a certificate made at run time checked against a pinned date, so the suite would have gone red a day later; it, the HIGH and all seven MED are fixed). Left from the second review: every report about one of the app's own alert emails costs two wasted retries (unknown and young, twice, then 200); a genuine but refusable SNS message (a stray subscription, or older than an hour) is answered 429 once its sender passes 20 refusals a minute, which SNS retries; more than three first reports arriving at once on a cold start are asked for again; there is no filter for "everything the mail service accepted" now that "Sent" means "no report yet"; Transient then Undetermined keeps whichever came first. Not done: no test verifies a message signed by AWS itself (the tests sign with a certificate made by openssl, which proves the checks, not that our reading of SNS's signed text matches Amazon's; the first real subscription confirmation is that proof, and the runbook's step 7 is where it shows); `defaultFetchCertificate` is never run by a test; the route's rate limits are in memory, so they reset on a restart and are per container. Older and wider than this feature: the logger stores whole lines with no size cap (`src/lib/logger.ts`), and the middleware's body cap trusts `content-length` (`src/proxy.ts`), so any route that logs what a caller sent has the same exposure this one had.
7. **`deliveryStatus` is not in the tenancy harness.** The recorder finds a row across organisations on the privileged client and writes in the row's own lane; unit tests pin that, a real-Postgres case under row security does not exist yet.

## Speaker presentations: what the Nov 19 review left (recorded Nov 19, 2026): not started

From the review of `be777c01` (docs/SPEAKER_PRESENTATIONS_PLAN.md, phases 1 and 2). The feature is off on production until the owner's AWS steps are done and `SPEAKER_PRESENTATIONS_ENABLED=true` is set. Phases 3 and 4 of the plan are separate and not listed here.

- **MED: deleting an event leaves its presentation files in storage.** The rows go by cascade; nothing removes the objects (speaker delete does, since the review). Read the event's presentation paths before the delete and remove them after, as the speaker route does.
- **LOW: someone who only moderates is offered a general slot** ("Your presentation, not received yet"), and will read as missing once the speakers list shows who has not sent a file (phase 3). Decide whether a moderator is asked for a file at all.
- **LOW: a file sent to the general slot moves under "Other files"** once the speaker gets a talk, and cannot be moved to the talk. Staff can download it and upload it to the talk.
- **LOW: tests owed.** A SpeakerPresentation case in `tests/tenancy/speaker-rls.test.ts`, and route-level tests of the public door (a token for another event, another speaker's presentation id); today the browser test covers a bad token only.
- **LOW: the screen.** Keyboard focus is lost when the Upload button becomes the progress bar; the cards below jump when the Presentations card appears after loading; on the local storage provider the proxy's 10.5 MB limit answers 413 while the card says 200 MB (developers only).

- **LOW (review of `d6dfd99c`): two files of a talk can share a name**, so their Replace and Remove labels read the same. Add the size or time to the label.
- **LOW: the Remove button is small and close to Replace** on a phone. A larger target, or Remove inside a menu.
- **LOW: after the event ends the speaker still sees Replace, Remove and Add**, and each answers "closed". Hide them once the event has ended.
- **LOW: the staff Presentations card shows for a speaker not asked for a presentation.** Staff may still upload one for them, which is intended; consider saying "not asked" on the card.

- **LOW (review of `b334d096`): a nearly full talk can still cancel another person's upload.** With 2 READY files (or 1 with two adds in flight) a new add ends every earlier add in flight, whoever started it: staff adding a backup PDF ends the speaker's video. Accepted for now, because the alternative is refusing the newer add. Fix if it bites: cancel only earlier adds by the same person (`uploadedVia` + `uploadedById`), else refuse with "another upload is in progress".
- **LOW: a clone keeps the event's choice (`speakerProfile` is cloned) but not a speaker's own list** (`Speaker.profileFormItems`), so a cloned speaker follows the event default. Fails safe; copy it in the clone route if organisers ask.
- **LOW: the request email's new wording reaches only events that never saved their own copy** of `speaker-profile-form-request`. A saved copy still says "passport required"; reset it from Email Templates, or add `{{profileFormAsks}}` to it.
## Import from Contacts and reimbursement downloads: what the Nov 19 reviews left (recorded Nov 19, 2026): not started

From the reviews of `387a3604` and `5ff51782` (a full name finds the contact, the paged add-from-contacts dialog, one-click document download).

- **MED: make the registrations import set-based, then raise the limit.** `POST registrations/import-contacts` creates each person one at a time (attendee, serial, registration) inside one transaction with Prisma's 5 second default, holding the event's `RegistrationSerialCounter` row throughout, which public registration, group registration and the CSV import also wait on. One import is therefore capped at 100 (`CONTACT_IMPORT_MAX`), and a timeout now answers `IMPORT_TIMED_OUT` instead of an unexplained failure. The fix: reserve N serials with one increment, `createManyAndReturn` the attendees, `createMany` the registrations; then measure on production and raise the cap. Do not simply lengthen the timeout: the counter row would be held longer.
- **LOW: short common words match too much.** Each word matches anywhere in a name, email or organisation and results are newest first, so "Ali Khan" also brings "Salim" and "Global"; the person can sit a few pages deep. Put exact first-and-last-name matches first, or make a word of two letters or fewer match a whole field.
- **LOW: the public reimbursement upload cuts a file name by UTF-16 unit** (`reimbursement/[token]/documents/route.ts`, `file.name.slice(0, 255)`). An emoji across the cut makes the row's create throw after the file is stored: a 500 and an orphan object. Needs a crafted request (file systems cap names at 255). Use `truncateFilename`.

## The agent's contacts and speakers: what the Nov 18 reviews left (recorded Nov 18, 2026): not started

From the reviews of `bec582ad`, `5bbb3dfc` and `a564d103` (contacts become speakers with all their details).

- **Owner question: should contact lists leaving through MCP be logged like an export?** `list_contacts` returns up to 200 contacts with phone, bio and address to an API key or an OAuth client, and nothing writes a `recordExport` row. Not a regression: `GET /api/contacts` gives the same `contacts.read` holders the same fields. Options: a `recordExport` for `list_contacts` on the MCP door, or phone and address only for `contacts.export.sensitive` there.
- **LOW: the services answer an unreadable Role list with `ROLE_NOT_OFFERED`.** `roleAnswerProblem` returns the `ROLE_NOT_CHECKED` text ("could not check this answer just now") under the same code as a refused answer (`speaker-service.ts`, `registration-service.ts`), so a tool passes "not offered" for what is a retry. Give it its own code (`ROLES_UNREADABLE`, as the tools now use) and a 503 in the REST maps.
- **LOW: `create_speakers_bulk` keeps the old Role refusal** (per row `INVALID_ROLE`, pinned by `mcp-bulk-parity.test.ts`; an organisation that offers no answers is told "must be one of" followed by nothing). Move it to `writtenRoleRefusal` with the single tools.
- **LOW: filling an existing speaker from a contact whose Role answer is retired** is refused by `update_speaker` (the import keeps it through `roleFromRecord`). The tool tells the model to leave role out and say so; keeping it would mean trusting a role read from the same-address contact.

## Session roles: what the Nov 18 review left (recorded Nov 18, 2026): not started

From the review of the seven session roles commits (`77769f0a` to `015463dd`; 0 BLOCKER,
0 HIGH, 2 MED, 8 LOW). Fixed in the follow-up: a save holding an added role checks it again
under a share lock on the organisation row, so a role's duty cannot change, nor the role be
deleted, between resolving and storing it; the server refuses giving someone a role the
organisation hid or the event turned off (`SESSION_ROLE_NOT_OFFERED`), while a holder keeps
it; no role may be named like a built-in's code, and a key listed twice is refused; the
single-add audit carries the added role; a hidden role somebody holds stays an audience; the
picker keeps the role held when the dialog opened; the list is fetched only by those who may
read the programme, with counts only for those who edit it; docs/ROLLBACK.md says an older
image drops the key when it saves.

**LOW, listed, not fixed:**

- **A deleted role's key can come back.** Only held keys are reserved, so a new "Host" made
  after an old one was deleted gets `host` again, and inherits any event's
  `hiddenSessionRoles` entry and any saved bulk-email filter naming it. Fix: keep deleted keys
  in the organisation's settings and treat them as taken. Rare: a role is deleted only while
  nobody holds it.
- **While the list loads, a row holding an added role shows a blank picker** for a moment (the
  built-in fallback has no such key). Cosmetic.

## Panel Discussion / Q&A presets and numbered sessions: what the Nov 18 review left (recorded Nov 18, 2026): not started

From the review of `4b84c150`, `bb5f4eb5` and `e399a17f` (0 BLOCKER, 0 HIGH, 1 MED, 8 LOW).
Fixed in the follow-up: the moderation block numbers its sessions in schedule order
(it followed database order); the number label keeps its 8px gap in Outlook desktop
(a spacer, not a table margin) and its bar keeps 20px in Word; the agent's agenda
resource and the public API reference carry `presenterLabel`; the service rules
(keep an omitted label, clear it when speakers are named, refuse both) are tested
through `updateSession`.

**LOW, listed, not fixed:**

- **The agent cannot make a preset.** `add_topic_to_session` and `create_session`
  take no `presenterLabel`, so "add a Q&A" makes an ordinary topic that reads TBA;
  `list_sessions` returns the code (`ALL_FACULTY`), not the words. Left because
  accepting it changes the MCP tool list, and every connected client must reconnect
  (CLAUDE.md, MCP caching); do it with the next tool-changing deploy.
- **Session-level TBA beside a preset.** `sessionNeedsTba` does not count a preset
  as presented, so a session with nobody named and only presets still shows
  "Speakers TBA" beside "All Faculty". Left for the owner: nobody is named there.
- **A bare "All" on the public pages.** The detail panel says "Presented by: All";
  the public agenda and session page show the phrase alone under the topic. Owner's
  call on the wording.
- **An unknown code is narrowed to null by the editors**, and the next save writes
  null. Only matters if a fourth code is added while an older tab or image is still
  in use.
- **No route test** that the REST schema refuses an unknown code, and the agenda
  export test does not check the phrase in the Speakers column.

## Row security rehearsal: what the Event switch-on left (recorded Nov 17, 2026): not started

Event row security is finished for the code (every query inside a lane, the policy in `prisma/rls/event.sql`, the plan in [SECURITY_AUDIT_ACTION_PLAN.md](SECURITY_AUDIT_ACTION_PLAN.md) §3.1). It was rehearsed by running the whole product as the non-owner database role with every policy applied. The Event policy changed nothing. The rehearsal itself turned up items that are not about Event, and a few things were left on purpose.

**Found by the rehearsal, not about Event**

1. **The import-completion flow fails under row security**, with or without the Event policy (`e2e/import-completion-self-select.spec.ts`: a person imported without a registration type opens their completion link and never sees the type picker). A real gap in another table's lane, on the platform only. Not diagnosed.
   *Nov 18, 2026: closed, it was the harness and not the product.* The spec reads rows through its own database client, which in the hand rehearsal was the restricted role with no tenant named (it sees nothing) and in the first version of `npm run e2e:rls` was the everyday test database on another server. Given the owner connection of the row security database, the spec passes under row security, and it is part of the run.
2. **The e2e seed leaves the denormalised organisation column empty** on its rows (`prisma/seed-e2e.ts` never writes `organizationId`). Row security hides a row with none, so 5 browser tests fail under it for that reason alone. Master does not care. Stamp the column in the seed before the suite is ever run under row security for real.
3. **The non-owner role is refused on `AlertState`** (Postgres 42501, tens of thousands of log lines in a two-minute run). The table has no organisation and no policy; the grant is missing for a table created after the role split ran, or the worker health path reads it as the wrong role. Check the platform bootstrap's grants.
   *Nov 18, 2026: still open.* A full run of `npm run e2e:rls` logged no permission error (the run now fails if one appears), but that run cannot test this: its setup grants on every table AFTER all of them exist, and it does not use the real path (`scripts/bootstrap-rls.ts`). The flood of lines seen on Nov 17 fits the alert feedback loop of item 22, for which a missing grant is one trigger. Check the grants the bootstrap script makes, and what a table created by a later migration gets.
4. **Make the rehearsal a command.** It was done by hand: rebuild the e2e database on the tenancy harness's Postgres, apply the role split and every policy, run the standalone build as `app_user` with `RLS_SET_LOCAL=1` and `DATABASE_URL_OPERATOR` set, then the crawl and the browser suite with no global setup. As `npm run e2e:rls` it would be the one check that sees the whole product under row security, which is what "ready for a second tenant" needs. Size: a setup script, a Playwright config, a section in SANDBOX.md.
   *Nov 18, 2026: done for one organisation* as `npm run e2e:rls` (`e2e/rls/`, `playwright.rls.config.ts`): about four minutes, ending with a check that the app's database role is one the policies apply to and a read of the server log that fails on a refused write, an Event read outside a lane, a request that threw, or a permission error. Not part of `npm run gate` (it needs the tenancy Postgres). The two-tenant half is still by hand.

**Found by the reviews of the three commits: older defects, on the platform only** (master is unaffected: row security is off there; none was introduced by the Event work)

9. **HIGH. Two prune jobs delete what they should keep under row security.** `supporting-document-prune-worker.ts` asks "is this letter claimed by a registration?" and `email-attachment-prune-worker.ts` asks "is this attachment still queued?", each with a plain read and no lane. Under a policy both answers are always "no", so every supporting document past the cutoff and the attachments of queued emails would be deleted, up to the nightly cap. Fix: read through the privileged client, as the other cross-tenant scans do. **Do this before any platform runs these jobs.**
   *Nov 18, 2026: fixed.* Both jobs ask their "is this file still needed" question on the privileged client (`supportingDocumentIsClaimed`, `referencedAttachmentPaths`), proven on a real policy in `tests/tenancy/guard-reads-rls.test.ts`.
10. **HIGH. A sponsor tier that is in use can be removed.** `sponsor-tier-service.ts` checks use inside a plain `db.$transaction` with no lane; under a policy the count is 0, so the refusal fails open.
   *Nov 18, 2026: fixed.* The save runs in the organisation's lane and in a tenant transaction; same test file.
11. **MED. `charge.refunded`** reads the payment and its event before any lane (`stripe-webhook-handler.ts`, acknowledged in its own comment); the per-organisation webhook already knows the organisation and could use it as the lane.
12. **MED. The partner stream door** (`mediamtx-auth` and `external-stream-sweep.ts`) reads policied tables with no lane: on the platform no publish is authorised and an expired key is never cut.
13. **LOW.** The contact page (`/contacts/[contactId]`) has no lane; `auth/verify-email` reads a nested event with none; the stdio MCP transport takes the first organisation it finds as its own; the user-delete route clears speaker links outside a lane; two 404s on the review submissions route log nothing.

**Decisions left open by the reviews**

14. **Tell an unassigned caller "not found" on `POST abstracts/[abstractId]/submissions`?** That route finds the event by its bare id on the privileged client for anyone who does not decide abstracts, then answers "not a reviewer" (403), "abstract not found" (404 with a code) or "event not found" (404). On the platform that lets an account of one tenant confirm that an event id, and an abstract id on it, exist in another. It returns no content and ids are unguessable, but it is the "privilege in the route" the Aug 11 ruling forbids. The fix is to bind the lookup to the caller's own assignment and answer one 404, which changes what an unassigned person is told on master (today 403 "not a reviewer"). The other two callers of that read were bound on Nov 17 with no change to any answer; a test now lists every file that calls it.
15. **Sign-in on one shared address for attendees** (HCP_PORTAL_AND_BRAND_PLAN) would break the rule "a reviewer's, submitter's or registrant's lists are read in the lane the host names": a shared host names no tenant. Decide the lane for those lists before that address exists.

17. **The detector watches Event only.** `RLS_SHADOW=1` reports a query on Event made outside a lane; the six tables of step 5 are not watched, so the week of production lines says nothing about them (the notification routes, the import log, the invoice counter). The lane test and the rehearsal cover them. Widening the detector to those six while the flag is on is a few lines and one more field on the log line.
18. **Rows with no organisation on master after the step 5 deploy.** The old image writes notices and templates between the migration and the swap, and nothing restamps a template or a notice later. Harmless on master. Before the column is ever relied on there, run the migration's UPDATE statements again (they are idempotent).
19. **Small, from the review of step 5**: `createNotification` logs its whole parameter (the title and message of the notice) at error when the write fails; the three stats scripts and `repair-abstract-confirmation-templates.ts` use the plain client with no lane (fine on master); the integration tests create invoice counters unstamped.
20. **`npm run sandbox:setup` cannot bring an old sandbox database up to date.** Its schema step (`prisma db push`) stops with "Use the --accept-data-loss flag" once the schema has gained a unique constraint the old database lacks, and the command guard rightly refuses that flag; the `sandbox` database in the tenancy container is still on a schema from August 2026, so `npm run dev:sandbox` does not work against it today. The Nov 18 check ran on a fresh database beside it (`sandbox_event_rls`, same container). Fix: the owner drops the old `sandbox` database and reruns setup (a docker step, so theirs), or setup learns to rebuild a database that holds only fixtures. The cross-tenant crawl used on Nov 18 (every route asked with the other tenant's ids, answers searched for the other tenant's markers) is a scratch script; it belongs in item 4's command.
21. **What the two-tenant check still cannot show** (review of `764c587d`, Nov 18, 2026). (a) `linkConfirmedRegistrations` (`src/lib/registrant-access.ts`) links unlinked registrations by address with no organisation term, unlike `linkConfirmedSpeakers`: on the platform the lane and the row policy hold it, on master there is one organisation, but nothing in the code says so and no fixture would show a cross-tenant link (an unlinked Globex registration carrying an Acme delegate's address). Add the term, or a fixture that proves the policy holds it. (b) The seed stamps `emailConfirmedAt` directly, so the confirmation link and accepting an invitation, with their link sweeps, have not run with two tenants (item 13 already lists a lane gap in `verify-email`). (c) In `domain-isolation.spec.ts` the registrant test's "none of the other tenant's" half is satisfied by the ownership rule alone, and "a tenant's host is NOT a door" waits 2.5 seconds and checks the address still contains /login, which a slow sign-in also satisfies. (d) The seed hard-codes `serialId: 1`, so it fails on a database where the seeded registration was deleted and the app has since used number 1; and its seeded PAID registration never moves `soldCount`. (e) Stale text: the seed's header and SANDBOX.md still list only the admin, Contact and Speaker, and say "four accounts" above six.
22. **HIGH, on production today as well: the alert path can feed itself.** When the alert system's own first read (`db.alertState.findUnique` in `claimAlertSend`, `src/lib/admin-alert.ts`) fails with an error that is not a retryable connection error, Prisma's error event logs it at error (`src/lib/db.ts`), the logger forwards every error line to the alert path, and the alert path makes the same read again. Nothing ends it short of a restart with `ALERTS_SILENCED_UNTIL` set (that check comes before the read): about 150 lines a second, 114 MB in ten minutes on Nov 18, 2026 (the test server was started with no database). The three raw writes after the first read loop the same way, every line also goes to Sentry (and to SystemLog when the database can be reached), and each new error line starts a chain of its own, so the rate grows. The guard of July 23 covers retryable connection errors only, and the handler skips `systemLog` for exactly this reason but not `alertState`. On production it would start on a wrong or rotated database password, or if that one table could not be read (a missing grant the day the app connects as the restricted role), and would fill the disk in hours. Proposed fix: an error from the alert path's own bookkeeping is logged below the alerting level and never forwarded; every other alert is unchanged, and the alert that was being sent still goes out through the in-memory fallback that already exists. **Waits for the owner's yes: it changes what alerting does** (standing rule: alerts are never downgraded or silenced unasked).
   *Nov 18, 2026: fixed* (owner's yes the same day). A failure of the alert system's own bookkeeping is marked through the async context (`src/lib/alert-bookkeeping.ts`), logged as the warning `admin-alert:state-unavailable` and never forwarded; every other error alerts as before. Proven on a real Postgres (`tests/integration-db/alert-bookkeeping-loop.db.test.ts`: 4 pass, 3 fail with the guard removed) and by repeating the day's failure: a server started with no database wrote 188 lines in a minute, where it had written about 9,000.
23. **21 tables have a policy and no case in the tenancy harness** (counted Nov 18, 2026: 143 policied tables, 21 named nowhere under `tests/tenancy`): AbstractSerialCounter, AbstractSubTheme, Blueprint, BlueprintFile, BlueprintStatusLog, BlueprintTemplate, DtcmIssueRun, DtcmOrder, LivePoll, LivePollVote, PaymentRecord, RegistrationShareLink, SessionProposalSerialCounter, SpeakerProfileForm, SpendRequestQuote, SubmissionShareLink, SupplierProduct, VenueShareLink, WebinarChatMessage, WebinarQuestionVote, WebinarViewerQuestion. Their policies are the uniform shape and are applied, but nothing proves a row of tenant A is invisible to tenant B on them. Stage 2 work: a case each, or one generated case over every policied table.
24. **`npm run e2e:rls`: what its review left** (review of `fc7a7ebb`, 0 BLOCKER, 3 HIGH, 6 MED, about 15 LOW; the HIGH and MED are fixed or are the items above). Not fixed: the run does not see an update or delete filtered to nothing, a read outside a lane on tables other than Event, the worker, or writes no browser spec makes (by design; widen the detector, item 17); the e2e seed is thin (no sessions, abstracts, contacts, budgets or deals, and no super admin, Member or desk account), so many pages are asked with an id that matches nothing; the setup applies `prisma/rls` only, not `prisma/platform/010-user-identity.sql` that the real bootstrap also applies; the setup does not check that no row is left without an organisation; `--max-failures` stops before the log is read and more than one worker reads it too early (the config says so, nothing enforces it); the ignore list and the address-parameter map are hand copies of the ones in `playwright.config.ts` and `route-smoke.spec.ts`; the run shares `.next/standalone` with the gate and must not run beside it.
25. **Audit writes outside a tenant lane** (found Nov 18, 2026 by `npm run e2e:rls`, on its first day). An audit row is stamped with its organisation by the client, and under row security a stamped row is refused unless the lane names the same organisation. The event update route awaited its audit write outside the lane, so every settings save answered "Failed to update event" AFTER the event was saved; nothing had saved event settings in the browser suite until `session-roles.spec.ts`. That route's five audit writes are fixed. **The class is not swept.** A rough count: 265 audit writes in 174 files; 38 of them in 26 files that enter no lane at all (some are called from inside a caller's lane, and a file that has a lane can still write outside it, as this one did), 15 of those awaited directly, which is the shape that turns a good save into a 500. A write that is fire-and-forget loses the row and logs it. Stage 1 work: a lexical test for `auditLog` like the one for Event (`event-lane-ratchet.test.ts`), then the sweep. The AuditLog policy file's note on writers with no organisation at all (sign-in flows) is a separate, owner's decision.
   *Later the same day:* that route's awaited audit write also catches and logs now, so an audit failure cannot fail a save that has committed. The other awaited ones (15 by the rough count) still can.
   **HIGH before switch-on, found by the sweep of item 26: an audit write INSIDE a plain transaction.** Inviting or creating a user (`organization/users`, two of its three transactions), accepting an invitation, asking for a password reset and resetting a password each write an audit row inside a plain `db.$transaction`, and all of them run with no tenant lane. Under row security that write is refused, and a refused statement aborts the whole transaction: the invitation is not created, the password is not changed. The policy file's note assumed these writes were fire-and-forget. This is the first thing the audit sweep must settle, and it needs the owner's ruling the policy file asks for (a privileged lane for audit rows with no organisation, or accept losing them).
26. **Reads that GUARD a destructive action, made outside a lane** (review of `2b8a7b08`, Nov 18, 2026). The event delete route counted invoices, payments and DTCM tickets outside the lane; under row security the counts read 0 and the guard failed open (proven: an event holding an invoice and a payment was deleted). Fixed in that route, with `e2e/event-delete-guard.spec.ts`. **The class is not swept**, and it is the dangerous one: a read outside a lane usually shows an empty page, but one that decides "nothing depends on this, go ahead" destroys data. Items 9 and 10 (the two prune jobs, the sponsor tier check) are the same class. Stage 1 work: find every count or existence check that gates a delete, a prune or a removal, and prove each under row security.
   *Nov 18, 2026: the sweep, first pass.* Method: every file that destroys something (a row delete, a stored file delete: 164 files) was listed with its reads of policied tables that are not written inside a lane-entering call (317 reads in 50 files), then the ones a route, a job or a helper makes with no caller above them were read one by one.
   - **Fixed, and proven on a real policy** (`tests/tenancy/guard-reads-rls.test.ts`, which fails with the fixes taken out): the two cleanup jobs (item 9) and the sponsor tier save (item 10). **Fixed, not proven by a test:** the recording of a DTCM reversal, which was a plain transaction (see the next line but one for what that means).
   - **Photos** (review of `2a05830e`): `deletePhotoIfUnreferenced` counted references through the caller's lane. That is wrong with more than one organisation even inside the right lane: the photos folder is shared and a photo field is a string the caller supplies, so organisation B could name organisation A's file on a speaker, delete the speaker, and the count in B's lane would be 0. It now counts across every organisation on the privileged client.
   - **The privileged client is checked, not trusted** (same review, the MED). `dbOperator` is the ordinary client when `DATABASE_URL_OPERATOR` is unset, so with row security on and that variable forgotten the three file cleanups above would have read "nothing needs this file" and deleted. Each now asks the database first (`operatorSeesEveryTenant`, Postgres's own `row_security_active` for the connected role) and deletes nothing when it cannot see everything; and the app refuses to start with row security on and no separate privileged connection, platform or not (`assertPlatformClaimsRls`).
   - **Plain interactive transactions, measured** (the harness, as the non-owner role): with no lane nothing inside names a tenant (reads empty, writes refused, and a refused write aborts the transaction); INSIDE a lane each model call runs on its own with the tenant named, OUTSIDE the transaction (a write followed by a throw was not rolled back), and a raw query names no tenant. A new one fails `plain-transaction-ratchet.test.ts`; `tenantTransaction` is the way in. Ten existed outside `tenantTransaction` itself: the two above, and eight on the sign-in and account doors (item 25). The BATCH form (`$transaction([a, b])`) is not counted; one of those writes two policied tables (`recordBarcode` in `dtcm-eticket-service.ts`) and under row security its two writes are no longer one transaction.
   - **Read and found in a lane already:** every route file's own in-use refusal (registration types and rates, tracks, hotels and rooms, themes and sub-themes, polls, RSVP items, certificate and email templates, media, billing accounts, speaker documents).
   - **NOT proven, and the bulk of what is left: the services.** About 230 of the 317 reads sit in service files (budgets and spend requests, the CRM, sessions, abstracts, surveys, HR, permission sets, certificates, promo codes) whose functions do not enter a lane themselves and rely on every caller doing so. Their routes do wrap, and the lane guard (`check-tenant-als.sh`) checks that each handler wraps at all, not that each call sits inside the wrap: that is exactly how the event route's counts were outside one. Proving them needs the call graph (the TypeScript compiler, not a text search: a first attempt with a text search was too unreliable to act on) or, better, the detector widened from Event to every policied table (item 17) and run under `npm run e2e:rls` and on production's real traffic. Next step.
   - **Rows with no organisation defeat a guard even in the right lane:** the sponsor tier count goes "through the event" for old rows, but a Sponsor row whose own organisation is empty is hidden by the policy whichever way it is counted. Every writer stamps it and the migration backfilled it; prove none exists on production before switch-on (with item 18 and item 28).
   - **A different failure, found on the way, the safe direction:** three retention jobs scan with no lane and so collect nothing under row security: old agent conversations (`agent-run-prune-worker.ts`), analytics events (`analytics-prune-worker.ts`) and webinar presence rows (`presence-archive-worker.ts`). Nothing is lost; what was promised to be removed stays. They need the privileged client, as the email log job has.
27. **What the alert change left** (review of `2b8a7b08`: 0 BLOCKER, 0 HIGH, 2 MED, 6 LOW; both MED fixed). Recorded, not fixed: while `AlertState` cannot be read, nothing pages about the table itself and the shared dedupe and the hourly ceiling are gone (each container decides alone); `getAlertSilence` swallows a failed read (the only trace is the warning `admin-alert:state-unavailable`), so `/admin/infra` shows "not silenced"; a connection outage that shows only on the bookkeeping statements raises no summarized alert; on Vercel there is no baked commit, so only the address decides whether an instance is local (a Vercel address is never this machine); a `GIT_SHA=` line in the production `.env` would override the image's (not checked on the box: an owner's one-line look). Event DELETE audit rows written before Nov 18 have no organisation and are missing from the Activity feed; a backfill from the actor's organisation is possible.
28. **What the review of `bf54ed15` and `f11c7b55` left** (0 BLOCKER, 0 HIGH, 1 MED, 10 LOW; the MED is fixed: the delete guard's lane is pinned in the gate by `event-delete-financial-guard.test.ts`). Recorded, not fixed:
    - **Before row security is switched on (MED that day): a guard counts THROUGH the policy.** `Payment.organizationId` and `DtcmOrder.organizationId` can be empty, and a row with none is invisible even inside the lane, while the cascade that deletes it ignores row security. An event holding only unstamped payments or DET orders would count 0 and delete. Writers stamp it today and the old rows were backfilled; stage 3 must prove no such row exists on production (item 18), or the delete guards must count on the privileged client.
    - The payment count misses a group payment (no registration on it; it goes with the registration group). Only the invoice count protects it. The guard and the delete are separate statements, so a payment recorded between them is deleted with the event.
    - `isClientCall` rests on the engine's log targets containing `::` (a convention of the engine's, not a contract), and an engine rebuilt after a disconnect takes the context of whoever rebuilt it (only the worker's shutdown does this, as the process exits).
    - No behaviour test for the client-built-outside rule, nor for "a failed audit write answers 200 and logs `event:update-audit-failed`". The source pins in `admin-alert-source.test.ts` are text matches: a reformatted Dockerfile line fails them, and a `GIT_SHA` argument moved to another build stage would pass.
    - `e2e/event-delete-guard.spec.ts` leaves the first invoice and payment in the test database, so `route-smoke.spec.ts`, which falls back to any row of a table, now asks some addresses with those ids where it used a placeholder. Nothing fails; its answers now depend on that spec having run.
29. **What the reviews of the sweep left** (`2a05830e`: 0 BLOCKER, 0 HIGH, 1 MED, 9 LOW; `1198dd76`: 0 BLOCKER, 0 HIGH, 0 MED, 9 LOW; the MED and the LOWs worth it are fixed). Recorded, not fixed:
    - The boot check for the privileged connection compares two strings. Two different strings for the SAME restricted role pass it (a pooled and a direct address, `postgres://` and `postgresql://`): the "privileged" client is then a second pool the policies still bind. The cleanups that delete catch it when they run (`operatorSeesEveryTenant`); the event discovery read and about twenty scans would read nothing, silently. Ask the database at boot about `dbOperator`, as `assertRlsEnforced` asks about `db`.
    - `operatorSeesEveryTenant` is tested only for the answer "yes" on a real database (as the owner). The answer "no" for a bound role, and the photo count across organisations, are covered by mocks alone.
    - The plain-transaction test's pattern misses a client reached through a cast or a call (`getDb().$transaction(`) and wrongly counts a batch held in a variable. Neither shape exists today.
    - The harness test's audit cleanup can run before the fire-and-forget audit write it cleans has landed.
    - "A member of the privileged list whose read can answer delete-it must ask `operatorSeesEveryTenant` first" is a rule in prose; four files follow it and nothing checks a fifth.

16. **`check-tenant-als.sh` reads one line at a time.** Its read-placement check does not see a query written across lines (`db.event` then `.findFirst(` on the next), which is how the template seed escaped every search on Nov 17. The lane test in `event-lane-ratchet.test.ts` does see them, for Event and the six tables; the shell guard's other swept models are still line-based.

**Left on purpose**

5. **Collect the worker's detector lines on or after Nov 23, 2026**, then remove `RLS_SHADOW=1` from the box (the section "Event RLS: the shadow detector in production" below has the query and the steps). The worker was read by hand, job by job, on Nov 17 and three jobs were fixed; the week of lines is now a confirmation, not the inventory. Expect `contacts-central-sync` and `contacts-central-reconcile` to appear: they are master only and outside a lane by design. A staff account or key with no organisation that opens an event route also appears now (`findGatedEvent` reads in the empty lane and logs `tenant:no-org-lane`): expected, and none exists on master today.
6. **Scripts run by hand** are not held to a lane by any test (`scripts/` is not scanned): `repair-drifted-deadlines`, `adopt-ordinary-faculty-type`, `backfill-speaker-companion-registrations` read or write Event outside one. One-off, written for master. A script that is ever run on a deployment with row security must enter a lane or use the privileged client.
7. **A certificate run or a refund attempt with no organisation at all** is worked in an empty lane and logged. Rows from before the columns were backfilled; the platform is born with them filled.
8. **Organization has no row policy** (its own section below) is next in the same pattern, and smaller.

## The gate, the git hooks and the agent command guard: what the Nov 17 review left (recorded Nov 17, 2026): not started

Built Nov 17, 2026 (`398ddca9`, fixes in the commit after it; AGENTS.md rule 5). Review of `398ddca9`: 0 BLOCKER, 3 HIGH, 8 MED, about 20 LOW. The HIGHs and MEDs are fixed. What is below was left, each with why.

**Owner decisions**

- **`prisma migrate dev --create-only` is refused by the guard, and three documents recommend it** (AGENTS.md "Commands", CLAUDE.md "Local database", docs/LOCAL_DEV_DATABASE.md). They say it "writes the file and never touches a database"; it does connect to the database to work out the difference, and can offer a reset when it finds drift, which is the INC-002 prompt. The guard refuses every `migrate dev`. Either the three sentences go, or the guard lets `--create-only` through to a prompt. Until decided the guard is the stricter of the two.
- **A guard script that already fails at HEAD stops every session's commit**, and an agent cannot bypass the hook. That is the intent (the failing guard is fixed first, by whoever is told), but it means one bad push by override blocks all agent work until it is repaired.
- **The test server still reads Stripe and Anthropic values from `.env`.** AWS, Sentry, the cron secret and the IP lookup are neutralised in `playwright.config.ts`; these two are not, because a spec may rely on the Stripe test keys. The route smoke test asks GET only and none of those calls Stripe or a model, so nothing is spent today.

**The 29 rules that are still prose only.** The audit behind this work found 58 "never" rules in AGENTS.md and CLAUDE.md: 15 enforced, 14 partly, 29 not at all. About 15 of the 29 can be checked by scanning the source (a registrant query by `attendee: { email }`, `status: { not: "CANCELLED" }` in a webinar attendee route, `role === "REVIEWER"` in a review path, a direct `deletePhoto()`, `fs` in a route, a second writer of `autoIssueOnSurvey`, an event slug written from raw text, a second importer of the SES send command, and `check-permission-guards.sh`'s hand list of 362 of 526 route files, which should be read from disk). This was the fourth proposal on Nov 17 and was not chosen then. It is the largest remaining gain.

**Route smoke test: more roles and rows** (MED, recorded not fixed: it needs seed work, and a thin check that says it is thin is better than none)

- The e2e seed has five roles (admin, organizer, reviewer, submitter, registrant). No SUPER_ADMIN, MEMBER, ONSITE, CRM_USER, HR_USER or BASE account, so the operator, infra, logs, CRM, HR and budget routes are asked and stop at their refusal.
- Of 44 id parameters in route addresses the seed has a row for 4 (registration, speaker, ticket type, user). The rest are asked with a well-formed id that matches nothing, so those routes are proven not to crash up to their lookup, not past it. The spec prints both lists on every run.
- GET only. A write route that crashes is still found by its own tests or a reviewer.
- Three GET routes write to the e2e database on every run (`email-templates` seeds an event's templates, `organization/login-activity` stamps resolved addresses, `export-bundle` counts against its 5 an hour limit). Harmless on a database rebuilt each run; noted so nobody is surprised.

**Small things left** (LOW)

- The guard cannot tell which repository a command runs in: `git -C /some/other/repo add -A` is refused though it touches nothing here. Rare for an agent; naming the files works.
- Two gates started in the same instant on a stale lock can both take it. Both then fail at the browser step (one port), so the result is red, never a false green.
- The gate copies this checkout's `node_modules` when the lockfile matches the commit's and does not check that the folder really matches the lockfile. A stale folder shows up as a type or build error, not a false pass.
- A gate killed outright (not interrupted) leaves its folder and may leave its server on port 3199. The next gate removes the folder and names the process holding the port; it does not kill it.
- The Claude Code hook fails open when `scripts/agent-command-guard.mjs` is missing (an old checkout): the deny list in the permission file still refuses the plainest spellings.
- The commit hook's check of "what is staged changed while checking" closes a window of about ten seconds to the instant between its last line and git writing the commit. `git commit -m "..." -- <paths>` has no window at all.
- The push hook asks GitHub whether a deploy is running and gives it 10 seconds. With no network that is a 10 second wait on every push.

## Deleting an abstract: what the Nov 17 review left (recorded Nov 17, 2026): partly done

From the review of `35e73eae`, which gave admins abstract delete (0 BLOCKER, 0 HIGH,
1 MED, 6 LOW). The MED and the LOWs are fixed in the follow-up: the audit copy
holds the reviews, one transaction, a confirmation that names the abstract. What
follows was there before the change and is now reachable by more people. The
owner was shown four items (a session topic is not refused; delete on every status;
a reviewer is sent the whole speaker record, which is on the search review's list
above; and, as the fourth, the counts and the rate limit together) and chose the
fourth: "do no 4 for now, leave rest for later".

**Older defects, for the owner to decide:**

- **An abstract scheduled as a session topic is deleted without a word (MED).**
  The route refuses an abstract linked to a SESSION. An abstract linked to a
  session TOPIC (set from the agenda or by the agent) is not checked: it deletes,
  and the topic silently loses its abstract. The list shows no cue for it either.
  Fix: read the topic link as well and refuse on either, with the session's name
  in the message.
- **The delete button is on every status on the list page**, accepted included;
  the abstract's edit page offers delete on a draft only. Decide which is meant.
  If the list should match the edit page, hide the button unless the abstract is
  a draft (the super admin could keep the wider one).
- ~~The event's abstract counts are not refreshed after a delete~~ and ~~no rate
  limit on the delete, its 404 and 400 not logged~~: DONE Nov 17, 2026
  (`fe19836e`). Counts refreshed (they feed the agent's `get_event_stats`, not a
  screen), 60 delete attempts an hour for each person, the three refusals logged.
  The same stale count remains after an abstracts CSV import, which creates
  abstracts and never refreshes the total: not touched.
- **The user menu's permission list is hand-written per role** (`header.tsx`,
  `ROLE_META`), which is how it came to show a cross for something the role
  holds. It also says an Organizer cannot "Review & approve abstracts", which an
  Organizer can. Deriving the list from the permission keys ends the class.

## Abstracts search: what the Nov 17 review left (recorded Nov 17, 2026): not started

From the review of `0418aac8` (0 BLOCKER, 0 HIGH, 2 MED, 9 LOW). Both MEDs are fixed
in the follow-up (one number rule shared with Select by IDs; pasted and typeset
punctuation), with the LOWs about a number found inside other numbers, the
no-match message under a reviewer filter, a reviewer searching by an email they
are never shown, letters with no separate accent, status and presentation type,
a length cap, a clear button, and the test that proved nothing.

**LOW, listed, not fixed:**

- **The search is forgotten when you leave the page.** Open an abstract's edit
  page and come back, and the box is empty. Keeping it in the address (`?q=`)
  fixes it; left because the page's other filters (theme, "No reviewer yet", the
  ticked rows) are forgotten the same way, and it is one decision for all four.
- **The count is not announced** to a screen reader when a search starts.
- **Greek letters are not read as words**: "beta" does not find "β-blockers".
  `src/lib/event-slug.ts` has the map; reuse it if an organiser asks.
- **Abstracts beyond the newest 500 are not searched** (they are not on the page
  at all; its notice says they cannot be ticked, not that they cannot be found).

**Older defect the review turned up, for the owner to decide (not touched):**

- **A reviewer is sent every column of the author's speaker record.** The
  Abstracts list route includes the whole speaker row for each abstract, and a
  reviewer (who opens this page for the abstracts assigned to them) gets it:
  email, second email, phone, honorarium amount, reimbursement items, the
  agreement's IP address and text, tags. None of it is shown to them on screen;
  it is in the response. The reviewer's own page (`/my-reviews`) sends five
  fields. Staff without "See amounts" get the honorarium columns the same way.
  The fix is a `select` of what the page shows, with the email for staff only;
  it changes an API response, so it wants its own change and a look at what
  else reads that list (the exports, the agent).

## Session role picker: what the Nov 17 review left (recorded Nov 17, 2026): not started

From the review of `2d3068a6` (0 BLOCKER, 0 HIGH, 0 MED, 5 LOW). Fixed in the
follow-up: the list is sorted by name, stray spaces in a name no longer defeat the
search, and the test pins the label shown on the row.

**LOW, listed, not fixed:**

- **Two speakers with the same name look the same.** The row shows the name only.
  The Reviewers page uses the same picker with the title and the email in the
  label, which also makes the email searchable. Left because it changes what the
  row shows once picked (a long label in a narrow row) and same-name speakers on
  one event are rare; do it if an organiser meets one.
- **No status on the row.** The topic speakers' picker shows each speaker's status
  (Invited, Confirmed, Declined, Cancelled); the role picker does not, so a
  declined speaker can be made moderator with no cue, as before the change. It
  needs an optional badge on the shared `SearchableSelect`, which the country and
  specialty pickers also use.

**Older defects the review turned up, for the owner to decide (not touched):**

- **A role row left on "Select speaker" fails with a half-empty message.** The row
  is sent with an empty speaker, the server refuses it, and the toast reads
  "Speaker IDs not found in this event: " with nothing after it. The form should
  drop or refuse the empty row with a plain message.
- **The same speaker can be picked in two role rows**; with different roles the
  server refuses the save. The list is not narrowed to speakers not yet chosen.
- **While the speakers are still loading, or the load failed, the form says the
  event has no speakers**, even when editing a session that has roles.
- **No search on three other speaker dropdowns**: the abstract's speaker on the
  Abstracts page, New abstract, and New session proposal.
- In the topic speakers' picker, two same-named speakers share one keyboard
  highlight (`multi-select.tsx` keys its rows by label), and its list is rebuilt
  for every topic on every render.

## Branded public messages: what the Nov 17 review left (recorded Nov 17, 2026): not started

From the review of `73355f9e` (0 BLOCKER, 2 HIGH, 2 MED, 7 LOW). Both HIGHs and both
MEDs are fixed in the follow-up commit, with the LOWs about an unknown timezone, the
crash page's way out, the size of what the layout loads and the log level of an
unknown slug.

**LOW, listed, not fixed:**

- **A page reached by event id is not branded.** `/e/{eventId}/agenda` and
  `/e/{eventId}/register` work (the APIs take an id where the slug belongs), but
  the layout's lookup is by slug only, so a message there has no banner, and the
  live agenda no footer or Contact support. Not fixed because the same lookup
  feeds the page title, the brand colour and the visitor-analytics beacon, whose
  site key is the slug: taking an id there changes all three. Fix it only if
  id links are still in circulation (check the access log first).
- **The footer travels with every public page.** `footerHtml` (up to 10,000
  characters) and the support address are now in the server payload of every
  page of a public event, whether or not a message is shown. All of it is
  already public; it is weight. If it shows up in a page-weight measurement,
  hand over the footer only to pages that can show a message.
- **No test for each page's own condition.** The frame, the fallback, the
  status gate and the agenda's two 404s are pinned; which state of each of the
  20 pages shows which message is not (it was checked by hand and in a browser).
  The four pages that read a failed load as "no such event" were found by review,
  not by test. A page test per form is the size of the e2e suite, so it belongs
  there: one spec that opens each page with a bad slug and a bad token.
- **The message is not announced.** When a message replaces a loading spinner, a
  screen reader is not told. `role="status"` on the card would do it; left
  because it needs a pass with a real screen reader across all the pages.

**Older defects the review turned up, for the owner to decide (not touched):**

- **A draft event's name is public in the page title.** `buildEventMetadata` has
  no status check, so a DRAFT or CANCELLED event's name, the first 160
  characters of its description, its date, venue and banner address are in the
  `<title>` and link-preview tags of every `/e/{slug}/...` page for anyone who
  guesses the slug. The follow-up is one line (return nothing unless the status
  is public); it changes what a staff member previewing a draft sees in the tab.
- **The tenant-scoping guard has a blind window.** `scripts/check-tenant-scoping.sh`
  checks each event lookup together with the 400 characters after it, so a
  second lookup close behind a compliant one is never examined. That is how the
  second read of the public event route and of the agenda route pass. Both are
  safe (they read by the id the scoped lookup returned), but the guard would not
  notice one that was not. Naming that shape in the guard, then examining every
  lookup on its own, closes it.
- **Sign-in and password reset for an event that has ended are a dead end.** The
  event's own sign-in, forgot-password and reset-password pages need the event
  to be Published or Live. After it is Completed they show a message instead of
  the form (the general sign-in page still works). The same rule stops a
  completed event's published agenda from being shown.
- **A button inside a link** on the session page's "Back to Agenda" and the
  survey's "Return to home" (invalid HTML; works in every browser).

## A script policy (Content-Security-Policy) for the whole app (recorded Nov 16, 2026): not started

Owner asked, Nov 16, 2026, after a storage and cookie scan: "worried about xss and csrf and
other attacks". Then: "add to roadmap for now".

**Where things stand, read on Nov 16.** Sign-in lives only in cookies: production's are
`HttpOnly; Secure; SameSite=Lax` with the `__Host-` / `__Secure-` prefixes (read from the
public `/api/auth/csrf`). CSRF is covered twice: `src/proxy.ts` refuses a signed-in mutation
whose `Origin` is another host, and one with no `Origin` unless it carries an API key or a
Bearer token; SameSite=Lax keeps the cookie off another site's form post. XSS defences are in
the code: organiser HTML through `sanitizeHtml` (DOMPurify), stored emails in `sandbox=""`
frames, JSON-LD escaped (`jsonLdText`), the brand colour checked as a hex value, SVG uploads
refused and uploads served `nosniff`.

**The gap.** The app-wide header in `next.config.ts` is `Content-Security-Policy:
frame-ancestors 'self'`: it stops framing, and says nothing about scripts. Only the
`/admin/docs/:path+` route has a real policy. So if a sanitiser bug or a missed spot ever let
a script through, the browser would run it. The cookie is HttpOnly, so a script could not
steal the session, but it could act as the signed-in person while the page is open, and on
the public registration form read the password the form keeps in its tab
(`src/lib/register-draft.ts`, owner's Oct 26 choice).

**Why it is a project, not a header.** The pages load Google Fonts, the Zoom SDK from Zoom's
CDN (`src/lib/zoom/load-embedded-sdk.ts`), Stripe, Sentry, YouTube and Vimeo lobby embeds,
HLS from CloudFront (`HLS_CDN_BASE`), and Next's own inline scripts, which need a nonce
(dynamic rendering per request) or `'unsafe-inline'`. A strict policy shipped in one step
breaks pages in the browser with nothing in the server logs. The ZAP entry below
(§"OWASP ZAP baseline", Sep 18) reached the same conclusion.

**Steps.**
1. `Content-Security-Policy-Report-Only` app-wide, with a report endpoint that logs each
   violation (rate-limited, warn level, so it reaches SystemLog and `/logs`). Breaks nothing.
2. Watch it for a week that includes a live webinar, a paid registration and a check-in day;
   build the allow-list from what it reports, page group by page group.
3. Decide nonce vs `'unsafe-inline'` for scripts. A nonce is the real protection and costs
   static rendering on the pages it covers; `'unsafe-inline'` keeps every page as it is and
   still blocks scripts loaded from other sites.
4. Enforce, public pages (`/e/*`, `/catalogue`) first, then the dashboard; keep the
   report-only header beside it for the stricter next version.

**Smaller, same area:** `poweredByHeader: false` is still not set, so `X-Powered-By: Next.js`
is sent (one line in `next.config.ts`).

---

## A webinar's video source from the agent: what the Nov 16 review left (recorded Nov 16, 2026): not started

`create_event` asks how a webinar is streamed since `6f52fa22` (refused with `WEBINAR_SOURCE_REQUIRED` until the person answers; an API key keeps Zoom).

1. **The Blueprint never asks.** An approved Blueprint whose format maps to WEBINAR calls `createEvent` with no source, so it gets a Zoom webinar even on a server that can run a partner's stream. Same as before the change. Add a source to the Blueprint's webinar draft if partner webinars start coming through it.
2. **An API key cannot make a partner webinar without saying so.** It may pass `webinarSource: "external"`; omitting it is Zoom, by design, since nobody is there to ask.

## Bulk reviewer assignment: what the first version left out (recorded Nov 12, 2026): not started

Built Nov 12, 2026 (CHANGELOG): tick boxes, Select by IDs, the theme and "No reviewer yet" filters, Assign and Remove for the selection, and the pasted reviewer sheet. Left out on purpose, in the order they are likely to be asked for:

- **The same action for the AI agent.** `assignReviewersBulk` already takes `source: "mcp" | "agent"`; what is missing is the tool (`assign_reviewers_bulk`) and its permission line in `tool-permissions.ts`. Until then the agent assigns one pair per call, and `/api/mcp` allows 100 calls an hour, so 350 assignments is most of a working day
- **A role or a conflict flag in bulk.** Everyone is added with the default role (Secondary); a role or a conflict flag is set on the abstract's own Reviewers card. Add a role choice to the dialog only if a committee really works with Primary and Secondary
- **Automatic distribution.** An even split, or a split by theme, with a cap per reviewer. The organiser decides who gets what today; the theme filter makes that quick. Build only when someone asks with a real committee's rule in hand
- **A theme name in the sheet.** "Heart failure devices, Dr Rahman" as a row meaning every abstract of that theme. Today that instruction is the theme filter, Select all, Assign
- **Search on the abstracts list** by title or author. The page has none; Select by IDs and the two filters cover the cases seen so far
- **The sheet as the whole truth.** The sheet only adds. A mode that also removes what the sheet leaves out would need a preview of the removals and must keep assignments with a submitted review

### What the Nov 12 review of `87d819ee` left (recorded Nov 12, 2026): not started

The high and the four medium findings were fixed in `764d933d`. Of the 12 low, the ones that cost a user something were fixed in the commit after that (a result lost when the dialog closed mid-save, a failed pool read shown as an empty pool, the Reviewers link discarding the pasted sheet, names not following a pool that changed, two reviewers in one cell, an unknown skip reason going unexplained, Select by IDs not saying it replaces, the Remove dialog's title, only one ignored line shown). Left, with why:

- **The rate-limit slot is spent before the body is checked**, so a 400 costs one of the 60; and a service failure answers code `UNKNOWN` while a thrown one answers `BULK_ASSIGN_REVIEWERS_FAILED`. Nobody reaches 60 bad requests an hour from the page, and no caller reads the code
- **A review committing in the same instant as a bulk remove** loses its assignment link (the review itself is kept; the single remove always allows this). Closing it needs a row lock inside the transaction; the comment now says what really holds
- **A spreadsheet cell with a line break inside it** loses its second line to "left out". Reading quoted multi-line cells means a real TSV parser; "A / B" in one cell works, and the left-out lines are shown
- **A name's abstract count includes numbers the event does not have**, and **word order is ignored** ("Hassan Ali" finds Ali Hassan). The second is what makes "Rahman, Aisha" work; both are visible in the check step
- **Chinese, Japanese and Korean names** are compared whole (a one-character surname is no longer an initial) but have no test with real committee data
- **The page asks for up to 500 abstracts with their full text.** Fine at today's sizes; an event near the cap would be better served by resolving abstract numbers on the server

Older, found by the same review, not from this work (owner to decide):

- **The reviewer list needs `reviewers.pool.manage`; assigning needs `abstracts.reviewers.assign`.** A custom role holding only the second opens the per-abstract Reviewers card, and now the bulk dialogs, and can pick nobody. No built-in role is affected
- **The single assign route** returns the raw error text on a 500 (`details: err.message`), against its own comment, and has an unlogged 400 (bad JSON) and an unlogged 404
- **A review submitted while its assignment is being removed** (single or bulk) may hit a foreign-key error and show the reviewer a 500. Not reproduced
- **The shared tick box** shows the same tick for "some" as for "all"

## Agenda CSV import with topics: what the Nov 12 review left (recorded Nov 12, 2026)

From the review of `5029717c` (0 BLOCKER, 0 HIGH, 5 MED, 10 LOW). M1, M2, M4 and M5
are fixed in the follow-up commit; M3 is half fixed.

**MED, OPEN, needs the owner: a re-import brings back topics the organiser deleted or
renamed.** Topics are matched by title and a session already on the event only ever
gains topics. So: import the file, delete "Panel discussion" and rename "Talk A" on the
agenda, import the file again for one new session, and "Panel discussion" returns with
a second "Talk A", on every session the file names. Done so far: the result names each
session and the topics it gained, and the dialog, the guide and the import doc say it.
Not done, because it is a product choice: a tick box in the import window, "Add missing
topics to sessions already on the agenda" (on by default, like "Update people already
on the event" for speakers), so an organiser adding sessions can leave existing ones
alone.

**LOW, listed, not fixed:**
- Appending many topics to one existing session runs in the default 5 s transaction
  (a 200-topic poster session could time out, and would on every retry).
- The session row is touched even when nothing is added, so re-importing an unchanged
  file makes an open edit dialog on a matched session save as stale.
- The agent: `add_topic_to_session` does not return the session's new `updatedAt`, so
  `update_session` with a value read earlier answers STALE_WRITE; the tool description
  still says "another agent wrote in between"; `add_speaker_to_session` does not move it.
- The break-item check and the speaker check in `appendSessionTopics` run before the
  lock (as in the neighbouring roster functions).
- A row with a duration but no topic title on an existing session counts as an error
  and as skipped.
- `topicDuration` is read with `Number()`: "0x10" and "1e3" pass, and a huge value
  overflows the column and loses the session with the database's own message.
- The "Agenda Imported" notification counts topics added to existing sessions, and an
  import that only adds topics sends none.
- A topic that already exists is not given a speaker added to the file later, and its
  "speaker not found" error repeats on each import.
- `appendSessionTopics` does not check the title (empty, or over the 255 the dashboard
  allows) or an empty list; its warn lines lack the acting user.

**Older defects the review found (not from this work; the owner decides each):**
- The import drops the track and capacity of a WORKSHOP or SYMPOSIUM row
  (`isBreakRow = sessionType !== "SESSION"` in the import route), silently, since those
  types were added on July 23.
- `addSessionSpeaker` and `replaceSessionRoster` refuse a WORKSHOP or SYMPOSIUM as if it
  were a break item (`type !== "SESSION"`), so the agent cannot add a speaker to a
  workshop; `appendSessionTopics` uses `isBreakSessionType` and accepts one.
- `createSession` returns the database's raw message on an unknown failure, which the
  import shows the organiser as a row error.
- The import's rate limit and its import record use the caller's organisation, not the
  event's; a track the import creates stays when its session is then refused.

## The operator's log tool over MCP: what the Nov 13 review left

`get_system_log_summary` (`src/lib/agent/operator-log-tool.ts`), review of
`41293a3d`. Fixed: the HIGH (no text from a log line leaves), all three MED,
and the LOWs about names, the read's log line, the search pattern and the
reference document. Left, with why:

- **A message NAME can still carry a few words of request text.** About 50
  call sites build `msg` from something other than a route constant, and a
  handful put request text in it (`src/lib/logger.ts` `logApiError`:
  `API Error: ${method} ${path}`). The tool keeps a sentence-like name's first
  six words and withholds any word that looks like a path, and a code-like
  name's first 60 characters, so what can pass is a short fragment, not a
  sentence. LOW. The clean fix is at the call sites: a `msg` is a constant and
  the variable goes in a field.
- **The consent screen does not say the grant can read the log**, and the
  grant lasts 30 days and renews, longer than the page's 48 hour session.
  LOW: only the operator's own grant gets the tool. Say it on the consent
  screen when that screen is next touched.
- **No route-level test demotes an OAuth SUPER_ADMIN mid-session** and expects
  the session to end; the session tests cover API keys and mock the builder.
  LOW: the route's fingerprint includes the role and is the same code for both
  credentials. Add with the next change to `src/app/api/mcp/route.ts`.
- **On the platform instance**, how the database roles treat the log table
  outside a tenant lane is not decided (no policy exists today). Check when
  the platform's roles are built.
- Older, met on the way and not from this tool:
  - **The MCP rate limit bucket for an OAuth token is keyed on 10 characters
    of which 7 are the fixed prefix** (`src/app/api/mcp/route.ts`, `keyPrefix`),
    so unrelated tokens can share a limit and each refresh gets a fresh one.
    MED. Key it on the grant (`oauth:<userId>:<clientId>`).
  - **One address can write to the log table without bound**: every refused
    public request logs a warn line, and `/mcp-authorize` logs a line holding
    text from the address before sign-in, with no limit on the page. MED for
    log volume. Log a refusal once per window per address.
  - **Two call sites log bulk data**: the event edit logs the whole request
    body on a validation failure (`events/[eventId]/route.ts`), and the
    EventsAir client logs an unbounded response body. LOW.
  - **The logger hides `token` and `password` only at the top level and one
    level down.** LOW.

## Person fields owned by the organisation: what the Nov 13 review left

Plan: `docs/ORG_FIELDS_PLAN.md`. The review of step 0a (`78a0b8a6`) and of the
plan found these outside the plan's own steps.

From the review of `45b4ba3b` (step 1c part C2, the picker), Nov 16: 0 BLOCKER,
0 HIGH, 2 MED, 3 LOW, none reachable until a Role list can be saved (1d).
Fixed: MED 1 (a held answer set after the picker mounted inside a `<form>` was
blanked by Radix's hidden native select; reproduced, now ignored) and LOW 2 (the
new-registration and new-speaker forms' Role label pointed at no id). **Must be
done before 1d ships:**

- ~~**MED 2: "no longer offered" is decided from the form's VALUE, not the
  record's stored answer.**~~ DONE Nov 16, 2026 (step 1d part 1): `RoleSelect`
  takes `held` (the eight edit forms pass the stored role), drops a value
  neither offered nor held once the real list is in, and the register page
  marks a refused field and says why. A create form prefilled from an account profile
  holding a retired answer shows it as chosen, and the door refuses it with
  only an "Invalid input" toast; on an edit form, moving off the held answer
  loses it from the list. Fix: a `held` prop that edit forms fill with the
  stored role (only that value gets the item), create-form prefills drop a
  role not on offer, and the register page puts `details.fieldErrors` on the
  fields.
- ~~**LOW 1: while the list loads, or after a failed read, the picker shows
  today's nine**~~ DONE Nov 16, 2026: `usePersonFieldsState` says whether the
  real list is in; until it is, the picker judges nothing (no suffix, nothing
  dropped). and an edit form shows the organisation's own answer as its
  key "(no longer offered)". Fix: expose `isPlaceholderData` / `isError` from
  `usePersonFields` and disable the picker (or drop the suffix) until the real
  list is in.
- **From the reviews of `71760529`, `135979ac` and `24f390fb` (step 1d parts 3
  and 4 and the two-column layout; two independent reviews reconciled, Nov 16:
  0 BLOCKER, 0 HIGH, 4 MED, 9 LOW).** Fixed: all four MEDs (the two name
  editors refused each other; no reload after a refusal; refusals and missing
  lists named the field Role or Specialty; no tests) and LOW 1, 2, 6, 7, 8, 9,
  plus the layout at laptop width and the names' alignment. Left, each only
  visible to an organisation that renames a field, which MM Group does not
  (D16): **M3, rest**, "Choose one of the roles listed" (`ROLE_NOT_OFFERED`,
  returned by services that hold no rules), the pickers' placeholders ("Select
  role", "Select a role (optional)"), the typed-specialty captions on three
  forms ("Specialty (Specific)", "Custom specialty", "Your specialty") and the
  plural wording on the Contacts filters ("All roles", "All specialties") keep
  the usual words: a plural cannot be made from a name, and rewording them
  changes MM Group's live forms for nothing today. Do it with the second
  organisation, with a plural name beside the name if it wants one. **L3**,
  the usual name shows for a moment while a form loads (the caption renders
  today's name first, also in the server's HTML); blanking it until the read
  lands would make every MM Group caption appear late, so the fix is to hand
  the names to the page from the server. **L4**, the agenda page makes one
  extra person-fields read (the import dialog is always mounted; kept five
  minutes). **L5**, a CSV template downloaded in the first moment, before the
  fields load, can still say PHYSICIAN for an organisation that retired it.
  **Deliberate**: each card's title stays the fixed word (Role, Specialty), so
  an admin can find the field whatever it is called now. **Older**:
  `readOwnList` drops a whole saved list when its label is over 60 characters
  (no writer can store one); names and answers refuse control characters but
  not zero-width or direction marks.
- **From the review of `a7e87df6` (step 1d part 2, Role answers in Settings;
  0 BLOCKER, 1 HIGH, 2 MED, 7 LOW; the HIGH, M1, L1 and L4 fixed).** HIGH:
  renames are refused while the contacts feed is connected. **To allow them
  on MM Group one day, an owner decision**: either rewrite the feed's rows
  for the old word on a rename (a PATCH on contacts_centralv1, which also
  rewrites rows from other sources), or make `role` an EA-owned field in
  `mergeWithExisting` for relabelled keys. **M2**, a rename forgets the old
  word, so an old export, a CSV or the inbound feed carrying it reads back as
  no role; keep former labels on the option and read them in `answerKeyFor`
  (only reachable where renames are allowed, which is no organisation today).
  **L2**, a door that read the list before a save and writes after it can
  store a key the save just removed (the Specialty save has the same race;
  only unused answers can be removed). **L3**, an account profile is not
  counted when removing an answer. **L5**, a clash with another answer's
  KEY names that answer without saying it is the key; non-Latin labels get
  keys ANSWER, ANSWER_2. **L6**, the card's disabled Remove explains itself
  only by hover; new rows remount when moved. **L7**, a count failing after
  a successful save answers 500. **Older**: a staff correction of a contact's
  role never reaches contacts_centralv1 either (the same enrich-only rule);
  `formatAttendeeRole` in schemas.ts is now unused; the header of
  person-fields.ts still says Role is a fixed list.
- **From the review of `bef0c980` (step 1d part 1; 0 HIGH, 0 MED, 6 LOW;
  LOW 2 and 4 fixed): LOW 1**, the person-fields read answers 200 with today's
  lists when no organisation resolves, and `ready` counts it, so a picker could
  drop answers against them; the route should say whether the list is the
  organisation's. **LOW 3**, a dropped stale answer is cleared silently; say so
  beside the picker. **LOW 5**, the registration and speaker sheets read
  `held` from the live record, not the snapshot the edit started from, so a
  role changed by someone else during the edit can turn a refusal into a
  blank save. **LOW 6**, no render test of `RoleSelect` (the repo has no
  jsdom); the browser test below covers it. Older: My Details and My account
  do not mark a refused field from the server's `fieldErrors`.
- **LOW 3: nothing tests the picker in a browser against an organisation's own
  list.** Add a Playwright spec with a seeded list and a retired answer.
- **Older:** a list with `allowOther` and an option keyed "Others" yields
  duplicate keys; several Role labels are not tied to their picker (speaker
  page, contact sheet, My Details, my-registration, sign-up);
  `speaker-detail-sheet.tsx` is unused.

From the review of `f2c00da9` (step 1c part C1, the doors), Nov 16: 0 BLOCKER,
0 HIGH, 3 MED, 6 LOW. Fixed: all three MEDs (copied roles, CSV updates, writers
that fell back to today's nine) and LOW 2 (in part), 3, 5, 6. Left:

- **LOW 1: the doors guard can be slipped past.** `TAKES_THE_FIELDS` notices
  only `role: roleAnswer|optionalRoleAnswer`, so a new route with
  `role: z.string()` and no other person field is never classified (the venue
  assistant and certificate templates have a `role` of their own, so the
  pattern needs their exemptions first); and the check that a route reaches an
  answer check matches anywhere in the file, not at the write.
- **LOW 2, rest: route-level tests** of `ROLE_NOT_OFFERED` from the speaker
  and group services and of the stored-value exemption at each edit door
  (the shared check and `createRegistration` are pinned).
- **LOW 4: extra organisation reads.** Walk-in, abstract sign-up and the
  single agent create read the organisation twice; the CSV update rows and
  faculty imported from contacts read it once per row through the services.
- **LOW 5, rest: the refusal says "roles"** whatever the organisation calls
  the field. Follows the label once 1d can change it.
- **Older defect: the MCP schemas for `create_registration`,
  `create_registrations_bulk`, `create_speaker`, `update_registration`,
  `update_speaker`, `create_contact` and `update_contact` have no `role` key**,
  so the agent can set a role only through `create_speakers_bulk`. Add it to
  the schemas when the agent should set roles.
- **Older defect: other copies of a role never check it**: speaker companion,
  `person-details-sync`, speakers imported from registrations or contacts.
  Harmless (they copy stored keys), recorded so a future reader does not take
  them for doors.

From the review of `5c89e2b8` (step 1c part B, the CSV imports), Nov 16: 0
BLOCKER, 0 HIGH, 3 MED, 5 LOW, all latent until a list can be saved. Fixed: M1
(the imports read the organisation strictly: a failed read fails the import
instead of reading cells against today's nine), M2 (fixed export headings,
already in `885b08ee`), M3 (route tests with an organisation's own list and a
failed read), L1, L3, L4, L5. Left:

- **L2, for step 1d: the CSV templates' sample row says `PHYSICIAN`**
  (`csv-import-dialog.tsx`, `import-contacts-csv.tsx`). For an organisation
  without that answer, the template's own sample is refused. Take the sample
  from the organisation's first live answer when lists can be saved.
- **Older defect: the speakers and registrations imports only LOG unread Role
  and Title cells**; unlike the contacts import they tell the person nothing.
  Matters more once lists differ between organisations.

From the review of `2418a41f` (step 1c part A, the readers), Nov 16: 0 BLOCKER,
0 HIGH, 4 MED, 9 LOW, all latent until a list can be saved. Fixed: M1 and L1
(a reply without `labels`, or a stored "constructor", crashed a screen), M2 (the
matcher now ranks exact key, exact label, loose label, loose key, answers null
when two answers tie, and normalises accents), M3 (the contacts filter matches a
stored role exactly, or a key in another case, so it never swaps one answer for
another with the same label; an unknown role filters to nobody), the failure
half of M4 (the contacts feed reads the organisation strictly: a failed read
fails the run instead of writing fallback labels for good), L3 (the
registrations export keeps fixed headings, so a renamed field still reads back
into the import), L4, L5, L6. Left, each for step 1d, which is when a list can
first be saved:

- **M4, rest: a Role LABEL change must re-send every contact to
  `contacts_centralv1`.** The feed sends the label, and its incremental run
  sends only contacts edited since, so after a rename the central table (and
  Mailchimp segments keyed on it) would hold old and new words side by side.
  1d's save of a Role label runs the full reconcile, or the feed moves to the
  key with n8n told first.
- **The save must refuse a list the readers cannot read cleanly** (M2, L7): two
  answers whose keys or labels match once case, accents and punctuation are
  ignored, and the key `__none__` (the filter's "Not recorded").
- **L2: a platform operator acting as another organisation sees its own
  organisation's labels on Contacts** (the person-fields read takes the
  session's organisation, the contacts routes honour `x-org-id`). Display only,
  operator only; event pages are right because the event decides.
- **L8 is step 1c part C:** the detail sheets' edit forms still offer the fixed
  nine (`RoleSelect`) and the staff edit still validates them.
- **L9, tests:** no test runs `buildCentralRows` with contacts from two
  organisations, and the contacts route tests always take the read-failure
  fallback (their `db` mock has no `organization`).

From the review of `6739135d` (Role stored as text, step 1b), Nov 16: 0 BLOCKER,
0 HIGH, 1 MED, 8 LOW. Fixed: the MED (the coordinator's "add people" route took
any text as Role and had relied on the database list to refuse it; it now takes
`optionalAttendeeRole`, and `person-field-doors.test.ts` refuses a free-text
`role:` on any classified route) and LOW 1, 2, 3, 4, 6, 7, 8. Left, with why:

- **LOW 5: the compiler still thinks `roleLegacy` is on every row.** `buildDb()`
  and `buildOperatorDb()` in `src/lib/db.ts` cast the client to plain
  `PrismaClient`, which drops the global `omit` from the types, so
  `row.roleLegacy` compiles and is `undefined` at run time. Typing the omit
  through means retyping both lanes and every helper that takes a
  `PrismaClient`; `role-legacy-unread.test.ts` already fails on any file that
  names the field, which is the guard that matters.
- **Older defect: `presenter-registration.ts:144` casts the speaker's role to the
  nine-value union.** Harmless while every role is one of the nine; it belongs
  to step 1c, which makes every reader take the organisation's answers.

From the review of `f0899baf` (the switches), Nov 13. Fixed: both HIGH, all
four MED, and LOW 4, 7, 8, 9, 11, 12 and the group part of 1. Left, with why:

- ~~A hand-made request can still store a value for a field that is switched
  off.~~ DONE with the event's own choice (Nov 13): public registration, group
  registration, the desk walk-in and abstract sign-up keep only what the event
  asks (`askedOnly`), and leave such a field alone on a record that exists.
  Left, all LOW:
  - **The coordinator's "add people" route** (`registrant/my-group/[groupId]/
    members`) stores Title, Role and Specialty as sent. Its dialog asks Title
    only (hidden when off) and has never asked the other two, so only a
    hand-made request reaches it. Fix with the item below that makes this
    dialog ask what group registration asks: the event is read in the service,
    not the route.
  - **The doors that EDIT a record that exists** (completing a registration,
    My account, the registrant's edit, the submitter's My Details) write what
    they are sent for a field that is off. The form re-posts what the record
    holds, so nothing new is stored.
  - **Public registration on a reused attendee row** leaves an unasked Title
    and Role as the row holds them and writes Specialty as empty. Inconsistent,
    harmless: the row had no live registration.
- From the review of `5dd9cd5f` (the event's choice), left, all LOW:
  - **The event edit stores `personFieldChoices` as sent** (the settings blob
    is not validated key by key). Every reader goes through
    `readEventPersonFieldChoices`, which ignores anything that is not one of
    the three choices, so a bad value means "as the organisation".
  - **On the platform instance, a staff address not mapped to the event's
    organisation** would give the desk form the organisation's rules while the
    walk-in route uses the event's. Not reachable on master. Check when the
    platform's staff addresses are decided.
  - **The event card says "As the organisation (required)" from today's
    defaults while the organisation's switches are still loading** or cannot
    be read. A second's wrong label, never a wrong save.
  - **A form left open across a change keeps the rules it loaded** until it is
    opened again (the page keeps every read for five minutes and a mounted tab
    longer). The desk now recovers by itself; the public forms show the
    route's refusal as "Invalid input" (the older item below).
  - Older, met on the way: the new-account abstract door clears the typed
    specialty of an existing speaker when the form sends it blank while
    "Others" stays; an event's slug has no character rule; public
    registration's duplicate check uses a plain case-insensitive equals (one
    of the "about 30 older uses"); the public forms demand a Title in the
    browser while their routes do not.
- **A request refused for a missing Role or Specialty is refused later than it
  was**: after the per-email limiter on public registration, after the
  password-attempt counter on abstract sign-in, and after an expired
  completion token is deleted. LOW: no account, token use or desk-QR budget
  moves, and a form never sends such a request. The group door's member budget
  was the one real cost and is fixed. Since the event's own choice
  (Nov 13) the desk walk-in is also refused after its two rate limits are
  charged, because the rule needs the event; the desk form checks first.
- **One more read per public POST** for the organisation's rules. LOW, left on
  purpose: it is one row by primary key on a route that already makes dozens
  of reads, and passing the organisation's settings in from each caller would
  make two ways to hand the rule its organisation.
- **When the rules cannot be read, the doors demand everything**, which for an
  organisation with a field off asks for something its form does not show.
  LOW, and deliberate: a registration must not fail closed on a field that IS
  demanded. It is logged (`person-field-rules:read-failed`).
- **The settings route answers a mistyped save with "Invalid input" and no
  field name** (the two saves are one union). LOW: only the settings screen
  calls it, and it sends the right shape.
- **Sign-up, both My Details pages, group registration and the self-edit have
  never demanded a Title**, switch or no switch. Not a defect since Title is
  on or off only (D8); recorded so nobody "fixes" one form alone.
- Older, met on the way: **no public form shows the server's field errors**
  (each toasts "Invalid input"), so any disagreement between a form and its
  route cannot be diagnosed by the person; **a form's own refinements
  (password match) are still held back while the terms box is unticked**; and
  **the coordinator's "add people" route takes Role as free text** and has
  never asked Role or Specialty, while group registration demands both.

- **Clone drops Role, additional email, State, Zip and the free-text specialty
  from the speakers it copies** (`events/[eventId]/clone/route.ts`). LOW, older.
  Not fixed alone: step 0c brings every "record made from another" under the
  declaration, and the clone is on that list.
- **A speaker's companion attendee is made without bio and the free-text
  specialty** (`speaker-companion.ts`). LOW, older. Same reason, same step.
- **The EventsAir import still passes `session.user.organizationId ?? ""`** to
  the contact sync (`import/eventsair/route.ts`). LOW, older; the `?? ""` pass
  of Aug 11 missed it. An empty organisation makes the sync fail and log, it
  cannot write to another tenant. Fix with the next tenancy sweep.
- **The agent's bulk registration tool checks for a duplicate with a plain
  case-insensitive equals** (`agent/tools/registrations.ts`). LOW, older: an
  underscore in an address matches any character, so `a_b@` is refused as a
  duplicate of `a.b@`. It refuses a create, it never links a record, which is
  why it was not in the Nov 10 fix. One of the "about 30 older uses".
- **"Faculty" still reaches `registration_type` in `contacts_centralv1`**, and
  from there Mailchimp, by a second road: the feed collects every
  registration's type name per email with no Faculty filter
  (`contacts-central-sync.ts`, `regTypesByEmail`). LOW, older. Not fixed here:
  it changes what the nightly feed writes, so the readers are traced and the
  owner told first (the INC-007 rule).
- **Staff editing a Faculty registration writes "Faculty" as the contact's
  category** (`registration-service.ts`, the update's contact sync), and My
  Details skips only speaker companions, not Faculty registrations made with
  Add Registration. MED, older. Fixed for the self-edit on Nov 13; the staff
  update is fixed when that caller moves to the builder (step 0b), which makes
  the category a required argument.
- **The event's self-edit writes an attendee row shared by registrations at
  several events** (`PUT /api/registrant/registrations`); My Details skips
  those rows. LOW, older: 78 legacy rows from Feb and Mar 2026, and the write
  is the person's own details. Fix: the same count check My Details uses.
- **The registrations CSV import, four older LOWs** found by the review of
  `831549cc` (`import/registrations/route.ts`): the contact's category takes
  the cell's own casing ("physician") and not the matched type's name; a type
  made on the fly is created outside the per-row try, so a failure there
  answers 500 after earlier rows were saved; a cell "Faculty" still lands
  delegates on an older ordinary type of that name (the Nov 12 ruling left
  such types alone); and the duplicate check, here and in the EventsAir
  import, is a plain case-insensitive equals, so `john_smith@` is refused as
  already registered when `john.smith@` exists. None loses data. Fix with the
  next change to the import.
- **The speakers CSV import syncs a contact for a row that lost a race**
  (`createMany` with `skipDuplicates`: a speaker created between the read and
  the write is skipped, and the sync still runs for it). LOW, older; three more
  fields ride on it since Nov 13. A race between two imports of the same
  person, and the sync only fills.
- **Form fields, what the review of `9e22412a` left** (all LOW unless said):
  a custom-role holder who opens Settings without `users.read` gets a refused
  team list on every load, with a log line each time (older; a person given
  only `formFields.manage` now takes this path, and reaches nothing they
  should not); the count of where an answer is stored leaves out an account's
  own profile and an abstract, so an answer held only there can be removed
  (it still displays); the save's audit entry is written after the
  transaction and can be lost, like the sponsor tiers'; switching Settings
  tabs drops unsaved edits without a warning; an operator acting as another
  organisation gets their own organisation's list (platform only); an answer
  with no Latin letters or digits gives an event no topic page in the
  catalogue (older, `topicSlug`); the save limit is per organisation, so one
  person can use it up for the others; the hook, the picker and the card have
  no tests of their own (they were checked on screen).
- **The fill-blanks write is a read followed by a write** (`contact-sync.ts`):
  a value another request puts on the contact in the few milliseconds between
  is overwritten by the fill. LOW (review of `4dfab626`). One field, same
  person; a conditional write per field would close it and costs a query each.
- **A contact made by the fill path has no category** when the edit did not
  move the type (a contact that was deleted and is recreated by a staff save).
  LOW. The nightly feed takes the type from the registrations themselves, so
  Mailchimp is not affected.
- **The completion form no longer re-sends a type it did not pick**, so a type
  set by the bulk change reaches the contact only once the bulk change itself
  tells it (the item below). LOW.
- **The sign-up door writes the submitted name on the contact** even when the
  speaker record's name is locked and kept. LOW, older.
- **A bulk type change tells the contact nothing**
  (`registrations/bulk-type/route.ts` rewrites each attendee's type and has no
  contact sync). MED, older, found by the review of `f1dad0b8`. Not fixed with
  it: it would start writing a category on many contacts at once, which the
  nightly feed carries to Mailchimp, so the owner is told first.
- **Every contact sync writes the row's first and last name over the
  contact's**, a status-only save included (`contact-sync.ts`). LOW, older, by
  design until now: the name is the one field the sync has always replaced.
  Worth a decision when Step 1 touches names.
- **Staff cannot edit State, Zip or the typed-in specialty** of a registration
  or a speaker from the dashboard, and cannot clear a field from the
  registration sheet (it sends blanks as "not sent"). LOW, older; the second is
  documented in `registration-edit-mapping.ts`.
- **Two test fixtures say less than their titles** (review of `f1dad0b8`): the
  "H4 full profile" speaker update test passes only because its "before" row
  holds no profile columns, and one agent parity test asserts an email that now
  comes from its own fixed row. LOW. Rename and re-fixture when those files are
  next touched.
- **A column can be waved past the new test by naming it "not a person
  field"** in `person-field-contract.test.ts`. LOW, by design: the list is
  short, each entry carries its reason, and a reviewer reads it. No stronger
  guard is worth its cost.

## Registration type naming and the speakers API: what the Nov 12 reviews left (recorded Nov 12, 2026): not started

From the reviews of `f2b53afd` (0 BLOCKER, 0 HIGH, 2 MED, 7 LOW, 1 older MED) and
`c8490537` (0 BLOCKER, 0 HIGH, 6 MED, 9 LOW, 3 older LOW). Fixed in the commit that
added this section: a speaker save writing the API's value back over the stored text
(MED, both reviews), three callers writing "Faculty" over a contact's category (older
MED), the API reference saying nothing about `updatedAt` (MED, documented), and the
false statements in the user guide, CHANGELOG and INC-007.

**MED, recorded, owner decision needed: an ordinary type named exactly "Faculty" beside
the built-in one.** Two sides of one question.
- The registration sheet's type dropdown and bulk Change Type list both as "Faculty".
  Picking the ordinary one moves a faculty member onto a delegate type, and the built-in
  type is then no longer offered, so the sheet cannot move them back.
- Add Registration and Import from Contacts hide the ordinary one from anyone who may
  add speakers (`isFacultyLookalikeName`), so a real, priced "Faculty" category cannot be
  picked there: the only "Faculty" entry gives a complimentary Faculty registration.
- **Owner's answer (Nov 12, 2026): "dont allow Faculty reg type and mention it is
  reserved."** Built the same day (`reservedTypeNameRefusal`): the name cannot be
  created, renamed to, imported, seeded or cloned. What remains is the seven older
  events that already hold such a type, all ended: their pickers still behave as
  described above. Left: nobody registers on an ended event, and deleting or renaming
  the seven types is the owner's call (five of them hold registrations: 2, 3, 5, 2
  and 10).
- Review of `01dced2b` (0 BLOCKER, 0 HIGH, 2 MED, 7 LOW). Fixed: the CSV import's
  refusal told people to blank the cell (MED), the doors test only checked six named
  files (MED), an older type stored as "Faculty " could not save, the Settings save
  hid the reason, and three false sentences in the user guide. Left, with why:
  - Cloning leaves an ordinary "Faculty" behind with an info log and no word to the
    person. The seven that exist are free with no priced rate (read from production,
    Nov 12), so nothing of value is dropped; a priced one cannot be created any more.
  - The agent's refusal has no behavioural test, and `create_ticket_type("Faculty")`
    on an event that has the type now returns the reserved error where it returned
    `alreadyExists`. Left: the message tells the agent what to do instead.
  - "Faculty (speakers)", the name the system falls back to beside an older ordinary
    "Faculty", is not reserved. Older; needs a hand-made type of exactly that name on
    one of the seven events.

**MED, recorded, follows from an owner ruling: a faculty member's profession is no
longer shown.** "Short Faculty everywhere" (owner, Nov 12) means the type column, the
registrations and speakers exports and shared views say "Faculty" for a Faculty
registration. The profession text (`Attendee.registrationType`) is still stored and is
shown nowhere; `role` is a separate field, blank unless set, absent from the speakers
export and from shared views. If the profession is wanted back, the honest place is its
own column, not the type column.

**MED, recorded: the API value moves without `Speaker.updatedAt`.** Documented in the
API reference and the CHANGELOG. Not fixed: bumping the speaker from every registration
write (type change, bulk Change Type, cancel, delete, restore, type rename) touches six
paths for one consumer, whose workflow pulls everything on each run. Revisit if a
consumer moves to `updatedAfter`.

**LOW, left, with why.**
- These still print a Faculty type's own name where the list says "Faculty": the
  Registrations type filter, the sheet's Payment Summary line, the badge on the speaker
  page's Registration card, the check-in desk, the invoices list, the attendee's portal,
  the `{{ticketType}}` email variable and the quote PDF, the Certificates recipients
  filter and CSV, the accommodation and RSVP import dialogs, the contacts central sync,
  the registrations REST API and the agent's `list_registrations`. Every Faculty type on
  production is named "Faculty" since the Nov 12 merge, so nothing differs until one is
  renamed. Left: thirteen call sites for no visible change today.
- A live registration with no type: the screen says "No type yet", the API serves the
  speaker's own text. Left: the API has no better value to give, and an empty one would
  blank the website.
- A shared view with "Include faculty" on merges an ordinary type named "Faculty" and
  the built-in one into one count. Goes away with the first item above.
- While permissions load, Add Registration lists the ordinary "Faculty" for a moment.
  Goes away with the first item above.
- `RegistrationTypeSelect` (the speaker's own-text dropdown) lists type names, so a
  stored "Faculty" shows blank on an event whose built-in type was renamed. Older;
  the dropdown shows only for a speaker with no live registration.
- The speaker detail read still selects `attendee.registrationType`, now unread, and
  several comments still say a Faculty registration is named by profession
  (`speaker-companion.ts`, the two speakers routes, three picker comments). The two
  library headers were corrected; the rest is wording.
- Untested: Add Registration's lookalike filter, the sheet dropdown, the bulk dialog,
  the detail route for a delegate type, and `updatedAfter` against a type change. One
  test in `speaker-registration-type.test.ts` ("names a Faculty registration the way
  the Registrations page does") compares the function with itself.
- From the review of `f2b53afd`: the list read loads the registration's status and
  type for every speaker (one join, no extra query); the single read and the list
  build the value in two places from one function.

## A code that takes the whole fee settles the registration: what is left (recorded Nov 16, 2026)

Owner, Nov 16, 2026, reversing the Nov 12 ruling: the status follows the balance. A code
entered after registering that leaves nothing to pay makes the registration Complimentary
(Inclusive under the sponsor when the sponsor's code covers the fee), as the same code on
the form does. One rule: `paymentStatusForFee` in `src/lib/promo-redeem.ts`.

**Owner step, after the deploy:** run `scripts/settle-promo-covered-registrations.ts` on
the box (dry run first, then `--write`). Production had 14 such rows on Nov 16: 13 on the
4th GCC Hematology Hub and 1 on the Annual Benign Hematology League Summit, all Unpaid,
none with a payment or an open checkout.

**Who a full-fee code does not settle** (`settlementBlocker` in `src/lib/promo-settlement.ts`,
from the review of `a9573a45`: 0 BLOCKER, 0 HIGH, 2 MED, 8 LOW; both MEDs and six LOWs
fixed): a cancelled registration, a group member (the group's invoice pays), and a
registration that already holds a payment. The code still applies and the row reads
"Nothing due"; the status is a person's to set. The script also leaves a payment in
progress (PENDING, or a stored checkout session) to a person; the service closes the
checkout tab when it settles.

**LOW, left: undoing a sponsor's settle leaves the sponsor on the registration.** After an
Inclusive settle, staff set it back to Unpaid and remove the code; `sponsorId` is kept on a
move away from Inclusive (deliberate, so history survives a revert), so the registration
stays in that sponsor's views. Fix: when a code is removed, clear a `sponsorId` that equals
the code's sponsor.

**LOW, left: the staff sheet offers the promo box on a cancelled registration and on a
group member.** The code applies and nothing is settled. Hide the box there.

**Older defects in the same code, for the owner** (not caused by this change):
- LOW: the confirmation page treats Complimentary as paid. A staff-comped registration on
  a priced type with no discount reads "Payment Complete USD 500.00. A receipt has been
  sent to your email." with Download Invoice (`confirmation/page.tsx`). A code-settled
  registration reaches the same text only after a staff type change lets its discount ride
  onto a dearer type (`registration-repricing.ts`), which is the open "refuse or recompute"
  decision under "Type change under a promo code".
- LOW: applying a code to a CANCELLED registration moves the code's `usedCount`, though
  the cancel already released the use; replacing one there releases the old code twice.
- LOW: My registration shows "Registration Confirmed" for a sponsor-paid registration
  still awaiting approval (`my-registration/page.tsx`).
- LOW: an invoice staff issued before a code took the whole fee stays open; nothing
  cancels or reconciles it.
- LOW: a fixed-amount code is not checked against the registration's currency
  (`promoDiscount`): a USD 500 code takes the whole of an AED 500 fee.

**Trade taken: a registrant can no longer undo a mistaken full-fee code themselves.** While
the row stayed Unpaid, the confirmation page and the portal offered Remove. A settled
registration's code is not removed through the promo routes (`ALREADY_SETTLED`), which is
how a code entered on the form has always behaved. Staff undo it: set the payment status
back to Unpaid, then remove the code. If this comes up, the fix is a staff-only "remove the
code that settled this" that returns the registration to Unpaid.

**Older, now reaches more rows: the sheet's tier hint says "remove the promo code to change
the tier"** on a Complimentary registration, where the code cannot be removed until the
status is set back to Unpaid. Say that in the hint.

**Older: the confirmation email is sent at registration**, so someone who registers at the
full fee and enters a full-fee code a minute later already holds an email with the payment
box. Nothing corrects it; the page and the portal show nothing to pay.

## Promo code on the public form: what the Nov 16 review left (recorded Nov 16, 2026): not started

From the review of `73ef6416` (a typed, unapplied code is checked on submit; 0 BLOCKER,
1 HIGH, 2 MED, 6 LOW). The HIGH, both MEDs and LOWs 4 to 8 were fixed in the commit
after it. Left:

**Owner decision: the code check's rate limit.** `validate-promo` allows 10 checks per
15 minutes per address; the register route allows 15 a minute and 100 per 15 minutes,
raised because a hospital or a venue shares one address. Production hit the limit once
(Nov 14, one address, 11 refusals in six minutes, after GCCHH26SEHA ran out). A limited
check no longer costs anyone their code: the form sends the typed code and the register
route judges it. What remains is the Apply button answering "We could not check that
code just now" on a shared address. The limit also slows guessing codes, so raising it
is a trade and not done unasked.

**Older defect, MED: the form does not offer the code field on an event whose codes are
all "every type" codes.** `hasPromoCodes` in `api/public/events/[slug]/route.ts` counts
only codes tied to at least one registration type, while the check and the register
route treat a code tied to none as good for all. No published event is affected today
(two draft test events are). A code that comes by `?promo=` link is offered the field
since Nov 16; a person holding such a code with no link still cannot enter it, registers
at the full fee and enters it on the payment page. Fix: count every active code.

**Older defect, LOW: an accepted code stays green after the registration type changes.**
Only a link's code is checked again on a type change. The register route decides at
claim time, so nothing is granted wrongly; the person sees the old type's saving until
the route answers "not applicable". Fix: check the typed code again when the type changes.

**LOW: a bad code from a `?promo=` link comes back after it is cleared**, when the
registration type changes (the link effect fills it again). There is always a way out
(clear it again). Fix: remember that the person edited the field.

**LOW: no test renders the form.** The submit decision is a tested function
(`resolveSubmitPromo`); the page's use of it is pinned by reading its source.

## Type change under a promo code: what the Nov 13 review left (recorded Nov 13, 2026): not started

From the review of `cbead69f` (a type change is refused while a promo code is on a
registration that still owes; 0 BLOCKER, 0 HIGH, 2 MED, 5 LOW). Both MEDs and three LOWs were
fixed in the follow-up commit.

**A product decision: refuse, or recompute.** The remedy is "remove the code, change the
type, re-apply it". Re-applying can fail (the code expired, was switched off, is limited to
the old type, or its per-email limit is used), removing frees a use someone else can take,
and an UNPAID registration on a sponsor's code loses its sponsor in between. The apply
service already recomputes a discount when the same code is applied again
(`applyPromoCodeToRegistration`, "idempotent refresh"). Recomputing the discount against the
new price inside the type change would lose nothing; it is a larger change (the redemption
row, the code's type limits, the per-email count) and the owner chose the refusal on Nov 13.

**Older defect, for the owner: Bulk "Change type" follows a third rule.** A row holding a
promo code moves type, KEEPS its old price and code, and drops its rate
(`registrations/bulk-type/route.ts`). Physician 500 with 250 off, bulk-moved to Nurse 200,
owes 250 on a 200 type. It is also the obvious way round the refusal above. It reads only
`promoCodeId`, so a discount with no code is re-priced there under the stale discount.

**The same stale discount by three separate saves, not closed:** make an unpaid registration
with a code Complimentary, change its type (allowed: nothing is owed), set it back to Unpaid.
The last step is a plain payment-status change. Closing it needs either the recompute above
or a rule on flipping a discounted registration back to owing.

**LOW, left.** A discount with no promo code (none in production, checked Nov 13) is refused
with "remove the discount" and has no door to remove it. The refusal also fires when the new
type's price equals the old one, where nothing would go stale.

**Older defects the review named, not touched.** The single-row rule re-stamps a PENDING
registration (an open Stripe checkout holds the old amount; Bulk refuses to), and ignores
groups, issued invoices and recorded payments, which Bulk respects. A type change with no
rate on a VIRTUAL unpaid registration stamps the in-person price, not the virtual one.

## Badges: what the Nov 13 review left (recorded Nov 13, 2026): not started

From the review of `b19e5e44` (a bulk badge print says who was left out; 0 BLOCKER, 0 HIGH,
1 MED, 4 LOW). The MED and three LOWs were fixed in the follow-up commit.

**~~Older defect, MED: a cancelled registration selected by id gets a badge when it is paid,
complimentary or free.~~ FIXED Nov 13, 2026** (owner: "cancelled registration, should not
get"). The badge route refuses a cancelled registration by id as Print All always did, and
its refusal says "cancelled" (`badgeRefusal` in `src/lib/badge-print-result.ts`), which also
closed the refusal that counted cancelled rows as "still owes payment" (below).

**Older defect: the 2,500 cap is checked after the payment filter.** The query takes 2,501
rows and the cap compares the admissible count, so on an event with more than 2,500
registrations of which some owe, the print passes without `BADGE_LIMIT_EXCEEDED` and the
people past the 2,501st are neither printed nor counted. Above today's event sizes.

**Older defect, LOW: "Print All (N)" counts the listed rows** (cancelled and virtual
included, and whatever filter the list has), while Print All prints the whole event.

**Older defect, LOW: a blocked pop-up still says ready.** The dialog opens the PDF with
`window.open` after two awaits; if the browser blocks it the toast still says the badges are
ready and the rows are already stamped as printed.

**From the review of `d8552af9` (a cancelled registration gets no badge; 0 BLOCKER, 0 HIGH,
0 MED, 4 LOW, all four fixed), older and left for the owner:**
- A speaker who declined and was confirmed again keeps a CANCELLED Faculty registration
  (`planFacultySettle` in `speaker-companion.ts` never revives it). The door always refused
  it; since the badge fix so does Print Badge, so this is where "This registration is
  cancelled" will meet someone who is attending. The fix is to reactivate the registration
  when the speaker is confirmed again.
- A WAITLISTED registration that is paid, complimentary or free gets a badge (the query
  leaves out CANCELLED only, and the door's rule does not look at the waiting list either).
- Both barcode image routes serve the entry barcode of a CANCELLED registration; the door
  refuses the scan.

**LOW, left: the warning toast looks like the success one** (only the error toast is
coloured, `ui/sonner.tsx`), and nothing tests the dialog itself: removing its read of the
headers fails no test (there is no component test for it).

## Onsite desk: what the Nov 13 review left (recorded Nov 13, 2026): not started

From the review of `5fc01136` (Faculty counts as form-completed, a code that takes the whole
fee owes nothing at the door, the free rates' ways to pay; 0 BLOCKER, 0 HIGH, 3 MED, 3 LOW).
The MEDs and one LOW were fixed in the follow-up commit.

**~~Older defect: a type change with no rate keeps a stale discount.~~ FIXED Nov 13, 2026**
(owner: "ok do it"). `resolveRepricing` refuses a bare type change on an unpaid registration
that holds a promo code or a discount, with the same `TIER_CHANGE_HAS_DISCOUNT` the rate
change gives. Complimentary and sponsor-paid registrations are still not blocked. Left as it
was, and worth a decision: on an event whose types are priced 0 with the money on rates, a
type change that sends no rate stamps the price 0 with no rate, so an unpaid registration
with no code reads as free afterwards (the sheet always sends the rate; the agent may not).

**LOW, left: the desk day summary calls a code-covered unpaid walk-in "unpaid".**
`walkInBucket` in `desk-day-summary.ts` reads the payment status only. A walk-in left
UNASSIGNED (the capture failed) and then given a 100% code from the sheet is admitted by the
door and still counted as money owed on the day sheet. Rare; the row carries no discount
today, so it needs the query widened.

**LOW, a product decision: a free rate named "Inclusive" with no sponsor code.** At the
walk-in form such a rate now takes a sponsor's code only (owner, Nov 13: the rate says who
pays). On an event with no "Sponsor covers the fee" code, nobody can be registered at the
desk on that rate; the desk picks another rate. The public link for an unmarked Inclusive
rate still registers free with no code, and the Walk-in QR's Free tab was not traced for
that rate (`freeDeskRate` leaves out only the Complimentary rate).

**LOW, left: the completion page's words for a Faculty row.** A Faculty row's form link
answers "already completed. Your confirmation and barcode were sent by email", which is
written for someone who submitted the form. No such link is live in production and none can
be sent now; it would need a link sent before an ordinary "Faculty" type became the built-in
one.

**Older defects the review named, not touched.** A change of attendance mode never re-prices
(`updateRegistration`). The badge route, given explicit ids, does not leave out CANCELLED
rows (the door still refuses them). `checkInGate` checks CANCELLED only, so a registration
waiting for approval or on the waiting list is admitted once its payment is admissible.

## Registration counts: what the Nov 12 review left (recorded Nov 12, 2026): not started

From the review of `cd275466` (the Registrations page summary card; 0 BLOCKER, 0 HIGH,
3 MED, 6 LOW) and the owner's report on the 4th GCC Hematology Hub.

**MED, recorded and not fixed: other pages still count cancelled registrations.** The
card now counts live registrations and names the cancelled ones under Total. These
still include them, so each can read higher than the card by the cancelled count: the
event overview tile (`events/[eventId]/page.tsx`), the events list and organisation
dashboard, `refreshEventStats` (`event-stats.ts`) with the agent's `get_event_dashboard`
and the MCP summary, Analytics (total and by type), Communications (which also counts
faculty in "Registrations" and "Unpaid"), and the Registration Types page's per-type
count. The Check-In page already leaves cancelled out and keeps faculty in, a third
rule. Not done with the card because it is one decision across seven surfaces, two of
them read by the agent: decide the one rule (live only, cancelled named) and apply it
through one helper. The user guide says today that the other pages can read higher.

**~~Older defect, MED: a payment reminder reaches a registration that owes nothing.~~ FIXED
Nov 12, 2026** (owner: "if someone is 0 or owes nothing, dont send any payment related
emails"). The reminder, bulk and single, leaves out anyone whose balance is zero
(`excludedAsNoBalance` with the balance from `computeRegistrationRowMoney`), and the
confirmation's payment box is left out when a code covers the whole fee. The payment
status of a registration whose code was entered after registering stayed UNPAID (owner,
Nov 12); reversed Nov 16, 2026: a code that takes the whole fee settles the registration
whenever it is entered (`paymentStatusForFee`).

**Same blind spot, recorded Nov 13, 2026, not fixed: who may watch a webinar.** The door
now admits a registration whose code takes the whole fee (`registrationChargesNothing`,
asked by `isPaymentAdmissible`). The webinar rule (`NOTHING_OWED` in
`src/lib/webinar/viewer-entitlement.ts`) still reads the rate's or type's price alone, so
a PAID webinar registration covered by a code entered afterwards (status UNPAID) would be
refused the room, Q&A, polls and the replay. No production row is in that state (the nine
covered rows are all on conferences). The fix is the same rule as a where clause
(`discountAmount` at least `originalPrice`, a column comparison), kept beside the pure
function so the two cannot drift; it is a security-reviewed rule, so it gets its own
change and its own review.

**Older defects found while fixing it, recorded and not fixed.**
- The payment reminder prints the FULL fee, and its Pay Now link carries the full
  price, for someone who has paid part: `buildPaymentReminderVars` works with
  `totalPaid: 0`. They are rightly still chased; the amount is wrong. The fix is the
  balance in the email, after checking what checkout charges a part-payer.
- A bulk send from the dialog is queued before anyone is counted, so a send with nobody
  to send to (every recipient owes nothing, or a filter that matches no one) answers
  "Email queued" and a minute later shows under Scheduled Emails as sent to 0. The
  dialog shows the count but does not stop a registrations send at 0.

**From the review of `2ee430e4` (0 BLOCKER, 0 HIGH, 3 MED, 7 LOW).**
- MED, recorded and not fixed: **a payment recorded by mistake still counts.** The
  balance counts every Payment row with status PAID, and there is no way to void one. A
  payment recorded on the wrong registration (or a bounced cheque) whose status is then
  set back to Unpaid by hand reads as paid: the list shows it paid, and since Nov 12
  the reminder leaves that person out, where before it chased them by status. Kept,
  because the reminder now agrees with what the page shows; the fix is voiding a
  payment, not a second definition of "owes". The left-out log names the registrations.
- LOW, listed only: a reader without the money permission sees the reminder count by
  status while the server sends by balance; someone 0.01 short is still chased;
  a cancelled registration's single-send refusal gives the "already paid" reason; the
  payments are loaded for every registrations bulk send, not only reminders; nothing
  pins that the two page counts pass the balance.

**Older, found by that review: payment emails that still reach someone who owes
nothing. The first two are HIGH and waiting on the owner.**
- ~~HIGH: **the Chase Unpaid tile** (Communications) opens a CUSTOM email to Confirmed +
  Unpaid, so no reminder rule applies: a registration covered by a code, and an unpaid
  group member, are in its count and its send.~~ FIXED Nov 12, 2026: the tile, and a new
  "Those who owe us" choice in Filter recipients, go by the balance for any email type
  (`chasesBalance`). **Still open, the agent's half:** `send_bulk_email` is always Custom
  and filters by payment status only (its count for the size cap is by status too), and
  its own description names it for the unpaid chase. It needs the same `owesMoney`
  filter as a tool input, which is a tool change (connected clients must reconnect).
- HIGH: **resending a Registration Confirmation** from a registration's sheet, or by the
  registrant from their portal, passes the price with no balance or status check: a
  paid, complimentary, sponsor-paid or group-covered registration gets "Payment
  Pending", Pay Now and the quote. The bulk resend checks; these two do not.
- MED: a VIRTUAL registration's confirmation carries the full price whatever its payment
  status or code (`registration-service.ts`); the completion form's confirmation does
  the same for an explicit Paid or sponsor-paid status.
- MED: the agent's `list_unpaid_registrations` lists by status, zero balances included.
- LOW: a send with email type "template" and the slug `payment-reminder` (API or a
  scheduled row; the dialog does not offer it) fills the amount and skips every audience
  rule. The bulk confirmation's payment box ignores part payments. A registration
  charged to another account is still reminded personally (needs the owner's ruling). A
  retry whose remaining audience now owes nothing is recorded as sent to 0.

**~~Decision waiting on the owner: an event with BOTH an ordinary "Faculty" type and the
built-in one.~~ DECIDED Nov 12, 2026: no "Move to Faculty" feature.** The ordinary type
itself is made a Faculty type by a one-off script, `scripts/adopt-ordinary-faculty-type.ts`
(dry run by default), which also settles the registrations of the speakers on it who
are Confirmed (an Invited speaker's is left and listed, and settles by itself when the
speaker is set to Confirmed) and cancels those of speakers who declined when asked to
(`--cancel-declined`; without it they are left and listed). **Waiting on the owner: run it on production**, each first without `--write`
to read the plan:
`docker exec ea-sys-worker npx tsx scripts/adopt-ordinary-faculty-type.ts --all-upcoming`
(on Nov 12: the 4th GCC Hematology Hub with 34 registrations, and the empty "Faculty"
types of HEMNET 2026 and Big Sky 2027). **Not to be run for the Annual Benign
Hematology League Summit** (owner, Nov 12, 2026, after reading its dry run: "Symposium
speaker is inclusive so it can be as is"): its "Symposium Speaker" type stays an
ordinary type, its 4 registrations keep counting as delegates, and the Registrations
page keeps its note that the type is not the built-in Faculty type. Completed events with a "Faculty" or "Speaker" type that nobody asked to change:
Pan Hematology Summit, Emirates Hematology Best Practices Update, Multiple Myeloma
Forum, Cold Agglutinin Disease, Best of EHA in CLL. From then on a speaker
set to Confirmed settles their Faculty registration by itself (`settleFacultyRegistration`).
Left for the owner by hand: three GCC Hub speakers sit on the Physician type, Unpaid at
150 (reg 028, 043, 044); the rule does not touch a delegate type, the door will refuse
them and a payment reminder will bill them. Not built: settling on a move to Confirmed
covers the status CHANGE only; a registration imported onto a Faculty type for a
speaker who is already confirmed stays as imported until the script, or an edit.

**~~Decision waiting on the owner: a speaker whose registration is on a delegate type
cannot be moved onto Faculty.~~ CLOSED Nov 12, 2026: the team fixed the three by hand
(deleted the Physician registration, then Grant Registration on the speaker, which
makes a Faculty one: #78, #79, #80). No "move to Faculty" on the registration sheet was
built; that route (delete, then grant) is the answer for a registration with no money
on it. The history:** Found Nov 12, 2026 on the 4th GCC Hematology Hub:
registrations 028, 043 and 044 were imported from Contacts as Physician with the Early
Bird rate (150) on Oct 16, each made a speaker seconds later, and "corrected" on the
speaker's own Registration Type dropdown, which only wrote a label (fixed that day: the
speaker now shows the registration's type, read-only). The registration sheet and the
bulk type change both refuse the Faculty type as a destination (Oct 22, 2026), and since
the one-off script made that event's ordinary "Faculty" type a Faculty type, no door is
left. Two ways, offered to the owner: (A) by hand, set Confirmed, Complimentary and
badge type Faculty on the sheet; the person keeps counting as a delegate. (B) let the
registration sheet accept the Faculty type for a registration that belongs to a speaker
and carries no money, with a confirmation naming the fee being waived (on the Heart
Failure Conference about 100 speaker records are abstract presenters on paid types, so
it is a one-click fee waiver). Also open from the same postmortem: nothing on the
Speakers list marks a speaker whose registration is on a paid type and Unpaid; ~~the Add
Speaker form still offers "Registration Type"~~ (done Nov 12, 2026: it states "Faculty
(speakers and committee)" with nothing to pick; a new speaker's profession is no longer
recorded there, so their Faculty registration shows the type's own name on Registrations);
the speaker's own text is still written by the speaker CSV import, the agent's
`create_speakers_bulk`, importing registrations as speakers, abstract sign-up and
cloning, and the speaker PUT still accepts it for a speaker who has a registration (the
read-only rule is the screen's); `src/components/speakers/speaker-detail-sheet.tsx` is imported by nothing; and
**there is no one-step way to bring a contact in as faculty.** The Speakers page lost
its Import from Contacts button on Mar 24, 2026 (`a0790d16`, before the Faculty type
existed; the button, the dialog's speaker mode and the `speakers/import-contacts` route
are all still in the code), so the team imports the contact as a registration, which
asks for a delegate type and a rate, and then imports that registration as a speaker.
The Import from Contacts dialog hides Faculty types, so since the script ran, GCC Hub's
"Faculty" is no longer offered there: the next faculty contact brought in that way
lands on a delegate type, or on none. **Done Nov 12, 2026: the button is back on the
Speakers page** and makes the Faculty registration by itself; the team should use it
(or Add Speaker) for faculty, and Registrations, Import from Contacts for delegates
only. Also done that day: Registrations, Import from Contacts offers "Faculty
(speakers and committee)" itself, so the team's two-step habit now ends on a Faculty
registration.

**From the review of `57a321bc`, `c5b90916` and `e6f3547b` (0 BLOCKER, 0 HIGH, 3 MED,
14 LOW; "those who owe us", Add Speaker, the API's Faculty).** MED: an older worker
ignores `filters.owesMoney` (recorded in `docs/ROLLBACK.md`; the deploy of the release
itself has the same window between the web switch and the worker restart, a few
minutes, once); the tile now reaches Unassigned, Pending and Failed registrations with
a balance (kept, it is the payment reminder's rule, and now said in the changelog and
the picker); Add Speaker's "Faculty" overwrote the contact's category (fixed). LOW
fixed: the filter is refused on non-registration recipients. LOW, left and why: with an
explicit Cancelled status the send is queued then "sent to 0" (nobody is mailed); a
reader who cannot see amounts gets a count by status that can exceed the send (the
server decides; said in the changelog); the page's "Unpaid" card counts by status
beside a tile that counts by balance (two honest numbers, a relabel would fix it); the
Scheduled Emails list does not show which filters a queued send carries (true of every
filter; worth doing for this one, since it is 17 people or everyone); the dialog and
tile behaviour is pinned by source text, not rendered; only Add Speaker in the browser
and Speakers, Import from Contacts save "Faculty" (Import from Registrations, the CSV
import, the agent and a direct API call save the type's name, the cell, or nothing); a
contact whose only profession record was its category ("Nurse", no role) no longer
passes it to a speaker imported from Contacts. Older, LOW: a registration charged to
another account is chased personally (awaiting the owner, above); a payment in another
currency counts as paid toward the balance; a virtual registration stamped 0 on a
priced rate reads as owing the rate.

**The speaker's own registration type is the website's (found Nov 12, 2026).** The
n8n workflow that fills the Webflow People collection reads `registrationType` from
`GET /api/events/{id}/speakers`, which is `Speaker.registrationType`, the text the old
dropdown wrote. So that dropdown was not only misleading: on the speaker page it was
also how the team set what the website shows ("Faculty"). Since `4da1db66` a speaker
who has a registration shows the registration's type and that text cannot be edited on
screen (it is still stored and served). New speakers get "Faculty" written for them
(`SPEAKER_API_REGISTRATION_TYPE`). **Done the same day: the API derives it.** A speaker
whose registration is on a Faculty type is served "Faculty" whatever the stored text
(`speakerApiRegistrationType`; INC-007 in `docs/INCIDENTS.md`). Still open: a speaker
with no Faculty registration (an abstract presenter on a delegate type, or no
registration at all) is served the stored text, which only a speakers CSV import or
the API can correct once they have a registration.
**Never change what that API field returns without checking the Webflow sync.**

**From the review of `9a57f2a5` (0 BLOCKER, 0 HIGH, 2 MED, 9 LOW; the merge script).**
Both MED fixed (the donor type is locked first; the write runs on a real database in
`tests/integration-db/`), and five LOW with them (see the changelog). LOW, left and
why: after a merge, `adopt-ordinary-faculty-type.ts --event --type <kept> --cancel-declined`
reaches the registrations that came from the built-in type too (its dry run lists
them, and the flag is the operator's choice); the dry run does not list what filters on
the KEPT type (a shared view, a pending email or a DTCM section there will include the
people who move, which is the point); the moved seat count is not checked against the
kept type's cap (Faculty rows hold no seat and nothing refuses Faculty on a full type);
`updatedAt` changes on a moved registration (an open sheet gets a stale-write refusal
once). **Older, MED, waiting on the owner: deleting a registration type in the app
checks only its registration count** (`tickets/[ticketId]/route.ts`): a promo code
limited to that type alone becomes valid for EVERY type when its only link is deleted
with the type, shared views, scheduled emails and the DTCM map are left pointing at a
missing id, and the count and the delete are not in one transaction (the same race the
script had). The script's `referencesTo` is the check that route lacks. Older, LOW: two
Faculty types can be made at the same instant (`ensureFacultyTicketType` has no lock
and no unique index); the adopt script makes a second Faculty type on an event that
already has one without a warning (how both events got here).

**From the review of `3212f4c7` (0 BLOCKER, 0 HIGH, 4 MED, 10 LOW; Import from
Contacts as Faculty).** All four MED fixed (the event is inside both grants; no spare
DTCM code is taken; the contact's category is not overwritten; a row that throws is
counted). **Older, MED, waiting on the owner: Add Registration, Faculty has the same
scope gap** (`registrations/route.ts`, the `speakers.create` gate's `eventWhere` is not
used for the event lookup): a role with "add registrations" everywhere and "add
speakers" on webinars only can add Faculty on a conference. No built-in role has that
shape; a custom role could (check the live "Corporate" role's grants). LOW, listed
only: each row refreshes the event's stats, which exclude Faculty; no cap on
`contactIds` and no rate limit (about fifteen round trips a row); the audit row counts
a failed row as skipped; the Faculty type is adopted or made before any contact is
known to exist; someone with a CANCELLED registration is skipped by the delegate
choice and given a second row by the Faculty one; committee members come in with the
plain Faculty badge and no committee tags (Add Registration asks for the role); an
imported Faculty row is marked details-complete though nobody typed the details; an
existing speaker with no registration is not linked to the new row (only Grant
Registration links by address); only the registrations list is refreshed. Older, LOW:
the service's duplicate check is `{ equals, mode: "insensitive" }` (the `_` wildcard);
the delegate half of this route does no contact sync, audit row or stats refresh; a
404 with no log; a declined speaker's FACULTY_ADMIN registration is never offered for
cancelling.

**~~Decision waiting on the owner: one Faculty type per event~~ DECIDED Nov 12, 2026:
yes; built as `scripts/merge-faculty-types.ts`. Waiting on the owner: run it on
production, first without `--write`:
`docker exec ea-sys-worker npx tsx scripts/merge-faculty-types.ts --all`
(expected: GCC Hub keeps "Faculty" and merges "Faculty." with its 6 registrations;
HEMNET keeps the type with 7 and deletes the empty one). The owner's question:
"why so many separate faculty, can we just keep one". Two events hold two Faculty
types, the 4th GCC Hematology Hub ("Faculty", 37 registrations, and "Faculty.", 6) and
HEMNET 2026 (one empty and switched off, one with 7); thirty hold one. Both began with
an ordinary "Faculty" type from the organisation's default list and got a built-in one
beside it before Oct 19, 2026, when adopting the ordinary one replaced making a second.
`ensureFacultyTicketType` returns the OLDEST, so on HEMNET new faculty now land on the
empty type, apart from the other seven. Offered: a one-off script, dry run first, that
moves the registrations onto one Faculty type per event and deletes the emptied one
(first check what else points at a type: its rates and `Registration.pricingTierId`,
promo code restrictions, the DTCM section map in `Event.settings.dtcm`, shared view and
scheduled email filters), and a refusal to create a type named "Faculty" on an event
that already has a Faculty type. Until then: Registrations, Import from Contacts and
Add Registration both add Faculty on the oldest type, whichever that is.

**From the review of `efb00d74` (0 BLOCKER, 0 HIGH, 2 MED, 12 LOW; Speakers, Import
from Contacts).** Both MED fixed: the import reports who was given a Faculty
registration, who was linked to one they already had and who has none, and it puts the
event on each contact. LOW, listed only: the address is stored as the contact holds it
(the siblings lowercase; a legacy mixed-case contact could later become a second
speaker at the abstract door); `created` is the number attempted, not inserted (a race
only); no cap on `contactIds` and no rate limit (import-registrations caps at 500);
no `refreshEventStats`, so the agent's speaker count lags; "keeps it, linked as it is"
is not true of a CANCELLED registration (a new Faculty one is made beside it) and a
linked one with no barcode gets one; the contact's organisation-wide tags are copied
onto the speaker (a contact tagged `Committee` becomes a committee speaker on that
event, which the Webflow sync reads) and not onto the registration; the route asks for
`speakers.import` only, the button also for `contacts.read`, so a custom role with the
first alone can pull a contact in by id; the dialog loads registration types in
speaker mode (a 404 and a log line for a role without them); only the speakers list is
refreshed, not Registrations; the 404 is silent and the audit row holds counts, not
who; the tests mock the registration step whole. Docs: the registration behind the
speaker does not carry bio, custom specialty, tags or member and student ids. Older,
found on the way: **`linkExistingRegistration` and the lookup beside it match by
`{ equals, mode: "insensitive" }`, where `_` is a wildcard, and this decides whose
registration a speaker is linked to** (already listed above; a bulk import from
contacts is the door most likely to meet it); Registrations, Import from Contacts
checks duplicates in exact case and never puts the event on the contact; a Faculty
registration claims no DTCM code (D-1, open); the first import on an event with no
Faculty type adopts or creates one; a malformed body is a 500; the dialog lists the
first 50 contacts only and its select-all misbehaves after a search.

**From the review of `4da1db66` (0 BLOCKER, 0 HIGH, 2 MED, 9 LOW; the speaker shows the
registration's type).** Both MED fixed: the type is named by `displayRegistrationType`,
as on the Registrations page, and the export column is "Type On Registration" so the
speakers import cannot read it back into the speaker's own text. LOW, listed only: the
hidden text still flows to the Contact on every save and cannot be corrected on screen
for a speaker who has a registration; the link in the edit form opens in the same tab
and drops unsaved edits; "it is changed on the registration" sends the organiser to a
sheet that refuses Faculty (the decision above); no test renders the field, so the
dropdown coming back inside the shared component would pass; "has a registration" is
the speaker's pointer alone, so a speaker who registers themselves later is not linked
and keeps the dropdown; a speaker whose registration was cancelled shows the label
beside a card naming the cancelled registration's type. Older, LOW: a refetch after a
settle resets the edit form under the organiser; the export's "Has Companion
Registration" says Yes for a cancelled or a delegate registration; a custom role with
`speakers.read` and no `registrations.read` sees the registration's status and payment
on the speaker page and a link it cannot open.

**Decision waiting on the owner: a speaker's Faculty registration says Confirmed before
the speaker has said yes.** Adding a speaker on the Speakers page makes their Faculty
registration Confirmed and Complimentary at once, while the speaker is still Invited
(`ensureSpeakerCompanionRegistration`). On Nov 12, 2026 production held 32 such registrations made
in the last 90 days. The owner ruled that day, for the one-off script, that a
registration is confirmed once the speaker is, and asked what suits a multi-tenant
system: one rule for every organisation, the registration follows the speaker (Invited
leaves it Pending, Confirmed settles it, a decline stays the organiser's choice), and no
per-organisation switch. Until this is built the system holds two behaviours: the
script leaves an invited speaker's registration Pending, and a speaker added tomorrow
starts Confirmed. To settle before building: what happens to the registrations already
Confirmed for an invited speaker (leave them, or set them back to Pending), whether a
Pending Faculty registration still gets its badge and entry barcode before the yes (the
door accepts a Pending registration on a free type today), and DTCM codes bought for
people who have not confirmed. Do it before the platform instance takes a second
organisation.

**From the review of `d0f29937` (0 BLOCKER, 0 HIGH, 0 MED, 4 LOW; the script settles
confirmed speakers only).** Found sound: status is written by one path, `updateSpeaker`,
so no door confirms a speaker without settling, and the settle keys on the type, so it
works on an adopted type. LOW, listed only: the changelog's "24 settled" on the local
copy is the first rule's figure; a speaker confirmed in the seconds between the script
reading statuses and marking the type is settled by neither (run it again with
`--event --type`); the dry run prints "set the speaker to Confirmed and it settles by
itself", which is true only after `--write`; a checked-in, Unpaid registration of a
speaker still Invited is listed as waiting for the yes. Older, LOW: the header says a
checked-in row is never changed, while a checked-in Unpaid row of a confirmed speaker is
made Complimentary; the script finds the speaker by `sourceRegistrationId` alone, which
is not unique and misses a speaker linked to another registration; a settle that fails
is not tried again (Confirmed to Confirmed is not a change).

**From the review of `2727a13f` (0 BLOCKER, 0 HIGH, 6 MED, 11 LOW).** Five MED were in
the one-off script and are fixed (cancelling is opt-in and never touches a checked-in or
paid row; no speaker record means left; the built-in type is refused). Recorded:
- MED: **after the script an event holds two Faculty types of one name.**
  `ensureFacultyTicketType` returns the OLDEST, and on GCC Hub the adopted type (July)
  is older than the built-in one (October), so new speakers' registrations and Add
  Registration, Faculty go to the adopted type from then on. Both are Faculty types, so
  counts and the door are unaffected; the type filter shows "Faculty" twice, and an
  event that maps DTCM sections per type must map both (GCC Hub has no DTCM set up). The
  two cannot be merged in the app.
- MED: **confirm follows the TYPE, decline follows who made the registration.** A
  speaker's move to Confirmed settles any Faculty-type registration; a move to Declined
  offers to cancel only a system-made one (`createdSource` SPEAKER_COMPANION). For an
  adopted or imported row a decline only reminds the organiser. One of the two keys
  should be chosen for both.
- LOW, listed only: the "settled" notice says Confirmed and Complimentary when only one
  changed; a confirmed speaker whose registration was cancelled on an earlier decline is
  told nothing; the delegate-type notice fires even when that registration needs
  nothing; "money" is read from the payment status alone, not from payment rows; a
  speaker CREATED as confirmed (form, CSV, agent bulk) does not settle a registration it
  links by email; the CSV import settles without reporting it; a role with
  `speakers.update` now changes a registration's status and payment; the script's wait
  for audit rows is a fixed four seconds; the settle does not mint a missing entry
  barcode; the Registrations list can show the old status for up to five minutes.
- Older: `linkExistingRegistration` matches a speaker to a registration by address with
  `{ equals, mode: "insensitive" }`, where `_` is a wildcard (the like-escape rule), so
  a speaker can be linked to another person's registration, and the settle then confirms
  whatever is linked. A price or rate can be put on a Faculty type. The automatic
  adoption writes no audit row. CLAUDE.md says `sourceRegistrationId` is set only on the
  import-registrations path; the companion create and the link by address set it too.

**LOW, listed only.**
- "Added by staff" also covers Import from Contacts and API-key creates; a phone
  sign-up from the desk QR reads "registered online".
- The name advisory misses "Committee", "Chairperson", "Moderator", "Faculty2" and
  flags "Guest of Speaker", "Faculty of Medicine Student".
- `formatCreatedSource` in the registration sheet is a second label list for the same
  enum, and prints the raw value for SPEAKER_COMPANION, FACULTY_ADMIN and
  GROUP_REGISTER (older).
- With the status filter on Cancelled the card reads Total 0 above a table of N rows;
  only the note under Total explains it.
- The "Delegates" label is centred against the tiles plus the lines under them.
- The delegate and faculty split lives in the page, not in the tested helper.

**Older, found by the same review.**
- The card's "Matching the filters" hint and the Faculty row's presence compare against
  rows the server has already filtered by tag or sponsor, so under a tag filter the
  card shows filtered numbers without the hint and the Faculty row can come and go.
- The user guide's "Can I put someone on the speakers' type by hand? No" (the October
  callout on the Registration Types section) is stale since Add Registration, Faculty
  (Nov 10).

## CRM inbox, a sent email's file names: what the Nov 23 review left (recorded Nov 23, 2026): not started

Review of `2094ab6bf`: no BLOCKER, HIGH or MED; 4 LOW, three fixed.

- **LOW, left.** Straight after a reply is sent from the inbox, its file names can be missing until
  the conversation is next fetched: `sendEmail` writes the email log row in the background
  (`void logEmail`), and the conversation is refetched as soon as the reply is recorded. Rare (the
  log write starts first), and gone on the next open.
- Older, met by the review: three stale comments in the Prisma models (`crm.prisma` on what an
  inbound row's `providerMessageId` holds and on `attachments` being inbound only;
  `communications.prisma` on `htmlBody` being opt-in).

## Email fonts: what the Nov 23 review left (recorded Nov 23, 2026): not started

Review of `9a0199bf7` (Open Sans at 14 as the default; font and size menus): no BLOCKER, no HIGH,
2 MED and 3 LOW fixed the same day.

- **Emails sent without the standard layout name no font at all**, so they read in the mail app's
  own default (often Times New Roman) beside Open Sans event mail: CRM reminders
  (`src/crm/reminders-worker.ts`), approval notices (`approval-notifications-worker.ts`), purchase
  orders (`commitment-service.ts`), venue and blueprint notices, the CRM's forward of a sponsor's
  reply, and the operator's alerts and daily digest. Bringing them onto `wrapWithBranding` is the
  fix; it changes their look, so it is a decision.
- **LOW, left.** Choosing a font or size with nothing selected ("choose, then type") holds only
  until the cursor is moved; and "Default" with nothing selected can leave an empty `<span>`.
- **LOW, left.** A template whose own `<style>` block styles `td` no longer reaches the content
  cell, which now carries the default inline. No production template is known to do this.
- **LOW, left.** Italic text in the three web fonts is slanted by the mail app, not a true italic
  (no italic files are served).
- **LOW, left.** Opening and saving a template rewrites a span set in one of the four fonts to
  that font's own fallback list (ending in Verdana).
- **Not yet seen in a real Outlook or Gmail mailbox.** The Outlook guard is the standard one and
  is tested through the CSS inliner only.

Older, met by the review: the bulk email dialog's message and the scheduled-email edit box are
plain text boxes with no editor, so they have no font menus; the menus read only a span's font,
so text whose paragraph or cell carries its own font still shows "Open Sans / 14"; and applying a
font across part of a `{{token}}` splits it, as colour already could.

## Email images and signatures: what the Nov 23 review left (recorded Nov 23, 2026): not started

Review of `835bf0856` (a signature's logo reaches the mailbox): no BLOCKER, no HIGH, 2 MED and
5 LOW fixed the same day.

- **LOW, left.** A signature image wider than its 150px cap and with no size set shows at its own
  width in Outlook on Windows, which ignores `max-width` (and overflows the email past about
  540px). Reading the file's real width when the signature is saved, and writing
  `width="min(real, 150)"` on the image, would settle it; `MediaFile` stores no dimensions today.

Older defects the review met:

- **A short email whose signature logo falls in its first 400 characters loses the event banner**:
  `bodyOpensWithImage` in `wrapWithBranding` takes the logo for a banner the author pasted.
- **The plain-text part carries the signature's raw HTML**, tags and all (`renderTemplatePlain`).
- **`User.emailSignature` is stored unsanitised** and placed raw (staff only).
- **An `<img>` whose attribute value holds a `>`** (`alt="a > b"`) is cut short by the tag pattern.
- **One base address serves every organisation's email images** (`NEXT_PUBLIC_APP_URL`, fixed at
  build time): a second organisation on its own host would send links to the first one's host.

## CRM inbox, sent email in its conversation: what the Nov 23 review left (recorded Nov 23, 2026): not started

Review of `11f39169e`: no BLOCKER, no HIGH, 1 MED (a wrong statement, corrected), 4 LOW.

- **LOW, left.** A link clicked inside a sent email's frame opens inside the frame (the frame is
  fully locked: no new tabs, no top navigation), with no way back but reopening the conversation.
  Opening links in a new tab means loosening the frame's lock, a decision, not a tidy-up.
- **LOW, left.** Each sent email is a fixed-height frame that scrolls on its own; a long
  back-and-forth of inbox replies is a stack of them. Resizing by hand works in Chrome.

Older defects the review met, not introduced by the commit:

- **MED (privacy).** The contact export (`crm-privacy-service.ts`) writes only `textBody` for each
  CRM email, so for every email WE sent the person it gives the cover line, not the message. A
  subject-access export should carry what was sent (`htmlBody`, or its text).
- **LOW.** Remote images load inside the frame. A sponsor's HTML-only message (the older fallback
  path) can carry a tracking pixel that fires when staff open the conversation.
- **Delivery reports stopped on November 18.** Production holds 103 delivery or bounce reports, the
  last on Nov 18, and none for the 279 emails of Nov 20 to 23. Not yet investigated
  (`docs/runbook-ses.md`, `SES_EVENTS_TOPIC_ARN`).

## CRM admin-only catalogue and Reports: what the Nov 12 review left (recorded Nov 12, 2026): not started

Review of `3f2959f5` (the product catalogue and Reports are for admins): no BLOCKER, no HIGH,
1 MED, 10 LOW. Fixed the same day: the role-bound API key door, the Products page's two keys and
its loading state, the VAT-code hint, the archived-product message, the doc statements, the
source test's gaps.

- **MED, an owner decision already taken, recorded so it is not re-found.** `crm.reports.view`
  hides the Reports page and the report tool, not the data: a salesperson still reads every deal,
  owner, value and lost reason on the board and through `GET /api/crm/deals`. The owner was told
  this when asked and chose "Reports page only". If the aim ever becomes "a salesperson does not
  see a colleague's numbers", that is a different piece of work (the board, the deal list, the
  export and the tools scoped to the person's own deals), not a tick on this key.
- **LOW, left.** `GET /api/crm/quickbooks/items` (the QuickBooks product search used only for
  linking) still answers anyone with `crm.write`, though linking is now admins only. It writes
  nothing. Move it behind `crm.products.manage` when that route is next touched.
- **LOW, left.** A CRM User tab left open across the deploy keeps asking `GET /api/crm/reports`
  from Home on each window focus and gets a logged 403 (`auth-guard:crm-reports-denied`) until
  reloaded. Two accounts, gone on reload.
- **LOW, left.** `docs/ROLES_AND_PERMISSIONS.md` and the user guide are corrected; `CLAUDE.md`
  still says CRM_USER works "notes, reports, CSV export" (the owner edits that file).

Older defects the review met, not introduced by the commit:

- **`list_crm_deals` and `get_crm_deal` print a deal's value without asking
  `crm.dealValues.view`** (already recorded below). Since the role-bound key door now judges the
  CRM tools as the key's role, `get_crm_report` hides money correctly there; these two still do
  not, for any caller.
- **Home's "Open pipeline" tile is up to five minutes stale after a deal is created, moved or
  closed**: those mutations do not invalidate the reports cache prefix (only project changes do).
- **`PATCH /api/crm/products/[productId]` with `archived` plus other fields** applies the archive
  and silently drops the fields. Projects refuse the mix (`archiveAlone`); products should too.

## CRM corporate projects: what the Nov 12 review left (recorded Nov 12, 2026): not started

Review of `dfe7cd70` (corporate projects, data and API): no BLOCKER, no HIGH. Two of the three
MED were fixed the same day (a deal's move between event and project is audited with the write;
a deal holding both counts once). This part of the third was recorded instead:

- **The CSV export's new columns have no test.** `GET /api/crm/deals/export` gained a Corporate
  project column, shows the attributed event, and takes its project dates and location from the
  project when the deal has no event. The other callers of the attribution rule are proven on
  Postgres (`tests/integration-db/crm-project-attribution.db.test.ts`); the export is a route
  that builds a file, and has no test of its rows at all, before or after. A route test that
  reads the CSV back would cover the old columns too. Not done now: it is a new harness for
  that route, not a one-line addition.

Review of `e92d660f` (the screens, the agent's tools, the guide): no BLOCKER, no HIGH, 5 MED all
fixed the same day. LOW, listed and not fixed:

- A board or report filter on an archived or unknown project reads "All projects" (the picker
  has no fallback name there); an archived project's page still links "Open on the board".
- Every card drag refetches the whole projects list, which carries every deal of up to 1,000
  projects to feed a filter picker. The picker needs a names-only read.
- Moving a deal between an event and a project does not refresh the reports; the account and
  contact pages keep a renamed project's old name until their own 5 minutes pass; the sponsor
  email's recipient preview is not refreshed after a link (the send re-reads).
- The project page shows "could not load" for a project that does not exist, and an error card
  above stale data when a background refresh fails.
- Open value and Won value show the same dash for no value and for a caller who may not see values.
- The project page's New deal form keeps the old client account after an edit until the dialog
  has been closed once; the board's form can be reset when the projects list lands on a
  `?project=` load.
- The picker shows the newest 100 projects with no hint that more exist, and two Enters in one
  tick can send two creates (the second is refused as taken).
- The deal form starts a project deal in Corporate; `create_crm_deal` with `projectId` leaves the
  category empty. One default, in the service, would end the difference.
- A refused project (name taken, dates out of order) leaves the new client account it created
  first. Same pattern as the deal paths.
- History shows a project's raw id as a changed value.
- The event-or-project choice is a tab list with no panels and a label not tied to it.
- A quote or email from a deal on a project has no VAT rate, no project name in the title and a
  blank `{{eventName}}` (the stated design of the first commit).

Older defects that review found, not from this work, each waiting on a decision:

- **A person who can edit deals but not see their values wipes the value on any edit.** The form
  turns the hidden value into "no value" and the service writes it. Needs a custom role with
  `crm.write` and without `crm.dealValues.view`; worth its own fix.
- `list_crm_deals` and `get_crm_deal` print deal values without asking `crm.dealValues.view`.
- A deal whose event was deleted cannot be saved from the form until a target is picked.
- The event picker has no fallback name: a deal on a draft or cancelled event shows "Select an
  event…" while holding the id.

## CRM inbox, Sent folder: what the Nov 11 review left (recorded Nov 11, 2026): not started

Review of `2870ddb1` (Sent lists only conversations holding an email we sent): no BLOCKER, no
HIGH. Two MED are recorded here instead of fixed, because both turn on the Microsoft 365 setup.

- **No answer written in Outlook has ever been filed on production (owner check).** Read on
  Nov 11, 2026: all 5 outgoing messages on record were sent in the CRM. None came from the
  mailbox copy, and `SystemLog` holds no `crm-inbound:unmatched` line in 30 days, so none was
  refused either: they never arrived. In the same period 60 conversations that sponsors started
  came in through `partnerships@`, none on a deal, 50 still unread, none with an answer on
  record. Either the second mail-flow rule (`CRM capture: mail from partnerships`,
  docs/CRM_INBOX_SETUP.md section 1, step 3) is off, or answers go out from reps' own mailboxes,
  which are never captured (owner ruling). Until one of those changes, Sent holds only what was
  sent in the CRM. The check is the owner's: Exchange admin center, Mail flow, Rules, then
  verify step 2 of that document.
- **A machine-sent email from the mailbox would count as sent.** `processCapture` files any copy
  whose From is the mailbox as OUTBOUND, and asks `isAutomatedMail` of incoming mail only. With
  the second rule on, an out-of-office or automatic acknowledgement on `partnerships@` would add
  an outgoing message to every sponsor's conversation, and Sent would repeat the Inbox again.
  It cannot happen while no outgoing copies arrive. Fix when the rule is confirmed on: do not
  file an automated outgoing copy, with a worker test built from the mailbox's real headers.
  Not done now: it changes what the capture path files, and those headers are not in hand.

## Reviewer emails and the portal: what the Nov 10 reviews left (recorded Nov 10, 2026): not started

Two reviews on Nov 10, 2026 (of the portal fixes `ed074639` / `2be7c0d7` and of the reviewer email
commits `2d5986b1` / `0f77a7ee` / `ad88374f`). Their HIGH and most MED findings were fixed the same
day. These were recorded instead:

- **Owner decision: the setup link is copied to the reviewer's additional email, and accepting it
  counts as proof of the address.** Whoever opens the link first sets the account's password; the
  accept route then marks the address confirmed and claims every unlinked registration and speaker
  record on it. That proof assumed the link reached only the main inbox. The owner chose to copy it
  (Nov 10: "setup invitation can also have additional email but main email gets the account"). The
  speaker's additional-email rule already leaves two sensitive links to the primary address only
  (reimbursement, profile form). Options if this is revisited: send the second inbox a copy without
  the link, or stop treating acceptance as mailbox proof when the invitation was copied.
- **Saved copies of the Reviewer Invitation keep the older wording (one-email change, Nov 10,
  2026).** The built-in wording now gets a reviewer in through `{{portalAccess}}`. Six events
  hold a saved copy from earlier the same day: three with the first fixed text, two with the
  two-button wording, and MEHF2027's, edited by its organiser. They still send
  (`{{setupLink}}` resolves to the portal link for a reviewer who needs no password), but
  they tell every reviewer to set a password. MEHF2027 is the only event with a reviewer
  pool: its organiser replaces the two-button part with `{{portalAccess}}` in the editor.
  For the other five, press Reset to Default when they start reviewing, or delete the
  unedited rows by content hash in a migration. Not done now: a production data change for
  templates nobody is sending (the same call as before).
- **MED, recorded (review of `94a2aee5`): a reviewer who set their password through Forgot
  password still counts as "no password yet".** `reviewerAccountIsSetUp` reads `emailVerified`
  and the role; the reset flow sets a password and leaves `emailVerified` empty, so such a
  REVIEWER account shows "Pending Invitation" for good, and every Send mails them "this is
  your first visit, set your password" with a live link that would replace the password they
  chose. Nothing breaks unless they press it. Not fixed with the review: the honest fix is a
  "password set at" marker on the account (a column, written by accept-invitation, reset and
  change password), and making the reset flow set `emailVerified` instead would change what
  that field means for sign-in. The staff half of the same finding IS fixed (a team account
  on a pool is never mailed a reviewer link). Related, and the owner's earlier decision: the
  set-password link is copied to the event's Auto-CC and the reviewer's additional email, and
  Send invitation to all now does that for every pending reviewer in one press.
- **LOW, listed only (review of `94a2aee5`):** a withdrawn template's saved row can still be
  sent by naming its slug as a saved template in a bulk send (API, agent or schedule;
  `reviewer-pool-invitation` has every token filled); if the gateway cuts the FIRST request of
  Send to all after the server has sent, the page says "failed" and a second press emails
  twice; two organisers pressing at once both email everyone (the lease went with Send
  assignments); a pool id with no account is skipped without a log line; `templateDisplayName`
  is applied to the list and detail reads only (the save response, the agent's list and a
  copy's name still use the stored name); a withdrawn row opened by direct link shows as a
  built-in template whose Reset answers 404, the agent's update can create a hidden row under
  a withdrawn slug, and the event clone copies withdrawn rows forward; the row route passes
  the session's organisation to the sender and Send to all the guard's.
- **Left in place by the one-email change:** the saved `reviewer-assignment` and
  `reviewer-pool-invitation` rows on about 36 events (hidden, `RETIRED_SYSTEM_TEMPLATE_SLUGS`),
  and the unread `AbstractReviewer.notifiedAt` / `notifyClaimedAt` / `notifyClaimToken`
  columns (a column is never dropped). Send invitation to all records nobody, so every press
  goes to everyone; if organisers ask "who have I not emailed", the answer is in the email
  log (`templateSlug = 'reviewer-invitation'`), not on the page.
- **Older, MED: `emailVerified` was read as "has a password": FIXED Nov 10, 2026.** A registrant
  added as a reviewer showed "Pending Invitation" and Send invitation mailed a link that
  replaced their password. One rule now, `reviewerAccountIsSetUp()` in
  `abstract-reviewer-access.ts`, asked by the Reviewers page and the reviewer invitation. It reads the role (only an invited REVIEWER account starts without a
  password); a real "password set at" column would say it directly if a third kind of account
  ever appears.
- **Older, HIGH, awaiting the owner (review of `5c66e67d`, traced by reading, not run): a submitter
  account that never proved its address gets another person's registration as its companion.**
  `speaker-companion.ts` finds a registration on the event by address alone (linked or not) and
  makes it the speaker's `sourceRegistrationId`; the submitter door creates an account with no
  mailbox proof and then calls it. Someone who signs up at an event's abstract door with a
  registered guest's address would read that registration's entry barcode, serial and payment
  status on My Details, and their Save would copy title, organisation, phone, bio, photo and
  additional email onto the guest's attendee record. The three address matches there are also the
  unescaped `equals` (underscore wildcard) and they WRITE, unlike the rest of the list below.
  Likely fix: require the proven address (`accountConfirmed`) before adopting a registration that
  is not linked to the caller, as `upsertEventSpeaker` already does for a speaker record.
- **LOW, listed only (review of `5c66e67d`, the My Details prefill):** a failed suggestion lookup
  logs at `warn`; a suggested bio over 5,000 characters or a city/state/country over 100 is
  refused by the self-edit save with no field named (organiser routes allow 10,000 and 255; none
  on production today); after Cancel the banner still says "press Save"; the cross-event speaker
  read has no organisation filter (the tenant lane confines it on the platform instance, master
  spans organisations); the gate hook and the nudge pay for the suggestion queries and discard
  them; `SuggestedField` is retyped in the page, and "Custom specialty" is not named as still
  missing when "Others" is suggested without one. Also older: the My Details GET's two 404s are
  silent.
- **Older: about 30 other case-insensitive `equals` on addresses** (`grep 'equals: .*mode: "insensitive"'`).
  The eight that decide whose a record is were fixed (`equalsIgnoringCase`). The rest find or
  de-duplicate people (imports, contact matching, sign-up checks): an underscore there can match a
  look-alike address and skip or merge the wrong row. Sweep them onto the helper.
- **LOW, listed only.** A refused invitation still cancels the reviewer's previous link (the token
  is minted before the send); nothing stops an organiser saving the invitation template without
  `{{setupLink}}`; Preview fills `{{organizationName}}` with the organisation's name while the real
  send uses the attendee-facing brand; disabling a system template silently sends the built-in
  default; `certificateCount` on My events is per event, not per registration; the confirm-email
  notice can linger for a session whose token version is behind; a signed-out portal redirect goes
  to the `NEXTAUTH_URL` host (matters once a second hostname serves the portal); the reviewers bulk
  email's additional-email line has no test.

## Webinar streaming: what the Nov 5 security review left for later (recorded Nov 5, 2026): not started

Owner: "will do later". Everything else from that review shipped (publish auth, the viewer rule,
the server-side waiting room, export headers, presence archive); see CHANGELOG, Nov 5.

1. **A dedicated `STREAM_PUBLISH_SECRET`.** It is set nowhere, so the publish passwords Zoom holds
   are derived from `NEXTAUTH_SECRET`; rotating that would silently refuse every custom stream.
   Either set `STREAM_PUBLISH_SECRET` in the box's `.env` (then "Re-send stream settings to Zoom"
   on every upcoming custom-stream webinar), or at minimum add that Re-send step to the
   `NEXTAUTH_SECRET` rotation runbook, which already re-enters the Zoom and EventsAir credentials.
2. **Publish check on the platform instance.** `POST /api/webhooks/mediamtx-auth` looks the key up
   with plain `db` and no tenant; with RLS enforced it finds nothing and refuses every publish.
   Since Nov 12, 2026 the lookup is `streamKeyOwner` in `src/lib/webinar/session-stream.ts` and
   reads two policied tables (`ZoomMeeting`, `ExternalStream`), so the move covers both
   (review of 12c4c8b8).
   Move the lookup to the operator lane (`dbOperator`, allowlisted in `check-tenant-als.sh`) and
   check the meeting's organisation. A precondition for streaming on platform, not for master.
2a. **The publish check's rate limit is one bucket for all of MediaMTX** (review of 15f219c0,
   Nov 12, 2026; not new). Every question arrives from MediaMTX's one address, so the 600 a
   minute in `mediamtx-auth/route.ts` is shared by every publisher. About ten bogus RTMP publish
   attempts a second against the open port 1935 use it up, and a real reconnect (Zoom's, or a
   partner's) is then answered 429 and refused; each attempt also writes a warn line. Fix: count
   by the publisher's address MediaMTX reports, but only when the caller is MediaMTX itself (a
   shared secret on the webhook call, or a caller-address check), since a direct caller could
   otherwise pick its own bucket. Worth doing before the first partner webinar.
2b. **The same single bucket one layer up, at nginx** (review of 132b7d29, Nov 12, 2026).
   MediaMTX asks the webhook at the public address (`authHTTPAddress` in `mediamtx.yml`), so
   every question passes `location /` in `deploy/nginx.conf`: 100 a second, burst 200, counted
   by the one address all of MediaMTX's questions come from. Since Nov 12 our own control call
   is answered before the app's limit, but not before this one: bogus publish attempts on port
   1935 above roughly 100 a second get a share of MediaMTX's questions answered 429, our "who is
   publishing" and "disconnect" among them, and MediaMTX turns each into a refusal. So "cut the
   feed" can still fail during a heavy flood (the service reports it, and the minute sweep
   retries). Fix, on the box per `deploy/NGINX.md`: a `location = /api/webhooks/mediamtx-auth`
   with its own `limit_req_zone` (generous, since the app's own limit and the secret check sit
   behind it), or point `authHTTPAddress` at the app inside the container network, which needs
   an answer for blue/green (MediaMTX would have to follow the live colour). Not verified: which
   source address nginx sees for these calls. Do with 2a, before the first partner webinar.
3. **Shareable HLS URLs (review W-04).** `/stream/live/{key}/index.m3u8` plays for anyone holding
   it while the stream is live. Plan: a short-lived signed HttpOnly cookie scoped to `/stream/`,
   set by zoom-join and renewed by the presence heartbeat, checked by nginx `secure_link` (no app
   call per segment; works with iPhone's native HLS, where a URL token would not reach the segment
   requests). Worth it once any webinar's content is restricted (e.g. HCP-only). Also closes
   cross-tenant playback by key on a shared instance (W-05).
4. **DONE Nov 9, 2026: CloudFront is on** (`E4S57RCP6XUPP`, see [HLS_CDN_PLAN.md](HLS_CDN_PLAN.md)). Original entry: **Viewer capacity: no CDN exists.** No CloudFront distribution, `HLS_CDN_BASE` unset, so the box
   serves every viewer. A t3.large sustains roughly 0.5 Gbps: about 300 to 500 viewers at 1 to 1.5
   Mbps, not the 5,000 the LIVE_STREAMING.md §13 design assumes. Decide CloudFront (then item 3
   becomes CloudFront signed cookies) or a viewer cap before a large custom-stream webinar.
   **Planned Nov 6, 2026: [HLS_CDN_PLAN.md](HLS_CDN_PLAN.md)** (CloudFront, re-verified costs, and
   the fix for §13's cache settings, which as written would have cached nothing).
5. **Per-tenant egress and logs (platform).** Meter streaming egress per organisation and tag
   MediaMTX log lines with it before billing tenants for streaming.

## Organization has no row policy (recorded Nov 16, 2026): before a second tenant, not started

Owner asked on Nov 16 why `Organization` carries no row security and agreed to record it. Nothing
is wrong on master (one organisation, row security off by design). It is a gap for the platform
instance.

**Why it has none.** Two reasons, and neither is "it does not need one":

1. **The coverage test cannot see it.** `__tests__/lib/rls-coverage.test.ts` checks every model
   that carries an `organizationId` column. `Organization` has none: its own `id` IS the
   organisation. So it is not policied, not on `DELIBERATELY_UNPOLICIED`, and nothing fails.
2. **It is read before anyone is identified**, the same problem `Event` has: working out which
   organisation a web address belongs to, the sign-in path, the public brand, the public
   person-fields read, the health check. A policy switched on today would return nothing to all
   of them.

**What it holds that another tenant must never read.** `Organization.settings` carries the
encrypted Zoom, EventsAir and DET eTicketing credentials, the public brand, the person fields,
default registration types and sponsor tiers; the row also carries billing and contact details.
Today the only wall is each query's own `where: { id: organizationId }`, in about 47 files.

**The shape of the fix (the Event pattern, smaller).**

1. A policy on the tenant's own row: `USING ("id" = current_setting('app.current_org', true))`,
   with the same `WITH CHECK`.
2. One sanctioned before-identity read (like `resolveEventTenant`): the columns a signed-out
   page may see and no others, through the privileged client. Never `settings` as a whole.
3. Every other read and write inside the organisation's lane. The settings writers already take
   the row lock inside `tenantTransaction` (`person-field-service.ts`) or `mergeSettingsLocked`
   (a tenant transaction since Nov 16), so most of them are ready.
4. Put `Organization` in the coverage test by name, so the gap is visible until it is closed.
5. A `tests/tenancy` case: tenant A cannot read or write tenant B's row, with and without a
   filter.

**Order.** After Event row security (its discovery pattern is the model, and its sweep touches
the same routes). Size: small next to Event, roughly 47 files against Event's several hundred.

## Event RLS: the shadow detector in production (recorded Nov 5, 2026): web COLLECTED Nov 16; flag stays ON for the worker until Nov 23

**Nov 16, 2026:** eleven days collected from CloudWatch and written into
[SECURITY_AUDIT_ACTION_PLAN.md](SECURITY_AUDIT_ACTION_PLAN.md) §3.1: 115 web routes read Event
outside a lane (three of them writes). **The worker could not be inventoried**: its lines carried
no route and no call site, so they named no job. Owner, Nov 16: keep the flag one more week. The
detector now reports the worker job's name (`asWorkerJob`), so **collect the worker's lines on or
after Nov 23** (a week after the deploy that carries it; the query is in §3.1), add them to §3.1,
then remove `RLS_SHADOW=1` from `/home/ubuntu/ea-sys/.env` and redeploy. The output names the jobs
SEEN reading Event outside a lane; a job that is missing is not cleared unless it did real work
that week (§3.1 lists the ones to read by hand). The steps below are kept
as the record of how it was turned on.

Owner asked to be reminded. The detector shipped in `3bff623a` / `7d701e5b` and does nothing until
the flag is set. A week of production traffic is the real inventory of Event reads that run
outside a tenant lane (worker jobs and rarely used pages a local pass cannot reach), which is
what step 2 of the Event RLS plan is sized from. Full plan: [SECURITY_AUDIT_ACTION_PLAN.md](SECURITY_AUDIT_ACTION_PLAN.md) §3.1.

1. On the box, check the log level will not hide the lines (`info` level):
   `grep -E '^LOG_LEVEL=' /home/ubuntu/ea-sys/.env` must print nothing or `LOG_LEVEL=info`.
2. `echo 'RLS_SHADOW=1' >> /home/ubuntu/ea-sys/.env`
3. Recreate the containers: `./scripts/deploy.sh`, or let the next ordinary push do it.
4. Confirm: `docker logs ea-sys-blue 2>&1 | grep event-query-no-lane | head` (or `ea-sys-green`,
   whichever is live), and the same on `ea-sys-worker`.
5. **After a week:** collect the `event-query-no-lane` lines from the live slot and the worker,
   add them to the inventory in §3.1, then remove the line from `.env` and redeploy.

Safe to leave on: changes no query result, can never throw into a query, at most 500 lines per
container, `info` level only (not written to `SystemLog`).

## A refund-button refund can be counted twice (found Nov 3, 2026): recorded, not fixed

Found reviewing the dependency audit's fixes; the owner chose to leave it for
now. `refundRegistration()` in `src/services/payment-service.ts` books the
refund on the REGISTRATION before calling Stripe, but bumps
`Payment.refundedAmount` only after `stripe.refunds.create` returns, as a lone
statement whose failure is only logged. `charge.refunded` in
`src/lib/stripe-webhook-handler.ts` reconciles against that payment counter,
so it double-counts when:

- the webhook arrives between the Stripe call and the payment update: it sees
  a delta, adds it to the registration a second time and issues a second
  credit note;
- the payment update fails, or the process dies after the Stripe call: the
  sweep in `src/lib/refund-reconciliation.ts` marks the attempt SUCCEEDED but
  never sets the payment counter, so the next delivery double-counts the same
  way.

Options weighed: (1, recommended) the webhook answers 500 while one of our
`RefundAttempt`s on that intent is PENDING, so Stripe retries after the route
finishes, and the sweep sets the payment counter when it confirms an attempt;
(2) book the payment counter in the same pre-Stripe transaction as the
registration and undo it on every rollback path, cleaner but it rewrites the
refund rollback logic; (3) list the charge's refunds and ignore the ones
carrying `metadata.refundAttemptId`, an extra Stripe call per webhook.

## Bot spam on the public forms (recorded Oct 26, 2026): not started

Owner: "we have so many forms, what if bots start spam submissions". Today every public form has per-IP
and per-email rate limits (registration: 15 a minute and 100 per 15 minutes per IP, 10 per 15 minutes per
email), logins are throttled on failures, public account sign-up is off, and nginx caps each IP at 100
requests a second. What is missing:

- **No bot test anywhere.** No CAPTCHA and no honeypot on any public form, so a bot spread over many IPs
  stays under every per-IP limit.
- **Junk content is accepted.** `screenContact` (src/lib/contact-import-blocklist.ts: links in names,
  disposable domains, blocked addresses) was written after spam rows reached the contact store, but it
  only runs on imports, not on the public registration form, the door that spam came through
  (review C11 below).
- **Limits forget.** `checkRateLimit` is in memory: it resets on every deploy and blue and green each keep
  their own.
- **The cost lands on email.** Each spam registration sends a confirmation to whatever address was typed,
  so a bot can use the forms to email strangers, which hurts SES sender reputation for every event.

Proposed, cheapest first (owner to choose; 1 and 2 recommended first):

1. **Honeypot field and a minimum fill time** on every public form: invisible to people, stops most simple
   bots. About half a day, one shared helper.
2. **`screenContact` on public registration, group registration and abstract sign-up**, refusing with a
   logged `warn`. Small: the code exists.
3. **Cloudflare Turnstile** (usually invisible) on registration, group registration, abstract sign-up,
   login and forgot password. Needs the owner to create a free Turnstile site key; costs one small script
   per form and one server check per submission. Same item as point 1 of "Distributed L7 attack
   protection" below.
4. **Rate-limit buckets in Postgres** instead of memory, shared by blue and green and kept across deploys.
5. **An alert** when an event's registrations in an hour run far above normal, so spam is seen the same day.

Until then the remedy is clean-up after the fact, deleting rows by captured id.

---

## Public forms on a phone: a failed tap shows nothing (found Oct 24, 2026): BUILT Oct 26, 2026, except banners

**Built Oct 26** (registration, complete-registration, abstract and proposal
sign-up, group registration, login): a failed submit scrolls to the first
error whatever the field and names what is missing by the button
(`src/lib/form-error-scroll.ts`); fields, pickers and buttons are 44px and 16px
on phones (`.public-form` rules in globals.css), checkboxes answer taps around
them and their label ticks them; the name row stacks; the submit is full width;
every field carries an autofill hint and the phone fields open the number pad;
the group form's labels point at their fields; a "Start registration" button
jumps past the welcome text on phones. Re-measured at 320/360/390px: no
overflow, clipping, small text or small targets left.

**Still open: banners.** Uploads are served at full size; BHS2026's phone banner
is 621 KB, half the page, and the page waits on it (LCP 2.8 s on 4G with a
mid phone). Owner: not now. The option on file is a phone-sized WebP made at
upload, with a one-off script for existing banners.

The original finding follows.

Found during BHS2026 (live, Oct 24). The production web server log shows two
phone visitors on the sponsor link (`/e/BHS2026/register/inclusive`) apply a
valid sponsor code and then never send the registration (iPhone 05:16 UTC,
Android 05:23 UTC); two others on the same link registered within seconds of
applying theirs. No registration was refused in the logs, because the form
stops in the browser before sending.

Reproduced locally at iPhone width on BHS2026:

- **The cause.** Leave any ONE of Title, Country, Specialty or Role empty and tap
  Complete Registration: nothing is sent, the page does not move, and the red
  "is required" message sits 900 to 1,300px above the screen. react-hook-form
  jumps to the first error by focusing it, and these four are custom pickers
  (`TitleSelect`, `CountrySelect`, `SpecialtySelect`, `RoleSelect`) that never
  give it a focusable ref.
- **Same class, complete-registration page.** A registration imported without a
  type must pick one; that check runs in `onSubmit` after the schema
  (`form.setError("ticketTypeId")`), so it never scrolls either. The error is
  ~2,000px above the button.
- **The Title / Position / Organization row** (`grid-cols-[100px_1fr_1fr]`)
  stays three columns on phones: at 320px Position is 68px wide and
  Organization runs past the card edge, label and error included. In
  `register/[category]/page.tsx` (with First / Last name), the complete
  registration page and `submitter-register.tsx`.
- **The button** on complete-registration and submitter is 36px tall and
  right-aligned; 44px and full width on phones is the target.

Fix (front end only, all three public forms: register, complete-registration,
submitter): on a failed submit, scroll to the first error whatever the field
type (pass `onInvalid` to `handleSubmit` and scroll to the field's
`FormItem`, not focus), cover the errors set in `onSubmit` the same way, and show
a line by the button naming what is missing ("Please fill in: Country"); stack
the three-column row below `sm`; full-width 44px button on phones.

Workaround until then: tell the registrant to scroll up for the red text
(usually Title or Country), or register them at the desk.

---

## Registrations page: tools that need a second permission (recorded Oct 22, 2026): not started

From the review of `d1c6efe5` (the Registrations tools now follow permissions,
not the Member role). Each tool shows when the person holds the key its route
checks, but two dialogs also READ data behind other keys:

- **Send Registration Form** (`registrations.import`) loads the registration
  types (`tickets.read`) and sponsors (`sponsors.read`). A custom role with
  import but without those reads opens a dialog with an empty type list and
  403s in the console.
- **Import from Contacts** already asks for `contacts.read` beside
  `registrations.import`; the pattern to copy.
Fix: show Send Registration Form only with `tickets.read` too (sponsors are
optional in the dialog, so degrade instead). Not urgent: every built-in role
and the Corporate role hold all three; it bites only when someone builds a
role with import and without reading registration types. Two cosmetic notes
from the same review, deliberately not fixed: the copy-registration-link button
now shows to plain Members and Onsite (it copies the public URL), and the
toolbar buttons appear a moment after load while the permission check settles.

---

## Per-organisation wording for system labels (recorded Oct 22, 2026): not started

A few words are hard-coded in English and identical for every organisation,
which a second tenant on the platform instance may call something else or use
another language for:

- the speakers' type is created as "Faculty" (`ensureFacultyTicketType`, src/lib/speaker-companion.ts);
- a speaker's registration gets the badge role "Faculty" (same file);
- the exhibitor badge settings match the badge role "Exhibitor" (`EXHIBITOR_BADGE_ROLE`, src/lib/badge-layout.ts).

Already tenant-correct: the TYPE column for a speaker with no profession shows
the speakers' type's own name, so renaming that type on Registration Types is
enough (Oct 22, 2026). Proposed: one organisation-level setting for these
labels, read where each is written, defaulting to today's words so nothing
changes for MM Group. Not needed until a second organisation is onboarded.

---

## Distributed L7 attack protection (recorded Oct 17, 2026): not started

Current per-IP / per-email rate limits are blind to a distributed attack where
thousands of bots each stay under the individual threshold but collectively
overwhelm the system. The in-memory rate-limit store also resets on container
restart. This item covers hardening against that scenario.

**Priority order (owner to decide scope):**

1. **CAPTCHA on public forms** — Add Cloudflare Turnstile (free) to the login,
   public registration, and password-reset forms. Makes each bot pay a per-request
   cost. ~2 hours to integrate.
2. **nginx global rate limit on auth endpoints** — A `limit_req_zone` keyed on the
   URI pattern (not per-IP) so `/api/auth/*` gets a hard aggregate ceiling
   (e.g. 200 req/s total). One config change in `deploy/nginx.conf`.
3. **AWS CloudFront + AWS WAF** — Edge-layer protection. WAF rate-based rules can
   cap aggregate requests across all IPs; managed rule groups catch bot signatures,
   credential stuffing, and known-bad IP reputation. CloudFront absorbs bandwidth
   before it reaches the t3.large. ~half a day to set up; ~$5/month WAF + $1/M
   requests CloudFront.
4. **Global in-app request budget** — A second rate-limit check that counts ALL
   requests to a given endpoint in a sliding window (not per-IP). When the global
   count exceeds a threshold, start returning 503 or requiring proof-of-work.
5. **Fail2ban → WAF IP-set escalation** — Extend the existing `infra/fail2ban/`
   setup to push offending CIDRs into an AWS WAF IP-set for distributed patterns.

Related: `docs/DDOS_RESPONSE_PLAN.md` (incident response),
`docs/AWS_OPERATIONS.md` §4 (static security posture).

## Session cookie size: keep permissions out of the JWT (recorded Sep 30, 2026)

The session JWT carries `procurementPermissions`, so the cookie grows with every
role a person holds. On Sep 30 a 12-permission role pushed the `Set-Cookie` on
`/api/auth/session` past nginx's 4k header buffer and the sidebar lost the user's
role (INC-006 in `docs/INCIDENTS.md`). nginx now allows 16k, so this is not urgent,
but custom roles for every team (docs/CUSTOM_ROLES_PLAN.md) would eat that margin.
Owner ruling Sep 30: all four options below stay on the roadmap, none built yet.

Measured locally (Sep 30), the `/api/auth/session` response:

| Account | Session cookie | All Set-Cookie headers |
|---|---|---|
| ADMIN, no budget role | 1,139 chars | 2,463 bytes |
| ADMIN + Finance Settle (12 permissions) | 1,609 chars | 3,403 bytes |

The rest of the header block (the CSP and security headers) adds to that, which
is how one role crossed 4k.

Options, cheapest first:
1. **Compact permission codes** instead of full keys (`procurement.suppliers.financials.view`):
   roughly a third of the size. Small, low risk.
2. **Role ids only in the cookie**, permission keys resolved server side (cached,
   refreshed on the existing five-minute cycle). The cookie stops growing with
   roles. Touches `auth.ts`, `auth.config.ts`, `procurement-visibility.ts` and the
   client checks that read `session.user.procurementPermissions`.
3. **Drop `organizationName`, `organizationLogo`, `organizationPrimaryColor`** from
   the token. A leftover from Mar 31, 2026 (`b85d5d5c`), before `useOrgBranding`
   existed: nothing reads the logo or colour from the session any more, and the
   name is read in three places (`sidebar.tsx` 243 as a fallback and 460,
   `header.tsx` 299) that can use `useOrgBranding`. Mobile login returns the name
   in its own payload, not from this cookie. Saves roughly 100 to 200 bytes: a
   cleanup more than a size fix.
4. **Warn log when the encoded session cookie passes ~3k**, so growth is seen long
   before nginx refuses it.

**Oct 1, 2026: options 2 and 4 SHIPPED** with custom roles Phase 1 slice 3
(the cookie carries `heldRoles` pairs; keys resolved server side;
`auth:session-cookie-large` warns above ~3,000 bytes). Option 3 shipped Sep 30.
Option 1 is no longer needed.

Suggested set when picked up: 2 + 3 + 4, about a day, reviewed and verified per
role in a browser (auth is load-bearing). Do it before rolling budget roles out to
the whole office.

## The agenda can show stale data after an edit (found Oct 2, 2026): recorded, not fixed

The session and track list GETs answer with `Cache-Control: private,
max-age=0, stale-while-revalidate=30`, so the BROWSER may hand the page a
cached list for up to 30 seconds after an edit. Found while verifying the
Phase 2 sessions sweep: a session renamed through the API still showed its old
name on the Agenda page after two reloads, while a `cache: "no-store"` fetch
returned the new one. The change it came with did not touch these headers, so
it predates it. Likely fix: `no-store` (or no `stale-while-revalidate`) on the
dashboard's own list GETs, which React Query already caches; check which other
dashboard GETs carry the same header before changing one.

## Procurement: order changes, supplier credit notes, supplier approval order (verified Oct 2, 2026): parked

The owner asked how five things behave; verified against the code and prod.
Parked by the owner the same day, nothing changed.

- **Approved request to order to budget: as expected.** Approval issues the PO
  in the decision's transaction; the line's committed figures and the budget
  totals are re-summed. It is COMMITTED, not actual: nothing in the module
  writes actual, and receiving does not move money there.
- **Cancel releases the budget: as expected, with limits.** Settle holder or
  admin, reason required; the amount is released and the request goes back to
  its approver (`spend-request-reroute.ts`). Refused once anything is received,
  and on a closed-out budget until an admin reopens it.
- **Order changes: not supported.** An issued order cannot be edited. The
  requester amends the REQUEST amount only before its order exists (a rise is
  re-approved on the new total, a fall applies at once). After the order: cancel
  and re-raise, which receipt blocks, so a price change after receipt has no path.
- **Supplier credit notes: not supported.** Procurement has no credit note;
  the only ones in EA-SYS are registration credit notes. With no actual figure
  there is nowhere on the budget for one to land.
- **Supplier approval: one decision by any of three, no order or stand-in.**
  Propose: the request or settle grant, or `procurement.suppliers.propose`
  (prod: Mohammad Salah via a custom role, Vivek, Richard, Muthu). Decide
  (`canDecideSuppliers`): the settle holder, the final approver or a
  SUPER_ADMIN (prod: Muthu, Medhat, Krishna, as equals). The owner described
  "Medhat approves, Muthu stands in", which the code does not express. A
  supplier the settle holder creates is approved on creation. The SUPER_ADMIN
  arm (Sep 15 ruling) sits against the later house rule that the super admin
  is never an approver; owner call when picked up.

## Forward a deleted event's old links (recorded Oct 2, 2026): parked

**What happens today.** Deleting an event leaves its `/e/<slug>/...` links in
old emails and search results, and anyone who follows one lands on "event not
found" with nowhere to go. The public layout still mounts the analytics beacon
for the URL's slug, so each visit also logs `analytics:track-unresolved-site`
(the hit is dropped, nothing is stored).

**Found from.** "EHS International Mental Health Conference 2026"
(`EHSMHC2026`) was deleted on Sep 24, 2026 after the conference moved to
EventsAir; by Oct 2 its old links had drawn 213 visits from 40 addresses,
mostly UAE networks. The EventsAir website carries the right links, so these
are EA-SYS emails and search results from before the delete.

**The idea, if it is ever built.** An optional "forward old links to" URL when
deleting an event, stored per organisation (old slug, destination), and a
lookup in the public `/e/[slug]` layout that redirects (temporary, not
permanent) instead of rendering not-found. Tenant-safe by construction: keyed by
organisation and resolved through the same host-to-tenant rule as every public
route. Needs a small table and migration, the delete-dialog field, the lookup,
and a rule for a slug that is later reused by a new event (the live event wins
and the forward is dropped). About half a day with tests.

**Why parked (owner, Oct 2, 2026).** A one-off redirect for us alone was
refused because the system is multi-tenant: it is either for every tenant or
not at all, and one deleted event drawing about 40 visits a week that fade with
time does not justify the feature yet. The manual alternative already works:
keep a moved event published with a banner pointing to its new home instead of
deleting it. The warning stays as the signal if this recurs.

## Procurement pilot + e2e + load baseline (Sep 28, 2026): parked, code kept

Parked by the owner on Sep 28 until the multi-level approval chain is settled, because
the spec and the pilot both encode today's single-step routing. The code is on the local
branch `wip/procurement-pilot` (commit `7c16b040`, not pushed): the golden-path spec
`e2e/procurement.spec.ts` with its seed (`prisma/seed-e2e-procurement.ts`), the page
load script `loadtest/k6/page-baseline.js` + `loadtest/baseline-run.sh`, and the team
checklist `docs/PROCUREMENT_PILOT_4GHH.html` (also published as a private artifact).

To resume: rebase the branch on main, update the spec's routing steps to the new chain,
re-run it against the standalone with email blocked, then commit. Pilot event chosen:
4GHH2026 (Nov 28). Still needed from the owner: the mid approver's name, and a "go"
after 22:00 Dubai for the load run (10 users, the register and agenda pages; the app's
per-IP limits make `read-burst.js` measure the limiter from one machine). Found while
building, not fixed: about 20 of the other e2e specs already fail on main (certificates
403s, stale selectors, screenshot networkidle timeouts), budget form labels are not tied
to their inputs, and the new-request form briefly renders twice after a hard load.

## Data privacy (GDPR) backlog (reviewed Sep 28, 2026): recorded, not started

A code review against GDPR and CCPA, read-only, every claim checked in the source.
It is a technical gap review, not legal advice. **CCPA** most likely does not apply
(MM Group would need about $26.6M revenue, 100,000 California residents, or half its
revenue from selling data). **GDPR** likely does: it follows EU attendees and speakers
wherever the company sits. UAE PDPL overlaps with most of the list.
Companion to [SECURITY_AND_PRIVACY_POSTURE.md](SECURITY_AND_PRIVACY_POSTURE.md), which
covers the security side and already declares the DPO, breach-procedure and
data-subject-request gaps.

**Owner rulings from the review, do not re-raise:**
- **EA-SYS sends only transactional email.** Confirmations, reminders, invitations and
  surveys go to people connected to that event, so no marketing opt-in or unsubscribe
  is required. The review's "no unsubscribe / no suppression list" finding is closed
  on that basis.
- **Access to logs, the audit trail and backups is limited to the super admin and the
  developer.** That is a security control (Art. 32) and is recorded as one. It does not
  close the items below, which are about holding data, not about who reads it.

**The items, in suggested order:**

1. **Privacy policy, linked on every public form** (Art. 13). Only the reimbursement
   form links to one (`https://www.meetingmindsgroup.com/privacy-policy`); register,
   group register, abstract and proposal signup, complete-registration, RSVP, survey and
   the speaker forms say nothing, and the app has no `/privacy` page. The policy should
   name what is collected, why, the vendors, where data goes (India, Singapore, US, the
   EU contact copy) and how long it is kept. Also reword the default terms
   (`src/lib/default-terms.ts`), whose "you consent to … communication" reads as
   marketing consent we do not need. Documents first, then one footer link per form.
   *Open check for the owner:* the EU contact copy's table has `mailchimp_*` columns. If
   anyone sends Mailchimp newsletters from it, that IS marketing and needs opt-in and
   unsubscribe there, even though EA-SYS never sends it.
2. **Processor agreements and transfer clauses** (Art. 28, Chapter V). No code. A DPA
   with each vendor that receives personal data (Supabase, AWS, Stripe, Zoom, Anthropic,
   Sentry, and OpenAI if the help chat is ever switched to it), and standard contractual
   clauses for the transfers out of the EU (India has no adequacy decision). Decide
   whether an EU representative (Art. 27) is needed.
3. **An "erase this person" tool** (Art. 17). Today a deletion request cannot be fully
   honoured:
   - no route deletes a REGISTRANT or SUBMITTER account (the users DELETE is
     org-scoped and these accounts are org-less);
   - deleting a contact never reaches the EU contact copy, which only ever adds
     (`src/lib/contacts-central-sync.ts`, `docs/CONTACTS_CENTRAL_SYNC.md`);
   - the audit trail keeps a full snapshot of every deleted registration or speaker,
     name, email, bio and IP, forever (no prune job; the code says so at
     `src/lib/audit-data-transfer.ts`);
   - `EmailLog` rows keep recipient and subject forever (only the body is nulled at 180
     days);
   - the hourly Singapore copy of uploaded files runs `aws s3 sync` without `--delete`
     and has no lifecycle rule, so a deleted file (a future passport scan) stays there;
   - the monthly log archive files never expire.
   The tool should delete or anonymise in one place: the account, the contact (and the
   EU copy row), email-log recipient and subject, and the personal fields inside audit
   snapshots (keep the action, drop the person). Plus an expiry rule on the DR uploads
   prefix and the log archive.
4. **Retention periods** (storage limitation). Nothing expires for registrations,
   attendees, contacts, speakers, surveys, Zoom attendance, RSVPs, certificates,
   reimbursements or uploaded documents, and nothing happens when an event ends. The
   default faculty agreement promises details are kept "up to three (3) years", which
   nothing enforces. Owner decision needed on the periods; the prune-job pattern already
   exists (`worker/jobs/*-prune`).
5. **Dietary requirements** (special category: can reveal religion or health). Collected
   on registration and RSVP with no purpose text. Add "optional, used only for catering"
   beside the field and clear it once the event is over.

**Smaller, same review:**
- **Personal data in logs.** Pino redaction covers passwords and tokens only. Attendee
  emails are logged at warn on the public register, submitter, abstract-start and
  complete-registration routes; the event PUT logs the whole request `body` on a
  validation failure. Warn lines reach `SystemLog` and the never-expiring archive, error
  context reaches Sentry and the alert email. nginx's default access log records token
  links (survey, agreements, password reset). Fix: redact `email`, `phone`, `body`, `ip`
  in the logger, and set an access-log format without query strings.
- **AI agent.** Tool results (attendee emails, phones, dietary notes) go to Anthropic in
  full; covered by item 2's DPA. The browser keeps the whole agent chat, results
  included, in localStorage: clear it on sign-out, since desk computers are shared.
- **check-email** (`src/app/api/public/events/[slug]/check-email`) reveals whether an
  address is registered for the event and whether it has an account anywhere.
- **Terms acceptance** is stamped once per user with no version or text copy, so what
  was agreed cannot be shown later.
- **ipapi.co** receives staff sign-in IPs (US); disclose it or set
  `LOGIN_GEO_ENABLED=false`.
- **Posture doc correction:** §6 says the app uses Google Fonts. The app self-hosts its
  fonts (`src/app/fonts.ts`); only the staff user guide still loads them from Google.
- **Access requests** (Art. 15): no per-person export. Answerable by hand within the
  month today; a tool would come with item 3.

**Already in good shape (for the policy text):** only the sign-in cookie and cookieless
analytics, so no cookie banner is needed; Sentry in the EU with no default PII and
masked replays; no public endpoint returns an email; encryption at rest and in transit;
role-based access; logs, sign-in history and agent runs already expire; card data never
touches our servers.

---

## Prisma 7 upgrade: the schema-folder traps (recorded Sep 25, 2026)

Not scheduled. Written down now because the schema became a folder on Sep 25, 2026
(`prisma/schema.prisma` + `prisma/models/*.prisma`) and Prisma 7 changes how that folder is found.
Research sources: GitHub issues #28669, #28673, #27900, #27855, #27974; Prisma's v7 upgrade guide.

- **The trap.** Prisma 7 stops reading `package.json#prisma`, where we point it at the folder. Upgrade
  and leave it there, and Prisma reads `schema.prisma` alone: **zero models**. A `migrate diff` would
  then propose dropping every table. Reported for 7.0.0 in #28669 and #28673.
- **The fix, in order:**
  1. Create `prisma.config.ts` with `schema: "prisma"` (the FOLDER, never the file) and
     `migrations: { path: "prisma/migrations" }`.
  2. Add `import "dotenv/config"` at its top. With a config file Prisma stops loading `.env` (already
     true on 6.x, #27900), and every local script relies on it.
  3. Remove the `prisma` key from `package.json`.
  4. Re-prove: `prisma-schema-layout.test.ts` green (it pins the `package.json` key today, so update it
     to read the config instead), the schema-to-schema `migrate diff` empty, and the CI replay green
     before anything reaches prod.
- **Also in 7, independent of the split:**
  - the generator becomes `prisma-client` with a required `output`;
  - a driver adapter is required (`@prisma/adapter-pg`);
  - the datasource URL moves into the config;
  - Node 20.19 or later.
  It is a real project, not a version bump.
- **Prisma 8** (release candidate as of Sep 2026) brings multiple files back only through glob inputs,
  with a `// use prisma-8` line required in every file (PR #30379, merged Sep 24, 2026, with a codemod).
  Wait for it to settle.

## Email templates, tokens and senders: the streamlining phases the owner deferred (Sep 18, 2026)

The adversarial review in [CODE_REVIEW_EMAIL_TEMPLATES.html](CODE_REVIEW_EMAIL_TEMPLATES.html)
found the core centralized (one send choke point, one render engine with the
refusal guard, one resolver, one branding wrapper, shared block builders) and
the edges duplicated: five type-to-slug maps, a token contract that is
documentation only, and about twenty-two senders pasting the same
resolve-render-brand-send block. **Phase 0 (the defects) shipped the same day.**
The owner chose to hold the three structural phases; each is its own decision.

**Phase 1, the contract: SHIPPED September 18, 2026.** One registry
(`src/lib/email-template-registry.ts`, a client-safe leaf) holds each system
template's name, description, recipient, surfaces, bulk type and dialog
placement, single-send types, variables and raw HTML keys; the default subject
and bodies sit in `email-template-defaults.ts` keyed by the same slug type, so
the compiler refuses a template present in one file and not the other. From it
are derived `DEFAULT_TEMPLATES`, `TEMPLATE_VARIABLES`, `DEFAULT_RAW_HTML_KEYS`,
the client-safe slug set, the bulk type-to-slug map and its audience override,
the two single-send routes' type enums and slug lookups, the registration
sheet's labels, the dialog's four option lists, the Settings short list and the
templates page's descriptions. The nine templates with no variable list have
one, and four lists gained a token their own body uses. The drift test is two
suites: the bulk pipeline runs every registered (type, audience) against the
real default template and asserts nothing is left unresolved, and the two
per-person routes do the same for every type they accept; a body-to-contract
check pins every default body's tokens to its registry variables. First run
found that a token typed into the SUBJECT box was refused where the message box
resolved it; all three senders now render the typed subject. Not built: a
per-template preview fixture (the global sample map plus the coverage test
does the job).

**Phase 2, the senders (two to three days, one sender per commit).** One
`sendEventTemplatedEmail({ eventId, slug, recipient, vars, attachments, bcc,
emailType, stream, triggeredByUserId, templateTransform })` doing
`getEventTemplate`, the optional transform (the travel-grant and fee-block
token append), `renderAndWrap`, `brandingFrom`, `brandingCc` and `sendEmail`
with a full log context; beside it `buildEventVars(event)` (the global keys plus
city, country, address, start date, ONE venue shape, all through
`buildEventDateTokens`) and `buildRecipientVars` for a registration or a
speaker row, extracted from bulk's `generateEmailForRecipient`. About sixteen
senders collapse onto them; the two single-send routes become "resolve one
recipient, build vars, send". Closes the review's mediums that Phase 0 left:
the registration completion email is hardcoded, unbranded and uneditable (a
`registration-completion` entry sent through the normal path); five senders
format `{{eventDate}}` in the server timezone and `{{eventVenue}}` three ways
(delete the per-sender formatting so the event-timezone global block wins; two
of 39 production events have an after-midnight-Dubai start, one upcoming);
the registration single-send has no BCC or attachments while the speaker route
and bulk do; bulk saved-template sends log `bulk-template` instead of the real
slug; three definitions of "is this a custom template" (bulk, the registration
route, `isCustomTemplateSlug`). Must stay bespoke: `sendRegistrationConfirmation`
(payment block, quote PDF, inline barcode), operator mail, CRM sponsor mail.
Blast radius is every organizer-facing email: a missed raw key turns a block
into escaped source, a missed transform drops the travel-grant token, a helper
bug is a total event-mail outage. Mitigation: one sender per commit, the
per-sender tests plus the unresolved-token suite, a real send to the owner's
inbox per sender.

**Phase 3, owner call, additive schema.** Nullable `EmailTemplate.seedHash` and
`customizedAt`: seed sites write the hash, PUT and MCP update stamp
`customizedAt`, `getEventTemplate` serves the current code default when a row
provably equals a default and was never customized, so a default improvement
reaches untouched rows with no repair script (745 rows on 29 events today,
none distinguishable from an edit); clone copies only customized rows. And the
"disable" switch on a system template, which today means "send the built-in
text" while the editor says "disable" and the preview keeps rendering the
disabled edits: split it into "use my edited version" and "use the built-in",
keep "disable" for custom templates, make the editor preview render what
`getEventTemplate` would send.

**Lows recorded, not scheduled:** nine `escapeHtml` copies for email (two skip
the apostrophe); twelve pasted `|| getDefaultTemplate(slug)` fallbacks;
`refund-confirmation` seeded on every event with no sender; the Settings tab's
stale eight-slug list showing 27 system templates as "Custom"; nine CTA-button
builders; seven inline token-mint copies; the registration single-send accepting
any `templateSlug` without the custom-slug classifier. The certificate cover
resolver and the agreement merges stay separate vocabularies on purpose.

## Event Agent: one agent, two doors (Sep 21, 2026): Phases 0, 1 and 2 shipped, Phases 3 and 4 not started

Owner question: the in-app agent sits inside an event, cannot create one, and
Medhat wants the team using it. [AGENT_ARCHITECTURE_REVIEW.md](AGENT_ARCHITECTURE_REVIEW.md)
is the read-only answer: the in-app door is event-bound in five places by
construction, the MCP door (claude.ai) already holds the org-level tools and is
the one the team uses (1,014 requests in 30 days against 5 in-app tool calls),
and the fix is one context type with the event optional plus one guardrail
layer both doors share. Five phases, about two weeks: 0 harden (the readiness
review's G2 to G5 and G9), 1 the org-level door and `/agent` page (answers
"create an event"), 2 approvals, 3 runs and a digest line, 4 one schema per
tool. Recommendation on the team question: claude.ai seats plus a one-page
connector guide now (zero code), the in-app door after phases 0 and 1. Five
owner decisions in the review's §8; nothing starts without a pick.

**Phase 0 shipped the same day** (owner: "proceed in phases"): the write cap
derives from the read-only predicate (`isWriteTool`, the 11 uncapped tools now
count), tool results reach the model in a delimited data block with a
prompt rule that data is never an instruction, the capability section is
generated from the tool list (limits are stated only while no tool
contradicts them), every executor stamps `ctx.source` so the trail says
"agent" or "mcp", and the model comes from `getModelConfig("agent")`. The
next step is Phase 1, the org-level door, which needs the §8 picks; the one
real fork before Phase 2 is whether the two delete tools stay.

**Phase 1 shipped the same day, with the §8 picks taken** (tool scope follows
the MCP door's role rules; `delete_review_criterion` and
`delete_certificate_template` removed from both doors; the approval list
accepted; history stays in the browser until Phase 3; the model stays). The
in-app door now collects the MCP registrations through
`src/lib/agent/tool-registry.ts` (one tool list for both doors, schemas from
Zod), runs at org level through `POST /api/agent/execute` with the per-event
route as an alias, and has a `/agent` sidebar page with an event picker.
**Phase 2 shipped the same evening:** `requiresApproval` (the five named
tools plus every delete tool) in `src/lib/agent/approvals.ts`; the MCP
registrations take `confirm: true` and answer `APPROVAL_REQUIRED` without it;
the in-app loop emits `needs_approval` with a ten-minute HMAC token that
names the person, org, event, tool and exact input, the page shows an
Approve/Cancel card, and an approved call runs first with the token verified
by the route; the model never sees `confirm`. The one-page claude.ai guide
is `docs/CLAUDE_AI_AGENT_GUIDE.md` (also a shared doc). **Phase 3 shipped
the same night:** `AgentRun` and `AgentStep` (org-stamped, scalar user and
event ids, a message length and tool names with machine codes; since the
messages page later that day, the message, the reply and each tool's input
too, bounded, tool results never), an additive idempotent migration, the flat RLS
policy with a harness suite and the CI-gate entry, the recorder in
`src/lib/agent/run-store.ts` (failure-isolated, every write in the actor's
lane), the `agent-run-prune` job at 180 days, an AI agent card on the infra
page and three digest lines. Conversation history stays in the browser (a
server-side history keyed per conversation is an owner option; the runs make
it possible). Phase 4 shipped on Sep 21, 2026 (the hand-written definitions deleted,
1,029 lines; each tool has one schema, its Zod registration). The messages page
shipped on Sep 21, 2026 (`/admin/agent-messages`, SUPER_ADMIN only, owner: "I need
messages list"). **Held by the owner ("hold off on chat"):** the drawer form of the
chat and server-side conversation history. The floating agent button shipped on Sep 21, 2026
(`src/lib/agent/launcher.ts` holds the rule).

## ~~nginx maintenance page~~ ✅ SHIPPED Aug 21 2026 — [deploy/maintenance/](../deploy/maintenance/)

When the app upstream is unreachable, nginx returns its own bare
`502 Bad Gateway / nginx/1.24.0 (Ubuntu)`. Every visitor saw that for ~90 seconds
during the EBS encryption window, and it is what a crash or a failed deploy shows
too.

Two problems: it reads as **broken** rather than "briefly down", and it discloses
the server and version.

**Shape of the fix.** A static page served by nginx via `error_page 502 503 504`,
returned as **`503` with `Retry-After`**, not `200`. The status code is the part
worth getting right: a `200` would tell crawlers the page is genuinely that
content, and would make Uptime Robot believe the site is healthy while it is
down. It must need no application to render — that is the entire point.

**Note before editing.** Certbot rewrites the live nginx config, so **the box is
where changes happen**; copy each change into `deploy/nginx.conf` afterwards
(`npm run nginx:drift` shows it, `deploy/NGINX.md` has the procedure), or
FROM_SCRATCH_REBUILD loses it. Done for this change — the snapshot was refreshed
**from** the box after the reload, not before.

**Residual, deliberately accepted:** the server-level `error_page` also covers
`location /stream/`, so a MediaMTX outage shows the maintenance page for HLS
segments rather than a raw 502. Better for a viewer, and the player's failover
keys on the request failing rather than on a specific status.

---

## Executive Summary

EA-SYS is a purpose-built, full-stack event management platform developed in-house for MeetingMinds Group. It replaces fragmented third-party tools (EventsAir, spreadsheets, manual email workflows) with a single, integrated system that the organization fully owns and controls.

The platform handles the entire event lifecycle — from public registration and payment collection through speaker management, abstract peer review, accommodation booking, on-site check-in, and post-event communications — all under one roof with a consistent, branded experience.

**Built with:** Next.js 16, TypeScript, PostgreSQL, Prisma ORM, Stripe, Claude AI (Anthropic)
**Deployed on:** AWS EC2 (t3.large) via Docker with zero-downtime blue-green deployments

---

## Platform Highlights

| Capability | Description |
|---|---|
| **Self-Service Registration** | Attendees register, pay, and manage their own details online — no manual data entry for staff |
| **Stripe Payment Processing** | Secure online payments with tax calculation, PDF invoices, and refund management |
| **Abstract Submission & Peer Review** | Full academic paper submission workflow with weighted scoring, reviewer portal, and automated notifications |
| **AI Event Assistant** | Natural language commands ("add Dr. Smith as a speaker for the morning session") handled automatically by Claude AI |
| **On-Site Operations** | Mobile QR/barcode check-in scanner, badge PDF printing, real-time attendance tracking |
| **Organization CRM** | 100,000-contact store with event history, CSV import/export, and one-click import into events |

---

## Completed Features by Phase

### Phase 1 — Foundation
*Delivered: January 2026*

- PostgreSQL database with Prisma ORM
- Secure JWT-based authentication (NextAuth.js)
- Role-based access control (7 roles: Super Admin, Admin, Organizer, Member, Reviewer, Submitter, Registrant)
- Multi-tenant organization support
- Collapsible dashboard sidebar with persistent state
- Structured logging system (Pino) with log viewer at `/logs`
- Audit logging for all admin actions

---

### Phase 2 — Event Core
*Delivered: January–February 2026*

**Event Management**
- Create, edit, publish, and manage events (Conference / Webinar / Hybrid)
- Event status lifecycle: Draft → Published → Live → Completed → Cancelled
- Per-event settings: branding, email sender, tax rates, badge layout

**Ticketing**
- Multiple registration types per event (e.g. Early Bird, Standard, Presenter, Student)
- Pricing tiers with date-based activation (Early Bird cutoffs)
- Sold count tracking and capacity limits

**Registrations**
- Admin-side registration management with search, filter, and CSV export
- Bulk registration type changes
- Registration detail slide-out with full edit capability
- Delete registration with attendee cleanup

**Check-In & Badges**
- Mobile QR code scanner (camera-based, web app — no app install required)
- Hardware barcode scanner support (auto-focused input)
- DTCM barcode import via CSV
- Badge PDF generation (server-side, Code128 barcodes, per-event vertical offset)
- Real-time attendance counter and recent scan log

---

### Phase 3 — Speaker & Program Management
*Delivered: February 2026*

**Speakers**
- Speaker profiles with photo, bio, social links, specialty, and status tracking
- Import speakers from event registrations or organization contact store
- Speaker status workflow: Invited → Confirmed → Declined → Cancelled
- Full speaker detail page with sessions and abstracts list

**Schedule**
- Color-coded track management
- Session scheduling with date validation against event dates
- Session roles: Speaker, Moderator, Chairperson, Panelist
- Per-topic speaker assignment within sessions
- Calendar view and date-grouped schedule view

**Abstract Submission & Review**
- Public submitter registration with event-scoped account creation
- Full-page abstract submission form (title, content, theme, presentation type, specialty)
- Presentation types: Oral, Poster, Video, Workshop
- Abstract status workflow: Draft → Submitted → Under Review → Accepted / Rejected / Revision Requested / Withdrawn
- Event-specific abstract themes (organizer-configured)
- Weighted review criteria per event (weights must sum to 100%)
- Reviewer portal: score, comment, recommend format, accept/reject
- Automated email notifications on status change and reviewer feedback
- Bulk email to abstract submitters (accepted, rejected, revision, reminder, custom)

---

### Phase 4 — Accommodation Management
*Delivered: February 2026*

- Hotel management with star rating and contact details
- Room type configuration with pricing and amenities
- Accommodation bookings linked to registrations
- Booking status: Pending → Confirmed → Checked In → Checked Out → Cancelled

---

### Phase 5 — Payments
*Delivered: March 2026*

- Stripe Checkout integration for paid ticket types
- Per-event tax rate and label configuration (e.g. "VAT 5%")
- Base price + tax as separate Stripe line items
- PDF invoice / proforma quote attached to confirmation email and downloadable from registrant portal
- Payment webhook handling: `checkout.session.completed`, `checkout.session.expired`, `charge.refunded`, `payment_intent.payment_failed`
- Full refund processing (admin-initiated via Stripe API; refund confirmation email)
- Complimentary registration status (admin-set; bypasses payment gate at check-in)
- Zero-decimal currency support (JPY, KRW, etc.)
- Payment status: Unpaid, Pending, Paid, Complimentary, Refunded, Failed

---

### Phase 6 — Email & Communications
*Delivered: February–March 2026*

- Dual email provider support: Brevo and SendGrid (switch via environment variable, no code change)
- Per-event sender email address and display name
- WYSIWYG email template editor (Tiptap v2) with toolbar, layout blocks (2-col, 3-col, CTA, divider), and HTML source toggle
- Email branding: per-event header image and footer HTML
- CSS inlining for email client compatibility
- Desktop/mobile preview for all templates
- Centralized Communications page consolidating all event email types in one place
- Bulk email to selected or all registrations / abstract submitters
- Automated emails: registration confirmation, payment confirmation, refund confirmation, abstract status changes, reviewer invitations, team member invitations

---

### Phase 7 — Public-Facing Pages
*Delivered: February–March 2026*

- **Public registration form** at `/e/[slug]` — smart redirect to first active pricing tier
- 2-step registration flow: account creation (email + password) → personal details + T&C
- Customizable welcome HTML and terms & conditions per event (WYSIWYG)
- Terms accepted timestamp recorded on submission
- Conditional fields: member ID required for member ticket types, student ID + expiry for student types
- **Registrant self-service portal** at `/my-registration` — view registrations, edit personal details, pay online, download invoice
- **Event-scoped login** at `/e/[slug]/login` with event branding
- **Abstract submitter registration** at `/e/[slug]/abstract/register` (separate from attendee registration)
- **Registration completion form** at `/e/[slug]/complete-registration` — token-gated form for CSV-imported registrants
- **Confirmation page** with payment status polling and Pay Now button

---

### Phase 8 — Contact Store (Organization CRM)
*Delivered: February 2026*

- Organization-wide contact database supporting up to 100,000 contacts
- Searchable by name, email, and organization
- Tag-based filtering with colored tag pills
- CSV bulk import (RFC 4180 compliant, skip duplicates, up to 5,000 rows per file)
- CSV export for all organization contacts
- Contact detail page with full event history (appearances as speaker or attendee)
- One-click import of contacts into event registrations or speakers
- Auto-sync: attendee and speaker data automatically synced back to the contact store after registration and speaker import
- Contact fields: title, photo, organization, job title, phone, city, state, zip, country, specialty, registration type, member ID, student ID, notes, tags

---

### Phase 9 — Media & Content
*Delivered: March–April 2026*

- **Organization media library** — upload JPEG/PNG/WebP images (2MB limit, magic-byte validated) for use in email templates
- **Event-scoped media library** — per-event image management with drag-and-drop upload and URL copy
- Local filesystem storage (default) with Supabase Storage as drop-in alternative
- Standalone content editor page for registration welcome HTML and abstract welcome HTML
- WYSIWYG editors throughout: email templates, event footers, registration terms, welcome messages

---

### Phase 10 — AI Event Assistant
*Delivered: April 2026*

- Natural language event management at `/events/[eventId]/agent`
- Powered by Anthropic Claude API with tool-use (agentic loop)
- Supported actions: list event info, manage tracks, manage speakers, view registrations, manage sessions, manage ticket types, send bulk email
- AI output rendered as formatted HTML with markdown support
- Streams progress to browser in real time via Server-Sent Events
- Rate limited: 20 requests/hour per user, 10 bulk emails/hour per event
- Access restricted to Admin and Organizer roles
- `paymentStatus` filter available: query "show me all paid registrations"

---

## Feature Timeline

| Month | Key Milestones |
|---|---|
| **January 2026** | Platform foundation, authentication, RBAC, dashboard UI, event management, ticket types |
| **February 2026** | Registration management, check-in scanner, badge printing, speaker management, schedule/calendar, abstract submission and review, accommodation management, contact store (CRM), photo uploads, country/city fields, reviewer portal, reviewer invitation system |
| **March 2026** | Stripe payments, tax configuration, PDF invoices, public registration (2-step), registrant self-service portal, event-scoped login, WYSIWYG email editor, email branding, centralized communications page, bulk email, SendGrid integration, session topics with per-topic speakers, session roles, org primary color theming, complimentary payment status, barcode system overhaul, badge type support, payment-gated check-in, signup notifications, state/zip fields, terms acceptance timestamp, CSV import → registration completion flow |
| **April 2026** | AI event assistant (Claude), event-scoped media library, Stripe refunds, abstract expansion (Video/Workshop types, Withdrawn status, recommended format), weighted review criteria, abstract themes, MEMBER role (read-only), sidebar reorganization, markdown rendering for AI output |

---

## Sponsor attribution (Sep 2, 2026): phase 1 and 2 complete, phase 3 PARKED

Plan of record: [SPONSOR_ATTRIBUTION_PLAN.md](SPONSOR_ATTRIBUTION_PLAN.md).
Phase 1 (`529e490a`) shipped the sponsor column on `PromoCode`, the three-arm
registrations filter and the Sponsor export column. Phase 2 (`1555199d`,
`23e76172`, `78f8f1f4`) moved sponsors into a real `Sponsor` table with foreign
keys, an in-use refusal on delete, a merge default on the MCP writer and a clone
that copies rows. The phase-1 leftovers then closed the setting half: the
promo-code PUT, a sponsor picker on the Promo Codes dialog, `sponsorId` on both
MCP promo tools, and a sponsor filter control on the registrations list.

**Phase 3 is PARKED, and the production numbers are why.** Checked read-only on
prod after the phase-2 deploy: 4 sponsor rows backfilled, all of them on a
sandbox test event, and **zero registrations and zero promo codes carry a
sponsor**. Both foreign keys were validated over an empty set the same day.
Building a per-sponsor revenue rollup for a programme with no participants is
guessing at what to count. It picks up cold the day an organiser tags a real
sponsor and asks what it brought them, because then the columns they want will
be known rather than invented.

**One OWNER DECISION is open**, and it is the only item here that is not build
work. `sponsorId` sits in `FINANCIAL_KEYS` beside the payer keys, but
`FINANCE_ROLES` includes **MEMBER, ONSITE and WEBINARS**, so all three still see
which sponsor funds which delegate. That is the status quo, not a regression.
The question is whether it is right. If it is not, `FINANCIAL_KEYS` is the wrong
lever and sponsor attribution needs its own narrower predicate, the way the
CRM's `canViewDealValues` is deliberately narrower than `canViewFinance`.

*Context worth keeping, because it cost time:* this was originally raised as a
HIGH on the ground that MEMBER could not see the payer fields. That was false.
It came from a comment in `finance-visibility.ts` that still described the
pre-June-2026 rule. Both the comment and the plan are corrected, and a test now
pins the real boundary.

**PARKED, phase 3, the per-sponsor rollup.** Exhibitor seats taken, delegates
brought by code, discount given, revenue net of it. Report tagged and by-code
separately rather than as one total: a registration can carry a direct tag from
one sponsor and a promo code from another, and summing them over-counts.

---

## Event clone leaves speakers without companions (found Sep 8, 2026): recorded, not fixed

**The symptom.** On Oman Oncology Pharmacy Value Forum 2026 every speaker's page
showed the **Grant Registration** button. Ten speakers, none with an attendee
facet, on an event that was never touched by the proposal door.

**The cause.** The event is a clone of OSH Monthly Meeting 2026 (created
08:37:23 on Sep 2, all ten speakers created in the same second, no per-speaker
audit row: the clone route's signature). [clone/route.ts](../src/app/api/events/%5BeventId%5D/clone/route.ts)
copies each speaker row with a fresh id and deliberately starts the clone with
zero registrations, and it is the ONE speaker-add path (manual, CSV,
import-contacts, MCP all do) that never calls the companion helper. So the copied
faculty land with no badge, no entry barcode, no check-in, no survey, and the
speaker page offers Grant Registration on each of them. Same class as the
sponsor rows the clone used to drop: a copy that carries one half of a linked
pair and not the other.

**Owner decision (Sep 8, 2026): document, nothing for now.** Organisers grant
per speaker from the speaker page, which works and is audited.

**Repair for one event** is the existing idempotent backfill, run on the box:

```
docker exec ea-sys-worker npx tsx scripts/backfill-speaker-companion-registrations.ts --event <eventId>
docker exec ea-sys-worker npx tsx scripts/backfill-speaker-companion-registrations.ts --event <eventId> --write
```

**Durable fix, when picked up.** After the clone transaction commits, run the
copied speakers through `ensureCompanionsForSpeakerEmails` (failure-isolated,
like every other add path) so a cloned event is attend-ready on arrival; pin it
with a clone test asserting each copied speaker holds a companion on the NEW
event, never a pointer into the source event's registrations. Cost: one call and
one test.


## A Word-pasted character can block a speaker's agreement document (found Sep 10, 2026): recorded, not fixed

**How it surfaced.** Building the Word exports of abstracts and session proposals, the
verification step found an abstract title on Middle East Heart Failure 2027 carrying a
**vertical tab (U+000B)**, left behind by a Shift+Enter in Word before the author pasted
into the submission form. XML 1.0 forbids that character. The export builder now strips it
(`sanitizeXmlText` in [docx-export.ts](../src/lib/docx-export.ts)), so that path is closed.

**The same input reaches a second document.** `generateSpeakerAgreementDocx` in
[speaker-agreement.ts](../src/lib/speaker-agreement.ts) mail-merges speaker names, session
titles and track names into an organiser-uploaded .docx through `docxtemplater`, and those
values come from the same free-text fields.

**Severity is lower than the export bug, and the reason is worth keeping.** Probed directly:
`docxtemplater` **detects** the character and throws `RenderingError` with
`id: "invalid_xml_characters"` naming the field and the offending value. `docx`, the library
the export uses, has no such check and writes the byte through, which is exactly why the
export failed silently while this one fails loudly. So the consequence here is a **failed
agreement generation**, per-recipient in the bulk path and a 400 on the single send, not a
corrupt document handed to faculty.

**Still a real gap.** A speaker whose name or session title carries such a character can
never receive their agreement, and the operator sees a generation failure with no hint that
the cause is one invisible byte in a title they can fix.

**The fix, when picked up.** Run the merge values through the exported `sanitizeXmlText`
before handing them to `docxtemplater`, at the single point where the merge map is built.
Roughly one call plus a test asserting a vertical-tab-bearing session title still renders.
Consider the same for any future writer that turns user text into XML: the rule is that a
document generator must sanitise its inputs, because "the field is plain text" says nothing
about which code points are in it. The rule itself is [AGENTS.md](../AGENTS.md) #11.

**A second, narrower item the owner raised (Sep 10, 2026): strip meaningless control
characters at INPUT too, as defence in depth.** The reasoning for keeping the escaper at the
point of use is in AGENTS.md #11 and does not change: what is illegal depends on the output
format, only the renderer knows what a break character should become, and input validation
cannot help the rows already written. But there is a narrow set where the two do not conflict.
The C0 controls other than tab, newline and carriage return (U+0000 to U+0008, U+000E to
U+001F) carry no meaning in ANY of our contexts, so nothing is lost by refusing them at the
door. U+000B and U+000C are deliberately NOT in that set: they mean a line break, so they
should be normalised to `\n` rather than dropped, and the value is worth keeping.

Where it would go: the shared Zod schemas, as a `z.preprocess` on the free-text fields, which
covers all seven files that write an abstract plus the CSV importer at once rather than being
repeated per door. The one thing to size first is how many existing rows carry such a
character, since a backfill is a separate decision from the guard. Explicitly NOT a
replacement for the output escapers, which stay load-bearing.


## The event-loop monitor misses microtask-driven stalls (found Sep 10, 2026): recorded, not fixed

**How it surfaced.** Benchmarking the new Word export, two instruments were run over the
same work in the same process. A plain `setInterval(5ms)` measured a **715ms gap** between
consecutive fires, which is a blocked event loop by definition. `monitorEventLoopDelay`,
watching the same 715ms, reported a **maximum of 5ms** and a p99 of 5ms. It did not see the
stall at all.

**Why this is bigger than the export.** [event-loop-monitor.ts](../src/lib/event-loop-monitor.ts)
is built on `monitorEventLoopDelay`, and it is what produces the `event-loop:stall` warnings
plus the `cpuMs` and `kind: busy|suspended` classification added on Sep 7, 2026. If the
histogram cannot see this class of stall, the monitor is quieter than it looks, and the
quietness is not evidence of health. Anything whose work yields through **promise
microtasks** rather than macrotasks is potentially invisible to it, and that covers a lot:
PDF and zip generation, large JSON serialisation, any `await`-heavy loop over a big array.

**What was NOT established.** The mechanism. The measurement is reproducible and the
conclusion (the histogram missed a real stall) is solid, but why it missed it was not chased
down. The plausible reading is that a microtask chain starves the timers phase without ever
producing the "this timer fired late" signal the histogram is built to detect, since the
histogram's own sampler is itself a timer. That is a hypothesis, not a finding.

**Suggested first step, before any code.** Reproduce it in isolation with three shapes of
blocking work, a plain synchronous `while` loop, a macrotask chain, and a promise-microtask
chain, and record which of them the histogram sees. That says whether the gap is narrow
(microtasks only) or wide (anything that is not a straight synchronous block), and the answer
decides whether the fix is an added instrument or a replaced one. A cheap candidate for the
added instrument is the `setInterval` lag detector used in the benchmark: it caught every
case the histogram missed and costs one timer.

**Do not treat the Sep 7 stall work as wrong.** The `cpuMs` and `busy|suspended`
classification it added is correct and still valuable for the stalls the histogram DOES see.
This is a coverage gap underneath it, not an error in it.


## Deferred review findings

### Webinar module final review — deferred findings (Oct 2, 2026)

Whole-module review (lib, Zoom, components, console, public page, routes,
worker jobs). Shipped in-band: publish credentials separate from the viewing
key; Rejoin on the "ended" card; merge-only lobby saves; open time recorded
before LIVE; a Zoom 400 on the past-webinar check now throws; the stream-start
retry stops on a closed room, an unmount or an unfixable answer; the room
route's two 404s are logged. Still open (the earlier entry below lists the
auto-close scan, the ribbon size and staff questions, all re-confirmed):

- **Q&A polling cost at scale (MED).** Every Q&A-tab viewer polls every 15 s
  through auth, an event lookup, a registration lookup and two queries; the
  shown-questions list is the same for everyone. At 3,000 viewers that is
  about 1,000 queries a second. Fix: cache `published` per session for a few
  seconds, as the stream-status route does.
- **"Duplicated join operation" (Zoom 5012) seen twice in prod (MED, cause
  unproven).** Oct 1 09:38 and 08:34 UTC, both in the SDK join step on test
  webinars. Likely a second `join()` while one is in flight (a re-mount, or
  the Join button plus the room-open auto-admit). Reproduce on the next live
  test before changing the join path.

### Webinar Q&A, auto-close and stream fixes review — deferred findings (Oct 1, 2026)

The review of `29e982ac..11415d31` found ten issues; four HIGHs shipped
in-band (questions only on the webinar room and always visible to producers;
auto-close waits out restarts and respects a re-open; the room-open time is a
locked, failure-isolated write). Recorded:

- **Auto-close candidate scan can starve (MED).** It takes 20 LIVE webinar
  sessions with no order and drops non-anchor ones afterwards, so 20+ stale
  LIVE non-anchor rows would hide a real room. Fix: order by `updatedAt` and
  take more, or filter to anchors in the query.
- **Zoom's header and toolbar may clip (MED, unverified live).** The root is
  sized to the canvas formula with no correction since the measured fit was
  reverted; Zoom draws its header and toolbar outside that size. Check on the
  next live run before changing anything.
- **The ribbon size is no longer sent (MED).** The revert removed
  `viewSizes.ribbon`, so Zoom's stacked-tile view falls back to its narrow
  default. Re-add `fitZoomRibbon` alone (no measuring).
- **Auto-close never stops the custom stream (MED).** Only the safety net can
  close a room while Zoom still pushes; call `controlWebinarLiveStream` stop
  there, failure-isolated.
- **Staff testing the Q&A tab never see their own questions (LOW).** Staff
  questions have no registration, so "Your questions" stays empty.
- **Zoom 429 / "not started" wording assumes Start (LOW).** The messages now
  also reach `sync` (run on save); give sync its own wording.

### Custom stream latency: low-latency HLS trial (Oct 2, 2026)

Proposed, not applied. Decision record and plan in `docs/LIVE_STREAMING.md`
§14. In order: measure the real delay and bitrate on a practice run; pin the
MediaMTX image (owner runs `docker exec ea-sys-mediamtx /mediamtx --version`);
confirm CloudFront before any 1,000-viewer custom stream (bandwidth, not
latency, is the binding limit there); trial `hlsVariant: lowLatency` on a
practice webinar; if it holds, build a per-webinar Latency: Low / Standard
setting (player-side), keeping MediaMTX on the low-latency variant.

### Custom stream controls review — deferred findings (Oct 1, 2026)

The review of the Start / Stop / Re-send controls found four issues; the two
that would mislead a producer live shipped in-band (the header's Start as Host
now retries the stream start for two minutes; Zoom's 3001 points at the
provisioner). Recorded:

- **Concurrent first-time syncs can store mismatched keys.** Two Re-send
  clicks at the same moment on a session with no key each mint a key, send it
  to Zoom and save it unconditionally. Fix: save with
  `updateMany({ where: { id, streamKey: null } })` and re-read the winner.
- **The session card's RTMP address can stay on "Loading…".** If the address
  request fails, the card never shows an error and Copy copies the
  placeholder. Fix: an error state on the query, Copy disabled until loaded.

### Webinar full screen review — deferred LOWs (Oct 1, 2026)

The review of the attendee-page full screen work (`e85f5680` and its
follow-up) found two HIGHs and one MED, all shipped; the owner's call on
the MED/LOW list was "fix med", so these three LOWs are recorded here:

- **Prefixed fullscreen refusal is invisible.** On old iPad Safari the
  WebKit-prefixed `webkitRequestFullscreen()` returns void and never rejects,
  so a refused request is treated as entered in `useFullscreen` and the
  in-page fallback never kicks in; the button then does nothing. Fix: after
  the request, wait briefly for `webkitfullscreenchange` and check
  `api.current() === el` before treating it as entered, else fall back.
- **HLS player: non-playing states are not centred in native fullscreen.**
  `LivePlayer` keys its flex centring on the in-page fallback only, so in
  native fullscreen the loading, offline and error states sit as a 400px
  strip at the top-left of the black screen. Fix: key the centring on
  `isFullscreen`, as the Zoom embed's area does.
- **Empty catch on the share-event subscription.** The new
  `client.on("peer-share-state-change", …)` copies the shape of the
  pre-existing `connection-change` subscription, including the silent
  catch that Code Conventions rule 10 forbids. Fix: `console.warn` in both.

### Public-by-id routes and media lifecycle review (Sep 8, 2026): cheap fixes shipped, the token scheduled, one race recorded

External review of the confirmation-page routes and the media library: **0 BLOCKER / 2 P1 / 3 P2**, all five verified against source. Shipped the same day: a rate limit on the public payment-status route (it had none), the host-resolved tenant lane around the public document route (its Registration read sat outside the lane and would fail closed on the platform), and one shared storage-then-row helper for both media upload routes (the org route left an orphan in public storage when the row insert failed).

- **SCHEDULED as its own change: a per-registration document token (P1a / P1b).** The public document, payment-status and promo routes authorise by registration id plus event slug. A cuid is unguessable and the routes are throttled, so this is not enumerable, but an id is an identifier, not a credential: it appears in admin screens, CSV exports, MCP responses and audit rows, and a leaked confirmation URL is a durable read on the invoice (attendee, payer address and tax number, event bank details). Plan: mint a hashed token per registration in `VerificationToken` as `document:{registrationId}` (the survey-link pattern, no migration), carry it on the confirmation URL, the Stripe success and cancel URLs and the emailed Pay Now link, verify it on the three routes with a timing-safe compare, expire it after the event, revoke by deleting the row; the signed-in portal switches to the authenticated quote route. **Owner decision needed first:** confirmation emails already sent carry the bare id, so requiring the token breaks their Pay Now links. Either a grace window for registrations created before the cutover, or a backfill mint plus accepting that old links stop working.
- **Follow-up: the CRM email dialog still sends attachments inline as base64** (`src/crm/components/crm-email-dialog.tsx`, its own 5-file / 10 MB copy). It sits behind the same 1 MB JSON body cap the speaker sends did until Sep 8, 2026, so a prospectus over ~750 KB is a bare 413. Move it onto the same upload-then-reference pattern (`/email-attachments` is event-scoped; the CRM needs an org-scoped twin or an `eventId`-less variant), then delete the last inline path.
- **P2b, recorded not fixed: media delete is check-then-act.** Both media DELETE routes scan for references and then delete the object and the row together; an event save that assigns that URL in the window between the scan and the delete leaves a durable 404. The window is milliseconds and needs a second admin at that instant. The structural fix is a lifecycle state (ACTIVE to DELETING behind a conditional claim, with reference assignment validating an active row), which is heavier than the bug. Revisit if a broken branding image is ever traced to a delete.

### HR module review (Aug 31, 2026): highs shipped as batch 1, the rest recorded here

First adversarial review of the HR module (security/tenancy/privacy · correctness/maths/concurrency ·
UI/drift/tests): **0 BLOCKER / 6 HIGH / 14 MED / 13 LOW**. Full report, with the reproduced numbers and a
"what to learn" box per finding: [docs/CODE_REVIEW_HR.html](CODE_REVIEW_HR.html).

**Shipped, batch 1 (same day):**
- **✅ H1**: a year the person was not employed in summed their ENTIRE history against a fresh 30 (a 2025 leaver
  showed entitlement 30, taken 5, balance 29 on the 2026 "Show leavers" view). The engine now returns
  `employedInYear: false` with zeros, and the summary says "Not employed in {year}".
- **✅ H2**: the first-year gate was judged at today, so an 11-month leaver flipped from 0 to 30 the day the
  calendar passed the anniversary they never reached. Now judged at the earlier of today and the exit date.
- **✅ H4**: the grid's key handler ignored modifiers, so Cmd+C wrote comp-off, Cmd+A annual leave, Cmd+S sick
  leave, Cmd+W work-from-home as the tab closed. Modifiers and key repeat are refused; `apply()` is single-flight.
- **✅ H5**: clearing was an unbounded, unthrottled hard delete audited by count; an overwrite recorded only the
  new code and wiped the remark. Clear now has the 366-day cap and the write rate bucket; both write and clear
  snapshot the previous code of every affected day onto the audit row; remarks are touched only when supplied.
- **✅ H3**: an explicit AL range charged every calendar day while a Company-day RULE carrying AL charged
  working days only, so a two-week shutdown cost 12 from the grid and 10 as a rule. Owner ruling: calendar days
  everywhere. A rule whose code covers calendar days now beats the holiday and the weekend in the resolver (a WFH
  rule still stops at working days); the docs, dialog copy and user guide say so.

- **✅ M9** (ruled the same day, owner: "the shutdown wins"): a company-wide leave rule now outranks a person's
  standing WFH arrangement, so the permanently remote employee is on leave with everyone else and charged for it,
  is WFH the rest of the time, and her own recorded leave still overrides the arrangement (an explicit entry beats
  every rule). `ruleFor` decides time-not-worked over working before the EMPLOYEE-over-ORG order, and only when
  both rules carry a category; a standing maternity rule survives a company WFH week. Left over as LOWs: overlaps
  are not surfaced at create, and the same-scope tiebreak is the later start date, now documented as such rather
  than as "most recent decision".

- **✅ Batch 2 (same day): M1, M2, M3, M6, M10, M13.** *M2/M3/M6*: `updateEmployee` now judges the
  status / last-working-day pair on the RESULTING record (a leaver needs a date, `EXIT_DATE_REQUIRED`; an
  ACTIVE record cannot keep a past one, `LEAVER_STATUS_REQUIRED`; serving notice stays legal), refuses a date
  move that would strand recorded days (`ENTRIES_OUTSIDE_WINDOW` 409, count and range in the message, no force
  flag by design), writes through `updateMany({ id, organizationId })` and re-reads; create honours `status`
  instead of dropping it; every default list decides "currently employed" from the last working day
  (`employedOnWhere`) rather than the status column; the tenancy harness gained the defence-#1-in-isolation
  assertion. *M1*: the grid fetches leavers and cuts rows to the people employed in the visible month
  (`employedInMonth`). *M10*: a multi-person write refetches once, keeps the selection on any failure and
  reports "written for N of M people, not written: who (why)". *M13*: the code popover is `position: fixed`,
  anchored to the head cell, re-placed on any scroll or resize, flips above a bottom row (`placePopover`).
  +25 tests; the three service guards mutation-verified. Verified in the browser on the local copy.
- **✅ Batch 3 (same day): M4, M5, M7, M8, M11, M12, M14.** *M4*: a past year is "as at" 31 December of
  that year (`clampAsOf`), and a year before the seed year with no grant is refused (`YEAR_NOT_HELD`, 400,
  summary + balance + roll). *M5*: a linked login must belong to the org (`USER_NOT_IN_ORG`; one answer for a
  non-member and a non-existent id), `userId: null` on PATCH unlinks, a P2002 on update is 409 not a paging
  500. *M7*: the employee audit is a field diff with `notes` recorded as changed and never quoted, no row for a
  no-op save; rule creation no longer audits the free-text label; rule deletion snapshots scope, code and
  dates inside the delete transaction. *M8*: holiday POST is rate-limited and audited, DELETE exists and is
  refused while attendance is recorded on the date (`HOLIDAY_IN_USE` with the count), a Holidays screen at
  `/hr/holidays` (add, remove, by year), and 2027's FIXED dates are seeded (the Islamic ones stay HR-entered, as
  the design says). *M11*: comp-off is bounded by employment only, so a comp-off approved for next week is
  already spent today. *M12*: a range write runs under a 60 s transaction budget and a timeout is
  `WRITE_TIMED_OUT` (503) naming the size, not UNKNOWN. *M14*: route-level tests for employees, holidays,
  summary, balance and attendance (flag-off 404 pinned for non-HR roles too), a service-level test that a
  recorded day inside a rule window is charged once (the mutation the source-grep guard let through), and M12's
  budget pinned. +33 tests; five guards mutation-verified.
- **✅ H6**: 1 January 2027 was a cliff: `LeaveGrant` was never read or written and the go-live seeds applied to
  every year. Owner decision: the seed year lives on the row (`Employee.seedLeaveYear`, additive migration,
  backfilled from `createdAt`). The seeds now count in that year only; `leave-year-roll-service.ts` writes one
  grant per employee from `planYearRoll`; both balance paths read the grant; the `hr-year-roll` worker job (1018)
  runs it nightly through January; `POST /api/hr/leave-year/roll` + a summary-page button re-run it later.

**Every MED is now closed.** The one piece deferred out of M14 is an e2e spec for the HR pages: the
regression e2e suite runs only locally against the seeded test DB, so it is written when the next
local e2e pass is due rather than committed unrun.

**✅ LOWs shipped Aug 31, 2026 (second batch): L1, L2, L3, L4, L11, and the `source` half of L5.**
- **L1**: `module-flags.ts` claimed "src/proxy.ts redirects /hr* when off" and the proxy does no such thing —
  `/hr` is deliberately absent from the matcher, because the HR_USER rule redirects TO `/hr` and matching it
  would loop. A comment describing a control that is not there is worse than no comment: it stops the next
  person looking. New `src/app/(dashboard)/hr/layout.tsx` gives the page surface the same two answers the API
  gives (`notFound()` when the module is off, a refusal that says who grants access when the person may not
  see it), and the comment now describes what actually enforces it.
- **L2**: the grid derived dates its own way. `new Date().getUTCMonth()` meant that between 00:00 and 03:59
  Dubai on the 1st it opened on the PREVIOUS month while `/hr` reported balances "as at" the new one, and a
  Fri/Sat org got muted Sat/Sun headers over Fri/Sat OFF cells because the header hardcoded the weekend while
  the cells read `HR_DEFAULT_WEEKEND_DAYS`. Now `todayInTimezone`, `dayOfWeek`, `eachDate` and `daysBetween`
  from `hr-date.ts`, which is what the file's own header always argued for.
- **L3 + the duplication under it**: six HR routes each carried `/^\d{4}-\d{2}-\d{2}$/`, and a regex only
  says the string is the right SHAPE — `2026-02-31` passed all six, threw deeper in the handler and returned a
  500 with an error-level log that pages. One `calendarDateSchema` in `hr-date.ts` reuses the existing
  round-trip realness check; a **source guard** fails if a seventh route writes its own regex, because that
  regression is invisible (the new route looks normal and 500s exactly as the six did).
- **L4**: `check-tenant-als.sh` `SWEPT_MODELS` gained the six HR models. Worth noting the first attempt to
  mutation-verify this was a silent no-op — the injected line never landed — and the gate "passing" was
  meaningless until the edit was asserted. With a real violation in place it fails correctly.
- **L11**: the sidebar's duplicated `HR_ROLES` went with the per-person-access change; it now calls the same
  predicate the API calls, from the server-import-free `hr-visibility.ts`.
- **L5 (part)**: the rule-delete audit hardcoded `source: "ui"`, which is true of today's only caller and would
  quietly mislabel the first MCP or import one. `source` is now a required argument, so the compiler names
  every caller. The **rate-limit half of L5 is still open** (no `checkRateLimit` on attendance DELETE,
  employees PATCH, exit POST, holidays POST), along with the missing `userId` on some log lines.

**✅ The two policy questions, ruled and shipped Aug 31, 2026 (owner).**
- **L6 (sick past 15) — WARN, do not convert.** Recording a day that takes somebody past the 15 full-pay days
  now refuses ONCE with the numbers (`SICK_FULL_TIER_EXCEEDED`, 409) and the grid asks: record SL-H (half pay)
  instead, record the original code anyway, or cancel. Nothing is written until someone chooses. The owner's
  reasoning is the module's own: the tier is whichever CODE is recorded, so converting silently would make the
  grid show SL-F while payroll paid half, and the record would stop being the truth. The projection asks the ONE
  balance engine rather than counting a second time, weighs half days as 0.5 (SL-HD is also SICK_FULL), subtracts
  what it is overwriting, and judges per leave year. Six behavioural tests; counting days instead of weight, and
  forgetting the overwrite subtraction, each fail their own test.
- **L7 (holiday work) — weekends only; the label was wrong, not the rule.** Working a public holiday earns no
  comp-off, exactly as the Aug 27 ruling said. The seeded label promised "weekend or holiday work" and now reads
  "On Duty (weekend work)", with an idempotent data migration for the existing row guarded on the old text so a
  customised label survives. This mattered more than it looks: the code picker now shows labels rather than bare
  codes, so that sentence is what an operator reads when choosing. Live data: 58 on-duty days in 2026, none on a
  public holiday, so nothing changed retroactively.
- **Still open from L6:** no warning on a comp-off taken with no balance. Same shape as the sick warning and not
  yet asked about.

**Still deferred (L8–L10, L12, L13):** row-index selection and mouse-only drag (the keyboard half shipped Aug 31 — arrows,
Shift+arrows, Enter — so what remains is selection identity and pointer alternatives); accessibility of the
cells and dark-mode variants on the error cards; pre-existing org-level reads (`GET /api/organization` returns
the raw org row including the settings blob, `GET /api/organization/users` gates only on org membership,
`POST /api/upload/photo` has no role guard); `Number(x) || 0` zeroing cleared fields;
`HTTP_STATUS_FOR_EMPLOYEE_ERROR` exported from a `route.ts`; and, from M9, overlapping standing rules are not
surfaced at create and the same-scope tiebreak is the later start date rather than creation order.

### DTCM spare pool — deferred findings (Aug 26, 2026)

The pool is complete end to end: codes can be imported, are claimed
automatically on every ordinary create path, the level is visible above the
registrations list, and an empty pool warns at the counter. These are the
findings from the build review that were recorded rather than fixed. **None
blocks a Dubai event**, and each is independently shippable.

| # | Sev | Finding |
|---|-----|---------|
| D-1 | HIGH | **Three create paths never ask for a code.** `claimSpareDtcmCode` is wired into `registration-service` (REST + MCP single-create) and the public register route. It is NOT wired into **group registration**, **MCP `create_registrations_bulk`**, or the **speaker-companion** helper. So a company registering 12 people on a Dubai event, an agent-driven bulk import, and every faculty member get no compliance code and their badges print without a QR — silently, because the walk-up warning only fires on the two paths that were wired. The claim is one awaited call that never throws, so each is a small edit; the reason to think before doing all three at once is that bulk paths want ONE pool read for N registrations rather than N reads, which is the same work as D-3. |
| D-2 | MED | **Only the first 10 spares are attempted, and every caller starts at `spares[0]`.** `MAX_CLAIM_ATTEMPTS = 10` bounds the P2002 retry loop, but the candidate list is ordered deterministically (oldest import, then code) and every concurrent claimant walks it from the same end — so under real desk contention several stations collide on the same first codes rather than spreading out. Two stations is fine; four at 8am on day one would start burning attempts. Cheapest fix is to start each caller at a random offset into the spare list, which costs nothing and makes collisions rare instead of systematic. |
| D-3 | MED | **The availability read is two full scans, on the public register hot path.** Deriving availability is the right call (see the module docblock for why a stored flag is worse), but the implementation reads EVERY pool row and EVERY coded registration on the event, twice per claim, and the public register route is one of the callers. At current scale — a few thousand codes, a handful of registrations a minute — this is comfortably cheap and measurably so. It stops being cheap at a scale this feature does not have. The fix when it matters is a covering index plus a windowed read (`take` a page of candidates rather than the whole set), **not** a stored flag. |
| D-4 | MED | **A cancelled registration holds its code forever.** Cancelling releases the seat and the promo usage; it does not release the DTCM code, so the pool counts it as assigned permanently. On an event with heavy churn that quietly shrinks the spare pool with no way to reclaim. Deliberately not automatic: the code may already be printed on a badge in someone's pocket, and reclaiming it would hand a live credential to a second person. The right shape is an organiser-visible "N codes held by cancelled registrations — release them?" action, not a cascade. |
| D-5 | LOW | **The pool-empty warn is unlatched.** Every walk-up against an empty pool logs `dtcm-pool:empty` at warn, so a busy morning with no codes left writes one line per registration into `SystemLog` and feeds the SES alert path. Same class as the analytics no-secret alarm latched on Aug 20: the thousandth copy of a sentence adds nothing and buries `/logs`. Latch it per event per container. |
| D-6 | LOW | **Nothing surfaces the pool outside the registrations page.** The check-in page and the kiosk both consume codes indirectly and show nothing; an organiser looking at the event dashboard cannot see the level at all. Low value while the desk lives on the registrations page, worth revisiting if the check-in page becomes the day-one home screen. (Since Nov 11, 2026 the onsite desk shows the spare count on a row's DTCM panel; the Check-In page and the kiosk still show nothing.) |

### DTCM code at the onsite desk (asked and built Nov 11, 2026; before the Jan 15, 2027 Dubai event)

The desk team asked to generate a DTCM code at the onsite desk. Built the same
day (docs/DTCM_ETICKET_PLAN.md §5.4 "As built"): the desk row's **No DTCM
code** label and **Get DTCM code** panel (DET first, a spare code as the
alternative), and the message after a walk-in left without a code. What is
left is not code:

| # | Finding |
|---|---------|
| DD-3 | **Production has never called DET.** On Nov 11, 2026: no event had DTCM switched on, no `DtcmOrder` row existed, the spare pool was empty, and the saved credentials pointed at staging. Before the Dubai event: confirm DET has the production box's IP on its list (plan Q2), and whether a production barcode is a UUID (Q7, which decides QR or Code 128 on the badge). The first production purchase should be the bulk run a day or two before, with the desk button for stragglers. |
| DD-4 | **The desk does not stop a badge printing without a code.** The row's label is the warning; Print badge still prints. Decide whether printing for someone with no code on a Dubai event should ask first. Left out because a confirm on every such print slows a queue on a day DET is down, which is exactly when codes are missing. |
| DD-5 | **Desk staff cannot press "Read barcode again".** A ticket DET sold whose barcode was not read needs `dtcm.import` (ADMIN, ORGANIZER) to read it; the desk is told to ask an organiser. The read buys nothing, so it could be opened to `dtcm.assign`. A permission decision, so not changed here. |
| DD-6 | **FIXED Nov 11, 2026** (`c9fa26c1` and its review). Four staff routes answered with a registration's entry barcode and DTCM code to a caller without `barcode.view` (the save, the create, check-in, the walk-in); the save, and the agent's `update_registration` tool, let that caller write `dtcmBarcode`; and the sheet's blank on every save cleared the code for a MEMBER's edit. See docs/DTCM.md §4 (`registrationForCaller`, `dtcmCodeWriteRefusal`, `DTCM_CODE_WRITE_KEYS`) and `registration-door-credentials.test.ts`. What that work did not cover is DD-13 to DD-15. |
| DD-7 | **Older: the spare pool does not know about DET orders.** `claimSpareDtcmCode` never reads `DtcmOrder`, so a spare assigned while DET is selling for the same person leaves the bought ticket unused (`CODE_ARRIVED_MEANWHILE`). The onsite desk now refuses to offer the spare then (`deskMayOfferSpare`, review of 243b7136), asks DET's side again at the moment the spare is pressed, and holds it for 45 seconds after a press that got no answer; but all of that is one screen's care. The registration sheet's "Assign a spare code" is held only on its own request, and at the desk a purchase started elsewhere after that last read, or one the server has not recorded yet (it writes the PENDING row only after its first call to DET), can still cross a spare. A guard in the pool route (refuse a manual claim while the registration has a live order) would close it everywhere, and would also stop an organiser choosing a spare beside an UNCERTAIN sale, which the sheet allows today: an owner decision. |
| DD-8 | **Owner decision: should a walk-in on a DET-mapped event still take a spare by itself?** `createRegistration` claims a spare for every new in-person registration on a Dubai event when the pool has one, before the desk is asked anything. With the owner's "the desk issues from DET" (Nov 11), spares imported as cover for a DET outage are used up by the first walk-ins while DET is healthy. Today's answer is operational: import no spares for an event meant to issue from DET. |
| DD-9 | **Older: a DET sale with no barcode yet is announced as a success.** The purchase route answers 202 `PURCHASED_NO_BARCODE`; the client treats any 2xx as success, so "Get code from DET" shows "DTCM code issued by DET." and "Read barcode again" shows "Barcode read from DET." while no barcode exists. The amber notice under it is right; the green toast is wrong. A few lines in `dtcm-det-controls.tsx`. |
| DD-10 | **Older: nginx answers after 60 seconds, a DET purchase can take longer.** `deploy/nginx.conf` sets no `proxy_read_timeout` on `/`, and five DET calls at up to 30 seconds each can outlast it. The desk then reads "Service temporarily unavailable" while the server is still buying. The desk now shows "DET is issuing a ticket for this person" once it re-reads, instead of offering a spare; a longer timeout on the purchase route would remove the false failure itself. |
| DD-11 | **Older: a sandbox DET order blocks a production purchase for the same registration.** A PURCHASED order keeps its `activeKey` whatever environment bought it, so someone tested in the sandbox cannot be bought for in production until that order is reversed with the sandbox credentials, and the refusal's wording tells staff to enter the sandbox barcode. Production held no DET order on Nov 11, 2026, so nothing is blocked today: reverse any sandbox test orders on the real event before switching to production. |
| DD-12 | Listed once, from the review of 243b7136, not fixed: "Use this code" on the desk needs `registrations.update`, which a custom role with only the DTCM keys lacks (the button then answers 403); a press made while the browser is offline is sent when it reconnects (the library's default), so a purchase can happen later than the press; the desk's toasts do not name the person; the open panel's row id is cleared only by Close, so it reopens if that row is shown code-less again; the panel and the dialog have no component test (the repo has no DOM test setup). From the second round (of db18801d), also not fixed: the "not the code on this registration" note can still flash when the panel is opened, or Check again pressed, for someone another desk coded through DET (its button answers a stale-write refusal); the code a press just issued is remembered until the panel closes, so if the list re-read fails the panel shows only Close; a PENDING order left by a killed process reads as "DET is issuing" for up to ten minutes (`STALE_PENDING_MS`) though no purchase lasts three; an order bought in the other DET environment holds the spare with no "ask an organiser" beside it (see DD-11); opening the panel and every refused purchase re-download the whole registration list, and that list's refresh is last-arrival-wins; the Edit dialog does not check a mobile number's length or digits before saving, and names DTCM on events without it; a desk temp's phone edit also updates the linked speaker and the organisation's contact, as a name edit does. |
| DD-13 | **Older: two more answers carry the codes, to a custom role only.** (a) `GET /api/events/[eventId]/activity` (`activity.read`) returns each audit row's raw `changes`, which hold `qrCode` and `dtcmBarcode` in the before/after snapshots of every registration update, in a delete's snapshot, and the scanned value on a scan check-in; the organisation-wide `/api/activity` redacts, this one does not, money included. (b) `POST /api/events/[eventId]/accommodations` (`accommodation.write`) answers with the booking's whole registration row; its GET, PUT and room routes were given an allow-list and the create was missed. Every built-in role that reaches either also holds `barcode.view`, so today only a custom role without it is affected. Read in the code, not run. |
| DD-14 | **Older: the same four answers skip two other boundaries.** The detail read strips `supportingDocumentUrl` and `supportingDocumentFilename` for a caller without `supportingDocs.view` (MEMBER, ONSITE and WEBINARS lack it); the save, the create and the check-in answers do not, so the filename and the stored path reach them (the file itself stays refused). The create and check-in answers also skip `redactFinancialFields`, which matters only to a custom role without `finance.view`. One helper for "a registration as this caller may see it", applying all three redactions, would close this and keep the next answer from missing one. |
| DD-15 | **Older: the sheet's edit form can be filled from a stale row and saved with a fresh version.** Opening a row fills the form from the list's copy; the detail read that follows replaces the row, and the save sends THAT row's `updatedAt` and compares "changed" against it. Pressing Edit before the detail read returns, on a list cached from before someone else's change, sends the old values with a current lock token: the optimistic lock is defeated, and for a field that is "sent only when changed" (status, payment status, sponsor, and now the DTCM code) the stale blank reads as a deliberate clear. So an organiser's edit can still clear a DTCM code another desk or the bulk run just put there. Fix: take the form's `original` and its lock token at the moment Edit is pressed, so a row that moved underneath answers STALE_WRITE. It touches the main edit path of the most used staff screen: its own commit and check. |
| DD-16 | **Questions from the review of c9fa26c1, for the owner.** (1) An API key with no role is the full key and passes no tool gate, so it writes DTCM codes over MCP although the full-key row deliberately omits `dtcm.assign`: wanted? (2) `dtcm.import` alone writes and overwrites codes by CSV and reports "already assigned to another registration" without `barcode.view`: wanted? (3) The agent's prompt still tells a Member the session is read-only, while the gate lets them do what their keys allow (registration edits, check-in): which is meant? (4) Confirmation emails carry the entry barcode and are copied to the attendee's additional email (settable by a Member) and the event's CC addresses: inside or outside the `barcode.view` boundary? |

### Walk-in QR, the free kind: left by the review of cbb394ca (Nov 11, 2026)

Recorded, not built. Both need an owner decision before code.

| # | Sev | Finding |
|---|-----|---------|
| FQ-1 | MED | **The desk rate limits now stand at the main door of a free event.** A valid desk token swaps the public per-IP limits for 30 a minute per address and 600 per 30 minutes per QR (`public/events/[slug]/register/route.ts`, the desk branch). One address at its allowed 30 a minute spends the QR's 600 in 20 minutes, so the comment there ("stopped before it can spend the QR's budget for everyone") is not true, and someone looping junk requests with a photographed sheet can make every walk-in's submit answer 429 until the window resets. The limits predate the free kind (they were sized for exhibitors and guests); what changed is who stands behind them. Not fixed because venue Wi-Fi puts the whole queue on one address, so a tighter per-address limit would stop a real queue: the numbers are a tuning decision. Until then the desk's New walk-in form is the way around a blocked QR. |
| FQ-2 | LOW | **A free token is not re-checked against the rate on sale at submit.** The route re-checks that the rate is on, in its sales window, free, needs no approval and is not a sponsor link, but not that it is still the rate the Register link lands on. So a sheet keeps registering on its rate after the organiser unticks it for the main link, or after another rate sorts ahead. That is the rate's own direct link's behaviour, which stays open too. Decide whether the free QR should follow the main link exactly; if yes, the cleaner shape is a token with no rate in it that the route resolves at submit, which would also keep a printed sheet alive across a change of rate. |
| FQ-3 | LOW | Smaller, listed once: a free event whose rate needs approval for every type gets no Free tab and no reason; a refused free QR request leaves its tab blank with only a toast; the form's sponsor-code prompt scrolls to a field a free QR does not show if the rate is later marked as a sponsor link (the server refuses either way); the dialog's helpers and the form's desk-mode conditions have no component test. |

### Public register: a type with every rate switched off registers at the type's own price (older defect, found Nov 11, 2026)

Found by the review of cbb394ca, not introduced by it. **Owner to decide.**
`POST /api/public/events/[slug]/register` requires a rate only when the type
has an ACTIVE non-presenter rate (`pricing-tier-required`). A type whose rates
are all switched off (to close it, or never switched on: new events are seeded
that way), or whose only active rate is a presenter rate, passes that check
with no `pricingTierId`, is priced from `TicketType.price` (0 on every event
that prices by rate) and is registered CONFIRMED and COMPLIMENTARY with a
barcode. The type's id is in the public event API. Code path read, not run.
**Production on Nov 11, 2026: not exposed.** The four published upcoming
events have 19 active types and every one has a public rate switched on. It
opens the day someone closes a type by switching off its rates on a published
event. The likely fix is to count rates whatever their `isActive`, as
`grant-companion` already does: a type that HAS rates must be registered on
one. It is on the public money path, so it wants its own commit, tests and
review.

### Session revocation — deliberate carry-overs (Aug 25, 2026)

Web and mobile session revocation both work now (see SESSION_ARCHITECTURE §6).
These are the two things sized and deliberately not built.

| # | Sev | Finding |
|---|-----|---------|
| S-1 | MED | **Rotating `NEXTAUTH_SECRET` irreversibly breaks every outstanding hashed token.** `hashVerificationToken` peppers with that secret and the resulting hashes are **stored**, so a rotation invalidates every live password-reset, email-verification, team-invitation, survey, RSVP, speaker-agreement, presenter-agreement and reimbursement link with no way to re-derive them. `NEXTAUTH_SECRET_FALLBACK` exists but is only honoured by `eventsair-client.ts` for credential *decryption*, not here. **Sized and declined:** the fix is a `verificationTokenHashCandidates(raw): string[]` helper returning `[primary]` or `[primary, fallback]`, consumed as `{ tokenHash: { in: candidates } }` so it stays one query — but that is ~13 call sites across 8 files, for a once-ever break-glass action whose consequence is "everyone with a live link needs a new one", which is recoverable and arguably expected after a master-secret rotation. **Build it only if a zero-disruption rotation is ever a requirement.** Until then the consequence belongs in the rotation runbook, not in code. |
| S-2 | LOW | **A stolen mobile ACCESS token stays usable for its full 24h.** `api-auth.ts` verifies it by signature alone with no database read, so deactivation and revocation do not reach it. Accepted deliberately and marked with a `ponytail:` comment naming the ceiling: it runs on every mobile API call, and a per-request user lookup to shorten a bounded window is the wrong trade. The window is bounded because both doors that could *extend* it now check. Upgrade paths, in order of cheapness: shorten `ACCESS_TOKEN_MAX_AGE` (one constant, more refresh traffic, but it would break a client that assumes 24h), or put the lookup behind a short in-process cache (the `lobby-status` 3s pattern). Zero mobile logins on prod ever, so there is no live exposure today. |
| S-3 | LOW | **Token theft leaves no trace in Sign-in Activity.** `LoginEvent` records sign-in *attempts*; a stolen token skips login entirely, so the one view built for "is someone in my account" cannot show it. What would show it is `lastSeenAt` activity at implausible hours and the audit trail of actions taken. Worth a line in the incident runbook; a real fix means recording token *use*, not just token issue, which is a different and much noisier dataset. |

### Contacts inbound import — deferred review findings (Aug 18, 2026)

Three-lens adversarial review of the inbound `contacts_centralv1` import, the
do-not-import blocklist, and the tag-filter rework. 0 BLOCKER. Everything HIGH
was fixed in-band (see the CLAUDE.md entry). These are the deliberate carry-overs.

| # | Sev | Finding |
|---|-----|---------|
| C1 | MED | **`GET /api/contacts/tags` is the first `$queryRaw` on a tenant-scoped table.** [db.ts](../src/lib/db.ts) states raw client ops are deliberately NOT wrapped by the tenant extension, so under `RLS_SET_LOCAL=1` the statement runs with no `app.current_org`, the Contact policy fails closed, and the tag filter silently returns `{tags: [], usage: []}` — no error, no log. Not a leak (the explicit `WHERE "organizationId"` holds). Fix: issue it inside `tenantTransaction()`, which does the `SET LOCAL` on the tx backend. **Platform precondition — must be closed before RLS is enabled anywhere real.** |
| C2 | MED | **`check-tenant-als.sh` now passes vacuously on `src/app/api/contacts`.** The gate counts `runWithTenant(` against handler count and separately checks read placement on `SWEPT_MODELS` (`.contact.findMany` etc). Converting that route's only swept model read into `$queryRaw` removed the thing the gate inspects, while the textual `runWithTenant` wrap remains. Fix: extend the gate to flag `$queryRaw`/`$executeRaw` inside swept route dirs. Pairs with C1. |
| C3 | MED | **`getTagColor` is now a 5th copy, and one existing copy already diverges.** Verified: `contacts/[contactId]/page.tsx`, `bulk-tag-dialog.tsx`, `contact-detail-sheet.tsx`, `import-contacts-dialog.tsx` (a 4-colour `bg-blue-100` palette, so the same tag renders a different colour there today), plus `tag-filter-popover.tsx`. The rework relocated the page's copy rather than consolidating. Fix: one `src/lib/tag-colors.ts`, point all five at it. |
| C4 | MED | **Imported tags bypass `normalizeTag`.** Nine in-app write paths Title-Case tags; the import deliberately does not, because the n8n/Webflow tag filter matches case-sensitively. Consequence now visible in the new popover: `"MASH in Focus"` and `"Mash In Focus"` are two rows with two counts filtering to disjoint sets, while `TagInput` hides one as a duplicate. Fix: normalize on import and fix the n8n matcher, or state the split in both the script header and the tags route so nobody "fixes" it by adding `normalizeTag`. |
| C5 | MED | **The documented undo decays with use.** "Delete every Contact tagged `central-import`" is safe at t=0. Once an imported contact registers for an event, `syncToContact` updates that same row with real `eventIds` and history while the tag remains. Fix: state the undo as tagged **AND** `eventIds = []` **AND** `createdAt <= <run time>`, or have the script print its run timestamp. |
| C6 | MED | **No test executes the tags route's SQL output mapping.** `mockDb.$queryRaw` is stubbed to `[]`, so `rows.map`, the `localeCompare` sort and the `Number(r.count)` BigInt conversion never run with data. Fix: stub a two-row result. Related: nothing pins `title: true` in `buildCentralRows`' Prisma select — dropping it silently stops sending titles with no test failing. |
| C7 | LOW | **`NAME_IS_EMAIL` deletes people whose surname field holds their email.** 85 of the 304 had a plausible real given name (e.g. `acweyand@med.umich.edu`, U. Michigan Medicine). Bounded: 0 of the deleted rows had any `eventIds`. The correct action is repairing `lastName`, not deleting. |
| C8 | LOW | **The import cannot carry `title` inbound.** `SELECT_COLS`/`mapRow` in the script omit it while the same change adds it outbound. Harmless today (mirror has 0 non-null titles) but lossy once the reconcile populates them and someone re-runs with `--include-synced`. |
| C9 | LOW | **Offset pagination on a collation-ordered key with no tiebreaker.** `order=email.asc` + `offset` across 57 pages. Postgres guarantees no stable order for collation-equal keys. Fix: keyset-paginate (`email=gt.<last>`). |
| C10 | LOW | **`created` counts rows `skipDuplicates` may have dropped**, so the reported figure can exceed the actual insert count. The `before → after` line is the honest number. |
| C11 | LOW | **The blocklist is not wired into the public registration form**, which the module header names as the door the spam walked in. Only the local script consumes it. Fix: call `screenContact` in the public register + contacts import routes with a logged `warn` on refusal, or soften the header. |
| C12 | LOW | **`emailDomain` is duplicated** between `contact-import-blocklist.ts` and the private one in `internal-domains.ts` (already a documented dependency-free leaf module — the natural home). |
| C13 | LOW | **`sanitizeImportedTag` is exported from a self-executing script**, so it is untestable (importing it runs `main()`) and untested, despite carrying the JSON-blob unwrapping and machine-id rejection logic. Fix: move it beside `screenContact`. |

### Reimbursement documents on the speaker profile (Sep 9, 2026): the passport mirror is an owner call

The speaker page's Reimbursement card now lists the files a speaker attached to their reimbursement form, linking to the same authed download route the console uses. That was the easy fix, shipped Sep 9, 2026. What was deliberately NOT done: copying the passport into the speaker's **Documents** card (`SpeakerDocument`), which is where the *profile form* already puts its passport copy. Two reasons it needs a decision rather than a patch. The Documents card is readable by **MEMBER**, the reimbursement rows are not, so a mirror widens who can open that passport (consistent with the profile form, but a widening all the same). And it is a real file copy across two storage prefixes with replace-in-place semantics (one passport per speaker, whichever form it came through), plus the question of which copy wins when both forms are used. Receipts never belong in the Documents card; they are claim evidence. Build the mirror only if the owner wants one passport slot regardless of the door it came through.

### Speaker honorarium (Sep 3, 2026): left out on purpose

- **MCP.** `create_speaker` / `update_speaker` / `list_speakers` do not carry the honorarium; it is set from the reimbursement console or the speaker page only. Exposing it means deciding whether an org API key (admin-equivalent everywhere) may set a payment figure through an agent, which is a policy call, not a wiring one.
- **Speaker CSV import** has no honorarium column. Add it with the same `readHonorarium` validation (amount > 0 and a supported currency) or the importer will write figures the form cannot pay.
- **The default MMG faculty agreement and its email still say "no speaker fee or honorarium is provided"** in five places. Deliberate: that is MM Group's Mecomed stance. An event that pays one edits its own copy and can use `{{honorarium}}` there. A per-event switch that swaps the clause automatically was not built.
- **Abstract-author emails** (presenter agreement, travel grant) do not carry the variable. They are author communications, not faculty ones; the author's Speaker row may have no fee at all.
- **Per-speaker preview overrides** use the sample "USD 1,500.00" unless a `speakerId` is passed; the representative-speaker overrides in `email-preview-data.ts` deliberately do not lift a real person's fee into an audience-level preview.

### Event postponement + bulk session delete (Sep 2, 2026): what was left out on purpose

Shipped: `shiftSchedule: true` on the event PUT moves every session, every
future tier window and every future submission deadline by the calendar-day
delta of the start date in one transaction; the All Sessions panel gained
select-all / select-day / Delete selected. Decided with the owner: dinner dates
are NOT shifted (a past dinner can simply be disabled), tier windows ARE
(future dates move, past dates stay), and the deadlines follow the same rule.

- **MCP `update_event` still refuses `startDate` / `endDate` entirely**
  (`FIELD_NOT_ALLOWED`), so the shift is REST-only. If an agent needs to
  postpone an event, the honest path is to lift that refusal and thread
  `shiftSchedule` through, with the same day-delta gate. Not done: the refusal
  exists because a date change cascades into Zoom and scheduled emails, and
  the shift now handles exactly that cascade, so the original reason is weaker
  than it was. Owner call.
- **A same-day time change on a WEBINAR still goes through the anchor cascade,
  not the shift.** If an organiser changes both the day AND the start time in
  one save, the shift wins and the anchor keeps its old wall-clock on the new
  day. Acceptable for a postponement; documented in the route. A "shift then
  cascade" combination was considered and rejected as two moves for one edit.
- **Dinner dates and hotel nights are named in the dialog as "check these"**
  rather than shifted. If a real postponement shows organisers forgetting,
  the `shiftDateUnderRule` helper already generalises to `RsvpItem.startsAt`
  in one line; accommodation should never auto-move (real hotel bookings).
- **Bulk delete has no "delete all" affordance beyond select-all**, by design,
  and the cap is 200 ids per call.

**Deferred from the same-day review** (14 findings; the behaviour-wrong and
docs-lie set was fixed in-band, these are the rest):
- **Concurrency on the two per-session loops.** The transaction updates
  sessions one row at a time while holding the Event row lock, and the
  post-commit Zoom re-sync is sequential and re-reads the Event per session.
  Under a second through the pooler for a typical agenda, so not a risk today;
  `mapWithConcurrency` (src/lib/concurrency.ts) is the fix when an event with
  Zoom on many sessions makes the save feel slow.
- **A webinar postponed with a TIME change in the same save** ends with
  `Event.startDate` at the new instant while the anchor keeps its old
  wall-clock on the new day (the shift preserves time of day; the cascade is
  skipped). Everything attendee-facing reads the anchor, so the divergence is
  in the Event row. The fix is "shift, then cascade the anchor to the exact
  instant if its wall-clock changed", which is two moves for one edit and was
  left for the case that actually needs it.
- **Select-all can exceed the 200-id cap** and the API answers "Invalid
  input". Chunk the request client-side, or raise the cap.
- **The per-day checkbox uses `Array.every`**, which is vacuously true for an
  empty day group. Not reachable today (days come from real sessions); its
  sibling in the header already carries the `length > 0` guard.

### Public agenda — the rest of the multi-track proposal (Aug 17, 2026)

Items 1 and 2 of the agenda UX proposal shipped (parallel blocks keyed by hall,
and the day/track tab hierarchy). The remainder was ranked with the owner and
deferred. Grounded in what the real agendas contain, read off production on
2026-08-17: EHSMHC2026 is 2 days / 12 sessions / 3 halls with a clean three-way
parallel block, BHS2026 is 1 day / 15 sessions with a workshop straddling two
consecutive plenary sessions.

**Speaker de-duplication (highest value of what is left).** On BHS, a session
lists five or six speaker chips and then repeats the same people underneath
their own topics. Session V shows Dr Khaled Al Qawasmeh, Dr Mohamed Abuhaleeqa
and Dr Somaya Alnuaimi twice each. The rule: chairs and moderators stay at
session level always; a plain speaker who appears on a topic renders only
against that topic. Session V's chip row drops from five to two and the card
becomes a run-sheet you read down. Small change, entirely in the public agenda
card, no data or API work.

**Add to calendar, per session.** [calendar-links.ts](../src/lib/calendar-links.ts)
already builds Google, Outlook and RFC 5545 ICS links and was written for the
webinar confirmation email, where it encodes everything in UTC so it is
timezone-proof by construction. Reusing it per session on a multi-day
conference is close to free. A whole-day or whole-event `.ics` is the same
work again.

**Live-now marker and auto-scroll on the event day.** High value on site, low
cost. Nothing exists for this today.

**Sticky day and track bar.** On BHS the filters scroll out of view within one
screen and there is no way back without scrolling to the top. On mobile the
same applies to the hall label inside a stacked parallel block: once you scroll
past "WORKSHOP ROOM" there is nothing telling you which column you are in.

**Per-session anchor links** (`#session-<id>`) so an organizer can link one
session from an email. Currently impossible.

**Find a speaker.** A text filter over the day. Dr Maryam Darwish appears in
three sessions on BHS across both halls, and there is no way to answer "where
am I speaking" without reading the whole programme.

**Print the parallel block as a grid.** Print currently stacks the columns
(`print:grid-cols-1`), which is safe but loses the structure at exactly the
moment it matters most, since a printed programme is the artifact people carry
around the venue. A4 portrait with three columns of long titles is the reason
it was not done first.

**Star sessions into a personal agenda**, browser-storage only, no login. The
classic conference-app feature and the largest piece here.

**Two data observations, not code.** All three EHSMHC tracks are the same blue
(`#3B82F6`), so track colour carries no information on that event and the
design deliberately does not depend on it. And `location` duplicates the hall:
it is empty on 11 of 12 EHSMHC sessions, set only on Opening Ceremony, which is
also the one session with no track. Either set the track there and clear the
location, or decide `location` means something finer (a floor, a room number)
and render both.

### ~~Public agenda is 404 for attendees on every event~~ — RESOLVED, deliberate (owner, Aug 18, 2026)

**Owner: "agenda will be open later, nothing for now."** The unpublished state is
intentional while programmes are still being built. Do not re-raise it. The
mechanism below is left recorded because it is the switch to flip when they do
open, and because "the page 404s" reads as a bug to anyone who finds it cold.

Found while setting up the local preview. `GET /api/public/events/[slug]/agenda`
returns 404 `Agenda not published yet` unless `settings.agendaPublished` or
`settings.programmePublished` is true, and neither is set on any of the seven
published events. So `/e/<slug>/agenda` is currently unreachable for the
public everywhere, including EHSMHC2026 and BHS2026.

This may be deliberate (agendas still being built, nothing is missing yet), but
it is worth confirming rather than discovering on the morning of an event. Two
of the seven are inside two months.


### Presenter registration: the sign-in door still sends the delegate email (Aug 11, 2026, DEFERRED by owner)

Recorded when the presenter feature shipped. Deliberately left as-is; not a
defect, an inconsistency worth closing when someone hits it.

**What happens.** There are two abstract doors. `/submitter` creates a new
account and sends a welcome email, so the presenter fee and the quote PDF fold
into that one email (owner decision D7: one email, not two). `/abstract-start`
is the door a returning submitter uses when they already have an account. It
sends no welcome, so `callerSendsFeeEmail` is left unset there and the person
receives the ordinary delegate registration confirmation instead, subject line
`Your registration for X`.

**Why it was not simply suppressed too.** Suppression with nothing behind it
silently drops the quote, which is worse than wrong wording. The flag is
documented on
[registration-service.ts](../src/services/registration-service.ts) as usable
ONLY where the caller sends a replacement.

**Why the wording still grates.** At that moment nothing has been accepted, so
"Your registration for X" reads as a settled place at the event, which is the
same objection that produced D7 for the other door.

**The fix when it is wanted.** Either (a) a dedicated
`presenter-registration-confirmation` system template with presenter wording,
which also gives organizers a fee email they can edit independently, or (b)
a small "here is your presenter fee" send on the sign-in door reusing
`buildPresenterFeeEmailExtras`, which already returns the block, the text
mirror and the attachment. Option (b) is roughly an hour; option (a) adds an
editable template and its preview sample.

**Note the volume is low.** This path only fires for someone who already has an
account on this event AND signs in through the abstract link AND the event has
presenter rates configured.

### Cloning a WEBINAR event produces a broken webinar (Aug 10, 2026, NOT FIXED)

Found while triaging `zoom:webinar-non-anchor-create-refused` in prod. Not
picked for the fix round; recorded here because it sits on a workflow we will
hit.

**The defect.** [clone/route.ts](../src/app/api/events/%5BeventId%5D/clone/route.ts)
copies `settings` wholesale, resetting exactly one key:

```ts
const settings = { ...(source.settings as Record<string, unknown>), reviewerUserIds: [] };
```

`settings.webinar.sessionId` is a **foreign key into the source event's
sessions**, so the clone inherits a pointer to a session belonging to a
different event. Prod showed it directly: event `cmsn5lhjk…` carrying
`anchorSessionId: cmsmykig…`, the anchor of the *other* event in the same log
window.

**Consequences** (all verified against source):
- `webinarSecondRoomViolation` compares each session against the foreign anchor
  id, never matches, and refuses with 409 `WEBINAR_ANCHOR_ONLY` naming a session
  that does not exist on that event. **You cannot attach Zoom to any session on
  the clone.** The organizer hit this twice, then abandoned the clone and built
  a fresh event 11 minutes later.
- The console shows "Configure Zoom" (the anchor lookup correctly returns null).
- Attendees on a non-anchor session get `session-detail:webinar-anchor-dangling`
  instead of the redirect.

**Not a security issue**, and not by luck: every anchor lookup binds `eventId`
from the July 28 sweep, so the foreign id resolves to null rather than reaching
another event's row.

**Recovery exists but is poor.** The banner's "Run provisioner" heals a
dangling pointer, but then creates a *second* anchor session alongside the one
clone already copied.

**The fix.** Rewrite the clone's settings handling as an **allow-list**:
config keys copy (`viewingMode`, `lobbyVideoUrl`, `lobbyImageUrl`,
`lobbyMessage`, `autoProvisionZoom`, `defaultPasscode`, `waitingRoom`,
`autoRecording`, `automationEnabled`), identity/state keys are dropped
(`sessionId`, `autoCreated`, `provisioningAt`).

An allow-list, not a deny-list: a deny-list goes stale the next time someone
adds a key, which is exactly what happened here. `reviewerUserIds` proves it:
somebody reasoned about this once and the reasoning did not survive the next
key that needed it.

**Same edit should reset `onsiteUserIds`**, which sits in the same blob, holds
the same kind of thing (per-event staff assignment), and currently carries last
event's desk temps onto the clone.

**Live state at time of writing: no event is broken.** All 4 webinar events have
anchor pointers resolving to their own sessions. But
`hemophilia-awareness-series-2026-july-10` is a *series*, and cloning is how you
build the next instalment.

### Webinar duration has no input anywhere (Aug 10, 2026, organizer-reported as "calendar says 1 hr not 1.30")

Investigated and **the software is correct**: `test-webinar` is 12:00–13:00 UTC,
and the event row, anchor session and Zoom meeting all agree; feeding a
90-minute window through the encoder produces
`dates=…T120000Z/…T133000Z`. Nothing dropped 30 minutes; the 90 minutes never
reached the database.

The real gap is product, not code: **there is no duration field for a webinar
anywhere in the UI.** The console *displays* `zoom.duration` read-only and the
Zoom form has no duration input. A webinar's length is implied entirely by the
event's start/end datetime (create form or Settings → General). An organizer
thinking "this webinar is 1.5 hours" has no field that says so.

Compounding it: we push session times **to** Zoom (the Aug 4 retime cascade) but
never read Zoom's duration **back**, so changing the length in Zoom's own UI is
silently lost.

**Open question for the owner before building:** where was 1.30 entered? If it
was the event end time in Settings, that is a save bug to chase. If it was
Zoom's own UI, or no field could be found, the fix is a duration control in the
Webinar Console that writes the anchor session's `endTime` (and cascades to Zoom
through the existing `session-service` path).

**Adjacent latent bug found while checking**, not fixed: `fromDatetimeLocal` in
[events/new/page.tsx](../src/app/%28dashboard%29/events/new/page.tsx) **hardcodes
a Dubai offset** (`4 * 60 * 60 * 1000`) while the form also collects a
`timezone`. Inert today because every event is Dubai; wrong the moment one
is not, and a hard blocker for the platform instance.

**Aug 11 update, still open:** the same hardcoded-Dubai pair also backs the
event **Start / End** fields in Settings -> General
([settings/page.tsx](../src/app/%28dashboard%29/events/%5BeventId%5D/settings/page.tsx)
`toDatetimeLocal` / `fromDatetimeLocal`). Unlike the deadline bug fixed that
day it is **symmetric, so it does not drift** on re-save; it is simply wrong
for the 2 live `Asia/Muscat` events, which are edited 4 hours out. Deliberately
left out of the deadline fix to keep the blast radius small: event dates gate
session validation, agenda day-bucketing and the M9 out-of-range guard, so
moving them onto `wallTimeInTzToIso` deserves its own pass with those three
re-checked. The settings page is the one entry on the
[check-datetime-local.sh](../scripts/check-datetime-local.sh) allow-list, and
that entry disappears when this is done.

### Public banner container widths have drifted (Aug 10, 2026; RESOLVED Sep 10, 2026)

Found while fixing the confirmation page's squeezed banner. **Four different
widths across the 19 public pages**: `max-w-[1400px]` (9 pages: sign-in,
my-registration, password, survey, agreements, submitter-register,
complete-registration), `max-w-[1120px]` (4, the register family),
`max-w-5xl` (2, agenda and group register), and unset (4: my-group, rsvp,
session, and confirmation until it was fixed).

**Swept Sep 10, 2026 (owner: 1200px, centred, everywhere; 1400 shipped first and was narrowed the same afternoon).** The frame is now
`EventBannerBand` in `src/components/public/event-banner.tsx`, the only place
the width lives; all 20 render sites go through it, and
`__tests__/components/public-banner-band.test.ts` fails on any page that
inlines its own wrapper or declares the width elsewhere.

### Custom email templates: "Start from" an existing template (Sep 17, 2026, owner: "not now")

**The gap.** New Template (Communications → Email Templates) gives a stub
("Dear {{firstName}}, Your content here...") and the organiser pastes the
rest in by hand. Production shows the cost: 10 custom templates across 7
events, and the same ones keep being rebuilt ("Joining Instruction -
Delegate" on 3 events, "Joining Instruction" on 2, two faculty variants on
Pan Hematology Summit 2026). The manual path today is: open the base
template, source view, copy the HTML, New Template, paste, retype the
subject; the plain-text version is lost every time.

**The design, when picked up (about half a day).** A "Start from" select in
the New Template dialog offering blank or any of this event's templates,
system or custom; one server route `POST .../email-templates/[id]/duplicate`
that copies subject, HTML and text under the new slug, atomically and
audited (a client-side copy would depend on the list payload carrying the
body). No schema change, no migration, no runtime cost.

**The one trap.** A copy of an automatic email (registration confirmation,
payment confirmation, the webinar sequence) carries tokens only that
automatic sender fills (`{{paymentBlock}}`, `{{joinUrl}}`, `{{receiptBlock}}`).
Since Sep 11 `sendEmail` refuses an unresolved token by name rather than
mailing a literal, so a copy cannot send a broken email, but the dialog
should list which tokens the chosen base carries that a saved-template send
cannot fill, so the organiser removes them before the first send.

**Out of scope unless asked:** copying from another event's template (event
clone already carries every template across, since Jun 29).

### Saved email templates drift behind the built-in defaults (Aug 10, 2026, owner: "add to backlog")

Surfaced while fixing the session-proposal confirmation email. Three related
items, one root cause, none urgent.

**The root cause.** `EmailTemplate` rows are **snapshots** of the built-in
defaults, seeded automatically the first time anyone opens Communications →
Email Templates for an event, edited or not. `getEventTemplate`
([email.ts:3197](../src/lib/email.ts#L3197)) then resolves **saved-always-wins**:

```ts
if (dbTemplate?.isActive) return { ...dbTemplate, branding };
```

No date and no version comparison, so a row saved eighteen months ago beats a
default improved this morning. That is correct for genuine customization and
wrong for a row nobody ever touched, and the system cannot tell the two apart.

**1. Clone propagates staleness (the item the owner backlogged).**
[clone/route.ts:330](../src/app/api/events/%5BeventId%5D/clone/route.ts#L330)
copies every row verbatim. An event created from scratch has no rows and so
uses the current default; a **cloned** event inherits the source's frozen
copies and is born behind. It compounds across generations of clones.

Owner decision Aug 10: **option 1 for now** (leave it: ten events, low clone
volume, and the fallback means nothing looks broken), revisit at option 2 when
clone volume justifies it.

- *Option 2, when it does:* on clone, skip rows whose content is **identical to
  the current built-in** (a pure seed) and copy the rest. The new event then
  falls back to the current default for the untouched ones. Same
  content-comparison discriminator the Aug 10 migration used to decide which
  saved rows were safe to rewrite, so it is consistent with what already ships.
  Caveat: the comparison is against *today's* built-in, so a row seeded in
  January and untouched will not match and still reads as "edited". It helps
  future clones more than it repairs past ones. Contained to the clone route,
  plus a test, plus a line of UI copy so a skipped template is not a surprise.
- *Option 3, the real fix:* version the copies (store which default version each
  came from) and surface "update available", the way a package manager does.
  **This belongs to the platform instance, not to MM Group.** At ten events the
  debt is trivial; at five hundred, "improve one email" means five hundred
  frozen copies and a migration every time. Cross-reference
  [PLATFORM_DECISIONS.md](PLATFORM_DECISIONS.md).

**2. Seven events silently omit the proposal number.** Verified Aug 10 against a
full copy of prod: 7 of 10 saved `session-proposal-confirmation` rows predate the
Aug 4 serial-number feature, so those events' proposal emails **never render
`{{proposalNumber}}`** even though the default does and everyone assumes it does.
Live, cosmetic, unnoticed until now. Fixing it means deciding whether to inject a
row into templates an organizer may have customized, which is exactly the
judgement call option 3 exists to remove. Owner call.

**3. The Aug 10 legacy-key compatibility shim.** `session-proposal-notify.ts`
still emits `proposalTheme` and `proposalFormat` as empty strings so a template
the migration deliberately skipped degrades to a blank row instead of printing a
raw `{{proposalTheme}}` (renderTemplate prints unknown keys **literally**).
Standard expand/contract: added, migrated, and now awaiting the contract step.
Remove once no saved template references either key. Zero rows referenced them
after the Aug 10 migration, so this can go whenever someone is in the file.

### Guard warn lines: route context on the remaining call sites (Aug 10, 2026)

`requireOrgId`, `denyReviewer` and `denyFinance` log the refusal **inside the
guard** so no call site can forget it. The cost is that the line only knows what
the guard knows: role and userId, not what was refused.

Aug 10 triage: 51 warnings in 3 hours from one SUBMITTER took a five-step
deduction to place (group by `msg`, notice the exact 2:1 ratio, list the hooks the
shared abstracts page mounts, grep which of those routes carry which guard, match
the arithmetic). One field would have answered it outright.

**Shipped:** all three guards take `{ route, eventId }`, threaded at the three
routes that actually fire today (`tickets:list`, `tickets:create`,
`email-templates:list`, `email-templates:create`, `tags:list`). Keys are omitted
rather than logged as `undefined`, pinned by test, mutation-verified.

**Remaining:** ~142 `requireOrgId` and ~211 `denyReviewer` sites still pass none.
That is fine and deliberate, because **a route no restricted role can reach never
logs**, so this is opportunistic: add `route` when you touch a route a restricted
role can reach. A 356-site sweep is a merge conflict, not a fix.

**Negative result, recorded so nobody retries it.** Deriving the route inside the
guard from `new Error().stack` was evaluated and **rejected**: the production
build emits `.next/server/app/api/.../route.js` as a **764-byte re-export with
none of the handler logic** (verified: zero occurrences of `requireOrgId` in it),
so the handler runs from a shared chunk and stack frames name the chunk, not the
route. It would have looked correct in dev and produced nothing in prod. Same
verdict for `headers()`: it is async in Next 16 and these guards are sync, so
adopting it would mean making ~356 call sites await.

### `npm run db:migrate` has no target guard (Aug 10, 2026)

`db:push` is wrapped by [guard-db-target.sh](../scripts/guard-db-target.sh),
which refuses to run against anything but the local container. `db:migrate` is a
bare `prisma migrate deploy` that goes wherever `DATABASE_URL` points.

It **cannot** repeat INC-002 (migrate deploy is non-destructive and never
prompts), but it is the same shape of hazard: a command whose target you infer
rather than verify, in a repo where `.env` has pointed at prod before. Roughly a
five-line fix, with the wrinkle being a clean opt-out for the box and CI deploy
paths, which legitimately must run it against prod. Needs a moment's thought
about the opt-out mechanism rather than a reflexive guard.

### ~~Worker job locking — replace the session lock with an expiring lease~~ ✅ SHIPPED Aug 10, 2026

Deferred in the morning ("watch today's fix first"), then built the same day
because the watch answered in 30 minutes rather than 24 hours — and answered no.

Moving the worker to a session-mode connection narrowed the advisory-lock leak
but did not close it: prod went from 435 runs/day to **7 in 30 minutes**, with
three locks caught held by connections idle for minutes. The split happens
inside Prisma's own pool, below the pooler, so no connection *type* could fix it.

Replaced with `JobLease` (migration `20260810120000`, additive) +
`worker/lib/job-lease.ts`: claim is one atomic
`INSERT … ON CONFLICT DO UPDATE … WHERE free-or-expired`, so connection identity
cannot affect correctness; leases expire so a killed worker frees its job
instead of wedging it; every mutation is owner-conditional so an overrunning
tick cannot release its successor's lease. 14 real-Postgres tests including the
connection-split case — which a mocked Prisma cannot express, which is why the
original bug survived a year of green unit tests.

### Billing accounts — per-event vs org-shared payer records (Aug 6, 2026, owner: "will come back later")

Raised by the owner mid-Phase-2 as *"billing accounts is per event and not global please"*.
The codebase currently sits **between** the two readings, which is why this needs
an explicit ruling rather than a guess:

- **Availability IS already per event** — a `BillingAccount` is attached to
  specific events through the `EventBillingAccount` junction (June 29, 2026), so
  the payer picker on Event B only offers payers attached to Event B.
- **The RECORD is org-level** — `@@unique([organizationId, name])`, so
  "Cleveland Clinic" is one row shared by every event it's attached to.

The consequence that surfaces in the group flow: `findOrCreateBillingAccount`
does exact-name reuse at the org level, so when a coordinator types their
company's details and a payer with that name already exists, **the newly typed
address / contact / tax number are discarded** and Event B silently inherits
Event A's (possibly stale) details. The PO/`payerReference` is already
per-registration/per-group, so it is not affected.

**The two options put to the owner:**

1. **Separate payer record per event.** Matches the wording literally. Cost: no
   consolidated view of what one company owes across events; the `needsReview`
   duplicate-flagging + `mergeBillingAccounts` tooling loses its meaning; needs a
   schema change (drop the org-level unique, re-key to the event).
2. **Keep one record, fix the stale-details problem.** Payer stays one org row
   attached per event; coordinator-supplied details are captured against that
   event/group and flagged for finance instead of being silently dropped. No
   core schema change.

Deferred by the owner during group Phase 2 ("will come back later, proceed to
phase 2"). **Nothing was changed** — today's behavior is exactly as described
above. Pick this up before a second event reuses a payer with different billing
details, because that is when the silent inheritance produces a wrong invoice.

### Group registration — promo codes ✅ SHIPPED Aug 7, 2026 (`cf043e33`)

**Reverses** the v1 exclusion in GROUP_REGISTRATION_PLAN §8 ("promo codes on
groups"). Before this, the group path had zero promo handling — which is why
the Promo Code column on the sales export came out empty for every group
member.

**OWNER DECISION: the code applies to the FULL AND FINAL INVOICE**, as one
discount against the consolidated total — not per member, not on each
member's registration row.

**Most of the document side already exists.** `Invoice.discountCode` and
`Invoice.discountAmount` are already columns, and the PDF already renders a
`Discount (CODE)` line from them (invoice-pdf.ts). Card checkout already
charges the INVOICE total rather than recomputing, so a discounted group is
charged correctly with no change there. What is missing is upstream: entering
the code, validating it, and populating those two fields in
`createGroupInvoice`.

**To build:**
- A code field on the coordinator form + validation against the same rules the
  individual path uses (active, date window, applicability, caps).
- `createGroupInvoice` computes and stores `discountCode`/`discountAmount`, so
  the frozen total already includes the discount.
- Record the redemption (`PromoCodeRedemption`) — see the open question below
  on how many uses that is.

**BUILT.** Code held on `RegistrationGroup.promoCodeId` (the discount belongs
to the deal, so it carries onto a reissued invoice); the money freezes onto
`Invoice.discountCode`/`discountAmount`. Read-only promo rules extracted to
[src/lib/promo-validation.ts](src/lib/promo-validation.ts) — they had been
hand-rolled twice already and groups would have been a third copy.

Verified end to end: GROUP20 (20%) on a $350 group → $70 discount, $14 VAT (tax
follows the DISCOUNTED base), $294 total, usedCount 1, discount line rendered
on the PDF. Found and fixed in the same round: the group PDF builder hardcoded
the discount to zero, so a discounted invoice printed a subtotal and total that
did not reconcile — correct in the database, wrong on the document the company
receives. Pinned by a mutation-verified regression test.

**The three answers below were ASSUMPTIONS, not owner decisions — revisit if any
is wrong (each is a small change):**

1. **One code on a group = ONE redemption**, matching "against the full and
   final invoice". Claimed conditionally when a cap exists, so two groups
   racing for the last use can't both take it.
2. **The coordinator enters it on the public form**, parity with individual
   registration.
3. **A SUPPLEMENTARY invoice does not re-apply the discount** (people added
   after one was settled); a REISSUE does. Granting it again on each later
   top-up would be a second discount off one negotiation.

Also decided in passing: `maxUsesPerEmail` is deliberately NOT charged against
the coordinator — it exists to stop one PERSON reusing a code, and counting a
company's group against their personal allowance would block that company's
next delegation. And a type-restricted code discounts only the members on
those types (still one invoice line; it only sets the base).

**Still open:**

- **Applying a code to an ALREADY-ISSUED invoice** (your team negotiating a
  discount after the fact) is not built — today the code must be entered at
  registration. That would mean cancelling and reissuing the invoice.
- **Credit notes / refunds** on a discounted group — the credit note caps
   against the paid total, which is already net of the discount, so this is
   probably free; worth a test rather than an assumption.

### Billing account — per-event breakdown (Aug 6, 2026, owner request, NOT BUILT)

Owner's ask: under a payer, show **per event** — the registrations it covers
with their details, the invoices raised, and how much has been paid ("event 1,
2 registrations along with details, paid invoice 10,000 USD").

**What exists today** (so this isn't rebuilt from zero):

- `GET /api/billing-accounts/[billingAccountId]` ALREADY returns
  `registrations` (attendee name/email, event id+name, ticket type, status,
  amounts) + `registrationCount` + `attachedEvents`.
- **But the only UI consumer — the "Events using {payer}" dialog in
  [billing-accounts-card.tsx](src/components/settings/billing-accounts-card.tsx)
  — reads `attachedEvents` ONLY.** `detail.registrations` is fetched on every
  open and rendered nowhere. Half the data for this feature is already on the
  wire and thrown away.

**What is missing:**

- **Invoices are not in the payload at all.** Needs `Invoice` rows for the
  payer — which is NOT a simple `where: { billingAccountId }`, because an
  invoice links to a registration or a group, not to the payer directly. The
  join is via `registration.billingAccountId` OR
  `group.billingAccountId`, so both shapes must be covered or group invoices
  silently vanish from a payer's view.
- **Paid amounts.** Prefer the invoice's own `status`/`paidDate` plus the
  linked `Payment` over recomputing from registrations — a group is settled by
  ONE payment covering N members, so summing per-registration would
  under-report it.
- **Per-event grouping + a UI surface.** The current dialog is an
  attach/detach checkbox list; this wants a proper detail view (the CRM record
  pages are the closest house pattern).
- **Finance gating.** The existing billing routes are `denyFinance`-guarded;
  anything showing paid amounts must stay behind that boundary.

Related but distinct: §"Billing accounts — per-event vs org-shared payer
records" above (whether a payer's DETAILS should differ per event). This item
is read-only reporting and does not depend on that decision.

### Group Registration Phase 3b — edit a member (Aug 6, 2026, owner: "add to backlog")

**Add member SHIPPED** (`36467a7c` service + API, `448165fa` dialog). The
remaining half of Phase 3b — letting a coordinator CORRECT an existing
member's details — is deferred.

What it would be, so it can be picked up cold:

- `PATCH /api/registrant/my-group/[groupId]/members/[registrationId]`,
  ownership bound on `coordinatorUserId` like its siblings, 404 (not 403) on a
  group they don't coordinate.
- **Editable:** name, title, organization, job title, phone, city, state, zip,
  country, specialty, role, additionalEmail — i.e. the attendee-detail fields
  the group registration form collects.
- **Deliberately NOT editable, and why:**
  - **email** — that is member *substitution*, not a correction, and the plan
    (§8) assigns substitution to the organiser. It also runs straight into the
    email-immutability rule: `Attendee.email` may only change via the dedicated
    PATCH routes, which cascade to `User`/`Contact` and clone a shared Attendee
    row. Reproducing that here would be a fourth copy of that logic.
  - **ticket type** — that is re-pricing, which reopens the invoice question
    Phase 3b just settled. A type change after a settled invoice needs a credit
    note plus a supplementary, which is its own decision.
- Attendee rows for group members are created 1:1 in
  `claimSeatsAndCreateMembers`, so the sibling-count/clone problem the
  registration email PATCH solves does not arise here — but a defensive
  sibling check is cheap and worth keeping if this is built.
- No invoice consequence at all, which is what makes it small: none of the
  editable fields feed a line item (the line is name + type, and the NAME is
  rendered from the attendee at PDF time — so an edit correctly updates how an
  already-issued invoice renders, without changing a single amount).

### Group Registration Phase 1 review — deferred findings (Aug 6, 2026)

The pre-push adversarial review returned 1 BLOCKER / 4 HIGH / 9 MED / 10 LOW.
**Shipped in-band with Phase 1:** B1 (invoice export 500 on group invoices),
H1–H4 (coordinator double-pay gate `COVERED_BY_GROUP` on checkout + portal;
dunning exclusion via `excludesGroupMembers` incl. single-send `MEMBER_OF_GROUP`;
double-submit advisory lock `group-register:{eventId}:{coordinatorEmail}`;
member-cancel drift → admin notify at all 4 cancel/delete choke points + the
invoice PDF drift note), M1 (group send routing on the send route + MCP), M2
(event invoices tab payer bill-to + search), M3 (MIXED_CURRENCY reject), M5
(tx timeout 30s), M6 (`GroupMemberInvoiceError` on individual invoices for
members), M8 (150 members/hr/IP email-amplification budget), M9
(case-insensitive dup check), L1/L2/L3(DB XOR CHECK)/L5/L6/L7/L8/L9.
**Deferred:**

- **~~M4 — should public group registrations consume pricing-TIER
  inventory?~~ ✅ SHIPPED Aug 6, 2026 — owner ruled YES (option a).** A group
  member priced at the live tier now CLAIMS that tier's seat, exactly like an
  individual public registration: `seatCounter` routes
  `createdSource ∈ {PUBLIC_REGISTER, GROUP_REGISTER} && pricingTierId` to the
  tier counter (a named `TIER_CONSUMING_SOURCES` set — "public self-service
  doors"), so every release/reactivate/type-change/delete/reconcile path
  follows automatically (they all route through the same helper). The group
  service aggregates its all-or-nothing claim **per counter** via
  `seatCounter` rather than re-deriving it, and a tier sell-out names the tier
  in the SOLD_OUT message ("Physician — Early Bird sold out"), not just the
  type. Rationale: the group door is unauthenticated public self-service, so
  price must carry allocation — otherwise one 40-person group drains the
  discount budget invisibly and Early Bird never advances to Standard for
  individual registrants. The **admin courtesy-seat exemption is unchanged**
  (staff exercise judgment per person; a manually-recorded latecomer at the
  Early-Bird rate still doesn't burn a real Early-Bird seat).
- **~~M7 — group-register credential door bypasses login-throttle + Sign-in
  Activity.~~ ✅ SHIPPED Aug 6, 2026 — BOTH doors.** New shared
  [public-credential-door.ts](../src/lib/public-credential-door.ts)
  `verifyPublicCredentials()` is the ONE guard every public password check goes
  through (rather than the sequence being copy-pasted into each route): it
  throttle-checks BEFORE bcrypt — the compare lives *inside* the helper so that
  ordering is structural, not a rule each caller must remember — charges only
  failures, clears the email bucket on success, and writes the `LoginEvent`
  (`SUCCESS` / `FAILED_PASSWORD` / `FAILED_UNKNOWN_EMAIL` / `BLOCKED_RATE_LIMIT`,
  surface `EVENT_PAGE`). Both callers keep their existing `checkRateLimit`
  bucket — that bounds TOTAL requests, this bounds failed credential attempts;
  dropping either would quietly loosen a live control. **`recordSuccess` differs
  per door on purpose:** group-register never calls NextAuth `signIn()`, so its
  pass IS the auth event and is recorded; abstract-start hands off to `signIn()`
  immediately, whose `authorize()` writes the SUCCESS row — recording one there
  too would double every successful sign-in in Sign-in Activity. Failures are
  recorded on both, since a 401 stops the client before `signIn()` and nothing
  else would ever see them. On success the guard returns the caller's own
  (generic) row, so "a pass means there is an account" is a compiler-enforced
  fact instead of an `!` at each call site. +12 tests.
  - **Follow-up A — `authorize()` still implements the same sequence inline.**
    Deliberately not refactored in the same change as a security fix: it is the
    live login path for every staff account and its variant is interleaved with
    org attribution, a distinct `RateLimitedSignin` throw and per-branch log
    lines. The helper's shape is a superset so it can adopt it.
  - **Follow-up B (trap for whoever sweeps `LoginEvent` for tenancy).** Both new
    call sites write the `LoginEvent` INSIDE `runWithTenant(event.organizationId)`
    while the row's own `organizationId` is null (org-independent registrants /
    submitters). Harmless today — `LoginEvent` has no RLS policy — but a strict
    `USING` rejects `create()`'s INSERT..RETURNING for an org-null row on a
    tenant lane (the Domain-#18/#19 lesson). That sweep must use `createMany`
    for org-null rows, as `HelpChatQuery` does.
- **~~L4 — tenancy-harness assertions for RegistrationGroup.~~ ✅ SHIPPED
  Aug 6, 2026.** [registrationgroup-rls.test.ts](../tests/tenancy/registrationgroup-rls.test.ts)
  (9 assertions) + seed fixtures. `RegistrationGroup` has no per-org unique
  field, so lane-scoping is proven the Invoice/EmailLog way — BOTH orgs hold a
  group on the SAME coordinator email, so an unscoped `where:{coordinatorEmail}`
  (the shape a future "find my group" lookup takes) must return only the
  caller's. Plus fail-closed-with-no-store, WITH CHECK on create + org-re-home,
  cross-tenant read/DELETE misses, defence-#1-in-isolation via the owner
  connection, and one pin that a group's `invoices` relation still resolves on
  its own lane (a fail-closed join there would hide a company's consolidated
  invoice from them). Harness 304 → **313** across 26 files.
  - *Harness gotcha found while doing this:* the throwaway tenancy DB had gone
    stale (predating the Aug-4 `SessionProposal` unique), so `global-setup`'s
    `db push` failed. That is intended — `--accept-data-loss` is deliberately
    NOT hard-coded there. The reset command is now documented at the point of
    failure in global-setup.ts.
- **L10 — account-existence oracle in the 401 message** ("an account with this
  email already exists") — consistent with the existing check-email /
  abstract-start posture; revisit only if that posture changes globally.
- **Group deletion is unbuilt and must stay guarded:** the DB shape
  Cascade-deletes the consolidated invoice with the group while SetNull-ing
  members (they survive, still UNPAID). No UI/route deletes groups in Phase 1;
  before Phase 3 adds any, decide the delete semantics (likely: refuse while a
  non-cancelled invoice exists).

### Warning-triage follow-ups (Aug 6, 2026 — the requireOrgId GET regression round)

Context: the 48h warning triage found the July 24 `requireOrgId` sweep (`d4f31d42`)
had 403'd org-null roles (SUBMITTER/REVIEWER) on the event-detail GET + the
abstract-themes GET for 13 days. **The Option A fix shipped Aug 6** (guard removed
from the two READS only; `buildEventAccessWhere` + finance redaction are the
authorization; PUT/DELETE keep the guard; regression tests pin org-null access).
Deferred from that round:

- ~~**Option B — slim event payload for org-null readers.**~~ **✅ SHIPPED Aug 7,
  2026** (`05bdb8b9` + `5c9ba475`), as its own reviewed round, after the field
  census this entry asked for. It found MORE than the settings blob: the events
  LIST also shipped registration/speaker headcounts plus the whole Event row
  (`bankDetails`, tax config, sender) to submitters, and **`GET .../speakers`
  returned the ENTIRE faculty roster** — every speaker's email, phone, bio and
  abstract titles — to anyone with a self-service submitter account, when those
  pages only ever needed the caller's own speaker row. All three fetch a
  whitelist now (never filter-after-fetch), consolidated in
  `src/lib/event-visibility.ts` with the detail select DERIVED from the list
  select; `settings` is rebuilt from a 2-key whitelist so a key added later is
  invisible by default. Both gates mutation-verified.
- **Staff-only hooks fire for submitters** (~47 warns/48h of pure noise): the
  shared abstracts page mounts bulk-email-dialog data hooks (`useTickets`,
  `useEventTags`, `useEmailTemplates`) unconditionally; submitters get 403s on
  routes they never use. Fix: `enabled: isStaff` on the hooks (React Query),
  or mount the dialog lazily for staff only.
- **Stale n8n poll** (16 warns/48h): an API-key caller requests sessions+tracks for
  a DELETED event (`cmscu1epb0001p501vgh21jbb`) — almost certainly the n8n→Webflow
  people sync pointing at a dead event id. Fix lives in n8n (update/disable the
  workflow), not EA-SYS.
- **`ses:env-credentials-in-use`** advisory (7 warns/48h): `.env` on the box carries
  `AWS_ACCESS_KEY_ID`, shadowing the EC2 instance role for SES. Sends work today;
  the runbook (docs/runbook-ses.md) recommends removing the env key so the role
  takes over. Operator action.
- **Process lesson (adopted in the fix):** guard sweeps need "org-null role can
  read its surfaces" pins — the regression passed the full gate because nothing
  asserted submitter access to the event GET. The Aug 6 tests add that class for
  the two fixed routes; extend it when touching other submitter-reachable GETs.

### Restricted-role reads — remaining judgement calls (Aug 7, 2026)

Left deliberately unchanged during the org-null read sweep. Neither is a defect;
both are product decisions the owner should make rather than a developer.

- **Review is single-blind.** A reviewer sees the author's name and affiliation
  on an abstract (it rides in the abstracts list payload). Double-blind would
  mean withholding the speaker from the reviewer-facing shape, which changes the
  review workflow (a chair often needs to spot conflicts by name), so it is a
  decision, not a tightening. The reverse direction is already anonymised: the
  author's decision email and the submissions view do not attribute notes to a
  named reviewer.
- **An author cannot edit on Revision requested** (review of ca53e96fe, Dec 1,
  2026; older than that change). The author's save is refused unless the
  abstract is a DRAFT (`SUBMITTED_LOCKED`) and the page is read-only, yet the
  status email says "Please update your submission using the link below" and
  the list's button says Edit. Owner decision: let the author edit and resubmit
  while a revision is requested, or reword the email and the button to "reply
  to the organising team".
- **A submitter sees the mean score on their own abstract.** DONE Dec 1, 2026
  (owner): an author is shown the status and nothing of the reviewing, and the
  reviewers' notes only while a revision is requested. The rule is
  `src/lib/abstract-author-view.ts`.

Also still open from the Aug 6 warning triage and now more visible: the shared
abstracts page mounts staff-only data hooks (`useTickets`, `useEventTags`,
`useEmailTemplates`) unconditionally, so a submitter generates 403s on routes
they never use. Cosmetic in effect (React Query swallows them) but it is log
noise on every page view — fix with `enabled: isStaff`.

### Manual/CSV registration default status — CONFIRMED vs PENDING (Aug 6, 2026, organizer ask — DECISION PENDING)

Organizer asked that manually added / CSV-imported registrations should NOT
auto-confirm. Both sides argued (Aug 5–6 discussion); no change shipped —
recorded here for the owner decision.

| # | Organizer's case (for PENDING-by-default) | Counter-case (for keeping CONFIRMED) |
|---|---|---|
| 1 | **Adder ≠ approver** — imports/adds are often done by temp desk staff or whoever got handed the file; data entry and approval are different jobs (maker–checker). | A **manual single add** is usually the desk or an organizer deliberately registering one person — the adder IS the reviewer; add-then-confirm is pure friction (2 clicks × 500 at a live door). |
| 2 | **CONFIRMED leaks outward instantly** — confirmation email + quote fire, portal says "Confirmed", barcode minted, door admits. A sponsor file of 200 names against 150 seats has already promised 200 people. | "Confirmed" ≠ "paid" and ≠ "details complete" — money is chased via UNASSIGNED/UNPAID (desk blocks unpaid without an override) and incomplete CSV rows go through the Send Registration Forms completion flow. |
| 3 | **House history** — the July-27 incident put 502 delegates on a type named "Faculty" via import. PENDING imports would contain a bad file to a review queue instead of 502 live badges. | Approval semantics already exist opt-in: `TicketType.requiresApproval` → PENDING on every entry path. |
| 4 | **Consent** — a CSV-imported person never asked to register; honest lifecycle is provisional → completes the registration form → confirmed. | CSV already accepts an explicit `registrationStatus` column — a file can import as PENDING today; bulk status change exists to flip later. |
| 5 | **The existing levers answer the wrong question** — `requiresApproval` is per ticket TYPE (category), not per ENTRY PATH; the CSV column requires the file author to know it exists. Defaults are what actually happens. | Never silently flip a global default on the LIVE system — existing events' workflows (desk flow, kiosk, completion emails, webinar sequences) assume today's behavior. |

**Middle-ground proposal (recommended if the organizer insists):**

| Entry path | Proposal |
|---|---|
| CSV / import-contacts / EventsAir imports | An **"Import as Pending"** choice in the import dialog (visible per-import decision, no file editing) — optionally an event-level setting defaulting imports to PENDING. This is where the risk genuinely lives. |
| Manual single add (dashboard/desk) | Keep auto-CONFIRMED (desk reality); optionally a status picker on the full-page Add form for the rare deliberate pending add. |
| Public self-register | Unchanged — `requiresApproval` already covers the unvetted-person case. |

Cost to state if the global default flips anyway: two-step desk registration,
a confirm pass after every import, and a decision about when the
confirmation-email/quote fires for staff-added paid registrants.

### Webinar retime / anchor round — deferred LOWs (Aug 4, 2026)

Adversarial review (two lenses) of the webinar retime cascade + email-sequence
reschedule + second-webinar guard/auto-heal + mobile-banner round: 0 BLOCKER /
2 HIGH / 8 MED / 10 LOW. **Both HIGHs, all 8 MEDs and 4 quick LOWs shipped
same day in-band** (shared `webinarSecondRoomViolation` guard for REST + MCP;
per-event `pg_advisory_xact_lock` around the clear+create reschedule; clear
scoped to sequence-minted phase rows only with CANCELLED respected +
partial-FAILED resume state preserved; anchor window pre-validated before the
event save (`ANCHOR_OUTSIDE_NEW_DATES`) + cascade/`sequenceSync` failure
toasts on Settings + Agenda; cascade tenant-wrapped; re-attach P2002
discrimination + provisioning sentinel; org-staff exempt from the anchor
redirect; cancelled-event + log-spam gates; banner gates widened on 9 pages).
Remaining LOWs, none email-affecting:

- **WEBINAR_SERIES retime doesn't move occurrences** — the Zoom PATCH carries
  no `recurrence`/`occurrence_id`; a warn logs on every series sync. Fix when
  a recurring series is actually used (none live today).
- Public session redirect drops query params (utm only; the page reads none)
  and burns one zoom-join rate unit per stale-link visit (double fetch before
  the replace).
- Provisioner re-attach enqueues the sequence NON-force, so legacy stale
  PENDING rows survive a re-attach (every retime path now reschedules, so
  only pre-Aug-4 rows are exposed).
- Natural-height banners: a very tall desktop banner (~square) now renders
  full height on desktop login/agreement pages (register has used this
  pattern since June without complaint); at 576–767px the session hero uses
  the desktop source with the mobile (natural-height, no-gradient) layout.
- `rescheduleSequenceIfAnchor` adds one `event.findUnique` per times-changed
  session update (validate() loaded the event moments earlier — thread it
  through if it ever shows up in traces).
- API-only edge: an event PUT that changes `startDate` AND repoints
  `settings.webinar.sessionId` in the same request cascades the OLD anchor
  (the dashboard never sends both).

### Per-tenant API keys (item 7) — deferred finding M1 (Aug 4, 2026)

Adversarial review of the per-tenant Stripe/AI keys feature (commits
`14173797..96d9436e`; two lenses — money-path correctness + security):
0 BLOCKER / 2 HIGH / 3 MED / 7 LOW. **Everything except M1 shipped same day**
(follow-up commit after the feature push): HIGH-1 cross-org forged-payment —
the shared dispatcher now takes `expectedOrgId` from the per-org webhook route
and refuses any event whose RESOLVED registration/payment belongs to another
org (200-ack + error log, so a forged event earns no Stripe retry storm;
metadata claiming a foreign org is also rejected up front); HIGH-2 —
`getStripe(orgId)` retries a failed org-settings read once then THROWS instead
of guessing the env fallback (a keyed tenant must never silently charge
through the platform's account); M2 — `event.livemode` cross-checked against
the org's stored `keyMode` (test-mode events can't flip real registrations
PAID); M3 — per-IP rate limit on the unauthenticated per-org webhook ahead of
its DB read; LOWs — one generic 400 body for every webhook refusal (no
config-state oracle), test-connection returns static error text (SDK messages
can embed masked key fragments) and hides the platform's account identity on
the env fallback, AuditLog rows on Stripe credential save/delete, corrected
cache comment, NEXTAUTH_SECRET-rotation note in stripe.ts, the deliberate
AI-vs-Stripe decrypt-failure asymmetry documented in ai/credentials.ts.

**M1 — DEFERRED (platform precondition, owner-scoped out of the same-day
batch): refund clients resolve by ORG, not by the PAYMENT that took the
money.** An org can legitimately take payments on the env fallback and later
save its own key; every refund path then asks the NEW account about
PaymentIntents that live in the OLD one — app-level refunds for that cohort
fail forever (`STRIPE_FAILED`; Stripe-dashboard only) and a stale
`RefundAttempt` for such a payment makes the reconciliation sweep churn it as
`unverifiable` every tick. Fix shape: stamp the charging account on the
`Payment` row at create (`keySource: "org"|"env"` or the Stripe account id)
and resolve refund/verification clients from the payment; minimally, warn on
the credentials PUT when the org already has env-account Payment rows.
Latent on master (MMG never switches accounts mid-stream); must land before
any org that took env-fallback payments configures its own Stripe key.

### WEBINARS MEMBER-parity read sweep (Aug 10, 2026)

The role's DESK surface went org-wide (MEMBER parity) on Aug 10; the READ side was
deliberately staged and is still outstanding. Today ~59 event GETs resolve on the
**manage** surface, so a WEBINARS user sees every event in the list, can work any
registration desk, but gets a **404 on a conference's agenda, speakers, tickets and
analytics**. That is the staged state, not a defect.

The sweep: triage each of the ~59 GETs under `src/app/api/events/[eventId]/` and pass
`{ surface: "desk" }` where MEMBER-equivalent read is intended. Fails closed on anything
missed (a 404 is a feature gap, never a leak), so it can land incrementally.

**First one landed (Sep 8, 2026):** the registrations `tags` GET (the list's tag
filter) now resolves on the desk surface and admits `REGISTRATION_DESK_ALLOW`
(it was `WEBINAR_STAFF_ALLOW`, so MEMBER and ONSITE got a 403 on the filter of a
list they could read). Found from eight `tags:event-not-found` warnings in one
minute while an organiser was temporarily on the WEBINARS role. Pinned with the
real builder in `__tests__/api/event-tags-desk-surface.test.ts`. ~58 to go.

**Must STAY refused**, or the sweep quietly reverses decisions already made:
- the **org-wide invoice ledger** (`/api/invoices` + export) — the Aug-4 H-1 ruling,
  *finance-capable ≠ org-ledger access*. Full MEMBER parity would hand it back.
- the webinar console routes, email templates, scheduled emails (full-control surfaces).
- anything paired with `WEBINAR_STAFF_ALLOW` — those MUST keep the manage surface.

**Precondition met:** the `orgCtx`-branch bypass below is fixed, so `buildEventAccessWhere`
is actually reached on these routes. Sweeping before that would have written down rules
the code did not apply.

### WEBINARS / ONSITE — role scoping skipped for signed-in callers (FIXED Aug 10, 2026, `db250e45`)

Recorded because the shape is worth recognising, not because anything is outstanding.
`sessions` + `speakers` GET used `orgCtx ? { id, organizationId } : buildEventAccessWhere(...)`,
which reads as "an API key, else a person" but matches a signed-in person too, so role
scoping never ran: an ONSITE temp assigned to one conference could read any other event's
agenda and full faculty roster (emails, phones). Fixed with `accessUserFrom` — one
predicate, no branch. **Remaining watch item:** the same trap is available anywhere a route
mixes API-key and session auth. Only these two had it at the time of the sweep; a CI
grep-gate for the pattern is a candidate (see the existing gate suggestion below).

Adversarial review of the WEBINARS role (webinar team): 0 BLOCKER / 2 HIGH / 3 MED / 5 LOW.
H-1 (org invoice ledger refused + proxy block), H-2 (schedule-mutation primary writes
builder-bound), M-1 (email-logs desk-confined + CONTACT/USER/OTHER refused), M-2
(eventType flip refused on event PUT), M-3 (desk-limited UI on assigned conferences),
L-4 (registration DELETE reverted to ADMIN/ORGANIZER — owner-acked: no refund powers ⇒
no row deletion) all shipped same day, plus a route-level regression matrix
([webinars-role-regression-matrix.test.ts](../__tests__/api/webinars-role-regression-matrix.test.ts)).
Deferred:

- **L-1 — `resolveAnchorZoomMeeting` is org-scoped, not builder-scoped**
  (webinar/panelists + resend). Benign: conferences have no `settings.webinar.sessionId`
  anchor → natural 404, and M-2 now prevents the type-flip that could mint one.
  Belt-and-braces option: clear `settings.webinar` on any admin-performed type flip.
- **L-2 — contact-PII side door via the two import-contacts routes**: WEBINARS (builder-
  confined to webinars ✓) can copy a Contact's full shape into a registration/speaker by
  guessing a contact cuid (list 403s, so no enumeration). Accept or refuse the role on
  those two routes.
- **L-5 — `GET /api/organization/users` readable by every org-bound role** (pre-existing;
  ONSITE/MEMBER/CRM_USER too): staff names/emails/roles by direct API call. Tighten to
  ADMIN+ if the owner wants (the Settings UI is already proxy-blocked for all of them).
- **CI grep-gate** (reviewer suggestion, check-tenant-als.sh style): "every handler
  containing `WEBINAR_STAFF_ALLOW` must contain `buildEventAccessWhere`" — would have
  caught the email-logs pair and makes the pairing invariant self-enforcing.
- Dead sidebar entries on webinar events (Certificates / Reimbursements / AI Agent /
  Dinner) whose APIs 403 the role — cosmetic; hide via role-aware filtering if it
  generates confusion.

### Self-service check-in kiosk review — deferred LOWs (Aug 3, 2026)

Adversarial review of the kiosk feature: 0 BLOCKER / 3 HIGH / 4 MED / 7 LOW. H1 (PIN-gated
staff exit), H2 (honest badge-print failure after a committed check-in), H3 (401/5xx no
longer masquerade as "code not recognised" — persistent staff-needed screen), M1 (input
residue on debounce), M2 (busy-scan feedback beep), M3 (3 reprints/registration/hour
kiosk-local cap), M4 (route test pinning the ALREADY_CHECKED_IN body shape), L1
(defensive already-checked-in wording), L2 (shared `src/lib/scan-feedback.ts` beep) all
shipped same day. Deferred:

- **L3 — no focus trap under the kiosk overlay**: the dashboard layout DOM beneath the
  `z-50` overlay is Tab-reachable with an attached keyboard (or a crafted barcode emitting
  Tab/Enter). Largely mitigated by the H1 exit PIN + 1s refocus interval; a `inert`
  attribute on the layout while the kiosk mounts would close it fully.
- **L4 — kiosk print failures are client-console only**: a "badges not printing" incident
  isn't visible in `/logs`. Candidate: a fire-and-forget beacon endpoint, or fold a
  `printFailed` flag into a follow-up request.
- **L5 — the kiosk page loads the full staff event payload** (via `useEvent`) to render
  just the event name; ONSITE is finance-capable so tax/bank fields sit in JS memory on an
  attendee-facing machine. A minimal name-only lookup would be cleaner.
- **L6 — no rate limit on the check-in PUT / badges POST** (pre-existing, deliberate:
  venue-NAT desk traffic). Revisit only with a product call.
- **L7 — the `--kiosk-printing` dialog heuristic** (print() blocking >1.5s) misses a
  dialog dismissed faster; acceptable, documented in the user guide.
- **M3 residual**: the reprint cap is kiosk-LOCAL (in-memory; resets on reload). A durable
  server-side cap would read `badgePrintCount` / audit rows — do this if badge farming is
  ever actually observed.

### Comms-log sweep (Domain #18) — deferred decisions (Aug 3, 2026)

> **✅ RULED ON — Aug 4, 2026.** The owner decided both items (offboarding =
> archive-to-S3 then remove; NULL-org purge = archive + delete) plus the
> `?? ""` class (stamp default/operator org id + tenant identifier). Full
> record + build-time items: [docs/PLATFORM_DECISIONS.md](PLATFORM_DECISIONS.md)
> §1/§2/§4. The text below is the original problem statement, kept for context.

The adversarial review of the EmailLog/ScheduledEmail sweep (`37337b6e`) closed every
code-level finding same day (record: MULTI_TENANCY.md §13 #18). Two items are OWNER
DECISIONS, platform-only, deliberately not implemented as code:

1. **Tenant offboarding vs `EmailLog.organization` `onDelete: SetNull`.** Deleting an
   org converts its entire email log — recipient addresses, subjects, and stored
   `htmlBody` — into NULL-org rows that are unreadable/undeletable from every tenant
   lane (the asymmetric policy) and reachable only by the platform owner role. Options:
   flip the FK to `Cascade` (schema migration; matches ScheduledEmail), or add an
   explicit offboarding purge step to the platform's tenant-deletion runbook. Decide
   before the platform onboards its first real tenant; irrelevant on single-org master.
2. **A NULL-org retention/purge job.** The email-log-prune worker only nulls `htmlBody`
   and keeps rows forever; NULL-org rows (auth emails + any lost-attribution residue,
   plus unauthenticated forgot-password writes at up to the rate-limit ceiling) have no
   reaper and no reader. Fold a NULL-org row deletion window into the privileged
   maintenance lane work (the same lane the prune job already requires).

3. **The `runWithTenant(session.user.organizationId ?? "")` class — 16 instances**
   (Invoice + Reg-core sweeps: invoices detail/pdf/send/export, clone, cancel,
   check-in ×2, activity, payments, …). For an org-null SUPER_ADMIN the lane is `""`
   → under platform RLS every swept read fail-closes to 404/empty on those routes.
   Fail-CLOSED direction (no leak), master-inert, and consistent — so it is deferred
   as its OWN pass (convert each to the resource-org shape: load the un-swept Event
   first, wrap with `event.organizationId`) rather than point-fixed one file at a
   time. Do it before the platform gives SUPER_ADMIN an org-null console.

Also parked (LOW, no action): the migration-DDL-ordering pattern (put `CREATE INDEX`
after backfill UPDATEs so the ACCESS EXCLUSIVE lock isn't held across them — the #18
migration is already applied and was a no-op at prod's table sizes, so it stays as-is;
apply the ordering in FUTURE sweep migrations), and the `reimbursements/send` double
narrow wrap being past the gate's first-op read-placement check (both wraps verified
correct by hand).

### AuditLog sweep (Domain #19) — deferred decisions (Aug 3, 2026)

> **✅ RULED ON — Aug 4, 2026.** The owner decided the org-null audit-write
> item: stamp the default/operator (MMG) org id + a tenant-identifier field
> instead of losing the row (one operator-visibility nuance to confirm in the
> privileged-lane discussion). Full record:
> [docs/PLATFORM_DECISIONS.md](PLATFORM_DECISIONS.md) §3.

Record: MULTI_TENANCY.md §13 #19. Platform-only items, deliberately not implemented:

1. **Org-null audit writes are LOST on the platform (owner decision needed before the
   first real tenant).** ALL 163 AuditLog writers use Prisma `create()`
   (INSERT..RETURNING), and RETURNING must pass the strict USING — so from an
   app-role lane with no ambient org, a NULL-org audit write (the org-null
   registrant/reviewer password-flow audits) is REJECTED at the DB; every writer's
   fire-and-forget catch logs it, so the loss is loud but real. Options: a privileged
   write lane for the auth routes, a createMany-based null-safe path in the
   withAuditOrgStamp extension (risky: create()'s return value would need
   synthesizing), or acceptance. Master (no RLS) unaffected — org-bound users' auth
   audits are already explicitly stamped and unaffected either way.
2. **AuditLog has no retention/offboarding story** (pre-existing, now sharper): no
   prune job, no delete surface, and the new org scalar has NO FK — deleting an org
   leaves its audit rows stamped with a dangling org id (correct for audit-trail
   durability; the platform's tenant-offboarding runbook must decide whether to purge
   them, same decision family as the EmailLog SetNull item above).

Resolved by this sweep (previously tracked here): ~~"AuditLog has no flat
`organizationId` column (org id lives in `changes` JSON, which can't back an RLS
policy)"~~ ✅ — flat column + `[organizationId, createdAt]` index + 9-source backfill
shipped in migration `20260803180000`; the global `/api/activity` feed now reads the
flat column and surfaces the previously-invisible Contact/CRM/org-admin audits.

### Certificates tenancy-sweep review — LOWs (Aug 3, 2026) — ✅ ALL SHIPPED same day

Adversarial review of the Domain #13 Certificates sweep (`46af5714`): 0 BLOCKER / 2 HIGH /
4 MED / 7 LOW — no cross-tenant leak anywhere; every finding was fail-closed-direction and
inert on master (RLS off). HIGHs + MEDs fixed same day, and the owner then opted to close
the LOWs immediately too (rather than wait for a platform-bringup issue — L2/L5/L6's whole
failure mode is *silence*, which "wait for an issue" can't detect). Record of what shipped:

- ~~**L1 — email-preview swept reads unwrapped**~~ ✅ the whole handler body now wraps in the
  **resource org** (`event.organizationId` — the route serves org-null SUPER_ADMIN, so
  session-org would've been wrong), covering the cert-cover branch, the target
  speaker/registration overrides, AND `buildRealPreviewOverrides` + the sample
  ticket/serial nested selects (moved inside the wrap — they previously fail-closed to
  silent canned-sample degradation).
- ~~**L2 — NULL-org run stalls silently**~~ ✅ `processRun`'s `!run` early-return now warns
  `cert-issue:run-invisible-to-tenant-read` with the org-mismatch hint.
- ~~**L3 — template DELETEs check-then-act**~~ ✅ both the route + MCP
  `delete_certificate_template` compound-where `{ id, organizationId }` (defence #1), and
  the harness gained the defence-#1-in-isolation assertion (owner client bypasses the
  policy → the where-shape alone P2025s a cross-tenant delete). Harness 256 → 257.
- ~~**L4 — `auto-issue.ts` listed twice in the gate**~~ ✅ deduped to the Certificates block
  with a cross-reference note at the July-29 slot.
- ~~**L5 — `CertificateBulkSendInput.organizationId` optional**~~ ✅ now required
  `string | null` — omitting it no longer compiles.
- ~~**L6 — no unit test pins the cert-row org stamp**~~ ✅ pinned in
  `certificates-bundle.test.ts` (findOrIssueCertificate — the choke point for
  bundle/bulk-issue/worker) + `certificates-deliver.test.ts` (issueSingleCertificate's own
  create).
- ~~**L7 — doc/comment drift**~~ ✅ closed in the HIGH/MED round (§13 handler count + gate
  roster).

### Custom session roles — organizer-managed role list (July 30, 2026, owner decision: PARKED, design recorded)

Owner asked whether the static `SessionRole` enum (SPEAKER / MODERATOR / CHAIRPERSON / PANELIST)
could become organizer-managed so agenda setup can add roles like "Workshop Faculty".
Decision: **park it** until an organizer actually needs a role the four can't cover.

**Why the roles are static today (the constraint any build must respect):** the enum values
carry BEHAVIOR, not just labels — MODERATOR + CHAIRPERSON gate the `{{moderatorDetails}}`
run-sheet email block and the Brief Moderators/Chairpersons Communications tiles + the
`sessionRole` bulk-email filter; PANELIST feeds the webinar panelist import; SPEAKER drives
`{{presentationDetails}}`. The enum is also the repo's exhaustiveness safety net — label/colour
maps in [src/lib/session-enums.ts](../src/lib/session-enums.ts) are exhaustively keyed Records,
so a new value fails the BUILD until every surface handles it.

**Chosen design when un-parked — "custom role = label + base behavior" (Option 1 of 3):**
- Role definitions live in `Event.settings.sessionRoles` JSON (`{ label, base }[]`, base ∈
  SPEAKER | SESSION_LEAD (moderator/chair-like) | PANELIST) — no new table.
- One additive nullable column: `SessionSpeaker.customRoleLabel String?`. The `role` enum
  keeps storing the BASE, so every behavior gate (emails, tiles, panelist sync, filters,
  MCP whitelists) is untouched by construction; a custom "Workshop Faculty" based on
  Session-lead gets the run-sheet automatically.
- Display sweep: everywhere a role renders (session editor, dashboard agenda tooltip, public
  agenda + session page badges, `{{role}}` token, speaker page) shows
  `customRoleLabel ?? SESSION_ROLE_LABELS[role]` — one helper, ~8 surfaces.
- "Manage roles" UI on the agenda page; role picker in the session form merges the 4
  built-ins + the event's custom list. MCP `add_speaker_to_session` gains an optional
  `customRoleLabel` (pkg bump + client reconnect).
- The load-bearing UX decision: a custom role MUST declare its base behavior at creation
  (the system cannot guess whether "Workshop Faculty" should receive a moderator run-sheet).

**Rejected:** full custom-role table replacing the enum (deletes the build-time
exhaustiveness guard, forces arbitrary-string handling into every MCP schema/filter/email
gate, risky migration on live prod). **Cheap interim** if one specific role is needed
before the build: an additive enum value + label/colour mappings is a couple of hours —
ask the owner for the exact names.

**Multi-tenancy (owner asked July 30, 2026):** the design is tenant-safe by construction —
role definitions live in `Event.settings` and an Event belongs to exactly one org, so one
tenant's "Workshop Faculty" can never appear in another tenant's picker; no extra RLS work
(the `customRoleLabel` scalar rides the program domain's normal tenancy sweep, and the enum
itself is CODE shared by all tenants — base behaviors, not tenant data). The one rule:
**never a global role table** — that would make role vocabulary cross-tenant state. The
multi-org convenience layer, when wanted, is an ORG-level default list in
`Organization.settings.sessionRoles` merged under per-event overrides (so a tenant defines
"Workshop Faculty" once for all their events), plus event-clone already carrying the
event-level list. Works identically on master and the platform silo — flags-not-forks.

### Registration-create unification — shared importer row-create helper (July 29, 2026, owner-approved, DEFERRED until the Registration-core tenancy sweep lands)

All admin-driven creation paths now allow a blank/typeless registration type
(manual add full-page + quick dialog, MCP `create_registration`, CSV import,
import-from-contacts) with the same rules: typeless ⇒ `ticketTypeId` null +
COMPLIMENTARY + no seat claim; the hidden Faculty type refused server-side
everywhere (registration-service guard + `resolveImportFallbackTicketType`).
**Public routes deliberately keep `ticketTypeId` mandatory** (owner rule):
public register requires it; complete-registration's optional field is only
the July-27 self-select mechanism for typeless rows.

**Remaining (approved, not built): extract ONE shared importer row-create
helper** for the CSV + import-contacts routes (attendee create + serial +
registration create + seat claims via `registration-seat-db`) — the July-2
dedup queue item #1. **Owner decision July 29: when extracted, import-contacts
adopts the CSV row defaults** (typed rows get CONFIRMED status — PENDING when
`requiresApproval` — UNASSIGNED/COMPLIMENTARY payment, and a minted entry
barcode; today they land on schema defaults PENDING/UNPAID with **no qrCode**,
so contact-imported people can't be scanned at the door). Deferred ONLY because
the concurrent Registration-core tenancy sweep (Domain #8, C2 PARTIAL as of
July 28) is actively editing these exact files — do this as its own gated pass
once that sweep lands.

### Presence / "who is logged in right now" (July 28, 2026) — shipped, with two open items

`User.lastSeenAt` + the **Active Now** card (Activity → Sign-ins). Full
record in [LOGIN_ACTIVITY.md §4b](LOGIN_ACTIVITY.md) and the session-model
trade-off in [SESSION_ARCHITECTURE.md](SESSION_ARCHITECTURE.md).

- **No session revocation — the significant one.** Nothing can sign anyone out. A
  compromised account cannot be cut off: changing the password does **not**
  invalidate the existing token, and deleting the account leaves its cookie
  working until it expires (up to 24h). Does **not** need database sessions to
  fix — the cheap path is `User.tokenVersion Int @default(0)`, stamped into the
  JWT at sign-in and compared in the re-validation block that already runs, so
  "sign out everywhere" becomes `tokenVersion++` and revocation takes effect
  within ≤5 min. See SESSION_ARCHITECTURE.md §7.
- **Derived "last activity" fallback — considered and declined July 28, 2026.**
  Deriving a fallback from `AuditLog._max(createdAt)` for accounts with no
  presence yet. Sound as a *separate labelled signal* (never as a backfill into
  `lastSeenAt` — that laundders "last edit" into "last seen"), and cheap: one
  groupBy over just the null set, self-eliminating as people get stamped.
  Declined because the blank is transitional (each person fills their own row in
  within 5 min of use, so within a week it's dead code still costing a query) and
  its coverage is worst where a blank misleads most — **audit rows only record
  writes**, so a read-only MEMBER never generates one. Revisit only if blanks
  persist for accounts genuinely in use.
- **`PRESENCE_TRACKING_SINCE` is a hardcoded constant.** Fine while it's recent
  and load-bearing for the "—" copy; delete the constant and the explanatory line
  once every active account has a real stamp.

### Sign-in activity (July 28, 2026) — shipped scope + what was deliberately left out

Full record in [docs/LOGIN_ACTIVITY.md](LOGIN_ACTIVITY.md) §7. Shipped: `LoginEvent`
(every attempt), the one writer across all four login doors, the failed-attempt
throttle the web login never had, lazy IP→location, an ADMIN-only Settings tab, and
a 180-day prune job. Not built, in rough order of how likely someone is to ask:

- **Per-user "your recent sign-ins".** Offered at planning; owner chose admin-only
  for v1. This is the half that catches a compromised password *early* — the person
  themselves spots the session they don't recognise. A block on `/profile` backed by
  the same route filtered to `userId = session.user.id`; the read boundary would need
  its own predicate (every authenticated user may see their **own** history), NOT a
  loosening of `canViewLoginActivity`.
- **Alerting.** Nothing pushes. A burst of failures, a sign-in from a new country,
  or a lockout is only seen if an admin opens the tab. Everything is warn-logged so
  it reaches `/logs`/CloudWatch/Sentry, but there is no notification. Cheapest real
  version: fold a threshold check into the existing prune tick (or its own job) and
  fire `notifyEventAdmins`-style in-app + SES on "N failures against one account in
  M minutes".
- **Unknown-email attempts are recorded but invisible in the UI.** They carry a null
  `organizationId` (no user to attribute them to), so the org-scoped view cannot show
  them — "someone is hammering our login page with made-up addresses" is answerable
  only from the table or the logs. Deliberate (address spray is noise; an attack on a
  real account resolves to a user and IS shown). If it becomes a question people ask,
  the shape is a separate aggregate — "N unknown-address attempts from K addresses in
  the last 24h" — rather than exposing the attempted strings, which are
  attacker-supplied and would be a fresh PII surface.
- **Throttle store is in-memory and per container.** Counters reset on every deploy,
  and a blue-green swap mid-attack hands a clean slate; two containers roughly double
  the effective limit. Same known limitation `checkRateLimit` already carries —
  **migrating both to a shared store (Vercel KV / Upstash) is ONE piece of work, not
  two**, and `login-throttle.ts` was written with the same peek/charge/clear shape so
  it ports alongside.
- **No session list and no remote sign-out.** This records *attempts*, not live
  sessions. Sessions are stateless JWTs (24h rolling; `AuthSession` exists from the
  Prisma adapter but is unused under `strategy: "jwt"`), so there is nothing
  server-side to enumerate or revoke. "Sign out everywhere" needs a token-version
  column on `User` checked in the JWT callback — its own piece of work, and the
  natural companion to the per-user view above.
- **Adjacent auth events not recorded:** logout, password reset, invitation
  acceptance, mobile token refresh, MCP/API-key/OAuth access. Notably **an account
  takeover performed via password reset leaves no trace in this view** — the reset
  routes are untouched. Adding `PASSWORD_RESET` / `INVITE_ACCEPTED` outcomes is
  additive (new enum values + call sites); the enum was left deliberately small.
- **No CSV export.** Export is a separate, narrower boundary in this codebase
  (`denyContactExport` / `denyRegistrationExport`) and would need an audited path via
  `recordExport`. Not asked for; cheap to add if finance/compliance ever wants it.
- **Timing oracle on account existence (pre-existing, not introduced).** bcrypt runs
  only for addresses that resolve to a user, so response time differs. Closing it
  needs a dummy compare on the miss path.
- **Geo is a cross-border transfer of personal data** (ipapi.co, outside the region),
  defaulted ON with a `LOGIN_GEO_ENABLED=false` kill switch. Revisit if the PDPL
  stance tightens — a self-hosted MaxMind GeoLite2 DB is the no-egress alternative
  (~70MB, monthly refresh, needs a licence key).
- **`.env.example` is gitignored** (`.gitignore` line 44's `.env*` pattern), so the
  two new vars could not be documented there — they live in
  [docs/LOGIN_ACTIVITY.md](LOGIN_ACTIVITY.md) §4.1 instead. Worth deciding whether
  `.env.example` should be force-added, since CLAUDE.md §10 asserts it is in the repo
  and it is not.

### Typeless-import + completion self-select review (July 27, 2026) — M1/M3/L2/L3 shipped, M2 + L1 deferred

Review of the "registration type can be null on import; the person states it on the
completion form" feature (import-ticket-type.ts / current-pricing-tier.ts / the
completion-route type-set). M1 (explicit `paymentStatus` — PAID/INCLUSIVE — survives
completion), M3 (conditional row claim → 409 `REGISTRATION_TYPE_ALREADY_SET` on a
concurrent organizer assignment), L2 (self-selected `requiresApproval` type flips
CONFIRMED → PENDING, matching public-register semantics), L3 (hook response types
`uncategorised`) all shipped with the feature. Deferred:

- **M2 — EventsAir re-sync into a since-priced event is a UI dead end.** The
  EventsAir import route 400s `DEFAULT_TICKET_TYPE_REQUIRED` when the event
  charges and no `defaultTicketTypeId` was sent — but
  [eventsair-import-dialog.tsx](../src/components/import/eventsair-import-dialog.tsx)
  never sends one and has no picker, so re-syncing contacts into an event that
  gained priced types/tiers after the initial import fails with an error telling
  the operator to "pick one" where nothing can be picked. (The normal new-event
  flow is unaffected — freshly imported EventsAir events have only zero-priced
  seeded types, so the guard never fires there.) Also an intentional asymmetry
  to record: CSV import allows typeless rows on a paid event (warns + reports an
  `uncategorised` count, relying on the completion-form flow); EventsAir hard-blocks.
  Fix options when picked up: (a) allow-null-with-warning like CSV for
  consistency (EventsAir rows can be sent completion forms too — the
  send-completion-emails route takes any non-cancelled, account-less
  registration), (b) add the fallback-type picker to the EventsAir dialog
  (mirror the CSV dialog's), or (c) keep the block + reword the error to say the
  type must be added via the API/no-op. Trigger: the first re-sync attempt into
  a priced event.
- **L1 — VIRTUAL rows at completion claim an in-person seat + in-person price.**
  The completion type-set ignores `attendanceMode`: a typeless VIRTUAL import
  that completes claims a ticket-type `soldCount` seat (virtual rows never hold
  one elsewhere — `holdsSeat()` is false, so a later cancel won't release it →
  permanent +1 counter leak) and stamps the in-person rate instead of
  `virtualPrice`. Rare path (typeless VIRTUAL CSV row on a priced event → person
  completes); fix = skip the seat claim + price via `virtualPrice ?? price` when
  the row's `attendanceMode` is VIRTUAL. Trigger: hybrid event importing virtual
  attendees without types.

### CRM quote editor review (September 15, 2026): 2 HIGH + M3/M4 + L1/L2 shipped, rest deferred

Independent review of the saved, editable quotes (0 BLOCKER / 2 HIGH / 4 MED / 5 LOW).
Shipped before commit: H1 (quote total readable by MEMBER through the activity feed),
H2 (a currency switch relabelled filled prices), M3 (stale editor form), M4 (409 loop),
L1 (archive/edit file race), L2 (edit orphaning its PDF), plus two owner rulings:
deleting a quote needs the CRM delete permission, and saving empty default terms
means none. Deferred:

- **M1: an API POST with a currency but no lines relabels the draft's prices.**
  `POST .../deals/[dealId]/quote` completes a partial body from the draft, which is
  priced in the deal's currency, so `{ currency: "AED" }` with no `lines` takes USD
  catalogue prices as AED. The dashboard always sends lines; only a direct API
  caller reaches it. Fix: price the merged lines from `cataloguePrice` for the
  requested currency (the draft now carries it), or refuse `currency` without `lines`.
- **M2: unit prices are not limited to cents.** `quoteLineInputSchema.unitPrice`
  accepts 10.005; the amount is computed from the unrounded price (10,005.00 for
  1,000) while the column stores 10.01, so a later edit recomputes 10,010.00. Fix:
  round `unitPrice` to cents in `prepareQuote` before totals, mirrored in the editor.
- **L3: two number styles in the deploy window.** Vercel applies the migration about
  40 s after the push and seeds this year's sequence from `CrmQuoteCounter`; the old
  EC2 container keeps using that counter until the swap, so `Q-0006` and
  `Q-2026-0006` can both exist. Different strings, no constraint violation. Accept,
  or re-seed with GREATEST on the first new mint.
- **L4: a pre-deploy browser tab can get a 400.** The old bundle posts the tax +
  validity body with no lines; the merged draft uses the deal's currency, so a deal
  whose products are in another currency returns 400 until the page is reloaded.

### CRM adversarial review (July 24, 2026) — 0 BLOCKER / 0 HIGH; actionable fixes shipped, edges deferred

A 4-angle adversarial review of the whole CRM module (lifecycle · RBAC/PII/finance ·
concurrency · drift/logging) after it was surfaced in the sidebar + the July-24 email
work. **Verdict: 0 BLOCKER, 0 HIGH.** Security (cross-org IDOR across all 38 routes + 15
services, finance redaction, inbox staff-only, reply-forward audience not
inbound-injectable) and concurrency (conditional-claim on every transition, data-layer
idempotency on both workers) came back clean.

**Shipped** (see CLAUDE.md): M1 reply-forward-excludes-actual-replier (`f16c8020`), M2
persistent send dedup (`675708b6`), + the LOW cluster — `wonAt` re-stamp guard, Freshsales
owner-preserve, import P2002 messages, CRM 401 logging (`a044bc86`).

**Deferred / left as-is (owner-accepted edges):**
- **M2 residual scope** — the persistent dedup closes the realistic double-submit but does
  NOT resume a genuine crash MID-send (that was the heavier full-jobification path, not
  chosen). Sponsor fan-outs are small + fast, so the residual is narrow.
- **M3 — silent 401s are systemic, not CRM-specific.** Fixed at the CRM gate
  (`crm-route:unauthorized` log); the deeper cause is core `getOrgContext` returning null
  silently on every route in the app — a separate, app-wide decision.
- **Quote-number gaps on render failure** — the org-sequential quote counter commits before
  the PDF renders; a render/disk failure burns a number (gap). Accepted (an atomic counter
  can't roll back without reintroducing collision risk).
- **BEC same-domain residual** — `verifySender` treats a From-domain matching the
  counterparty domain as verified when SES emits no `dmarc=fail`; a spoof against a
  counterparty domain that publishes NO DMARC would pass. Acknowledged best-effort (the
  common cross-domain display-name spoof IS caught; tightening to require an explicit
  `dmarc=pass`/`spf=pass` would false-reject legit DMARC-less senders).
- **MCP `move_crm_deal_stage`** uses a fresh read as its `fromStageId` precondition (weaker
  TOCTOU guarantee than the REST route, which passes the stage the client saw) — documented
  + accepted (the MCP caller doesn't know the board's current state).
- **Enrich-forever `externalId` thrash** — an EA-born row matched by name across two
  conflicting-id exports can ping-pong its `externalId` (bounded — a genuine collision hits
  the unique index + surfaces as a row error). Edge.
- **Inbound worker 3-way tick overlap** — a spurious `crm-inbound:object-failed` log when a
  loser moves the object before the winner's own move (no correctness impact; the `s3Key`
  unique + P2002-before-forward keep the store/forward exactly-once).
- **Multi-tenancy (future platform, not now)** — the CRM email plumbing's global env vars,
  incl. the reply-forward cross-tenant leak, are recorded in
  [MULTI_TENANCY_IMPACT.md](MULTI_TENANCY_IMPACT.md) §7.1 as a hard precondition before the
  platform onboards a 2nd tenant. Harmless on single-org master.

### npm audit — security updates deferred by owner decision (July 23, 2026)

**Snapshot: 32 vulnerabilities (13 high, 16 moderate, 3 low), 0 critical** — owner chose "not now" (live
platform, no change window); schedule deliberately. Three buckets, in priority order:

1. ~~**Next.js 16.1.4 → 16.2.11 (the one that matters).**~~ **✅ SHIPPED July 23, 2026** (owner go-ahead
   after local verification) — all ~30 advisories cleared; the Turbopack standalone whole-repo-trace
   regression found during verification was neutralized via the Dockerfile standalone ALLOWLIST copy.
   Full applied record: docs/DEPENDENCY_UPGRADES.html §8a. Original rationale kept below for context.
   ~30 advisories against our exact version, the
   relevant ones for EA-SYS: **middleware/proxy bypass** (several variants — our `src/proxy.ts` RBAC
   redirects are affected, mitigated because the API layer is the authoritative gate, but the middleware
   confinement of ONSITE/CRM_USER/REGISTRANT is bypassable until patched), **SSRF in Server Actions /
   rewrites**, request-smuggling in rewrites, cache-poisoning/confusion of response bodies, and a pile of
   DoS vectors that matter on a self-hosted single box (image optimizer, PPR resume, connection
   exhaustion). It's a **minor** upgrade (16.1→16.2) but Next minors shift behavior — ship as its OWN
   commit/deploy with the full gate + e2e + a Playwright smoke (login, public register, dashboard,
   check-in), so it's independently revertable via the drilled 22s pinned rollback (docs/ROLLBACK.md).
   Also clears the bundled `sharp` + `postcss` advisories.
2. **`npm audit fix` (no `--force`) — ~25 transitive in-range patch bumps.** axios, form-data, undici, ws,
   dompurify, @sentry/*, qs, uuid, opentelemetry, etc. No semver-major, no API changes; one commit,
   full gate, deploy. Lowest risk of the three.
3. **Deliberate upgrades, NOT audit-driven (semver-major, moderate-only):** `@anthropic-ai/sdk`
   0.82 → 0.113 (touches the in-app AI agent + help chat) and `@modelcontextprotocol/sdk` (touches the
   MCP server — clients must reconnect after; bump `package.json` version). Each needs its own
   verification pass against the agent/MCP surfaces when picked up.

Re-run `npm audit` when picking this up — counts drift weekly. Suggested trigger: next quiet week with no
live event in the following 7 days; bucket 2 is the remaining deploy (bucket 1 shipped July 23).

### E2E suite drift — 15 standing local failures (July 23, 2026)

Surfaced by the Next 16.2.11 baseline diff (identical failures on 16.1.4 and 16.2.11 — NOT
upgrade-related; full listing in docs/DEPENDENCY_UPGRADES.html §8a). Three clusters: **(1) 12 ×
certificates API-contract specs** fail together on one root cause — the specs' admin API calls receive
403 where the contract expects 404/200, i.e. the test auth/session setup drifted from the app since
June 3 (prod cert flows fine in daily use); **(2) 2 × UI-drift specs** — `abstract-submitter.spec.ts`
(July 2 submitter-flow redesign) + `bulk-email-payment-filter.spec.ts` (dialog → workflow tiles;
already noted failing in May) point at locators that no longer exist; **(3) 1 × flaky
`rbac-redirects.spec.ts`** REGISTRANT redirect (`net::ERR_ABORTED` navigation race on the dev server).
Fix order when picked up: diagnose the shared 403 first (likely one fixture/session repair un-fails 12
specs), then rewrite the two drifted specs against the current UI, then stabilize or retry-tag the
redirect spec. Until then, local e2e runs must be compared against this known-failure baseline rather
than expected green.

### CI deploy speed — eliminate the duplicated `next build` inside the web Docker image (July 22, 2026)

**Backlogged by owner decision (option B of the deploy-speed pass).** Context: the July 22 measurement of
run 29911070770 showed `build-push` at 6.6 min (web 247s + worker 119s, serial). Option A — building the two
images as **parallel matrix legs** — shipped same day (`e813c64b`; first matrix run green, image-phase wall
clock now bounded by the web leg at ~4–4.8 min; deploy end-to-end ~7.5–8.5 min, was ~10).

**The remaining ~3 min is a straight duplication:** the gating `build` CI job runs `npx next build` on the
runner and discards the output, then the web Docker build re-runs the identical `next build` inside buildx
(the `COPY . .` layer invalidates on every code change, so the layer cache never saves it). The fix: the
`build` job uploads `.next/standalone` + `.next/static` + `public` + the generated Prisma client
(`node_modules/.prisma` + `node_modules/@prisma`) as an artifact; `build-push`'s web leg downloads it and the
Dockerfile becomes assemble-only (no `npm ci`, no `next build` in Docker). Expected: web leg ~60–90s,
**full deploy ≈ 5 min**.

**Why it's parked rather than done:** it restructures the deploy pipeline of a live platform. Care points for
whoever picks it up: (1) runner build env must match the runtime image — both are Node 24 / glibc x64 /
OpenSSL 3 today (`.nvmrc` vs `node:24-slim`), and the Prisma engine binary target (`debian-openssl-3.0.x`)
must be verified to load inside the slim image when generated on ubuntu-latest; (2) keep the on-box
`deploy.sh` fallback build working (it has no artifact — the Dockerfile needs both paths or a build-arg
switch); (3) artifact upload/download is ~100–200 MB each way (~30–60s) — net win only because the in-Docker
build is ~3 min; (4) `Dockerfile.worker` is unaffected (no next build inside it — its time is npm ci + push).
Verify with a full blue-green deploy + `/api/health` GIT_SHA check + a rollback drill re-run (docs/ROLLBACK.md
§1.6 — the pinned-rollback path must keep working against assemble-only images).

### Cross-caller duplication audit — deferred findings (July 21, 2026)

A repo-wide duplication audit (verified finding-by-finding against source before any fix — full report at
[docs/CODE_REVIEW_DUPLICATION_JULY21.html](CODE_REVIEW_DUPLICATION_JULY21.html), browseable at `/admin/docs`)
surfaced 11 cross-caller findings. The three ALREADY-DRIFTED clusters shipped same-day as gated commits:
`814224aa` (seat+promo accounting → shared guarded helpers in `registration-seat-db.ts`; fixed the unguarded
promo decrements that could drive `usedCount` negative + added the H6 promo re-claim on bulk reactivation),
`6b66649a` (`promo-code-service.createPromoCode` — MCP finally audits; REST finally event-binds `ticketTypeIds`),
`858a50cd` (`abstract-service.assignReviewer/unassignReviewer` — the twice-drifted H6/H8 pair is one
implementation). The post-ship adversarial review of the batches (0 BLOCKER / 0 HIGH / 3 MED / 5 LOW) had
M1 (relative-decrement clamp) + M2 (stable reviewer 500 bodies) + L2 (audit-log error-level restore) fixed
in-band. Deferred here:

**Second tranche SHIPPED July 21 (findings 4–7):** `56dcad12` (session roster ops → session-service:
`setSessionSpeakersTx` shared by updateSession + the new `replaceSessionRoster`, plus `addSessionSpeaker` /
`removeSessionSpeaker`; the three MCP roster executors are thin wrappers), `14540e81` (invoice status
transitions → shared `transitionInvoiceStatus` + new `markInvoiceOverdue`; REST invoice status changes are
audited for the first time; MCP delegates and gains the idempotency guard), `9e9f2ed0` (`rateLimited()`
canonical 429 in [src/lib/api-errors.ts](../src/lib/api-errors.ts) — NOT security.ts, it's the API-error
helper home — applied to all 7 call sites in the 4 files missing `Retry-After`). Post-ship review of the
tranche: 0 BLOCKER / 0 HIGH / 2 MED / 7 LOW; **M1 ("mcp-remote audit FK fails") was REFUTED** — migration
`20260418000000_seed_mcp_system_user` seeds the User row, the FK holds; L2/L3/L5 riders fixed in-band.
Still deferred:

- **M2 (owner decision) — no source-state machine on invoice status transitions.** The shared
  `transitionInvoiceStatus` only guards `status === target`, so a **PAID** invoice can be marked
  OVERDUE/CANCELLED (and CANCELLED → OVERDUE) from both REST and MCP, desyncing the invoice from Payment rows —
  same class the M6 target-set fix addressed. Pre-existing on both paths (not a regression); now that one
  transition path exists, a `PAID`/`CANCELLED`-source guard is a ~5-line change but changes behavior an operator
  may rely on — needs an owner call.
- **429 sweep remainder.** The ~100 already-compliant sites keep their inline 429s; migrate to `rateLimited()`
  opportunistically when a route is next touched (new code must use the helper).
- **M3 — bulk-status promo re-claim TOCTOU.** The MCP bulk executor computes its seat/promo maps from a
  pre-transaction `findMany` and the row `updateMany` is unconditional on current status, so two concurrent
  identical bulk reactivations double-claim promo usage (seat half is pre-existing + policy-accepted
  oversell-allowed; promo half is new surface). Condition the update on `status != target` or re-read in-tx when
  the executor is next touched.
- **L4 — promo-usage release not fully unified.** `promo-code-service.releaseExistingRedemption` still hand-rolls
  the guarded single decrement (same operation as `releasePromoUsage(count=1)`, now with different clamp
  behavior). The maxUses-gated increments (capacity-claim vs restore-claim) are semantically distinct and stay
  separate.
- **A4 — detail-sheet edit forms missing state/zipCode.** Both the registration detail sheet's edit mapping
  (`registration-edit-mapping.ts`) and the speaker detail sheet's `editData` omit `state` + `zipCode`, which the
  create forms (via `PersonFormFields`) collect — operators can set them but not fix them from the sheets. (The
  audit's tags/photo/website claims were verified WRONG — those are all editable.)
- **A6 — `speaker-enums.ts` extraction.** The speaker-status colour map is copied in FIVE files (speakers list,
  speaker detail page, speaker detail sheet, reviewers page, agenda page); the agenda copy has drifted (`-700`
  shades, CANCELLED dropped). Mirror the session-enums/abstract-enums pattern with exhaustive Prisma-enum-keyed
  Records.
- **A8 — one shared free/paid computation for registration create.** The add-registration dialog and the
  full-page form have identical attendee payload builders but diverged "is this free?" logic (the page resolves
  the CHOSEN pricing tier's price; the dialog only sees base price + active-tier presence). Extract the payload
  builder + `paymentStatusForSelection` into a shared module.
- **A5 is NOT here** — the CRM company/deal form-fields extraction fixing the edit-dialog free-text-country
  drift was already sitting uncommitted in the working tree when the audit ran; it ships with the CRM module work.

### Agenda break items (SessionType) review — July 21, 2026

Adversarial review of the break-items feature (SESSION vs REGISTRATION/BREAK/LUNCH/NETWORKING on
`EventSession.type`) returned 0 BLOCKER / 1 HIGH / 4 MED / 6 LOW. Shipped same-day: H1 (MCP roster
tools refuse break items), M2 (attached ZoomMeeting blocks conversion), M3 (webinar anchor session
can't be converted), M4 (form clears `abstractId` on conversion + surfaces the server's error in the
toast), L1 (agent dashboard/stats session counts exclude break items), L2 (conversion clears
lingering capacity). Deferred here:

- **M1 — check-then-act race on the break-item invariant.** `session-service` `validate()` reads
  `_count.speakers/topics` pre-transaction and the tx claim re-asserts nothing, so two interleaved
  updates (one converting to a break item with empty lists, one adding a speaker) can both commit,
  leaving a break item with a hidden roster. Narrow window; the next dashboard save self-heals it
  (submits empty lists). Fix when touched: re-check the invariant inside the tx after the claim, or
  condition the claim on `type` when the payload writes speakers.
- **L3 — HTTP-MCP clients can't convert a topic-bearing session.** The registered `update_session`
  Zod has no `topics`/`sessionRoles` params and no remove-topic tool exists (extends the pre-existing
  "MCP `update_session` schema omits `topics`" gap, M8 of the July 16 program/comms review). The
  dashboard is the workaround.
- **L4 — registration-page agenda preview renders break items as ordinary entries**
  (`speakers-agenda-preview.tsx` ignores `type`; cosmetic, no crash — name + time still read fine).
- ~~**Multi-track calendar layout**: on the dashboard multi-column (per-track) grid, a track-less
  break item renders in the "No Track" column rather than as a band spanning all track columns.~~
  **✅ SHIPPED July 23, 2026** — a multi-track event complained (BHS2026: adding a coffee break
  appeared to "create a new track"). Break items are now excluded from the track-column grouping
  and render as full-width muted bands spanning ALL track columns (`BreakBand` in the agenda page;
  bands sit at z-[5] below session cards at z-10, so a workshop running through lunch stays visible
  + clickable; breaks also bypass the track filter since they span the event). Verified visually
  against a seeded 2-track + 2-break day on the test DB.

### CRM module whole-module review (July 16, 2026) — ALL HIGHs + MEDs shipped, 8 LOWs deferred

First whole-module adversarial review (4 angles: RBAC/IDOR · concurrency/integrity · drift/logging ·
lifecycle/correctness): **0 BLOCKER / 4 HIGH / 12 MED / 17 LOW**. Full teaching report at
[docs/CODE_REVIEW_CRM.html](CODE_REVIEW_CRM.html) (browseable at `/admin/docs`). All 4 HIGHs, all 12
MEDs and 9 LOWs shipped same-day across 4 gated commits (`adc14bf9`, `9bb318a1`, `7ccf12cb`,
`f7beb16d` — see the report's status banner for the finding→commit map). Deferred here:

- **L3 — find-or-create silently reuses ARCHIVED companies/contacts.** `findOrCreateCompany` /
  `findOrCreateCrmContact` match on the normalized key regardless of `archivedAt` (correct dedup, but
  the caller can't tell it just attached work to a hidden record), and `validateRelations` accepts
  archived relation ids. Return an `archived: true` flag or auto-restore on reuse — product decision.
- **L6 — silent truncation.** Deals CSV export caps at `take: 5000`, the board list at 1000, with no
  marker — a capped CSV reads as "everything". Append a marker row / log when the cap binds.
- **L7 — subject-token asymmetry in the CRM email.** Body tokens tolerate `{{ eventName }}` spaces;
  the subject renders via `renderTemplatePlain` (no spaces) and receives the full vars map, so
  `{{message}}` typed in a subject dumps the whole HTML body into the subject line. Align the regexes
  and render subjects against the four contact/event tokens only.
- **L8 — double-greeting only hint-guarded.** The send pipeline bakes "Dear {{firstName}}," and an
  org-edited DB template starting with its own greeting produces two. Detect a leading greeting and
  skip the baked one (or lint on template save).
- **L10 — PATCH `{ archived, ...fields }` silently drops the field edits** in the archive branch of
  every record PATCH handler (deal/company/contact/task/template). Either apply both or 400 the
  combination. No UI sends both today; an API caller loses edits silently.
- **L13 — MEMBER sees rival reps' contact PII (email/phone) on the deal detail** — consistent with
  "only money is redacted", but if MEMBER can genuinely be a sponsor-side stakeholder, rival-rep PII
  is arguably as sensitive as deal value. Owner call; pairs with the shipped M2 (notes are now
  money-gated for MEMBER).
- **L14 — rep leaderboard: lost-only reps show 0 open / 0 won** (their losses invisible in their own
  row). Cosmetic — the win/loss card exists.
- **L16 — test gaps.** `pipeline-service.ts` still has no unit tests (seed idempotency, `createStage`,
  `deleteStage`'s `STAGE_HAS_DEALS` + P2003 race + the new `LAST_TERMINAL_STAGE` guard, `reorderStages`
  org-binding); the `STATUS_BY_CODE` error→HTTP mapping has no test.
- **L17 — the two deal dialogs carry a verbatim copy** of the company find-or-create + value-parse
  block. Fold into a helper next time either is touched.
- **M4 (second half) — no optimistic lock on record edits.** The shipped half computes History diffs
  from the submitted patch (no misattribution); concurrent edits to the SAME field are still silent
  last-write-wins. Adopt the house `expectedUpdatedAt` conditional claim (409 on a stale edit) when the
  edit dialogs next get touched.
- **L2 (second half) — a due task whose owner's User row was deleted never fires and never logs**
  (excluded by the reminder query's `ownerId: { not: null }` predicate; only the UI "Unassigned"
  surfacing mitigates). Add a periodic warn for owner-less due tasks.

### CRM review ROUND 2 (July 20, 2026) — 2 HIGHs + all 12 MEDs + 4 log/LOW riders shipped, rest deferred

Second whole-module adversarial pass ahead of the deploy decision (same 4 lenses; round-1 fixes all
verified to HOLD). **0 BLOCKER / 2 HIGH / 12 MED / ~19 LOW-INFO / 20 doc-rot items.** Full report at
[docs/CODE_REVIEW_CRM_R2.html](CODE_REVIEW_CRM_R2.html) (browseable at `/admin/docs`). Shipped
same-day in two batches: the HIGHs (`a918b1b5` — Freshsales enrich-forever + the CrmDealProduct
unique, migration `20260720120000`) and the full MED batch + riders L5/L6/L12/L14 (archived-freeze on
field edits/notes/line-items, conditional-claim archive/restore, FOR-UPDATE last-terminal-stage guard,
importer P2002-loser reuse + close-date preservation + dual-key in-file dedup + no-open-stage refuse,
assignee role-binding incl. the CSV owner map, archived-product block, shared report-service for
REST+MCP, `defaultOpenStage` helper, the one silent 404 + sponsor-email per-site logs, and the
MEMBER prose gate over task `description` + deal `lostReason` incl. the CSV column). pkg 0.4.21→0.4.22
(MCP behavior changed — clients reconnect). Deferred here:

- **L1 — gate-drift test is file-granular, not handler-granular** (+ its ≥9-handler floor is stale vs
  ~50): a future second handler in an already-gated file passes un-gated. Slice per exported function.
- **L2 — sponsor-email attachment allowlist bypassed by omitting `contentType`** (`if (t && …)`):
  require or infer the type (filename extension / magic bytes). Trusted-staff senders, caps hold → LOW.
- **L3 — MCP list tools filter drift vs REST** (deals: owner/date/value; tasks: "all" status + owner;
  companies: needsReview/industry) — close the gaps or document them in the tool descriptions.
- **L4 — dead ESLint boundary exemption** for `mcp-server-builder.ts` (zero `@/crm` references).
- **L7 — 4 mutations lack `onError`** (`useCreateDeal`/`useUpdateDeal`/`useCloseDeal`/`useSendCrmEmail`)
  — safe today (all callers try/catch `mutateAsync`); a future `.mutate()` caller fails silently.
- **L8 — find-or-create reuses ARCHIVED companies/contacts silently** (same as R1-L3; owner call:
  reuse-and-restore vs reuse-and-say-so vs refuse).
- **L9 — PATCH mixing `archived` with other fields silently drops the fields** (same as R1-L10).
- **L10 — a stage occupied only by ARCHIVED deals can't be deleted** and the error blames invisible
  deals; either auto-relocate archived deals or name the archived count.
- **L11 — unmapped-terminal-column divergence pocket**: a WON deal dragged out of one is reopened with
  no REOPENED trail entry; the reconcile script can strand WON deals in an open column.
- **L13 — reminders worker read-then-claim window** can email a just-reassigned task's previous owner
  (claim doesn't re-check `ownerId`). 5-min-tick micro-race.
- **L15 — two CONCURRENT identical re-assign PATCHes double-notify** the new owner (cosmetic).
- **L16 — sponsor-blast dedup is in-memory per-container** (documented posture; weaker than the event
  pipeline's `emailedKeys` resume — revisit if blast sizes grow).
- **L17 — dead export `CrmReportStatus`** in `reports.ts`.
- **L18 — `stripProseKeys` also eats `_count.notes` for MEMBER** (a number, not prose; note before
  "fixing the count" so the prose strip isn't removed wholesale).
- **L19/INFO — SUPER_ADMIN `x-org-id` override in `getOrgContext` is unvalidated** (core-wide, the
  CRM's only cross-tenant door; single-org moot — belongs in MULTI_TENANCY_IMPACT.md).
- **Doc-rot batch (20 items)** — CRM_STATUS.html §1/§2/§5 (MCP "NOT BUILT", "review NOT DONE", three
  inconsistent API counts, stale stage list, "name-bound close", model/enum counts, the
  "0 rows in prod" claim vs project memory — **owner to verify against prod**), src/crm/README.md §3.1/§5/§6,
  CRM_MODULE_PLAN.md header, the `CrmLifecycleStage` schema comment, MCP_REFERENCE.md (13 CRM tools
  missing), and CLAUDE.md's CRM_STATUS description. Fix as one docs commit.

### CRM products (catalog + deal line items) review (July 15, 2026) — H1 shipped, M/L deferred

Adversarial review of the new CRM product-catalog + deal-line-items feature: **0 BLOCKER / 1 HIGH /
3 MED / 5 LOW**. The core-correctness invariants were verified **solid** — IDOR/org-binding (every
`productId`/`dealId`/`lineId` bound to the org; exploit paths traced to 404s), finance-gating
(`price`/`unitPrice` redacted for MEMBER on every route; totals render "—", never a fake 0),
snapshotting (line items snapshot name/category at add-time), RBAC (archive = admin+CRM_USER), and
seed-once. **H1 was fixed in the same pass** (owner picked "just H1"); the rest are deferred here.

- **H1 — silent business rejections** ✅ **SHIPPED** — the service returned `DEAL_NOT_FOUND` /
  `PRODUCT_ALREADY_ON_DEAL` / `NAME_REQUIRED` etc. with no `apiLogger.warn` (violated the "every
  failure path logs" rule; the sibling deal/task services all comply). Fixed via a `reject()` helper
  that logs `crm-product:<code>` + context before every business `return { ok: false }`.
- **M1 — seed can double-seed** ✅ **SHIPPED** — `CrmProduct` has no unique constraint, so two concurrent
  first-loads (Products tab + a deal's product picker both firing `GET /api/crm/products` →
  `ensureCrmProducts`) can both see `count 0` and both insert 131 rows → a silent 262-row duplicated
  catalog; the "seed-race" catch can't fire. **Fix:** `@@unique([organizationId, sku])` + `skipDuplicates:
  true` on the seed createMany (nullable sku → manual no-SKU products stay distinct), and/or an
  advisory lock. **Fixed:** `@@unique([organizationId, sku])` (migration `20260715180000`) + `skipDuplicates: true` on the seed createMany, so a racing second seed skips every SKU-collision; comment corrected.
- **M2 — mixed-currency products total** ✅ **SHIPPED** — `sumDealProducts` adds `unitPrice × qty` across
  line currencies and labels the total with line 0's currency; and the catalog defaults to **AED**
  while a deal defaults to **USD**, so the products total (AED) sits beside the deal Value (USD) with no
  distinction. **Fix:** constrain a deal's line items to one currency (validate on add against the
  deal's), or have `sumDealProducts` return null / group-by-currency when currencies differ and surface
  the currency. **Fixed:** `sumDealProducts` returns null when line currencies differ (and stays null when a price is redacted); the deal Products card shows "— (mixed currencies)". +4 tests.
- **M3 — product dialog keeps stale state** ✅ **SHIPPED** — `CrmProductDialog` (create) is always mounted;
  Radix unmounts only the portal, so after creating a product and reopening "New product" the fields are
  pre-filled with the last entry → easy accidental near-duplicate. **Fix:** remount on open via `key` or
  reset state on the closed→open transition. **Fixed:** both the create and edit `CrmProductDialog` are keyed by their open state, so each open remounts with fresh values.
- **L1 — duplicate line-on-deal race (deferred).** The `PRODUCT_ALREADY_ON_DEAL` guard is `findFirst`
  then `create` with no `@@unique([dealId, crmProductId])` → two concurrent adds of the same product
  both pass. Add the unique index (tolerate nullable `crmProductId`) + translate P2002.
- **L2 — line-item money rounds off cents (deferred).** Line rows reuse `formatDealValue`
  (`maximumFractionDigits: 0`), so seed prices like `6422.5` render "AED 6,423". Add a 2-fraction-digit
  money formatter for product/line-item prices (keep 0 digits for headline deal values).
- **L3 — line qty/price edits not in the deal History (deferred).** `updateDealProduct` records no
  `CrmActivity` (only add/remove do). Consider a `PRODUCT_UPDATED` entry (weigh against timeline noise).
- **L4 — seed data quirks (deferred, source data).** All 65 Out-Sourced rows have placeholder `price: 1`
  (the org fills the real price per deal — line price is manual anyway); "Communcation"/"Fullfilment" are
  typos in the source names. Left faithful to the QuickBooks export; clean up during a catalog pass.
- **L5 — line input goes stale after external refetch (deferred).** `LineItem`'s `qty`/`price` local
  state is seeded once; a concurrent server-side change to the line isn't reflected until retyped. Minor.

## Current Release — July 10, 2026

### Check-in & badges review (July 10, 2026) — ALL 8 HIGHs SHIPPED (Phases 1-3), MEDs/LOWs deferred

A 4-angle production review of the check-in + badges domain ahead of real conferences with 500–2000
in-person attendees: **0 BLOCKER / 8 HIGH / 7 MED / 4 LOW**. Full report:
[docs/CODE_REVIEW_CHECKIN_BADGES.html](CODE_REVIEW_CHECKIN_BADGES.html). **Phase 1 (door correctness — H1/H2/H3/M7) shipped `706ba17`; Phase 2 (credential exposure — H6/H7/H8/L4) shipped `aac727a`; Phase 3 (Print All + logging — H4/H5) shipped `935c1f7`.** All 8 HIGHs done; the MEDs/LOWs below are deferred. Severity is calibrated: 0 BLOCKERs because no barcode leak is
reachable by an arbitrary unauthenticated caller (all require an org-attached account or an unguessable
cuid), unlike the same-day sessions blockers.

**Fix these before the next live event (door-day):**

- **✅ H1 (SHIPPED `706ba17`) — the admission gate and the badge filter disagree about who is attending.** `badges/route.ts:78-83`
  re-implements "no money due" as `PAID || complimentary`, dropping **INCLUSIVE** (sponsor-paid) and
  **UNASSIGNED** (pay-at-desk) — while `checkInGate` admits them (it blocks only UNPAID/PENDING). The
  canonical set `NO_PAYMENT_DUE_STATUSES` already includes INCLUSIVE. A sponsored VIP scans in fine and
  gets no badge; selecting only that sponsor block yields the 400 *"No paid or complimentary registrations
  found"*, which blames them for not paying. Fix: use the canonical set; decide UNASSIGNED policy.
- **✅ H2 (SHIPPED `706ba17`) — THERE IS NO UNDO.** `checkedInAt: null` is never written anywhere in `src/`; the general
  registration PUT references `checkedInAt` zero times. Flipping status back to CONFIRMED leaves the
  timestamp set, so `checkInGate` refuses that person **forever** while the attendance tile says they're
  not in. CLAUDE.md advertised "(+ undo)" — **corrected in this commit**. Fix: an audited `undoCheckIn()`
  in `check-in.ts` that clears status + `checkedInAt` together.
- **✅ H3 + M7 (SHIPPED `706ba17`) — concurrent double-scan has no conditional claim.** `check-in.ts:76` reads `checkedInAt`, `:114`
  commits with an unconditional `update` by id. Two stations (or two tabs — the 2s debounce is a per-tab
  `useRef`) both pass the gate and both write: the true first-entry time is clobbered, and audit rows +
  admin notifications duplicate. Schema has no unique/partial index on `checkedInAt`. Fix is one line:
  `updateMany({ where: { id, checkedInAt: null } })`, `count === 0` → ALREADY_CHECKED_IN. **Also closes M7**
  (two concurrent `allowCancelled` overrides double-increment seat AND promo counters).
- **✅ H4 (SHIPPED `935c1f7`) — "Print All" is unbounded** in N with unbounded `bwip-js` fan-out (`Promise.all` over up to 2000
  rows) and builds the whole PDF in-request, on the same swapless box that serves the live scanner and the
  Stripe webhook. This is the concrete content of the readiness audit's "bulk badge Print All is fragile".
  Fix: `take` cap + `p-limit` + ideally move the render to the worker tier.
- **✅ H5 (SHIPPED `935c1f7`) — the unknown-barcode scan 404 logs nothing** (`check-in/route.ts:147`), nor does the **ONSITE
  cross-event denial** (the exact adversarial case the July-7 isolation tests defend), nor the badges 400
  or the DTCM import 400s. At a live door you cannot answer "why did that badge not scan?" from `/logs`.

**Credential exposure (insider-scoped, same class as the July-10 sessions blockers):**

- **✅ H6 (SHIPPED `aac727a`) — `FINANCIAL_KEYS` omits `qrCode`/`dtcmBarcode`**, so `redactFinancialFields` — the only redaction
  pass that runs on both registration GETs for non-finance roles — never strips the physical-access
  credential. This is the amplifier; fixing it closes the payload half of H7 + H8 in one place.
- **✅ H7 (SHIPPED `aac727a`) — the registrations LIST GET has no `denyReviewer`** (the one at `:306` guards the POST) and uses
  `include:`, so every attendee's `qrCode` + `dtcmBarcode` is returned to any org-attached caller —
  including **MEMBER** (documented as sponsor-side stakeholders/auditors) and internal-domain
  **REGISTRANT**s. One call yields enough to clone a badge and walk someone through the door.
- **✅ H8 + L4 (SHIPPED `aac727a`) — two IDOR paths.** The detail GET uses bare `auth()` with the row scoped `{ id, eventId }` (not
  user-scoped), so an external REGISTRANT with a registration in the event can fetch any other
  registration's barcode by id. And `registrant/registrations/[id]/barcode/route.ts:43-51` org-scopes its
  staff branch instead of routing through `buildEventAccessWhere`, letting an **ONSITE** temp assigned to
  Event A pull a scannable barcode for Event B — the July-7 class, on a route that fix didn't touch. Both
  need an unguessable cuid; **H7 is what defeats that mitigation.** **L4**: that route also has no rate limit.

**Gate policy + import integrity (MED/LOW) — door-day batch SHIPPED July 11, 2026:**

- **✅ M1 (SHIPPED July 11)** — audited desk override for a payment-blocked attendee. Owner decision: the
  override covers **any** payment block (webhook-lagged PENDING, UNPAID, …). `checkInGate` gained
  `allowPaymentDue`; the check-in POST accepts `{ overridePayment: true }` (desk-gated), logs
  `check-in:payment-override` at warn and audits `paymentOverride` + `paymentStatusAtOverride`; the
  registration detail sheet offers "Admit anyway (override)" when a check-in is refused PAYMENT_REQUIRED.
- **✅ M2 (DECIDED July 11 — no change, now explicit)** — owner call: `FAILED` and `REFUNDED` stay
  **admitted** at the door (a failed charge attempt / goodwill refund doesn't bar the person from the
  venue). ⚠️ REVERSED Aug 27, 2026 — the door now admits only PAID/COMPLIMENTARY/INCLUSIVE. Pinned in `isPaymentAdmissible` + a truth-table test so it can't be "fixed" without a
  new product decision. The desk reinstate half remains via the detail sheet's normal flows.
- **✅ M3 (SHIPPED July 11)** — DTCM import now runs **every row in its own try/catch**: a P2002
  unique-collision (concurrent import) becomes a per-row error, anything else a generic per-row error with
  a server-log pointer — the import report always survives.
- **✅ M4 (SHIPPED July 11)** — the email lookup is deterministic: prefers a **non-cancelled** registration,
  newest first (falls back to newest overall).
- **✅ M5 (SHIPPED July 11)** — a successful scan invalidates the registrations query so the attendance
  counter tracks the door live instead of freezing for up to 5 min.
- **✅ M6 (SHIPPED July 11)** — a network drop mid-scan now produces the failure beep, an explicit
  "Network error — NOT checked in" Recent-Scans row, and a toast; the 2s same-code debounce is cleared so
  an immediate retry of the same badge isn't swallowed.
- **L2 (partial July 11)** — replacing a *different* existing barcode on re-import is now warn-logged
  (`barcode-import:overwriting-existing-barcode`); a visible per-row report entry remains open.
- Still open: L1 the scan `OR`s across two independent unique domains with no `orderBy`; L3 MCP
  `check_in_registration` short-circuits the shared gate.

**Explicitly NOT a finding:** the desk check-in path has no rate limit, and that is **correct** — a hardware
scanner legitimately fires many scans/sec, the endpoint is authenticated and desk-gated, and the in-memory
limiter is per-container and resets on deploy. The exposure there is idempotency (H3), not volume.

**Verified clean:** the June `check-in.ts` unification held (`checkedInAt` written in exactly one place;
all three callers share `executeCheckIn`); audit + notification cannot 500 a committed check-in on any
path; barcode rendering is centralized across all five callers; the scan lookup is event-scoped (a
wrong-event badge 404s); sequential double-scan IS idempotent (only the concurrent case races); the July-7
ONSITE fix holds on the five routes it touched; DTCM is never substituted for the entry barcode.


### Survey + Dinner RSVP review (July 13, 2026) — ✅ **B1 CLOSED (Aug 7, 2026)**; everything else in the batch shipped

First independent review of the last un-reviewed domain: **2 BLOCKER / 5 HIGH / 8 MED / 5 LOW** — the most
severe result of any domain. Full report (teaching format):
[docs/CODE_REVIEW_SURVEY_RSVP.html](CODE_REVIEW_SURVEY_RSVP.html).

> ## ✅ CLOSED (Aug 7, 2026) — B1: anyone could submit a survey AS another attendee, minting their CME certificate
>
> **Fix shipped — option (a), owner-selected.** The share page is now a **gateway, not a form**:
> it takes the typed email and, if it matches a registration, **emails that address the same
> per-registration `?token=` link the bulk-email invitation mints** (256-bit secret, stored hashed,
> single-use, TTL-bounded). It never submits answers and **never stamps `surveyCompletedAt`** — so
> the certificate trigger can no longer be reached by asserting an identity. A stranger who types a
> victim's address now merely causes the real attendee to receive their own link.
>
> Also closed in the same change: **M1, the enumeration oracle** — the endpoint returns one
> identical generic message for registered / unregistered / already-completed, so it can't be used
> to test whether a named physician attended.
>
> **Rate limiting was re-shaped for the intended use.** The share request is dispatched *before* the
> submit limit (10/15min/IP, calibrated for one-submit-per-person) and carries its own: **100/15min
> per IP** (room-scale — a whole hall scans the QR from one venue-NAT egress IP, the same failure
> mode that got the ipHash dedup removed in H1) plus **3/hr per email address** to stop mail-bombing
> one person. The per-email limit deliberately returns the *same generic 200* rather than a 429,
> because any status that varies with the email would re-open the oracle. Pinned by a regression
> test asserting exactly two limit checks on the share path.
>
> **Files:** [survey/route.ts](../src/app/api/public/events/%5Bslug%5D/survey/route.ts)
> (`handleShareRequestLink`), [survey/page.tsx](../src/app/e/%5Bslug%5D/survey/page.tsx)
> (share mode renders the gateway + a "check your inbox" panel).
> **+7 tests** in [public-survey-route.test.ts](../__tests__/api/public-survey-route.test.ts) pinning:
> no stamp / no `SurveyResponse` even when answers are supplied (the old exploit shape), token mint
> + email with a `?token=` link, non-enumeration byte-equality, already-completed still gets a link,
> invalid + expired share tokens, per-email limit returns generic 200, and the dispatch-ordering guard.
>
> **The lesson (worth carrying):** the share link shipped when `surveyCompletedAt` was *just a
> feedback flag* — trusting a typed email was a defensible trade at the time. Certificate auto-issue
> later **promoted that flag into a credential-issuing trigger**, and nobody went back to re-audit
> who was allowed to set it. **When a field becomes a credential trigger, re-audit every writer of
> that field.**
>
> <details><summary>Original blocker write-up (historical)</summary>
>
> **Do not run a conference that issues CME certificates off a broadcast survey link until this is closed.**
>
> The survey share link (designed to be posted publicly — a slide, WhatsApp, an email signature) resolves the
> respondent **purely from the email they type into the form** — no proof of mailbox control. That submit
> stamps `Registration.surveyCompletedAt`, which is exactly what the certificate auto-issue sweep polls on
> (`auto-issue.ts`: `surveyCompletedAt: { not: null }`).
>
> So a stranger who knows an attendee's email (routinely public for medical faculty) can:
> 1. **auto-issue a real, serialized, audited CME certificate in that person's name** off garbage answers;
> 2. **permanently lock the real attendee out** — `SurveyResponse.registrationId` is `@unique` and the flag is
>    set, so their own link returns `alreadyCompleted` forever, and there is no organizer "reset survey";
> 3. poison the accreditation dataset with forged answers attributed to a named physician.
>
> **How it happened** (the lesson): the share link shipped June 9, when `surveyCompletedAt` was *just a feedback
> flag* — trusting a typed email was a defensible trade. Certificate auto-issue shipped June 25 and **promoted
> that flag into a credential-issuing trigger**; its own comment reads *"the survey POST path is UNTOUCHED — it
> already sets surveyCompletedAt."* Nobody went back to ask who was allowed to set it.
>
> **Needs an owner decision** (each changes the attendee's experience):
> - **(a) Email them their link (recommended)** — the share page becomes "enter your registered email → we'll
>   email you your survey link", reusing the EXISTING secure per-registration token path. Turns an assertion
>   into a proof; also closes M1 (the enumeration oracle). Costs one step: the attendee checks their phone.
> - **(b) Share = feedback, never a certificate** — direct submit stays but doesn't stamp `surveyCompletedAt`.
>   Keeps the frictionless closing-slide flow; breaks "fill the survey to get your certificate" for share users.
> - **(c) Retire the share link** — only the emailed per-registration token works. Simplest + safest; removes a
>   feature organizers use.
>
> ### Live exposure (checked against prod, 2026-07-13) + the interim mitigation
>
> Of **29 events, exactly one has a survey share link generated**: **OSH Monthly Meeting 2026**
> (`/e/osh-mm-june2026`), PUBLISHED, link **live until 2026-07-18**. That event has **37 non-cancelled
> registrations, only 2 of whom have completed the survey** — so **35 are forgeable** — and **4 certificate
> templates, all with `autoIssueOnSurvey = true` and a tag**. A forged submit there today mints a real CME
> certificate. (The token has also been pasted into a chat window, which is exactly how bearer links leak.)
>
> **Interim mitigation — no code, no deploy, and it costs the organizer nothing:**
> **Survey builder → Shareable link card → Disable.** Attendees never receive the share link in the normal
> flow: Communications → *Send Survey Invitations* mints a **per-recipient `?token=` link inside each
> attendee's own email**, which is the secure path and is unaffected. Disabling the share link only removes
> the broadcast option (QR on a closing slide / WhatsApp blast). **Disable, don't regenerate** — regenerating
> mints a fresh bearer token with the same design flaw.
>
> Deliberately **left open** (owner call, 2026-07-13) rather than picking a mechanism under time pressure.
> Revisit before the next CME event that wants a broadcast survey link.
>
> </details>
>
> **Live exposure at close (re-checked 2026-08-05, read-only):** the one share link ever generated
> (`osh-mm-june2026`) had **expired on 2026-07-18** on a `COMPLETED` event, and **0 survey tokens
> were outstanding** — so the window was never exploited in practice. 4 templates still had
> `autoIssueOnSurvey = true`, i.e. the machinery stayed armed and would have re-opened the hole the
> moment an organizer generated a new share link. Whole-feature usage at close: **2 survey responses
> ever**, so the fix carried no migration and broke no established habit.

**Shipped** (Blockers+HIGHs batch, minus B1):
- **✅ B2 (`220d421`) — editing a dinner wiped its venue, description and RSVP deadline.** The roster GET (the
  console's ONLY source of dinners) selected `{id, name, dinnerAt}`; the edit dialog read the missing fields as
  blank and PUT them back as `""`/`null`, which the PUT reads as an explicit CLEAR. Fixing a **typo in a
  dinner's name** erased its venue and set `rsvpDeadline = NULL` — so **RSVP for that dinner never closed
  again**. The client's `Dinner` interface always *declared* those fields; nothing enforced that the API sent
  them.
- **✅ H5 (`220d421`) — dinner times drifted by the UTC offset on every save** (`iso.slice(0,16)` into a
  `datetime-local`, which the browser reads as local). A 19:00 Dubai gala opened showing 15:00 and *moved* there
  on save; save again → 11:00. New `src/lib/datetime-local.ts` is the one lossless pair.
- **✅ H2 (`1ea4a92`) — the RSVP roster handed out the invite token** (an impersonation credential: it lets
  anyone POST the *public* rsvp endpoint with no login and rewrite a professor's attendance) plus the VIP guest
  list, to MEMBER / cross-event ONSITE / internal-domain REGISTRANT. Now `denyReviewer` + `buildEventAccessWhere`.
- **✅ H1 (`1ea4a92`) — the survey "soft IP dedup" locked an entire conference room out.** Keyed on IP, not
  registration → everyone on the venue WiFi shares one NAT IP → QR on the closing slide, first submit lands,
  **everyone else gets 429**, window never empties → they never complete the survey → **they never get their
  certificate**. It was also redundant (the `@unique` already handles the double-click). Deleted.
- **✅ H3 (`c7a2faf`) — the thank-you sweep starved everyone but the newest 100** (took 100 newest, filtered
  already-thanked *after* the take). On a 400-completion conference ~300 people never got the thank-you — the
  email carrying their certificate — while the sweep logged a healthy `scanned: 100` forever.
- **✅ H4 (`c7a2faf`) — MCP `list_dinner_rsvps` computed the caterer's headcount over one truncated page**
  (~25% under-order on a 260-invitee event; and `status:PENDING` made every dinner report 0 seats).

**Deferred:**
- **M1 — the share submit is a registration-enumeration oracle** (unknown email 404s, known one proceeds), so
  anyone with the broadcast link can test emails against a named medical conference's roster. *Closed
  automatically by B1 option (a).*
- **M2 — a speaker who is also a delegate** has two registrations on one email; the share path picks one
  arbitrarily, so the completion stamp can land on the hidden faculty companion while the delegate row stays
  "not completed" and its certificate never issues.
- **M3 — deleting a survey question after responses exist** makes those answers vanish from the dashboard AND
  the CSV with no warning (the data survives in JSON but is unreachable from every operator surface).
- **M4 — a withdrawal is silently partly ignored.** The replace-all only covers dinners whose deadline hasn't
  passed, so "I can't attend any of the dinners" leaves a past-deadline *Yes +2* intact — while the invitee sees
  the full "your RSVP has been recorded" screen. Three covers get plated for someone who told you they weren't
  coming.
- **M5 — the import picker includes CANCELLED registrations** (no status filter, no badge) → cancelled people
  get invited to the gala.
- **M6 — a deactivated dinner still feeds the organizer headcount + CSV** while hidden from invitees; those
  stale responses can never be cleared (the public replace-all only touches active dinners), and reinstating the
  dinner resurrects every original "Yes".
- **M7 — 8 unlogged 4xx branches in the SURVEY routes.** (The CLAUDE.md "every failure path logs" claim for
  **Dinner RSVP was independently verified and HOLDS** — zero silent 4xx. Survey is where the rule breaks.)
- **M8 — doc drift on a security boundary:** both survey-responses routes claim "MEMBER allowed (read-only)",
  but `denyReviewer` 403s MEMBER. The behaviour is the safe one; the comment is a lie in a security-relevant
  place, and the denial logs as `auth-guard:write-denied` on a *read* route.
- **LOWs:** RSVP tokens never expire / can't be rotated (permanent bearer credential in a URL path);
  `?preview=1` is unauthenticated, works for DRAFT events, and survives share-link revocation; the send route
  shares one 10/hr bucket between bulk and single-invitee sends (429 on the 11th nudge); `target:"all"` re-mails
  everyone including those who already replied.

**Verified clean:** the per-registration survey token is hashed at rest, slug-bound, one-time-use, and its
delete + the response write + the completion stamp are all in ONE transaction; `SurveyResponse.registrationId
@unique` genuinely prevents a duplicate response (P2002 caught as an idempotent 200), so re-submitting can't
mint a second certificate; answers are strictly validated against the config; both CSV exports use
`escapeCsvCell`; the RSVP token is 192-bit CSPRNG and event-slug-bound (no cross-event replay); the share-link
compare is timing-safe AND correctly ordered (token before expiry); the public RSVP submit is a
server-authoritative replace-all under a row lock; bulk-add dedup is race-safe.


### Accommodation / hotels review (July 13, 2026) — security + counter batch SHIPPED, visibility/hygiene deferred

First full 4-angle review of the accommodation + hotels domain (booking lifecycle · RBAC/info-exposure ·
concurrency/counter integrity · drift/duplication/logging): **0 BLOCKER / 8 HIGH / 10 MED / 5 LOW** — the worst
of any domain so far, because these routes predate the IDOR + logging sweeps applied everywhere else. Full report
(written as a teaching document — every finding has the buggy code, the failure, the fix, and a
"what a junior dev should learn" box): [docs/CODE_REVIEW_ACCOMMODATION.html](CODE_REVIEW_ACCOMMODATION.html).

**Shipped** — everything that leaked a credential or corrupted a counter:
- **✅ H1 (`7fcb256`)** — cross-tenant IDOR: all three `rooms/[roomId]` handlers resolved the room by
  `{ id: roomId, hotelId }` and never bound the hotel to the org-verified event (the sibling `rooms/route.ts` did).
  Now binds the full chain.
- **✅ H2 (`7fcb256`)** — the booking GETs/PUT returned the full `Registration` row via `include`, leaking `qrCode` +
  `dtcmBarcode` (door credentials) past the July-11 barcode-visibility boundary. Now an allow-list `select` +
  composed redaction.
- **✅ H3/H5/H6/M1/M4 (`71ce307`)** — the counter family, fixed as ONE shared `planRoomTransition()` + guarded
  `releaseRoom()` / atomic `claimRoom()` rather than five patches.
- **✅ H4 (`ce7ae60`)** — `Accommodation` cascade-deletes from Registration/Speaker, so deleting a person silently
  lost their room forever. `releaseRoomForDeletedPerson()` on all three cascade paths +
  `scripts/reconcile-bookedrooms.ts`. **Prod dry-run: 6 room types, 0 drift** (accommodation is lightly used — which
  is why these hadn't bitten yet, not evidence they were harmless).

**Deferred:**

- **H7 — ~30 unlogged failure paths.** Includes three *business* 400s operators actually hit
  ("Cannot delete hotel with existing bookings", "Cannot delete room type with existing bookings",
  "Total rooms cannot be less than booked"). Worse: the **REST create path logs none of the service's ten rejection
  codes** — while the MCP twin auto-logs via `runTool`, so the same failure is visible when an agent causes it and
  invisible when a human does. During a live event, room assignments failing produces nothing in `/logs`.
  (Phase 1 logged the security-relevant denials on the routes it touched; the rest of the sweep is open.)
- **H8 + M10 — the UI silently swallows errors.** `handleHotelSubmit` / `handleRoomSubmit` / `handleDeleteHotel` in
  [accommodation/page.tsx](../src/app/%28dashboard%29/events/%5BeventId%5D/accommodation/page.tsx) are
  `if (res.ok) { … }` with **no else** — the operator confirms a hotel delete, the server refuses with
  "has existing bookings", and *nothing appears on screen*. The assign dialog maps a failed fetch to `[]` →
  "No registrations for this event yet" on an event with 800 registrants. (`fetch` doesn't throw on 4xx/5xx —
  the classic mistake. Note `handleStatusUpdate` in the same file does it correctly.)
- **M2 — guest count validated on create, never on edit.** The PUT's Zod only checks `min(1)`, so a booking can be
  edited to 6 guests in a 2-person double, or moved into a single-occupancy room. The hotel gets a rooming list that
  doesn't fit in the rooms.
- **M3 — no server-side status state machine.** REST + MCP accept **any → any**; only the UI's buttons constrain the
  flow. An agent told "mark everything checked out" can push a CANCELLED booking to CHECKED_OUT — and the applier
  then *re-claims a room* for it.
- **M5 — a lost create race returns an opaque 500.** The duplicate-assignee check is a pre-tx read; the `@unique`
  correctly stops the loser but `P2002` isn't recognised, so it surfaces as `UNKNOWN` with a raw Prisma string
  instead of `REGISTRATION_HAS_ACCOMMODATION` (and the MCP auto-pivot hint never fires).
- **M6 — finance redaction on the list routes but not the detail routes** (5 sibling read paths). No live leak today
  (every org-bound role is finance-capable) but the boundary is already broken next door.
- **M7 — hotel/room CRUD `await`s the audit write with no catch** → an audit blip 500s a request whose mutation
  already committed. The accommodation routes do it correctly (fire-and-forget with logged catch).
- **M8 — `AccommodationStatus` hardcoded in four places** (two duplicate Sets in the MCP file alone; `z.enum` vs
  `nativeEnum`; a non-exhaustive UI colour map). Adding a status value breaks three surfaces with **no build error**
  — unlike `registration-enums.ts`, where TS fails the build.
- **M9 — MCP `create_hotel` writes no AuditLog row** (its sibling room-type tools all do).
- **LOWs:** L1 the assignee refine is "at least one", not "exactly one" — one booking can consume BOTH a
  registration's and a speaker's `@unique` slot; L2 no rate limit anywhere in the domain; L3 room-type DELETE races
  its own `_count` guard (raw FK 500 instead of 400) + a REST/MCP parity gap (REST refuses, MCP soft-deletes);
  L5 copy-paste comments from other domains in the MCP file ("Media Executor", "A4: Invoice CREATE / SEND flow").

**Verified clean:** both create callers genuinely delegate to `accommodation-service` (no duplicated create logic);
status transitions genuinely share the applier across REST + MCP; the create-path capacity claim and the MCP re-book
are atomic; every write handler has `denyReviewer`; every route binds the event to the caller's org — which is why
H1 needed a *second* id to exploit rather than being wide open.


### Communications / bulk-email review (July 11, 2026) — anti-double-send batch SHIPPED, rest deferred

A 4-angle production review of the communications / bulk-email domain (send lifecycle · RBAC &
info-exposure · concurrency & idempotency · drift/duplication/logging): **0 BLOCKER / 2 HIGH / 7 MED /
6 LOW**. Full report: [docs/CODE_REVIEW_COMMUNICATIONS.html](CODE_REVIEW_COMMUNICATIONS.html). The send
core is genuinely well-built (logContext threaded everywhere, no swallowed send errors, atomic row claims,
a real slug-drift test). The user chose the **anti-double-send batch**; shipped in three gated phases:
**Phase 1 (`fadfc44`)** — H2 enqueue dedup + M2 synchronous viability precheck + M3 lossy-filters-edit
removal; **Phase 2 (`1e7c45e`)** — M1 worker heartbeat + conditional completion; **Phase 3 (`5d03569`,
additive migration `20260711120000`)** — H1 per-recipient idempotency (`ScheduledEmail.emailedKeys`) which
also closed M6.

- **✅ H1 (SHIPPED `5d03569`)** — `executeBulkEmail` had no per-recipient idempotency; a retry after a
  genuine crash re-emailed everyone already sent. New `emailedKeys String[]`; the send skips already-emailed
  ids and appends each batch's sent ids, so a retry resumes.
- **✅ H2 (SHIPPED `fadfc44`)** — non-idempotent "Send now" enqueue; a double-click / HTTP-retry made two
  identical `ScheduledEmail` rows and the worker drained both (whole audience twice). Best-effort content+2min
  dedup window returns the existing jobId.
- **✅ M1 (SHIPPED `1e7c45e`)** — the 10-min stuck-sweep keyed on `updatedAt` with no heartbeat, so a
  legitimately long send was falsely FAILED mid-flight and resurrectable into a concurrent second send; the
  terminal write was unconditional-by-id. Now a 2-min heartbeat + conditional (`status=PROCESSING`) completion.
- **✅ M2 (SHIPPED `fadfc44`)** — viability deferred to fire time → green "queued" toast then a FAILED row a
  minute later. Extracted `precheckBulkEmailViability`; both the enqueue + schedule routes call it synchronously.
- **✅ M3 (SHIPPED `fadfc44`)** — schedule-edit PATCH replaced the whole `filters` JSON with a
  `{status,ticketTypeId}`-only schema, stripping send-critical keys. `filters` removed from the edit schema.
- **✅ M6 (SHIPPED `5d03569`)** — survey-invitation token re-mint (`deleteMany`+`create`) broke the first
  email's link on a re-run; now the skip filter means an already-emailed recipient's token is never touched.

**Deferred (pick up when a related issue surfaces):**

- **M4 — `email-preview` org-null collapse.** [email-preview/route.ts:51](../src/app/api/events/%5BeventId%5D/email-preview/route.ts)
  uses `...(organizationId ? {organizationId} : {})` instead of the explicit `organizationId!` its five sibling
  routes use. Not currently exploitable — `denyReviewer` blocks every org-null role before the query — but the
  isolation depends on the guard's block-set ordering, not the query. Fix: bind org explicitly for parity, so a
  future org-null role that passes the guard can't POST another org's eventId and read a real registrant's
  confirmation number.
- **M5 — recipient-count predicate triplicated.** `countRegistrations`/`countSpeakers` are hand-copied across
  communications/registrations/speakers pages, each independently mirroring `executeBulkEmail`'s `where`. The
  **speakers-page copy already omits the `sessionRole` filter** the backend applies — latent only because that
  surface doesn't yet pass `sessionRoleFilter` to the dialog. Fix: a shared `matchesBulkEmailFilters()` client
  helper so count == send can't drift.
- ~~**M7 — a bad filter value silently widens the audience, unlogged.**~~ ✅ **SHIPPED July 13, 2026** —
  new `assertValidBulkEmailFilters()` ([bulk-email.ts](../src/lib/bulk-email.ts)) rejects any unparsable
  `status` (per recipient type: Speaker/Registration/Abstract enums) or `paymentStatus` token (ANY invalid
  token in a comma list rejects — "PAID,COMPLIMENTRY" must not silently narrow either) with a 400
  `INVALID_FILTER` BulkEmailError; the "all" sentinel passes as no-filter. Called from
  `precheckBulkEmailViability`, so the enqueue + schedule routes 400 synchronously AND a legacy persisted
  row fails loudly (FAILED + admin notify) at fire time instead of over-sending. Also closed the LOW
  abstracts `status as never` cast (now a validated safeParse — no more cryptic Prisma throw). +9 tests.
- **LOWs:** unlogged post-auth rejection cluster (schedule lead-time 400 + several 404s — the silent-4xx class);
  ~~abstracts recipient path uses an unchecked `status as never` cast~~ (✅ closed with M7, July 13);
  `presentationDetails` embeds session/topic/track names raw in agreement emails
  (same class as the `{{abstractTitle}}` fix, trusted today); `email-preview` has no rate limit; the legacy
  `/api/cron/scheduled-emails` route lacks the advisory-lock wrapper (safe today via the atomic per-row claim —
  informational); the advisory lock is a no-op under the pgbouncer transaction pooler (documented P3 — matters only
  if a 2nd worker is ever run, e.g. Singapore DR failover).

**Verified clean:** every send outcome (per-recipient failure, whole-row failure, retry, benign 0-recipient
skip, stuck-row sweep) produces a findable log line; `logContext` is threaded through both the bulk and
cert-bundle send paths (no orphan EmailLog rows); the `email-template-slugs.ts` system-vs-custom classifier has
a real drift test against `DEFAULT_TEMPLATES`; the atomic PENDING→PROCESSING claim + FAILED-only retry + org-bound
edit/cancel/retry all hold; MCP `send_bulk_email` sending inline (not jobified) is intended.

### Communications / bulk-email review ROUND 2 — 3 HIGH + R1 + C3 SHIPPED; rest deferred (July 16, 2026)

A fresh 3-angle pass (send lifecycle/audience · worker concurrency/idempotency · RBAC/injection/
logging/drift) over the post-July-13 state. **The July 11 anti-double-send batch verified solid under
adversarial interleaving** (claim/heartbeat/sweep/conditional-completion/emailedKeys compose
correctly; registrations count==send parity clean incl. the newer filters; the survey check-in-gate
removal consistent; body-injection escaping clean; cross-caller send/viability consolidation held).
New findings: **0 BLOCKER / 3 HIGH / 9 MED / ~12 LOW**.

**SHIPPED July 16:**
- **A1 (HIGH, regression in `6f5f6e9`)** — MCP/agent `send_bulk_email` HTML-escaped the HTML body:
  the pipeline rewire routed the tool's sanitized-HTML `htmlMessage` through `{{message}}`, which is
  not a raw-HTML key → **every agent/n8n bulk email with markup rendered as literal source code**,
  audience-wide, with `success: true`. New server-internal `BulkEmailInput.customMessageIsHtml`
  (deliberately NOT in the Zod schema) adds `message` to the raw-key set; only the MCP executor sets
  it — the dashboard's plain-Textarea message stays escaped. The parity test had mocked
  `executeBulkEmail` and asserted only the call shape (the contacts-H4 "assert the effect" lesson,
  re-instanced); effect-level raw-key tests added.
- **A4 (HIGH)** — certificate bulk sends had **no email-level idempotency** (issue-or-reuse dedups
  the cert ROW, not the email): a worker crash mid-send + operator Retry re-emailed everyone already
  emailed on the post-event cert fan-out — the exact class H1 closed for every other type.
  `executeCertificateBulkSend` now takes the same `alreadyEmailedKeys`/`onBatchEmailed` contract
  (skip-filter + per-batch progress reporting; a failed send — incl. issued-but-send-failed — is
  deliberately NOT recorded so a retry re-attempts it and the cert row is reused). Zero worker
  changes needed — the worker already threads `emailedKeys` through `executeBulkEmail`.
- **A2 (HIGH, fails-safe)** — the four `abstract-*` email types offered by the dialog can never send
  (no slug mapping) and since jobification failed AFTER a 202 success toast (FAILED row + error page
  a minute later). The slug map is hoisted (`BULK_EMAIL_TEMPLATE_SLUGS`) and
  `precheckBulkEmailViability` rejects unsupported types synchronously at both enqueue doors;
  the dialog no longer offers them (abstract audiences keep Custom Email; status updates are sent
  from the abstract detail page). Legacy persisted rows still fail loudly at fire time.
- **R1 (MED)** — `GET /emails/schedule` was the ONE comms read with no role guard (bare
  `organizationId!`): **CRM_USER** (walled off from every event surface), **ONSITE**, and **MEMBER**
  could read every scheduled campaign's subject/body/filters org-wide via direct API call (the
  "guard on the write, not the read" class again). Now `denyReviewer`, matching its four siblings.
- **C3 (MED)** — the schedule POST never got H2's enqueue dedup: a 502'd/double-clicked schedule
  request created two identical PENDING rows that BOTH fired at the scheduled time. The guard is now
  the shared `findDuplicateQueuedSend()` in [bulk-email.ts](../src/lib/bulk-email.ts) (one
  implementation, both enqueue doors; schedule mode matches only rows with the IDENTICAL
  `scheduledFor`).

**NEW — deferred (round 2):**

| # | Sev | Finding |
|---|---|---|
| ~~C1~~ | MED | **Completion writes prove *status*, not *ownership*** — no claim token/nonce, so a zombie sender surviving a DB-write outage could be swept FAILED, Retry'd, and then mark the re-claimed row SENT with its own counts while worker B was mid-send. ✅ **SHIPPED July 16**: new `ScheduledEmail.claimToken` (additive migration `20260716120000`) — the claim stamps a per-claim token; heartbeat + SENT/SENT-0/FAILED writes condition on `status = PROCESSING AND claimToken = ours`; retry clears it. |
| ~~C5~~ | MED | **A send cannot be cancelled once PROCESSING** — cancel was PENDING-only and the batch loop never re-checked status. ✅ **SHIPPED July 16** with C1 (one mechanism): `executeBulkEmail` + the cert sender take a `shouldContinue` callback checked between 25-recipient batches (the worker's check = status + OUR token); the cancel DELETE accepts PROCESSING rows — a mid-flight send stops at the next batch boundary, writes no terminal state (`aborted: true`), and `emailedKeys` keeps what went out so a retry resumes. A throwing check means keep-going. MCP `cancel_scheduled_email` deliberately stays PENDING-only. |
| C6 | MED | **MCP `send_bulk_email` writes no AuditLog row** (every other MCP write tool + both REST enqueue paths do) — an agent-triggered 500-recipient blast is reconstructible only from EmailLog rows + pino lines. |
| A3 | MED | **`precheckBulkEmailViability` does not validate `filters.templateSlug`** — the route + worker comments claim a deactivated saved template 400s synchronously; it actually 202s then FAILs at fire time (fails safe, no silent fallback — but the M2 contract and two in-code comments are wrong). |
| ~~A6~~ | MED | **The "Cancelled Re-engagement" tile is 2 clicks from surveying/dunning cancelled registrants** — the tile seeds explicit `status=CANCELLED`, the email-type dropdown stays switchable, and only `certificate` got the unconditional CANCELLED rejection; survey-invitation and payment-reminder go through (the reminder computes a live amount from raw price columns, not cancel-zeroed financials). ✅ **SHIPPED July 16 (`f985a747`, owner decision: block both)** — the explicit-CANCELLED rejection in `precheckBulkEmailViability` now covers ALL of `CANCELLED_EXCLUDED_EMAIL_TYPES` (payment-reminder + survey-invitation + certificate), warn-logged, 400 `INVALID_FILTER`, enforced at both enqueue doors AND fire time. Also closes the cancel-with-refund L1 (explicit `status:"CANCELLED"` payment-reminder filter). +3 tests. |
| A12 | MED | **MCP inline send has neither dedup nor resume** — an n8n timeout + auto-retry re-sends the entire audience (the 2-min dedup lives only on the REST route; `emailedKeys` aren't passed inline). Accepted residual of the inline-send decision — now written down. |
| A5 | MED | **`emailedKeys` is unstable for abstracts recipients** — recipient key = first-seen abstract id from an un-`orderBy`'d query; a resume can re-key a multi-abstract speaker and re-email them. One-line `orderBy: { id: "asc" }` (or key on speaker id). |
| C4 | LOW-MED | Send-now dedup's effective window is ≤~60s (PENDING-only — the worker claims within a minute), and its `filters` JSON comparison deterministically misses under Postgres jsonb key reordering (fails safe: duplicate possible, never a wrong merge). |
| R2 | LOW | Bulk + schedule **attachments bypass `validateManualAttachments`** (magic-byte/MIME/filename checks used by the single-send speaker route); the schedule-edit PATCH has no size check at all. Route both through the shared validator. |
| R3 | LOW | **CRLF injection into the raw-MIME `To:` header** via self-registered names on attachment sends (`formatAddress` doesn't strip CR/LF; Subject is RFC-2047-encoded, names aren't). Bounded (injects into the recipient's own message); strip CR/LF or RFC-2047-encode names in `buildRawMime`. |
| A7 | LOW | MCP `paymentStatusFilter` hand-list omits `INCLUSIVE` (the H5 enum-drift class — the `6f5f6e9` rewire also removed the derived `ALL_PAYMENT_STATUSES` validation). "Email all sponsor-paid registrants" is impossible via MCP; fails closed. |
| A8 | LOW | The advertised MCP `INVALID_FILTER` coded error is unreachable for enum-invalid values — the pre-cap count query runs `status as never` BEFORE `executeBulkEmail`, so Prisma throws first → opaque generic error. Also the executor ignores `input.emailType` (always sends "custom") while the schema offers 4 types. |
| A9 | LOW | Resumed-run counters overwrite instead of accumulate — crash at 1500/2000 + Retry → the row terminally reads "Sent 500 / total 500" (EmailLog keeps the truth). |
| A10 | LOW | Selected-mode dialog count ignores in-dialog filters + the server's cancelled-default guard — "Send to 10 selected" can mail ≤8. |
| ~~A11~~ | LOW | `payment-reminder` has no `emailTypeToSlug` mapping → "Preview isn't available" for a first-class money email whose slug exists. ✅ **SHIPPED July 16 (`73dd7a29`, organizer-reported)** — the dialog's map now mirrors the server's `BULK_EMAIL_TEMPLATE_SLUGS` slug-identical set (payment-reminder + survey-invitation + the five webinar types; the webinar values are inert on CONFERENCE events, which never offer those options). |
| C10 | LOW | The retry route bypasses the 20/hr `bulk-email:org` bucket; rate-limit slots burn before Zod/precheck (20 rejected attempts lock out legitimate sends); MCP 10/hr + REST 20/hr are independent budgets (30/hr combined) — by design but undocumented. |
| C11 | LOW | A backlog tick can burst ~250 concurrent SES sends (10 parallel rows × 25-recipient batches) vs the 14/s SES rate — throttles surface as per-recipient failures that self-heal on retry, but produce spurious failureCount noise. |
| C8 | LOW (sharpened KNOWN) | The advisory-lock unlock's `false` return is silently discarded, and a wedged lock makes every tick skip at **debug** — scheduled sends stop with no alert. Given the over-alerting preference: escalate N-consecutive `skip-tick-locked` to warn. |
| ~~SIG-1~~ | LOW | **`{{organizerSignature}}` gaps** (diagnosed July 16): (a) the registration single-send route never threaded the var (literal token rendered); (b) `custom-notification` (every Custom Email send) doesn't carry the token in its default body; (c) tokens typed into the message box were never substituted (renderTemplate is single-pass over the template, not var values). | ✅ **SHIPPED July 16 (same day — owner un-deferred).** New `renderMessageValue()` in [email.ts](../src/lib/email.ts): tokens typed INTO the compose message resolve on all three senders (bulk + both single-send routes), with each key's historical escaping contract preserved ({{message}} escapes literal text — the MCP A1 flag now feeds the helper's `isHtml`; {{personalMessage}} stays raw-literal); the registration single-send route loads the sender's `User.emailSignature` and threads `organizerSignature`; compose-box hint + TEMPLATE_VARIABLES updated. (b) ~~deliberately NOT auto-appended~~ **superseded same day (owner request)**: the token now ships in **22 of 25 default templates** (html + text) — every default except payment-confirmation / refund-confirmation (pure transactional, owner exclusion) and certificate-bundle-delivery (rendered by the cert cover pipeline's own token resolver). `organizerSignature` joined `DEFAULT_RAW_HTML_KEYS`; `renderAndWrap` defaults the var to "" so automated senders (cron sequences, submission confirmations, public register) render NOTHING instead of the literal token; `sendRegistrationConfirmation` (renders via renderTemplate directly) sets its own ""; preview/test-send sample vars carry a sample signature. A coverage test pins all 25 templates' carry/omit status, so a new template can't silently miss the token. Human-triggered paths (bulk, both single-sends) render the real sender signature; threading real signatures into the reviewer/abstract-status notify helpers remains a future nicety (renders empty there today). |

**Known-deferred re-verified unchanged:** M4 (email-preview org-null collapse), M5 (count-predicate
triplication — speakers copy still missing `sessionRole`), preview rate limit, `presentationDetails`
raw HTML, the unlogged post-auth 4xx cluster (schedule lead-time 400, event-not-found 404s, the
email-templates 404/409 set), the legacy cron shim, P3 pooler advisory-lock.


### Program / agenda / sessions review (July 10, 2026) — deferred findings

A 4-angle production review of the program / agenda / sessions domain (scheduling lifecycle · RBAC &
public exposure · concurrency & integrity · drift/failure-visibility): **2 BLOCKER / 5 HIGH / 9 MED /
5 LOW**. Full report: [docs/CODE_REVIEW_PROGRAM_AGENDA.html](CODE_REVIEW_PROGRAM_AGENDA.html)
(browseable at `/admin/docs/CODE_REVIEW_PROGRAM_AGENDA.html`). **Both BLOCKERs and all 5 HIGHs fixed
the same day** (`835c49d` B1 Zoom host-URL leak to attendees + B2 recording-password leak to the
internet + M4 rate limit; `12e01d1` **session-service extraction** closing H1 PUT data-loss + H4
REST/MCP drift incl. the MCP audit gap + L2; `ce1f635` H2 orphaned billable Zoom meetings + H3 session
DELETE tells Zoom and guards the webinar anchor; `1d61af6` H5 unlogged-4xx sweep). Deferred:

- ~~**M1 — `provisionWebinar` is not idempotent under concurrency.**~~ ✅ **SHIPPED July 27, 2026**
  (webinar batch) — a `webinar.provisioningAt` sentinel is claimed atomically through the
  `updateEventSettings` row lock BEFORE anything is created: a contended claim backs off
  (`provision-already-in-progress` → 409 on the manual re-run), a lost claim retries the idempotent
  branch against the winner's session, a stale claim (>10 min, crashed provision) is reclaimable, a
  dangling `sessionId` (operator deleted the anchor) still recovers, and the sentinel is released on
  both success (function-form final write — which also stops clobbering a concurrent lobby-settings
  save) and failure. 8 tests in `__tests__/lib/webinar-provisioner.test.ts` with a STATEFUL settings
  mock so the claim mechanics run for real.
- ~~**M2 — session PUT regenerates every topic id.**~~ ✅ **SHIPPED July 16, 2026** (`bf678930`) — the
  service updates payload topics carrying an existing id in place (per-topic speakers replaced), creates
  id-less rows, deletes topics absent from the payload; foreign ids ignored (no cross-session hijack).
  Dashboard form, SessionDetailSheet, and MCP `update_session` all thread the id through.
- ~~**M3 — public `stream-status` hands the live HLS URL + `streamKey` to anyone**~~ ✅ **SHIPPED
  July 27, 2026** (webinar batch) — `streamKey` (which doubles as the RTMP **publish** credential on
  MediaMTX, i.e. stream-hijack material) is no longer returned to ANYONE (the client never used it);
  the `hlsUrl`/`hlsOriginUrl` fields are gated on auth + (org staff of the event's org OR a
  non-cancelled registration) with a 60s per-(user,event) positive micro-cache so a 5k recovery-poll
  storm doesn't hammer the pool — anonymous/unregistered callers get the bare liveness flag, which is
  all the lobby needs. The GET's DB write stays DELIBERATELY (reviewed): it fires only on a real
  probe-state transition (probe-cached), so polling harder cannot amplify it. 6 tests in
  `__tests__/api/stream-status-route.test.ts`.
- ~~**M5 — DRAFT-event exposure is still systemic**~~ ✅ **RESOLVED July 27, 2026** (via M3 + the
  eventType guard) — with `stream-status`'s payload viewer-gated, the DRAFT residual on the public
  webinar routes is a liveness boolean + non-sensitive lobby copy, both REQUIRED for the documented
  DRAFT-auto-open test flow (accepted; `zoom-join`/`presence` were already auth+registration-gated).
  `lobby-status` additionally 404s non-WEBINAR events now.
- ~~**M6 — retiming a session never re-syncs its Zoom meeting.**~~ ✅ **SHIPPED July 27, 2026**
  (webinar batch) — `session-service.updateSession` pushes a changed start/end to the linked Zoom
  meeting (`PATCH /meetings`) or webinar (`PATCH /webinars`) with the recomputed duration + event
  timezone and mirrors `ZoomMeeting.duration` locally. Failure-isolated: a Zoom outage never fails
  the session save — it surfaces as `zoomSync: "failed"` through the REST PUT + MCP `update_session`
  responses, and the dashboard agenda shows a warning toast ("Zoom still shows the old time — save
  again to retry"). Covers BOTH callers by construction (service-level). 6 tests.
- ~~**M7 — the public agenda buckets days in the VIEWER's timezone while rendering times in the EVENT's.**~~
  ✅ **SHIPPED July 16, 2026** (`15bb3e88`) — day buckets on the public agenda + the registration-page
  preview use `localDateInTz(event.timezone)`; the preview's false "renders in viewer tz" comment removed.
- ~~**M8 — the dashboard agenda ignores `event.timezone` entirely**~~ ✅ **SHIPPED July 16, 2026**
  (`15bb3e88`) — grid positioning (new `hourFractionInTz`), labels (`formatTimeInTz`), day bucketing, and
  the session form's datetime-local values (new `localDateTimeInTz` / `wallTimeInTzToDate`, DST-safe) all
  operate in the event's timezone; `SessionDetailSheet` gained a timezone prop.
- ~~**M9 — narrowing an event's dates silently orphans out-of-range sessions.**~~ ✅ **SHIPPED July 16,
  2026** (`bf678930`) — the event PUT blocks with 400 `SESSIONS_OUTSIDE_NEW_DATES` naming the offending
  sessions (owner decision: block, not warn); also fires when only the timezone moves the window.
- ~~**M10 — `sortOrder` allocated read-then-insert with no unique constraint**~~ ✅ **SHIPPED July 16,
  2026** (`bf678930`) — tracks POST + MCP `add_topic_to_session` compute max+1 inside the same
  transaction as the create (the certificate-templates pattern).
- ~~**M11 — no shared `session-enums.ts`.**~~ ✅ **SHIPPED July 16, 2026** (`d2e749b2`) — new
  [src/lib/session-enums.ts](../src/lib/session-enums.ts) (exhaustive Prisma-enum-keyed Records); the four
  re-implementations migrated (dashboard agenda incl. the raw-`MODERATOR:` tooltip, detail sheet, public
  agenda, public session page, speaker-agreement email context).
- ~~**L1** removing/replacing a session's speakers orphans their per-topic `TopicSpeaker` rows~~ ✅
  **SHIPPED July 16, 2026** (`bf678930`) — service update + MCP remove/replace clear dropped speakers'
  rows on that session's topics in the same transaction. ~~**L3** abstract→session uniqueness
  check-then-act race → opaque 500~~ ✅ **SHIPPED** (`bf678930`) — P2002 on `abstractId` maps to
  `ABSTRACT_ALREADY_ASSIGNED`. ~~**L4** session/track writes org-scope by hand + three viewer-local
  "join opens at" countdowns~~ ✅ **SHIPPED** (`15bb3e88` countdowns via `formatJoinOpens` event-TZ +
  GMT label; `bf678930`/`d2e749b2` org-scope via `buildEventAccessWhere` on sessions POST/PUT/DELETE +
  tracks POST/PUT/DELETE). **L5** — the `localDateInTz` lexical YYYY-MM-DD contract is now documented in
  event-time.ts (✅ July 16); the org-scoped public slug lookups half stays open (multi-tenant
  pre-condition, tracked in MULTI_TENANCY_IMPACT.md).


### Abstracts & reviewers review (July 10, 2026) — deferred findings

A 4-angle production review of the abstracts + reviewers domain (lifecycle · RBAC/info-leaks ·
concurrency · drift/failure-visibility): **0 BLOCKER / 9 HIGH / 11 MED / 6 LOW**. Full report with
quoted code + failure scenarios: [docs/CODE_REVIEW_ABSTRACTS_REVIEWERS.html](CODE_REVIEW_ABSTRACTS_REVIEWERS.html)
(browseable at `/admin/docs/CODE_REVIEW_ABSTRACTS_REVIEWERS.html`). **All 9 HIGHs fixed the same day**
in a 4-phase round (`97b11d4` H3 cross-org score injection + H5 empty-review route guard + H6
un-reviewable-status scoring; `fcd5932` H1 status-only-via-service + H2 create restricted to
DRAFT|SUBMITTED; `0dcf750` H4 conditional-claim status write in a tx + H5 gate-half count-scored + M4;
`314e45e` H6 remainder — DRAFT/WITHDRAWN out of the portal feed + unassignable). Deferred, each
independently shippable (anchors in the HTML doc):

- ~~**H7 — review-submission pipeline triplicated**~~ ✅ **SHIPPED July 13, 2026** — new
  `abstract-service.submitAbstractReview()` is the ONE implementation; the REST submissions POST and
  both MCP executors (`submit_abstract_review`, `admin_submit_review_on_behalf`) are thin delegations.
  The H3 org-bind now lives in the service (admin bypass computed against the event's org, self-submit
  only — never on-behalf). Drift unified on REST semantics: integer scores everywhere (MCP floats now
  rejected), `reviewNotes: ""` clears / `undefined` keeps on every path, empty payloads rejected on the
  MCP paths too (they used to upsert an all-null row), >5000-char notes rejected (MCP silently
  truncated). +16 service tests pin the contract; all 81 pre-existing route/COI/assign tests pass
  unchanged through the delegation. M10's feedback-notification re-wire now has its landing spot.
- ~~**H8 — MCP `assign_reviewer_to_abstract` silently drops `conflictFlag`**~~ ✅ **SHIPPED July 13,
  2026** — the executor now persists `conflictFlag` on create (default false) AND toggles it on the
  idempotent upsert (REST parity: role and/or COI can change independently; a same-role+same-flag
  re-call is a no-op reporting the current flag). Audited with `previousConflictFlag`; tool description
  now states the flag is enforced. pkg 0.4.17→0.4.18 (MCP clients reconnect). +4 executor tests.
- ~~**H9 + M7 — blind review is one-sided**~~ ✅ **SHIPPED July 13, 2026** — both halves: (a)
  `consolidateReviewNotes` anonymizes attribution in the author decision email (`— Reviewer N:` instead
  of names; single note stays bare); (b) the submissions GET's full per-reviewer view (identities /
  notes / per-criterion) is restricted to org STAFF (ADMIN/SUPER_ADMIN/ORGANIZER) + pool reviewers —
  MEMBER/ONSITE org-attached roles now receive the SAME anonymized shape the submitter gets (notes +
  overall aggregates, no identities, no per-criterion). +7 tests (view matrix + note format pinned).
- **M1 — decisions can rest on pre-revision reviews**: after REVISION_REQUESTED→resubmit the old
  submissions still satisfy the gate (no `submission.updatedAt` vs `abstract.submittedAt` check), and
  the portal's NEEDS_UPDATE keys on `submittedAt` so content-only edits don't flip it.
- **M2 — criteria mutable/deletable mid-round**: no sum-to-100 enforcement (the helper divides by a
  hardcoded 100), `overallScore` computed with then-current weights and never recomputed (mixed bases
  averaged into the decision mean), delete leaves orphaned `criteriaScores` JSON keys + hard-rejects a
  reviewer mid-form. Fix: warn/refuse weight-sum ≠ 100; refuse delete when submissions reference the id.
- **M3 — CFP deadline gates only public registration**, not abstract create/submit/resubmit
  (`allowAbstractSubmissions` + `abstractDeadline` never checked in the abstracts POST/PUT).
- **M5 — abstract create has no double-submit defense** (no unique on (eventId, speakerId, title), no
  dedup) → duplicate abstracts + duplicate confirmation/admin emails on a double-click.
- **M6 — the PUT status-branch's second field write bypasses the optimistic lock** and is non-atomic
  with the service call (a stale field write clobbers a concurrent edit with no 409; a field-write
  failure returns a 500 claiming nothing succeeded when the decision + email already fired).
- **M9 — in-app agent: 5 abstract executors undiscoverable** (wired + MCP-registered but absent from
  `ABSTRACT_TOOL_DEFINITIONS`) + the `update_abstract_status` def advertises a `reviewNotes` param the
  executor discards and omits `force`.
- **M10 — feedback-notification path vanished in Sprint B**: `feedbackOnly` is dead (no caller), and
  the "reviewer submitted notes/score" events call no notification helper — the speaker "Reviewer
  Feedback Received" email is unreachable and admins are no longer pinged on a review. CLAUDE.md still
  advertises the feature. Decide: re-wire from the (H7) submission service, or delete + correct the doc.
- **M11 — silent 4xx sweep**: ~20 unlogged rejection paths (PUT guards, submissions 403/400s,
  reviewers + review-criteria 404s, abstracts POST 403/404s). Same class fixed for payments (M12);
  one logging pass.
- **L1** managementToken generated + returned but never consumed (latent plaintext secret; strip from
  responses). **L2** pool reviewers see co-reviewers' identities/emails/scores (anchoring risk).
  **L3–L5** find-then-create → P2002-mapped-to-500 trio (reviewer-user create, submitter signup,
  reviewer assign) + the pool-add stranding window. **L6** doc drift — CLAUDE.md June-10 entry still
  says "the COI flag is advisory in v1" after June-26 enforcement (+ MCP create_review_criterion
  misses the 200-char name cap).

### Payments / refunds / credit-notes review (July 10, 2026) — deferred findings

A 4-angle production review of the money domain (money-flow lifecycle · concurrency &
idempotency · RBAC/security · drift/failure-visibility). Full report with quoted code +
failure scenarios: [docs/CODE_REVIEW_PAYMENTS_REFUNDS.html](CODE_REVIEW_PAYMENTS_REFUNDS.html)
(browseable at `/admin/docs/CODE_REVIEW_PAYMENTS_REFUNDS.html`). **The BLOCKER (B1
sponsor-paid double-collection) + all 11 HIGHs were fixed the same day** in an 8-phase
round (`4cffd0a` charging gates, `b490392` charge-level webhook idempotency, `b579bbe`
RefundAttempt crash-safety + sweep, `1191b25` multi-payment allocation +
`Payment.refundedAmount`, `c480834` invoice IDOR + ONSITE finance scoping, `da2531c`
paymentStatus/invoice-status write subsets (MCP 0.4.16 — clients reconnect), `48e7397`
Dashboard-refund parity, `fa96114` manual-capture truthfulness). M3, M4, M6, M11 and
the old deferred "L2 silent webhook-CN-cap-rejection" were closed in the same round.
Two new migrations (both additive/idempotent/blue-green-safe): `20260710120000_add_refund_attempt`
+ `20260710130000_add_payment_refunded_amount` (with backfill).

Deferred (each independently shippable; report anchors in the HTML doc):

- ~~**M1 — post-payment document minting is check-then-act**~~ — **SHIPPED July 10
  (`f6a9ff8`)**: createPaidInvoice + createPaidReceipt take the `SELECT … FOR UPDATE`
  registration-row lock with the existence checks inside the locked tx. (The manual
  recovery branch's non-locking `payment.count` remains a micro-edge — two concurrent
  RECOVERY clicks on a hand-flipped PAID reg — tracked as L4 below.)
- ~~**M2 — `cancelRegistration` seat/promo transition uses a pre-refund snapshot**~~ —
  **SHIPPED July 10 (`a4d5141`)**: the cancel tx re-reads the seat-relevant fields inside
  the transaction and transitions from those.
- ~~**M5 — PAID invoice totals come from CURRENT pricing, not the captured Payment**~~ —
  **SHIPPED July 10 (`f6a9ff8`)**: `capturedTotal` (the actual `Payment.amount`) threads
  through `issuePaidRegistrationDocuments` into both creates; divergence >1¢ scales the
  components + reconciles tax (CN pattern), warn-logged; the promote path re-totals stale
  SENT figures.
- ~~**M7 — refund + cancel endpoints have no rate limit, and refund omits `denyFinance`**~~ —
  **SHIPPED July 10 (`a4d5141`)**: refund gains `denyFinance`; both gain 60/hr/user limits.
- ~~**M8 — webhook doesn't compare `session.amount_total` to the amount currently owed**~~ —
  **SHIPPED July 10 (`a4d5141`)**: `stripe-webhook:paid-amount-diverges-from-owed` warn.
- ~~**M9 — `calcInvoicePricing` is a fourth, unrounded totals implementation + three
  divergent `round2` copies**~~ — **SHIPPED July 10 (`c13c86a`)**: delegates to
  `computeRegistrationFinancials`; `round2` exported from registration-financials, local
  copies removed everywhere.
- ~~**M10 — invoice/CN PDFs recompute tax from `taxRate` instead of printing the stored
  figures**~~ — **SHIPPED July 10 (`c13c86a`)**: invoice/CN/receipt PDFs print the stored
  `taxAmount`/`total` (quote keeps the recompute — no stored row). The zero-decimal-currency
  nit in CN math remains open (L5 below).
- ~~**M12 — silent 4xx sweep**~~ — **SHIPPED July 10 (`678cef5`)**: `denyReviewer`/`denyFinance`
  now log inside the guards (no call site can forget); all payment-service rejection codes,
  the refund/credit-notes/cancel route boundaries, and the invoice/quote 401/404 paths log
  at warn with user + role + code.
- ~~**L1 — public document route serves SENT over PAID**~~ — **SHIPPED July 10
  (`a4d5141`)**: picks PAID first (newest), else newest non-CANCELLED; CANCELLED-only falls
  through to the quote.
- ~~**L2 — registrant portal hand-rolls discount/tax/total client-side**~~ — **SHIPPED
  July 10 (`a4d5141`)**: the portal renders from `computeRegistrationFinancials`.
- ~~**L3 — doc drift: MEMBER finance-capable since June 17**~~ — **SHIPPED July 10
  (`aedac06`)**: CLAUDE.md RBAC section corrected. (Product re-confirmation of MEMBER
  finance visibility still worth a nod from the owner.)
- ~~**H2 sub-item — cancel should expire open Stripe checkout sessions**~~ — **SHIPPED
  July 10**: new `Registration.stripeCheckoutSessionId` (additive migration
  `20260710150000`) stored at checkout-create, cleared on completion/expiry; the
  never-throwing `expireOpenCheckoutSessionOnCancel()` helper
  ([src/lib/checkout-session-cleanup.ts](../src/lib/checkout-session-cleanup.ts)) is called
  post-commit by ALL four cancel paths (cancel service, REST PUT flip, MCP single + bulk).
- ~~**L4 (new)** — manual-capture RECOVERY branch (PAID-with-no-Payment-row) still guards
  with a non-locking `tx.payment.count`; two concurrent recovery clicks can double-insert.~~
  ✅ **SHIPPED July 16 (`a461420e`)** — the recovery branch takes the registration-row
  `FOR UPDATE` lock before its payment-count race check (createCreditNote pattern).
- **L5 (new)** — credit-note/refund math doesn't consult `isZeroDecimalCurrency` (a JPY
  CN can carry fractional components). Cosmetic until a zero-decimal-currency event exists.

### Registrations & speakers review (July 10, 2026) — deferred findings

A 4-angle production review of the registrations + speakers + companion-registration
domain (lifecycle · facets · security · duplication/logging). Full report with quoted
code + failure scenarios: [docs/CODE_REVIEW_REGISTRATIONS_SPEAKERS.html](CODE_REVIEW_REGISTRATIONS_SPEAKERS.html)
(browseable at `/admin/docs`). **All 9 HIGHs fixed July 10** in an 8-phase remediation
round (`a1641fe` activity-route IDOR, `c5e56cd` CSV formula injection, `f910e41`
companion-CANCELLED link + registration→speaker email cascade, `47644cc` MCP tag sync,
`dafef1d` promo usedCount lifecycle, `34ad041` registration PUT atomicity, `5cd8a1f`
bulk-type repricing, + the check-in unification onto `src/lib/check-in.ts` — shared
gate/commit for both REST handlers + MCP, pkg 0.4.15). The mediums/lows below are
deferred and independently shippable. Suggested order:
~~M4 first~~ (M4 turned out to be a stale finding — already fixed by `1191b25`, see its row), then
the MCP-parity cluster (M7/M8/M9/L4), then logging hygiene (M12/M13), then the
`updateRegistration()` service extraction (#5 below in the cross-caller section) which stops
the drift class from regenerating.

- ~~**M1 — MCP registration writes scope by org, not the tool's `eventId`**~~ ✅ **SHIPPED July 13 (`a0b427f`)** — the `updateRegistration()` service extraction binds the lookup to `{id, eventId}`; both callers delegate. (The bulk-status executor's org-scope remains with M10.)
- **M2 — companion create race** (`speaker-companion.ts:100-124`). Check-then-create, no uniqueness backstop; two racing calls mint an orphaned CONFIRMED faculty reg with a live entry barcode. Fix shape: partial unique index on `(eventId, attendee-email) WHERE createdSource='SPEAKER_COMPANION'` or advisory lock.
- **M3 — deleting a companion registration silently strips the speaker's facet** (registration DELETE has no `SPEAKER_COMPANION` guard; `sourceRegistrationId` SetNulls; nothing recreates). Fix: warn/confirm on companion rows + log the detach.
- ~~**M4 — refund routes the whole balance through the newest PAID payment only**~~ — **STALE FINDING (verified July 11)**: already fixed by the payments round's `1191b25` multi-payment allocation — `refundRegistration` now slices across ALL settled payments (Stripe charges first, each slice capped at its charge's own remaining via `Payment.refundedAmount`, manual remainder recorded). This row and the payments-review H6 described the same defect; the fix landed under H6.
- **M5 — seat/promo deltas computed from pre-transaction snapshots** (`payment-service.ts:421→484` — the gap contains the Stripe network call; also MCP bulk + bulk-type). Concurrent mode/type change in the window → double release. Fix: re-read the row inside the tx and compute `prev` from that. (Seats dormant; promo live.)
- ~~**M6 — CSV import claims a seat for rows imported as CANCELLED**~~ ✅ **CLOSED July 24, 2026** (Option B review MED-1): the claim block now skips CANCELLED rows entirely (both `soldCount` and the new `Event.seatCount`), mirroring `holdsSeat`/`holdsEventSeat`.
- ~~**M7 — MCP sponsor-gate drift**~~ ✅ **SHIPPED July 13 (`a0b427f`)** — the shared service enforces the INCLUSIVE↔sponsor invariant change-scoped for both callers.
- ~~**M8 — MCP `create_registrations_bulk` drift (4 behaviours)**~~ ✅ **SHIPPED July 13 (`6f5f6e9`)** — paid→UNASSIGNED / free→COMPLIMENTARY defaults, CANCELLED-excluding dup check, `requiresApproval`→PENDING, per-row sales-window enforcement, and money-owed rows now get the confirmation + quote email via the shared `sendRegistrationConfirmationEmail()` helper (single-create path refactored onto it — no third copy).
- ~~**M9 — MCP `create_speakers_bulk` skips `syncToContact` and drops fields**~~ ✅ **SHIPPED July 13 (`6f5f6e9`)** — all dropped fields persisted (+ `registrationType`, so companions inherit the profession), per-row contact-store sync, INVALID_ROLE validation. The speakers **CSV import** contact-sync half remains open.
- **M10 — `bulk_update_registration_status` is a 4th hand-written cancel/reactivate copy** (~90 lines, two near-identical claim blocks) — same as pre-existing cross-caller #6.
- **M11 — create-time seat claim hand-rolled in 3 places** instead of `claimSeat` (registration-service, MCP bulk create, public register).
- ~~**M12 — REST boundaries return service rejections as unlogged 4xxs**~~ ✅ **SHIPPED July 16 (`f985a747`)** — registrations POST + speakers POST log every service rejection (warn; UNKNOWN at error) with user + code + status; the public register route logs tier-not-found / sales-window / sold-out AND the sentinel-mapped business 400s (ALREADY_REGISTERED, SOLD_OUT, all four promo rejections) at warn with the event slug.
- ~~**M13 — five REST sites bare-`await` `db.auditLog.create()` after the commit**~~ ✅ **SHIPPED July 16 (`f985a747`)** — registration DELETE, speaker DELETE, and the speaker single-send EMAIL_SENT audit writes are fire-and-forget with a logged catch (the check-in pair + registration/speaker PUTs were already fixed in the July-10/13 rounds; a repo-wide sweep of the ~18 remaining bare-await sites in OTHER domains — hotels/tracks/sessions/org — remains open).
- **L1 — speakers list GET returns full faculty PII (email/phone/bio) to SUBMITTER/REGISTRANT sessions** attached to the event — broader than the abstracts-only role needs; consider a reduced projection.
- **L2 — speaker DELETE cleans up the companion outside the transaction** — a blip leaves an ownerless CONFIRMED faculty reg with a valid barcode; wrap the pair in one tx (failure-isolation is right for create, not delete).
- ~~**L3 — `cancelRegistration` lost-race returns success + writes an audit row for a cancel it didn't perform**~~ ✅ **SHIPPED July 16 (`a461420e`)** — the cancel tx returns a `claimed` flag; the loser warn-logs `cancel:lost-race` and returns ok WITHOUT the audit row (still idempotent).
- ~~**L4 — empty-string→null normalization drift**~~ ✅ **SHIPPED July 13 (`a0b427f`)** for registrations — the shared service collapses `""`→null on every path; the `updateSpeaker` half folds into that future extraction.

### Multi-certificate-per-email (bundles) — deferred review findings

The 6-phase cert-bundling feature (one email carries every cert a person earns —
Issue tab multi-select, Communications bulk-email "certificate" type, survey
auto-issue bundles, resend-all-in-one-email) shipped with an 8-angle independent
review. Blockers + highs (run-wedge P2002, cross-run bundle theft, event-wide run
guard, auto partial-failure stranding, resend email anchor, EmailLog attribution)
were **fixed in-band**. Deferred (medium/low, each independently shippable):

- **M7 — bulk cert "Email All" counts non-tag-holders as failures.** An unfiltered
  send with one `committee` template on a 500-reg event reports 30 success / 470
  "failures" ("No selected certificate applies") in the ScheduledEmail row + admin
  notification, though everything worked as designed. Fix: count zero-tag-match
  recipients as SKIPPED (new counter or excluded from `total`), keep the per-recipient
  detail at debug/info. ([src/lib/certificates/bulk-issue.ts](../src/lib/certificates/bulk-issue.ts))
- **M8 — legacy 1:1 `issueRunItem` readers miss bundle certs #2..N.** The auto-issue
  analytics `certsAutoIssued` count, the issued-list card's "sent …" timestamp, and
  the single-cert resend route's cover-email-snapshot lookup all read the legacy
  `item.issuedCertificateId` 1:1 relation; non-primary bundle certs show as
  never-sent / fall back to the default cover. Fix: read via `issueRunItemId`
  (provenance) OR the deterministic (templateIds × facets) rule the worker send
  phase now uses.
- **M9 — cover-email semantics drift.** (a) The bulk dialog's "Message (optional)"
  REPLACES the whole cover body (plain-text newlines not converted, `{{certificateList}}`
  lost) though the label reads additive; (b) resend-bundle's 1-cert case uses the
  system default instead of the template's saved cover email (bulk + issue paths keep
  it); (c) the single-vs-multi default cascade is hand-copied in bulk-issue /
  worker fallback / page dialog prefill instead of one `defaultCoverEmailFor` call —
  and bulk keys on per-recipient cert count while the worker keys on run-level
  template count.
- **L — cleanup batch.** Person-linking email match is case-insensitive in
  `eligibleForTemplates` but case-sensitive in `resolveLinked*` (same person merged
  at issue, split at resend — extract one shared predicate); 4 near-identical
  title-prefix name formatters (`formatRecipientName` / auto-issue + eligibility
  `formatName` / `formatPersonName`); the worker's dead `templateIds` fallback + the
  retained ~250-line legacy render pipeline duplicate `findOrIssueCertificate`'s
  domain op (delete once pre-deploy in-flight runs drain); `{{certificateList}}`
  resolves raw HTML in a SUBJECT if an operator puts it there (spec says body-only —
  enforce or strip); per-recipient facet/tag queries in `bulk-issue.resolvePersonFacets`
  and per-cert `loadRecipient`/`loadEventContext` in `renderAndUpload` could be batched
  (perf headroom for 500+ recipient sends); `run.type` is a lossy "primary category"
  for mixed bundles (derive display category from `templateIds` if analytics ever
  group by type).

### Dinner RSVP (shipped) — backlog / deferred items

Dinner RSVP shipped P1→P3 + a first-class email template with preview, then an
adversarial review (no BLOCKER/HIGH; M2 + M3 fixed). See
[docs/RSVP.md](RSVP.md). Deferred / conscious-accept items:

- **Auto-reminder cron (P3c) — deliberately NOT built** (owner decision, July 8).
  The manual **"Remind pending"** button covers it. Revisit only if an event needs
  hands-off reminders — would need a `RsvpInvite.lastReminderAt` field + a worker
  job + a trigger-timing decision (e.g. X hours before each dinner's deadline).
- **Scheduled send** — the invitation send is direct (per-recipient, immediate),
  not routed through the Scheduled Emails queue, so there's no "schedule for later."
  Add by wiring the send through `ScheduledEmail` if organizers want to pre-schedule
  the wave.
- **L1 (accepted-as-is)** — the organizer's `personalMessage` is rendered as raw HTML
  (in `rawHtmlKeys`), consistent with bulk-email / speaker-email (trusted,
  ADMIN/ORGANIZER-only; no invitee-controlled value hits an unescaped sink). It's a
  plain `<textarea>` (not Tiptap), so multi-line notes currently collapse. Optional
  hardening: `escapeHtml` + `nl2br` the plain-text message.
- ~~**L2 (accepted-as-is)** — the roster GET is org-scoped but not role-narrowed …~~
  **SUPERSEDED**: the Survey/RSVP review's **H2 fix** locked the roster GET down
  (`denyReviewer` + `buildEventAccessWhere` — MEMBER/ONSITE/REGISTRANT 403), and
  Round 2 extended the same policy to `GET /dinners` (M4) and the in-app agent's
  `list_dinner_rsvps` (M5, `ROSTER_PII_AGENT_TOOLS`).
- **MCP write tools** — only the read tool `list_dinner_rsvps` exists; creating dinners
  / adding invitees / sending stays in the organizer UI. Add write tools if agent-driven
  RSVP management is wanted.

**Round 2 remaining LOWs (July 16, 2026 — [docs/CODE_REVIEW_DINNER_RSVP_R2.html](CODE_REVIEW_DINNER_RSVP_R2.html);
all 12 MEDs + 7 LOW riders shipped same-day in 4 batches `2716baf7`/`3966a6d4`/`c54addef`/`e41d4692`):**

- **L3** — rate-limit buckets on the three organizer routes are consumed BEFORE the
  event-ownership check, so any staff user can burn another event's 10/hr send budget
  with 404ing posts. Same-team nuisance today; DoS-shaped under multi-tenancy. Key the
  bucket on `${eventId}:${userId}` or move the check after the event lookup.
- **L4** — embedded CRLF survives into the email subject + recipient display name
  (mitigated by structured provider APIs) — fold into the existing "To-header CRLF" item.
- **L5** — the invitation HTML (containing the live RSVP token twice) is stored in
  `EmailLog.htmlBody` for 180 days by default. Audience currently matches the roster
  GET's; if email-log-body access is ever widened, pass `storeBody: false` here.
- **L6** — console TZ race: `dinnerTz` falls back to Dubai while `useEvent` is in
  flight; a dialog opened pre-resolve and saved post-resolve shifts `dinnerAt` by the
  offset delta. Capture the tz at dialog-open into form state.
- **L8** — `isActive` is honored everywhere server-side but unreachable from the
  console (no toggle) — add the toggle or note it as API-only.
- **L10** — CSV export columns are keyed by dinner NAME; duplicate names collide.
- **L12** — no rate limit on dinner PUT/DELETE + invite DELETE (the header comment
  over-claims "writes are rate-limited").
- **L14** — the CSV export is a bare `<a href>`; an expired session navigates to raw
  401 JSON (the quote.json class) — fetch-then-blob like the invoice buttons.

### Per-event ONSITE staff (shipped) — deferred review follow-ups

Per-event ONSITE registration-desk staff shipped (`893d3b3`) + the adversarial-
review BLOCKER fix (`93deed7`, cross-event isolation on the 5 desk routes). See
[docs/ONSITE_PER_EVENT_PLAN.md](ONSITE_PER_EVENT_PLAN.md). Deferred, non-blocking
review findings (BLOCKER already fixed; these are HIGH-cosmetic / MED / LOW):

- **H1 (cosmetic post-fix)** — the middleware confines ONSITE to
  `/registrations*`/`/check-in*` but not to *assigned* events. Now that the API
  404s an unassigned event (B1–B4 fix), navigating there loads an empty shell
  instead of redirecting. Fix: make the registrations page server component 404
  when `buildEventAccessWhere(user, eventId)` returns nothing, so the UI matches
  the API. **Not a security issue** — the API is the authoritative gate and it's
  closed.
- **M1** — deleting an ONSITE account via `DELETE /api/organization/users/[userId]`
  leaves stale ids in every event's `onsiteUserIds` (cosmetic; cuids aren't
  reused; the Settings-tab delete already strips-first, but a direct API call
  doesn't). Fix: on ONSITE account delete, sweep `onsiteUserIds` org-wide.
- **M2** — ORGANIZER (not just ADMIN) can assign existing ONSITE users to events
  (creating the account is ADMIN-only). Confirm intended. The create+assign UI
  flow (POST users → N× POST assign) has no partial-failure rollback — surfaces a
  warning toast but leaves an unassigned account on partial failure.
- **L1/L2** — `updateUserSchema` role enum omits ONSITE/MEMBER (can't PUT-change
  to ONSITE, only invite/promote); org onsite-staff GET over-fetches full
  `settings` JSON per event to read one array.

## Previous Release — June 30, 2026

### Scheduled email — "one-shot, late-inclusive" + fixed `recipientIds` overlook

- **Behavior:** a scheduled email now reliably reaches people who register *after* it is scheduled. Filter-based scheduled sends already re-resolved recipients at fire time; this makes that the explicit, recommended default and closes the gap where a row-selected schedule froze the audience.
- **Overlook fixed:** the schedule-create route (`POST /api/events/[eventId]/emails/schedule`) **parsed `recipientIds` but never persisted it** — only the immediate-send route did. So every scheduled send silently fell back to filter-based, and a "schedule to these N ticked rows" actually fanned out to **everyone matching the filters** at fire time (often *all* registrations when no filter bar was active) — an over-send risk on a live system. Now the route writes `recipientIds` (and exposes it on GET).
- **UX:** `src/components/bulk-email-dialog.tsx` — when scheduling from a row selection, an explicit choice (default **"Everyone matching the current filters at send time"** = late-inclusive, drops the ids; alt **"Only the N selected (fixed list)"**). "Email All" schedules show a "✓ includes new registrations" note. `scheduled-emails-list.tsx` labels each row **"matching at send time"** vs **"N fixed"**. "Send now" unchanged.
- **No schema/migration** (`ScheduledEmail.recipientIds` already existed). New test `__tests__/api/scheduled-email-create.test.ts`. Full design in [docs/SCHEDULED_EMAILS.md](SCHEDULED_EMAILS.md) §4; user guide `public/user-guide.html` §9.

---

## Previous Release — June 29, 2026

### Communications filters + Activity edit-history + public SEO + Add-form parity + faculty data fix

- **Bulk-email audience filters (registrations).** "Send Bulk Email" dialog (registrations-list "Email All" + Communications page) gained in-dialog **multi-select** filters in a collapsible "Filter recipients" section: Payment status + **Registration type** (`ticketTypeIds`, `in`) + **Badge type** (`badgeTypes`, `in`) + **Tags** (`tagsInclude`, `hasSome`). OR-within-field / AND-across; empty = no restriction. Wider 4xl dialog, 3-up layout, "or"-joined recap, footnotes. Fixed a real bug: the list's "Filter by tag" was never passed to Email All (silently ignored). Backend `src/lib/bulk-email.ts`; UI `src/components/bulk-email-dialog.tsx`. Count==send preserved. Adversarially reviewed (0 blocker/0 high).
- **"Exclude faculty / speakers" toggle + single filter surface.** One-click `excludeFaculty` checkbox (registrations `where` spreads `EXCLUDE_FACULTY_WHERE` = `NOT ticketType.isFaculty`) → email delegates only. The Communications page's duplicate single-select registration Advanced-filters block was **removed** — the dialog is now the single registration-filter surface (Speakers card keeps its own filters). Plus a cerulean color pass + an Email-Type trigger height fix (same-variant override of the base `data-[size=default]:h-9`).
- **Activity edit-history diffs.** Registration + speaker Activity timeline now renders field-level before→after diffs from `AuditLog.changes` (incl. nested attendee), finance-redacted for non-finance roles (`src/lib/activity-feed.ts`). **Dedup follow-on:** shared `ActivityItem`/`ActivityFieldDiff` types extracted to a client-safe `src/lib/activity-feed-types.ts` (was declared in both the lib + the card); and the two *global* audit feeds (`components/activity-feed.tsx` + `(dashboard)/activity/global-activity-feed.tsx`) now share `src/components/activity/audit-log-display.ts` (icon/colour maps + `describeAuditAction`/`auditActorLabel`) instead of byte-identical copies — the components stay separate (not merged).
- **Public SEO metadata.** Per-event OpenGraph/Twitter + per-section titles on `/e/[slug]/*` via server `layout.tsx` + `buildEventMetadata` (`src/lib/public-event-metadata.ts`). **Follow-up:** slug lookups are org-unscoped — add `organizationId` when multi-tenant lands (`docs/MULTI_TENANCY_IMPACT.md`).
- **Add Registration ↔ Add Speaker parity.** Both forms share one personal section via `PersonFormFields` (speaker form was dropping Phone). Frontend-only.
- **Faculty registration-type correction (prod backfill, audited).** 33 legacy companion attendees with `registrationType="Faculty"` → 3 restored to the speaker's profession, **30 defaulted to "Physician"**. Faculty designation (`badgeType` + `isFaculty` ticket type) untouched; live companion-creation path unchanged. Review the defaulted set via Badge=Faculty + Type=Physician.
- **Speaker phone/additionalEmail enrichment (prod backfill, audited, enrich-only).** Fills blanks from the counterpart registration's attendee; 1 row enriched.
- **scheduled-email 0-recipient → benign skip** (terminal SENT/0, info log; not a paging FAILED). Smaller: removed confirmation-page "Back to Event" button, deleted orphaned `docker/Dockerfile`, sidebar `w-64→w-56`.

**Deferred follow-ups:** tag-value-**exclude** (skip a specific tag) + attendance-mode bulk-email filters (the "exclude faculty/speakers" exclude is shipped); a "Faculty vs delegate" review tile; per-recipient deselect in the bulk dialog; SEO `noindex` on transactional public pages (login/confirmation) + editorial meta-title override.

## Current Release — April 22, 2026

### Services Refactor (Phases 0 + 1 + 2a + 2b shipped; 2c deferred into Phase 3)

Shared domain logic moved out of route handlers into a new `src/services/` layer so REST routes, MCP agent tools, and the upcoming external API can all share one implementation per domain. This eliminates silent side-effect drift between entry points — the class of bug that caused paid registrations created via the Claude agent to miss their confirmation emails before the fix.

- **Phase 0 — MCP parity fixes (shipped).** Confirmed drift patched directly in the MCP tools: paid `create_registration` now fires the confirmation email + quote PDF, defaults `paymentStatus` to `UNASSIGNED` (paid) / `COMPLIMENTARY` (free), atomically increments `soldCount`, generates `qrCode`, enforces sales-window + `requiresApproval`, syncs to Contact store, writes audit log, notifies admins. Same treatment for `create_speaker`. Bulk variants get atomic increments, `qrCode` generation, and a single batched admin notification per call.
- **Phase 1 — Foundation (shipped).** `accommodation-service.ts` centralizes the atomic overbooking guard previously duplicated across REST + MCP. Conventions locked in (errors-as-values, typed-Date inputs, caller-identity via `source`, service-owned side effects). `src/services/README.md` documents the full pattern for future extractions.
- **Phase 2a — Abstract (shipped).** `abstract-service.ts` centralizes the `requiredReviewCount` gate, WITHDRAWN terminal-state guard (REST tightening), and reviewer notification fan-out with isolated failure handling.
- **Phase 2b — Speaker (shipped).** `speaker-service.ts` centralizes single-create speaker logic. Empty-string field normalization as safety net for future direct-to-service callers.
- **Phase 2c — Registration (deferred into Phase 3).** Originally planned as the third Phase-2 extraction. Phase 0's in-place patches already eliminated the confirmed drift bugs, so the remaining value is future-facing. The extraction is better done alongside the external public REST API (Phase 3) so the service shape is informed by a real third caller.

### Invoice & PDF Polish (April 22)

Companion fixes discovered during paid-registration testing:

- **Receipt PDF attachment email now fires after payment.** `createReceipt` / `createInvoice` / `createCreditNote` used to throw on missing `event.code`, silently killing the Stripe webhook's fire-and-forget invoice creation. Now reuses the shared `deriveEventCode()` helper + fire-and-forget backfill, so legacy events without a code still get proper invoice numbering.
- **"Confirmation Number" terminology unified.** Three registrant-facing emails (registration / payment / refund) now all use "Registration #" with the same padded serial — no more two different values under the same label. Payment email adds a distinct "Payment Reference" row with the Stripe PaymentIntent id.
- **"View Invoice" button is honest.** When no Invoice row exists, button now says "Download Quote" (what you actually get) instead of "Invoice".
- **Quote PDF right-side box widened.** Billing email/phone no longer wrap + collide. Fix applies to all four PDF types (Quote, Invoice, Receipt, Credit Note) via the shared layout helpers.

---

## Previous Release — April 2, 2026

The following features shipped in the most recent release:

**Event-Scoped Media Library**
Organizers can upload and manage images per event, accessible from the event sidebar under Tools. Images can be inserted directly into email templates.

**Refund Processing (Stripe + offline)**
Admins can issue full refunds from the registration detail panel for **both** Stripe and offline (cash / bank-transfer / card-onsite) payments. Stripe payments are reversed automatically via the Stripe API; offline payments are returned to the attendee out-of-band and the system just records the reversal. Either way it marks the registration Refunded, flips the payment record, sends a refund confirmation email, and issues a branded credit-note PDF. Refunds initiated directly in the Stripe Dashboard are handled via webhook. _(Manual/offline refund path + branded credit note shipped July 7, 2026.)_

**Abstract System Expansion**
- Added Video and Workshop as presentation types
- Submitters can now withdraw their abstracts
- Reviewers can recommend a format (Oral / Poster / Neither)
- Organizers can configure event-specific abstract themes
- Weighted review criteria with automatic score calculation

**MEMBER Role**
A new read-only role for stakeholders who need dashboard visibility without write access.

---

## Planned Future Features

The following items are candidates for the next development phases. Priorities can be adjusted based on business needs.

### Billing payers — inline-entry follow-ups (June 29, 2026)

Shipped: event-level **inline payer create** from the registration Charge-to picker (full-page Add Registration form) with org-level consolidation — `findOrCreateBillingAccount()` (exact-name reuse; near-duplicate → create + flag `needsReview`), event-scoped `POST /api/events/[eventId]/billing-accounts` (find-or-create + auto-attach junction), reusable `AddPayerDialog` + `useCreateAndAttachBillingAccount`. The reusable dialog makes these follow-ups cheap:

- ~~**Inline create on the detail-sheet reassign picker**~~ ✅ **SHIPPED July 16 (`6f772e07`)** — "+ Add a new payer" under the Charge-to Select, same `AddPayerDialog` + org-level find-or-create, auto-selects the created payer. Still open: the **quick-add registration dialog** (has no payer picker at all — needs the picker first, like its pre-existing pricingTier/sponsor gap).
- ~~**Admin merge UI for `needsReview` payers**~~ ✅ **SHIPPED July 16 (`6f772e07`)** — new `mergeBillingAccounts()` service (one tx: re-point `Registration.billingAccountId` + `EventBillingAccount` junctions — overlapping attachments dropped, not duplicated — delete the duplicate, clear `needsReview`; MERGE audit row with moved counts), `POST /api/billing-accounts/[id]/merge` (denyReviewer+denyFinance, org-bound both ids, 30/hr), per-row Merge action + survivor-picker dialog in Settings → Billing. +3 tests.
- **Optional niceties** *(S)* — ~~a "Payer" column on the registrations list/CSV~~ ✅ **SHIPPED July 16 (`6f772e07`)** (badge column + CSV "Payer"; finance-redacted server-side). Still open: a payer *filter* on the list; `needsReview` count badge in Settings → Billing; public-registration "who pays" step (schema/route already carry the fields).

### Promo-on-existing-registration — deferred review findings (July 1, 2026)

Adversarial review of the "apply/remove a promo code against an existing registration" feature returned **fix-then-ship, 0 blockers**. HIGH #1 (the "Free registration" price-resolution bug — `originalPrice` stamping) and HIGH #2 (the per-email TOCTOU race — `SELECT … FOR UPDATE` row lock) were **fixed + shipped**. The rest were deferred by product decision, all independently shippable:

- ~~**MEDIUM — 100%-off code strands the registrant's own Remove button.**~~ ✅ **SHIPPED July 16 (`8757020d`)** — the event-scoped `/my-registration` confirmed card renders "Promo code X applied — Remove" whenever a promo zeroed the price on a still-outstanding reg (true COMPLIMENTARY / PAID / sponsored / refunded never show it).
- ~~**MEDIUM — fragile `replaced` flag.**~~ ✅ **SHIPPED July 16 (`8757020d`)** — the flag is set by the branch that actually releases the old code.
- ~~**LOW — `discountValue` sign/cap not validated at apply.**~~ ✅ **SHIPPED July 16 (`8757020d`)** — both apply paths (promo-code-service + public register) clamp: discount floored at 0 (never a surcharge), PERCENTAGE capped at 100. MCP `update_promo_code` now validates the EFFECTIVE type/value pair (REST parity; catches flip-type-to-PERCENTAGE-with-stored-500 too). +2 tests.
- ~~**LOW — register-route promo ordering.**~~ ✅ **SHIPPED July 16 (`8757020d`)** — the per-email check runs BEFORE the `usedCount` increment.
- **Product call — MEMBER sees the applied promo *code*.** `promoCode`/`promoCodeId` aren't in `FINANCIAL_KEYS`, so the read-only MEMBER role sees the code + that a discount exists (the *amount* is redacted). Inconsistent with the sponsor/billing-account redaction posture. Decide whether to add them to `FINANCIAL_KEYS`.
- **Coverage — unstamped `originalPrice` create paths (2 remaining).** HIGH #1 stamps `Registration.originalPrice` at the public-register, registration-service, speaker-companion, and MCP-bulk create paths. **`import-contacts` now stamps it too** (July 2, `fa36ba7` — with the new pricing-tier prompt: tier price, else base price). Still unstamped: the **CSV import** and **EventsAir import** paths — new rows there get null `originalPrice` and rely on the read-fallback (correct for tier'd/flat rows; the one edge left is a *new* VIRTUAL reg created via CSV, which would fall back to the in-person price). No backfill was run (forward-looking fix), so pre-July-1 rows also rely on the fallback until re-created.

### Data-loss audit — residual follow-ups (June 29, 2026)

From the concurrency/data-loss sweep (most fixes shipped: contact-sync + EventsAir import enrich-only, MCP accommodation atomic re-book, bulk-type + import-contacts oversell guards, and the `updateEventSettings`/`updateOrganizationSettings` atomic settings helper). Two review-flagged residuals, both LOW/MED real-world risk (admin single-actor flows), left as tracked follow-ups so the settings-migration commit didn't balloon:

- **MED — cross-field atomicity in the split settings PUTs.** `event PUT`, `org PUT`, and the cert-settings routes (REST + MCP) now write the `settings` blob via the atomic helper and the **scalar columns** (name/dates/cmeHours/etc.) via a separate `db.*.update` — two sequential writes. A crash/error *between* them leaves a partial update (settings persisted, scalars not, or vice-versa); the original single-`update` was atomic across both. Fix: give the helper an optional `tx` param and wrap the scalar update + settings merge in one `$transaction` per caller (settings-merge first so the scalar update returns the merged row for the response). Low risk (admin single-actor; window is a crash between two awaits).
- **LOW — `settings.webinar` sub-key last-write-wins.** The webinar PUT / provisioner / MCP webinar tools read `settings.webinar`, spread a sub-patch, and write the whole `webinar` key via the object-form helper. Cross-*top-level*-key clobber is fixed, but two concurrent edits to *different sub-keys of `webinar`* (e.g. `lobbyMessage` vs `viewingMode`) still lose one. Fix: use the helper's function-form to read `cur.webinar` inside the lock and merge there. Pre-existing; concurrent webinar-settings edits are unlikely.

### Reviewer/submitter lifecycle audit — open findings (June 26, 2026)

A 3-agent end-to-end trace of the reviewer + submitter + crossover flows. **Two production-breaking HIGHs were fixed in-session** (commit pending): self-registered submitter-speakers now mint a companion registration (badge/check-in/survey/cert), and resubmit-after-revision now re-stamps `submittedAt` + emails the author + notifies organizers. The rest are tracked here:

| Finding | Sev | Effort | Notes |
|---|---|---|---|
| ~~**Pool reviewers never told there's work; per-abstract reviewers card omits pool members**~~ ✅ SHIPPED June 26 | HIGH | M | A pre-existing reviewer account added to the pool now gets a `reviewer-pool-invitation` email ("you're a reviewer for X", link to `/my-reviews`) via `notifyReviewerPoolAdded` (new accounts still get the account-setup invite). The "card omits pool members" half was a **FALSE POSITIVE** — `AbstractReviewersCard` already merges `useReviewers` (pool) + `useAbstractReviewers` (per-abstract) client-side (the audit agent only saw the GET route, which is one of two data sources the card combines). |
| **No reviewer reminder mechanism** ⭐ NEXT PICK | HIGH | M | Unlike payment/agreement chases, no way to nudge reviewers who haven't submitted. Can't drive a review round to completion in-product. **All prerequisites now shipped** (assignment + pool notifications + resend + a `reviewer-assignment`/`reviewer-pool-invitation` template pattern to reuse). **OPEN DECISION before building — where does the "chase pending reviewers" action live?** (a) a bulk **"Remind pending reviewers"** button on Settings → Reviewers (event-wide — emails every pool/assigned reviewer with an unsubmitted review), (b) a **per-abstract nudge** on the `AbstractReviewersCard` (remind only the reviewers assigned to *this* abstract who haven't submitted), or (c) both. Likely reuses a new `reviewer-reminder` email template + the `/my-reviews` link + a per-user/per-event rate limit. Resume here. |
| ~~**Per-abstract assignment sends no notification**~~ ✅ SHIPPED June 26 | HIGH | S | Both REST `POST .../reviewers` and MCP `assign_reviewer_to_abstract` now call `notifyReviewerAssigned` (shared helper, new `reviewer-assignment` email template) on a **new** assignment — emails the reviewer the abstract title + role + a link to `/my-reviews`. Failure-isolated; not re-sent on role/COI flips. +5 tests. |
| **Accepted-abstract → "you're presenting" handoff is 100% manual** | HIGH | L | ACCEPTED only flips status + emails a notice with no what/when/where; no link to a session. **Product call needed** — may be intentionally manual; at minimum the acceptance email could say "you'll be scheduled". |
| ~~**Saving a DRAFT abstract emails a "submission confirmation"**~~ ✅ SHIPPED June 26 | HIGH | S | `abstracts/route.ts` POST fired the confirmation email **and** the "New Abstract Submitted" admin notification for both SUBMITTED and DRAFT. Both now gated on `status === "SUBMITTED"` — a draft-save is silent (it isn't submitted + is invisible to reviewers). |
| ~~**COI `conflictFlag` is advisory only — not enforced**~~ ✅ SHIPPED June 26 | MED | S–M | A reviewer flagged conflicted on an abstract is now **blocked from submitting a review** (403 `CONFLICT_OF_INTEREST`) across all three paths: REST submissions POST, MCP `submit_abstract_review`, MCP `admin_submit_review_on_behalf` (checks the target reviewer's flag). +3 route tests. **Note:** they can still *read* the abstract (GET) — hard-gating read access is a possible follow-up; and a conflicted reviewer simply submits nothing, so the `requiredReviewCount` quorum is unaffected by their (now-blocked) review. |
| ~~**Reviewer-invite email failure is silent + no "resend invitation"**~~ ✅ SHIPPED June 26 | MED | S | New `POST .../reviewers/[reviewerId]/resend-invitation` + a "Resend" button on each pending reviewer row. Pending account → re-mints a fresh setup token + resends the setup invite; active account → resends the pool reminder. Unlike the silent add path, a send failure **surfaces** as a 502 (`EMAIL_SEND_FAILED`) so the organizer knows. 20/hr/user rate limit, audited. +4 route tests. |
| **`feedbackOnly` notification is dead code** | MED | S | A reviewer adding notes without a status change never notifies the author (the `feedbackOnly` branch in `notifyAbstractStatusChange` is never invoked). |
| **Mean review score (0–100) shown to submitters** | LOW | S | Product decision — many CFP systems hide raw scores and show only the decision + notes. |
| **Dead `eventSlug` in reviewer invite link; no "my submissions across events" home; coarse `NEEDS_UPDATE`; orphaned reviewer accounts accumulate** | LOW | — | Minor UX/cleanup items. |
| **Authors can't edit a REVISION_REQUESTED abstract** | LOW | XS | July 2: per organizer request, submitters can now edit/withdraw only while their abstract is **DRAFT** — once submitted it's locked and they contact the organizer ([abstracts/[abstractId]/route.ts](../src/app/api/events/%5BeventId%5D/abstracts/%5BabstractId%5D/route.ts) `SUBMITTED_LOCKED`; edit page `canEdit = isSubmitter ? DRAFT : editableStatuses`). **Consequence:** a `REVISION_REQUESTED` abstract is also locked to the author, so a reviewer asking for changes needs an organizer to reopen it (or the author emails the team). If authors should be able to self-edit when a revision is *explicitly requested*, it's a **one-line tweak** — allow `["DRAFT", "REVISION_REQUESTED"]` for submitters in both the edit page `canEdit` and the server submitter block. Left as a deliberate product call. |


### Partial refunds + credit notes — deferred review findings (July 7, 2026)

Adversarial review of the gated-partial-refund feature (commits `b02c361`, `1e483e3`, `dd5df4c`) returned **no BLOCKER**. The two HIGHs were **fixed + shipped**: **H1** (concurrent over-credit — `createCreditNote` now caps inside the tx under a `SELECT … FOR UPDATE` lock) and **H2** (multi-payment webhook `paidTotal` now sums all PAID payments so a full refund of one charge can't mislabel the whole reg REFUNDED); **L4** (partial-CN tax reconciled to the remainder) was folded in too. The remaining findings are deferred, non-blocking, each independently shippable:

| Finding | Sev | Effort | Notes |
|---|---|---|---|
| ~~**Refund gate accepts *any-amount* credit note (M2)**~~ ✅ **SHIPPED July 11, 2026** | MED | S | `refundRegistration` ([payment-service.ts](../src/services/payment-service.ts)) now enforces the amount gate server-side: cumulative `refundedAfter` may not exceed **Σ non-cancelled CN totals** — a $1 CN no longer unlocks a $500 refund. New `CREDIT_NOTE_INSUFFICIENT` (409) with `{creditedTotal, refundedBefore, requested, maxRefundable}` meta; the refund dialog caps its amount at `min(remaining, credited − refunded)` and routes a 409 to the credit-note dialog. Note: on rare captured-vs-computed divergent rows (payments-sum > computed total, see M1 below) a cancel-with-refund can now surface this gate instead of silently over-refunding — conservative by design. |
| ~~**`paidTotal` (payments-sum) vs CN `fullTotal` (computed pricing) divergence (M1)**~~ ✅ **SHIPPED July 16 (`a461420e`)** | MED | M | ONE collected-truth: `createCreditNote` now caps (and defaults) against **Σ settled payments when Payment rows exist, else the computed total** — byte-for-byte the refund's `paidTotal` rule — read inside the `FOR UPDATE` lock. Bonus: the parent invoice flips REFUNDED when the RUNNING credited total covers the collected total (two partial CNs used to never flip it). |
| ~~**Stripe-error rollback can clobber a webhook-advanced `refundedAmount` (M3)**~~ | MED | S | **STALE FINDING (verified July 16)** — the July-10 `b579bbe` RefundAttempt rework already replaced the unconditional reset with a **verify-first** error path + a **guarded decrement** (`updateMany where refundedAmount >= rollbackPortion, decrement`) that deliberately un-books only the portion this call knows never moved, precisely so webhook-advanced amounts survive. |
| **`refundedAmount` never reset on re-payment (L1)** | LOW | S | Monotonic forever; a partial-refund-then-repay reg misstates the refundable balance. Reset/rebase on new payment or document as unsupported. |
| ~~**Webhook out-of-band CN rejected by the cap is silent (L2)**~~ ✅ **SHIPPED July 16 (`a461420e`)** | LOW | S | A cap-rejected auto-CN now fires a "⚠ Credit note could not be recorded for a Stripe refund" admin notification alongside the warn log. |
| ~~**Client CN cap uses payments-sum, server uses computed total (L3)**~~ ✅ **CLOSED July 16 (via M1)** | LOW | XS | The server now caps against payments-sum too, so the client and server caps agree by construction. |

### Cancel-with-refund + payment-service — deferred review findings (July 8, 2026)

Adversarial review of the cancel→refund arc (commits `dbaf3a2` payment-service extraction, `d05a262` cancelled-owes-nothing, `4806e8d` cancel backend, `6532d45` cancel UI) returned **no BLOCKER**. The one **HIGH (H1)** was **fixed + shipped** (a paid-cancel with `financials` absent — transient on-open fetch failure — fell through to a silent no-refund cancel; now blocked with a "reload before cancelling a paid registration" toast). Deferred, non-blocking:

| Finding | Sev | Effort | Notes |
|---|---|---|---|
| **"Cancel & refund" silently discards other staged edits (M1)** | MED | S | [registration-detail-sheet.tsx](../src/app/%28dashboard%29/events/%5BeventId%5D/registrations/registration-detail-sheet.tsx) — `cancelWithRefund` POSTs `/cancel` and never sends `editData`, so a badge/notes/billing edit staged in the same session is dropped (unlike "Just cancel" which runs the PUT). Surface a "other unsaved changes will be discarded" note in the dialog, or persist staged edits first. |
| ~~**Refund succeeds but cancel-tx fails → generic 500 after money moved (M2)**~~ ✅ **SHIPPED July 16 (`a461420e`)** | MED | S | The cancel transaction has its own try/catch; a failure AFTER the refund committed returns the new `CANCEL_FAILED_AFTER_REFUND` code ("retry the cancel — the refund will not run twice"; retry is safe because the reg is REFUNDED by then, so the refund branch no-ops). |
| ~~**Auto-credit-note amount (computed `fullTotal`) vs refund amount (`paidTotal`) can diverge (M3)**~~ ✅ **SHIPPED July 16 (`a461420e`, via July-7 M1)** | MED | M | `createCreditNote`'s default amount + cap now use the same Σ-settled-payments collected-truth the refund uses, so the auto-CN and the refund can no longer disagree. |
| ~~**payment-reminder with an explicit `status:"CANCELLED"` filter still chases cancelled (L1)**~~ ✅ **SHIPPED July 16 (`f985a747`, via comms-R2 A6)** | LOW | XS | The explicit-CANCELLED filter is now rejected outright (400 `INVALID_FILTER`) for payment-reminder + survey-invitation + certificate, at both enqueue doors and fire time. |
| ~~**Spurious CN in the (near-unreachable) PAID-but-fully-refunded cancel branch (L2)**~~ ✅ **SHIPPED July 16 (`a461420e`)** | LOW | XS | `cancelRegistration` short-circuits the CN + refund entirely when the settled payments are already fully refunded (decidable from Payment rows; a hand-flipped PAID reg with none keeps the normal flow). |
| **PUT cancel double-release depends on callers sending the optional `expectedUpdatedAt` (L3)** | LOW | S | [registrations/[registrationId]/route.ts](../src/app/api/events/%5BeventId%5D/registrations/%5BregistrationId%5D/route.ts) — the no-double-release guarantee relies on the optimistic lock + a pre-tx `isBecomingCancelled` read; a future PUT caller that omits the lock on a status→CANCELLED would double-release seat/promo. Gate the seat/promo release inside the tx on the claim `updateMany` count (as `cancelRegistration` does). |

### Cross-caller duplication audit — deferred findings (July 8, 2026)

A codebase-wide audit (after the registration seat-transition + accommodation
duplication fixes) for "same domain op implemented in >1 entry point" — see
[src/services/README.md](../src/services/README.md) "THE RULE". **The 3 HIGHs were
fixed + shipped:** #1 accommodation status transition → `applyRoomStatusTransition`
([accommodation-rooms.ts](../src/lib/accommodation-rooms.ts)); #3 cert `loadPdfBytes`
(a **live security drift** — the worker copy lacked the resend route's traversal/SSRF
guards) → shared guarded [pdf-loader.ts](../src/lib/certificates/pdf-loader.ts); #2
MCP session date-validation → the shared `isSessionWithinEventDates`. Deferred:

| Finding | Sev | Effort | Notes |
|---|---|---|---|
| ~~**`updateRegistration` orchestration still mirrored REST ↔ MCP (#5)**~~ ✅ **SHIPPED July 13 (`a0b427f`)** | MED | L | The seat/promo transition is now shared (`applyRegistrationTransition`) + `resolveRepricing`/`readSponsors` are shared, but the rest of the update body (sponsor INCLUSIVE-invariant, billingAccount lookup, change-set assembly, audit/sync/stats fan-out) is still hand-mirrored between [registrations/[id]/route.ts](../src/app/api/events/%5BeventId%5D/registrations/%5BregistrationId%5D/route.ts) and MCP `updateRegistration` ([tools/registrations.ts](../src/lib/agent/tools/registrations.ts)) — the "Same rules as the REST PUT route" comment. Natural next `registration-service.updateRegistration()` extraction (mirrors the create path). |
| **Bulk-status seat/promo policy is a 4th copy (#6)** | MED | M | `bulk_update_registration_status` reuses the leaf seat primitives but hand-writes the cancel/reactivate → promo+seat *policy* (its own batched aggregation is a legit mechanics exception). Extract `planBulkSeatTransition(rows, status)` returning release/claim/promo maps, keeping bulk oversell-logging in the caller. |
| ~~**`send_bulk_email` (MCP) reimplements recipient resolution**~~ ✅ **SHIPPED July 13 (`6f5f6e9`)** | MED | M | The REST bulk-email route shares `executeBulkEmail`; MCP `send_bulk_email` ([tools/communications.ts](../src/lib/agent/tools/communications.ts)) has its own inline recipient-resolution + per-recipient send loop (simpler — no attachments/templates/filters). Route it through `executeBulkEmail` (or a shared resolver) for parity. |
| **`ATTENDEE_ROLE_VALUES` enum set duplicated in 2 MCP tool files (#7)** | LOW | XS | Re-declared in [tools/speakers.ts](../src/lib/agent/tools/speakers.ts) + [tools/registrations.ts](../src/lib/agent/tools/registrations.ts); `tools/_shared.ts` already holds the sibling enum sets. Move it there. |
| **`escapeHtml` — 4 more copies repo-wide** | LOW | XS | The 3 cert copies are now shared via [src/lib/html.ts](../src/lib/html.ts); `speaker-agreement.ts`, `email.ts`, `abstract-notifications.ts`, `presenter-agreement.ts` still have local copies. Point them at `@/lib/html` (email.ts's is intentionally private — confirm before touching). |

### Certificate assignments: what was left out (Nov 11, 2026)

Who receives a certificate became a `CertificateAssignment` row (docs/CERTIFICATES.md, last section). Left out on purpose, each independently shippable:

| Item | Size | Notes |
|---|---|---|
| **A "Certificate" column in the registrations CSV import** | M | The team's habit was an attendance re-import carrying the tag. The Recipients tab's "Add from a list of emails" does the same job and shows the unmatched addresses first; the import was left alone because it also moves seats and payment status. Build only if the team asks for it after using the email list. |
| **Fill a list from webinar attendance** ("everyone who joined the webinar") | S | "Everyone checked in" is done: Certificates, Recipients, filter Checked in, "Select all N that match", assign (Nov 11, 2026). Webinar attendance is not a filter there yet: it needs Zoom attendance matched to registrations first (0 matched rows on production on Nov 11, 2026). Until then, paste the attendance export's emails on the same screen. |
| **Tenancy suite not run locally for the new table** | XS | `tests/tenancy/certificate-rls.test.ts` gained two tests and the seed one row per tenant; the local pooler (:56432) was not up. They run in CI's `tenancy` job. Run `docker compose --profile tenancy up -d` then `npm run test:tenancy` before a push if CI time matters. |
| **The report loads every row** | S | `loadRecipientReport` returns all assignments for the event and the tab pages them in the browser. Fine at today's sizes (the largest list on production is 439); page it on the server if an event passes a few thousand. |
| **`CertificateTemplate.autoIssueTag` and the `survey-completed` attendee tag** | XS | Both are now unread by certificate code. The column is never dropped. The `survey-completed` tag is still written on a survey submit (it feeds nothing since Oct 6, 2026); stop writing it in a later change. |

### Certificate rework — deferred review findings (July 9, 2026)

On-demand single issue + single/bulk **re-render + resend from the CURRENT
template** shipped across `6539d95` (single service + routes) → `140723d`
(Phase-3 UI: Issue / Resend-latest / Resend-all + no-silent-failure logging) →
`84979c7` (Phase-4 bulk + `reissueCount`). Independent adversarial review on the
Phase-4 backend: **SAFE TO SHIP — 0 blocker / 0 high** (the make-or-break
`@@unique([runId, speakerId])` NULL question is provably collision-free — it's a
partial unique index `WHERE speakerId IS NOT NULL`, so NULL-facet bulk items are
excluded from the index entirely). Fixed in-band: L1 (null-not-`""` `actorUserId`
for a worker-triggered reissue), M1-doc (`reprintCount` = render-attempts vs
`reissueCount` = delivered-refreshes). Deferred:

| Finding | Sev | Effort | Notes |
|---|---|---|---|
| ~~**Bulk-reissue UI trigger not built yet**~~ | — | M | ✅ **SHIPPED (July 9, 2026).** Certificates page → Issue tab → per-template "Resend to everyone (N)" button (N = issued-cert count from the template's `_count`), confirm dialog, seeds the existing per-template run panel so reissue progress (PENDING→SENDING→COMPLETED) shows inline; handles 409 `REISSUE_IN_PROGRESS` (adopts the in-flight run) + 422 `NO_CERTS`. Resends to **everyone** who holds the cert (no tag scope in the UI — the endpoint's optional `tag` filter stays API/MCP-only). |
| **M1 — `reRenderAndResendCert` bumps `reprintCount` + `pdfUrl` before the send** | MED | S | On a repeatedly-send-failing item, `reprintCount` increments each retry while `reissueCount` stays flat. Documented as intended (reprint = render attempts, reissue = delivered). If it ever reads as misleading, move the `reprintCount` bump into the post-send success block alongside `resendCount`/`reissueCount` (needs 2 deliver-test assertion updates). [deliver.ts](../src/lib/certificates/deliver.ts) |
| **L2 — "one active reissue run per template" guard has a TOCTOU window** | LOW | S | `findFirst`-then-`create` in separate steps ([bulk-reissue/route.ts](../src/app/api/events/%5BeventId%5D/certificates/bulk-reissue/route.ts)) — two near-simultaneous requests could both pass → a recipient gets two re-render+resend emails. Rate-limited (10/hr/user) + operator-driven, so low. Close with a partial unique index (`WHERE reissue AND status NOT IN terminal`) or a row-locked in-tx guard. |
| **L3 — cert revoked between cohort-snapshot and drain shows as a run failure, not a clean skip** | LOW | XS | `reRenderAndResendCert` re-checks `revokedAt` (correct — no email to a revoked cert), but the item is marked failed (`CERT_REVOKED`) → inflates the run's `failedCount`. Cosmetic; could be a distinct "skipped" state. |

### External / integration API — deferred findings (July 9, 2026)

Surfaced while building the **EA-SYS → Webflow people sync** in n8n (pulls an
event's committee + speakers on a 4-hourly schedule and upserts them into a
Webflow CMS collection). Nothing here is broken today; these are the ceilings and
papercuts that surface as the faculty list grows or as more integrations consume
the REST API. Context: committee members are **speakers tagged `committee`**
(see [COMMITTEE_MEMBERS.md](COMMITTEE_MEMBERS.md)); the sync keys on
`Speaker.sourceRegistrationId` / registration `id`, so that field's stability is
load-bearing for an external consumer.

| Finding | Sev | Effort | Notes |
|---|---|---|---|
| **`GET /speakers` (and `/registrations`) are unpaginated and return every column** | — | M | `db.speaker.findMany` with no `take`/`skip`/cursor returns **all** rows, each with ~41 scalar fields incl. `bio` (`@db.Text`, Zod-capped at 10k chars) + 4 included relations. Measured shape: **500 speakers ≈ 0.75–1.5 MB** typical, ~5–6 MB worst case (all bios maxed). Fine on EC2 today (one `findMany`, sub-second, no serverless timeout) — **the real ceiling at 500 is the *Webflow write* side** (~60 req/min → a 500-item first sync ≈ 10 min + 429s), not this read. Revisit when a single event's speaker/registration list plausibly exceeds ~1–2k: add `?limit=&offset=` (or cursor) **and** a `?fields=` / lean `?view=sync` projection so integrations fetch the ~10 columns they use instead of all 41 (drops `bio`/`socialLinks` bloat ~3×). Consumers should meanwhile do **skip-unchanged** (compare `updatedAt`) so steady-state runs write deltas, not the full set. |
| **`?tags=` GET filter is case-sensitive and skips `normalizeTag`, while writes Title-Case** | LOW | XS | On write, [`normalizeTag`](../src/lib/utils.ts) Title-Cases every word, so a tag typed `committee` / `COMMITTEE` is stored `Committee`. But the registrations `?tags=` query path only `.trim()`s each value ([registrations/route.ts](../src/app/api/events/%5BeventId%5D/registrations/route.ts)) and `hasSome` is an exact match — so **`?tags=committee` silently returns `[]`** against a `Committee` tag. Surprising, and it reads as "no data" rather than "no match". Fix: run the query values through `normalizeTag` too (+1 test). Integrations currently work around it by pulling unfiltered and matching case-insensitively client-side. |
| **MCP `list_registrations` has no `tags` param** | — | S | REST supports `?tags=` (any-of `hasSome`); the MCP tool doesn't, so an agent can't pull a tagged cohort (committee, VIP…) without listing everything. Pairs with the proposed `?segment=committee\|faculty\|internal` union filter in [COMMITTEE_MEMBERS.md](COMMITTEE_MEMBERS.md) §4c. |

### Speaker ↔ companion-registration lifecycle — deferred (July 9, 2026)

`Speaker.status` (invitation lifecycle: `INVITED`/`CONFIRMED`/`DECLINED`/`CANCELLED`)
and `Registration.status` (attendance lifecycle: `PENDING`/`CONFIRMED`/`CANCELLED`/
`WAITLISTED`/`CHECKED_IN`) are **independent enums on different models and never
sync**. The companion registration is created with `status: "CONFIRMED"` **hardcoded**
([speaker-companion.ts](../src/lib/speaker-companion.ts)) and nothing ever revisits it.
Increasingly load-bearing now that **committee members are added as Speakers** (they're
complimentary, and the companion gives them badge/barcode/check-in/certs — see
[COMMITTEE_MEMBERS.md](COMMITTEE_MEMBERS.md)).

| Finding | Sev | Effort | Notes |
|---|---|---|---|
| ~~**A DECLINED speaker keeps a CONFIRMED companion registration — badge + entry barcode stay valid**~~ ✅ **SHIPPED July 11, 2026** | MED | S–M | New `cascadeSpeakerDecline()` + `isSpeakerDeclineTransition()` in [speaker-service.ts](../src/services/speaker-service.ts) — ONE implementation for both status-write callers (REST speaker PUT + MCP `update_speaker`, per the no-cross-caller-duplication rule); the cancel itself delegates to `payment-service.cancelRegistration` (refund:false), so seat/promo release + audit + checkout-session cleanup ride the single cancel domain op. **Companion-only by owner decision** — a real linked registration is never touched (the UI/agent get a "review it separately" note). Both the speaker detail **page** and **sheet** intercept a save that transitions into DECLINED/CANCELLED with a live linked registration and prompt: **"Cancel registration too (revokes badge + entry barcode)"** vs **"Keep registration"**; MCP `update_speaker` gained `cancelCompanionRegistration` (keep-by-default; pkg 0.4.16→0.4.17 — MCP clients reconnect). Cascade audited (`SPEAKER_COMPANION_CANCELLED`) + logged; +7 service tests. The reverse (DECLINED→CONFIRMED reactivation) stays manual/deferred. |
| **Speaker → companion profile edits don't sync** | LOW | S | Known Phase-0 follow-up: editing a speaker's name/profile doesn't propagate to the companion registration's attendee row (the two drift). Same shared-helper landing spot as the row above. |

### Backlog — prioritized pick list (June 24, 2026)

A single scannable view of what's workable, in priority order. Each item links to
its detailed entry in the sections further down. Effort: **S** ≈ <½ day, **M** ≈
½–2 days, **L** ≈ multi-day. Sev = correctness/security severity where it applies.

**✅ Closed this session (June 23–24, 2026) — do NOT re-pick** (detailed entries struck through below):
- Accommodation overbooking TOCTOU (HIGH) — atomic claim shipped.
- Registration DELETE destroys shared Attendee (HIGH) — sibling guard shipped.
- Stripe post-payment fire-and-forget (HIGH) — invoice-reconciliation worker shipped (the stronger in-tx "outbox" variant remains optional).
- ~8 silent `safeParse`→400 (MED) — June-23 sweep found 0 remaining (claim was stale).
- Webinar 404 alert noise (recording + attendance/engagement) — suppressed + give-up shipped.

**P1 — Correctness / security debt still open** (pick first; none is a feature):
1. ~~**`PricingTier.soldCount` double-leak** (HIGH)~~ ✅ **SHIPPED June 29, 2026.** The seat model ([registration-seat.ts](src/lib/registration-seat.ts)) is now tier-aware: `seatCounter(row)` routes a seat to the **tier** (`createdSource === PUBLIC_REGISTER && pricingTierId`) or the **ticket type**; `planSeatTransition` returns a `SeatCounter`. Guarded appliers ([registration-seat-db.ts](src/lib/registration-seat-db.ts)) `releaseSeat`/`releaseSeats` (never < 0) + `claimSeat` (atomic capacity guard) applied at all 5 decrement/transition sites (REST PUT cancel/reactivate/type-change, REST DELETE, bulk-type, MCP `update_registration` + `bulk_update_registration_status`); refund is a no-op. Type-change nulls the stale `pricingTierId` on both the transition and the persisted row. DELETE/bulk also picked up the latent virtual-reg counter bug. The seat model also excludes **speaker companions** (`createdSource === SPEAKER_COMPANION`) — faculty are uncapped + created with no soldCount increment, so they consume no counter (mirrors create; the prod dry-run caught the script otherwise inflating every event's Faculty counter). One-time **reconciliation script** [scripts/reconcile-soldcounts.ts](scripts/reconcile-soldcounts.ts) (reuses the same helpers — can't drift; dry-run default, `--write`, `--event`, `--exclude <ids>`). Adversarial review = SAFE TO SHIP, 0 new bugs. **DATA REPAIR DEFERRED:** `soldCount` is effectively **dormant today** — almost all events are unlimited-seat, so nothing enforces these counters yet; the leak's live impact is ~nil. The code fix is the future-proofing for **when capacity limits matter (multi-tenancy)**. The prod `--write` is therefore **held** — re-run the dry-run when capacity enforcement / multi-tenancy lands (data will have moved on) and decide the legacy-row policy then. **MED-1 (pre-existing):** legacy public+tier rows created before 2026-06-05 have `createdSource = NULL` → routed to the ticketType counter; a `--write` shifts their counts tier→ticketType (June-29 prod dry-run: ~7 such rows on OSH Monthly Meeting + 1st Heart Failure Forum). Use `--exclude` to skip events pending that A/B (keep-on-tier via a `createdSource` backfill) decision. **UPDATE July 24, 2026: capacity limits are now UI-settable** (Seat Limit inputs on the Registration Types page — commit `6a816ac9`), so the guards are no longer dormant for NEW limits. Owner decision: the `--write` data repair stays HELD — no past event needs a limit, and the tier-aware transition model keeps counters correct going forward; revisit only if a limit must be applied to a pre-June-29 event's ticket types.
2. ~~**`abstractTitle` not HTML-escaped in cert email** (MED, stored-XSS)~~ ✅ **ALREADY FIXED** (verified July 13, 2026 cert review — M8). [email-tokens-resolver.ts](src/lib/certificates/email-tokens-resolver.ts) escapes the DB-fetched abstract title under `escapeDynamic`, and every HTML-body caller sets `escapeDynamic: true`. This entry was stale doc-drift; struck.
3. **`refreshEventStats` lost-update** (MED) — serialize per-event. *(M)* → Audit Hardening
4. **Money rounding divergence** (MED) — payment-confirmation email ignores discount/round2. *(S)* → Audit Hardening
5. **Frontend silent failures** (MED) — bulk-tag toast, registrant-portal fetch-error, MEMBER 403 buttons. *(M)* → Audit Hardening
6. **Add-Registration dialog vs full-page drift** (MED) — dialog drops pricingTier/sponsor. *(M)* → Audit Hardening
7. **MCP finance boundary / OAuth role snapshot** (MED). *(M)* → Audit Hardening
8. **Blue-green migration guardrail** (MED) — CI reject destructive SQL w/o EXPAND_CONTRACT_OK. *(S)* → Audit Hardening

**P2 — Quick wins (small, visible UI/feature gaps):**
9. **Abstract → Session linking (UI)** *(S)* · 10. **Room-Type Edit/Delete UI** *(S)* · 11. **Accommodation Booking UI** *(M)* · 12. **Registration Delete button (UI)** *(S)* · 13. **Survey-completed column + filter in the registrations list** *(S, detail-sheet display already shipped)* · 14. **Cert cosmetics cluster** (`handleNudgeY` ref, "Cert" pill baseline, dev-sentinel-in-prod, `?.` on resend) *(S each)* → Near-Term + Certificates deferred findings

**P3 — Larger features / follow-ups:**
15. **Sent-email content preview** ("see what was sent" — `bodyHtml` + View) *(M)* → Near-Term
16. **Hybrid attendance** — ✅ admin virtual↔in-person **qrCode minting + seat-accounting** SHIPPED June 26 (see Hybrid follow-ups below). Still open: check-in UI hide for virtual, dashboard in/virtual split, portal mode display, tier-windowed virtual pricing *(M)* → Hybrid follow-ups
17. **Charge-to-account v1.1** — public "who pays" step, payer column/CSV, quote-email-to-payer *(M)* → Charge-to-account follow-ups
18. ~~**Webinar waiting-room follow-ups** — never-opened-room warning, save-time HLS validation, DRAFT-auto-open hint *(S–M)*~~ ✅ **SHIPPED July 27, 2026** (webinar batch — see "Webinar waiting room follow-ups")
19. **Waitlist Management** *(M)* · 20. **Analytics Dashboard** *(M)* → Near-Term

**P4 — Refactor / cleanup / resilience (trigger-driven):**
21. **Resilience helper** (`withTimeout`/`withRetry`/`CircuitBreaker`) + cheap `?connect_timeout=15` precursor *(M)* → Near-Term
22. **Dead-code cleanup** — ~150 LOC commented email providers · half-extracted `AiProvider` · Vercel vestiges *(S–M)* → Abstraction cleanup
23. **registration-detail-sheet refactor** steps G→H (only when it passes ~3k lines) *(L)* → refactor remainder

**P5 — Infra hardening (deferred from INC-001):**
24. **CI → ECR build, box pulls** (HIGH — the OOM root-cause fix) *(M, + operator AWS steps)* · 25. container `mem_limit` *(S)* · 26. mem/disk CloudWatch alarm *(S)* · 27. external `/api/health` uptime check *(S)* → Deploy/Infra Hardening

**Sequenced big programs (locked order, runs around the above):** Core Stability passes → **Certificates** (multi-role + speaker-as-attendee + survey-auto-issue all SHIPPED June 25 — see below) → **Stripe live-mode** → **Multi-Tenancy / White-Label** (next major program).

**Speaker-as-attendee + multi-role certificates — SHIPPED June 25, 2026** (Phases 0–2; plan: [docs/SPEAKER_AS_ATTENDEE_PLAN.md](SPEAKER_AS_ATTENDEE_PLAN.md)). Speakers auto-get a comp "Faculty" companion registration (badge/barcode/DTCM/check-in/survey; excluded from delegate counts via `EXCLUDE_FACULTY_WHERE`); certs are now **per-template** so one person holds several role certs (Speaker + Moderator + Committee), each with its own role label + manual CME hours (`{{role}}`/`{{cmeHours}}`). **Phase 2 SHIPPED (survey-gated auto-issue, pkg 0.4.11):** completing the survey auto-issues flagged templates **fully automatically** (rendered + emailed, no operator click). Per-template `autoIssueOnSurvey` + `autoIssueTag` (REST + MCP + editor); cert-worker sweep off `Registration.surveyCompletedAt`/`certAutoIssueCheckedAt` (survey POST untouched); routing attendee-tags→ATTENDANCE→registration, speaker-tags→APPRECIATION→speaker; reuses `CertificateIssueRun` (new `autoIssue` flag, nullable issuer, skip AWAITING_REVIEW); idempotent (per-template uniqueness + guard); **retry/backoff** (1/5/15/60/180min, give up after 5) + **analytics** endpoint + card + a CME-accredited badge on the certs page. CME stays a derived event attribute (`Event.cmeHours`/accreditations) independent of cert issuance — non-CME events render blank CME tokens. Known limit: a reg is swept once (flag templates before surveys; else manual Issue). **Phase 3** = manual override (mostly exists — verify per-template-uniqueness compat).

**Phase 2 fast-follow — deferred review findings (June 25, 2026).** Adversarial + performance reviews ran pre-commit; **no blockers** (the "double-email" finding was a verified false positive — `CertificateIssueRunItem.issuedCertificateId @unique` makes the losing item fail-at-link, never email). Deferred, all independently shippable:
- **H2 (correctness) — ✅ SHIPPED June 26 (`reclaimStalledRuns` is now autoIssue-aware):** the cert worker's stall-reclaim bounced a stalled `SENDING` run → `AWAITING_REVIEW`, which a manual run resumes via the operator Send click — but an **auto run has no operator**, so a survey-gated run whose email phase stalled >10 min (SES outage / container restart mid-send) was stranded un-emailed (reg already terminally stamped → sweep won't re-enqueue → silent non-delivery). Now `reclaimStalledRuns` partitions the SENDING reclaim: manual (`autoIssue: false`) → `AWAITING_REVIEW` as before; auto (`autoIssue: true`) → stay `SENDING`, just refresh `lastTickAt` so the next tick re-drains the remaining `emailedAt`-null items (send phase is re-entrant). +2 unit tests.
- **Perf (sweep N+1):** `runAutoIssueSweep` does ~350 queries/tick at batch 50 (per-reg: up to 2 `speaker.findFirst` + per-target `issuedCertificate.findFirst` + `runItem.findFirst` inside the tx) → ~5 hr wall-clock to drain a 5000-all-survey backlog. It's **serial within one advisory lock** (1 connection at a time → not the concurrent contention that caused the P2024 incident), so it's a wall-clock not pool-exhaustion concern. Fix: batch the speaker lookup + the existence probes per tick (one `findMany` keyed by recipient IDs), and/or raise `SWEEP_BATCH_SIZE`.
- **M2 (perf, cheap):** the new partial index keys on `(eventId)` but the candidate query orders by `surveyCompletedAt` + gates on `certAutoIssueNextAttemptAt` — re-key to `surveyCompletedAt` (or `(certAutoIssueNextAttemptAt, surveyCompletedAt)`) under the same partial predicate so the ORDER BY is index-served during a large backlog drain.
- **M1 (perf, cheap) — ✅ poll half SHIPPED `2405a84` (June 26, 20s→60s + staleTime 30s); index half still deferred:** the `AutoIssueAnalyticsCard` polls 8 aggregates; some (`resolved`/`gaveUp` counts, `recentErrors`, the `certsAutoIssued` join) aren't served by the pending-only partial index → still TODO: add `(eventId, surveyCompletedAt)` (+ index `CertificateIssueRun.autoIssue`).
- **Minor/dormant:** legacy `/api/cron/certificate-issues` runs the sweep without the worker's advisory lock (dormant — crontab disabled, worker sole runner; idempotency net holds); tag matching is exact (no case/whitespace normalization — a `Speaker` vs `speaker` tag silently issues nothing); tagless-template terminal-stamp (documented known limit).

---

### Sequencing (locked June 1, 2026)

Two events have gone live (registration-only — Stripe is sandbox). Before
the next feature streams land, the **Core Stability Program**
([docs/CORE_STABILITY.md](CORE_STABILITY.md)) introduces a monthly checklist
+ kaizen burndown of the audit-hardening backlog. Order is firm:

1. **Core Stability Pass #1** — must close ≥ 1 HIGH, all gates green, no
   new HIGH severities.
2. **Certificates** — attendance / presenter / poster certificates with
   automated post-event email. Reuses the HTML→PDF renderer, bulk-email
   per-recipient attachment pipeline, and inline-CID email path.
   See [docs/CORE_STABILITY.md](CORE_STABILITY.md) §Sequencing decision.
3. **Core Stability Pass #2** — runs after certificates ships, before
   payment-live.
4. **Stripe live-mode activation** — payment verification + go-live
   switch. Sandbox keys → live keys; webhook secret rotation; reconciler
   cron for the documented HIGH backlog item ("Stripe post-payment
   side-effects are fire-and-forget"); first-paid-customer rehearsal.
5. **Core Stability Pass #3** — runs after payment-live, before any next
   feature stream.

> **Next major program after the Certificates module: Multi-Tenancy / White-Label
> SaaS** (decided June 24, 2026 — see the dedicated section below). It is the
> designated next feature stream once the certificate work lands; the interim
> stability/Stripe-live passes above still apply.

### Multi-Tenancy / White-Label SaaS (next major program — after Certificates)

*Added June 24, 2026. The next big effort after the Certificates module.* External
demand to white-label EA-SYS so other companies run their events under their own
domain + branding + integrations + money. **Two reference docs are already written
— read both before scoping:**
- **[docs/MULTI_TENANCY.md](MULTI_TENANCY.md)** — the *conceptual* reference: tenancy
  models (Pool/Bridge/Silo), RLS on Prisma+Supabase, Stripe Connect, per-tenant
  observability, ops, a real cost model, security, phased roadmap.
- **[docs/MULTI_TENANCY_IMPACT.md](MULTI_TENANCY_IMPACT.md)** — the *codebase-grounded*
  Impact & Blast-Radius assessment (from a 3-lens read-only audit): where single-org
  assumptions live + what breaks/leaks if done wrong, with a subsystem impact table,
  blast-radius ranking, and breaking-vs-additive migration sequencing.

**Verdict:** well-disciplined for single-org, but **far from safe tenant isolation
today — 0 RLS, isolation by-convention only.** This is **months of foundational
work, not a hardening pass.**

**Biggest blast-radius items (the work):**
1. **No RLS + 25 of 33 tenant tables have no `organizationId` column** (scoped only
   via `eventId`) — RLS needs join-policies or denormalization. The central project.
2. **Systemic public `where:{slug}` with no org filter** (~15 routes + lobby/stream
   micro-caches) — `Event.slug` is unique only *per-org*, so this is "correct by
   accident" and becomes a **cross-tenant public-page leak the instant a 2nd org
   exists.** The #1 latent bug.
3. **`User.email` global-unique** — the hardest identity call (recommend: shared
   `User` + a `Membership` join table, preserving the cross-org reviewer; full
   per-tenant user rows can't be migrated in one step on a live payments DB).
4. **193 `organizationId!` assertions + IDOR-by-convention** — durable fix = RLS + a
   CI lint (audits keep finding these).
5. **Stripe single-account → Connect**; plus per-tenant **email (no DKIM) / storage
   (not isolated) / logging (no tenant tag) / rate-limiting (in-memory)** gaps.

**Already per-tenant-ready (don't redo):** Zoom + EventsAir creds, branding,
company/invoice identity, the MCP/API-key surface, schema uniques on
`Event.slug`/`Contact`/`BillingAccount`/`AbstractTheme`.

**Decisions to make first (human call — before any build):** (1) identity model
(recommend shared User + Membership); (2) isolation model (recommend shared-DB +
RLS; flat-via-denormalized-`organizationId` vs join-policy RLS); (3) Stripe Connect
destination charges + application fee; (4) MM Group migrated **last** (it's live
prod with real money) or kept siloed.

**Do-now prep (safe before committing to the full build):** a **CI lint** for
`where:{id}`/`where:{slug}` without an org bind (stops IDOR recurrence); lock the
identity + isolation decisions; **incrementally denormalize `organizationId`** onto
the 25 event-scoped tables (additive + backfill — the prerequisite for flat RLS).

**Phasing** (maps to MULTI_TENANCY.md §13): Phase 1 = isolation foundation (host→tenant
routing + `TenantDomain`, pooler-safe `SET LOCAL` Prisma extension, RLS on every tenant
table, the slug-routing cut shipped *with* the resolver, a tenant-isolation test suite —
**the gate; nothing onboards to shared infra until proven**). Phase 2 = platform features
(Stripe Connect, per-tenant email sender-domain verification, custom-domain TLS, per-tenant
logging/quotas + Redis limiter, tenant lifecycle). Phase 3 = scale + consolidate (cost
attribution, worker fairness + the `DIRECT_URL` lock fix before a 2nd worker, per-tenant
secret keys/KMS, migrate MM Group in last).

### Speaker ↔ Registration identity unification — Person/Contact hub (future initiative, scoped June 24, 2026)

**Today (and intentionally, for now):** `Speaker` and `Registration`/`Attendee`
are **separate first-class records** with no FK between them — correlated only by
`email` (and a shared `User` when one exists). "Import registration → speaker"
**copies** the attendee's fields into a new Speaker row, so the two then drift.
This is *correct* for the common case the owner described: many speakers are
**independent** (sponsor- or society-suggested, manually added, may never
register), so a speaker **must** be able to exist with no registration.

**Shipped as the 80/20 (June 24, Option A):** a nullable `Speaker.sourceRegistrationId`
pointer (set on import; read-time email-match fallback for older/independent
speakers) + a unified **speaker Activity timeline** that surfaces the linked
registration's audit + email activity **pointed, not duplicated**. Person data is
still two rows, but the activity is linked.

**The future initiative (Option B — a real project, NOT a quick task):** make a
single **Person/Contact identity hub** that **both** `Speaker` and
`Attendee`/`Registration` *optionally* reference — so "speaker" and "registrant"
become **roles/functions on one person**, edit-once-updates-everywhere, activity
naturally shared. **Critical constraint:** it must be `Speaker → Person?`
(optional), **never** `Speaker → Attendee` (required) — that would break every
independent/manually-added speaker. The existing `Contact` store (org-level,
deduped by `(org, email)`, already synced from both speakers + registrants) is the
seed of this hub. Scope = schema + backfill + rewrite of speaker/attendee CRUD +
the import becomes "flag this person as also a speaker" instead of copying +
many read/write paths. High blast radius (identity is load-bearing) → own design
doc + phased rollout. Natural to fold into the **Multi-Tenancy** program above (a
tenant-scoped Person identity is needed there anyway). Effort: **L+**.

### Near-Term (Next 1–2 Months)

| Feature | Description |
|---|---|
| **Wave 4 Testing** | Repeat of waves 1–3 (Performance & Load + Security) covering everything shipped since wave 3. Scope: analytics endpoint + dashboard, on-demand barcode rendering (admin + registrant + inline-CID email), additionalEmail surface across attendee/speaker/MCP/registrant, DTCM toggle + bulk-import path, badge-print tracking + CSV exports, AuditLog composite index growth, MCP `get_event_analytics` + `additionalEmail`/`requiresDtcmBarcode`/speaker `bio`/`photo`/`country` additions, post-2026-05-18 remediation items still on the backlog. Scheduled separately from monthly stability passes — runs as a standalone wave. |
| **External REST API (Phase 3 of services refactor)** | Public-facing API for 3rd-party integrators. Each endpoint is a thin wrapper over a service. **Drives the `registration-service.ts` extraction** (Phase 2c was deferred for exactly this — the API spec is the forcing function that shapes the service). |
| **Abstract → Session Linking (UI)** | Link accepted abstracts to sessions directly from the abstract detail view |
| **Room Type Edit/Delete UI** | Complete the accommodation UI (API already exists) |
| **Accommodation Booking UI** | Full booking creation and management interface |
| **Registration Delete Button (UI)** | Surface the existing delete API in the admin panel |
| **Sent-email content preview ("see what was sent")** | The per-entity Email History card (registration/speaker/contact sheets) shows metadata only — `EmailLog` stores `to/cc/subject/template/status/timestamp` but **no body**. Add a `bodyHtml @db.Text` (nullable, additive) column populated by the `sendEmail` wrapper with the exact rendered HTML that went out (post-branding/CSS-inline/per-recipient tokens — the only accurate "what was sent"; re-rendering from the template would be wrong), plus a **"View"** action per history row → a preview dialog (reuse the desktop/mobile email-preview dialog). Pre-feature rows show "content not captured". **Decision needed:** store body for ALL sends (full auditability — recommended) vs scoped (transactional/cert/bulk only) and/or a retention sweep (bodies ~10–50 KB each; metadata kept regardless). Requested June 24, 2026. |
| **Analytics Dashboard** | Registration trends, revenue summary, check-in rate, abstract acceptance rate by event |
| **Waitlist Management** | Automatic waitlist promotion when registrations are cancelled |
| **Resilience helper (`src/lib/resilience.ts`)** | Shared `withTimeout` / `withRetry` (jittered backoff) / `CircuitBreaker`. Closes the audited gap: Stripe/Zoom/Anthropic SDK calls lean on default timeouts, no bounded-retry, no breaker (repeated failures each pay full timeout). **Decided design:** retry opt-in never default; only reads + idempotent writes; baked-in retryable classifier (5xx/429/network/timeout, never 4xx) with override; in-memory breaker state (same trade-off as `checkRateLimit`, pluggable interface for future Redis); centralized timeout table. **Phasing:** P1 ship helper + tests, no call-site changes; P2 wrap Zoom client / safe-fetch / email send / **Prisma client via `$extends` query middleware** (added 2026-06-01 — Sentry 111629996 ETIMEDOUT pattern is the canonical retryable DB case; the per-error classifier shipped in `67cc437` already exposes a `retryable` flag the wrapper would consume); Stripe idempotency-key retry is a separate, riskier PR — NOT in scope. **Cheap precursor mitigation (file-level, no helper needed):** add `?connect_timeout=15` to `DATABASE_URL` so a dead-pool-slot pickup fails in 15s instead of the 75s OS-kernel default — turns 75s user-perceived hangs into 15s recoveries while we wait on the helper. Full design discussion in session 2026-05-18. |

### Deploy / Infrastructure Hardening (deferred — added June 16, 2026)

Driven by **INC-001** (on-box `docker build` froze the swapless host; see
[docs/INCIDENTS.md](INCIDENTS.md)). Swap (4 GB) is already added as the cheap
insurance; these are the durable fixes, deferred for a future pass.

| Priority | Item | Detail |
|---|---|---|
| ✅ SHIPPED (2026-07-01) | **Build the Docker image in CI → push to ECR → box pulls** (incident action item #2) | **The actual fix for the OOM class + the ~8-min on-box build.** **AWS done:** ECR repo `803726282629.dkr.ecr.ap-south-1.amazonaws.com/ea-sys`, GitHub-OIDC push role `ea-sys-gha-ecr-push` (no stored keys), ECR-pull on the box instance role. **Step 1** (`a25cc35`): a `build-push` workflow job builds the **web** (`Dockerfile`) + **worker** (`Dockerfile.worker`) images on GitHub runners and pushes them to ECR (`:<sha>` + `:latest`, `worker-<sha>` + `:worker-latest`). **Step 2** (`e118830`): `docker-compose.prod.yml` (`image:` from `EA_SYS_WEB_IMAGE`/`EA_SYS_WORKER_IMAGE`, `build:` kept as fallback) + `deploy.sh` (ECR-login + `docker compose pull`, on-box-build fallback) + the deploy job now `needs: build-push` and passes `IMAGE_TAG=<sha>`; **migrations run from the pulled worker image** (`docker run --user root <worker-image> npx prisma migrate deploy` — it ships the Prisma CLI, so **DB creds stay in `.env`, never in GitHub**). **Net:** SSH deploy ~8 min → ~1–2 min; the box never runs a memory-heavy build; a pull failure falls back to on-box build; a migration failure aborts before the nginx swap (old slot keeps serving); rollback = `IMAGE_TAG=<old-sha> bash scripts/deploy.sh`. Source maps still upload from the CI `next build` step. **Image hygiene done same day (`7092f8a`):** `provenance: false` + `sbom: false` on both build steps (stops the ~4 untagged attestation manifests/deploy) + an **ECR lifecycle policy** (expire untagged after 1 day; keep the 10 most-recent tagged = ~5 deploys rollback) + `scripts/docker-prune.sh` now trims old pulled `:<sha>` images on the box (keep newest 3 web + 3 worker). Gotcha recorded in [AWS_OPERATIONS §5.x](AWS_OPERATIONS.md): you can't `batch-delete-image` an untagged **child of a manifest list** (`ImageReferencedByManifestList`) — the pre-`provenance:false` attestation children age out only when their parent `:<sha>` tag rotates past keep-10. **Remaining follow-up:** update the cold-standby runbooks (recovery becomes pull-not-build) + the LOW cross-region-replication item below. |
| LOW | **ECR cross-region replication → Singapore (DR)** | ECR lives in `ap-south-1` (Mumbai) — same region as the box + Supabase. A **box-only** loss is covered (replacement box pulls fast), but a **full Mumbai-region** loss also takes ECR down, so a Singapore recovery box couldn't pull. Enable ECR **registry replication** to `ap-southeast-1` (where the DR S3 bucket already is); every push then auto-copies images there. One-time registry setting + small storage cost. Pairs with the standby-box + Supabase-PITR DR plan. |
| MEDIUM | **`mem_limit` on the prod containers** (incident action item #5) | Hard-bound each container's memory in `docker-compose.prod.yml` so one container/build can't consume all host RAM. Belt-and-braces alongside the CI fix. |
| LOW | **Memory + disk metrics → CloudWatch + alarm** (action item #3) | The CloudWatch agent ships *logs* only; default EC2 metrics don't include memory. Add the mem/disk metrics + an alarm on `mem_available < 500 MB` so pressure pages *before* a freeze. |
| LOW | **External uptime check on `/api/health`** (action item #4) | Route 53 health check or UptimeRobot — catches a frozen-but-"running" box (EC2 status checks don't). |
| — | **Instance sizing — NOT recommended as the fix** | Bumping t3.large (8 GB) → t3.xlarge (16 GB) would give the build headroom, but it's **~+$60/mo (≈2×) of always-on RAM for a few seconds of transient build need**, and it doesn't fix the root cause (building on the prod host) — a future heavier build could still approach the higher ceiling. With swap already added (freeze → slow-down) and the CI/ECR fix above (box never builds), upsizing is unnecessary. Revisit only if the *runtime* footprint (not the build) genuinely outgrows 8 GB. |

### DR / backup + nginx hardening (added June 30, 2026)

Surfaced during the conference-readiness + backup review. None blocking; verified
context in [infra/dr/](../infra/dr/) and the DR memory.

| Priority | Item | Detail |
|---|---|---|
| MEDIUM | **nginx: HTTP/2 + security headers on the box** | **Reconciliation DONE Sep 24, 2026:** [`deploy/nginx.conf`](../deploy/nginx.conf) is now the live file itself and the snapshot is gone ([`deploy/NGINX.md`](../deploy/NGINX.md), `npm run nginx:drift`). Still open from the original finding: The box is MISSING vs the intended config: **HTTP/2** (`listen 443 ssl`, no `http2`) + **security headers** (`X-Frame-Options` / `X-Content-Type-Options: nosniff` / `Referrer-Policy`). Most other deltas (gzip, `/_next/static` caching, agent-SSE buffering) are already handled by Next.js itself, so low-impact. **Fix = targeted on-box edits** (add `http2 on;` + the `add_header` lines) — Certbot manages this file, so do NOT wholesale-replace it. Copy each change into `deploy/nginx.conf` afterwards. |
| LOW | **nginx config → S3 DR backup cron** | The live nginx file is NOT in the scheduled S3 DR backup (only `db/` + `uploads/` + `env/` are). Add a daily `aws s3 cp /etc/nginx/sites-available/ea-sys s3://ea-sys-dr-singapore/nginx/$(date -u +%F).conf …` line mirroring the `.env` backup, so a box rebuild has the exact config. The repo snapshot is the interim backup. |
| ✅ DONE (2026-06-30) | **DB RPO tightening — 2h day / 4h night** | Applied: crontab now `0 2,4,6,8,10,12,14,16,18,22 * * *` UTC = ≤2h RPO Dubai 08:00–22:00, ≤4h overnight (10 dumps/day; script unchanged). Docs ([infra/dr](../infra/dr), AWS_OPERATIONS §2.4) + memory synced. |
| LOW | **Supabase PITR (true zero-RPO)** | Snapshot dumps still lose up to the window (2h/12h) of new rows on a Supabase-loss. PITR (~$25–50/mo) gives seconds-level recovery. Worth it for payment-critical events — though **Stripe is already the payment system-of-record** (the invoice-reconciliation worker recovers payments), so the real exposure is lost DB rows (registrations), not payments. |
| LOW | **DB pool burst headroom** | Verified `connection_limit=10&pool_timeout=15` on the box (fine for the authenticated-desk conference profile). For a heavy public registration-open burst, bump to 15–20 in the box `.env` + `scripts/deploy.sh` (env change needs a deploy, not a restart). Optional. |

### Audit Hardening Backlog (deferred from the May 18, 2026 multi-agent review)

The May 18 review (supervisor + React/Prisma/backend/architecture agents)
fixed the 6 source-verified BLOCKER/HIGH findings in commit `ff3b7e0`
(see CLAUDE.md "Recent Features"). The items below were **corroborated by
the reviewers but consciously deferred** out of that batch. Ordered by
severity; each is independently shippable. None is a product feature —
this is correctness / security / silent-failure debt.

| Severity | Item | Risk & recommended direction |
|---|---|---|
| ~~HIGH~~ ✅ | **Accommodation overbooking TOCTOU** — **CLOSED June 23, 2026** (audit Round 2 / DATA-2, commit `bfc7596`: atomic `updateMany` with `bookedRooms < totalRooms` predicate in the service + the PUT room-change/reinstate paths; test updated). Original detail kept for history: `accommodation-service.ts` (~210-255) and `accommodations/[accommodationId]/route.ts` (~188-222) read `roomType.findUnique`, check `bookedRooms >= totalRooms` in JS, then unconditionally `increment` — no row lock, two concurrent bookings on the last room both pass. The "can't double-book by construction" comment is false. Fix: `$executeRaw` conditional `UPDATE … SET bookedRooms = bookedRooms + 1 WHERE id = ? AND bookedRooms < totalRooms` and check affected rows (Prisma can't express a column-to-column `updateMany` predicate). |
| ~~HIGH~~ ✅ | **Registration DELETE destroys a shared Attendee** — **CLOSED June 23, 2026** (audit Round 2 / DATA-6, commit `bfc7596`: deletes the Attendee only when `registration.count({ attendeeId, id: { not } }) === 0`, inside the same tx). Original detail kept for history: `registrations/[registrationId]/route.ts` (~601) unconditionally `attendee.delete`s after `registration.delete`; Attendee can be shared across registrations (orphan-reuse + email-change clone). No `onDelete` on the FK → P2003 fails the whole delete, or orphans a still-referenced person. Fix: only delete the Attendee when `registration.count({ attendeeId, id: { not } }) === 0`, inside the same tx. |
| ~~HIGH~~ ✅ | **`PricingTier.soldCount` double-leak** — **CODE FIX SHIPPED June 29, 2026** (tier-aware seat model, see the ✅ entry in the priority list above; this table row had gone stale). The one-time data reconciliation remains deferred by owner decision (July 24: no past events need limits). Original detail kept for history: Bigger than first written. Public register increments **either** the tier **or** the ticketType (tier path skips ticketType); admin/service add always increments the ticketType (never the tier — documented). But cancel/delete/type-change/bulk-type/MCP **unconditionally decrement the ticketType**. So a **public + tier** registration cancelled = the tier counter leaks up (never released → phantom sell-out) **and** the ticketType counter leaks down (decremented for something it never counted → can go negative → oversell). Fix is a **routing** change (release the counter that was actually incremented), not an added decrement, applied across ~5 sites. **Full analysis + worked example + fix plan in the subsection right below this table.** |
| ~~HIGH~~ ✅* | **Stripe post-payment side-effects are fire-and-forget, handler returns 200** — **ADDRESSED June 23, 2026** (audit Round 2 / DATA-5, commit `09dab42`: a new `invoice-reconciliation` worker job — every 10 min, advisory-lock 1006 — recovers PAID registrations with a PAID `Payment` but no `INVOICE`, re-running `createPaidInvoice`+`sendInvoiceEmail`; idempotent). *The stronger in-tx **outbox** variant below remains OPTIONAL if you want guaranteed-at-source delivery rather than a reconciler. Needs the worker container redeployed to run. Original detail kept for history: `webhooks/stripe/route.ts` (~122-203): invoice + confirmation email run in a detached IIFE after the tx; failure = customer is PAID but never gets invoice/confirmation, permanently, Stripe won't retry, no reconciler. Fix: persist an outbox/intent row in the same tx that flips PAID; drain via an idempotent reconciliation cron (`createPaidInvoice` already promotes-in-place). |
| ~~HIGH~~ | ~~**Registrant invoice/quote routes missing `denyFinance`**~~ | ~~`registrant/registrations/[id]/quote`, `…/invoices`, `…/invoices/[invoiceId]/pdf` — the non-registrant branch scopes by org only; a MEMBER has an org so passes. Add `denyFinance(session)` on the non-registrant branch (registrant-owned access stays exempt).~~ **CLOSED — Core Stability Pass #1, June 1, 2026.** Three routes gated on the non-registrant branch with `denyFinance` + `apiLogger.warn`; REGISTRANT owner path stays exempt. Regression net: 7 tests in `__tests__/api/registrant-finance-routes.test.ts` pin MEMBER → 403 FINANCE_FORBIDDEN before any DB read. |
| MEDIUM | **`refreshEventStats` lost-update** | Fire-and-forget full recompute with no concurrency control; under a burst the last racing `upsert` wins and may have read a pre-burst snapshot → dashboard counts lag with no self-heal. Fix: serialize per-event (in-proc mutex/debounce) and/or a periodic reconcile; `await` where correctness matters. |
| ~~MEDIUM~~ ✅ | **~8 silent `safeParse`→400** — **CLOSED / not reproducible** (audit Round 2, June 23 2026: a sweep of ~110 `safeParse` sites found **0** missing an `apiLogger.warn` — the earlier "~8 remain" claim was stale). Original list kept for history: `abstract-themes` POST/PUT, `review-criteria` POST/PUT, `promo-codes` POST/PUT, `notifications/read` POST, `email-logs` GET, `registrations/[id]/email` PATCH (Zod branch). Add `apiLogger.warn` via the existing `zodErrorResponse()` helper. Violates the owner's #1 rule. |
| MEDIUM | **Money rounding/discount divergence** | Stripe `payment-confirmation` email recomputes `basePrice*taxRate` ignoring `discountAmount` and skips `round2` — disagrees with the invoice PDF and `computeRegistrationFinancials` by cents for promo+tax registrants. Fix: build the email totals from `computeRegistrationFinancials`. |
| MEDIUM (mostly ✅) | **Frontend silent failures** | ✅ **DONE June 26:** (a) registrant portal no longer renders "not registered" on a failed fetch — `e/[slug]/my-registration/page.tsx` branches on `isError` (red "your registration is safe" card + Try-again `refetch`) + logs; (b) `bulk-tag-dialog.tsx` `handleSubmit` now catches a failed `onSubmit` → `toast.error` + console.error + keeps the dialog open (covers both registrations + speakers callers); (c) **MEMBER write-button 403s:** new client-safe `canWrite(role)` ([src/lib/can-write.ts](src/lib/can-write.ts), {SUPER_ADMIN,ADMIN,ORGANIZER}) now gates the abstracts page's CSV-import / Email-All / Add-Abstract buttons (were `!isSubmitter && !isReviewer`, so MEMBER saw them → 403). The **registrations** list + detail-sheet half was already resolved by the June ONSITE/desk-allow work — MEMBER is a legitimate registration-desk role there (`REGISTRATION_DESK_ALLOW = [ONSITE, MEMBER]`) and management actions are gated by `isDeskOperator` (which includes MEMBER); (d) **GET-load swallows surfaced:** a triage sweep across ~13 client data-loaders added an `else`/`catch` `console.error` to every GET data-LOAD fetch that ignored `!res.ok`, plus a `toast.error` on the PRIMARY-content loads (content editor, event + org settings, hotels/bookings, payment-status, my-registration — log-only on secondary loads like the users list / branding banner / agreement card). Action/mutation handlers untouched. **FINDING CLOSED.** |
| MEDIUM | **Add-Registration dialog vs full-page drift** | The quick-add dialog never sends `pricingTierId`/`sponsorId`, silently producing tier-less registrations that break "Registrations by Tier" + finance reporting. Port the picker or extract a shared form component. |
| MEDIUM | **MCP finance boundary / OAuth role snapshot** | Finance/MEMBER redaction is enforced only in the in-app agent route; the MCP HTTP path has none, and OAuth access tokens snapshot role at consent and never re-check (a demoted ADMIN keeps a finance-exposing token up to 90 days). Bounded today (MEMBER can't mint keys; consent UI RBAC) but fragile. Fix: move the finance/read-only decision into `runTool` keyed off live role from `token.userId`; revoke tokens on role change. |
| MEDIUM | **Blue-green has no expand/contract guardrail** | `scripts/deploy.sh` runs `prisma migrate deploy` while the old container still serves traffic; safe only because every migration has been additive by convention. The reviewer migration proves destructive ones get written. Add a CI check rejecting `DROP`/`RENAME`/`SET NOT NULL`/enum-value-removal in migration SQL unless an explicit `EXPAND_CONTRACT_OK` marker is present; document the two-phase requirement. |
| LOW | **MCP CORS** | `mcp-cors.ts` reflects any `*.anthropic.com`/`*.claude.ai` origin with `Allow-Credentials: true`. MCP is token-auth (no cookies) so impact is bounded — drop `Allow-Credentials` for the MCP transport or use an exact-origin allowlist. |
| ~~LOW~~ ✅ partial `d5ba791` | **Doc drift** — SHIPPED June 26: fixed the `src/middleware.ts`→`src/proxy.ts` (Next 16.1 rename) references on the 4 current-description lines + the stale stdio-MCP "drifts" note (both now share `registerAllMcpTools()`). **Still open:** the "0 silent Invalid-input paths remain" claim is false (a separate sweep — not addressed in this pass). |

#### P1.1 detail — `PricingTier.soldCount` double-leak (investigated June 24, 2026; deferred for a dedicated pass)

Investigating the "one-way leak" row above revealed it's a **two-direction** bug, and the
naive fix (just add a tier decrement) makes it **worse**. Captured here so the implementer
has the full picture before touching **live capacity counters**.

**Two counters.** Each `TicketType` has `soldCount`; if it uses pricing tiers, **each
`PricingTier` also has its own `soldCount`**. A registration increments exactly **one** of
them — *which* one depends on the create path:

| Create path | Has a tier? | Increments |
|---|---|---|
| Public register | yes | **`PricingTier.soldCount`** (ticketType untouched) |
| Public register | no | `TicketType.soldCount` |
| Admin / service add | yes | **`TicketType.soldCount`** (tier untouched — intentional, documented in `registration-service.ts`) |
| Admin / service add | no | `TicketType.soldCount` |

**The decrement side** — cancel, delete, type-change, bulk-type, and the MCP
`update_registration` / `bulk_update_registration_status` paths — **all unconditionally
decrement `TicketType.soldCount`** and never touch a tier counter.

**So the only broken case is a PUBLIC + TIER registration**, and it breaks both ways.
Worked example — Physician type (cap 100) with an Early Bird tier (cap 30):
1. 10 register publicly on Early Bird → `EarlyBird.soldCount = 10`, `Physician.soldCount = 0`.
2. 3 cancel → cancel decrements **Physician** ×3 → `Physician.soldCount = -3`; `EarlyBird.soldCount` stays 10.
- **Tier leaks up:** Early Bird reads 10/30 though only 7 are active → 3 phantom seats burned → tier sells out early.
- **Ticket type leaks down:** `Physician.soldCount = -3` → wrong dashboard counts **and** the `soldCount < quantity` guard now permits oversell.

**Discriminator** for "this reg incremented the tier (so release the tier, not the type)":
`createdSource === "PUBLIC_REGISTER"` **and** `pricingTierId != null` **and** in-person
(`attendanceMode !== "VIRTUAL"` — virtual skips all capacity).

**Fix plan (own pass, NOT a loop tick):**
1. Shared helpers `releaseSeat(tx, reg)` / `reclaimSeat(tx, reg)` that pick tier-vs-ticketType from `(createdSource, pricingTierId, attendanceMode)` and adjust that counter, **guarded `soldCount > 0`** (via `updateMany`) so it can never go negative.
2. Apply at all ~5 sites in place of today's unconditional ticketType decrement/increment: registration PUT (cancel **+** reactivate **+** type-change), DELETE, bulk-type, MCP `update_registration` + `bulk_update_registration_status`. Type-change = release-old + claim-new through the same helpers.
3. Tests: public-tier cancel releases the *tier*; admin-tier cancel releases the *ticketType*; non-tier cancel unchanged; reactivate re-claims the right counter; type-change moves correctly; never goes negative.
4. **Follow-up (separate):** this stops *new* drift only. Counters already drifted from past cancellations need a **one-time reconciliation script** — recompute each `TicketType.soldCount` / `PricingTier.soldCount` from the row-truth (count of non-cancelled registrations, routed by the same discriminator) and reset. Run once after the code fix deploys.

**Risk:** live production capacity counters — a wrong discriminator corrupts counts the other way (oversell / false sell-out). Hence careful + fully-tested, not rushed.

### Seat capacity follow-ups (shipped v1 July 24, 2026 — commit `6a816ac9`)

v1 = type + tier seat limits settable from the Registration Types page (empty =
unlimited 999999 sentinel), sold/limit display, and the opt-in public "N seats
left" (gated by the now-wired **Show Remaining Tickets** toggle, default OFF).
Owner decisions locked at the time: independent counters (tier caps public
sign-ups; type caps admin/desk adds + tier-less types — NO dual-count), no data
repair, dormant Maximum Attendees/Waitlist settings left as-is. **The
independent-counters decision was REVERSED Sep 8, 2026** (the type limit is the
ceiling over its tiers; see the struck row below). Consciously deferred:

| Item | Note |
|---|---|
| ~~**Event-level total cap (Option B)**~~ ✅ **SHIPPED July 24, 2026** (commit `0b4be2f4` + review fixes) | `Event.maxAttendees` column + `Event.seatCount` counter; raw conditional-UPDATE claim; recompute-on-set under FOR UPDATE; hard-blocks public/single paths (`EVENT_FULL`), imports/bulk bypass with warn; HYBRID stays open for virtual; +10 real-Postgres tests. Adversarial review: HIGH-1 (bulk cross-event grouping) + MED-1 (CSV cancelled-row phantom seat, also closed old M6) fixed same day. **Review LOWs deferred:** L1 oversell-report race (log-accuracy only), L2 cap-tx commits before the main event update (matches the accepted split-PUT posture), L3 the recompute tx is a new `db.$transaction` site for the Phase-2 `tenantTransaction` sweep, L4 theoretical predicate footnote (PUBLIC_REGISTER row with tier but null ticketTypeId — no write path produces it). |
| **Waitlist** | "Enable Waitlist" toggle + `WAITLISTED` enum still advertise behavior that doesn't exist (no model/promote logic — Near-Term item 19). Owner: leave for now. |
| ~~**True total-across-tiers cap**~~ ✅ **SHIPPED Sep 8, 2026** | Trigger: OOPVF2026, a 35-seat "Delegate" type that sold 107 through an unlimited Standard tier. The type's seat limit is now the hard ceiling over all of its tiers plus staff adds; tier limits are sub-caps. Enforced inside the shared seat appliers (a tier claim/release also moves the type), `TicketType.soldCount` counts every seat under the type (one-time recount migration `20260908100000`, reconcile script updated), the ticket-type PUT recounts from the rows under a row lock when a limit is set, public availability = min(tier, type) with a `seatLimited` flag. Bulk reactivation still bypasses with a warning; **imports are refused at a type limit** (409, unlike the event-wide cap) pending an owner call. Post-deploy: run `docker exec ea-sys-worker npx tsx scripts/reconcile-soldcounts.ts --write` once if a registration landed in the blue-green window (prod checked Sep 8: zero drift). Adversarial review same day: H1 (limit written outside the locked recount), M1 (tier→type lock order deadlock), M2 (stale-quantity guard), M3 (same-type re-tier refused when over limit) all fixed in-band. |
| **MCP `create_ticket_type`/`update_*` quantity param** | MCP tools don't expose `quantity` yet — agents can't set seat limits (dashboard-only, like prices). Add if asked. |
| **Legacy-row reconciliation (MED-1)** | `reconcile-soldcounts.ts --write` still held; pre-June-5 public+tier rows have `createdSource = NULL`. Re-run the dry-run before relying on a TIER limit (the type counter now recounts itself whenever a type limit is set) to any pre-June-29 event. |
| **Admin-create ignores tier counters** | Deliberate (courtesy seats don't burn paid Early Bird inventory) — documented in `registration-service.ts` + both dialog helper texts. "Registrations by Tier" tile (row counts) stays the authoritative per-tier report. |

### Charge-to-another-account follow-ups (v1.1 — shipped v1 May 19, 2026)

v1 (reusable `BillingAccount`, 1-invoice-per-reg, optional PO ref,
per-reg guarantor) is live. Consciously deferred, each independently
shippable, none blocking v1:

| Item | Note |
|---|---|
| **Public "who pays" step** | Self-register lets the doctor say "my institution pays" → either pick an existing active payer **attached to this event** (via the EventBillingAccount junction, May 20 refactor) or create a `needsReview` row that auto-attaches to this event in the same tx so finance dedupes from Settings → Billing. Schema + routes ready; only the public form UI is missing. |
| **Quick-Add dialog picker** | The fast add-registration *dialog* still has no payer picker (consistent with its existing pricingTier/sponsor gap — the full-page form is the tier/payer surface). |
| **Standalone MCP `list/create_billing_account`** | Agent can already assign an existing payer via `create_registration`/`update_registration` `billingAccountId`; payer *creation* stays a Settings task. Add the two org-level tools if agent-driven payer creation is needed. |
| **Registrations-list "Payer" column + CSV** | Detail sheet shows the payer; list/export don't yet (mirror the pricingTier-column follow-up pattern). |
| **AR aging by payer** | Detail GET returns "registrations by payer"; full invoiced/paid/outstanding aging + a "send all to Pfizer" action is v2. |
| **VAT reverse-charge by payer** | v1 prints the payer `taxNumber` on the invoice but does NOT change the tax rate. Cross-border B2B reverse-charge / exemption needs explicit finance sign-off — finance-correctness landmine, do not auto-apply. |
| **Consolidated invoicing** | One invoice → many doctors → one payer. Breaks the 1:1 Invoice↔Registration model + `InvoiceCounter`; schema leaves room (group-by-payer is additive). |
| **Auto-revert on non-payment** | `attendeeIsGuarantor` stores intent; reverting an unpaid third-party reg to attendee-owed is a manual finance action in v1. A dunning/age-out cron is v2. |
| **Quote/confirmation email recipient** | v1 redirects the invoice/quote **PDF** bill-to to the payer, but the confirmation email is still addressed `to: <attendee>` (so the doctor gets a "please pay" quote). v1.1: when a payer is set, send the quote to the payer's billing email (and suppress the attendee "pay now" copy unless `attendeeIsGuarantor`). Flagged by the pre-commit review as a UX/flow nicety, not a correctness/security defect. |

### Hybrid attendance (in-person/virtual) follow-ups (v1.1 — shipped v1 June 12, 2026)

v1 is live: HYBRID events let registrants choose venue vs online; virtual gets
no barcode/badge, is uncapped (skips `soldCount`), is priced via the flat
`TicketType.virtualPrice`, and the confirmation email swaps the barcode for a
"joining instructions will be sent" message. Wired through the public form +
API, the service (admin REST + MCP), the admin full-page Add form, MCP
`create_registration`, and CSV import. Consciously deferred, each independently
shippable, none blocking v1:

| Item | Note |
|---|---|
| ~~**Admin mode-change qrCode minting**~~ ✅ SHIPPED June 26 | Switching a registration **virtual→in-person** left `qrCode` null (can't badge/check-in) **and** mis-handled `soldCount` (a virtual reg never consumed a seat, but cancel/reactivate/type-change still moved the counter). Fixed via a single seat-accounting model — [src/lib/registration-seat.ts](src/lib/registration-seat.ts) `holdsSeat`/`planSeatTransition`/`needsQrCode` (15 unit tests): a reg consumes a seat iff `status≠CANCELLED && IN_PERSON`. Both update paths (REST PUT + MCP `update_registration`) now route every `TicketType.soldCount` delta through it and lazily mint a barcode on virtual→in-person (in-person→virtual releases the seat, keeps the barcode for audit). Capacity-guarded (sold-out virtual→in-person hard-fails `CAPACITY_EXCEEDED`; reg stays virtual). New **Attendance** toggle on the registration detail sheet (HYBRID + non-reviewer). MCP `update_registration` gained `attendanceMode` (pkg 0.4.12). +3 integration tests. Adversarial review = no blockers; also closed a pre-existing REST IDOR (request `ticketTypeId` now event-scoped) + added `attendanceMode`/`qrCodeMinted` to the MCP audit. **Still deferred (review-flagged):** mode change does NOT recompute price/amount-owed (`virtualPrice` vs in-person — documented in the toggle + MCP description); the inline-Select TOCTOU (detail-sheet quick-actions don't send `expectedUpdatedAt`, so two concurrent seat-moving edits can double-release) is pre-existing + overlaps the P1.1 soldCount-reconciliation pass. |
| **Quick-Add dialog picker** | The fast add-registration *dialog* has no mode picker (consistent with its existing pricingTier/sponsor gap — the full-page form is the surface). |
| **Check-in UI for virtual** | Scanner already can't match a virtual reg (no qrCode), but the registrations-list "Check In" action should be hidden/disabled for virtual, and the check-in/attendance-rate KPIs should be computed over in-person only so on-site numbers aren't diluted. |
| **Dashboard in-person/virtual split** | Add an in-person vs virtual headcount tile (and "expected at venue" = in-person count). The `@@index([eventId, attendanceMode])` is already in place for the groupBy. |
| **Registrant self-service portal mode display** | `/my-registration` should show the attendee's mode (and any change is admin-only). |
| **Tier-windowed virtual pricing** | v1 virtual price is **flat** per ticket type (pricing tiers apply to in-person only). If virtual needs Early-Bird-style time-windowed pricing, that's a `PricingTier.virtualPrice` extension — scope separately. |
| **Virtual attendance certificates** | An *attendance* certificate for a virtual attendee should gate on **Zoom attendance** (the webinar attendance sync), not desk check-in — the cert eligibility assumption changes for virtual. |

### Webinar waiting room follow-ups (deferred from the June 23, 2026 code review)

The webinar **waiting room** shipped (June 23): producer-gated "Open the room"
admission, a branded lobby with a YouTube/Vimeo holding video + countdown,
per-event viewing mode (Zoom embed vs custom HLS stream), real-time presence
tracking (`WebinarPresence` + heartbeat + "Live now" console card + a "Joined"
registrations badge), and 5k-ready HLS-via-CDN wiring. A two-agent adversarial
review followed; the live/high findings were fixed in-band (commits `ebf766b`,
`9cdac92`, `517e1d4` — presence upsert race, LivePlayer auto-recovery, close/
re-open admit, hls-misconfig fallback, lobby-status micro-cache, MediaMTX probe
cache, admit signature re-mint, overrun cutoff). These remain deferred:

| Item | Note |
|---|---|
| ~~**Never-opened-room warning (#6)**~~ ✅ **SHIPPED July 27, 2026** | The LobbyCard shows a red **"The scheduled start has passed — the room is still closed"** alert (30s tick, hides once opened/closed or 30 min past the scheduled end) with the live **"N attendees are waiting in the lobby"** count via the presence poll; the public lobby's countdown label flips from "Starting any moment" to "Running a little late — you'll be admitted as soon as the host starts" 10 min past T-0. The manual-open model itself is unchanged (owner decision). |
| ~~**Operator visibility (#10)**~~ ✅ **SHIPPED July 27, 2026** | The webinar GET now returns `event.status`; on DRAFT events the LobbyCard shows an amber "DRAFT auto-opens the room for testing — published events wait for your click" note, and the open/close description states the room never opens automatically at the scheduled time. |
| ~~**Save-time hls/stream validation (#5 follow-up)**~~ ✅ **SHIPPED July 27, 2026** | Enforced at BOTH doors: the webinar settings PUT rejects **switching** viewingMode to `hls` unless the anchor's ZoomMeeting has `liveStreamEnabled` + `streamKey` (400 `HLS_STREAM_NOT_CONFIGURED`; an already-hls event saving its lobby message is not retro-blocked), and the room-open POST is the final gate — it refuses to open an hls room with no configured stream (closing is always allowed). 9 tests in `__tests__/api/webinar-hls-validation.test.ts`. |
| ~~**`lobby-status` eventType short-circuit (LOW)**~~ ✅ **SHIPPED July 27, 2026** | `computeLobbyBody` 404s any session whose event is not `eventType === "WEBINAR"`. |
| ~~**Stale `session.status` badge (LOW, cosmetic)**~~ ✅ **SHIPPED July 27, 2026** | For webinar events with lobby data loaded, the public page's Live/Ended badge derives from the FRESH `lobby.roomOpen` poll instead of the load-time `session.status` snapshot; "Ended" no longer shows while the producer keeps the room open past the scheduled end. |
| ~~**`LivePlayer` `onStreamStatusChange` ref (LOW)**~~ ✅ `d1999d9` | SHIPPED June 26 — the callback is read from a latest-value ref and dropped from the init-effect deps, so a non-memoized handler can no longer re-create the HLS player + 10s poll. |
| **Shared rate limiter (LOW, pre-existing)** | The in-memory `checkRateLimit` store resets on every blue-green deploy and is per-container — at 5k that briefly drops rate protection mid-deploy. Real fix is the long-deferred Redis-backed limiter; for now: don't deploy during a live 5k webinar. |

**Operational prerequisites (operator-run, not code):**
- **Phase 0 — Zoom embed Join:** flip the org's Zoom **Active SDK Mode dev → Production** and add `events.meetingmindsgroup.com` to the **prod** Meeting-SDK app's Marketplace **Embed allowlist** (the embed code/deps are verified sound; this is the one config gap behind the earlier Join error). Required only for the **Zoom-embed** viewing mode.
- **Verify the box's nginx `/stream/`** matches the now-committed `deploy/nginx.conf` block before any HLS-mode webinar (`npm run nginx:drift`; the file is the live box config since Sep 24, 2026).
- **CloudFront + Singapore DR origin failover** before a real **5k streamed** event — exact steps in `docs/LIVE_STREAMING.md §13`. The app is CDN-ready (`HLS_CDN_BASE` unset = direct origin, fine for dev/small events).

### registration-detail-sheet.tsx — staged refactor remainder (trigger-driven, May 20, 2026)

Steps A–E of the staged refactor shipped (commits `8ad760b`, `25b3299`,
`9cdf002`, `5e3d486`, `64dc640`). The sheet went from 2,174 lines to
~2,063 (~−110 net), gained 22 new unit tests (`registration-edit-mapping`
+ `api-fetch`), and we squashed one latent prop-revert race + the React
19 setState-during-render warning along the way. Three remaining steps
were graded "quality investment, not bug fix" and are deferred until a
trigger fires:

| Step | What it does | Cost | Risk | Trigger that justifies doing it |
|---|---|---|---|---|
| **F — functional updates + `setField(name, value)` helper** | Replaces ~94 `setEditData({ ...editData, x: v })` spreads with `setField('x', v)` + a functional updater. Removes the theoretical stale-closure bug surface and saves one render per keystroke. | ~1 hr | ⚠️ medium — 94 mechanical changes, typo risk in the field-name string. | (a) profiling shows real input lag, or (b) you're about to start step H (RHF), in which case skip F entirely — RHF obsoletes it. |
| **G — split into sub-components** | Extract `<AttendeeInfoSection>`, `<BillingDetailsSection>`, `<ChargeToControl>`, `<SponsorPicker>`, `<PaymentSummaryCard>`, `<ActivityTab>`. Sheet collapses to ~500 lines + 5 children of 150–300 each. **Biggest maintainability win** of all remaining steps. | half a day | ⚠️ medium — many prop-drilling touch points; each child needs the right state + callbacks. | (a) the file passes ~3k lines, or (b) the next feature you add to this sheet would touch >2 sections and feels painful to navigate. |
| **H — react-hook-form + Zod migration** | The big one. Replaces the giant `editData` state + `onChange` spreads + `saveEdits` payload assembly with RHF. Per-field re-renders, dirty/error tracking free, validation hooks into the route's existing Zod schema. | 1 day | 🔴 highest — touches every input + the populate + the save path + the Cancel/dirty-state UI. | (a) a feature needs per-field control (autosave-on-blur, async field validation, optimistic updates), or (b) React/Next upgrade flags the form's controlled-input pattern as a build error. Do **after** G (the surface area shrinks; the migration becomes per-section instead of all-at-once). |

**Recommended sequence when a trigger fires**: G first (it's the prerequisite
for a clean H), then H if needed, then F is moot. Skipping straight to H
without G is possible but doubles the diff size of the single PR.

### Registration & finance UX follow-ups (deferred July 7, 2026)

Consciously deferred out of the July 7 "no-auto-save" refactor (commit `334d57a`)
and the adjacent finance-UX / registration work. None blocking; each is
independently shippable.

| Item | What it does | Cost | Trigger / notes |
|---|---|---|---|
| ~~**M2 — reset staged tier pick on Edit**~~ | **STALE (verified July 16)** — the tier picker no longer has a separate staged `pendingTierId`/Apply; it moved INTO the edit form (`editData.pricingTierId`, staged + committed by Save like every other field, with the `tierSelectionRequired` guard). The orphaned comment describing the old state was removed (`8757020d`). | — | Closed. |
| ~~**"Requires Approval" on the ticket-type form**~~ ✅ **SHIPPED July 16 (`8757020d`)** | "Requires approval" checkbox on the registration-TYPE add/edit dialog (create + update routes accept + persist it); a tier's own approval setting still overrides when a tier is picked. | — | Shipped. |
| **Quote/invoice PDFs — show `VAT (0%)` line** | The on-screen Payment Summary now **always** renders the tax line (`VAT (0%) 0.00` at 0%); the quote/invoice **PDFs** still omit it at 0%. Product call: match the screen (always show the line) or keep omitting a $0 tax row on print. | ~20 min | Only if the screen/PDF mismatch bothers finance. [quote-pdf.ts](../src/lib/quote-pdf.ts) / [invoice-pdf.ts](../src/lib/invoice-pdf.ts) `drawTotals`. |
| **Re-tier L1 — regenerate invoice/quote on re-tier** | Giving an unpaid reg a courtesy tier (Apply) re-stamps `originalPrice` and the live financials update everywhere, but any **already-generated** quote/invoice PDF isn't re-rendered. | ~30 min | When an admin re-tiers a reg that already had a quote/invoice issued. |
| ~~**Re-tier L2 — reject simultaneous type + tier change**~~ | **STALE (verified July 16)** — `resolveRepricing` (the shared re-tier resolver) explicitly VALIDATES a provided tier against the NEW type when both change, and the detail sheet's `tierSelectionRequired` guard makes the combined change the required flow for tier-priced types. Not ambiguous anymore; a guard would break the supported path. | — | Closed. |
| **Resident "official letter" — capture the file** | The public register form shows a Resident/Trainee "upload an official letter" **notice** (text-only, shipped July 7). Actually capturing + storing the file (additive `Attendee` column + upload UI + dashboard display) was deferred per the organizer's "text only" choice. | ~half day | If the organizer later wants the letter collected in-system rather than emailed/brought out-of-band. |

### Worker DB pool pressure: staggered, now a watch item (August 12, 2026)

Two database events on 12 August, **zero in the preceding four weeks** of
SystemLog history:

```
06:30:15  DB connection pool timeout   P2024, crm-reminders lease claim (ours)
06:45:50  DB connectivity timeout      code 110, Supabase side
```

Both were handled: the first is classified retryable so the tick skipped and
ran five minutes later, the second fired the one-summarized-alert-per-outage
email by design. Nothing was lost.

**Fixed:** the cadence convergence behind the first one. Nine sub-hourly
pollers were all bare step expressions, so eight jobs ticked on the same second
against a pool of ten. Phases staggered, peak now 4
(`7669bae2`), pinned by `__tests__/lib/worker-cadence-stagger.test.ts`.

**Watch, do not act yet (n=2):** whether the pair recurs. The plausible single
story is a slow database first, both symptoms after: queries hold connections
longer, the pool empties at the convergence, and a connection attempt times out
soon after. If it recurs after the stagger, that story is wrong and the next
levers are the pool size (`connection_limit=10`, `pool_timeout=15`; prod uses
~24 of `max_connections=90`, so there is headroom) and Supabase-side latency.
**Size the pool, keep the timeout modest**: a long timeout hides
under-provisioning behind slow hangs.

Useful query:

```sql
SELECT date_trunc('day',timestamp)::date, count(*) FROM "SystemLog"
 WHERE message LIKE '%DB connection%' GROUP BY 1 ORDER BY 1 DESC;
```

**Also settled this day, and recorded elsewhere rather than here:** production
was authenticating to AWS as an IAM user holding `AdministratorAccess`, via a
long-lived key in the box `.env` that overrode the instance role. The
`ses:env-credentials-in-use` warn line is what surfaced it. Full sequence and
the ordering trap (three documented IAM permissions had never actually been
attached, and were working only because the admin key covered them) are in
`docs/runbook-ses.md` §"Retiring an env credential" and `docs/INFRA_OPS.md` §1.

### Privileged maintenance lane review: live fix + all HIGHs SHIPPED; guard rails deferred (August 11, 2026)

Three-lens adversarial review of the multi-tenancy item 5 commits (`2b74dee4`,
`f763016c`, `fdf54c3c`): **0 BLOCKER / 4 HIGH / ~10 MED / ~8 LOW**. The live
finding and all four HIGHs shipped in `86e6da6e`. Owner-selected scope; the
rest is here.

**The meta-lesson, worth carrying:** two of the four HIGHs were surfaces I
missed because I enumerated the worker jobs by name rather than transitively
from `worker/jobs/*.ts`. Both misses were sibling modules inside jobs whose
main module I did find. That is the same "did anything actually call it?"
question that produced the optimistic-lock and `orgCtx` ternary findings on
Aug 10. **When rebuilding a surface list, walk the import graph, not the
directory listing.**

| # | Sev | Finding | Status |
|---|-----|---------|--------|
| **M-B** | MED | **A revert of any `dbOperator.` back to `db.` passes everything.** The allowlist gate is one-directional: it fails on an *unlisted* file that imports the lane, but never checks an *allowlisted* file still uses it. Two modules now have distinct-fake tests that catch it; the other nine do not. **Fix:** add a reverse check so each `OPERATOR_LANE_ALLOWLIST` entry must still contain `dbOperator`, which forces a revert to be a deliberate two-file edit. | Deferred. |
| **M-C** | MED | **Nothing asserts at boot that the lane is genuinely privileged.** If `RLS_SET_LOCAL=1` but `DATABASE_URL_OPERATOR` is unset or equal to `DATABASE_URL`, `dbOperator` IS `db`, so it carries `tenant-set-local` and every wired scan runs in whatever lane it happens to be in (usually none, so zero rows). The instance boots green and nothing errors. **Fix:** mirror the existing `rls-assert` tripwire: under `RLS_SET_LOCAL=1`, refuse to boot unless the operator URL is set and distinct, and assert `row_security_active()` is FALSE for `dbOperator`. | Deferred. |
| **M-D** | MED | `getInfraSnapshot`'s `scope` defaults to `{ kind: "platform" }`. A fail-OPEN default in the one function choosing between the privileged lane and a tenant filter. Both callers pass explicitly today. **Fix:** make it required. | Deferred. |
| **M-E** | MED | **The two webinar sync functions read before entering the lane.** `webinar-recording-sync.ts:47` and `webinar-attendance.ts:139` do `db.zoomMeeting.findUnique` *before* their `runWithTenant`. ZoomMeeting is policied, so on the platform that read fail-closes and both jobs become permanent no-ops. Wiring the worker's candidate scan moved the death one statement later without curing it, and the comments I added to those workers claim otherwise. **Fix:** select the event org in the candidate scan and pass it down, or run the resolving lookup on `dbOperator`. | Deferred. |
| **M-G** | MED | The gate never scans `prisma/`, `tests/`, `e2e/`. `prisma/seed-*.ts` is on the platform-bootstrap path and `tests/tenancy/` connects to a real Postgres. **Fix:** add the roots; `tests/tenancy/` probably wants an explicit allowlist entry rather than exclusion by omission. | Deferred. |
| **M-H** | MED | The gate greps the identifier `dbOperator`, so a hand-built `new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_OPERATOR })` gets the same owner connection and passes CI. **Fix:** add the env var name to the same allowlisted-import check. | Deferred. |
| **M-I** | MED | Nothing pins that a scope-aware counter carries the org filter. Omitting it compiles, passes the route test (which asserts the argument, not the queries), and on master returns identical numbers. **Fix:** a test driving the three fetchers with an org scope against a mock client, asserting every captured `where` is scoped. | Deferred. |
| **M-F** | MED | `tenant:no-org-lane` fires on a routine path. `speakers/route.ts` is org-null by design for a linked SUBMITTER/REGISTRANT reader, so every submitter page view now writes a warn row that persists 30 days. **Fix:** an `{ expected: true }` opt-out that downgrades to debug where org-null is the designed case. | Deferred. |
| **M-2** | MED | The gate is an allowlist of swept files, not a detector of unswept ones. A scan found **20** `route.ts` files touching a policied model with neither `runWithTenant` nor `dbOperator`, several outside the documented identity deferrals (`events/[eventId]/tags`, `speaker-agreement-template`, `registration-types`, the main public event API). Pre-existing, but it is why "every cross-tenant surface is wired" cannot be verified from CI. | Deferred. |
| **L** | LOW | Doc arithmetic: PLATFORM_DECISIONS §4 says "45" where 33 converted + 15 untouched = **48**, and "Six models" lists eight. The stale `help-chat-queries:forbidden` log string (now `platform-operator:denied`) breaks saved `/logs` searches. Gate failure text still says "runWithTenant(". `aws-ops` cache Map has no eviction. `auto-issue`'s per-event org resolution uses a falsy check. `tenant-context.ts`'s docblock still claims only Contacts is swept. | Deferred. |

### Contacts review — H1 + H2 + H4 + M3 SHIPPED; H3 + rest deferred (July 13–14, 2026)

Full report: [docs/CODE_REVIEW_CONTACTS.html](docs/CODE_REVIEW_CONTACTS.html)
(**0 BLOCKER / 4 HIGH / 12 MED / 7 LOW**). Recorded first as a document-only round
(stabilization-first posture — see [docs/CRM_MODULE_PLAN.md](CRM_MODULE_PLAN.md)); the owner then
un-deferred the two live-impact HIGHs, **shipped July 14 in `a0744ef`**. 3 of 4 review angles
completed (RBAC/PII · concurrency/sync-integrity · drift/logging); the lifecycle angle died on an
infra error and was not re-run.

**Foundations verified clean:** cross-tenant IDOR (every lookup binds `organizationId`), MCP org
binding (injected from the API key), the May-18 write-guard fix, CSV formula-injection escaping, the
email-change P2002→409 race handling.

**Still open:** **H3** (mirror rename/merge/delete propagation — the riskiest, it touches the
external EU Supabase target; **plan written below**) and the duplicate-contact backfill H2 doesn't
perform. The enrich-only-sync bug class (H4 + M3) is now **closed on every single-write and bulk
path** — but note the same trap remains latent anywhere a `syncToContact` payload is hand-built:
a wrong-but-well-formed payload fails **silently and successfully**, so always test the *effect*.

| # | Sev | Finding | Status / note |
|---|---|---|---|
| ~~**H1**~~ | HIGH | **Read routes had no role gate** — `GET /api/contacts`, `/export`, `/tags`, detail authorized on `getOrgContext` alone (`denyReviewer` guards only writes), and ONSITE / internal-domain REGISTRANT are org-bound ⇒ either could export the entire org CRM (email, phone, bio, private `notes`), un-audited + un-rate-limited. Same class as check-in H7/H8. | ✅ **SHIPPED `a0744ef`.** Owner decision: **staff + MEMBER may read; ONSITE / REGISTRANT / REVIEWER / SUBMITTER may not.** New [src/lib/contact-visibility.ts](../src/lib/contact-visibility.ts) (`canViewContacts` + `denyContactAccess`, fails closed, logs its own refusal) — deliberately its own predicate (denyReviewer blocks MEMBER, FINANCE_ROLES includes ONSITE, BARCODE_ROLES is the inverse). Export also writes an `EXPORT` audit row + 10/hr/org limit. +51 tests. |
| ~~**H2**~~ | HIGH | **REST contact create never lowercased the email** while the other 5 writers do and the unique index is case-sensitive ⇒ **two contacts for one person**, one of which the central sync silently never mirrors. | ✅ **SHIPPED `a0744ef`.** Trim+lowercase via `z.preprocess` (before validation, so a pasted trailing space is accepted not 400'd); P2002 race → 409 instead of a 500 echoing the raw Prisma message. **⚠ No backfill run — existing duplicate pairs remain (see below).** |
| **NEW** | MED | **Case-variant duplicate-contact backfill** — H2 stops *new* duplicates but does not merge the pairs already minted. Needs a one-time script: find contacts differing only by email case within an org, merge (union tags + `eventIds`, enrich scalars), delete the loser. Dry-run default, `--write`, audited — same shape as `backfill-faculty-registration-type.ts`. **Check prod for existing pairs before adding any DB-level `citext`/functional-unique-index constraint** (it would fail the migration). | Deferred. |
| ~~**H4**~~ | HIGH | **MCP `update_speaker` synced name+email only** while the REST PUT synced ~13 fields ⇒ agent/n8n speaker edits never reached the Contact store (and, being enrich-only, the payload was a **silent no-op**). | ✅ **SHIPPED `5849962`.** Fixed by **extraction, not a patched payload**: new `speaker-service.updateSpeaker()` (cross-caller #6) owns the locked write + tag mirror + decline cascade + FULL contact sync + audit + stats; REST and MCP are thin delegations. Extra drift fixed in-flight: MCP audit now carries full before/after snapshots (was status-only), the write binds `{id, eventId}`, stats refresh the speaker's own event (was `ctx.eventId`), `photo` is coerced not blind-cast. +20 tests; all 2666 pre-existing tests pass unchanged through the delegation. No schema change → no pkg bump. |
| **H3** | HIGH | **The EU central mirror never learns about a rename / merge / delete** — it is email-keyed and POST-upsert-only. Fixing a typo'd email leaves the old address in `contacts_centralv1` **forever**, looking like a current, EA-maintained person (that table feeds `mailchimp_*`). The nightly reconcile only upserts, so it cannot heal it. | **Implementation plan below** (§"H3 — mirror retraction"). Owner decision (July 14): **never hard-delete — always `ea_synced = false`**; a row carrying `mailchimp_*` / `evenstair_customerid` belongs to another source and is no longer EA-SYS's concern. |
| M1 | MED | `syncToContact` is check-then-act on a unique index; the P2002 loser lands in a swallowed catch → an `eventId` **and all enrich data** are permanently lost, and the reconcile can't heal it (it recomputes *from* the corrupted `Contact.eventIds`). | Retry-once on P2002 + atomic array append. |
| M2 | MED | **Audit coverage is 2 of 9 mutation paths** — `DELETE` writes **no audit row** (destructive + unrecoverable); bulk-tags none (its registrations/speakers twins *are* audited); create/import/PUT none (but MCP `update_contact` *does* — inconsistent). | Start with DELETE + bulk-tags. |
| ~~M3~~ | MED | MCP `create_registrations_bulk` synced name+email only while the Attendee row got the full set ⇒ a 100-row agent import produced 100 **husk** CRM rows (and husks in the EU mirror, which enriches from Contact). H4's class; it survived that fix because bulk paths are deliberately NOT service-backed. | ✅ **SHIPPED `ba69eab`.** Fixed the drift **mechanism**: the row's optional fields were hand-rebuilt in **three** places (Attendee row, confirmation email, contact sync) — now one parsed `attendeeFields` object feeds all three, and the Prisma enum cast stays on the Prisma call instead of leaking `as never` into the shared payload. +3 tests, **verified to fail against the pre-fix code**; one pins Attendee-vs-Contact field equality so they can't silently drift again. |
| M4 | MED | **Tag normalization drift** — MCP `create_contact` and the CSV import skip `normalizeTag`; both tag filters are exact-match → agent-created `committee` is invisible to a `Committee` filter (the n8n/Webflow pain, at its source). | |
| M5 | MED | Two "import contacts" features with **opposite semantics**: CSV = `createMany({skipDuplicates})` (existing rows untouched — a re-import to enrich does nothing), EventsAir = enrich-upsert. Skips are never itemized, only counted. | |
| M6 | MED | Neither `import-contacts` → event path appends the event to `Contact.eventIds` → that person's attendance **never appears** in the mirror's `events_attended`. (The registrations one also writes no audit row.) | |
| M7 | MED | REST ⇄ MCP `update_contact` field drift: `role`/`registrationType`/`memberId`/… REST-only; `state`/`zipCode` **MCP-only (uneditable from the dashboard at all)**; `notes` capped **2000 (REST) vs 10000 (MCP)** → an agent-written 3k note makes every later dashboard save 400. | |
| M8 | MED | **13 post-auth 4xx paths log nothing** (409 duplicate, 403 protected, 4× 404, `EMAIL_IMMUTABLE`, `NO_CHANGE`, `CONTACT_EMAIL_TAKEN`, the P2002 race, bulk-tags 404, import 400). | The contacts instance of the known silent-rejection cluster. |
| M9 | MED | `bulk-tags` has **no rate limit and no cap** on `contactIds` (every sibling write is limited) — unbounded `$transaction`, and un-audited (M2), so abuse is invisible. | |
| ~~M10~~ | MED | **SSRF**: `downloadExternalPhoto` ([storage.ts:214](../src/lib/storage.ts)) `fetch`es an EventsAir-supplied URL with **no scheme/host allowlist** (reachable from the contacts EventsAir import) → metadata-service / internal-network probing. | ✅ **Verified FIXED (July 16, 2026 review round 2)** — it now routes through `safeFetchImage` ([safe-fetch.ts](../src/lib/safe-fetch.ts)): private/reserved-IP BlockList incl. IMDS, cloud-metadata hostname blocklist, scheme + embedded-credential rejection, per-redirect re-validation, 500KB cap, SVG rejected (stored XSS). Residual LOW: the `.supabase.co` *substring* fast-path in [storage.ts:235](../src/lib/storage.ts) should be a hostname parse (see round-2 table). |
| M11 | MED | The central-sync error path can log **attendee emails** into SystemLog/CloudWatch — they're inline in the PostgREST query URL, and Node `fetch` errors embed the URL. (The service key is *not* leaked — header-only.) | |
| M12 | MED | Both central-sync jobs are exposed to the **P3 pooler advisory-lock stall**: a lock stranded on one pooled backend makes every later tick skip at **debug** level with no `JobRun` row → the mirror silently stops. If the reconcile's lock wedges too, the safety net for every LOW here stops as well. | Durable fix = point the worker at `DIRECT_URL`. Interim = log the skip at `info` / use `pg_advisory_xact_lock`. |
| L1 | LOW | Central-sync summary logs at `info` even when `failed > 0` (per-chunk failures *do* log at error). |
| L2 | LOW | **ROADMAP drift:** the M9 note (line ~757) says the speakers CSV import lacks contact-sync — **it doesn't**; the real gap is narrower (omits `role`/`state`/`zipCode`/`photo`/`additionalEmail`). |
| ~~L3~~ | ~~LOW~~ | ~~Worker-job + backfill-script comments describe an `ea_upsert_contacts` RPC that **deliberately does not exist** (all merge logic is client-side); the job comment also states the wrong lookback (30 vs 45 min).~~ **✅ SHIPPED Aug 18, 2026** — all four references corrected (`worker/jobs/contacts-central-sync.ts`, `scripts/backfill-contacts-central.ts`, and two inside `src/lib/contacts-central-sync.ts` itself, incl. the 30→45 lookback). |
| L4 | LOW | `buildCentralRows` runs `db.registration.findMany` with **no `where`** — loads every registration in the DB on every tick, even a 2-contact incremental. |
| L5 | LOW | CSV import's `created`/`skipped` counts derive from two racing `count()` queries (`createMany` returns `{count}`). |
| L6 | LOW | `PROTECTED_EMAILS = ["krishna@meetingmindsdubai.com"]` hardcoded as policy inside a route handler (untestable, multi-tenant footgun; its 403 is also unlogged per M8). |
| L7 | LOW | `bulk-tags` reads tags **outside** its transaction → concurrent tag ops lose updates (tags drive email cohorts). |

**Flagged for the owner (not bugs today):** the **central sync is org-blind by design** — `buildCentralRows` has no `organizationId` filter and its registration join has no `where` at all, so a second org would silently mix contacts + registration types into one email-keyed EU table. **Hard blocker for white-label** → belongs in [MULTI_TENANCY_IMPACT.md](MULTI_TENANCY_IMPACT.md). Also: `CONTACTS_CENTRAL_URL` has no scheme/host assertion (an operator typo would POST the service key + all PII to the wrong host).

---

#### H3 — mirror retraction (rename / merge / delete): implementation plan

**Status: BACKLOG.** Not started. Owner decisions locked July 14, 2026 (below). Estimated ~1 focused day (schema + lib + worker + tests), plus one column added in the target project.

**The problem in one line:** `buildCentralRows()` reads contacts that *currently exist* and the only HTTP verb in [contacts-central-sync.ts](../src/lib/contacts-central-sync.ts) is `POST` — so when an email stops being current (renamed / merged away / deleted) it simply stops appearing in the payload, and **nothing ever tells the target**. The old row keeps its full profile, keeps `ea_synced = true`, and keeps feeding `mailchimp_*`. The nightly reconcile can't heal it (it is also upsert-only).

**Why the obvious fix is wrong.** "Diff the target against the source and delete what's missing" would be *dangerous*: `contacts_centralv1` is **shared with other sources** (it carries `evenstair_customerid` + `mailchimp_*`), and the design of record is *never remove another source's entries*. A prune would delete people EA-SYS never knew about. The fix cannot be "delete what's absent" — it must be "**retract our claim on a specific email**", which means we must *record* which emails we retracted, because that information is destroyed at the moment of the change.

**Owner decisions (July 14, 2026):**
1. **Never hard-delete a mirror row.** Retraction = `ea_synced = false`, always.
2. A row carrying **`mailchimp_*` or `evenstair_customerid`** belongs to another source — once we retract, **it is no longer EA-SYS's concern**. We do not clean it, delete it, or null its columns.
3. Consequence to communicate downstream: **`ea_synced = false` means "EA-SYS no longer vouches for this address — do not treat it as a current EA person."** Consumers must filter on it.

**Design: tombstones + a worker pass** (mirrors the rest of the worker tier — durable, ordered, idempotent, retry-safe).

**1. Schema (additive, blue-green safe).** New table:
```prisma
model ContactMirrorTombstone {
  id           String   @id @default(cuid())
  email        String                       // the OLD email — what we retract in the mirror
  reason       ContactTombstoneReason       // RENAMED | MERGED | DELETED
  newEmail     String?                      // set for RENAMED/MERGED — the surviving identity
  createdAt    DateTime @default(now())
  processedAt  DateTime?                    // null = pending; set when the target ACKs
  attempts     Int      @default(0)
  lastError    String?
  @@index([processedAt, createdAt])         // the worker's queue scan
}
enum ContactTombstoneReason { RENAMED MERGED DELETED }
```
Rows are kept after processing (audit trail of what we retracted + when).

**2. Write the tombstone at every point the identity dies** — all three inside the SAME transaction as the mutation, so a crash can't lose the retraction:
- `repointOrgContactEmail()` ([email-change.ts](../src/lib/email-change.ts)) — the `"updated"` branch → `RENAMED` (old → new); the `"merged"` branch (it `delete`s the loser) → `MERGED`.
- `DELETE /api/contacts/[contactId]` → `DELETED`.
- ⚠️ **Do not forget the cascade paths.** Audit whether any Contact rows are removed by Prisma cascade or a bulk delete; a DB-level cascade fires no application code (the accommodation H4 lesson) and would leave no tombstone.

**3. Target project — one additive column** (mirrors how `ea_synced` was added):
```sql
alter table public.contacts_centralv1 add column if not exists ea_merged_into text;
```
Optional but recommended: it lets a downstream consumer follow a rename instead of just seeing a dead row.

**4. New lib function** in `contacts-central-sync.ts` (keep it in the same module — it shares the base URL / service key / chunking):
```ts
export async function retractCentralRows(tombstones: Tombstone[]): Promise<{ patched: number; failed: number }>
```
Per tombstone: `PATCH {base}/rest/v1/{table}?email=eq.{email}` with body `{ ea_synced: false, ...(newEmail && { ea_merged_into: newEmail }) }`.
- **Only ever writes those two columns** — everything else (incl. `mailchimp_*`, `evenstair_customerid`) is preserved by omission, exactly like the existing upsert.
- A **404 / zero-rows-matched is a SUCCESS**, not a failure (the row may never have synced) — mark processed.
- Idempotent: re-PATCHing an already-retracted row is a no-op.
- **Ordering matters:** a RENAME must retract the OLD email *without* clobbering the NEW one. Since the two are different rows (different keys), there's no conflict — but if old and new somehow collapse to the same address (a case-only "rename"), skip the retraction. Guard for it.

**5. Worker.** Fold into the existing `contacts-central-sync` job (same advisory lock, so it can't race the upsert pass) — drain pending tombstones **before** the upsert, so a rename retracts the old row in the same tick that it creates the new one. Cap the batch (e.g. 200/tick), bump `attempts`, record `lastError`, and give up loudly after N attempts (error-level → the SES alert path). ⚠️ Note the **P3 pooler advisory-lock stall (M12)** applies here too: if the lock wedges, retractions stall silently at debug level — worth logging the pending-tombstone backlog count at `warn` when it grows.

**6. Backfill the damage already done.** Existing orphans predate the tombstones and are invisible to them. One-time script (dry-run default, `--write`): pull all `ea_synced = true` rows from the target, diff against the live `Contact` emails, and retract (`ea_synced = false`) any target row whose email **no longer exists in EA-SYS**. This is safe *specifically because* it only touches rows we already claimed (`ea_synced = true`) and only sets our own flag — it never deletes and never touches another source's row. Expect it to catch every rename/merge/delete since the mirror went live.

**7. Tests.** Tombstone written inside the mutation tx (rename / merge / delete); the PATCH body contains ONLY `ea_synced` (+ `ea_merged_into`) — the regression guard against ever widening it into another source's columns; zero-rows-matched → processed, not failed; retry on 5xx; the case-only-rename guard; worker drains retractions before upserts.

**Docs to update on ship:** [CONTACTS_CENTRAL_SYNC.md](CONTACTS_CENTRAL_SYNC.md) (the "Notes / limitations" section currently does NOT mention rename/delete non-propagation — that omission is why this shipped), plus the `ea_synced = false` contract for downstream consumers.

### Contacts review ROUND 2 — 2 HIGH + merge cluster + export gate SHIPPED; rest deferred (July 16, 2026)

A fresh 3-angle pass (security/RBAC · integrity/sync/concurrency · lifecycle/drift/logging) over the
post-`a0744ef` state. **The July 13–14 fixes all verified solid** (read gate on all 4 surfaces,
write boundary on every mutation incl. CRM_USER, email normalization on all 6 writers, IDOR
binding, CSV escaping, CRM module boundary clean — its only Contact touch is a read-only
org-bound `findFirst`). New findings: **0 BLOCKER / 2 HIGH / 8 MED / 12 LOW**.

**SHIPPED July 16:**
- **H-A (HIGH)** — `repointOrgContactEmail`'s "merge" was a bare `delete`: the losing Contact's
  curated `tags` (cert auto-issue + email cohorts + the people sync), private `notes`, and
  `eventIds` (feeds the mirror's `events_attended`) were destroyed with an audit row that read
  "merged". Now a real merge: blank survivor scalars filled from the loser (enrich-only),
  tags/eventIds unioned, notes appended with a provenance marker, then delete.
- **M-B (MED)** — the same delete fired the `CrmContact.contactId` `SetNull` cascade (a DB cascade
  runs no app code — accommodation-H4 class), silently severing the CRM "this rep is also
  registered" link. The merge now re-points `crmContact.updateMany` to the survivor BEFORE deleting.
- **M-C (MED)** — legacy mixed-case Contact rows (pre-H2, no backfill run) made the repoint a
  silent no-op (`"none"`): exact-case lookup missed, the stale row kept the dead email, the next
  sync minted a duplicate. Lookups are now exact-first then case-insensitive fallback (exact wins
  deterministically when a case-variant duplicate pair exists), with a same-row canonicalization
  guard.
- **H-B (HIGH)** — the full-page **Edit Contact** form (`/contacts/[id]/edit`, the list's Pencil
  action) sent `email` unconditionally in every PUT since the April 24 email-immutability change →
  **every save from that page 400'd `EMAIL_IMMUTABLE`** (no field saveable for ~3 months; the
  detail-sheet edit was the unnoticed workaround). Email dropped from the payload + the field is
  read-only with a pointer to the Change Email dialog; the server's `EMAIL_IMMUTABLE` branch now
  warn-logs (it was one of M8's silent 400s — which is why 3 months produced zero log lines).
- **M-A (MED, owner decision July 16)** — CRM_USER could reach `GET /api/contacts/export` (full org
  book CSV incl. private `notes`) via the read grant whose recorded rationale is per-record
  search/link. **Export is now its own, narrower boundary**: `canExportContacts`/`denyContactExport`
  in [contact-visibility.ts](../src/lib/contact-visibility.ts) (staff + MEMBER + API keys; CRM_USER
  reads but does NOT export; fails closed, logs its own refusal).

**NEW — deferred (round 2):**

| # | Sev | Finding |
|---|---|---|
| R2-M1 | MED | **EventsAir import `eventIds` lost-update**: the existing-eventIds map is snapshotted once before a loop that awaits an external photo fetch per row (`maxDuration=60`) — a registration landing mid-import has its just-appended eventId overwritten by the stale-snapshot upsert, and nothing heals it (the mirror recomputes *from* `Contact.eventIds`). Per-row re-read or atomic array-append. ([import-eventsair/route.ts](../src/app/api/contacts/import-eventsair/route.ts)) |
| R2-M2 | MED | **Residual `syncToContact` payload drift ×3** (the H4 class re-drifted, as the July-14 closing note predicted): (a) `speaker-service.updateSpeaker`'s sync omits `state`/`zipCode`/`customSpecialty` (its own create-path sync has them); (b) `create_speakers_bulk`'s sync omits `state`/`zipCode`/`additionalEmail`/`customSpecialty`; (c) the registrant self-edit sync omits `role` (self-editable). Structural fix: one shared field-set builder + an effect-pinning test, not three hand-lists. |
| ~~R2-M3~~ | MED | **Detail sheet "Additional Email" is a dead write** — `additionalEmail` was in neither contacts Zod schema, so Zod stripped it: success toast, value reverts. ✅ **SHIPPED July 16** — added to the update schema (empty string → null clears); +4 PUT tests. |
| ~~R2-M4~~ | MED | **Detail sheet cannot CLEAR half its fields** — some fields sent `\|\| undefined` (= unchanged) while siblings sent `\|\| null` (= clear), in the same function; an emptied phone/org/bio/notes showed a success toast and kept the old value. ✅ **SHIPPED July 16** — every optional field now sends `value \|\| null`; an emptied input clears. |
| R2-M5 | MED | **No frontend error states**: contacts list ignores `isError` → a failed GET renders "No contacts yet" (org CRM looks wiped); detail sheet `return null` on fetch error → row click does nothing. The contacts instance of the known frontend-silent-failure class. |
| R2-L1 | LOW | MCP `create_contact` P2002 race loser → opaque generic error (REST twin maps to 409); also no length caps on any field and a far narrower field set than REST (husk contacts by omission). |
| R2-L2 | LOW | MCP `update_contact` `photo` blind-cast (`as string \| null`) — the speaker-H4 class, fixed in speaker-service, still live here. |
| R2-L3 | LOW | HTTP-MCP `list_contacts` is a hand-mirrored inline copy of the executor (register-mcp-tools.ts) that **returns no contact ids** — clients can't feed `update_contact`. Cross-caller duplication rule hit. |
| R2-L4 | LOW | Contact emails logged on failure paths (contact-sync warn, import-eventsair error, create-route studentIdExpiry warn) — same PII-in-logs class as M11; needs the owner's no-emails-in-logs policy call. |
| R2-L5 | LOW | `.supabase.co` **substring** check in [storage.ts:235](../src/lib/storage.ts) returns a crafted external URL verbatim (`https://evil.example/x?p=.supabase.co/storage/`) → stored as `Contact.photo`, rendered as an `<img>` beacon. Parse hostname + path prefix instead. |
| R2-L6 | LOW | `import-eventsair` has **no rate limit** (CSV sibling: 10/hr/org) — each call is ≤100 contacts × an outbound photo fetch. |
| R2-L7 | LOW | ~~`speakers/import-contacts` dedup compares emails **case-sensitively** against `Speaker.email` (legacy mixed-case rows) → possible duplicate Speaker + duplicate companion registration for one person.~~ FIXED Nov 12, 2026 (`efb00d74`): the check ignores case and takes one address once. The address is still stored as the contact holds it. |
| R2-L8 | LOW | Export failure **navigates** the browser (`window.location.href`) to raw JSON on 429/403/500 instead of toasting. |
| R2-L9 | LOW | EventsAir **foreground** import toasts success even when every batch failed (the background variant branches correctly); delete-error toasts discard the server's reason (the protected-contact 403 message never reaches the operator). |
| R2-L10 | LOW | Single-contact tag edit is a client-side read-modify-write over possibly-stale React Query cache (concurrent tag writers clobbered) + case-sensitive remove (M4's pain, one more surface). |

Also recorded: `getOrgContext`'s SUPER_ADMIN `x-org-id` header override is a **cross-tenant bypass
primitive** (inert single-org) → noted for [MULTI_TENANCY_IMPACT.md](MULTI_TENANCY_IMPACT.md).
M8's count is now 11 (3 fixed in `a0744ef`, `EMAIL_IMMUTABLE` fixed in round 2).

### Certificates review — deferred findings (July 13, 2026)

Full report: [docs/CODE_REVIEW_CERTIFICATES.html](docs/CODE_REVIEW_CERTIFICATES.html)
(1 BLOCKER / 5 HIGH / 9 MED / 7 LOW). The BLOCKER + all 5 HIGHs + M1–M5
shipped in 4 gated phases (`2c32d21` B1 · `bc06124` H1/H2/H3 · `05f0695`
H4/H5 · `a4b080d` M1–M5); M7/M8/L5 fixed in docs. The items below were
consciously deferred — none blocks live events.

| Sev | Finding | Why deferred / trigger |
|---|---|---|
| MED | **M6 — send-phase crash windows** | `emailedAt` is stamped AFTER the send with no per-item conditional claim (a worker crash between send and stamp re-emails next tick); the thank-you sweep's cover suppression keys on the legacy 1:1 `issuedCertificateId` pointer, which a bundle item can lack (guaranteed duplicate in that branch). Needs the same at-least-once vs at-most-once decision the July-11 comms worker made — bundle with H1's conditional-transition work if picked up. |
| MED | **M9 — no `duplicate_certificate_template` MCP tool** | REST exposes duplicate; MCP doesn't (agent must re-create + re-patch every field). Adding it owes a package bump + client reconnect — fold into the next MCP-changing deploy. |
| MED | **`@@unique([eventId, serial])` durable fix (M1 follow-up)** | The July-13 M1 fix makes a cross-event serial collision *legible* (distinct error) but doesn't prevent it — `serial` is still globally unique with a non-unique `Event.code` prefix. Durable fix = scope the constraint per-event (or fold a unique event discriminator into the prefix). Additive-ish migration; do it when a recurring same-code event actually collides. |
| LOW | **M1 operator-facing 409 unreachable on the live per-person path (review LOW-2)** | The clean `SERIAL_COLLISION` 409 (with the "give this event a distinct code" hint) lives in `issueSingleCertificate`, which has NO live caller — the live per-person Issue path is `issueCertificateBundle` → `findOrIssueCertificate`, which THROWS, so `issue-single/route.ts` catches it into a generic 500. The `apiLogger.error` (`cert-bundle/deliver:serial-collision`) fires on ALL paths so diagnosis works, but the operator sees an opaque 500 not the actionable 409. Fix (fold in with the `@@unique` work): make `findOrIssueCertificate` return an errors-as-value `SERIAL_COLLISION` matching its `FindOrIssueResult` shape instead of throwing, and surface it as a 409 through the bundle/worker/bulk paths. Low value until collisions actually happen (needs two same-code events). |
| LOW | **L1 — legacy render path serial/PDF mismatch** | `renderAndStoreItem`'s P2002 branch reuses the old cert row but uploads a PDF baked with a NEW unrecorded serial. Reachable only for pre-2026-07-09 runs (empty `templateIds`). One more reason to delete the legacy pipeline (already a ROADMAP L). |
| LOW | **L2 — auto-run `failedCount` erased by retry-failed** | A bundle partial-render bumps `failedCount` without an item `errorMessage`, so retry-failed finds zero failed items and resets the counter, hiding the missed template. Cosmetic/analytics; detail survives in `run.errors` JSON + /logs. |
| LOW | **L3 — issue route concurrent-run guard not true mutual exclusion** | findFirst+create in a `$transaction` isn't a serialization point under READ COMMITTED; two simultaneous Issues can both pass. Bounded by per-recipient idempotency downstream. Needs a unique constraint / row lock / advisory lock. |
| LOW | **L4 — serial allocation outside the cert-create tx** | A failed render after allocation burns a serial number (benign gaps). Documented as accepted; chasing gapless sequences couples unrelated failures. Observation only. |
| LOW | **L6 — `revokedAt` has no write path** | Every send path refuses revoked certs, but nothing sets `revokedAt` (no route/tool/script), and the per-template unique index would block a corrected replacement if one were set via SQL (no unrevoke/supersede flow). Half-built guard machinery; pick up when revocation is actually needed. |
| LOW | **L7 — issued cert PDFs world-readable at UUID URLs** | `/uploads/[...path]` serves them unauthenticated with immutable caching. Capability-URL (128-bit UUID) is an accepted trade-off; revisit with signed URLs if certs ever carry sensitive data. |

### Certificates — operator-feedback round, deferred review findings (June 3, 2026)

The June 3 operator-feedback round shipped 4 features (canvas undo,
Y-axis nudge, per-recipient resend, EmailLog "Cert" pill) across
commits `0c56c9a` (implementation) → `1e9801a` (24 unit + 8 e2e cases)
→ `58168b4` (4 HIGHs from the independent review pass: H1 atomic
cross-event binding, H2 path-traversal + SSRF allowlist with
per-rejection structured logs, H3 setState updater purity in undo/redo,
H4 toast wording fidelity). The items below are **MEDIUM/LOW findings
the review surfaced and we consciously deferred** — none blocks the
deploy, each is independently shippable, pick up first whenever an
operator hits a related issue.

| Severity | Item | Risk & recommended direction |
|---|---|---|
| ~~MEDIUM~~ ✅ FIXED | ~~**`abstractTitle` token not HTML-escaped in cert delivery email body**~~ | **DONE** (verified July 13, 2026, M8). The resolver escapes the abstract title under `escapeDynamic` and every HTML-body caller sets `escapeDynamic: true`. Struck. |
| MEDIUM | **Confirm dialog leaks state on mid-mutation Escape / click-outside** | `src/components/certificates/issued-certificates-card.tsx` (~151, 86-94) — operator clicks Resend, dialog opens, SES round-trip starts (~1-2s). Escape or click-outside in those 2s closes the dialog; opening a new resend dialog right after means the in-flight toast from #1 lands while dialog #2 is open. Trigger: operator complaint of "ghost toasts" or visible state inconsistency. Fix: `onInteractOutside` + `onEscapeKeyDown` no-op while `resendMutation.isPending`. ~3 LOC. |
| ~~MEDIUM~~ ✅ `94048f6` | **`handleNudgeY` re-allocates closure ~30×/sec while holding ArrowDown** (SHIPPED June 26 — read `textBoxes` from a latest-value ref in `handleNudgeY` + `pushUndoSnapshot`, dropped it from both deps) | `src/components/certificates/certificate-canvas-editor.tsx` (~355-377) — `useCallback` deps include `textBoxes`. Each nudge mutates it → new closure → new keyDown handler → … On templates with many text boxes on a slow box, measurable allocation churn. Trigger: noticeable input lag during fast-positioning. Fix: read `textBoxes` from a ref inside `handleNudgeY` (already exists for `lastNudgeAtRef`). ~5 LOC. |
| MEDIUM | **`loadPdfBytes` + `escapeHtml` duplicated across worker + route** | `src/lib/certificates/issue-worker.ts` (57-64, 769-781) vs `src/app/api/events/.../resend/route.ts` (similar helpers). Comment in resend route flags it as intentional v1 debt to avoid touching the worker mid-feature. Trigger: next sweep of cert-email code OR any divergence (e.g., new XSS pattern added to one but not the other). Fix: extract `src/lib/certificates/cert-email-helpers.ts`, import from both. |
| MEDIUM | **EmailLogCard "Cert" pill baseline misaligned vs subject text** | `src/components/communications/email-log-card.tsx` (~82, 89-94) — parent is `items-baseline`, pill is `inline-flex items-center`. Pill renders slightly above the subject's typographic baseline on Chrome/Firefox/Safari. Cosmetic only. Fix: `align-self-center` on the pill OR `items-center` on the parent flex. 1 LOC. |
| MEDIUM | **Defensive `recipientEmail` chain doesn't `?.` through Attendee** | `src/app/api/events/.../resend/route.ts` (~251) — `reg?.attendee.email ?? null`. `attendee` is a required FK so won't trigger today, but optional-include semantics in Prisma can return null in edge cases. Trigger: 500 error on resend with stack pointing here. Fix: `reg?.attendee?.email ?? null`. 1 LOC. |
| MEDIUM | **Base64 PDF allocation 2× memory per resend** | resend route + worker — `Buffer.from(arr).toString("base64")` expands ~1.33× in memory. Fine at current 30/hr/user rate; spikes under sustained concurrent resend pressure on small EC2. Trigger: heap growth visible in CloudWatch. Fix: stream SES `RawMessage` attachment (SES v3 SDK supports it). |
| ~~LOW~~ ✅ `47c7fea` | **Dev-only sentinel renders to prod** (SHIPPED June 26 — returns null outside development) | `IssuedCertificatesCard` shows an amber "pass registrationId OR speakerId" panel when both are absent. Comment says "dev-only" but it ships to prod. Trigger: visible. Fix: gate on `process.env.NODE_ENV === "development"` or return null in prod. |
| ~~LOW~~ ✅ `5f0c3f0` | **`recipientLabel` template parity** (SHIPPED June 26 — registration variant now includes title like the speaker variant) | Registration variant doesn't include `title` even when present (`${firstName} ${lastName} <${email}>`); speaker variant does (`[title, firstName, lastName].filter(Boolean).join(" ")`). Cosmetic in the resend confirm dialog. |
| LOW | **`pluralize` helper would dedupe 3 ternaries** | `${count} time${count === 1 ? "" : "s"}` repeated 3× in `issued-certificates-card.tsx`. Style. |
| LOW | **`pushUndoSnapshot` on color-picker focus is unreliable on Chrome** | Native `<input type="color">` doesn't always fire `onFocus` (OS-level picker). A color change may skip the undo step. Known-bad UX of native color inputs; consider Tiptap color or react-colorful if/when this matters. |
| LOW | **`RecipientSnapshot` type inlined rather than imported** | `src/app/api/events/.../resend/route.ts` (~229-234) declares the shape locally; worker has the same shape. Drift risk over time. |
| LOW | **Legacy cert with no `issueRunItem` shows only "Issued X ago"** | `IssuedCertificatesCard` row hides "· sent X ago" when the run item is null. Operator might misread as "never sent". Only affects pre-feature legacy certs (none in prod today). |
| LOW | **Comment phrasing on cross-machine pdfUrl error** | `src/app/api/events/.../resend/route.ts` (~273-275) describes the failure mode imprecisely. Tighten to reference the `STORAGE_PROVIDER=local` pattern explicitly so the next reader doesn't need archaeological context. |

**Review verdict at deploy time**: SAFE TO PROCEED. The independent review agent's full report is preserved in this round's git history (review summary at `58168b4`).

### Abstraction cleanup backlog (June 5, 2026)

Surfaced during a codebase audit triggered by the question "do we need
Snowflake? any abstractions we don't need?". Snowflake: zero
references, not needed. The three items below are real abstractions
that exist today but are either incomplete extractions or premature
optionality. None blocks anything; each is independently shippable
under the "delete dead code" banner.

| Severity | Item | Risk & recommended direction |
|---|---|---|
| MEDIUM | **Email provider switch carrying ~150 LOC of dead code** | [src/lib/email.ts](../src/lib/email.ts) declares an `EmailProvider` interface designed for hot-swapping providers. Today there's only one implementation (`sesProvider`); ~150 lines of fully commented-out Brevo + SendGrid + Postmark providers live in the file with the header comment "kept commented for one release cycle in case we need to revert". `getProvider()` is a one-branch switch returning `sesProvider`. **Trigger**: the cleanup is pure delete with zero behavior change — pick up whenever someone touches email code for any reason. Fix: drop the commented Brevo/SendGrid/Postmark blocks (lines ~114-260), inline `sesProvider` into `sendEmail` or drop the `EmailProvider` indirection (one impl no longer warrants it), delete `getProvider()` + `resolveProviderName()` if it only returns `"ses"`, and drop `@getbrevo/brevo` + `@sendgrid/mail` + `postmark` from `package.json` if still listed. ~150-200 LOC removed, safest cleanup on the list. |
| MEDIUM | **`src/lib/ai/` AiProvider abstraction — incomplete extraction** | [src/lib/ai/](../src/lib/ai/) (3 files, 270 LOC) defines an `AiProvider` interface for "future provider-swap" but the bigger AI consumer ([src/app/api/events/[eventId]/agent/execute/route.ts](../src/app/api/events/%5BeventId%5D/agent/execute/route.ts)) bypasses it and imports `Anthropic` directly. The retrofit was deferred in `docs/HELP_CHATBOT.md` v1.1 and hasn't happened. **Trigger**: next time multi-provider becomes a real requirement (e.g. Ollama fallback for the privacy case the help-chat plan named), commit to the retrofit. Otherwise pick up as cleanup: collapse `getDefaultAiProvider()` + the interface, have help-chat use Anthropic SDK directly like the agent does. Half-extracted abstractions are worse than no abstraction — pick one direction. |
| MEDIUM | **Vercel-deployment vestiges — premature optionality** | The "would I still pick Next.js" reflection flagged "skip Vercel optionality from day 1" as the #1 hindsight call. The Vercel-conditional surface is still in code: [src/lib/logger.ts:7](../src/lib/logger.ts#L7) picks log destination via `isVercel`, [src/app/api/logs/route.ts:12](../src/app/api/logs/route.ts#L12) defaults log source on Vercel, [src/lib/env.ts:62-73](../src/lib/env.ts#L62) issues Vercel-specific warnings, [vercel.json](../vercel.json) is the full Vercel config, [src/lib/storage.ts](../src/lib/storage.ts) `STORAGE_PROVIDER=supabase` branch exists for Vercel's read-only fs. Production deploys EC2 only; the conditionals always evaluate the same way. **Trigger**: paying down the cognitive cost of "should this work on Vercel too?" every time touching env, storage, or logging code. Fix: delete `vercel.json`, hardcode EC2 paths in logger + env (or drop the warnings entirely), keep `local` storage path + delete `uploadSupabase`/`deleteSupabase` and the `PROVIDER` switch. ~5-10 files touched, each diff small. Bigger sweep than the email cleanup but the optionality cost is real. |

**Confirmed-justified abstractions** worth NOT touching (surfaced in the same audit, listed so a future review doesn't re-flag them):
- `src/services/` (5 services × 2 callers each — REST + MCP — exact "two callers → extract" rule)
- `src/lib/agent/tools/` (14 domain files, 7574 LOC — single file would be unmaintainable)
- `src/lib/certificates/email-tokens.ts` vs `email-tokens-resolver.ts` (client-safe vs server-only split)
- `STORAGE_PROVIDER=local|supabase` switch (documented DR-gap closer in `docs/EC2_HARDENING.html`)
- Worker advisory locks + dual-write window (real distributed-systems concern: Singapore DR + Mumbai both up)
- `src/lib/api-errors.ts` `zodErrorResponse()` (~45 callers, removes silent-failure mode)
- `src/lib/api-fetch.ts` `ApiError` (only 1 consumer but `STALE_WRITE` 409 → refetch branching is real value; lift inline only if it stays at 1 consumer for 6 more months)

### Automated security-scanning regime (June 8, 2026)

Drafted in a Claude Code mobile-app planning session over the weekend
as commit `f555808` ("docs: add comprehensive security scanning
strategy"). The commit never pushed (mobile-app sandbox session
ended without `git push`), so the files don't exist in this repo.
The configuration content is preserved verbatim below so it can be
adopted whenever the trigger conditions fire — no need to reconstruct
from scratch.

**Decision: deferred — not overengineering the underlying need, but
the proposed solution is two sizes too big for solo-dev maturity.**
Reasoning captured in the trigger criteria below.

**What was drafted:**
1. `docs/SECURITY_SCANNING.md` (~837 lines, content lost when the
   mobile session ended without push)
2. `.zap/rules.tsv` (62 lines, OWASP ZAP rule severity assignments —
   IGNORE/WARN/FAIL) — preserved below
3. `.snyk` (43 lines, dependency-scan policy file with quarterly-
   review discipline + comment-block enforcing reason/expires/
   approver on every ignore) — preserved below
4. `.github/workflows/zap-scan.yml` (workflow targeting a
   non-existent `staging.meetingmindsgroup.com` after a
   non-existent "Deploy to Staging" workflow) — preserved below
5. `.github/workflows/snyk.yml` (dep-scan + Snyk Code SAST, daily
   schedule + push + PR triggers) — preserved below

**Why deferred:**
- EA-SYS is solo-dev with mid-maturity security posture already (5
  past audit cycles shipped: `b933fda`, `004510c`, `6aed51b`,
  `2cb7af7`, `ff3b7e0`; independent code-review-agent process for
  every non-trivial change; `denyReviewer` + `denyFinance` +
  `buildEventAccessWhere` centralized guards; Stripe webhook HMAC
  verification; Sentry + admin-alert pipelines; org-bound queries
  with cross-tenant IDOR audits already-completed; PDPL-aware data
  residency via Mumbai S3 + Singapore DR).
- ZAP workflow targets a staging environment that doesn't exist
  (per saved feedback `feedback_dev_local_storage_prod_only_uat.md`,
  explicit "prod-only UAT" decision). Building staging just to run
  ZAP is 3-5 days of infra work for a tool that mostly catches what
  React default-escape, Tiptap content-sanitization, and past audits
  already address.
- ZAP workflow's `fail_action: false` directly contradicts the
  `.zap/rules.tsv` FAIL section claim "must block deployment" — one
  or the other has to change before commit.
- ZAP workflow rules.tsv has an internal contradiction: rule 10020
  ignores "X-Frame-Options not set" because "CSP frame-ancestors is
  used instead", but rule 10038 warns "CSP Header Not Set" — those
  two can't both be true.
- Snyk workflow pins `snyk/actions/node@master` (supply-chain risk
  per OWASP CICD-SEC-8 — should pin to SHA or tagged release).
- Snyk workflow emits a JSON report (`--json-file-output`) but never
  uploads it as an artifact — file evaporates at job-end.
- Snyk workflow doesn't emit SARIF, so findings stay siloed in
  Snyk's web UI instead of appearing in the repo's Security tab,
  PR annotations, or alerts feed.
- Snyk Code (their SAST) duplicates ~70% of what the code-review-
  agent process already catches contextually.
- Scanner triage time ≈ feature-development time. Solo dev with a
  feature backlog the size of EA-SYS's = wrong trade-off until
  external pressure forces the shift.

**Trigger to pick up — pick when ANY of these fires:**
1. **Team size > 2** (manual audit doesn't scale; SAST + DAST
   become real value when no one human reviews everything)
2. **Customer asks for SOC 2 / ISO 27001 / HITRUST** (auditors
   want to see scanner reports + suppression policies + cadence
   documentation; ship the whole thing as proof of due diligence)
3. **Regulator inquiry about PDPL / GDPR posture** (same)
4. **Adding ANY new feature that takes user-supplied HTML or
   markdown beyond what Tiptap already covers** (Tiptap is
   sanitized; a new content path may not be — worth a targeted
   ZAP active scan against that endpoint specifically as a
   one-off, NOT a full scanning regime)
5. **Stripe webhook handler refactor or any change touching the
   payment flow that's NOT covered by the existing HMAC + Sentry
   pipeline** (payment flow changes have outsized blast radius;
   worth a one-off Burp/ZAP active scan against that endpoint
   specifically)
6. **The lighter-weight alternative below ever produces noise
   the team can't keep up with** (counterintuitive trigger: if
   `npm audit` + Dependabot + secret scanning ARE catching real
   things and you're triaging them weekly, you've graduated to
   needing the heavier-weight regime)

**The lighter-weight alternative — IF you want SOMETHING shipped
without committing to the full regime (45 min total):**
- Verify Dependabot security updates are enabled (probably already
  on by GitHub default — Settings → Code security)
- Enable GitHub secret scanning + push protection (free for private
  repos; would have caught the `AWS_ACCESS_KEY_ID` in `.env` from
  Friday's CloudWatch test)
- Add `npm audit --audit-level=high` as a one-line CI step in the
  existing `.github/workflows/deploy.yml` (catches the same CVEs
  Snyk's free tier catches)
- Document the existing security posture in
  `docs/SECURITY_POSTURE.md` (auditors/customers ask for this; you
  have a sellable narrative already — past audit cycles, centralized
  guards, signed webhooks, Sentry + admin-alert anomaly detection,
  data residency, ad-hoc code-review-agent process). The narrative
  IS the deliverable. Don't conflate "we don't run automated
  scanners" with "we don't have security" — they're not the same.

**Preserved configuration content (verbatim from the mobile session,
do not re-engineer from scratch when picking up):**

`.zap/rules.tsv`:
````
# OWASP ZAP Rule Configuration for EA-SYS
# Format: RuleID	Action	Description
# Actions: IGNORE (suppress), WARN (report but don't fail), FAIL (block deploy)

# IGNORE — False positives or not applicable to EA-SYS
10096	IGNORE	Timestamp Disclosure - Timestamps in responses are intentional
10027	IGNORE	Information Disclosure - Suspicious Comments
10015	IGNORE	Re-examine Cache-control Directives — RECONSIDER: MEMBER finance routes use Cache-Control: no-store deliberately
10049	IGNORE	Non-Storable Content
10050	IGNORE	Retrieved from Cache
10020	IGNORE	X-Frame-Options Header Not Set — RECONSIDER: contradicts 10038 below
10037	IGNORE	Server Leaks Information via X-Powered-By — RECONSIDER: should fix (next.config.ts poweredByHeader: false)
90033	IGNORE	Loosely Scoped Cookie

# WARN — Monitor but don't block deploys
10038	WARN	CSP Header Not Set — RECONSIDER: contradicts 10020 above
10098	WARN	Cross-Domain Misconfiguration — intentional for /api/mcp/*
40025	WARN	Proxy Disclosure
90022	WARN	Application Error Disclosure
10021	WARN	X-Content-Type-Options Header Missing
10036	WARN	Server Leaks Version Information
40026	WARN	HTTP Parameter Pollution
90034	WARN	Cookie Without SameSite Attribute

# FAIL — Critical issues that should block deployment
40012	FAIL	Cross Site Scripting (Reflected)
40014	FAIL	Cross Site Scripting (Persistent)
40018	FAIL	SQL Injection
40022	FAIL	SQL Injection - PostgreSQL
90019	FAIL	Server Side Include
90020	FAIL	Remote OS Command Injection
40009	FAIL	Server Side Request Forgery — VERIFY: comment claims "safe-fetch" but no such lib exists in EA-SYS
40016	FAIL	Directory Traversal
40017	FAIL	External Redirect
40034	FAIL	.env Information Leak
40040	FAIL	CORS Header — Wildcard origin with credentials
````

`.snyk`:
````yaml
# Snyk Policy File for EA-SYS
# Quarterly review cadence. Every ignore MUST have: reason, expires, approved_by.
version: v1.25.0

ignore: {}
patch: {}

language-settings:
  javascript:
    excludeDevDependencies: true
````

`.github/workflows/zap-scan.yml` (DO NOT commit as-is — has 3
critical issues flagged in the review):
````yaml
# Has critical issues: depends on non-existent "Deploy to Staging"
# workflow; targets non-existent staging.meetingmindsgroup.com;
# fail_action: false contradicts rules.tsv FAIL section.
# Fix architecture before adoption (Option A: scheduled scan against
# prod; Option B: local CI scan with npm run dev; both detailed in
# the review).
name: OWASP ZAP Security Scan
on:
  workflow_run:
    workflows: ["Deploy to Staging"]
    types: [completed]
jobs:
  zap-baseline:
    runs-on: ubuntu-latest
    if: ${{ github.event.workflow_run.conclusion == 'success' }}
    steps:
      - uses: actions/checkout@v4
      - uses: zaproxy/action-baseline@v0.12.0
        with:
          target: 'https://staging.meetingmindsgroup.com'
          rules_file_name: '.zap/rules.tsv'
          cmd_options: '-a -j -l WARN'
          fail_action: false
````

`.github/workflows/snyk.yml` (DO NOT commit as-is — pin `@master`
to SHA, add artifact upload, add SARIF):
````yaml
name: Snyk Security Scan
on:
  push:
    branches: [main]
  pull_request:
  schedule:
    - cron: '0 8 * * *'
jobs:
  snyk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '24'
          cache: 'npm'
      - run: npm ci
      - uses: snyk/actions/node@master   # FIX: pin to SHA
        env:
          SNYK_TOKEN: ${{ secrets.SNYK_TOKEN }}
        with:
          args: >-
            --severity-threshold=high
            --fail-on=upgradable
            --json-file-output=snyk-report.json
      # MISSING: artifact upload of snyk-report.json
      # MISSING: SARIF emission + upload to GitHub Security tab
  snyk-code:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: snyk/actions/node@master   # FIX: pin to SHA + add setup-node
        env:
          SNYK_TOKEN: ${{ secrets.SNYK_TOKEN }}
        with:
          command: code test
          args: --severity-threshold=high
````

**When picking up the full regime, address the review notes above
BEFORE first commit. Don't ship the configs with the contradictions
intact — that produces noise + erodes trust in the scanner output,
which is the failure mode that kills security regimes in solo-dev
shops.**

### OWASP ZAP baseline against the local standalone (Sep 18, 2026): scoped, not started

Follow-on to the section above. Owner question on Sep 18: "should we do OWASP ZAP?" Answer:
yes, as a bounded baseline against the local standalone, never as a full scan of production.
The June 8 deferral stands for the full regime (Snyk, CI-wired scans, a staging box); what has
changed is that a much smaller version is now cheap and has a reason.

**What changed since June 8.**
- The local production-copy standalone rig exists (`node .next/standalone/server.js` on
  `:3199` over `ea_sys_prod_local`, every email provider blanked and SES pointed at a region
  that does not exist; the script used for the Sep 14 and Sep 18 browser verifications).
  That removes the "no staging environment" blocker for a LOCAL run without building staging.
- [SECURITY_AND_PRIVACY_POSTURE.md](SECURITY_AND_PRIVACY_POSTURE.md) has been handed to a
  federal health authority and [COMPLIANCE_READINESS_Q4.md](COMPLIANCE_READINESS_Q4.md) lists
  "no independent penetration test" as gap 0.4 and decision 2. Trigger 3 above has partly
  fired. A ZAP report is not a penetration test, but it is a concrete attachment for the
  questionnaire line that asks whether the application has ever been scanned.

**What it adds, and what it does not.** ZAP is black-box: it crawls the running app and checks
security headers, cookie flags, reflected input, open redirects, error-page disclosure and
fingerprinted component versions. Every review in this file so far read code, and the bugs
they found were IDOR and tenant-scoping, the class ZAP is weakest at (its access-control
add-on needs two authenticated users per role and is noisy). So the scan complements the
reviews rather than repeating them.

**The starting point, measured on Sep 18 before any scanner ran.** An unfiltered `curl -D -`
of `/login` and `/health` on production returns all six headers `next.config.ts` declares
(`X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'`,
`X-Content-Type-Options: nosniff`, `Strict-Transport-Security` with `preload`,
`Referrer-Policy`, `Permissions-Policy`), and the local standalone returns them on pages, API
routes, static assets and the 404 alike. Two things a baseline will still print. First,
`X-Powered-By: Next.js` is sent: `poweredByHeader: false` is not set, and nginx's
`server_tokens off` hides only nginx's own version. That is a one-line config change. Second,
there is no full Content-Security-Policy, only the `frame-ancestors` directive. That one is a
project, not a header: the app loads Google Fonts, the Zoom SDK from Zoom's CDN, Stripe,
Sentry, the YouTube and Vimeo lobby embeds and HLS, and Next's own inline scripts need a nonce
or `'unsafe-inline'`, so a strict CSP shipped in one step would break pages silently in the
browser with nothing in the server logs. If a CSP is wanted it starts as
`Content-Security-Policy-Report-Only` with a reporting endpoint, for weeks, before enforcement,
and it is not a prerequisite for the scan.

**Correction, same day.** The first version of this entry claimed production was missing three
of the six headers. It was not. The check that "found" it piped the header dump through a
pattern that required a colon directly after `x-content-type`, `strict-transport` and
`x-frame`, which the full header names never satisfy, so exactly those three vanished from the
filtered output on production and on the local standalone alike, and the symmetry read as a
runtime drop rather than a filter bug. An unfiltered dump showed all six. Kept here because
the lesson is general: a claim that something is absent needs the unfiltered output as the
evidence, never a filtered view of it.

**Rules for the run.**
- Never an active scan on production. An active scan submits every form: it would mint
  registrations, fire SES sends, flood the admin-alert mail on every 500 (bounded at 30 an
  hour, still a flood), create Stripe checkout sessions, and trip the nginx per-IP limit and
  then the fail2ban ban within a minute. Production gets at most one passive baseline, and
  even that is better run locally: it produces the same header findings with none of the
  traffic.
- Local standalone only, with a throwaway admin from `scripts/dev-create-admin.ts` for the
  authenticated pass, deleted afterwards (the Sep 18 pattern).
- Scope any active scan to the public surface first (`/e/*` and `/api/public/*`), which is
  the unauthenticated attack surface anyway. The dashboard and MCP surfaces come later if the
  first pass earns its triage time.
- The Docker commands (`ghcr.io/zaproxy/zaproxy:stable zap-baseline.py` and
  `zap-full-scan.py`) are the owner's to run; the report lands in the scratchpad, never in the
  repo, and the confirmed findings are recorded here.
- Reuse the preserved `.zap/rules.tsv` above only after resolving its two contradictions
  (10020 versus 10038 on CSP, and the 40009 comment that names a library that does not
  exist).

**Cost.** The tool is free. A baseline passive scan is about ten minutes of runtime plus an
hour of triage. A full authenticated active scan of 345 route files is hours of runtime and
days of triage, most of it low-confidence noise; that is why the scope rule above exists.
The manual alternative for the header half is one unfiltered `curl -D -` against production,
which is what verified the six headers on Sep 18 (and exposed the false alarm) and takes five
minutes; it is worth repeating after any Next upgrade.

**Order when picked up.**
1. ~~Set `poweredByHeader: false` in `next.config.ts`~~ SHIPPED Sep 18, 2026 (`d598f127`,
   run 35343678869): an unfiltered `curl -D -` on production afterwards shows no `X-Powered-By`
   and all six security headers, pinned by `next-config-security-headers.test.ts`. Decide
   separately, and later, whether a report-only CSP project is wanted.
2. Baseline passive scan on the local standalone. Triage into confirmed and noise; fix the
   confirmed set; record the noise as rules so the next run is quiet.
3. Decide on an authenticated active scan of the public surface. Run it only if step 2 left
   the report readable.
4. Attach the final report summary to the posture document as the answer to the "has the
   application been scanned" line, with the date and the scope stated plainly.

CI integration stays out until an app can run inside CI with a seeded database (the
"e2e-in-CI" item in [CI_PIPELINE.html](CI_PIPELINE.html)); a scan that needs a running app has
nothing to point at in the current pipeline.

### Medium-Term (2–4 Months)

| Feature | Description |
|---|---|
| **Mobile App (PWA)** | Progressive Web App for on-site staff: check-in scanner, badge print, real-time stats — installable on iOS/Android without App Store |
| **Certificate Generation** | Automatic PDF attendance certificates with event branding, downloadable from the registrant portal |
| **Abstract Book / Programme PDF** | Auto-generated event programme PDF (sessions, speakers, abstracts) for download and print |
| **Multi-Event Dashboard** | Cross-event analytics and reporting for portfolio managers |
| **n8n / Zapier Integration** | Webhook triggers on registration, payment, and abstract events for no-code workflow automation |
| **Email Scheduling** | Schedule bulk emails for future send times (reminder emails, pre-event comms) |
| **Duplicate Detection** | Flag and merge duplicate contacts and registrations |

### Long-Term (4+ Months)

| Feature | Description |
|---|---|
| **Multi-Organization Support** | Support multiple independent organizations from a single deployment with isolated data |
| **Custom Registration Fields** | Organizers define custom questions per event (text, dropdown, checkbox) |
| **Networking / Matchmaking** | Attendee profile discovery and meeting scheduling between registered delegates |
| **Sponsor & Exhibition Management** | Manage sponsors, booth assignments, and exhibition floor plans |
| **Live Event Mode** | Real-time session management: live Q&A, polls, session switching, presenter timer |
| **API for Integrations** | Public REST API with API key auth for deep integration with EventsAir, association management systems, and third-party tools |
| **White-Label / Custom Domains** | Custom domain per event (register.myconference.com) with full branding control |

---

## Role & Access Summary

The per-role matrix, verified against the code and pinned by a test, is
[ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md). One line per role here;
that page has the rest.

| Role | Bound to | Access in one line |
|---|---|---|
| **Super Admin** | org | Everything an Admin can, plus the operator surfaces, INTERNAL key tiers, custom roles, HR without a grant |
| **Admin** | org | Full control of every event and of the organisation (settings, users, integrations, API keys) |
| **Organizer** | org | Full control of every event in the org (org-wide, not "assigned events"); no organisation administration |
| **Member** | org | Internal staff: reads everything, money included; registration desk; no other write; no door credentials |
| **Onsite Staff** | org, per event | Registration desk on assigned events only |
| **Webinars** | org | Organizer-grade control of webinar events; registration desk on every other event |
| **CRM User** | org | The sponsorship pipeline only |
| **HR User** | org | The HR module only |
| **Reviewer** | none | Abstract review on the events that pooled them (cross-org) |
| **Submitter** | none | Their own abstracts and session proposals |
| **Registrant** | none | Their own registration, self-service |

---

## Technical Infrastructure

### Stack
- **Framework:** Next.js 16 (App Router, React 19, TypeScript)
- **Database:** PostgreSQL with Prisma ORM (20+ data models)
- **Authentication:** NextAuth.js v5 with JWT
- **Payments:** Stripe (Checkout, Webhooks, Refunds)
- **Email:** Brevo / SendGrid (switchable via environment variable)
- **AI:** Anthropic Claude API (claude-sonnet-4-6)
- **PDF:** pdfkit + bwip-js (server-side, no external service)
- **Storage:** Local filesystem (EC2) or Supabase Storage

### Infrastructure
- **Production:** AWS EC2 t3.large, Docker Compose
- **Deployment:** GitHub Actions CI/CD with zero-downtime blue-green deploys
- **Monitoring:** Sentry (client + server error tracking, session replay)
- **Logging:** Pino structured logging → `/logs` viewer (file, Docker, or database source)

### Security
- CSRF protection (Origin header validation on all mutations)
- XSS prevention (Zod input validation, content sanitization)
- Path traversal protection on file serving routes
- Role-based API guards on all 75+ endpoints
- bcrypt password hashing
- Rate limiting on public endpoints (registration, checkout, completion form)
- Audit logging for all admin actions
- API key authentication for external integrations

### Scale Benchmarks (Current)
- 75+ REST API endpoints
- 20+ Prisma data models
- 7 user roles with 3-layer enforcement (API, middleware, UI)
- Organization contact store tested to 100,000 contacts
- CSV import supports up to 5,000 rows per file
- Email templates support full WYSIWYG editing with inline CSS for all major email clients

---

## Documentation Index

| Document | Description |
|---|---|
| [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) | Detailed feature checklist with API endpoints and implementation notes |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System architecture, data flow, and design decisions |
| [HANDOVER.md](HANDOVER.md) | Full handover document for new developers |
| [SUPPORT_AND_MAINTENANCE.md](SUPPORT_AND_MAINTENANCE.md) | Leadership-oriented operational requirements: what's monitored, recurring tasks, vendor risks, decisions needed from management |
| [infra/cloudwatch/README.md](../infra/cloudwatch/README.md) | CloudWatch Logs runbook — agent setup, IAM policy, log groups + retention, optional alarm/SNS pipeline. Logs flowing live since June 8, 2026. |
| [PRODUCTION_AUDIT.md](PRODUCTION_AUDIT.md) | Production environment audit and configuration |
| [SECURITY_AUDIT_FIXES.md](SECURITY_AUDIT_FIXES.md) | Security improvements and fixes applied |
| [agents.md](agents.md) | AI agent tool documentation |
| [PM2_DEPLOYMENT_GUIDE.md](PM2_DEPLOYMENT_GUIDE.md) | PM2 deployment guide |
| [DOCKER_LOGGING_GUIDE.md](DOCKER_LOGGING_GUIDE.md) | Docker logging setup |
| [VERCEL_COMPATIBILITY.md](VERCEL_COMPATIBILITY.md) | Vercel deployment notes and limitations |

---

*This document is intended for executive review. For technical implementation details, refer to DEVELOPMENT_STATUS.md and ARCHITECTURE.md.*

## RSVP review — deferred (Aug 14, 2026)

Post-ship 3-lens review of `cec1b775`. The 6 findings the commit *introduced*
were fixed in-band (see the CLAUDE.md entry). These 4 were **verified against
`cec1b775^` as carried over from the July 2026 Dinner RSVP build**, so they are
pre-existing behaviour, not regressions — recorded rather than fixed to keep the
remediation commit honest about what it changed.

- **Replace-all destroys un-addressed fresher answers.** The public submit deletes
  responses for ALL currently-open items but re-creates only the ones the payload
  named. A stale desktop tab (loaded before item C existed) that resubmits will
  delete the "yes" the invitee gave to C from their phone ten minutes earlier, and
  the response is `{ ok: true, ignoredItemIds: [] }` so nobody is told. The M3
  stale-form 409 doesn't fire because the payload still addresses ≥1 open item.
  **Not a quick patch**: narrowing the delete to `accepted` changes the July-2026
  "server-authoritative replace-all is the invitee's complete intent" contract,
  which is what kills ghost attendance. Wants a decision, not a diff. The
  alternative is to have the client send the item-id list it rendered and 409 when
  it differs from `openIds` — turning it into a STALE_FORM, which is arguably the
  honest shape.
- **`RsvpResponse.organizationId` is stamped from the host-resolved slug lookup,**
  not from `invite.event.organizationId`. Identical today; diverges only on a host
  with no verified `TenantDomain` row AND a cross-org slug collision, where
  `eventMatchesRequestTenant` passes unconditionally (`!res.orgId`). Under RLS the
  mis-stamped rows would be invisible on their owner's lane. One-line fix
  (`organizationId: invite.event.organizationId`), strictly more correct in every
  case; deferred only because it is not this commit's regression.
- **The form tells an invitee a recorded answer "was not recorded".** The client
  submits every loaded item including already-closed ones, so the server returns
  them in `ignoredItemIds` and the toast says "RSVP for Night 1 closed before you
  submitted and was not recorded. Please contact the organizer." It *was* recorded,
  last week. Generates support traffic. Fix: only warn for items that were NOT
  already `closed` at load time (the client knows that flag).
- **No rate limit on 3 writes + the PII-bearing roster GET.** `items/[itemId]` PUT
  and DELETE, `invites/[inviteId]` DELETE, and `invites?export=csv`. The export is
  the one that matters: bulk PII (names, emails, dietary), and the contacts export
  carries 10/hr/org for exactly this reason. Staff-only and audited, so traceable
  but not throttled.

Also deferred, lower: `registrationId`/`speakerId` on an invite are unvalidated
free strings (write-only today — nothing dereferences them); `denyReviewer` is
called without `route` so refusals log who but not what; the setup-hub
`db.rsvpCampaign.count` runs outside a tenant lane (shared with six sibling
counts on the same page, fail-closed and cosmetic); duplicate `itemId`s in a
submit payload aren't rejected (crafted-client only); an item deleted mid-submit
yields a bare 500 where a 409 STALE_FORM would let the form reload; the invite
DELETE audit doesn't snapshot the responses it cascades away; the per-event
rate-limit buckets (`rsvp-send`, `rsvp-invites-add`) are now shared across every
RSVP on the event and should key on `campaignId`.

## Document storage — S3 bucket (deferred, low priority)

Code is shipped and inert (`STORAGE_PROVIDER` unset on prod, so the S3 provider
and migration script never run). What is outstanding is one bucket.

- **Create `ea-sys-uploads` in `ap-south-1`** — Console runbook in
  [UAE_DOCUMENT_RESIDENCY_PLAN.md](UAE_DOCUMENT_RESIDENCY_PLAN.md) section 5.
  KMS key, block-all-public-access, versioning, IAM inline policy, then migrate
  and flip two env vars.
- **Why it is low priority:** the original justification was UAE residency and
  that is gone until `me-central-1` recovers. What remains is durability
  (versioning, KMS encryption at rest, 11 nines, off the unencrypted EBS root
  volume) plus being pre-staged for the UAE move. Section 11 of the plan argues
  both sides, including the honest counter: if encryption at rest were the only
  motivation, **enabling EBS encryption is free and more direct**.
- **UAE move** — blocked on AWS restoring `me-central-1` (evacuation notice,
  multi-month estimate, 2026-08-19). Revival is a bucket plus two env vars.
- **Permanent rule, do not lose it:** never delete the local
  `public/uploads/` copies, and the provider switch must stay reversible by one
  env var plus a redeploy (~22s). That is the regional-outage failover.

### Deferred from the same work

- **`storedFileExists` was removed** as speculative. If a caller ever needs it,
  it is five lines; do not re-add it "for completeness".
- **`storage-errors.ts` is a leaf module** purely so `api-errors.ts` does not
  transitively import the Supabase client. Marginal, kept, worth knowing why.
- **CloudFront in front of the public prefixes** — not needed at 2.5ms
  in-region. Would matter again if the bucket ever moves out of region.

### Analytics review (Aug 20, 2026): deferred findings

Self-review after the five-phase build. **H1 (full referrer left the browser
before being reduced) and M2 (rate limit sized for a person, not a venue) were
fixed in-band** (`8a1c...`); these are the rest, none of which blocks anything.

- **M3.** `MAX_HITS = 100_000` in the dashboard read.** One request could pull
  roughly 15 MB into a 3,500 MB container. Generous today by a wide margin
  (production's entire fortnight of public traffic is about 2,200 hits) but it
  is the number that bounds the worst case. Lower it, or move to a
  pre-aggregated daily table, when any single event approaches it.
  `src/analytics/store/event-traffic.ts`.
- **M4.** buffer overflow uses `Array.shift()` per hit**, which is O(n) element
  moves, in the state where the database is already unreachable and the process
  is least able to afford it. A ring buffer or dropping from the tail would fix
  it. Only reachable at 10,000 buffered hits, i.e. never in normal operation.
  `src/analytics/buffer.ts`.
- **M5.** the site-resolver cache holds 500 entries** and evicts oldest-inserted,
  not least-recently-used. Spraying unique slugs can evict the real entries and
  force a database lookup per legitimate hit. Bounded by the per-IP rate limit,
  so the cost is one indexed query, but an LRU would remove the vector.
  `src/analytics/store/site-resolver.ts`.
- **L1.** visitor counts are inflatable.** A script rotating its user agent
  produces unlimited distinct "visitors" from one address, because the identity
  is derived from IP plus user agent. This is inherent to every client-side
  beacon, Google Analytics included, and the alternative (a persistent
  identifier) is exactly what the design refuses. **Documented rather than
  fixed**; if a number ever looks implausible, this is the first thing to check.
- **L2.** up to 2 seconds of hits are lost on graceful shutdown.** The flush
  timer is `unref`'d so it cannot hold the process open, and there is no SIGTERM
  hook. A shutdown flush would close the window. Traffic measurement, not money.

Also deferred from the plan itself (§6.2, §7.4): country (needs a self-hosted
MaxMind database to avoid adding a third party), the org-level cross-event view,
and publishing `src/analytics/core/` as a package.

---

## `noUncheckedIndexedAccess`: measured, deliberately NOT flipped yet (Aug 25, 2026)

**Why it is on the list.** It would have caught a production outage at compile
time. The Travel Grants card was added to the Setup hub without a matching key
in the `statuses` map; `StatusPill` dereferenced `undefined` and the whole page
died with a Server Components render error, live. The compiler believed
`statuses["travel-grants"]` was a `SetupStatus` because indexing a
`Record<string, V>` is typed as always-present while this flag is off.

**Measured, not estimated** (flag on, `tsc --noEmit`, flag restored):

| Scope | Errors | Files |
|---|---|---|
| **Everything** | **1,527** | **272** |
| `__tests__/**` | 1,060 (69%) |, |
| **Shipped code** (`src/`, `worker/`, `scripts/`) | **~430** | ~180 |

By kind: 804 × TS2532 and 315 × TS18048 (both "possibly undefined") are the
class this is about; the remaining ~400 are knock-on assignability errors.
Worst single files: `speaker-agreement-pdf.test.ts` (110),
`speaker-agreement.ts` (54), `import/registrations/route.ts` (37).

### The recommendation: do NOT flip it globally right now

Three reasons, in order of weight:

1. **A rushed sweep would reinstate the bug with worse syntax.** Most of the 430
   are `arr[0]` where the author knows the array is non-empty. The mechanical
   fix is `!`, and 430 new non-null assertions is a codebase that has *told the
   compiler to shut up in 430 places* rather than one that is safer. The value
   only lands if each site is actually thought about, which is the expensive
   part and cannot be batched.
2. **Production is live.** A 430-site diff across the API surface, the services
   layer and the CRM carries real regression risk for a benefit that is
   preventative rather than corrective.
3. **69% of the noise is in tests**, where the bug class does not matter: a test
   indexing an array it constructed three lines earlier is not a hazard.

### The cheaper path, in cost order

1. **Class-specific guards where the class actually bites.** The Setup-hub
   coverage test (`setup-hub-status-coverage.test.ts`) is the template: compare
   the two lists in both directions, and make the runtime degrade rather than
   throw. Cheap, targeted, and it fixes the instance rather than the language.
2. **An app-only tsconfig as a NON-GATING CI job.** `tsconfig.strict.json`
   extending the base with the flag on and including only `src/`, reported but
   not blocking. That surfaces the ~430 number on every push so it can be burned
   down opportunistically, and it follows the precedent this repo already set
   with the tenancy job: non-gating first, promote to gating after enough
   consecutive green runs.
3. **Flip it globally** once (2) is at or near zero.

**Do not start (2) or (3) without an owner call.** (1) should just happen
whenever the class shows up.

### The narrower lesson, which applies regardless

`Record<string, V>` is the wrong type for a map that is *supposed* to be
exhaustive over a known key set. `Record<SlugUnion, V>` makes a missing key a
compile error today, with the flag off, and is a per-site change rather than a
project. Prefer it whenever the keys are known.

### Communications abstract picker: review findings (Sep 9, 2026, owner: fix later)

Adversarial review of `b6deb72a` (the abstract bulk email moving to Communications with a status filter and a pick-by-number list). Owner chose to ship Phase 3 first and take these on a later pass. Verified against source; none is a leak.

**Update (Sep 9, 2026, same day): #1 to #5 SHIPPED** (the server-side `audience-count` route on the resolver's own where, the 500-row fetch with a truncation notice, the reminder restricted to Draft / Revision requested, Send paused at zero or while uncounted, the lowercased dedup key). #6 to #9 remain.

**Update (Sep 9, 2026, later): #6 to #9 SUPERSEDED.** The tick list moved out of the send dialog onto the Communications card ("Select abstracts", chosen before composing, owner request), so the in-dialog ticked-count (#6), the masked-status-returning (#7) and the aria wiring (#9) findings no longer have a surface; the card now shows the real selection or the chosen status instead of a raw author count (#8), and the dialog says when a chosen status does not apply to the email type. Nothing left open here.

| # | Sev | Finding | Fix |
|---|---|---|---|
| 1 | HIGH | The abstracts GET hides DRAFTs from staff by design, so the picker never holds one, yet **Submission Reminder mails exactly draft authors**: the dialog says "0 recipients", Send stays enabled, the server mails everyone with a draft. Custom has the same gap (drafts mailed, counted 0). | A server-side audience count for abstract types computed by the SAME resolver (`countBulkEmailRecipients` or the precheck returning the size), and no tick list for the reminder type. Do not widen the GET. |
| 2 | MED | The Communications page fetches the newest 200 abstracts (`useAbstracts` with no `limit`); on a larger event the picker cannot find older numbers while the server mails all. | Fetch with `limit=500` and show a truncation notice when the page is full. |
| 3 | MED | `abstractStatusAllowedForType("abstract-reminder", *)` allows all seven statuses, so "Reminder + Accepted" tells accepted authors to submit. The server always allowed it; this is the first surface that offers it. | Restrict the reminder to DRAFT (arguably plus REVISION_REQUESTED) in the shared predicate and `assertAbstractTypeStatus`; update the test that pins seven. |
| 4 | MED | Send stays enabled at 0 recipients; the enqueue route does not resolve recipients, so the result is a green "queued" toast and a Sent-0 row. | Disable Send when the picker count is 0, AFTER #1 (else the reminder becomes unsendable). |
| 5 | LOW | Server dedups per-author types on the raw email (`seen.has(a.speaker.email)`) while the client count lowercases; `Speaker @@unique([eventId, email])` is case-sensitive, so legacy mixed-case rows count 4 and send 5. | Lowercase the server's `seen` key. |
| 6 | LOW | "N abstracts ticked" counts rows outside the current scope (tick 3 under Custom, switch to Decision with 1 decided: "3 ticked / 1 recipient"). | Label with the in-scope ticked count, or prune ticks when the type or status changes. |
| 7 | LOW | A masked status silently returns when the type flips back (Custom + Submitted, then Decision, then Custom again re-applies Submitted while the Select showed "all"). | Reset `localAbstractStatus` in the email-type change handler when the new type disallows it. |
| 8 | LOW | The card's "N recipients" is `uniqueSubmitters.size` (raw email set, no per-type scope) and disagrees with the dialog's count for every type. | Call it "authors", or compute via `countAbstractRecipients`. |
| 9 | LOW | The Filter-recipients toggle has `aria-expanded` but no `aria-controls`; the checklist has no `role`/label tying it to the search input. | Add both. |

### Travel grant follow-ups (parked Sep 8, 2026)

| Item | Note |
|---|---|
| **Offer the grant on the ACCEPTED decision email** | Owner parked this Sep 8, 2026. Today `{{travelGrantBlock}}` is built by three senders, the abstract submission confirmation (automatic, per-row resend and, since Sep 9, 2026, the Communications bulk resend) and the travel-grant invitation; `abstract-status-update` never computes it. Building it there means resolving the block per recipient inside `notifyAbstractStatusChange` (same `resolveTravelGrantBlock` call the confirmation makes) and advertising the token on that slug. A product change, not a fix: it re-offers the grant weeks after submission, to authors who may already have answered. |
| **Bulk send to a SELECTION of authors** | The POST accepts up to 500 `speakerIds` but the console sends one row at a time or "Remind N pending" (grant rows only). A checkbox column plus one send is the missing piece; "send to every eligible author who has no link yet" is the same button with a different resolver. |
