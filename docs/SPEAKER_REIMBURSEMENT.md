# Speaker Reimbursements

Web replacement for the paper **"Speaker / Faculty Reimbursement Form"** (bank
wire transfer request, Meeting Minds FZ LLC). Shipped July 20, 2026.

Speakers claim their **speaker fee / flight / hotel / ground transport / other
expenses** through a personalized token link — no login. Receipts and bank
details are collected online; finance pulls a CSV and processes the wires
outside the system.

**v1 is submission-only** (owner decision): the lifecycle is
`PENDING → SUBMITTED` with an organizer **"Reopen for edits"** back to
PENDING. Approval / mark-paid tracking is deliberately NOT built (the enum
leaves room to grow `APPROVED` / `PAID` later).

---

## 1. The model

| Model | What it is |
|---|---|
| `SpeakerReimbursement` | One per speaker per event (`speakerId @unique`; Speaker is already event-scoped). Carries the unguessable plaintext `token` (RsvpInvite pattern — the dashboard re-displays the copyable link, so no one-way hash), the Section-B snapshot fields (fullName/nationality/passportNumber/…), `claimLines` JSON (`[{item, currency, amount}]`), `bankDetails` JSON (beneficiary/bank/IBAN/SWIFT/…), and the declaration trail (`signedName`, `submittedAt`, `submittedIp`). |
| `SpeakerReimbursementDocument` | Uploaded files. `kind` is a **string** (PASSPORT / FLIGHT_RECEIPT / HOTEL_INVOICE / TRANSPORT_RECEIPT / OTHER) so adding a kind never needs a migration. |
| `Speaker.honorariumAmount` + `honorariumCurrency` | The organiser-agreed honorarium / speaker fee (Sep 3, 2026). On **Speaker**, not on the reimbursement row, because `{{honorarium}}` must resolve in an invitation sent before any link exists. Null = not agreed, rendered as 0. See §4c. Migration `20260903100000_add_speaker_honorarium` (two nullable columns, additive + idempotent). |

Migration `20260720120500_add_speaker_reimbursement` — additive + idempotent,
blue-green safe. Snapshot semantics: the speaker's answers live on the
reimbursement row, so a later Speaker edit never rewrites what was signed.

Shared logic lives in `src/lib/reimbursement/`:

- **`constants.ts`** — client-safe (NO Node imports; imported by the public
  form page). Currencies (`USD/AED/SAR` — owner decision, matches the paper
  form), claim items with their required receipt kind, document kinds, the
  Zod submit schema, `computeClaimTotals` (**per-currency — never summed
  across currencies**), `requiredDocumentKinds` / `missingDocumentKinds`
  (the receipt rule), and `canManageReimbursements()`.
