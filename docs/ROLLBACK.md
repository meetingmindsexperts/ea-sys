# Rollback Runbook — EA-SYS

**Last updated:** July 31, 2026
**Audience:** operators (Krishna / on-call). Browseable in-app at `/admin/docs`.

> ✅ **Both rollback axes are drilled — they work.**
> **Code (Docker image):** drilled end-to-end on production July 14, 2026 — **22 s**, zero downtime
> ([§1.6 Drill log](#16-drill-log--july-14-2026)).
> **Database (Postgres restore):** the restore mechanism is **~6 s** for our data (measured
> 2026-07-31) and was exercised for real in INC-002 (restore op ~1 min; RTO ≈ 14 min end-to-end,
> almost all of it diagnosis, not the DB op) — [§2.1 Drill log](#21-drill-log--database-restore).
> An untested rollback path is not a rollback path; re-drill after any change to `deploy.sh`, the
> compose file, or the CI workflow.

EA-SYS has **two independent rollback axes**. Know which one you need before touching anything:

| What broke | What to roll back | Tool | Time to restore | Data loss |
|---|---|---|---|---|
| A bad deploy — new code misbehaves, UI broken, 500s after a release | **Code (Docker image)** | `IMAGE_TAG=<sha> bash scripts/deploy.sh` | **~25 s** (measured) | None |
| Bad/lost DATA — wrong bulk edit, accidental deletes, corruption | **Database** | S3 `pg_dump` restore points (Singapore DR bucket) | restore op **~seconds–1 min**; **~14 min** incident RTO incl. diagnosis (measured, INC-002) | ≤ 1 h (RPO = dump cadence) |
| Lost uploaded files (photos, cert PDFs, agreement docs) | **Uploads** | Hourly S3 mirror | Minutes | ≤ 1 hour |
| Broken `.env` on the box | **Env file** | Daily S3 copy | Minutes | ≤ 24 h (env rarely changes) |

Code and data roll back **independently** — a code rollback never touches the DB, and a DB restore never touches the running containers.

---

## 1. Code rollback — previous Docker image

### How it works

Every push to `main` triggers GitHub Actions, which builds and pushes two images to ECR
tagged with the **full 40-character git commit SHA**:

- web: `803726282629.dkr.ecr.ap-south-1.amazonaws.com/ea-sys:<sha>`
- worker: `…/ea-sys:worker-<sha>`

`scripts/deploy.sh` accepts `IMAGE_TAG=<sha>` and pulls exactly that pair. A rollback is
therefore **the normal blue-green deploy, pinned to an old SHA** — same health check, same
graceful nginx switch, zero downtime. If the health check fails, nginx never switches and
the currently-running version keeps serving (a rollback can't make things worse).

**Two timings, don't conflate them** (this is why an incident feels faster than a release):

| Path | What it does | Measured |
|---|---|---|
| **Pinned rollback** (`IMAGE_TAG=<sha>`) | Pull 2 images from ECR → migrate → health-check → nginx switch | **~22 s** |
| Full CI deploy (a push to `main`) | Lint + typecheck + **build 2 images** + push to ECR + the above | **~7 min** |

In an incident you are on the first row. The build is what costs the minutes, and a rollback skips it.

### Steps

**Step 1 — find the image tag.** The tag is the **full 40-character git commit SHA** — a short
SHA will not work. Three ways to get one:

```bash
# (a) From git — the usual way. Pick the last-known-good commit, then expand it:
git log --oneline -15
git rev-parse ba69eab            # → ba69eabac3ae3ecaed9c5a9025b745cf1ebd1e60

# (b) From ECR — what is actually deployable right now (newest first):
aws ecr describe-images --repository-name ea-sys --region ap-south-1 \
  --query "reverse(sort_by(imageDetails,&imagePushedAt))[:10].imageTags" --output table

# (c) From the box — what you are rolling back FROM (the tag is in the image name):
docker ps --format '{{.Names}} | {{.Image}}'
```

⚠️ **Do not roll back to `:latest`.** It is a moving tag — it points at the newest build, which
during an incident is usually the thing you are trying to escape. Always pin an explicit SHA.

💡 Identical code produces one ECR image with several tags (the July-14 drill's empty commit
deduplicated onto the previous worker image's digest). Two tags pointing at one digest is normal,
not a bug.

**Step 2 — confirm the image exists in ECR** (optional but cheap):

```bash
aws ecr describe-images --repository-name ea-sys --region ap-south-1 \
  --query "reverse(sort_by(imageDetails,&imagePushedAt))[0:10].imageTags" --output table
```

If the SHA is missing from ECR (very old commit, lifecycle-pruned), `deploy.sh` falls back
to **building on the box from the checked-out code** — in that case `git checkout <sha>`
in `/home/ubuntu/ea-sys` first, and expect ~8 min instead of ~1 min.

**Step 3 — run the pinned deploy on the box:**

```bash
aws ssm start-session --target i-0b51ab1213d084640 --region ap-south-1
sudo su - ubuntu
cd /home/ubuntu/ea-sys
IMAGE_TAG=<full-40-char-sha> bash scripts/deploy.sh
```

Never run raw `docker compose` in `/home/ubuntu/ea-sys` — always go through the script
(it owns slot selection, health checks, the nginx switch, and stopping the old slot).

**Step 4 — verify:**

```bash
curl -s https://events.meetingmindsgroup.com/api/health      # 200
curl -s https://events.meetingmindsgroup.com/worker/health   # 200 with fresh lastTickAt
docker ps                                                     # active slot + worker up
```

Then in the app: log in, open an event's registrations list, and check `/logs` for a clean
minute (no error-level entries from the fresh containers).

**Step 5 — stop CI from re-deploying the bad code.** ⚠️ **The rollback pins the running
containers, not the repo.** The box now runs an old image while `main` still contains the bad
commit — so **the next push that touches code re-deploys it and undoes your rollback**. Either:

- `git revert <bad-sha>` and push (preferred — history stays honest and CI redeploys the
  reverted state), or
- hold all code pushes until a forward fix lands.

(Docs-only pushes are safe in the meantime — they don't deploy. See Gotchas.)

### Gotchas

- **Encrypted reimbursement details (Dec 1, 2026).** An image older than the
  encryption code cannot read a passport number or bank details stored as
  `enc:v1:...`: finance would see that text, and the older worker image does
  not have the script that undoes it. If `PII_ENCRYPTION_WRITE` has ever been
  on, do this BEFORE rolling the image back past that code, in this order
  (docs/SPEAKER_REIMBURSEMENT.md §10.2):
  1. Set `PII_ENCRYPTION_WRITE=false` in `.env` and `./scripts/deploy.sh`, or
     the running image goes on encrypting new values while you undo.
  2. `docker exec ea-sys-worker npx tsx scripts/encrypt-reimbursement-details.ts --undo --write`
  3. Run it again without `--write`: it must report nothing left to make plain.
  4. Only then roll back.

- **The worker rolls back with the web tier** — `deploy.sh` deploys both images from the
  same `IMAGE_TAG`. Don't try to roll them back separately. (Verified in the drill: both
  containers came back on the pinned SHA.)

- **The box's git checkout does NOT roll back — only the image does.** `deploy.sh` pulls the
  old *image* from ECR, but the script and `docker-compose.prod.yml` it runs still come from
  whatever is checked out on the box (i.e. the *newer* commit). Harmless today, but if a
  commit ever changes `docker-compose.prod.yml` (new service, new env var, changed mount) and
  you roll the image back past it, you get a **newer compose file running an older image**.
  If a rollback crosses a compose-file change, `git checkout <sha> -- docker-compose.prod.yml`
  on the box first.

- **Migrations, precisely.** `deploy.sh` runs `prisma migrate deploy` **from the image being
  deployed** — so a rollback runs the *old* image's migration folder against a DB that already
  has *newer* migrations applied. `migrate deploy` only applies **pending** migrations and does
  not tear anything down, so it should be a clean no-op — and the additive/idempotent-only
  migration policy means **old code runs correctly against a newer schema** (it simply ignores
  new columns/tables). ⚠️ **This specific case has not been drilled** — the July-14 drill did not
  cross a migration boundary. Treat it as *believed safe, unverified*. What is definitively NOT
  safe (and is why the policy exists) is a destructive migration; never ship one. **Next drill
  should cross a migration boundary.**

- **Surveys: do not roll back below `598f9318` (multi-survey step 3, Oct 6, 2026)** once
  extra surveys have answers. The step 2 image's CME reset deletes a person's survey answers
  by registration, so it would also delete their answers to other surveys (the webinar
  feedback survey). CME behaviour stays correct either way. If such a rollback is
  unavoidable, avoid CME resets until rolled forward. (Full review of the survey build.)

- **Surveys: a rollback below the "once per day" release (Phase 4, Oct 7, 2026)** after an
  organiser has set any survey to "Once per person per day" breaks that event's survey pages:
  the older image's Prisma client cannot read the `ONCE_PER_DAY` enum value. Before rolling
  back, switch those surveys back to "Once per person" (only possible while they have no
  answers) or accept that their pages error until rolled forward. Read-only check:
  `SELECT id, "eventId" FROM "Survey" WHERE "responseMode" = 'ONCE_PER_DAY';`

- **Certificate assignments (Nov 11, 2026; migration `20261111120000_certificate_assignment`).**
  An image older than this migration decides who receives a certificate from the TAG again
  (`CertificateTemplate.autoIssueTag`), and cannot see `CertificateAssignment`. Old templates
  keep their tag and their people keep theirs, so they behave as before. What a rollback
  loses: anyone assigned in the new screens without a tag receives nothing while the old
  image runs, and a person among them who answers the survey in that window is stamped as
  checked by the old sweep. Nothing wrong is ever sent. After rolling forward again, open
  Certificates, Recipients: those people show as "Ready to issue", and the Issue tab sends
  them. Never drop the table or the column.
- **Speakers API `registrationType` follows the registration (Nov 12, 2026, `f2b53afd`, `c8490537`).**
  Nothing in the database changed, so there is nothing to repair. An image older than these
  serves each speaker's own stored text again: on the Middle East Heart Failure Conference
  that is "Physician" for 12 faculty and nothing for 31, and nothing for about 110 abstract
  presenters. The website sync (n8n to Webflow) copies whatever is served, so a rollback
  across these commits changes the public website on its next run. After rolling forward
  again, run the n8n workflow once in full: no speaker's `updatedAt` moves either way.
- **"Those who owe us" (`filters.owesMoney`, Nov 12, 2026, `57a321bc`).** The bulk email
  filter that sends only to registrations with a balance is one key inside a queued
  email's `filters`. A worker older than that release does not know the key and IGNORES
  it, so the email goes to everyone its status filter matches (for the Chase Unpaid tile,
  every Confirmed registration; with no status, every registration). Before rolling back
  past that release, cancel what is waiting:
  `SELECT id, "eventId", "scheduledFor" FROM "ScheduledEmail" WHERE status IN ('PENDING','PROCESSING') AND filters->>'owesMoney' = 'true';`
  and cancel each from Communications, Scheduled Emails. The same window exists for a few
  minutes in the deploy of that release itself (the web slot switches before the worker
  restarts), once.
- **The "Base role" (`BASE`, Oct 23, 2026; migration `20261023120000_add_base_role`).** Once
  anyone holds it, an image older than this release cannot read their user row: its Prisma
  client throws on the unknown enum value wherever that person is loaded (sign-in, Settings,
  Users). Before rolling back past it, move every Base role person to another role and move
  them back after rolling forward. Read-only check:
  `SELECT email FROM "User" WHERE role = 'BASE';`. Never delete the enum value; retire it
  through `RETIRED_ROLES`.

- **The abstract scoring scale (Nov 19, 2026; no migration, `Event.settings.reviewScoreScale`).**
  An image older than this release scores every criterion out of 10 whatever the event chose.
  On an event set to 0 to 5 it would accept 6 to 10 and store an overall score ten times the
  criterion average capped at 100; on one set to 0 to 100 it would refuse any score above 10.
  Before rolling back past it, check which events left the default:
  `SELECT id, name, settings->'reviewScoreScale' FROM "Event" WHERE settings ? 'reviewScoreScale';`
  and ask their reviewers to wait until the roll forward.

- **Session roles an organisation added (Nov 18, 2026; migration
  `20261118140000_session_speaker_custom_role_key`).** Safe to READ on an older image: it
  ignores `SessionSpeaker.customRoleKey` and reads `role`, which holds the duty's built-in, so a
  Host shows as "Moderator" and still gets the moderation run-sheet. Not safe to WRITE: an
  older image (or a browser tab opened before the deploy) that saves the session again stores
  the plain built-in and drops the key, so that person becomes a Moderator for good. Before
  rolling back past it, note who holds an added role and put them back after rolling forward.
  Read-only check:
  `SELECT "sessionId", "speakerId", "customRoleKey" FROM "SessionSpeaker" WHERE "customRoleKey" IS NOT NULL;`.

- **Speaker presentations, several files per talk (Nov 19, 2026; `d6dfd99c`, migration
  `20261119160000_speaker_presentation_replaces`).** Since `d6dfd99c` a talk holds up to three
  files and an upload replaces only the ONE file it names. An image from before it (`be777c01`
  to `28164491`) treats every completed upload as a replacement of the talk's whole set: the
  first upload finished on the old image marks every other READY file of that talk REPLACED
  and hides its object, with nothing said to anyone. Before rolling back past it, either
  confirm no talk holds two files, or switch uploads off first (`SPEAKER_PRESENTATIONS_ENABLED`
  unset in `.env`). Read-only check:
  `SELECT "speakerId", COALESCE("topicId", "sessionId") AS talk, count(*) FROM "SpeakerPresentation" WHERE status = 'READY' GROUP BY 1, 2 HAVING count(*) > 1;`.
  If it happened: the rows are kept (REPLACED) with their `url` and `s3VersionId`, and the
  bucket keeps a hidden version for 90 days; remove the object's delete marker and set the row
  READY again. The nullable columns the newer images added (`replacesId`,
  `Speaker.profileFormItems`) are simply ignored by an older one.

- **The onsite desk source (`ONSITE_DESK`, Nov 2, 2026; migration
  `20261102120000_add_onsite_desk_source`).** Once the desk has registered a walk-in, an image
  older than this release cannot read that registration: its Prisma client throws on the
  unknown enum value, and the registrations list, check-in and exports for that event go with
  it. Before rolling back past it, set those rows to `ADMIN_DASHBOARD` (what walk-ins were
  saved as before) and set them back after rolling forward. Read-only check:
  `SELECT id, "eventId" FROM "Registration" WHERE "createdSource" = 'ONSITE_DESK';`.
  Never delete the enum value.

- **Recommended format Video and Workshop (`VIDEO`, `WORKSHOP`, Nov 10, 2026; migration
  `20261110120000_recommended_format_video_workshop`).** Once a reviewer has recommended
  either, an image older than this release cannot read that review: its Prisma client throws
  on the unknown enum value. The reviewer's own review page, the organiser's reviews panel,
  accepting or rejecting that abstract (REST and MCP) and the MCP `get_abstract_scores` tool
  fail for it. (The migration's comment says the old container never meets the values; that
  holds only until the first save, and also applies to an old container still draining
  during a blue/green deploy.) Before rolling back past it, note those rows and set them to
  NULL, then set them back after rolling forward. Read-only check:
  `SELECT id, "abstractId", "recommendedFormat" FROM "AbstractReviewSubmission" WHERE "recommendedFormat" IN ('VIDEO','WORKSHOP');`.
  Never delete the enum values.

- **Organisation column on six event tables (Nov 17, 2026; migration `20261117120000_event_only_tables_org_column`).**
  A nullable `organizationId` on EmailTemplate, Notification, EventStats, ImportLog, InvoiceCounter and
  EventBillingAccount. **Rolling back is safe**: an older image does not know the column and ignores it.
  Rows it writes meanwhile carry no organisation, which nothing on master reads; after rolling forward
  again, re-run the migration's UPDATE statements to stamp them (they are idempotent). Do not drop the
  column on a rollback.
- **Role stored as text (Nov 16, 2026; migration `20261116130000_role_key_text_column`).**
  Attendee, Speaker, Contact and AccountProfile gained a text column `"roleKey"`, which the
  code reads as `role`; the old enum column `"role"` stays and the trigger
  `person_role_key_sync` keeps the two in step. Rolling back is safe while every role is one
  of the nine values (Physician, Pharma and so on), which is all that any door accepts until
  an organisation can add its own Role answers (step 1d of docs/ORG_FIELDS_PLAN.md): the
  older image reads and writes `"role"` and the trigger copies its writes into `"roleKey"`.
  Since step 1d (Nov 16, 2026) Settings, Form fields, Role answers can add, rename and retire
  answers, so check before a rollback whether any organisation has saved its own list:
  `SELECT id FROM "Organization" WHERE settings->'personFields'->'role' ? 'options';` (none means the
  older image is safe). Once an organisation has its own answers, the older image reads NO role for those people
  (the enum column is empty for an answer outside the nine), and anything there that sets one
  of the nine replaces the organisation's answer: a staff edit, and also writers that fill
  blanks with no one asking (the contact sync's fill-only fields, the EventsAir import's
  "role when none is held"). Count them first:
  `SELECT count(*) FROM "Contact" WHERE "roleKey" IS NOT NULL AND "role" IS NULL;` (and the
  same on the other three tables). Never drop the trigger or `"role"` while an image older
  than this migration may still run, and when that day comes drop the triggers and the
  function `person_role_key_sync` BEFORE the column or the type: Postgres does not record
  the function as depending on them, so the column drops cleanly and every later write to
  the four tables then fails.
- **Removed webinar viewers (Nov 25, 2026; migration `20261125100000_registration_webinar_removed`).** Two
  nullable columns on `Registration` (`webinarRemovedAt`, `webinarRemovedById`). Additive: an image older than
  the migration never reads them, so a rollback simply forgets every removal and those people can watch again
  until the newer image is back. Nothing to clean up; never drop the columns while a newer image may run.
- **Presentation types stored as text (Nov 24, 2026; migration `20261124140000_presentation_type_key_text_columns`).**
  `Abstract` gained `"presentationTypeKey"` and `"requestedPresentationTypeKey"`, and
  `AbstractReviewSubmission` gained `"recommendedFormatKey"`, which the code reads as
  `presentationType`, `requestedPresentationType` and `recommendedFormat`; the old enum columns stay
  and the triggers `abstract_presentation_type_key_sync` and `review_recommended_format_key_sync`
  (one shared function, `enum_key_pair_sync`) keep each pair in step. Rolling back is safe while
  every type is one of the five built-ins, which is all there is until an organisation can add its
  own (step 3 of docs/ABSTRACT_PRESENTATION_TYPES_PLAN.md): the older image reads and writes the enum
  columns and the triggers copy its writes into the keys. Once an organisation has its own types,
  check first: `SELECT count(*) FROM "Abstract" WHERE "presentationTypeKey" IS NOT NULL AND
  "presentationType" IS NULL;` (and the same for the requested type and the recommendation). Those
  abstracts show NO type to the older image; an edit there that sets a built-in replaces the
  organisation's type, and one that clears it changes nothing (the enum was already empty, so the
  trigger sees no change and the key stays). Rolling back across `3d5f076aa` (step 4) has one more
  hazard: the step 2 and step 3 images refuse every recommendation but the four built-ins and
  Neither, and their review page sends the stored one back on every save, so a reviewer who
  recommended an organisation's own type gets "Invalid input" on each save there until they pick a
  built-in, which overwrites it. Count them first: `SELECT count(*) FROM "AbstractReviewSubmission"
  WHERE "recommendedFormatKey" IS NOT NULL AND "recommendedFormat" IS NULL;`. Never drop the
  triggers or the enum columns while an older image may run, and drop the two triggers and all three functions (`enum_key_pair_sync`,
  `abstract_presentation_type_key_sync`, `review_recommended_format_key_sync`) BEFORE the columns
  when that day comes.

- **CRM corporate projects (Nov 12, 2026; migration `20261112150000_add_crm_project`).** The
  migration is additive, so an image older than it runs against the new table and column
  without error. The hazard is a write: the older image does not know `CrmDeal.projectId`, and
  its deal form refuses to save without an event. Editing a deal that is on a corporate
  project there gives it an event AND leaves its project, which the current code never
  writes. Such a deal counts under its own event only (`dealsOfEventWhere` in
  `src/crm/lib/deal-attribution.ts`), so no figure is counted twice, but it still shows on
  its project's page. After rolling forward, find them and clear one side by hand:
  `SELECT id, name, "eventId", "projectId" FROM "CrmDeal" WHERE "eventId" IS NOT NULL AND "projectId" IS NOT NULL;`.
  Projects created before the rollback are not visible in the older image; nothing is lost.

- **Added as Faculty (`FACULTY_ADMIN`, Nov 10, 2026; migration
  `20261110100000_registration_source_faculty_admin`).** Once someone is added as Faculty from
  Add Registration, an image older than this release cannot read that registration: its Prisma
  client throws on the unknown enum value, so that event's registrations list, check-in and
  exports fail, including on an old container still draining during a blue/green deploy.
  Before rolling back past it, note those rows and set them to `SPEAKER_COMPANION` (the other
  seatless source, so no seat count moves), set them back after rolling forward. Setting them
  to `ADMIN_DASHBOARD` instead would make them seat-holders that never claimed a seat; if that
  is done, run `scripts/reconcile-soldcounts.ts` afterwards. Read-only check:
  `SELECT id, "eventId" FROM "Registration" WHERE "createdSource" = 'FACULTY_ADMIN';`.
  Never delete the enum value.

- **One reviewer email (Nov 10, 2026; migrations `20261110150000`, `20261110160000`,
  `20261110170000` stay applied).** No data hazard in either direction: nothing was dropped.
  The three `AbstractReviewer` columns those migrations added (`notifiedAt`,
  `notifyClaimedAt`, `notifyClaimToken`) are no longer read or written by the current
  image, and the saved `reviewer-assignment` / `reviewer-pool-invitation` template rows are
  kept and only hidden. What comes back with an OLDER image:
  - An image from the same day, before the one-email change: "Send assignments", the two
    other templates and the Review Invitation in Communications reappear and work as they
    did, from the rows that were kept. Assignments made while the current image served have
    `notifiedAt` empty, so that image shows them as "not emailed yet" and a press of Send
    assignments emails them: expected, not a fault.
  - An image from before Nov 10, 2026: it emails a reviewer on EVERY assignment, and one
    from before `514f2b09` also emails a reviewer when they are added to the pool.
  - Any older image fills no `{{portalAccess}}`, so an event whose Reviewer Invitation uses
    it (the built-in wording does) is refused on send with the unresolved-token error.
    Before rolling back past this change, list them:
    `SELECT "eventId", "name" FROM "EmailTemplate" WHERE "slug" = 'reviewer-invitation' AND ("htmlContent" LIKE '%{{portalAccess}}%' OR "textContent" LIKE '%{{portalAccess}}%');`
    An event with no saved copy uses the older image's own built-in wording and is fine.

- **Bind mounts are untouched**: `public/uploads/`, `logs/`, and `.env` live on the host
  and survive any image swap. (The DB is untouched too — a code rollback never touches data.)

- **How far back can you go?** The weekly on-box prune keeps recent SHA tags locally, and
  ECR retains more; anything in `git log` from the last few weeks is effectively
  one-command restorable. Older than that → the build-on-box fallback path.

- **Docs-only and empty commits do not deploy at all.** The workflow has `paths-ignore` for
  `docs/**`, `**.md`, `LICENSE`, `.gitignore` — a deliberate INC-001 guard (an on-box build can
  freeze the host, so a doc typo must never trigger one). An **empty commit touches no paths, so
  GitHub skips the workflow entirely**. Consequence: *the newest commit in `git log` is not
  necessarily what production is running* — check `docker ps`, not `git log`. To force a deploy
  with no code change, use **`workflow_dispatch`** (below).

### 1.5 Forcing a deploy without a code change (`workflow_dispatch`)

Because docs-only/empty commits are skipped (see Gotchas), there are times you need to deploy
the current `main` anyway — re-deploying after a rollback, redeploying an unchanged HEAD, or
staging a drill. The workflow exposes `workflow_dispatch`:

```bash
gh workflow run deploy.yml --ref main       # builds + deploys main HEAD (~7 min)
gh run list --limit 3                       # watch it
```

Or in the GitHub UI: **Actions → Deploy to EC2 → Run workflow**.

---

### 1.6 Drill log — July 14, 2026

**First end-to-end production rollback drill. Result: the path works.** Everything below is
measured, not estimated.

**What we did:** pushed a deliberately empty commit (`5f2b00d`) as a harmless "bad deploy" →
force-deployed it → rolled production back to the previous image (`ba69eab`, the M3 commit) →
verified → left production on `ba69eab` (which *is* the newest code-bearing commit; the ones
after it are docs + the empty commit, which by design never deploy).

| Phase | Measured |
|---|---|
| Empty commit pushed to `main` | **No deploy** — workflow skipped (`paths-ignore`, no paths touched) |
| Forced deploy via `workflow_dispatch` | **7 min 21 s** (lint + typecheck + build 2 images + push + deploy) |
| Pre-rollback state | slot **blue** :3000 on `5f2b00d`, public health 200 |
| **Pinned rollback** — `IMAGE_TAG=ba69eab… bash scripts/deploy.sh` | **22 s** (script's own timer) · 32 s wall incl. SSM overhead |
| ├─ health check on the new slot | 6 s |
| ├─ nginx switch + reload | 1 s |
| └─ worker restart + `/health` | 8 s |
| Post-rollback state | slot **green** :3001 on `ba69eab` — **web *and* worker** |
| Verification | `/api/health` **200**, `/worker/health` **200**, containers healthy |
| **Downtime** | **None** (nginx reload is graceful — in-flight requests finish on the old slot) |

**What the drill taught us** (all four are now folded into the sections above):

1. **An empty commit doesn't deploy — and neither do docs commits.** `paths-ignore` skips them.
   So *the newest commit in `git log` is not necessarily what prod is running* — always check
   `docker ps`. `workflow_dispatch` (§1.5) is the lever when you need to deploy anyway. This is
   the single most surprising thing the drill surfaced, and it would have wasted real minutes
   during an incident.
2. **The runbook's "~1–2 min" was conflating two different numbers.** A pinned rollback is
   **~22 s** (pull only); a full CI deploy is **~7 min** (it builds). In an incident you're on
   the fast path — now stated explicitly at the top.
3. **The box's git checkout doesn't roll back**, only the image does — so a rollback across a
   `docker-compose.prod.yml` change would run a *new* compose file against an *old* image.
   Now a documented gotcha with the fix.
4. **Migrations across a rollback boundary remain UNDRILLED.** `deploy.sh` runs
   `prisma migrate deploy` from the *image being deployed*; today's commits carried no
   migrations, so the drill didn't exercise it. Documented as *believed safe, unverified* rather
   than claimed working.

**For the next drill (do these, they're the gaps):**
- [ ] **Cross a migration boundary** — roll back past a commit that adds a migration, and confirm
      `prisma migrate deploy` no-ops cleanly instead of erroring on the extra applied migration.
      This is the one real unknown left in the code-rollback path.
- [ ] **Drill a *failing* health check** — deploy an image that won't come up, and confirm nginx
      never switches and the old slot keeps serving (the script claims this; we haven't watched it).
- [ ] **Drill the ECR-unreachable fallback** — confirm the on-box build path still works (~8 min)
      and, critically, that the box's **4 GB swap** is present (the INC-001 freeze happened on a
      swapless box doing exactly this build).
- [ ] Re-run the whole drill after any change to `deploy.sh`, `docker-compose.prod.yml`, or the
      CI workflow.

**Cadence:** re-drill **quarterly**, and always before a conference season. Pair it with the DB
restore drill (§2.1 — `scripts/dr-restore-drill.sh` / `npm run db:refresh`) so both axes get
exercised in the same sitting.

---

## 2. Database rollback — hourly restore points

Postgres (Supabase, PG 17) is dumped by cron on the Mumbai box via
`scripts/dr-pg-dump.sh` → `s3://ea-sys-dr-singapore/db/{YYYY}/{MM}/{DD-HH}-mumbai.dump`
(`pg_dump -Fc --schema=public`, 30-day S3 expiry, SES alert on failure).

- **Target cadence: hourly** (`5 * * * *`) — the "restore point every hour" decision of
  July 10, 2026. Until that crontab edit is applied the live cadence is 2-hourly daytime
  (`0 * * * *` UTC).
- Restore procedures live in **[infra/dr/README.md](../infra/dr/README.md)**:
  - **Surgical recovery** (§A–E) — restore the dump into a scratch Postgres 17 container
    (`scripts/dr-restore-drill.sh` does exactly this), then copy back just the damaged
    rows/tables. This is the right move for "someone bulk-deleted registrations" — you do
    NOT roll the whole production DB back for a partial loss.
  - **Full restore / promotion** — for total DB loss; follow the promotion runbook.
- **Point-in-time (to-the-second) recovery is NOT available** — restore points are
  discrete dumps. If a tighter window is ever needed, Supabase PITR (~$25–50/mo) is the
  upgrade path (deliberately deferred).

Quick reference — spin up the latest dump locally for inspection:

```bash
bash scripts/dr-restore-drill.sh    # ephemeral postgres:17 on :55432 + row counts
```

### 2.1 Drill log — Database restore

**The restore mechanism is trivially fast; an incident's minutes are diagnosis, not the DB
operation.** Two real data points:

| Event | What was restored | Measured |
|---|---|---|
| **INC-002 — real prod recovery** (2026-07-30) | 2.56 MB DR dump → live Supabase via `DIRECT_URL` (`DROP SCHEMA public CASCADE` + `pg_restore`) | **restore op ~1 min** · **RTO ≈ 14 min** end-to-end (08:59 detect → ~09:13 recovered) · **RPO ≈ 55 min** (restored to the 08:00 dump). The 14 min was diagnosis + validating the dump in a scratch Postgres + a safety-dump of the wiped prod — *not* the restore itself. |
| **DR restore drill** (2026-07-31) | latest 2.57 MB dump → PG 17, download + `DROP SCHEMA` + `pg_restore` + verify (2 orgs / 35 events / 3,592 registrations / 99 users — matches prod) | **~6 s** end-to-end (`npm run db:refresh`) |

**What it means for an incident:** the DB rollback is *not* the slow part — restoring ~2.5 MB of
dump is seconds. Budget the RTO for **diagnosis + validate-in-scratch + safety-dump**, and always
**validate the dump in a throwaway container before touching prod** (INC-002 did this at 09:09,
3 min before the real restore — zero risk to prod).

**Gotcha (surfaced by the 2026-07-31 drill):** `scripts/dr-restore-drill.sh` binds **:55432**,
which the tenancy/CRM test container (`ea-sys-tenancy-db`) also uses — if that's up, the drill
fails to bind (`port is already allocated`). Either stop it
(`docker compose --profile tenancy down`) or measure the restore against the local dev DB with
**`npm run db:refresh`** (port 54322), which runs the same download → `pg_restore` → verify path.

**Cadence:** re-run alongside the code-rollback drill (§1.6) each quarter and before a conference
season, so **both axes** — code (Docker image) and data (Postgres restore) — are proven in one
sitting.

---

## 3. Uploads + .env restore

- **Uploads** mirror hourly: `aws s3 sync` of `/home/ubuntu/ea-sys/public/uploads/` →
  `s3://ea-sys-dr-singapore/uploads/`. Restore a lost file/folder by syncing back the
  other way (see [infra/dr/README.md](../infra/dr/README.md) surgical recovery).
- **`.env`** is copied daily at 21:00 UTC to `s3://ea-sys-dr-singapore/env/{date}.env`.
  Restore = download, place at `/home/ubuntu/ea-sys/.env` (0600, ubuntu-owned), then
  `bash scripts/deploy.sh` (containers only read env at start; `docker compose restart`
  does NOT re-read `env_file`).

---

## 4. Combined scenarios

| Scenario | Order of operations |
|---|---|
| Bad deploy, data fine | Code rollback only (§1). Don't touch the DB. |
| Bad deploy that also wrote bad data (e.g. a buggy bulk job ran) | Code rollback first (stop the bleeding), then surgical DB recovery (§2) for the affected rows. |
| Data disaster, code fine | Surgical or full DB restore only. Leave the deploy alone. |
| Whole box lost | Regional failover: [infra/dr/README.md](../infra/dr/README.md) promotion runbook (Singapore break-glass box) + [docs/AWS_OPERATIONS.md](AWS_OPERATIONS.md) DR section. |

---

## 5. After any rollback — checklist

1. `/api/health` + `/worker/health` return 200.
2. `/logs` clean for ~5 minutes (no error-level from the new containers).
3. If you rolled back CODE: decide the forward plan (revert commit vs. hold pushes) —
   write it down before walking away, or CI will silently roll you forward on the next push.
4. If you restored DATA: run `npx tsx scripts/reconcile-soldcounts.ts` (dry-run) if
   registrations were touched, and spot-check the affected event's counts.
5. Note what happened in [docs/INCIDENTS.md](INCIDENTS.md) if it was incident-driven.