- **`server.ts`** — token generation (Node crypto) +
  `loadReimbursementForSlug()` (token lookup, then event-slug assert — a
  valid token pasted under another event's slug 404s).

## 2. Access boundary (read this before touching any route)

Passport numbers + bank accounts are **wire-transfer data — the most
sensitive fields in the system**, stricter than the finance boundary
(`FINANCE_ROLES` includes MEMBER + ONSITE; this must not).

- **Who may see/manage: SUPER_ADMIN / ADMIN / ORGANIZER only** (owner
  decision, July 20 2026). MEMBER, ONSITE, CRM_USER and every org-null role
  see nothing.
- Every dashboard route — **reads included** — is gated with
  `denyReviewer(session)` with no allow-list: its restricted set is *exactly*
  the excluded population, so no new guard was needed. The named UI predicate
  is `canManageReimbursements()` (fails closed) — the speaker-profile card
  and console self-hide with it.
- **Uploaded files are NOT publicly served.** They live under
  `public/uploads/reimbursements/{eventId}/` so they ride the persistent
  Docker volume + the hourly DR sync like every other upload — but the public
  `/uploads/[...path]` catch-all **blocks the `reimbursements/` prefix**
  (403). The only read path is the authed
  `GET /api/events/[eventId]/reimbursements/[id]/documents/[documentId]`,
  which binds document → reimbursement → event (via `buildEventAccessWhere`)
  and traversal-guards the on-disk path.
- The CSV export logs an audited PII-extraction line (who pulled it, when,
  row count) — same rule as the RSVP roster export.

## 3. Routes

**Organizer** (all `denyReviewer`-gated + `buildEventAccessWhere`):

| Route | What |
|---|---|
| `GET /api/events/[eventId]/reimbursements` | List (`?speakerId=` narrows to one — backs the profile card; `?export=csv` streams the finance CSV). |
| `POST /api/events/[eventId]/reimbursements` | Create invites for `speakerIds[]` — mints tokens, skips existing (speakerId unique), silently drops foreign speaker ids. |
| `GET/PATCH/DELETE .../reimbursements/[id]` | Detail · **reopen** (`{action:"reopen"}`, conditional `SUBMITTED→PENDING` claim, audited) · delete (+ best-effort file unlink). |
| `POST .../reimbursements/send` | Email links — `{reimbursementId}` (single, explicit resend) or `{target: "all"\|"pending"}` + optional `subject`/`message`. EmailLog-based 10-min batch retry-safety; logged against the **SPEAKER** entity so sends show on the speaker's Email History. 10/hr/event. |
| `GET .../reimbursements/[id]/documents/[docId]` | Authed file stream (see §2). |
| `GET .../reimbursements/[id]/pdf` | The submitted claim as a PDF (Sep 15, 2026), rendered on demand by `reimbursement-pdf.ts` and never stored. **SUBMITTED only** (409 `NOT_SUBMITTED` otherwise). Full bank details and passport number; attached documents listed, not merged; one total per currency. 60/hr/user; every download is an EXPORT audit row (format `pdf`). |
| `GET/PATCH /api/events/[eventId]/speakers/[speakerId]/honorarium` | The organiser-agreed fee (§4c). `PATCH { amount, currency }`; amount 0 clears both columns. `denyReviewer(session)` with NO allow-list (the reimbursement boundary), `buildEventAccessWhere`, write bound to `{ id, eventId }`, 60/hr/user, audited `HONORARIUM_SET` with before/after. Deliberately not part of the speaker PUT, which admits WEBINARS. |

**Public** (token-gated, rate-limited per IP + per token, every rejection logs):

| Route | What |
|---|---|
| `GET /api/public/events/[slug]/reimbursement/[token]` | Event branding + prefill (saved snapshot wins, else the Speaker record; **`email` is always `Speaker.email`**, see below) + docs + status. |
| `POST` same | The submission. Enforces the **receipt rule** (400 `MISSING_DOCUMENTS` naming the uncovered kinds), then a **conditional claim on PENDING** (`updateMany` — a double-submit race commits exactly once, loser gets 409 `ALREADY_SUBMITTED`). On success: audit with IP (agreement-acceptance shape), `notifyEventAdmins`, and the automated confirmation email — both failure-isolated. |
| `POST .../documents` / `DELETE .../documents/[docId]` | Receipt upload / remove. Upload is allowed while PENDING **and after submission** (owner decision July 21, 2026 — append-only: a forgotten/illegible receipt can be added without a reopen; post-submission uploads write a `DOCUMENT_ADDED` audit that surfaces on the speaker's Activity timeline). DELETE stays **PENDING-only** — nothing attached to a signed form is speaker-removable. PDF/JPG/PNG **magic-byte validated**, 10MB, max 15 per form. |

## 4. The receipt rule

The paper form's "Expenses without receipts cannot be processed" is enforced
server-side at submit (and mirrored client-side for inline feedback):

- **PASSPORT** — always required.
- Each claimed item requires its receipt kind: FLIGHT → FLIGHT_RECEIPT,
  HOTEL → HOTEL_INVOICE, TRANSPORT → TRANSPORT_RECEIPT, OTHER → OTHER.
- **SPEAKER_FEE is the one item that needs no receipt.**

Source of truth: `CLAIM_ITEMS[].receiptKind` + `requiredDocumentKinds()` in
`src/lib/reimbursement/constants.ts`.

## 4b. The email is locked to the Speaker record (Sep 2, 2026)

Section B prefills from the Speaker row and the speaker may correct most of
it (name as on passport, designation, institution, phone). **`email` is the
exception.** It renders read-only on the form, is not part of
`reimbursementSubmitSchema`, and the POST writes `Speaker.email` regardless of
what the body carries. Two reasons, both about what the address IS here:

- It is the identity the private link was sent to. Letting the holder of a
  token retype it would let them redirect the confirmation email, which is the
  receipt for the declaration's "processed within 45 days" promise, to a
  mailbox the invite never went to.
- It is what finance sees. `SpeakerReimbursement.email` is exported in the
  CSV and shown in the console; a retyped value made it disagree with the
  speaker record with nothing flagging the divergence.

Changing a speaker's email goes through the organizer's Change Email flow
(`PATCH .../speakers/[id]/email`), the same rule every other surface follows
since April 24, 2026. The snapshot column stays: a later Change Email does not
rewrite what was signed, but what gets snapshotted is now the canonical
address, not user input. The GET prefill also reads `Speaker.email` rather
than the snapshot, so a form submitted before the lock with a retyped address
is corrected on its next submit instead of carried forward.

## 4c. The honorarium / speaker fee is organiser-set and locked (Sep 3, 2026)

Before this the "Speaker Fee" line was one more expense the speaker typed. It
is now the organiser's figure, and only theirs. Owner decisions, verbatim:
"locked", "if not set, show it as 0", "speaker cannot add it", "honorarium /
speaker fees, not just speaker fees".

- **Where it lives:** `Speaker.honorariumAmount` (Decimal 12,2) +
  `honorariumCurrency` (USD / AED / SAR, the reimbursement set). The single
  reader is `readHonorarium()` in `constants.ts`: null unless the amount is
  positive AND the currency is one the form pays in, so a figure in EUR reads
  as not set rather than rendering with a currency finance cannot wire.
- **Where it is set:** the reimbursement console (inline per row, plus a
  column in the CSV) and the Reimbursement card on the speaker page. Both call
  the honorarium route above. Not the speaker form, not the CSV importer, not
  MCP (see §8).
- **On the form:** Section C renders a locked "Honorarium / Speaker Fee" line
  showing the agreed figure, or `0.00` with "no honorarium has been agreed"
  when none is. There is no input. The expense items below it are the only
  drafts the speaker owns.
- **On submit:** the body carries expense lines only. The POST drops any
  `SPEAKER_FEE` line it receives (logged
  `reimbursement-public:speaker-fee-in-body-ignored`, since the form never
  sends one) and injects the organiser's figure through
  `effectiveClaimLines()`, the same helper the form uses for totals and the
  receipt rule, so the two cannot disagree. Zero effective lines (no fee
  agreed, no expenses ticked) is refused with 400 `NOTHING_TO_CLAIM`; the
  submit schema no longer carries `.min(1)` on `claimLines` because emptiness
  is only decidable after the injection.
- **Stored shape is unchanged:** the injected line lands in `claimLines` as
  `{ item: "SPEAKER_FEE", ... }`, so the console totals, the CSV, the
  confirmation email's claim table and every existing reader keep working. A
  snapshot saved before the lock is stripped of its speaker-typed fee on the
  GET prefill.
- **Visibility follows the reimbursement boundary, not finance.** The speaker
  list and detail GETs (and the PUT response) return whole rows via `include`,
  so `stripHonorariumFields()` removes the two columns for anyone outside
  `canManageReimbursements` (MEMBER, ONSITE and WEBINARS included; an API key
  keeps them, being admin-equivalent everywhere). The `HONORARIUM_SET` audit
  row is dropped from the Activity timeline for the same population, because
  its before/after IS the fee.
- **The variable:** `{{honorarium}}` ("USD 1,500.00", or "0.00"),
  `{{honorariumAmount}}`, `{{honorariumCurrency}}`. Added to
  `SpeakerEmailContext`, which every speaker send reads (bulk, single,
  per-speaker previews, the agreement HTML merge and the `{honorarium}` .docx
  field), and built directly in the two token-link senders (reimbursement +
  profile-form invitations) and the received receipt through one
  `honorariumVars()`.
- **What the default agreement says:** the MMG faculty agreement and its email
  state "no speaker fee or honorarium is provided" in five places. That text
  is deliberately untouched. An event that pays one edits its own copy and can
  state the amount with the variable.

## 4d. Which types a speaker may claim is organiser-set (Sep 8, 2026)

The form used to offer all five claim items to everyone. An organiser now
chooses, per event and per speaker, which of Honorarium / Flights / Hotel /
Ground transport / Other appear on the form, and the server enforces it.

- **Event default** lives in `Event.settings.reimbursement.claimItems` (no
  migration). Absent, empty or corrupt reads as **all five**: the reader
  fails OPEN because an empty set would make every form say "nothing to
  claim" with no way for the speaker to tell why. Set from the console's
  "Reimbursement types offered" card through `GET/PUT
  /api/events/[eventId]/reimbursements/settings` (the atomic
  `updateEventSettings` merge, so a concurrent webinar/sponsor save cannot
  clobber it; audited `REIMBURSEMENT_SETTINGS_SET`).
- **Per-speaker override** lives on the Speaker record
  (`Speaker.reimbursementClaimItems Json?`, migration `20260908130000`),
  beside the honorarium and for the same reason: settable before any link
  exists. `null` = follow the event default; a list wins outright (it is not
  intersected with the event list, so a single speaker can be offered a type
  the event withholds from everyone else). Set from the console row's detail
  dialog or the speaker profile's Reimbursement card through `GET/PATCH
  /api/events/[eventId]/speakers/[speakerId]/reimbursement-types`
  (honorarium-route boundary: `denyReviewer(session)` with no allow-list,
  write bound to `{ id, eventId }`, audited `REIMBURSEMENT_TYPES_SET`).
- **One resolver**: `allowedClaimItems({ eventSettings, speakerClaimItems })`
  in [constants.ts](../src/lib/reimbursement/constants.ts). The public GET
  returns it as `allowedItems`; the form renders only those expense rows and
  shows the locked honorarium line only when `SPEAKER_FEE` is in the set. The
  public POST **refuses** any other line with 400 `CLAIM_ITEM_NOT_OFFERED`
  (naming the offending keys, warn-logged) rather than trimming it, so a
  crafted request is answered, not silently corrected; and
  `effectiveClaimLines(honorarium, lines, allowed)` injects the organiser's
  fee only when Honorarium is offered. A saved line of a type the organiser
  has since withdrawn is dropped from the prefill for the same reason.
- **Visibility** follows the honorarium: `stripHonorariumFields()` also
  removes `reimbursementClaimItems` from the speaker list/detail payloads for
  everyone outside `canManageReimbursements`, and the Activity feed drops the
  `REIMBURSEMENT_TYPES_SET` row for that population.

## 5. Emails

Two system templates (both in `DEFAULT_TEMPLATES`, editable per-event under
Communications → Email Templates, covered by the preview-vars + slug-mirror +
organizerSignature drift tests):

- **`speaker-reimbursement-invitation`** — the link email. Human-triggered;
  carries `{{reimbursementLink}}` (per-recipient token link),
  `{{personalMessage}}`, `{{organizerSignature}}`.
- **`speaker-reimbursement-received`** — automated confirmation on submit
  (the speaker's timestamped receipt — the declaration promises wire payment
  within **45 days** of receipt). Carries `{{claimSummary}}` (HTML table) /
  `{{claimSummaryText}}`. Transactional → deliberately no organizerSignature.
- **`{{honorarium}}` / `{{honorariumAmount}}` / `{{honorariumCurrency}}`** on
  every speaker template (invitation, agreement, custom, both token-link
  requests, the received receipt): the organiser-agreed fee, `0.00` when none
  is agreed (§4c). Not in any default body; organisers add the token where an
  event pays a fee.

Both send dialogs (console + speaker-profile card) offer **Preview** via the
shared `/email-preview` route (template auto-selected, typed subject/message
merged) and a deep link to the template editor.

## 6. Organizer UI

- **Console** `/events/[eventId]/reimbursements` (Setup-hub card): add
  speakers, email links (all/pending/single, with preview), copy links,
  review submissions, CSV export, reopen, delete, and the **Honorarium**
  column (inline amount + currency; shown again on the submission detail as
  "set by you"; a column in the CSV).
- **Speaker profile card** (`speaker-reimbursement-card.tsx`): status +
  claimed totals, *Create & email link* (create → send dialog with preview),
  resend, copy link, open console, and the **Honorarium / speaker fee** row
  (settable before any form exists, since the email variable needs it).
  Self-hides outside the boundary.
- **Download PDF** (Sep 15, 2026): a file icon on submitted console rows, a
  button in the submission view and on the profile card. All three fetch then
  save through `downloadExport`, so a refusal is a toast rather than an error
  page saved as a `.pdf`. The filename comes from `reimbursementPdfFilename`
  in the constants, shared with the route's `Content-Disposition`.
- **Speaker Activity timeline**: reimbursement audits fold in via
  `activity-feed.ts` (actions remapped to `REIMBURSEMENT_SUBMITTED` /
  `REIMBURSEMENT_REOPENED` etc. so the card reads like a sentence); the
  invitation emails appear via their SPEAKER EmailLog rows.

## 7. Tests

- `__tests__/lib/reimbursement.test.ts` — totals (incl. never-sum-across-
  currencies), receipt rule, access predicate truth table, submit schema
  guardrails (declaration literal-true, bank account-or-IBAN refine, …).
- `__tests__/api/reimbursement-public-routes.test.ts` — conditional-claim
  submit, lock/404/race-lost, MISSING_DOCUMENTS naming kinds, mail-blip
  never fails a committed submission, the `/uploads/reimbursements/`
  public-serve block, and the honorarium lock (fee injected first, body fee
  ignored + logged, fee-only submission, NOTHING_TO_CLAIM, GET prefill
  stripped). Mutation-verified: removing the injection fails four tests.
- `__tests__/api/speaker-honorarium-route.test.ts` — the boundary through the
  real `denyReviewer` (MEMBER / ONSITE / WEBINARS / REVIEWER / SUBMITTER /
  REGISTRANT refused), the `{ id, eventId }` write, 0 clears both columns,
  the audit's before/after, unsupported currency reads as unset.
- `__tests__/api/reimbursement-settings-route.test.ts` (Sep 8) — the
  event-level types: the same RBAC matrix, GET defaults to all five, PUT's
  function-form patch keeps sibling settings keys, audit before → after.
- `__tests__/api/speaker-reimbursement-types-route.test.ts` (Sep 8) — the
  per-speaker override: null = inherit stored as JSON null, `{ id, eventId }`
  write, a missed write is a 404 with no audit, effective = override ?? event.
- `__tests__/lib/reimbursement.test.ts` also pins the readers (Sep 8): absent /
  empty / corrupt event config reads as all five, the override wins, the
  submit schema canonicalises order, `effectiveClaimLines` drops a disallowed
  line and injects the fee only when Honorarium is offered; and the public
  route suite pins `allowedItems` on GET, 400 `CLAIM_ITEM_NOT_OFFERED` on
  POST, no fee injected when not offered, withdrawn types not prefilled.
- `__tests__/lib/speaker-honorarium-context.test.ts` — the three variables in
  `buildSpeakerEmailContext` + `mergeAgreementHtml`.
- `__tests__/api/restricted-role-reads.test.ts` — the roster strips the fee
  for MEMBER / ONSITE / WEBINARS / org-null, keeps it for staff + API keys.
  Mutation-verified: removing the strip fails four tests.
- `__tests__/lib/activity-feed-honorarium-gate.test.ts` — the
  `HONORARIUM_SET` audit row is dropped from the timeline outside the
  boundary and defaults closed. Mutation-verified: removing the gate fails
  two tests.

## 8. Deferred (deliberately not built)

- Approval / mark-paid workflow (v1 is submission-only; finance uses the CSV).
- A `speaker-reimbursement` emailType in the **bulk-email pipeline** — the
  dedicated send route is the one sender (owner: "no need", July 20 2026).
- MCP/agent tools.
- **Payee profile (§9):** a way for the person to REMOVE their saved details
  (they can only change them), a staff view of a profile (staff see each
  claim's snapshot, as before), moving a profile when staff change a speaker's
  email (the new address simply starts without one), and a retention period
  (with the other retention items on the GDPR backlog).
- **Honorarium via MCP or the speaker CSV import.** `create_speaker` /
  `update_speaker` / `list_speakers` do not carry it. Exposing it means
  deciding whether an org API key (admin-equivalent everywhere) may set a
  payment figure through an agent; it is set from the console or the speaker
  page only.

## 9. Payment details kept for the next claim (Dec 1, 2026)

**Why.** By Dec 1, 2026, 60 claims had been submitted by 46 people, and 11 of
them had filled the whole form on two or more events: 25 of the 60 forms.
All 60 were honorarium only (the organiser's fee, no expense line), so for a
returning speaker there was nothing new to type, and they still retyped their
passport and bank details each time. Owner: "store it in a table, the speaker
can manage it in their account and can always edit before submitting".

**The table.** `PayeeProfile`: one row per person per organisation, keyed by
ADDRESS (`@@unique([organizationId, email])`, lower-cased), never by account,
because only 1 of the 86 claims belonged to a speaker with a sign-in. It holds
the name as on the passport, nationality, passport number, country, the bank
details (the claim's own shape, `storedBankDetails`) and the profile's OWN
passport copy under `reimbursements/payee/{organizationId}/` (private, like
every reimbursement file). Migration `20261201100000_add_payee_profile`,
additive and idempotent. Policy in `prisma/rls/reimbursement.sql`.

**The one module.** `src/services/payee-profile-service.ts` is the only code
that reads or writes the table. Never import `db.payeeProfile` anywhere else.

**On the emailed link (no sign-in).**

- `GET` gives a claim not yet filled in `savedDetails`: a MASKED summary
  (`src/lib/reimbursement/saved-details.ts`: names in full, the passport number
  as its last 3 characters, the account as its last 4, never more than half of
  a short number). The link is emailed and gets forwarded, so the numbers never
  reach the page.
- **Never back to the link either** (review of ba1a91f6c). The claim records
  which parts it took from the file (`SpeakerReimbursement.identityFromFile`,
  `bankFromFile`). A SUBMITTED claim's `GET` sends no passport number,
  nationality or bank details at all (the page shows no form then). A claim
  staff REOPEN prefills what was typed on it, as before, and offers a part it
  took from the file masked again. Before this, a link holder could submit
  with "use these" and read the full numbers back from the next `GET`.
- Which parts a claim may take is one rule, `savedPartsOffered`: a part not
  yet typed into the claim, or one it took from the file before; nothing once
  submitted.
- The form shows "Passport details on file" and "Bank details on file", each
  with **Change**, which brings the empty fields back. The parts are
  independent: `useSavedIdentity` and `useSavedBank` on the `POST`, and a part
  taken from the file is not sent at all (`reimbursementSubmitInputSchema`).
- The `POST` asks the SAME function the `GET` asked (`loadSavedDetailsForClaim`),
  so a submit can never use what the form did not offer; asking for a part that
  is not on file is 409 `SAVED_DETAILS_UNAVAILABLE` and the form falls back to
  the empty fields. The form also says WHICH details it showed
  (`savedDetailsVersion`, the summary's `updatedAt`): if the file changed
  since, the submit is 409 `SAVED_DETAILS_CHANGED`, because the person agreed
  to "account ending 4321" and not to whatever is on file now.
- **Only for the same person.** One address is sometimes used for two people
  (an assistant's mailbox: on production 4 of 52 addresses with more than one
  speaker record carried different surnames). Details are offered only when a
  given name AND a family name of the speaker are both found in the name on
  file (`savedNameMatchesSpeaker`; particles such as "al", "van", "de" and
  titles never count, and "Al-Hashmi" equals "ALHASHMI"). One shared word is
  not enough: two doctors on one mailbox who share a given name are two people.
  A name the rule cannot read (an initial only, a non-Latin script) is refused,
  which costs that person the full form and nothing else. Nothing offered is
  logged as `payee-profile:name-mismatch-not-offered` (info).
- **The passport copy.** A claim using the passport on file gets its OWN copy
  of the file as a `PASSPORT` document (`attachSavedPassportToClaim`), attached
  BEFORE the claim is taken, so finance finds the passport on the claim as on
  any other and a claim is never submitted without one. A double submit that
  loses the race takes its copy back. Each row owns the file it names:
  deleting a claim never takes the profile's copy.
- **What is kept.** After a claim is submitted, `savePayeeProfileFromClaim`
  writes the profile from it. It never fails the claim (the claim is already
  committed; a failure is logged). A passport uploaded ON the claim replaces
  the copy on file; a reused one is left alone. A REOPENED claim sent in again
  carries details as old as the claim, so it corrects only a profile it wrote
  itself: one written since by a newer claim or by the person is left alone
  (`payee-profile:kept-newer-details`).
- The submit audit row says which parts came from the file
  (`changes.savedDetails`). The claim keeps its own full snapshot, so the
  console, the CSV and the PDF are unchanged.

**In My account (signed in).** The **My reimbursements** page
(`/my-account/reimbursements`, since Dec 1, 2026; for its first hours this was
a section at the foot of My details, where nobody would look for it). The
sidebar lists it for a REGISTRANT, SUBMITTER or REVIEWER, and the account menu
for everyone (staff have no portal pages in their sidebar), but only for a
person it applies to: the portal summary (`GET /api/my-reviews?summary=1`)
answers `hasReimbursements` by asking the page's own rule (`hasPayeeRecord`),
so the link and the page cannot disagree. Opened by anyone else, the page says
there is nothing here.
(`src/components/registrant/my-reimbursements.tsx`,
`GET/PUT /api/registrant/payee-profile`, `GET/POST .../passport`): the person's own
details in full, editable, a passport copy to replace, and their claims with
the link to each form. A save applies to the NEXT claim; a submitted claim
keeps what was signed. Rules:

- The door is the account's PROOF that it owns its address (`scope.confirmed`,
  `registrant-access.ts`), never the address alone: the profile is keyed by
  address, and an account anyone can make on someone else's address reads and
  writes nothing. Unconfirmed, the page appears only for an account whose OWN
  linked speaker record has a claim, and says to confirm the address.
- **Who it applies to is one rule, `hasPayeeRecord`: a reimbursement CLAIM, or
  payment details on file.** Being a speaker is not enough (review of
  99598563e): every abstract author is a speaker record, and the first version
  would have shown them all the link and an empty bank form. Claims count on
  the speaker records linked to the account and, once the address is proven,
  on it. Everyone else gets `available: false`.
- The passport copy is shown back only to its owner: a **View** link beside
  Replace opens it in a new tab (`GET .../passport`, inline, never cached,
  60 an hour per user; owner, Dec 1, 2026). The emailed claim link never gets
  the file.
- Saving a DIFFERENT passport number takes the copy of the old passport off the
  file (the page asks for the new one), so the next claim never attaches it.
- A change writes an audit row (`PAYEE_PROFILE`, `UPDATE`) naming the FIELDS
  that changed, never a value. Logs carry no value either.
- The organisation comes from the host (`resolveRequestOrgId`). Production's
  address resolves; plain `localhost` does not unless `DEFAULT_ORG_ID` is set,
  so the section is hidden in local development without it.

**The details are shown in full in My account, and the owner accepted what
that means** (Dec 1, 2026, "I accept the cc risk"). The proof that an account
owns its address is also set by accepting an invitation, and a reviewer
invitation's set-password link is copied to its CC and BCC (owner, Nov 19,
2026). So a copied recipient who sets the password for a new reviewer that
has claimed before can read and change that person's details. A review that
raises this again is answered, not fixed.

**Bank details that changed since the last claim are NOT flagged** (owner,
Dec 1, 2026: finance checks every claim against what was submitted and against
QuickBooks).

**The people who claimed before this shipped** get a profile from their latest
submitted claim through the same service function, run once after the deploy:

```
docker exec ea-sys-worker npx tsx scripts/backfill-payee-profiles.ts          # dry run
docker exec ea-sys-worker npx tsx scripts/backfill-payee-profiles.ts --write  # apply
```

It never overwrites a profile, keys each one by the address the link went to
(`Speaker.email`, never the claim's own snapshot, which a speaker could retype
before Sep 2, 2026), and prints counts and claim ids only.

Tests: `__tests__/lib/reimbursement-saved-details.test.ts` (masking, the name
rule, the submit schema), `__tests__/services/payee-profile-service.test.ts`,
`__tests__/api/reimbursement-public-routes.test.ts` (the "details on file"
block), `__tests__/api/registrant-payee-profile-route.test.ts`,
`__tests__/lib/backfill-payee-profiles.test.ts`, and the two PayeeProfile
cases in `tests/tenancy/reimbursement-rls.test.ts`.

## 10. Passport numbers and bank details are encrypted where they are stored (Dec 1, 2026)

**Why.** `passportNumber` and `bankDetails` were plain text on every claim
since July 2026 and on the payee profiles of §9. So every copy of the database
carried them in the clear: the hourly dumps in the DR bucket, a read-only SQL
session, and every developer's local copy of production. Owner: "should we
encrypt them?", then "encrypt next".

**What it protects, and what it does not.** A copy of the database without the
key shows nothing. It does not protect against the app itself (it holds the
key), against staff who may see reimbursements, or against the masked form
link. Names, nationality and the claim lines stay readable. The passport FILES
were already encrypted on S3.

**The one module.** `src/lib/reimbursement/secret-fields.ts` (AES-256-GCM) is
THE way to read or write these two columns on `SpeakerReimbursement` and
`PayeeProfile`. A stored value is either plain (as before) or `enc:v1:...`
(for `bankDetails`, that string as the JSON value); every reader takes both.

- Reading answers "could it be read". A SCREEN or a file shows the marker
  `[cannot be read]` (`claimForDisplay`: the console, the finance CSV, the
  claim PDF), never a blank, because a blank would say "no bank details given".
  LOGIC treats an unreadable value as not there (`textOrNull`, `jsonOrNull`):
  it is never offered to a speaker and never copied into a claim.
- **Never read these columns straight from a row in a new place.** The nine
  readers: the form's loader (`server.ts`), the public route's writes, the
  console list and CSV, the claim detail, the claim PDF, the payee profile
  service, and the two scripts.
- Nothing filters or searches on these columns, so no query changed.

**The key** is `PII_ENCRYPTION_KEY`, its own setting and deliberately not the
login secret: rotating `NEXTAUTH_SECRET` must never touch bank data.
`PII_ENCRYPTION_KEY_PREVIOUS` is read for decryption only, for a rotation.
**Lose the key and the stored details are gone**: speakers would have to
submit again. It is kept OUT of the nightly settings backup (it would sit in
the same bucket as the database dumps) and a second copy lives in AWS
Parameter Store and the owner's password manager.

**A local copy of production cannot show these details**, by design: it has no
key, so the console shows `[cannot be read]` and a claim form offers nothing
on file. The same was already true of Zoom credentials.

### 10.1 Turning it on (the owner's steps, in this order)

Step A can be done any time. Steps B to F need this code deployed.

**A. Stop the key reaching the backup bucket, BEFORE the key exists.** On the
Mumbai box, `crontab -e`, and replace the daily `.env` line with:

```cron
0 21 * * * grep -v '^PII_ENCRYPTION_KEY' /home/ubuntu/ea-sys/.env | aws s3 cp - s3://ea-sys-dr-singapore/env/$(date -u +\%F).env --region ap-southeast-1 >> /home/ubuntu/cron-dr-backup.log 2>&1
```

**B. Make the key and keep two copies outside the box.**

```
openssl rand -base64 48
aws ssm put-parameter --name /ea-sys/pii-encryption-key --type SecureString --value '<the key>' --region ap-southeast-1
```

Also save it in the password manager. (Singapore, so it can be fetched when
Mumbai is down.)

**C. Give the app the key.** Add to `/home/ubuntu/ea-sys/.env`:

```
PII_ENCRYPTION_KEY=<the key>
```

then `./scripts/deploy.sh`, so the web and worker containers are made again
with it (all three load `.env`). Nothing changes yet: values are still written
plain. Open a submitted claim in the console to confirm it still reads.

If the Vercel deployment is ever used against the production database, give
it the same two settings: a deployment without the key shows
`[cannot be read]` and stores new values plain.

**D. Start encrypting new values.** Add `PII_ENCRYPTION_WRITE=true` to the same
file and run `./scripts/deploy.sh` again.

**E. Convert what is already stored.**

```
docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts          # dry run: counts
docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --write
```

It is idempotent, checks every value decrypts to what it was before writing
it, skips a row somebody changed meanwhile (run it again), and prints counts
and ids only.

**F. Check.** Open one submitted claim in the console, download its PDF and
the CSV: the details read as before. Then `npm run prod:psql`: this must
answer 0 and 0 (nothing left plain):

```sql
SELECT (SELECT count(*) FROM "SpeakerReimbursement" WHERE "passportNumber" NOT LIKE 'enc:v1:%' OR jsonb_typeof("bankDetails") = 'object'),
       (SELECT count(*) FROM "PayeeProfile" WHERE "passportNumber" NOT LIKE 'enc:v1:%' OR jsonb_typeof("bankDetails") = 'object');
```

**The switch on without a key is an error, and says so**: values are then
written plain and the log carries `secret-fields:switch-on-without-key` (once
per process). A box restored from the settings backup starts in that state.

### 10.2 The way back

- **Stop encrypting:** set `PII_ENCRYPTION_WRITE=false`, deploy. Encrypted
  values still read (the key is still there); new ones are written plain.
- **Back to plain text everywhere:** the above FIRST (or the running image
  goes on encrypting new values), then
  `docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --undo --write`,
  then the same without `--write`: it must report nothing left to make plain.
- **An image OLDER than this code cannot read an encrypted value**: it would
  show `enc:v1:...` to finance, and the older worker image has no undo
  script. Before rolling the image back past this change, do the three steps
  above, in that order (docs/ROLLBACK.md).
- **Rotating the key.** Never through plain text:
  1. Put the old key in `PII_ENCRYPTION_KEY_PREVIOUS`, the new one in
     `PII_ENCRYPTION_KEY` (and in Parameter Store and the password manager),
     deploy. Everything still reads; new values use the new key.
  2. `... encrypt-reimbursement-details.ts --rekey` (dry run), then
     `--rekey --write`: each value still under the old key is decrypted and
     encrypted again under the new one in ONE write.
  3. Run `--rekey` once more. Only when it reports nothing "still under
     another key" and nothing that "could not be decrypted", remove
     `PII_ENCRYPTION_KEY_PREVIOUS` and deploy. A value left under the old key
     when it is removed is lost.
- **My account on a machine without the key** says the saved details cannot be
  shown right now, and refuses a save (503 `DETAILS_UNAVAILABLE`): blank fields
  would be retyped and saved over details that are still there.

### 10.3 Checked on the local copy (Dec 1, 2026)

With a throwaway key: the console list, the CSV, a claim's detail and its PDF
read the same before and after converting 38 claims and 33 profiles (compared
by hash); the database then held no plain value; a second run converted
nothing; without the key the console showed the marker in all 85 fields and
leaked no `enc:v1:` text, and a claim form offered nothing on file; `--undo`
put every row back. Tests: `__tests__/lib/reimbursement-secret-fields.test.ts`
and the "stored encrypted" blocks in the payee service, public route and PDF
route tests.

**Not covered:** supplier bank details in Budgets (`Supplier.bankDetails`) are
still plain text (owner, Dec 1, 2026: leave them out of this change).

